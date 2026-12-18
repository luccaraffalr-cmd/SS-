-- 076: gastos de los autos con dueño (pedido del 18/12/2026): seguro, arreglos o lo que sea. Los cargan los admins, con de qué es
-- y cuánto. Son del auto: se reparten en partes iguales entre sus dueños (como lo que gana el auto) y les bajan lo que les falta
-- cobrar, el día del gasto. Las cuentas las arma src/cuentas.js (cuentaDelDuenio).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.gastos_auto (
  id         bigint generated always as identity primary key,
  chofer_id  uuid not null references public.perfiles (id) on delete cascade, -- el auto que maneja ese chofer
  fecha      date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  monto      numeric(12, 2) not null check (monto > 0),
  motivo     text not null check (btrim(motivo) <> ''), -- de qué es
  creado_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index gastos_auto_chofer on public.gastos_auto (chofer_id, fecha);
alter table public.gastos_auto enable row level security;
create policy "admin gestiona gastos del auto" on public.gastos_auto
  for all to authenticated using ((select public.mi_rol()) = 'admin') with check ((select public.mi_rol()) = 'admin');
