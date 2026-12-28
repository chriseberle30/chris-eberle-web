-- Aplicada en producción el 2026-12-27 junto con e30_crear_orden, que ahora también guarda "origen" y "moneda".
alter table public.ordenes add column if not exists origen text;
