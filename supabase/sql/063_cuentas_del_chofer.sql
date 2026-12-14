-- 063: historial y cuentas del chofer en la app (14/12/2026).
-- Cada chofer ve sus viajes desde el 19/10/2026 (cuando arrancó la planilla de la app) y, día por día, las mismas cuentas que su
-- hoja de la planilla (versión básica, igual para todos; los arreglos de cada uno se ven después):
--   total = importe + demora · comisión = total × su % (el del viaje, que queda fijo al cargar el pago) · ganancia = total − comisión − nafta
--   cuenta corriente = importe + demora + peaje de los viajes que cobra gestión
--   saldo del día = saldo del día anterior + comisión − cuenta corriente  (positivo: el chofer le debe a la remisería)
-- Las cuentas las arma la página (src/cuentas.js) con lo que devuelve cuentas_chofer(). Los cambios de saldo se hacen desde la app
-- (decidido el 14/12: nada se corrige a mano en la planilla): tabla ajustes_saldo, la carga el admin en la ficha del chofer.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.ajustes_saldo (
  id         bigint generated always as identity primary key,
  chofer_id  uuid not null references public.perfiles (id) on delete cascade,
  fecha      date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  -- sumar: se le suma "monto" al saldo ese día (negativo = se le resta; por ejemplo, cuando el chofer paga lo que debe).
  -- fijar: el saldo al empezar ese día pasa a ser "monto" (poner en 0); los viajes de ese día en adelante siguen sumando.
  tipo       text not null check (tipo in ('sumar', 'fijar')),
  monto      numeric(12, 2) not null,
  motivo     text,
  creado_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index ajustes_saldo_chofer on public.ajustes_saldo (chofer_id, fecha);

-- Solo el admin (los operadores no ven plata). El chofer ve los suyos con cuentas_chofer().
alter table public.ajustes_saldo enable row level security;
create policy "admin gestiona ajustes de saldo" on public.ajustes_saldo
  for all to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

-- Los viajes cobrados (los mismos que van a la planilla: finalizados con el pago cargado) y los ajustes de un chofer.
-- Sin chofer: los del que pregunta. Los de otro, solo el admin.
create function public.cuentas_chofer(p_chofer uuid default null)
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
revoke execute on function public.cuentas_chofer(uuid) from public, anon;
grant execute on function public.cuentas_chofer(uuid) to authenticated;
