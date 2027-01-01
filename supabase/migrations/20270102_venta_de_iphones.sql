-- APLICADA en producción el 2027-01-01, con OK del dueño.
--
-- Para qué sirve: sección iPhones. Equipos para vender, su venta con garantía, cobros y equipos tomados en parte de pago.
-- Qué agrega: dos tablas nuevas (equipos y equipo_pagos), una columna vacía en caja_movimientos y seis funciones.
-- No modifica ni borra datos existentes. Sin esta migración, Gestion30 anda igual y no muestra la sección.
-- Cada usuario ve y usa solo lo suyo (owner_id), igual que en el resto de las tablas.

create table if not exists public.equipos (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid(),
  creado timestamptz not null default now(),
  modelo text not null check (btrim(modelo) <> ''),
  capacidad text,
  color text,
  condicion text not null default 'Usado' check (condicion in ('Nuevo', 'Usado')),
  bateria smallint check (bateria between 1 and 100),
  imei text,
  detalles text,                -- lo puede ver el cliente
  notas text,                   -- interno
  costo numeric(14,2) not null check (costo >= 0),
  costo_moneda text not null default 'USD' check (costo_moneda in ('ARS', 'USD')),
  precio numeric(14,2) not null check (precio >= 0),
  precio_moneda text not null default 'USD' check (precio_moneda in ('ARS', 'USD')),
  origen text not null default 'Compra' check (origen in ('Compra', 'Parte de pago')),
  recibido_en bigint references public.equipos(id),
  clave uuid,
  borrado timestamptz,
  -- Venta: vacío mientras está disponible.
  vendido timestamptz,
  cliente_id uuid references public.clientes(id) on delete set null,
  cliente text,
  telefono text,
  venta_precio numeric(14,2) check (venta_precio > 0),
  venta_moneda text check (venta_moneda in ('ARS', 'USD')),
  venta_cotizacion numeric(12,2),
  tomado_valor numeric(14,2) not null default 0 check (tomado_valor >= 0),
  garantia_dias integer check (garantia_dias >= 0),
  garantia_condiciones text,
  clave_venta uuid,
  check (vendido is null or (venta_precio is not null and venta_moneda is not null and cliente is not null and tomado_valor <= venta_precio))
);
create unique index if not exists equipos_clave_key on public.equipos (clave) where clave is not null;
create unique index if not exists equipos_clave_venta_key on public.equipos (clave_venta) where clave_venta is not null;
create index if not exists equipos_owner_idx on public.equipos (owner_id, creado desc);

-- importe: lo que descuenta de la venta, en su moneda. cobrado: lo que entró de verdad, en la suya.
create table if not exists public.equipo_pagos (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid(),
  equipo_id bigint not null references public.equipos(id),
  creado timestamptz not null default now(),
  importe numeric(14,2) not null check (importe > 0),
  cobrado numeric(14,2) not null check (cobrado > 0),
  cobrado_moneda text not null check (cobrado_moneda in ('ARS', 'USD')),
  cotizacion numeric(12,2),
  medio text not null,
  clave uuid not null unique
);
create index if not exists equipo_pagos_equipo_idx on public.equipo_pagos (equipo_id);

alter table public.caja_movimientos add column if not exists equipo_id bigint references public.equipos(id);
create index if not exists caja_movimientos_equipo_idx on public.caja_movimientos (equipo_id) where equipo_id is not null;

alter table public.equipos enable row level security;
alter table public.equipo_pagos enable row level security;
drop policy if exists equipos_owner_all on public.equipos;
create policy equipos_owner_all on public.equipos for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists equipo_pagos_owner_all on public.equipo_pagos;
create policy equipo_pagos_owner_all on public.equipo_pagos for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.equipos, public.equipo_pagos from anon;
grant select, insert, update, delete on public.equipos, public.equipo_pagos to authenticated;

create or replace function public.e30_equipo_nombre(e public.equipos) returns text
language sql immutable set search_path to 'pg_catalog', 'public'
as $$ select concat_ws(' ', e.modelo, nullif(e.capacidad, ''), nullif(e.color, '')) $$;

