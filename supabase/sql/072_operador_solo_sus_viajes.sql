-- 072: el operador solo carga viajes (pedido del 17/12/2026: para quien queda de noche). Además maneja, como los choferes.
--   - Ve, corrige, pasa a otro chofer, manda a la cola o elimina SOLO los viajes que cargó él y mientras no terminaron.
--   - No ve nada más: ni plata, ni viajes de otros, ni viajes viejos, historial, recorridos, ubicaciones, planilla, viajes
--     fijos ni los datos privados de los choferes. Los clientes los puede elegir al cargar un viaje, pero no cambiarlos.
--   - Ya no mueve la cola, ni cambia el estado de los choferes, ni corrige pagos: eso queda para los admins.
--   - Le suenan los mismos avisos que a los admins ("Nadie tomó el viaje", "Viaje sin chofer", "devolvió el viaje"), de
--     todos los viajes. Si el viaje no lo cargó él, sin el cliente ni el nombre del chofer (ningún chofer puede saber quién
--     hizo un viaje).
--   - De entrada maneja (pestaña "Manejar"); un chofer que pasa a operador sigue manejando.
-- Los admins y los choferes quedan igual. Se ejecuta una sola vez en Supabase → SQL Editor.

-- ¿Puede manejar este viaje desde gestión? Los admins, todos; el operador, los que cargó él y no terminaron.
create function public.puede_gestionar(p_viaje bigint)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select case public.mi_rol()
    when 'admin' then true
    when 'operador' then exists (
      select 1 from public.viajes
      where id = p_viaje and creado_por = auth.uid() and estado in ('sin_chofer', 'ofrecido', 'asignado'))
    else false
  end
$$;
revoke execute on function public.puede_gestionar(bigint) from public, anon;
grant execute on function public.puede_gestionar(bigint) to authenticated;

-- A quiénes les suenan los avisos de gestión. completo: con el cliente y los nombres (los admins y el que cargó el viaje).
create function public.avisados_de_gestion(p_viaje bigint)
returns table (id uuid, completo boolean)
language sql
stable security definer
set search_path = public
as $$
  select p.id, p.rol = 'admin' or p.id is not distinct from (select v.creado_por from public.viajes v where v.id = p_viaje)
  from public.perfiles p
  where p.rol in ('admin', 'operador') and p.activo
$$;
revoke execute on function public.avisados_de_gestion(bigint) from public, anon, authenticated;

-- Viajes -------------------------------------------------------------------------------------------------------------------
alter policy "gestion ve viajes" on public.viajes
  using (public.mi_rol() = 'admin'
    or (public.mi_rol() = 'operador' and creado_por = auth.uid() and estado in ('sin_chofer', 'ofrecido', 'asignado')));
alter policy "gestion carga viajes" on public.viajes
  with check (public.mi_rol() = 'admin'
    or (public.mi_rol() = 'operador' and creado_por = auth.uid() and estado in ('sin_chofer', 'ofrecido', 'asignado')));
alter policy "gestion edita viajes" on public.viajes
  using (public.mi_rol() = 'admin'
    or (public.mi_rol() = 'operador' and creado_por = auth.uid() and estado in ('sin_chofer', 'ofrecido', 'asignado')))
  with check (public.mi_rol() = 'admin'
    or (public.mi_rol() = 'operador' and creado_por = auth.uid() and estado in ('sin_chofer', 'ofrecido', 'asignado')));

-- Los viajes que le tocan para hacer: ahora por "maneja" (antes, por el rol: el operador no veía los suyos).
alter policy "chofer ve sus viajes" on public.viajes
  using (chofer_id = auth.uid() and not (estado = 'ofrecido' and asignado_por is null) and public.soy_chofer());

-- Lo demás, solo los admins -------------------------------------------------------------------------------------------------
alter policy "gestion ve cambios de pago" on public.cambios_pago using (public.mi_rol() = 'admin');
alter policy "gestion ve el historial de ubicacion" on public.historial_ubicacion using (public.mi_rol() = 'admin');
alter policy "gestion ve ubicaciones" on public.ubicaciones using (public.mi_rol() = 'admin');
alter policy "gestion ve los envios a la planilla" on public.planilla_envios using (public.mi_rol() = 'admin');
alter policy "gestion ve los recorridos" on public.recorridos using (public.mi_rol() = 'admin');
alter policy "gestion ve el registro" on public.registro using (public.mi_rol() = 'admin');
alter policy "gestion maneja viajes fijos" on public.viajes_fijos
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
alter policy "ver datos privados" on public.choferes_privado
  using (chofer_id = auth.uid() or public.mi_rol() = 'admin');

