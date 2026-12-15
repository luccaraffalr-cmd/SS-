-- 064: choferes que no son dueños del auto (14/12/2026). Como en su hoja de la planilla: la ganancia (total − comisión − nafta) se
-- reparte con el dueño del auto (parte_duenio = el % del dueño, ej. 50), los peajes son del auto, y lo del dueño (su parte + los
-- peajes) se suma al saldo del chofer: el chofer cobró la plata y se la entrega a la remisería, que se la pasa al dueño.
-- Vacío = el auto es suyo (como hasta ahora). Va en "comisiones" porque es plata: lo ven el admin y el propio chofer.
-- Las cuentas las arma src/cuentas.js. Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.comisiones add column parte_duenio numeric(5, 2) check (parte_duenio between 0 and 100);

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
      from public.ajustes_saldo a where a.chofer_id = v_chofer), '[]'::jsonb)
  );
end;
$$;