-- Carga o corrige un equipo disponible. Con p_medio, anota la compra como salida de Caja.
create or replace function public.e30_equipo_guardar(p_id bigint, p_equipo jsonb, p_medio text, p_clave uuid) returns bigint
language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare v public.equipos%rowtype; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if p_medio is not null and p_medio not in ('Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta') then raise exception 'Elegí un medio de pago válido.'; end if;
  if p_id is null then
    if p_clave is null then raise exception 'Falta la clave de la carga.'; end if;
    select id into v_id from public.equipos where clave = p_clave and owner_id = auth.uid();
    if found then return v_id; end if;
    insert into public.equipos (modelo, costo, costo_moneda, precio, precio_moneda, clave)
    values (p_equipo->>'modelo', (p_equipo->>'costo')::numeric, p_equipo->>'costo_moneda', (p_equipo->>'precio')::numeric, p_equipo->>'precio_moneda', p_clave) returning id into v_id;
  else v_id := p_id;
  end if;
  select * into v from public.equipos where id = v_id and owner_id = auth.uid() and borrado is null for update;
  if not found then raise exception 'No se encontró el equipo.'; end if;
  if v.vendido is not null then raise exception 'Este equipo ya está vendido: no se puede editar.'; end if;
  update public.equipos set
    modelo = p_equipo->>'modelo', capacidad = nullif(p_equipo->>'capacidad', ''), color = nullif(p_equipo->>'color', ''), condicion = p_equipo->>'condicion',
    bateria = nullif(p_equipo->>'bateria', '')::smallint, imei = nullif(p_equipo->>'imei', ''), detalles = nullif(p_equipo->>'detalles', ''), notas = nullif(p_equipo->>'notas', ''),
    precio = (p_equipo->>'precio')::numeric, precio_moneda = p_equipo->>'precio_moneda',
    -- El valor de un equipo tomado en parte de pago es parte de la otra venta: no se cambia acá.
    costo = case when v.origen = 'Compra' then (p_equipo->>'costo')::numeric else v.costo end,
    costo_moneda = case when v.origen = 'Compra' then p_equipo->>'costo_moneda' else v.costo_moneda end
  where id = v_id returning * into v;
  if p_id is null and p_medio is not null and v.costo > 0 then
    insert into public.caja_movimientos (tipo, categoria, concepto, importe, moneda, medio, sucursal, equipo_id, owner_id)
    values ('Egreso', 'Compra de equipos', 'Compra ' || public.e30_equipo_nombre(v), v.costo, v.costo_moneda, p_medio, 'i30', v_id, auth.uid());
  elsif p_id is not null then
    if v.costo = 0 then delete from public.caja_movimientos where equipo_id = v_id and tipo = 'Egreso';
    else update public.caja_movimientos set importe = v.costo, moneda = v.costo_moneda, concepto = 'Compra ' || public.e30_equipo_nombre(v) where equipo_id = v_id and tipo = 'Egreso';
    end if;
  end if;
  return v_id;
end;
$function$;

