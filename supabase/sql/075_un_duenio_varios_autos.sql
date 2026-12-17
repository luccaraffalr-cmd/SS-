-- 075: un dueño puede tener varios autos (pedido del 17/12/2026: un mismo dueño tiene los autos de dos choferes).
-- duenios: cada dueño, una vez. duenios_auto pasa a ser "este dueño tiene parte en el auto de este chofer"; lo anotado
-- (movimientos_duenio) sigue siendo de cada auto, así se ve cada chofer por separado y el saldo del dueño es la suma.
-- Lo ya cargado pasa solo: los que tienen el mismo nombre quedan como un solo dueño.
-- Si el chofer le paga directo al dueño (comisiones.duenio_directo), lo que le paga se anota en la cuenta del dueño, pero no se le
-- descuenta al chofer (lo del dueño no está en lo que le debe a la remisería).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.duenios (
  id         bigint generated always as identity primary key,
  nombre     text not null check (btrim(nombre) <> ''),
  creado_en  timestamptz not null default now()
);
create unique index duenios_nombre on public.duenios (lower(btrim(nombre)));
alter table public.duenios enable row level security;
create policy "admin ve duenios" on public.duenios for select to authenticated using ((select public.mi_rol()) = 'admin');

insert into public.duenios (nombre)
select min(btrim(nombre)) from public.duenios_auto group by lower(btrim(nombre)) order by min(id);

alter table public.duenios_auto add column duenio_id bigint references public.duenios (id) on delete cascade;
update public.duenios_auto a set duenio_id = d.id from public.duenios d where lower(btrim(a.nombre)) = lower(btrim(d.nombre));
alter table public.duenios_auto alter column duenio_id set not null;
alter table public.duenios_auto drop column nombre;
create unique index duenios_auto_unico on public.duenios_auto (duenio_id, chofer_id);

-- Los dueños de un auto se agregan y se sacan por acá (antes, directo en la tabla).
drop policy "admin gestiona duenios del auto" on public.duenios_auto;
create policy "admin ve duenios del auto" on public.duenios_auto for select to authenticated using ((select public.mi_rol()) = 'admin');

-- Agrega un dueño al auto de un chofer: si ya hay un dueño con ese nombre, es el mismo.
create function public.agregar_duenio_auto(p_chofer uuid, p_nombre text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_duenio bigint;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  if btrim(coalesce(p_nombre, '')) = '' then raise exception 'Escribí el nombre del dueño.'; end if;
  select id into v_duenio from public.duenios where lower(btrim(nombre)) = lower(btrim(p_nombre));
  if v_duenio is null then
    insert into public.duenios (nombre) values (btrim(p_nombre)) returning id into v_duenio;
  end if;
  insert into public.duenios_auto (duenio_id, chofer_id) values (v_duenio, p_chofer) on conflict do nothing;
end;
$$;

-- Saca al dueño del auto de un chofer (se borra lo anotado de ese auto). Si no le queda ningún auto, se borra el dueño.
create function public.sacar_duenio_auto(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_duenio bigint;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  delete from public.duenios_auto where id = p_id returning duenio_id into v_duenio;
  delete from public.duenios d where d.id = v_duenio and not exists (select 1 from public.duenios_auto a where a.duenio_id = d.id);
end;
$$;

-- Igual que en el 073, con el nombre del dueño de la tabla nueva, y sin descontarle al chofer si le paga directo al dueño.
create or replace function public.registrar_movimiento_duenio(p_duenio bigint, p_tipo text, p_monto numeric, p_fecha date,
  p_motivo text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto;
  v_nombre text;
  v_directo boolean;
  v_ajuste bigint;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  select * into v_auto from public.duenios_auto where id = p_duenio;
  if not found then raise exception 'No existe ese dueño.'; end if;
  if p_tipo not in ('pago', 'pago_chofer', 'fijar') then raise exception 'Tipo de movimiento desconocido.'; end if;
  if p_monto is null or (p_tipo <> 'fijar' and p_monto <= 0) then raise exception 'Escribí el monto.'; end if;
  select nombre into v_nombre from public.duenios where id = v_auto.duenio_id;
  select coalesce(duenio_directo, false) into v_directo from public.comisiones where chofer_id = v_auto.chofer_id;

  if p_tipo = 'pago_chofer' and not coalesce(v_directo, false) then
    insert into public.ajustes_saldo (chofer_id, fecha, tipo, monto, motivo)
    values (v_auto.chofer_id, coalesce(p_fecha, current_date), 'sumar', -p_monto,
            'Le pagó directo a ' || v_nombre || coalesce(' — ' || nullif(btrim(p_motivo), ''), ''))
    returning id into v_ajuste;
  end if;
  insert into public.movimientos_duenio (duenio_id, fecha, tipo, monto, motivo, ajuste_id)
  values (p_duenio, coalesce(p_fecha, current_date), p_tipo, p_monto, nullif(btrim(p_motivo), ''), v_ajuste);
end;
$$;

revoke execute on function public.agregar_duenio_auto(uuid, text) from public, anon;
grant execute on function public.agregar_duenio_auto(uuid, text) to authenticated;
revoke execute on function public.sacar_duenio_auto(bigint) from public, anon;
grant execute on function public.sacar_duenio_auto(bigint) to authenticated;
