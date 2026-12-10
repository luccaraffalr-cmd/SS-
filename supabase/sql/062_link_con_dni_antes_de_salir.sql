-- 062: el link del pasajero muestra el DNI del chofer también antes de que salga a buscarlo
-- (programado ya aceptado). Antes solo aparecía con el viaje en curso o terminado (pedido del 10/12/2026).
-- El alias sigue apareciendo recién con el viaje en curso o terminado.

create or replace function public.ver_seguimiento(codigo text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Todavía no salió a buscarlo: la fecha y la hora, y el chofer si ya lo aceptó, con su DNI (sin dónde está).
  if v.iniciado_en is null then
    if v.estado = 'asignado' then
      select * into ch from public.choferes where id = v.chofer_id;
      select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
    end if;
    return json_build_object(
      'estado', 'esperando',
      'tipo', v.tipo,
      'presentacion', v.hora_presentacion,
      'chofer', case when v.estado = 'asignado' then public.nombre_de(v.chofer_id) end,
      'modelo', ch.auto_modelo,
      'color', ch.auto_color,
      'patente', ch.patente,
      'foto', ch.foto_auto,
      'dni', pr.dni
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
$function$;