create or replace function public.e30_equipo_cobrar(p_id bigint, p_pago jsonb) returns bigint
language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare
  v public.equipos%rowtype; v_id bigint; v_pagado numeric;
  v_importe numeric := (p_pago->>'importe')::numeric; v_cobrado numeric := (p_pago->>'cobrado')::numeric;
  v_moneda text := p_pago->>'cobrado_moneda'; v_cot numeric := nullif(p_pago->>'cotizacion', '')::numeric; v_medio text := p_pago->>'medio'; v_clave uuid := (p_pago->>'clave')::uuid;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if v_clave is null then raise exception 'Falta la clave del cobro.'; end if;
  select * into v from public.equipos where id = p_id and owner_id = auth.uid() and borrado is null for update;
  if not found or v.vendido is null then raise exception 'No se encontró la venta.'; end if;
  select id into v_id from public.equipo_pagos where clave = v_clave and equipo_id = p_id;
  if found then return v_id; end if;
  if v_medio is null or v_medio not in ('Efectivo', 'Transferencia', 'Mercado Pago', 'Tarjeta') then raise exception 'Elegí un medio de pago válido.'; end if;
  if v_moneda is null or v_moneda not in ('ARS', 'USD') then raise exception 'Elegí la moneda del cobro.'; end if;
  if coalesce(v_importe, 0) <= 0 or coalesce(v_cobrado, 0) <= 0 then raise exception 'El pago debe ser mayor que cero.'; end if;
  if v_moneda = v.venta_moneda then
    if v_cobrado <> v_importe then raise exception 'El importe cobrado no coincide.'; end if; v_cot := null;
  else
    if coalesce(v_cot, 0) <= 0 then raise exception 'Ingresá la cotización que usaste.'; end if;
    if (v_moneda = 'ARS' and abs(v_cobrado - v_importe * v_cot) > greatest(v_cot * 0.011, 1)) or (v_moneda = 'USD' and abs(v_cobrado * v_cot - v_importe) > greatest(v_cot * 0.011, 1))
      then raise exception 'El importe no coincide con la cotización.'; end if;
  end if;
  select coalesce(sum(importe), 0) into v_pagado from public.equipo_pagos where equipo_id = p_id;
  if v_importe > v.venta_precio - v.tomado_valor - v_pagado then raise exception 'El pago supera el saldo pendiente.'; end if;
  insert into public.equipo_pagos (equipo_id, importe, cobrado, cobrado_moneda, cotizacion, medio, clave) values (p_id, v_importe, v_cobrado, v_moneda, v_cot, v_medio, v_clave) returning id into v_id;
  insert into public.caja_movimientos (tipo, categoria, concepto, importe, moneda, medio, sucursal, equipo_id, owner_id)
  values ('Ingreso', 'Venta de equipos', 'Venta ' || public.e30_equipo_nombre(v), v_cobrado, v_moneda, v_medio, 'i30', p_id, auth.uid());
  return v_id;
end;
$function$;

-- Vende, anota el cobro y da de alta el equipo tomado en parte de pago. Se guarda todo o nada.
create or replace function public.e30_equipo_vender(p_id bigint, p_venta jsonb, p_pago jsonb, p_tomado jsonb) returns bigint
language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare
  v public.equipos%rowtype; v_clave uuid := (p_venta->>'clave')::uuid; v_cliente uuid := nullif(p_venta->>'cliente_id', '')::uuid;
  v_nombre text := btrim(coalesce(p_venta->>'cliente', '')); v_tel text := nullif(btrim(coalesce(p_venta->>'telefono', '')), ''); v_valor numeric := coalesce((p_tomado->>'valor')::numeric, 0);
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if v_clave is null then raise exception 'Falta la clave de la venta.'; end if;
  select * into v from public.equipos where id = p_id and owner_id = auth.uid() and borrado is null for update;
  if not found then raise exception 'No se encontró el equipo.'; end if;
  if v.vendido is not null then
    if v.clave_venta = v_clave then return p_id; end if;
    raise exception 'Este equipo ya está vendido.';
  end if;
  if length(v_nombre) < 2 then raise exception 'Ingresá el nombre del cliente.'; end if;
  if p_tomado is not null and v_valor <= 0 then raise exception 'Ingresá en cuánto tomás el equipo.'; end if;
  if v_valor > (p_venta->>'precio')::numeric then raise exception 'El equipo que tomás no puede valer más que la venta.'; end if;
  if v.costo_moneda <> p_venta->>'moneda' and coalesce(nullif(p_venta->>'cotizacion', '')::numeric, 0) <= 0 then raise exception 'Ingresá la cotización que usaste.'; end if;
  if v_cliente is null then insert into public.clientes (nombre, telefono) values (v_nombre, v_tel) returning id into v_cliente; end if;
  update public.equipos set vendido = now(), cliente_id = v_cliente, cliente = v_nombre, telefono = v_tel, venta_precio = (p_venta->>'precio')::numeric, venta_moneda = p_venta->>'moneda',
    venta_cotizacion = nullif(p_venta->>'cotizacion', '')::numeric, tomado_valor = v_valor, garantia_dias = (p_venta->>'garantia_dias')::integer, garantia_condiciones = nullif(p_venta->>'garantia_condiciones', ''), clave_venta = v_clave
  where id = p_id;
  if p_tomado is not null then
    insert into public.equipos (modelo, capacidad, color, condicion, bateria, imei, costo, costo_moneda, precio, precio_moneda, origen, recibido_en)
    values (p_tomado->>'modelo', nullif(p_tomado->>'capacidad', ''), nullif(p_tomado->>'color', ''), 'Usado', nullif(p_tomado->>'bateria', '')::smallint, nullif(p_tomado->>'imei', ''), v_valor, p_venta->>'moneda', 0, p_venta->>'moneda', 'Parte de pago', p_id);
  end if;
  if p_pago is not null then perform public.e30_equipo_cobrar(p_id, p_pago); end if;
  return p_id;
