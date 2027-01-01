-- NO APLICADA. Revisar y ejecutar a mano en Supabase cuando se quiera activar.
--
-- Para qué sirve: en una orden en dólares, registrar que el cliente pagó en pesos y a qué cotización.
--   El pago sigue en dólares en la orden, así el saldo cierra. En Caja entran los pesos recibidos.
-- Sin esta migración, Gestion30 sigue andando igual y no muestra la opción de cobrar en pesos.
-- No modifica ni borra pagos existentes: agrega tres columnas vacías y una función.
-- Para desactivarla: quitarle a authenticated el permiso de ejecutar e30_registrar_pago_pesos.
--   Las columnas pueden quedar, no molestan.

alter table public.pagos
  add column if not exists cobrado_ars numeric(14,2),
  add column if not exists cotizacion numeric(12,2),
  add column if not exists clave_cobro uuid;

-- La misma clave no puede registrar dos pagos: cubre doble toque y cortes de internet.
create unique index if not exists pagos_clave_cobro_key on public.pagos (clave_cobro) where clave_cobro is not null;

create or replace function public.e30_registrar_pago_pesos(
  p_orden_id bigint, p_importe_usd numeric, p_medio text, p_pesos numeric, p_cotizacion numeric, p_clave uuid
) returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_owner uuid := auth.uid();
  v_orden public.ordenes%rowtype;
  v_pagado numeric;
  v_id bigint;
  v_filas integer;
begin
  if v_owner is null then raise exception 'Iniciá sesión.'; end if;
  if p_clave is null then raise exception 'Falta la clave del cobro.'; end if;
  -- Bloquea la orden: dos cobros a la vez se registran de a uno.
  select * into v_orden from public.ordenes where id = p_orden_id and owner_id = v_owner for update;
  if not found then raise exception 'No se encontró la orden.'; end if;
  select id into v_id from public.pagos where clave_cobro = p_clave and owner_id = v_owner and orden_id = p_orden_id;
  if found then return v_id; end if;
  if coalesce(v_orden.moneda, 'ARS') <> 'USD' then raise exception 'Esta orden no está en dólares.'; end if;
  if v_orden.estado in ('Cancelado', 'No reparable') then raise exception 'Una orden cancelada o no reparable no se cobra.'; end if;
  if p_medio is null or p_medio not in ('Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta') then raise exception 'Elegí un medio de pago válido.'; end if;
  if coalesce(p_importe_usd, 0) <= 0 or coalesce(p_pesos, 0) <= 0 or coalesce(p_cotizacion, 0) <= 0 then raise exception 'Revisá los pesos y la cotización.'; end if;
  -- Los pesos tienen que corresponder a los dólares, con margen por redondeo.
  if abs(p_pesos - p_importe_usd * p_cotizacion) > greatest(p_cotizacion * 0.011, 1) then raise exception 'Los pesos no coinciden con la cotización.'; end if;
  select coalesce(sum(importe), 0) into v_pagado from public.pagos where orden_id = p_orden_id;
  if p_importe_usd > coalesce(v_orden.total, 0) - v_pagado + 0.0001 then raise exception 'El pago supera el saldo pendiente.'; end if;

  insert into public.pagos (orden_id, importe, medio, owner_id, cobrado_ars, cotizacion, clave_cobro)
  values (p_orden_id, p_importe_usd, p_medio, v_owner, p_pesos, p_cotizacion, p_clave)
  returning id into v_id;

  -- El disparador de siempre anotó el ingreso en dólares: acá pasa a los pesos que entraron de verdad.
  update public.caja_movimientos
    set moneda = 'ARS', importe = p_pesos,
        concepto = 'Pago orden #' || p_orden_id || ' · US$ ' || p_importe_usd || ' a $ ' || p_cotizacion
    where pago_id = v_id;
  get diagnostics v_filas = row_count;
  if v_filas <> 1 then raise exception 'No se pudo anotar el cobro en Caja. No se registró nada.'; end if;
  return v_id;
end;
$function$;

revoke all on function public.e30_registrar_pago_pesos(bigint, numeric, text, numeric, numeric, uuid) from public, anon;
grant execute on function public.e30_registrar_pago_pesos(bigint, numeric, text, numeric, numeric, uuid) to authenticated;
