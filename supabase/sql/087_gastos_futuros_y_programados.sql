-- 087: gastos de los autos para más adelante y gastos que se repiten (pedido del 23/12/2026, para las cuentas de los dueños).
--  - Un gasto con un día que todavía no llegó no cuenta: se ve en "Próximos" y cuenta solo el día que llega (como los préstamos
--    por vencer de los choferes).
--  - Gastos programados (gastos_fijos): se repiten cada tantos días, semanas o meses desde el primer día (ej.: el seguro, todos
--    los meses el 5), hasta un día o sin fin. Se anotan solos ese día a las 0:05 (cron "gastos-fijos"), como un gasto común
--    (el de ese día se puede borrar; cambiar el monto de la serie cambia los que vienen).
--  - Cada gasto puede sumarle al dueño (lo pagó el dueño y la remisería se lo devuelve, como hasta ahora) o descontarle (lo pagó
--    la remisería): gastos_auto.descuenta.
--  - Los anotan y programan los admins y también los dueños desde su cuenta (a los admins les llega un aviso, como en 082).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.gastos_auto add column descuenta boolean not null default false;

create table public.gastos_fijos (
  id         bigint generated always as identity primary key,
  chofer_id  uuid not null references public.perfiles (id) on delete cascade, -- el auto que maneja ese chofer
  duenio_id  bigint references public.duenios_auto (id) on delete cascade,    -- solo de ese dueño; null: de todos los del auto
  monto      numeric(12, 2) not null check (monto > 0),
  motivo     text not null check (btrim(motivo) <> ''),
  descuenta  boolean not null default false,
  cada       int not null check (cada between 1 and 365),
  unidad     text not null check (unidad in ('dia', 'semana', 'mes')),
  desde      date not null,           -- el primero
  hasta      date,                    -- el último posible (null: sin fin)
  veces      int not null default 0,  -- cuántos se anotaron ya
  proxima    date not null,           -- el que viene
  creado_por uuid default auth.uid(),
  creado_en  timestamptz not null default now(),
  check (hasta is null or hasta >= desde)
);
create index gastos_fijos_proxima on public.gastos_fijos (proxima);
alter table public.gastos_fijos enable row level security;
create policy "admin ve gastos fijos" on public.gastos_fijos
  for select to authenticated using ((select public.mi_rol()) = 'admin');

-- De qué serie salió cada gasto.
alter table public.gastos_auto add column fijo_id bigint references public.gastos_fijos (id) on delete set null;

-- El n-ésimo (desde 0) de una serie. Siempre contado desde el primero: así el 31 de cada mes no se corre al 28 después de febrero.
create function public.fecha_gasto_fijo(p_desde date, p_cada int, p_unidad text, p_n int)
returns date
language sql immutable
as $$
  select (p_desde + case p_unidad when 'dia' then make_interval(days => p_cada * p_n)
                                  when 'semana' then make_interval(weeks => p_cada * p_n)
                                  else make_interval(months => p_cada * p_n) end)::date
$$;

-- Anota los gastos programados que ya llegaron (cron de las 0:05 y al programar uno que empieza hoy).
create function public.anotar_gastos_fijos()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.gastos_fijos;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  for f in select * from public.gastos_fijos where proxima <= hoy and (hasta is null or proxima <= hasta) for update skip locked loop
    while f.proxima <= hoy and (f.hasta is null or f.proxima <= f.hasta) loop
      insert into public.gastos_auto (chofer_id, duenio_id, fecha, monto, motivo, descuenta, creado_por, fijo_id)
      values (f.chofer_id, f.duenio_id, f.proxima, f.monto, f.motivo, f.descuenta, f.creado_por, f.id);
      f.veces := f.veces + 1;
      f.proxima := public.fecha_gasto_fijo(f.desde, f.cada, f.unidad, f.veces);
    end loop;
    update public.gastos_fijos set veces = f.veces, proxima = f.proxima where id = f.id;
  end loop;