end;
$function$;

-- Para corregir una venta mal cargada: el equipo vuelve a estar disponible y se sacan sus cobros de Caja.
create or replace function public.e30_equipo_anular_venta(p_id bigint) returns void
language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare v public.equipos%rowtype;
begin
  select * into v from public.equipos where id = p_id and owner_id = auth.uid() and borrado is null for update;
  if not found or v.vendido is null then raise exception 'No se encontró la venta.'; end if;
  perform 1 from public.equipos where recibido_en = p_id for update;
  if exists (select 1 from public.equipos where recibido_en = p_id and vendido is not null and borrado is null) then raise exception 'El equipo que tomaste en parte de pago ya se vendió. Anulá primero esa venta.'; end if;
  update public.equipos set borrado = now() where recibido_en = p_id and borrado is null;
  delete from public.caja_movimientos where equipo_id = p_id and tipo = 'Ingreso';
  delete from public.equipo_pagos where equipo_id = p_id;
  update public.equipos set vendido = null, cliente_id = null, cliente = null, telefono = null, venta_precio = null, venta_moneda = null, venta_cotizacion = null, tomado_valor = 0, garantia_dias = null, garantia_condiciones = null, clave_venta = null where id = p_id;
end;
$function$;

-- Saca de la lista un equipo cargado por error, junto con su compra en Caja.
create or replace function public.e30_equipo_quitar(p_id bigint) returns void
language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare v public.equipos%rowtype;
begin
  select * into v from public.equipos where id = p_id and owner_id = auth.uid() and borrado is null for update;
  if not found then raise exception 'No se encontró el equipo.'; end if;
  if v.vendido is not null then raise exception 'Este equipo está vendido. Anulá primero la venta.'; end if;
  if v.origen = 'Parte de pago' then raise exception 'Este equipo entró en parte de pago. Para sacarlo, anulá esa venta.'; end if;
  delete from public.caja_movimientos where equipo_id = p_id and tipo = 'Egreso';
  update public.equipos set borrado = now() where id = p_id;
end;
$function$;

revoke all on function public.e30_equipo_nombre(public.equipos), public.e30_equipo_guardar(bigint, jsonb, text, uuid), public.e30_equipo_cobrar(bigint, jsonb), public.e30_equipo_vender(bigint, jsonb, jsonb, jsonb), public.e30_equipo_anular_venta(bigint), public.e30_equipo_quitar(bigint) from public, anon;
grant execute on function public.e30_equipo_nombre(public.equipos), public.e30_equipo_guardar(bigint, jsonb, text, uuid), public.e30_equipo_cobrar(bigint, jsonb), public.e30_equipo_vender(bigint, jsonb, jsonb, jsonb), public.e30_equipo_anular_venta(bigint), public.e30_equipo_quitar(bigint) to authenticated;
