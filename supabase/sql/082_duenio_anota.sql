-- 082: los dueños de los autos anotan en su propia cuenta (pedido del 23/12/2026): lo que cobraron y los gastos del auto que
-- pagaron. Cuenta enseguida (sin aprobación) y a los admins les llega un aviso. Cada uno puede borrar solo lo que anotó él.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

-- El auto (duenios_auto) de este dueño, o error.
create function public.auto_del_duenio(p_auto bigint)
returns public.duenios_auto
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto;
begin
  if coalesce(public.mi_rol(), '') <> 'duenio' then raise exception 'No tenés permiso.'; end if;
  select a.* into v_auto from public.duenios_auto a join public.duenios d on d.id = a.duenio_id
  where a.id = p_auto and d.perfil_id = auth.uid();
  if v_auto.id is null then raise exception 'No tenés permiso.'; end if;
  return v_auto;
end;
$$;
revoke execute on function public.auto_del_duenio(bigint) from public, anon, authenticated;

-- El aviso a los admins.
create function public.avisar_anotacion_duenio(p_auto public.duenios_auto, p_titulo text, p_cuerpo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_duenio text := (select nombre from public.duenios where id = p_auto.duenio_id);
  v_chofer text := (select nombre from public.perfiles where id = p_auto.chofer_id);
begin
  for a in select id from public.perfiles where rol = 'admin' and activo loop
    perform public.enviar_aviso(null, a.id, v_duenio || ' ' || p_titulo, 'Auto de ' || v_chofer || E'\n' || p_cuerpo,
      'duenio-' || p_auto.id || '-' || extract(epoch from now())::bigint);
  end loop;
end;
$$;
revoke execute on function public.avisar_anotacion_duenio(public.duenios_auto, text, text) from public, anon, authenticated;

-- 💵 Lo que cobró: si el chofer le paga directo, "Le pagó el chofer"; si no, "Se le dio plata". Al chofer no se le toca nada.
create function public.duenio_anotar_pago(p_auto bigint, p_monto numeric, p_fecha date, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto := public.auto_del_duenio(p_auto);
  v_directo boolean := coalesce((select duenio_directo from public.comisiones where chofer_id = v_auto.chofer_id), false);
begin
  if p_monto is null or p_monto <= 0 then raise exception 'Escribí el monto.'; end if;
  if p_fecha is null or p_fecha > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Elegí un día que ya haya pasado.';
  end if;
  insert into public.movimientos_duenio (duenio_id, fecha, tipo, monto, motivo, creado_por)
  values (p_auto, p_fecha, case when v_directo then 'pago_chofer' else 'pago' end, p_monto, nullif(btrim(p_motivo), ''), auth.uid());
  perform public.avisar_anotacion_duenio(v_auto, 'anotó un pago: $' || replace(to_char(p_monto, 'FM999G999G990'), ',', '.'),
    'Día ' || to_char(p_fecha, 'DD/MM') || coalesce(' — ' || nullif(btrim(p_motivo), ''), ''));
end;
$$;

-- 🔧 Un gasto del auto que pagó: entre todos los dueños del auto, o solo de él (como lo anota el admin: SQL 076 y 078).
create function public.duenio_anotar_gasto(p_auto bigint, p_monto numeric, p_fecha date, p_motivo text, p_solo_yo boolean default false)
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
  if p_fecha is null or p_fecha > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Elegí un día que ya haya pasado.';
  end if;
  insert into public.gastos_auto (chofer_id, duenio_id, fecha, monto, motivo, creado_por)
  values (v_auto.chofer_id, case when p_solo_yo and v_cuantos > 1 then p_auto end, p_fecha, p_monto, btrim(p_motivo), auth.uid());
  perform public.avisar_anotacion_duenio(v_auto, 'anotó un gasto: ' || btrim(p_motivo) || ' $' || replace(to_char(p_monto, 'FM999G999G990'), ',', '.'),
    'Día ' || to_char(p_fecha, 'DD/MM') || case when v_cuantos > 1 then
      case when p_solo_yo then ' — solo de él' else ' — entre los ' || v_cuantos end else '' end);
end;
$$;

-- Borrar lo que anotó él mismo (un pago: 'pago'; un gasto: 'gasto').
create function public.duenio_borrar(p_que text, p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auto public.duenios_auto;
  v_texto text;
begin
  if coalesce(public.mi_rol(), '') <> 'duenio' then raise exception 'No tenés permiso.'; end if;
  if p_que = 'pago' then
    delete from public.movimientos_duenio m where m.id = p_id and m.creado_por = auth.uid() and m.ajuste_id is null
    returning 'un pago de $' || replace(to_char(m.monto, 'FM999G999G990'), ',', '.'), m.duenio_id into v_texto, v_auto.id;
  elsif p_que = 'gasto' then
    delete from public.gastos_auto g where g.id = p_id and g.creado_por = auth.uid()
    returning 'el gasto ' || g.motivo || ' $' || replace(to_char(g.monto, 'FM999G999G990'), ',', '.'),
      (select a.id from public.duenios_auto a join public.duenios d on d.id = a.duenio_id
       where a.chofer_id = g.chofer_id and d.perfil_id = auth.uid())
    into v_texto, v_auto.id;
  end if;
  if v_texto is null then raise exception 'Eso no lo podés borrar.'; end if;
  select * into v_auto from public.duenios_auto where id = v_auto.id;
  perform public.avisar_anotacion_duenio(v_auto, 'borró ' || v_texto, 'Lo había anotado él.');
end;
$$;

revoke execute on function public.duenio_anotar_pago(bigint, numeric, date, text) from public, anon;
grant execute on function public.duenio_anotar_pago(bigint, numeric, date, text) to authenticated;
revoke execute on function public.duenio_anotar_gasto(bigint, numeric, date, text, boolean) from public, anon;
grant execute on function public.duenio_anotar_gasto(bigint, numeric, date, text, boolean) to authenticated;
revoke execute on function public.duenio_borrar(text, bigint) from public, anon;
grant execute on function public.duenio_borrar(text, bigint) to authenticated;

-- La cuenta del dueño (079), ahora con quién anotó cada pago y gasto ("mio": lo anotó él; "anoto": el dueño que lo anotó).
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
                                              'monto', g.monto, 'motivo', g.motivo, 'mio', g.creado_por = auth.uid(),
                                              'anoto', (select d3.nombre from public.duenios d3 where d3.perfil_id = g.creado_por))
                           order by g.fecha, g.id)
          from public.gastos_auto g where g.chofer_id = a.chofer_id and (g.duenio_id is null or g.duenio_id = a.id)), '[]'::jsonb)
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

