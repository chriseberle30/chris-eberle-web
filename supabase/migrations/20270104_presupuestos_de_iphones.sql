-- APLICADA en producción el 2027-01-02, con OK del dueño.
--
-- Para qué sirve: guardar los presupuestos de iPhones que se le pasan a un cliente, con el equipo que entrega en parte de pago.
-- Qué agrega: una tabla nueva. No cambia ni borra nada de lo que ya existe.
-- Un presupuesto no toca la Caja, los Reportes ni el stock: recién cuenta cuando se convierte en venta.
-- Cada usuario ve solo los suyos.

create table if not exists public.presupuestos (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid(),
  creado timestamptz not null default now(),
  vence timestamptz not null,
  clave uuid not null unique,
  borrado timestamptz,
  -- El equipo ya cargado en la lista, si lo hay. Mientras no se consiguió, queda vacío.
  equipo_id bigint references public.equipos(id) on delete set null,
  cliente text,
  telefono text,
  modelo text not null check (btrim(modelo) <> ''),
  capacidad text,
  color text,
  condicion text not null default 'Usado' check (condicion in ('Nuevo', 'Usado')),
  bateria smallint check (bateria between 1 and 100),
  detalles text,
  notas text,
  -- costo y notas son internos: nunca salen en el mensaje ni en el ticket.
  costo numeric(14,2) check (costo >= 0),
  precio numeric(14,2) not null check (precio > 0),
  moneda text not null default 'USD' check (moneda in ('ARS', 'USD')),
  cotizacion numeric(12,2),
  garantia_dias integer not null default 30 check (garantia_dias >= 0),
  sena numeric(14,2) check (sena > 0),
  toma_modelo text,
  toma_capacidad text,
  toma_color text,
  toma_bateria smallint check (toma_bateria between 1 and 100),
  toma_detalles text,
  toma_valor numeric(14,2) not null default 0 check (toma_valor >= 0),
  check (toma_valor <= precio)
);
create index if not exists presupuestos_owner_idx on public.presupuestos (owner_id, creado desc);
create index if not exists presupuestos_equipo_idx on public.presupuestos (equipo_id) where equipo_id is not null;

alter table public.presupuestos enable row level security;
drop policy if exists presupuestos_owner_all on public.presupuestos;
create policy presupuestos_owner_all on public.presupuestos for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.presupuestos from anon;
grant select, insert, update, delete on public.presupuestos to authenticated;
