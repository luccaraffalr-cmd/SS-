-- 084: la copia de cada noche (083) suma las cuentas de los choferes y de los dueños de los autos (23/12/2026).
-- La función "backup" calcula los saldos con las mismas cuentas de la app (src/cuentas.js) y escribe los ajustes, los pagos y los
-- gastos uno por uno, para poder rearmar todo si hiciera falta.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

-- Todo lo de los choferes y los dueños. Solo para la función (service_role), nunca para los usuarios.
-- "choferes": lo mismo que saldos_choferes (073), pero desde el 19/10/2026 (como cuentas_chofer), para que las cuentas de los
-- dueños tengan todos los días aunque al chofer se le haya fijado el saldo después.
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
                                          'monto', g.monto, 'motivo', g.motivo, 'quien', q.nombre, 'creado_en', g.creado_en)
                       order by g.fecha, g.id)
      from public.gastos_auto g left join public.perfiles q on q.id = g.creado_por), '[]'::jsonb)
  );
$$;
revoke execute on function public.backup_choferes() from public, anon, authenticated;
grant execute on function public.backup_choferes() to service_role;

notify pgrst, 'reload schema';
