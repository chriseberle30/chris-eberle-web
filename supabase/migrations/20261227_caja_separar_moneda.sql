-- Aplicada en producción el 2026-12-27. La copia previa quedó en respaldo.caja_movimientos_20261227.
-- Los pagos de órdenes en USD entraban a la caja como si fueran pesos.
alter table public.caja_movimientos add column if not exists moneda text not null default 'ARS'
  constraint caja_movimientos_moneda_check check (moneda in ('ARS','USD'));

-- Los pagos en USD ya convertidos a pesos (importe distinto al del pago) siguen en ARS.
update public.caja_movimientos c set moneda = 'USD'
from public.pagos p join public.ordenes o on o.id = p.orden_id
where p.id = c.pago_id and o.moneda = 'USD' and c.importe = p.importe;

create or replace function public.e30_caja_pago_orden()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_orden public.ordenes%rowtype;
begin
 select * into v_orden from public.ordenes where id=new.orden_id;
 if found then
  insert into public.caja_movimientos(tipo,categoria,concepto,importe,moneda,medio,sucursal,orden_id,pago_id,owner_id)
  values('Ingreso','Reparación','Pago orden #'||new.orden_id,new.importe,coalesce(v_orden.moneda,'ARS'),coalesce(new.medio,'Efectivo'),coalesce(v_orden.negocio,'E30'),new.orden_id,new.id,new.owner_id)
  on conflict (pago_id) where pago_id is not null do nothing;
 end if;
 return new;
end $function$;
