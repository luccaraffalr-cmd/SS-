-- Qué ve el chofer antes de aceptar un viaje (pedido del 10/12/2026). Reemplaza lo de 035, 039 y 046:
--  1. Viaje que le asigna gestión a mano (inmediato o programado, también el chofer fijo de un viaje fijo): ve TODO
--     (origen, destino, observaciones y adjuntos).
--  2. Oferta de la cola automática (inmediato o programado): NO ve origen, destino, observaciones ni adjuntos hasta
--     aceptarlo. Solo el horario (y que es programado, si lo es).
--  3. Viaje sin chofer que puede tomar cualquiera: como hasta ahora (origen y destino).
-- Una oferta de la cola es: estado 'ofrecido' y asignado_por vacío (la cola no lo llena; gestión y el chofer fijo, sí).
--
-- Este SQL se puede pegar en cualquier momento: no le saca nada a la pantalla que está publicada. Lo que cierra la lectura
-- en la base es el 061, que va DESPUÉS de publicar la página nueva (si no, las pantallas viejas dejan de ver las ofertas).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

-- Las ofertas de la cola del chofer, solo con lo que puede ver antes de aceptar (desde el 061 no las lee de la tabla).
create function public.mis_ofertas_de_la_cola()
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', v.id, 'estado', v.estado, 'tipo', v.tipo, 'chofer_id', v.chofer_id, 'asignado_por', null,
    'asignado_en', v.asignado_en, 'oferta_vence', v.oferta_vence, 'prioritario', v.prioritario,
    'hora_presentacion', v.hora_presentacion, 'hora_asignacion', v.hora_asignacion,
    'iniciado_en', null, 'adjuntos', '[]'::jsonb)
  from public.viajes v
  where v.chofer_id = auth.uid() and v.estado = 'ofrecido' and v.asignado_por is null
  order by v.asignado_en
$$;
revoke execute on function public.mis_ofertas_de_la_cola() from public, anon;
grant execute on function public.mis_ofertas_de_la_cola() to authenticated;

-- Avisos "Cambió tu viaje" y "Se anuló tu viaje": la misma regla. Igual que en 046, salvo qué se muestra.
create or replace function public.viajes_avisar_cambios()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cambios text[] := '{}';
  -- Oferta de la cola sin aceptar: solo el horario (y si es programado).
  de_la_cola boolean := new.estado = 'ofrecido' and new.asignado_por is null;
begin
  -- Lo que hace el propio chofer (rechazar, finalizar…) no se le avisa.
  -- 3) Ya no es su viaje: tenía el viaje (ofrecido, aceptado o haciéndolo) y gestión lo anuló, se lo pasó a otro
  --    o lo dejó sin chofer. Para el chofer es el mismo aviso: "Se anuló tu viaje".
  --    (Si la oferta de la cola venció, el aviso es otro: lo manda asignar_pendientes.)
  if old.chofer_id is not null and old.estado in ('ofrecido', 'asignado') and auth.uid() is distinct from old.chofer_id
     and (new.estado = 'anulado' or new.chofer_id is distinct from old.chofer_id) then
    if coalesce(current_setting('app.asignando', true), '') <> '1' then
      perform public.crear_aviso(new.id, old.chofer_id, '❌ Se anuló tu viaje',
        public.texto_cuando(old.tipo, old.hora_presentacion)
          || case when old.estado = 'ofrecido' and old.asignado_por is null then ''
                  else E'\n' || public.texto_recorrido(old.origen, old.destino) end,
        'viaje-' || new.id);
    end if;
    return null;
  end if;

  -- 2) Cambió el horario, el origen o el destino de un viaje suyo (desde que se lo asignan hasta que lo finaliza),
  --    o se le agregó un adjunto. En una oferta de la cola sin aceptar, solo el horario.
  if new.chofer_id is not null and new.chofer_id = old.chofer_id and new.estado in ('ofrecido', 'asignado')
     and auth.uid() is distinct from new.chofer_id then
    if new.tipo is distinct from old.tipo then
      cambios := cambios || ('Ahora es ' || case when new.tipo = 'programado' then 'programado' else 'inmediato' end);
    end if;
    if new.tipo = 'programado' and new.hora_presentacion is distinct from old.hora_presentacion then
      cambios := cambios || ('Presentarse: ' || coalesce(public.texto_fecha_hora(old.hora_presentacion) || ' → ', '')
                             || public.texto_fecha_hora(new.hora_presentacion));
    end if;
    if new.tipo = 'programado' and new.hora_asignacion is distinct from old.hora_asignacion then
      cambios := cambios || ('Salir a hacerlo: ' || public.texto_fecha_hora(old.hora_asignacion) || ' → '
                             || public.texto_fecha_hora(new.hora_asignacion));
    end if;
    if new.origen is distinct from old.origen and not de_la_cola then
      cambios := cambios || ('Buscar en: ' || new.origen);
    end if;
    if new.destino is distinct from old.destino and not de_la_cola then
      cambios := cambios || ('Destino: ' || coalesce(new.destino, 'sin destino'));
    end if;
    if new.adjuntos is distinct from old.adjuntos and not de_la_cola then
      cambios := cambios || public.texto_adjuntos_nuevos(old.adjuntos, new.adjuntos);
    end if;
    if array_length(cambios, 1) > 0 then
      perform public.crear_aviso(new.id, new.chofer_id, '🔄 Cambió tu viaje',
        public.texto_cuando(new.tipo, new.hora_presentacion) || E'\n' || array_to_string(cambios, E'\n'),
        'cambio-' || new.id);
    end if;
  end if;
  return null;
end;
$$;

-- "⌛ Se te pasó el viaje" (oferta de la cola que venció sin contestar): ya no dice dónde buscar, solo el horario.
-- "Es hora de salir" / "Todavía no aceptaste el viaje" (viajes que asigna gestión o ya aceptados): con todo el recorrido,
-- también en los inmediatos sin aceptar. Solo cambia esa parte de cada función; lo demás queda igual.
do $$
declare
  antes text;
  despues text;
begin
  antes := pg_get_functiondef('public.asignar_pendientes'::regproc);
  despues := replace(antes, 'select id, chofer_id, origen from public.viajes',
                            'select id, chofer_id, tipo, hora_presentacion from public.viajes');
  despues := replace(despues, $t$'Buscar en: ' || v.origen || E'\nNo contestaste$t$,
                              $t$public.texto_cuando(v.tipo, v.hora_presentacion) || E'\nNo contestaste$t$);
  if despues = antes or despues like '%v.origen%' then raise exception 'asignar_pendientes: no se encontró qué cambiar'; end if;
  execute despues;

  antes := pg_get_functiondef('public.vigilar_salidas'::regproc);
  despues := regexp_replace(antes,
    $r$-- Sin aceptar, en los inmediatos, nada de la dirección \(como en la oferta\)\.\s+recorrido := case when v\.estado = 'ofrecido' and v\.tipo = 'inmediato' then ''\s+else (E'\\n' \|\| public\.texto_recorrido\(v\.origen, v\.destino\)) end;$r$,
    $r$-- Viajes que asigna gestión o ya aceptados: con todo el recorrido (10/12/2026).
    recorrido := \1;$r$);
  if despues = antes then raise exception 'vigilar_salidas: no se encontró qué cambiar'; end if;
  execute despues;
end;
$$;
