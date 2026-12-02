-- Viajes guardados de cada cliente (pedido del 30/11/2026; "cambio 1" de la lista de pendientes).
-- Antes, "sus viajes de siempre" se calculaban mirando sus viajes anteriores (los 4 recorridos más repetidos): no se
-- podían editar ni borrar, y "Mitre 12" y "Mitre 123" salían como dos. Ahora son un dato propio que maneja gestión.
--  - Tabla "viajes_guardados" (solo gestión, como clientes): origen, destino, observaciones y precio con su fecha.
--    Sin adjuntos por ahora (decidido el 30/11).
--  - El precio es el precio recomendado del viaje: lo ven también los choferes, para que todos cobren lo mismo. Por eso
--    el viaje (y el viaje fijo) guarda una copia: "precio" y "precio_fecha". El chofer no puede leer los viajes guardados.
--  - No se repiten: dos viajes guardados del mismo cliente no pueden tener el mismo origen y destino (sin tildes,
--    mayúsculas ni espacios de más, con clave_cliente de 050).
--  - Se cargan ya, para cada cliente, los recorridos que mostraba la app (los 4 más repetidos de sus últimos 100 viajes) y
--    además todos los que se repitieron 2 veces o más. Sin precio: lo carga el dueño.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.viajes_guardados (
  id            bigint generated always as identity primary key,
  cliente_id    bigint not null references public.clientes(id) on delete cascade,
  origen        text not null check (trim(origen) <> ''),
  destino       text,
  observaciones text,
  precio        numeric(12, 2) check (precio >= 0),
  precio_fecha  timestamptz,   -- cuándo se cargó o cambió el precio (lo pone el servidor)
  creado_en     timestamptz not null default now(),
  creado_por    uuid references public.perfiles(id) on delete set null default auth.uid()
);
create unique index viajes_guardados_sin_repetir
  on public.viajes_guardados (cliente_id, public.clave_cliente(origen), coalesce(public.clave_cliente(destino), ''));
alter table public.viajes_guardados enable row level security;
create policy "gestion maneja viajes guardados" on public.viajes_guardados for all
  using (public.mi_rol() in ('admin', 'operador'))
  with check (public.mi_rol() in ('admin', 'operador'));

-- La fecha del precio: se pone sola al cargarlo o cambiarlo (y se borra si se saca el precio).
create or replace function public.viajes_guardados_fecha_precio()
returns trigger
language plpgsql
as $$
begin
  if new.precio is null then
    new.precio_fecha := null;
  elsif tg_op = 'INSERT' or new.precio is distinct from old.precio then
    new.precio_fecha := now();
  else
    new.precio_fecha := old.precio_fecha;
  end if;
  return new;
end;
$$;
create trigger viajes_guardados_fecha_precio before insert or update on public.viajes_guardados
  for each row execute function public.viajes_guardados_fecha_precio();

-- El precio que ve el chofer en el viaje (copia del viaje guardado, o escrito a mano en el viaje).
alter table public.viajes
  add column precio numeric(12, 2) check (precio >= 0),
  add column precio_fecha timestamptz;
alter table public.viajes_fijos
  add column precio numeric(12, 2) check (precio >= 0),
  add column precio_fecha timestamptz;

