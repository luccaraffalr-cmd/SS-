-- 074: la base más rápida (17/12/2026, pedido del usuario: "mi prioridad es que ande muy fluido"). No cambia qué ve cada uno.
-- 1) Permisos (RLS): mi_rol(), soy_chofer() y auth.uid() se calculaban una vez POR CADA FILA (en la lista de clientes, miles de
--    veces). Envueltos en "(select …)", Postgres los calcula una sola vez por consulta (lo que recomienda Supabase). Mismo
--    resultado. Se hace para todas las políticas de las tablas de la app, y vale para las que ya estaban así (no las toca).
-- 2) Índices para los avisos de cada uno y los cambios de pago de un viaje (se leían recorriendo toda la tabla).
-- 3) Ubicación: reportar_mi_ubicacion borraba, al azar, el historial de más de 7 días en medio del envío de un chofer (hasta 3 s
--    esperando). Ahora lo borra una tarea a las 4 de la mañana.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

do $$
declare
  r record;
  v_using text;
  v_check text;
  v_sql text;
begin
  for r in select * from pg_policies where schemaname = 'public' loop
    v_using := r.qual;
    v_check := r.with_check;
    -- (?<!SELECT ) = que no esté ya envuelta.
    v_using := regexp_replace(v_using, '(?<!SELECT )\m(mi_rol|soy_chofer)\(\)', '(SELECT \1())', 'g');
    v_using := regexp_replace(v_using, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    v_check := regexp_replace(v_check, '(?<!SELECT )\m(mi_rol|soy_chofer)\(\)', '(SELECT \1())', 'g');
    v_check := regexp_replace(v_check, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    if v_using is distinct from r.qual or v_check is distinct from r.with_check then
      v_sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
      if v_using is not null then v_sql := v_sql || ' using (' || v_using || ')'; end if;
      if v_check is not null then v_sql := v_sql || ' with check (' || v_check || ')'; end if;
      execute v_sql;
    end if;
  end loop;
end $$;

create index if not exists avisos_chofer_fecha on public.avisos (chofer_id, creado_en);
create index if not exists cambios_pago_viaje on public.cambios_pago (viaje_id);
create index if not exists historial_ubicacion_fecha on public.historial_ubicacion (reportado_en);

create or replace function public.reportar_mi_ubicacion(p_clave text, p_lat double precision, p_lon double precision,
  p_velocidad integer default 0, p_precision integer default null::integer)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_chofer uuid;
  v_estado text;
begin
  select k.chofer_id into v_chofer
  from public.claves_ubicacion k join public.perfiles p on p.id = k.chofer_id and p.activo
  where k.clave = p_clave;
  if v_chofer is null then raise exception 'Clave incorrecta'; end if;
  if p_lat not between -90 and 90 or p_lon not between -180 and 180 then raise exception 'Datos inválidos'; end if;

  insert into public.ubicaciones (chofer_id, lat, lon, velocidad, precision_m, reportado_en)
  values (v_chofer, p_lat, p_lon, greatest(coalesce(p_velocidad, 0), 0), p_precision, now())
  on conflict (chofer_id) do update
  set lat = excluded.lat, lon = excluded.lon, velocidad = excluded.velocidad,
      precision_m = excluded.precision_m, reportado_en = excluded.reportado_en;

  insert into public.historial_ubicacion (chofer_id, lat, lon, precision_m) values (v_chofer, p_lat, p_lon, p_precision);
  -- Lo de más de 7 días lo borra la tarea "limpiar-historial-ubicacion" (SQL 074), no acá.

  select estado into v_estado from public.choferes where id = v_chofer;
  return json_build_object(
    'estado', v_estado,
    'cada', (select case when v_estado = 'en_viaje' then ubicacion_seg_en_viaje else ubicacion_seg_libre end
             from public.config_app where id = 1));
end;
$function$;

select cron.schedule('limpiar-historial-ubicacion', '0 7 * * *', -- 7 UTC = 4 de la mañana en Argentina
  $$delete from public.historial_ubicacion where reportado_en < now() - interval '7 days'$$);
