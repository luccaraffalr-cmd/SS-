-- 073: dueños de los autos y cargas de nafta (pedido del 17/12/2026).
-- 1) Choferes con auto de otro dueño que le pagan directo al dueño (comisiones.duenio_directo): la parte del dueño se calcula y
--    se muestra, pero no se suma a lo que le deben a la remisería.
-- 2) Los dueños de un auto (duenios_auto), cuando la parte del dueño pasa por la remisería (el auto de un chofer con tres dueños):
--    lo del dueño se reparte en partes iguales y se anota en el día del viaje. Lo que se le va dando a cada uno va en
--    movimientos_duenio. Solo lo ve y lo toca el admin.
-- 3) Cargas de nafta (cargas_nafta): el chofer carga cada vez que pone nafta, con la foto del ticket (o el ticket digital).
--    Ya no se carga por viaje: cuenta en el día de la carga, igual que antes la nafta del viaje (ganancia = total − comisión − nafta).
-- Las cuentas las arma src/cuentas.js. Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.comisiones add column duenio_directo boolean not null default false;

---------------------------------------------------------------------------
-- Dueños de los autos y lo que se les va pagando
---------------------------------------------------------------------------

create table public.duenios_auto (
  id         bigint generated always as identity primary key,
  chofer_id  uuid not null references public.perfiles (id) on delete cascade,
  nombre     text not null check (btrim(nombre) <> ''),
  creado_en  timestamptz not null default now()
);
create index duenios_auto_chofer on public.duenios_auto (chofer_id);
alter table public.duenios_auto enable row level security;
create policy "admin gestiona duenios del auto" on public.duenios_auto
  for all to authenticated using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

create table public.movimientos_duenio (
  id         bigint generated always as identity primary key,
  duenio_id  bigint not null references public.duenios_auto (id) on delete cascade,
  fecha      date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  -- pago: se le dio plata (resta de lo que le falta cobrar). pago_chofer: se la pagó el chofer directo (también le resta al
  -- chofer, con un ajuste de su saldo: ajuste_id). fijar: lo que le falta cobrar al empezar ese día (saldo inicial).
  tipo       text not null check (tipo in ('pago', 'pago_chofer', 'fijar')),
  monto      numeric(12, 2) not null,
  motivo     text,
  ajuste_id  bigint references public.ajustes_saldo (id) on delete cascade,
  creado_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index movimientos_duenio_duenio on public.movimientos_duenio (duenio_id, fecha);
alter table public.movimientos_duenio enable row level security;
create policy "admin ve movimientos de duenios" on public.movimientos_duenio
  for select to authenticated using (public.mi_rol() = 'admin');

-- Se registran por acá: si lo pagó el chofer, también se le descuenta de lo que debe (con un ajuste que él ve).
create function public.registrar_movimiento_duenio(p_duenio bigint, p_tipo text, p_monto numeric, p_fecha date,
  p_motivo text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_duenio public.duenios_auto;
  v_ajuste bigint;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  select * into v_duenio from public.duenios_auto where id = p_duenio;
  if not found then raise exception 'No existe ese dueño.'; end if;
  if p_tipo not in ('pago', 'pago_chofer', 'fijar') then raise exception 'Tipo de movimiento desconocido.'; end if;
  if p_monto is null or (p_tipo <> 'fijar' and p_monto <= 0) then raise exception 'Escribí el monto.'; end if;

  if p_tipo = 'pago_chofer' then
    insert into public.ajustes_saldo (chofer_id, fecha, tipo, monto, motivo)
    values (v_duenio.chofer_id, coalesce(p_fecha, current_date), 'sumar', -p_monto,
            'Le pagó directo a ' || v_duenio.nombre || coalesce(' — ' || nullif(btrim(p_motivo), ''), ''))
    returning id into v_ajuste;
  end if;
  insert into public.movimientos_duenio (duenio_id, fecha, tipo, monto, motivo, ajuste_id)
  values (p_duenio, coalesce(p_fecha, current_date), p_tipo, p_monto, nullif(btrim(p_motivo), ''), v_ajuste);
end;
$$;

-- Al borrar uno que pagó el chofer, se borra también el ajuste de su saldo (y al revés, por el "on delete cascade").
create function public.borrar_movimiento_duenio(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_ajuste bigint;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  select ajuste_id into v_ajuste from public.movimientos_duenio where id = p_id;
  if v_ajuste is not null then delete from public.ajustes_saldo where id = v_ajuste;
  else delete from public.movimientos_duenio where id = p_id;
  end if;
end;
$$;

revoke execute on function public.registrar_movimiento_duenio(bigint, text, numeric, date, text) from public, anon;
grant execute on function public.registrar_movimiento_duenio(bigint, text, numeric, date, text) to authenticated;
revoke execute on function public.borrar_movimiento_duenio(bigint) from public, anon;
grant execute on function public.borrar_movimiento_duenio(bigint) to authenticated;

---------------------------------------------------------------------------
-- Cargas de nafta, con el ticket
---------------------------------------------------------------------------

create table public.cargas_nafta (
  id         bigint generated always as identity primary key,
  chofer_id  uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  fecha      date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  monto      numeric(12, 2) not null check (monto > 0),
  ticket     text not null, -- la foto o el archivo, en la carpeta privada "adjuntos" (chofer/<su id>/nafta/…)
  nota       text,
  creado_en  timestamptz not null default now()
);
create index cargas_nafta_chofer on public.cargas_nafta (chofer_id, fecha);
alter table public.cargas_nafta enable row level security;
create policy "el chofer y el admin ven las cargas de nafta" on public.cargas_nafta
  for select to authenticated using (chofer_id = auth.uid() or public.mi_rol() = 'admin');
create policy "el chofer carga su nafta" on public.cargas_nafta
  for insert to authenticated
  with check (chofer_id = auth.uid() and ticket like 'chofer/' || auth.uid()::text || '/%');
-- Si se equivocó, la puede borrar el mismo día; después, solo el admin.
create policy "borrar cargas de nafta" on public.cargas_nafta
  for delete to authenticated
  using (public.mi_rol() = 'admin' or (chofer_id = auth.uid() and creado_en > now() - interval '1 day'));

-- El chofer ve lo que subió a su carpeta (los tickets de la nafta y sus audios).
create policy "chofer ve sus archivos" on storage.objects
  for select to authenticated
  using (bucket_id = 'adjuntos' and name like 'chofer/' || auth.uid()::text || '/%');

---------------------------------------------------------------------------
-- Las cuentas, con las cargas de nafta y si le paga directo al dueño
---------------------------------------------------------------------------

create or replace function public.cuentas_chofer(p_chofer uuid default null)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_chofer uuid := coalesce(p_chofer, auth.uid());
  v_desde constant date := '2026-10-19';
begin
  if auth.uid() is null or (v_chofer <> auth.uid() and coalesce(public.mi_rol(), '') <> 'admin') then
    raise exception 'No tenés permiso para ver estas cuentas.';
  end if;

  return jsonb_build_object(
    'desde', v_desde,
    'comision', (select porcentaje from public.comisiones where chofer_id = v_chofer),
    'parte_duenio', (select parte_duenio from public.comisiones where chofer_id = v_chofer),
    'duenio_directo', coalesce((select duenio_directo from public.comisiones where chofer_id = v_chofer), false),
    'viajes', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cuando)
      from (
        select v.id, f.cuando, (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date as dia,
               v.cliente_nombre, v.origen, v.destino, v.forma_pago, coalesce(c.nombre, v.cuenta_otro) as cuenta,
               v.importe, v.demora, v.peaje, v.nafta, coalesce(v.comision_porcentaje, 20) as comision
        from public.viajes v
        -- La fecha del viaje, como en la planilla: la de presentación si es programado; si no, cuando salió a hacerlo.
        cross join lateral (select case when v.tipo = 'programado' and v.hora_presentacion is not null
                                        then v.hora_presentacion else coalesce(v.iniciado_en, v.hora_asignacion) end as cuando) f
        left join public.cuentas_corrientes c on c.id = v.cuenta_id
        where v.chofer_id = v_chofer and v.estado = 'finalizado' and v.pago_cargado_en is not null
          and (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date >= v_desde
      ) x), '[]'::jsonb),
    'ajustes', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'dia', a.fecha, 'tipo', a.tipo, 'monto', a.monto, 'motivo', a.motivo,
                                          'creado_en', a.creado_en) order by a.fecha, a.creado_en)
      from public.ajustes_saldo a where a.chofer_id = v_chofer), '[]'::jsonb),
    'cargas', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'dia', n.fecha, 'monto', n.monto, 'ticket', n.ticket, 'nota', n.nota,
                                          'creado_en', n.creado_en) order by n.fecha, n.creado_en)
      from public.cargas_nafta n where n.chofer_id = v_chofer and n.fecha >= v_desde), '[]'::jsonb)
  );