-- Juntar dos clientes: también sus viajes guardados. Los que ya tiene el que queda no se repiten (si al del que queda le
-- falta el precio, toma el del otro).
create or replace function public.juntar_clientes(p_queda bigint, p_se_va bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  q public.clientes;
  s public.clientes;
begin
  if coalesce(public.mi_rol(), '') not in ('admin', 'operador') then raise exception 'Solo para gestión'; end if;
  if p_queda = p_se_va then raise exception 'Elegí otro cliente.'; end if;
  select * into q from public.clientes where id = p_queda for update;
  select * into s from public.clientes where id = p_se_va for update;
  if q.id is null or s.id is null then raise exception 'No se encontró uno de los clientes: recargá la pantalla.'; end if;

  update public.clientes
  set telefono = coalesce(nullif(trim(q.telefono), ''), s.telefono),
      nota = case when nullif(trim(q.nota), '') is null then s.nota
                  when nullif(trim(s.nota), '') is null or s.nota = q.nota then q.nota
                  else q.nota || E'\n' || s.nota end,
      cuenta_id = coalesce(q.cuenta_id, s.cuenta_id)
  where id = p_queda;
  update public.viajes set cliente_id = p_queda where cliente_id = p_se_va;
  update public.viajes_fijos set cliente_id = p_queda where cliente_id = p_se_va;

  update public.viajes_guardados g set precio = o.precio
  from public.viajes_guardados o
  where g.cliente_id = p_queda and o.cliente_id = p_se_va and g.precio is null and o.precio is not null
    and public.clave_cliente(g.origen) = public.clave_cliente(o.origen)
    and coalesce(public.clave_cliente(g.destino), '') = coalesce(public.clave_cliente(o.destino), '');
  update public.viajes_guardados o set cliente_id = p_queda
  where o.cliente_id = p_se_va and not exists (
    select 1 from public.viajes_guardados g
    where g.cliente_id = p_queda
      and public.clave_cliente(g.origen) = public.clave_cliente(o.origen)
      and coalesce(public.clave_cliente(g.destino), '') = coalesce(public.clave_cliente(o.destino), ''));

  delete from public.clientes where id = p_se_va; -- se lleva los viajes guardados repetidos
end;
$$;

-- Viajes fijos: cada viaje que se carga lleva también el precio de la serie (como en 050, más precio).
create or replace function public.crear_viajes_fijos(p_fijo bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.viajes_fijos;
  d date;
  pres timestamptz;
  nuevo bigint;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select * into f from public.viajes_fijos where id = p_fijo;
  if not found or not f.activo then return; end if;

  for d in
    select x from unnest(coalesce(f.fechas, '{}'::date[])) as x where x >= hoy
    union
    select hoy + i from generate_series(0, 27) as i where f.fechas is null
    order by 1
  loop
    continue when not public.fijo_corresponde(f, d);
    -- Ya existe (aunque esté anulado): no se intenta, así no se gasta un número de viaje.
    continue when exists (select 1 from public.viajes where viaje_fijo_id = f.id and fecha_fija = d);
    pres := public.hora_argentina(d, f.hora);
    continue when pres <= now();

    nuevo := null;
    insert into public.viajes (tipo, cliente_id, cliente_nombre, cliente_telefono, origen, destino, observaciones, adjuntos,
                               choferes_excluidos, precio, precio_fecha, hora_presentacion, hora_asignacion, creado_por,
                               viaje_fijo_id, fecha_fija, chofer_fijo, espera_gestion)
    values ('programado', f.cliente_id, f.cliente_nombre, f.cliente_telefono, f.origen, f.destino, f.observaciones,
            f.adjuntos, f.choferes_excluidos, f.precio, f.precio_fecha, pres, pres - make_interval(mins => f.anticipacion),
            null, f.id, d, f.chofer_id, f.chofer_id is not null)
    on conflict (viaje_fijo_id, fecha_fija) do nothing
    returning id into nuevo;

    if nuevo is not null then
      perform public.registrar(nuevo, 'Creado solo por el viaje fijo #' || f.id, null);
    end if;
  end loop;
end;
$$;

-- Al cambiar una serie, sus viajes pendientes toman también el precio (como en 050, más precio).
create or replace function public.sincronizar_viaje_fijo(p_fijo bigint, p_borrando boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.viajes_fijos;
  v public.viajes;
  pres timestamptz;
  nunca_ofrecido boolean;
begin
  perform pg_advisory_xact_lock(hashtext('asignar_pendientes'));
  perform set_config('app.sincronizando_fijo', '1', true);
  select * into f from public.viajes_fijos where id = p_fijo;

  for v in
    select * from public.viajes
    where viaje_fijo_id = p_fijo and not editado_a_mano and iniciado_en is null
      and estado in ('sin_chofer', 'ofrecido', 'asignado') and hora_presentacion > now()
    for update
  loop
    nunca_ofrecido := v.estado = 'sin_chofer' and not exists (select 1 from public.ofertas where viaje_id = v.id);

    if p_borrando or not f.activo or not public.fijo_corresponde(f, v.fecha_fija) then
      -- Ya no corresponde: si nadie lo vio, se borra; si ya se le ofreció a un chofer, se anula.
      if nunca_ofrecido then
        delete from public.viajes where id = v.id;
      else
        perform public.cerrar_oferta(v.id, 'cancelada');
        update public.viajes set estado = 'anulado', anulado_en = now(), anulado_por = auth.uid(), oferta_vence = null
        where id = v.id;
      end if;
    else
      pres := public.hora_argentina(v.fecha_fija, f.hora);
      update public.viajes
      set origen = f.origen, destino = f.destino, cliente_id = f.cliente_id, cliente_nombre = f.cliente_nombre,
          cliente_telefono = f.cliente_telefono, observaciones = f.observaciones, adjuntos = f.adjuntos,
          choferes_excluidos = f.choferes_excluidos, precio = f.precio, precio_fecha = f.precio_fecha,
          hora_presentacion = pres, hora_asignacion = pres - make_interval(mins => f.anticipacion)
      where id = v.id
        and (origen, destino, cliente_id, cliente_nombre, cliente_telefono, observaciones, adjuntos, choferes_excluidos,
             precio, precio_fecha, hora_presentacion, hora_asignacion)
            is distinct from
            (f.origen, f.destino, f.cliente_id, f.cliente_nombre, f.cliente_telefono, f.observaciones, f.adjuntos,
             f.choferes_excluidos, f.precio, f.precio_fecha, pres, pres - make_interval(mins => f.anticipacion));
      -- El chofer fijo nuevo solo se aplica a los que todavía no se le ofrecieron a nadie.
      if nunca_ofrecido and v.chofer_fijo is distinct from f.chofer_id then
        update public.viajes set chofer_fijo = f.chofer_id, espera_gestion = f.chofer_id is not null where id = v.id;
      end if;
    end if;
  end loop;

  perform set_config('app.sincronizando_fijo', '', true);
  if not p_borrando then perform public.crear_viajes_fijos(p_fijo); end if;
end;
$$;

-- "Todos los que faltan" de una serie: también el precio. p_con_precio = false (pantallas viejas): no lo cambia.
drop function public.cambiar_serie(bigint, time, integer, text, text, text, text, text, jsonb, uuid[], bigint);
create function public.cambiar_serie(viaje bigint, p_hora time, p_anticipacion integer, p_origen text, p_destino text,
                                     p_cliente_nombre text, p_cliente_telefono text, p_observaciones text,
                                     p_adjuntos jsonb default null, p_excluidos uuid[] default null,
                                     p_cliente_id bigint default null, p_con_precio boolean default false,
                                     p_precio numeric default null, p_precio_fecha timestamptz default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.viajes;
begin
  if coalesce(public.mi_rol(), '') not in ('admin', 'operador') then raise exception 'Solo para gestión'; end if;
  select * into v from public.viajes where id = viaje;
  if v.viaje_fijo_id is null then raise exception 'Este viaje no es parte de una serie.'; end if;

  update public.viajes set editado_a_mano = false
  where viaje_fijo_id = v.viaje_fijo_id and editado_a_mano and iniciado_en is null
    and estado in ('sin_chofer', 'ofrecido', 'asignado') and hora_presentacion > now();

  -- Al guardar la serie, se actualizan sus viajes (disparador de 019).
  update public.viajes_fijos
  set hora = p_hora, anticipacion = p_anticipacion, origen = p_origen, destino = p_destino,
      cliente_nombre = p_cliente_nombre, cliente_telefono = p_cliente_telefono, observaciones = p_observaciones,
      adjuntos = coalesce(p_adjuntos, adjuntos), choferes_excluidos = coalesce(p_excluidos, choferes_excluidos),
      cliente_id = case when p_cliente_id is null then cliente_id when p_cliente_id = 0 then null else p_cliente_id end,
      precio = case when p_con_precio then p_precio else precio end,
      precio_fecha = case when not p_con_precio then precio_fecha when p_precio is null then null
                          else coalesce(p_precio_fecha, now()) end
  where id = v.viaje_fijo_id;
end;
$$;
revoke execute on function public.cambiar_serie(bigint, time, integer, text, text, text, text, text, jsonb, uuid[], bigint,
  boolean, numeric, timestamptz) from public, anon;
grant execute on function public.cambiar_serie(bigint, time, integer, text, text, text, text, text, jsonb, uuid[], bigint,
  boolean, numeric, timestamptz) to authenticated;

-- Carga inicial: para cada cliente, de sus últimos 100 viajes (sin los eliminados), los 4 recorridos más repetidos (lo
-- que mostraba la app) y todos los que se repitieron 2 veces o más. Queda escrito como la última vez.
with ultimos as (
  select cliente_id, trim(origen) as origen, nullif(trim(coalesce(destino, '')), '') as destino, creado_en
  from (
    select v.*, row_number() over (partition by v.cliente_id order by v.creado_en desc) as n
    from public.viajes v
    where v.cliente_id is not null and v.estado <> 'anulado' and nullif(trim(v.origen), '') is not null
  ) x
  where n <= 100
),
recorridos as (
  select cliente_id,
         (array_agg(origen order by creado_en desc))[1] as origen,
         (array_agg(destino order by creado_en desc))[1] as destino,
         count(*) as veces, max(creado_en) as ultima
  from ultimos
  group by cliente_id, public.clave_cliente(origen), coalesce(public.clave_cliente(destino), '')
),
elegidos as (
  select *, row_number() over (partition by cliente_id order by veces desc, ultima desc) as puesto
  from recorridos
)
insert into public.viajes_guardados (cliente_id, origen, destino, creado_por)
select cliente_id, origen, destino, null
from elegidos
where puesto <= 4 or veces >= 2
order by cliente_id, puesto;