end;
$$;
revoke execute on function public.anotar_gastos_fijos() from public, anon, authenticated;
select cron.schedule('gastos-fijos', '5 3 * * *', 'select public.anotar_gastos_fijos()'); -- 3:05 UTC = 0:05 en Argentina

-- El auto (duenios_auto) sobre el que puede anotar quien llama: el admin, cualquiera; el dueño, solo los suyos (082).
create function public.auto_para_anotar(p_auto bigint)
returns public.duenios_auto
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto;
begin
  if coalesce(public.mi_rol(), '') = 'admin' then
    select * into v_auto from public.duenios_auto where id = p_auto;
    if v_auto.id is null then raise exception 'No se encontró el auto: recargá la pantalla.'; end if;
    return v_auto;
  end if;
  return public.auto_del_duenio(p_auto);
end;
$$;
revoke execute on function public.auto_para_anotar(bigint) from public, anon, authenticated;

create function public.texto_cada(p_cada int, p_unidad text, p_desde date)
returns text
language sql immutable
as $$
  select case when p_cada = 1 then case p_unidad when 'dia' then 'todos los días' when 'semana' then 'todas las semanas'
                                                 else 'todos los meses el ' || extract(day from p_desde) end
              else 'cada ' || p_cada || ' ' || case p_unidad when 'dia' then 'días' when 'semana' then 'semanas' else 'meses' end end
$$;