end;
$$;

create or replace function public.saldos_choferes()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso para ver estas cuentas.'; end if;
  return (
    with ch as (
      select p.id, p.nombre, p.activo, co.parte_duenio, coalesce(co.duenio_directo, false) as duenio_directo,
             coalesce((select max(a.fecha) from public.ajustes_saldo a where a.chofer_id = p.id and a.tipo = 'fijar'), date '2026-10-19') as desde
      from public.perfiles p left join public.comisiones co on co.chofer_id = p.id
      where p.rol::text = 'chofer' or p.maneja),
    v as (
      select chofer_id, dia, forma_pago, porcentaje as comision, sum(importe) as importe, sum(demora) as demora, sum(peaje) as peaje,
             sum(nafta) as nafta
      from public.viajes_cobrados() group by 1, 2, 3, 4)
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', ch.id, 'nombre', ch.nombre, 'activo', ch.activo, 'parte_duenio', ch.parte_duenio, 'duenio_directo', ch.duenio_directo,
      'viajes', coalesce((select jsonb_agg(to_jsonb(v) - 'chofer_id') from v where v.chofer_id = ch.id and v.dia >= ch.desde), '[]'::jsonb),
      'ajustes', coalesce((select jsonb_agg(jsonb_build_object('dia', a.fecha, 'tipo', a.tipo, 'monto', a.monto) order by a.fecha, a.creado_en)
                           from public.ajustes_saldo a where a.chofer_id = ch.id and a.fecha >= ch.desde), '[]'::jsonb),
      'cargas', coalesce((select jsonb_agg(jsonb_build_object('dia', n.fecha, 'monto', n.monto))
                          from public.cargas_nafta n where n.chofer_id = ch.id and n.fecha >= ch.desde), '[]'::jsonb)) order by ch.nombre), '[]'::jsonb)
    from ch);
end;
$$;

notify pgrst, 'reload schema';
