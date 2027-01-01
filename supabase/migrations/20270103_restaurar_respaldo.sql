-- APLICADA en producción el 2027-01-01, con OK del dueño.
--
-- Para qué sirve: recuperar desde un respaldo lo que ya no está en Gestion30.
-- Qué agrega: una función. No crea tablas ni columnas y, al aplicarla, no cambia ningún dato.
-- Qué hace la función: agrega las filas que faltan, con su número y fecha originales. Nunca pisa ni borra lo que ya existe.
-- Se guarda todo o nada, y repetirla no duplica. Cada usuario restaura solo lo suyo.

create or replace function public.e30_restaurar_respaldo(p_datos jsonb, p_enlaces jsonb) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
set lock_timeout to '5s'
as $function$
declare
  v_owner uuid := auth.uid();
  -- El orden importa: primero lo que otras tablas necesitan.
  v_tablas text[] := array['clientes', 'stock_items', 'precios', 'ordenes', 'ventas', 'equipos', 'pagos', 'caja_movimientos', 'venta_items', 'stock_movimientos', 'orden_repuestos', 'orden_historial', 'reclamos_garantia', 'equipo_pagos'];
  v_enlaces text[] := array['ordenes.cliente_id.clientes', 'equipos.cliente_id.clientes', 'equipos.recibido_en.equipos', 'pagos.orden_id.ordenes', 'caja_movimientos.orden_id.ordenes', 'caja_movimientos.pago_id.pagos', 'caja_movimientos.venta_id.ventas', 'caja_movimientos.equipo_id.equipos',
    'venta_items.venta_id.ventas', 'venta_items.item_id.stock_items', 'stock_movimientos.item_id.stock_items', 'orden_repuestos.orden_id.ordenes', 'orden_repuestos.item_id.stock_items', 'orden_repuestos.caja_id.caja_movimientos', 'orden_historial.orden_id.ordenes', 'reclamos_garantia.orden_id.ordenes', 'equipo_pagos.equipo_id.equipos'];
  v_tabla text; v_enlace text; v_filas jsonb; v_cols text; v_fecha text; v_secuencia text; v_n integer; v_mal text; v_hecho jsonb := '{}'; v_disparador record; v_frenados text[] := '{}';
begin
  if v_owner is null then raise exception 'Iniciá sesión.'; end if;
  p_datos := coalesce(p_datos, '{}'); p_enlaces := coalesce(p_enlaces, '{}');
  if p_datos = '{}' and p_enlaces = '{}' then return v_hecho; end if;
  select min(k) into v_mal from (select jsonb_object_keys(p_datos) k union select jsonb_object_keys(p_enlaces)) x where k <> all (v_tablas);
  if v_mal is not null then raise exception 'El respaldo tiene datos que no se pueden restaurar: %.', v_mal; end if;

  -- Sin esto, cada pago restaurado anotaría otra vez su ingreso en Caja y otra línea en el historial.
  for v_disparador in select c.relname tabla, t.tgname nombre from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and c.relname = any (v_tablas) and not t.tgisinternal and t.tgenabled = 'O' loop
    execute format('alter table public.%I disable trigger %I', v_disparador.tabla, v_disparador.nombre);
    v_frenados := v_frenados || format('alter table public.%I enable trigger %I', v_disparador.tabla, v_disparador.nombre);
  end loop;

  foreach v_tabla in array v_tablas loop
    v_filas := p_datos -> v_tabla;
    continue when v_filas is null or jsonb_array_length(v_filas) = 0;
    -- El dueño siempre es quien restaura, diga lo que diga el archivo.
    select jsonb_agg(f || jsonb_build_object('owner_id', v_owner) || case when v_tabla = 'orden_historial' then jsonb_build_object('actor', v_owner) else '{}' end) into v_filas from jsonb_array_elements(v_filas) f;
    -- Mismo número pero otra fecha de creación: es otro registro, el respaldo no corresponde a estos datos.
    select attname into v_fecha from pg_attribute where attrelid = format('public.%I', v_tabla)::regclass and attname in ('creada', 'creado');
    if found then
      execute format('select min(t.id::text) from public.%1$I t join jsonb_populate_recordset(null::public.%1$I, $1) b on b.id = t.id where b.%2$I is not null and t.%2$I <> b.%2$I', v_tabla, v_fecha) into v_mal using v_filas;
      if v_mal is not null then raise exception 'El respaldo no corresponde a los datos actuales (% %). No se cambió nada.', v_tabla, v_mal; end if;
    end if;
    select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute where attrelid = format('public.%I', v_tabla)::regclass and attnum > 0 and not attisdropped and attgenerated = '' and exists (select 1 from jsonb_array_elements(v_filas) f where f ? attname);
    execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict do nothing', v_tabla, v_cols) using v_filas;
    get diagnostics v_n = row_count;
    v_hecho := v_hecho || jsonb_build_object(v_tabla, v_n);
    execute format('select min(b.id::text) from jsonb_populate_recordset(null::public.%1$I, $1) b where not exists (select 1 from public.%1$I t where t.id = b.id and t.owner_id = $2)', v_tabla) into v_mal using v_filas, v_owner;
    if v_mal is not null then raise exception 'No se pudo restaurar % %: ya hay otro con los mismos datos. Destildalo y volvé a probar. No se cambió nada.', v_tabla, v_mal; end if;
    -- El próximo número tiene que seguir después del más alto restaurado.
    v_secuencia := pg_get_serial_sequence(format('public.%I', v_tabla), 'id');
    if v_secuencia is not null and v_n > 0 then
      execute format('select setval(%L, greatest((select max(id) from public.%I), (select last_value from %s)))', v_secuencia, v_tabla, v_secuencia);
    end if;
  end loop;

  -- Vuelve a unir lo que quedó suelto (por ejemplo, un cobro de Caja cuya orden se había borrado). Solo completa enlaces vacíos.
  foreach v_enlace in array v_enlaces loop
    v_tabla := split_part(v_enlace, '.', 1); v_cols := split_part(v_enlace, '.', 2);
    if p_enlaces ? v_tabla then
      execute format('update public.%1$I t set %2$I = b.%2$I from jsonb_populate_recordset(null::public.%1$I, $1) b where b.id = t.id and t.owner_id = $2 and t.%2$I is null and b.%2$I is not null', v_tabla, v_cols) using p_enlaces -> v_tabla, v_owner;
    end if;
    -- Nada puede quedar unido a datos de otra persona.
    execute format('select min(t.id::text) from public.%1$I t join jsonb_populate_recordset(null::public.%1$I, $1) b on b.id = t.id where t.%2$I is not null and not exists (select 1 from public.%3$I d where d.id = t.%2$I and d.owner_id = $2)', v_tabla, v_cols, split_part(v_enlace, '.', 3))
      into v_mal using coalesce(p_datos -> v_tabla, '[]') || coalesce(p_enlaces -> v_tabla, '[]'), v_owner;
    if v_mal is not null then raise exception 'Hay un enlace que no corresponde en % %. No se cambió nada.', v_tabla, v_mal; end if;
  end loop;

  foreach v_enlace in array v_frenados loop execute v_enlace; end loop;
  return v_hecho;
end;
$function$;

revoke all on function public.e30_restaurar_respaldo(jsonb, jsonb) from public, anon;
grant execute on function public.e30_restaurar_respaldo(jsonb, jsonb) to authenticated;