-- 🔁 Programar un gasto que se repite.
create function public.programar_gasto(p_auto bigint, p_monto numeric, p_motivo text, p_descuenta boolean, p_solo boolean,
  p_desde date, p_cada int, p_unidad text, p_hasta date default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto := public.auto_para_anotar(p_auto);
  v_cuantos int := (select count(*) from public.duenios_auto where chofer_id = v_auto.chofer_id);
begin
  if nullif(btrim(p_motivo), '') is null then raise exception 'Escribí de qué es el gasto.'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'Escribí el monto.'; end if;
  if p_desde is null or p_desde < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'El primer día tiene que ser hoy o más adelante.';
  end if;
  if p_cada is null or p_cada < 1 or p_cada > 365 then raise exception 'Elegí cada cuánto se repite.'; end if;
  if p_unidad not in ('dia', 'semana', 'mes') then raise exception 'Elegí cada cuánto se repite.'; end if;
  if p_hasta is not null and p_hasta < p_desde then raise exception 'El último día no puede ser antes del primero.'; end if;
  insert into public.gastos_fijos (chofer_id, duenio_id, monto, motivo, descuenta, cada, unidad, desde, hasta, proxima, creado_por)
  values (v_auto.chofer_id, case when p_solo and v_cuantos > 1 then p_auto end, p_monto, btrim(p_motivo), coalesce(p_descuenta, false),
          p_cada, p_unidad, p_desde, p_hasta, p_desde, auth.uid());
  perform public.anotar_gastos_fijos();
  if public.mi_rol() = 'duenio' then
    perform public.avisar_anotacion_duenio(v_auto, 'programó un gasto: ' || btrim(p_motivo) || ' $'
      || replace(to_char(p_monto, 'FM999G999G990'), ',', '.'),
      initcap(public.texto_cada(p_cada, p_unidad, p_desde)) || ', desde el ' || to_char(p_desde, 'DD/MM')
      || coalesce(' hasta el ' || to_char(p_hasta, 'DD/MM/YYYY'), ''));
  end if;
end;
$$;

-- Cambiar el monto de los que vienen (los ya anotados no se tocan) o borrar la serie (null). El dueño, solo las que programó él.
create function public.cambiar_gasto_fijo(p_id bigint, p_monto numeric default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.gastos_fijos;
  v_auto public.duenios_auto;
begin
  select * into f from public.gastos_fijos where id = p_id;
  if f.id is null then raise exception 'No se encontró: recargá la pantalla.'; end if;
  if coalesce(public.mi_rol(), '') = 'duenio' then
    if f.creado_por is distinct from auth.uid() then raise exception 'Eso no lo podés cambiar.'; end if;
    select a.* into v_auto from public.duenios_auto a join public.duenios d on d.id = a.duenio_id
    where a.chofer_id = f.chofer_id and d.perfil_id = auth.uid();
  elsif coalesce(public.mi_rol(), '') <> 'admin' then
    raise exception 'No tenés permiso.';
  end if;
  if p_monto is null then
    delete from public.gastos_fijos where id = p_id;
  elsif p_monto <= 0 then
    raise exception 'Escribí el monto.';
  else
    update public.gastos_fijos set monto = p_monto where id = p_id;
  end if;
  if v_auto.id is not null then
    perform public.avisar_anotacion_duenio(v_auto,
      case when p_monto is null then 'borró el gasto programado ' || f.motivo
           else 'cambió el gasto programado ' || f.motivo || ': ahora $' || replace(to_char(p_monto, 'FM999G999G990'), ',', '.') end,
      initcap(public.texto_cada(f.cada, f.unidad, f.desde)) || '. Lo había programado él.');
  end if;
end;
$$;

-- El gasto que anota el dueño (082): ahora también para más adelante, y que le descuente (lo pagó la remisería).
drop function public.duenio_anotar_gasto(bigint, numeric, date, text, boolean);
create function public.duenio_anotar_gasto(p_auto bigint, p_monto numeric, p_fecha date, p_motivo text, p_solo_yo boolean default false,
  p_descuenta boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto := public.auto_del_duenio(p_auto);
  v_cuantos int := (select count(*) from public.duenios_auto where chofer_id = v_auto.chofer_id);
begin
  if nullif(btrim(p_motivo), '') is null then raise exception 'Escribí de qué es el gasto.'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'Escribí el monto.'; end if;
  if p_fecha is null then raise exception 'Elegí el día.'; end if;
  insert into public.gastos_auto (chofer_id, duenio_id, fecha, monto, motivo, descuenta, creado_por)
  values (v_auto.chofer_id, case when p_solo_yo and v_cuantos > 1 then p_auto end, p_fecha, p_monto, btrim(p_motivo),
          coalesce(p_descuenta, false), auth.uid());
  perform public.avisar_anotacion_duenio(v_auto, 'anotó un gasto: ' || btrim(p_motivo) || ' $' || replace(to_char(p_monto, 'FM999G999G990'), ',', '.'),
    'Día ' || to_char(p_fecha, 'DD/MM') || case when p_descuenta then ' — lo pagó la remisería' else '' end
    || case when v_cuantos > 1 then case when p_solo_yo then ' — solo de él' else ' — entre los ' || v_cuantos end else '' end);
end;
$$;

revoke execute on function public.programar_gasto(bigint, numeric, text, boolean, boolean, date, int, text, date) from public, anon;
grant execute on function public.programar_gasto(bigint, numeric, text, boolean, boolean, date, int, text, date) to authenticated;
revoke execute on function public.cambiar_gasto_fijo(bigint, numeric) from public, anon;
grant execute on function public.cambiar_gasto_fijo(bigint, numeric) to authenticated;
revoke execute on function public.duenio_anotar_gasto(bigint, numeric, date, text, boolean, boolean) from public, anon;
grant execute on function public.duenio_anotar_gasto(bigint, numeric, date, text, boolean, boolean) to authenticated;

-- La cuenta del dueño (082) con "descuenta" en cada gasto y los gastos programados de cada auto ("fijos").
create or replace function public.cuenta_de_duenio(p_duenio bigint default null)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_duenio public.duenios;
begin
  if p_duenio is not null and coalesce(public.mi_rol(), '') = 'admin' then
    select * into v_duenio from public.duenios where id = p_duenio;
  elsif coalesce(public.mi_rol(), '') = 'duenio' then
    select * into v_duenio from public.duenios where perfil_id = auth.uid();
  else
    raise exception 'No tenés permiso.';
  end if;
  if v_duenio.id is null then raise exception 'Tu usuario todavía no está unido a tu cuenta. Avisale a la remisería.'; end if;

  return jsonb_build_object(
    'nombre', v_duenio.nombre,
    'autos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'chofer_id', a.chofer_id,
        'chofer', p.nombre,
        'parte_duenio', co.parte_duenio,
        'duenio_directo', coalesce(co.duenio_directo, false),
        'otros', coalesce((select jsonb_agg(d2.nombre order by d2.nombre) from public.duenios_auto a2
                           join public.duenios d2 on d2.id = a2.duenio_id
                           where a2.chofer_id = a.chofer_id and a2.id <> a.id), '[]'::jsonb),
        'viajes', coalesce((
          select jsonb_agg(to_jsonb(x) order by x.dia)
          from (
            select (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date as dia, v.forma_pago,
                   v.importe, v.demora, v.peaje, v.nafta, coalesce(v.comision_porcentaje, 20) as comision
            from public.viajes v
            -- La fecha del viaje, como en cuentas_chofer (073).
            cross join lateral (select case when v.tipo = 'programado' and v.hora_presentacion is not null
                                            then v.hora_presentacion else coalesce(v.iniciado_en, v.hora_asignacion) end as cuando) f
            where v.chofer_id = a.chofer_id and v.estado = 'finalizado' and v.pago_cargado_en is not null
              and (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date >= d.desde
          ) x), '[]'::jsonb),
        'cargas', coalesce((
          select jsonb_agg(jsonb_build_object('id', n.id, 'dia', n.fecha, 'monto', n.monto, 'ticket', n.ticket, 'nota', n.nota)
                           order by n.fecha, n.creado_en)
          from public.cargas_nafta n where n.chofer_id = a.chofer_id and n.fecha >= d.desde), '[]'::jsonb),
        'movimientos', coalesce((
          select jsonb_agg(jsonb_build_object('id', m.id, 'duenio_id', m.duenio_id, 'fecha', m.fecha, 'tipo', m.tipo,
                                              'monto', m.monto, 'motivo', m.motivo, 'mio', m.creado_por = auth.uid(),
                                              'anoto', (select d3.nombre from public.duenios d3 where d3.perfil_id = m.creado_por))
                           order by m.fecha, m.id)
          from public.movimientos_duenio m where m.duenio_id = a.id), '[]'::jsonb),
        'gastos', coalesce((
          select jsonb_agg(jsonb_build_object('id', g.id, 'chofer_id', g.chofer_id, 'duenio_id', g.duenio_id, 'fecha', g.fecha,
                                              'monto', g.monto, 'motivo', g.motivo, 'descuenta', g.descuenta, 'mio', g.creado_por = auth.uid(),
                                              'anoto', (select d3.nombre from public.duenios d3 where d3.perfil_id = g.creado_por))
                           order by g.fecha, g.id)
          from public.gastos_auto g where g.chofer_id = a.chofer_id and (g.duenio_id is null or g.duenio_id = a.id)), '[]'::jsonb),
        'fijos', coalesce((
          select jsonb_agg(jsonb_build_object('id', f.id, 'duenio_id', f.duenio_id, 'monto', f.monto, 'motivo', f.motivo,
                                              'descuenta', f.descuenta, 'cada', f.cada, 'unidad', f.unidad, 'desde', f.desde,
                                              'proxima', f.proxima, 'hasta', f.hasta, 'mio', f.creado_por = auth.uid(),
                                              'anoto', (select d3.nombre from public.duenios d3 where d3.perfil_id = f.creado_por))
                           order by f.proxima, f.id)
          from public.gastos_fijos f where f.chofer_id = a.chofer_id and (f.duenio_id is null or f.duenio_id = a.id)
            and (f.hasta is null or f.proxima <= f.hasta)), '[]'::jsonb)
      ) order by p.nombre)
      from public.duenios_auto a
      join public.perfiles p on p.id = a.chofer_id
      left join public.comisiones co on co.chofer_id = a.chofer_id
      -- Desde cuándo cuenta (como cuentaDelDuenio): el último saldo inicial, o el 15/12/2026.
      cross join lateral (select coalesce((select max(m.fecha) from public.movimientos_duenio m
                                           where m.duenio_id = a.id and m.tipo = 'fijar'), date '2026-12-15') as desde) d
      where a.duenio_id = v_duenio.id), '[]'::jsonb)
  );
end;
$$;

-- El backup (084) con "descuenta" y los gastos programados.
create or replace function public.backup_choferes()
returns jsonb
language sql
stable security definer
set search_path = public
as $$
  with v as (
    select chofer_id, dia, forma_pago, porcentaje as comision, sum(importe) as importe, sum(demora) as demora, sum(peaje) as peaje,
           sum(nafta) as nafta
    from public.viajes_cobrados() group by 1, 2, 3, 4)
  select jsonb_build_object(
    'choferes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'nombre', p.nombre, 'activo', p.activo, 'parte_duenio', co.parte_duenio,
        'duenio_directo', coalesce(co.duenio_directo, false),
        'viajes', coalesce((select jsonb_agg(to_jsonb(v) - 'chofer_id') from v where v.chofer_id = p.id), '[]'::jsonb),
        'ajustes', coalesce((select jsonb_agg(jsonb_build_object('dia', a.fecha, 'tipo', a.tipo, 'monto', a.monto) order by a.fecha, a.creado_en)
                             from public.ajustes_saldo a where a.chofer_id = p.id), '[]'::jsonb),
        'cargas', coalesce((select jsonb_agg(jsonb_build_object('dia', n.fecha, 'monto', n.monto))
                            from public.cargas_nafta n where n.chofer_id = p.id and n.fecha >= date '2026-10-19'), '[]'::jsonb))
        order by p.nombre)
      from public.perfiles p left join public.comisiones co on co.chofer_id = p.id
      where p.rol::text = 'chofer' or p.maneja), '[]'::jsonb),
    'ajustes', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'chofer', p.nombre, 'fecha', a.fecha, 'tipo', a.tipo, 'monto', a.monto,
                                          'motivo', a.motivo, 'quien', q.nombre, 'creado_en', a.creado_en) order by p.nombre, a.fecha, a.id)
      from public.ajustes_saldo a join public.perfiles p on p.id = a.chofer_id left join public.perfiles q on q.id = a.creado_por),
      '[]'::jsonb),
    'duenios_auto', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'chofer_id', x.chofer_id, 'chofer', p.nombre, 'duenio_id', x.duenio_id,
                                          'duenio', d.nombre) order by d.nombre, p.nombre)
      from public.duenios_auto x join public.duenios d on d.id = x.duenio_id join public.perfiles p on p.id = x.chofer_id),
      '[]'::jsonb),
    'movimientos_duenio', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'duenio_id', m.duenio_id, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto,
                                          'motivo', m.motivo, 'quien', q.nombre, 'creado_en', m.creado_en) order by m.fecha, m.id)
      from public.movimientos_duenio m left join public.perfiles q on q.id = m.creado_por), '[]'::jsonb),
    'gastos_auto', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'chofer_id', g.chofer_id, 'duenio_id', g.duenio_id, 'fecha', g.fecha,
                                          'monto', g.monto, 'motivo', g.motivo, 'descuenta', g.descuenta, 'quien', q.nombre,
                                          'creado_en', g.creado_en)
                       order by g.fecha, g.id)
      from public.gastos_auto g left join public.perfiles q on q.id = g.creado_por), '[]'::jsonb),
    'gastos_fijos', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'chofer_id', f.chofer_id, 'duenio_id', f.duenio_id, 'monto', f.monto,
                                          'motivo', f.motivo, 'descuenta', f.descuenta, 'cada', f.cada, 'unidad', f.unidad,
                                          'desde', f.desde, 'proxima', f.proxima, 'hasta', f.hasta, 'quien', q.nombre)
                       order by f.proxima, f.id)
      from public.gastos_fijos f left join public.perfiles q on q.id = f.creado_por
      where f.hasta is null or f.proxima <= f.hasta), '[]'::jsonb)
  );
$$;

notify pgrst, 'reload schema';