-- Clientes y sus viajes guardados: el operador los elige al cargar un viaje, pero no los toca.
alter policy "gestion maneja clientes" on public.clientes
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
create policy "operador elige clientes" on public.clientes for select to authenticated using (public.mi_rol() = 'operador');
alter policy "gestion maneja viajes guardados" on public.viajes_guardados
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
create policy "operador elige viajes guardados" on public.viajes_guardados for select to authenticated
  using (public.mi_rol() = 'operador');

-- Funciones: solo cambia quién las puede usar; lo demás queda igual ----------------------------------------------------------
do $$
declare
  gestion constant text := 'coalesce(public.mi_rol(), '''') not in (''admin'', ''operador'')';
  c record;
  f record;
  antes text;
  despues text;
  cambiadas int := 0;
begin
  for c in
    select * from (values
      -- Las que el operador usa en sus viajes.
      ('anular_viaje', gestion, 'not public.puede_gestionar(viaje)'),
      ('asignar_viaje', gestion, 'not public.puede_gestionar(viaje)'),
      ('compartir_viaje', gestion, 'not public.puede_gestionar(viaje)'),
      ('mandar_a_la_cola', gestion, 'not public.puede_gestionar(p_viaje)'),
      -- Las que quedan solo para los admins.
      ('agregar_a_cola', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('mover_en_cola', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('cambiar_estado_chofer', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('corregir_pago', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('anular_serie', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('cambiar_serie', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('juntar_clientes', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('reintentar_envio_planilla', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('ver_recorrido', gestion, 'public.mi_rol() is distinct from ''admin'''),
      ('salir_de_cola', 'coalesce(public.mi_rol(), '''') in (''admin'', ''operador'') or es_el_chofer',
        'coalesce(public.mi_rol(), '''') = ''admin'' or es_el_chofer'),
      ('buscar_viajes', 'b.rol in (''admin'', ''operador'')', 'b.rol = ''admin'''),
      -- Los avisos de gestión: también al operador; sin nombres si el viaje no es suyo.
      ('avisar_viajes_para_tomar', 'for c in select id from public.perfiles where rol = ''admin'' and activo loop',
        'for c in select * from public.avisados_de_gestion(v.id) loop'),
      ('avisar_viajes_para_tomar', 'coalesce(E''\nCliente: '' || v.cliente_nombre, '''')',
        'case when c.completo then coalesce(E''\nCliente: '' || v.cliente_nombre, '''') else '''' end'),
      ('avisar_alertas_gestion', 'for a in select id from public.perfiles where rol = ''admin'' and activo loop',
        'for a in select * from public.avisados_de_gestion(v.id) loop'),
      ('avisar_alertas_gestion', 'coalesce(E''\nCliente: '' || v.cliente_nombre, '''')',
        'case when a.completo then coalesce(E''\nCliente: '' || v.cliente_nombre, '''') else '''' end'),
      ('avisar_alertas_gestion', 'case when v.rechazado_por is not null then', 'case when a.completo and v.rechazado_por is not null then'),
      ('avisar_alertas_gestion', 'E''\nLo tenés que asignar desde gestión.''',
        'case when a.completo then E''\nLo tenés que asignar desde gestión.'' else E''\nLo tiene que asignar un administrador.'' end'),
      ('devolver_viaje', 'for a in select id from public.perfiles where rol = ''admin'' and activo loop',
        'for a in select * from public.avisados_de_gestion(p_viaje) loop'),
      ('devolver_viaje', '''⚠️ '' || yo || '' devolvió el viaje'',', '''⚠️ '' || case when a.completo then yo else ''Un chofer'' end || '' devolvió el viaje'','),
      ('devolver_viaje', 'coalesce(E''\nCliente: '' || v.cliente_nombre, '''')',
        'case when a.completo then coalesce(E''\nCliente: '' || v.cliente_nombre, '''') else '''' end')
    ) as x (nombre, busca, pone)
  loop
    select p.oid into strict f from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = c.nombre;
    antes := pg_get_functiondef(f.oid);
    despues := replace(antes, c.busca, c.pone);
    if despues = antes then raise exception 'No se encontró qué cambiar en %: %', c.nombre, c.busca; end if;
    execute despues;
    cambiadas := cambiadas + 1;
  end loop;
  if cambiadas <> 24 then raise exception 'Se esperaban 24 cambios y se hicieron %', cambiadas; end if;
end;
$$;

-- El operador maneja: de entrada, y si antes era chofer sigue manejando (se puede sacar en Usuarios). A los que pasan a
-- admin, como antes: hay que marcárselo.
create or replace function public.perfiles_maneja()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.rol = 'chofer' then
    new.maneja := true;
  elsif new.rol = 'operador' and (tg_op = 'INSERT' or old.rol = 'chofer') then
    new.maneja := true;
  elsif tg_op = 'UPDATE' and old.rol = 'chofer' then
    new.maneja := false;
  end if;
  return new;
end;
$$;
