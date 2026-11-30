-- Arreglos de la auditoría de UX del 17/11/2026 (23/11/2026). Se ejecuta una sola vez en Supabase → SQL Editor.
--
-- 1) Link del pasajero: un viaje eliminado (o que no se pudo hacer) decía "Viaje terminado". Ahora la página dice "Este
--    viaje se canceló". Es la misma función del 054 con una línea más.

create or replace function public.ver_seguimiento(codigo text)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v public.viajes;
  ch public.choferes;
  pr public.choferes_privado;
  u public.ubicaciones;
begin
  select * into v from public.viajes where codigo_seguimiento = codigo;
  if not found then return json_build_object('estado', 'inexistente'); end if;

  -- Terminado: el chofer y cómo pagarle, sin dónde está.
  if v.estado in ('pago_pendiente', 'finalizado') and v.chofer_id is not null then
    select * into ch from public.choferes where id = v.chofer_id;
    select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
    return json_build_object(
      'estado', 'terminado',
      'chofer', public.nombre_de(v.chofer_id),
      'modelo', ch.auto_modelo,
      'color', ch.auto_color,
      'patente', ch.patente,
      'foto', ch.foto_auto,
      'dni', pr.dni,
      'alias', pr.alias
    );
  end if;
  -- Eliminado o fallido: 'terminado' con cancelado = true (así la página vieja sigue diciendo 'Viaje terminado').
  if v.estado in ('anulado', 'fallido') then return json_build_object('estado', 'terminado', 'cancelado', true); end if;
  if v.estado not in ('ofrecido', 'asignado', 'sin_chofer') then return json_build_object('estado', 'terminado'); end if;

  -- Todavía no salió a buscarlo: la fecha y la hora, y el chofer si ya lo aceptó (sin dónde está).
  if v.iniciado_en is null then
    if v.estado = 'asignado' then
      select * into ch from public.choferes where id = v.chofer_id;
    end if;
    return json_build_object(
      'estado', 'esperando',
      'tipo', v.tipo,
      'presentacion', v.hora_presentacion,
      'chofer', case when v.estado = 'asignado' then public.nombre_de(v.chofer_id) end,
      'modelo', ch.auto_modelo,
      'color', ch.auto_color,
      'patente', ch.patente,
      'foto', ch.foto_auto
    );
  end if;

  select * into ch from public.choferes where id = v.chofer_id;
  select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
  select * into u from public.ubicaciones where chofer_id = v.chofer_id;

  return json_build_object(
    'estado', 'activo',
    'chofer', public.nombre_de(v.chofer_id),
    'modelo', ch.auto_modelo,
    'color', ch.auto_color,
    'patente', ch.patente,
    'foto', ch.foto_auto,
    'dni', pr.dni,
    'alias', pr.alias,
    'lat', u.lat,
    'lon', u.lon,
    'velocidad', u.velocidad,
    'segundos', case when u.reportado_en is not null then extract(epoch from now() - u.reportado_en)::int end
  );
end;
$$;

-- 2) Cada uno puede leer sus propios avisos ("🔄 Cambió tu viaje", "❌ Se anuló tu viaje", "⌛ Se te pasó el viaje"…)
--    para mostrarlos como cartel en la pantalla del chofer hasta que toque "Entendido". Antes solo los leía el servidor.
--    Nadie lee los avisos de otro.
create policy "cada uno lee sus avisos" on public.avisos
  for select to authenticated using (chofer_id = auth.uid());

-- Y le llegan al instante a la pantalla (como los viajes).
alter publication supabase_realtime add table public.avisos;
