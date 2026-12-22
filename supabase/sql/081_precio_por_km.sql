-- 081: precio sugerido por km, con el mapa (pedido del 21-22/12/2026; pasos 2 y 3 de "precios").
--   - "tarifas": la lista de precios (por km, espera, adicional si vuelve) y el punto de partida (la base). Cada lista nueva
--     es una fila con "vigente_desde"; vale la última. Los montos NO van en el repo (es público): se cargan aparte.
--   - Km que se cobran = el viaje (origen → destino) + el camino desde la base hasta la punta más cercana (el origen o el
--     destino). La vuelta no se cobra. (Ejemplos del usuario: Morón → Capital = base–Morón + Morón–Capital; Capital → Morón =
--     base–Capital + el desvío por Morón, que da lo mismo: base–Morón + Morón–Capital.)
--   - Precio por km: los km se redondean al km más cercano; los primeros km tienen precio fijo (km_fijos) y después km × por_km.
--   - Espera: menos de espera_desde_min no se cobra; desde ahí se cobra todo, en fracciones de espera_fraccion_min minutos
--     redondeando para abajo, al precio de la hora (decidido el 22/12/2026).
--   - "lugares": los lugares conocidos con su punto en el mapa (la mayoría de los viajes se escriben como "Abastecedor",
--     "303 terravista" o un número solo). Un número solo es un lote del Country Banco Provincia = la base; "255 terravista"
--     es el lote 255 de Terravista = el lugar "terravista". Los que no están los busca Google (función precio-viaje) y quedan
--     "sin revisar" hasta que gestión mira el punto en el mapa.
--   - "tramos": los km entre dos puntos que ya se le preguntaron a Google (así se pregunta una sola vez).
--   - En cada viaje: km_previstos y precio_km (lo que calculó la app con el mapa), ruta (los puntos y el camino, para el
--     mapa), km y espera_min (lo que cargó el chofer al finalizar). Así se compara lo previsto con lo cobrado.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.tarifas (
  id                   bigint generated always as identity primary key,
  vigente_desde        date not null,
  por_km               numeric(12, 2) not null check (por_km > 0),
  km_fijos             jsonb not null default '{}',  -- { "2": precio, "3": precio, … } los primeros km, con precio fijo
  espera_desde_min     integer not null default 10,
  espera_fraccion_min  integer not null default 5 check (espera_fraccion_min > 0),
  espera_hora          numeric(12, 2) not null check (espera_hora >= 0),
  adicional_vuelta     numeric(12, 2),
  base_lat             double precision not null,
  base_lng             double precision not null,
  creado_en            timestamptz not null default now()
);
alter table public.tarifas enable row level security;
create policy "gestion y choferes ven la tarifa" on public.tarifas for select to authenticated
  using (public.mi_rol() in ('admin', 'operador', 'chofer'));
create policy "admin maneja la tarifa" on public.tarifas for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- La tarifa de hoy.
create or replace function public.tarifa_vigente()
returns public.tarifas
language sql
stable
security definer
set search_path = public
as $$
  select * from public.tarifas where vigente_desde <= current_date order by vigente_desde desc, id desc limit 1
$$;
revoke execute on function public.tarifa_vigente() from public, anon, authenticated;

-- Precio por km (la misma cuenta que precios.js).
create or replace function public.precio_por_km(p_km numeric, t public.tarifas)
returns numeric
language plpgsql
immutable
as $$
declare
  k integer := round(p_km);
  menor integer;
begin
  if p_km is null or t.id is null then return null; end if;
  select min(clave::integer) into menor from jsonb_object_keys(t.km_fijos) clave;
  if menor is not null and k < menor then k := menor; end if;
  if t.km_fijos ? k::text then return (t.km_fijos ->> k::text)::numeric; end if;
  return k * t.por_km;
end;
$$;

create table public.lugares (
  id          bigint generated always as identity primary key,
  nombre      text not null check (trim(nombre) <> ''),
  clave       text not null unique,                    -- clave_cliente(nombre): sin tildes, mayúsculas ni espacios de más
  alias       text[] not null default '{}',            -- otras formas de escribirlo (también con clave_cliente)
  lat         double precision,
  lng         double precision,                        -- sin punto: Google no lo encontró
  es_base     boolean not null default false,          -- el Country Banco Provincia (los números solos)
  revisado    boolean not null default false,          -- gestión miró el punto en el mapa
  google      text,                                    -- lo que encontró Google (para revisar)
  usos        integer not null default 0,              -- cuántos viajes lo usaron (para revisar primero los más usados)
  creado_en   timestamptz not null default now()
);
create index lugares_alias on public.lugares using gin (alias);
alter table public.lugares enable row level security;
create policy "gestion ve los lugares" on public.lugares for select to authenticated
  using (public.mi_rol() in ('admin', 'operador'));
create policy "gestion corrige los lugares" on public.lugares for update to authenticated
  using (public.mi_rol() in ('admin', 'operador')) with check (public.mi_rol() in ('admin', 'operador'));
create policy "admin borra lugares" on public.lugares for delete to authenticated
  using (public.mi_rol() = 'admin');

-- Si cambia el punto de un lugar a mano, queda revisado.
create or replace function public.lugares_al_corregir()
returns trigger
language plpgsql
as $$
begin
  new.clave := public.clave_cliente(new.nombre);
  new.alias := coalesce((select array_agg(distinct public.clave_cliente(a)) from unnest(new.alias) a
                         where public.clave_cliente(a) is not null), '{}');
  return new;
end;
$$;
create trigger lugares_al_corregir before insert or update on public.lugares
  for each row execute function public.lugares_al_corregir();

-- El lugar de lo que se escribió en el viaje: un número solo = la base; si no, el lugar con ese nombre (o alias); si no,
-- el mismo sin los números ("303 terravista" → "terravista", "San diego 56-7" → "san diego"). null = no está.
create or replace function public.lugar_de(p_texto text)
returns public.lugares
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c text := public.clave_cliente(p_texto);
  sin_numeros text;
  l public.lugares;
begin
  if c is null then return null; end if;
  if c ~ '^(lote\s*)?\d+([\s/-]*\d+)?$' then
    select * into l from public.lugares where es_base limit 1;
    return l;
  end if;
  select * into l from public.lugares where clave = c or c = any (alias) limit 1;
  if found then return l; end if;
  sin_numeros := nullif(trim(regexp_replace(regexp_replace(c, '\m(lote\s*)?\d+([/-]\d+)?\M', ' ', 'g'), '\s+', ' ', 'g')), '');
  if sin_numeros is not null and sin_numeros <> c then
    select * into l from public.lugares where clave = sin_numeros or sin_numeros = any (alias) limit 1;
    if found then return l; end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.lugar_de(text) from public, anon;
grant execute on function public.lugar_de(text) to authenticated;

create table public.tramos (
  desde_lat  numeric(9, 5) not null,
  desde_lng  numeric(9, 5) not null,
  hasta_lat  numeric(9, 5) not null,
  hasta_lng  numeric(9, 5) not null,
  metros     integer not null,
  camino     text,                                     -- el camino (polilínea de Google)
  creado_en  timestamptz not null default now(),
  primary key (desde_lat, desde_lng, hasta_lat, hasta_lng)
);
alter table public.tramos enable row level security;  -- solo la función precio-viaje (sin políticas)

alter table public.viajes
  add column km_previstos numeric(7, 1),   -- km que se cobran, según el mapa
  add column precio_km    numeric(12, 2),  -- el precio por km de esos km, con la tarifa de ese momento
  add column ruta         jsonb,           -- { origen: {lat, lng, nombre, revisado}, destino, base, km_viaje, km_base, base_hasta, faltan }
  add column km           numeric(7, 1),   -- los km que cargó el chofer al finalizar
  add column espera_min   integer check (espera_min >= 0);  -- los minutos de espera que cargó el chofer

-- Al cargar un viaje o cambiarle el origen o el destino: la función precio-viaje calcula los km y el precio (con pg_net,
-- después de guardar). Los viajes terminados no se recalculan.
create or replace function public.viajes_calcular_precio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.estado in ('finalizado', 'fallido', 'anulado') then return null; end if;
  if tg_op = 'UPDATE' and new.origen is not distinct from old.origen and new.destino is not distinct from old.destino then
    return null;
  end if;
  if new.destino is null then
    if new.km_previstos is not null or new.ruta is not null then
      update public.viajes set km_previstos = null, precio_km = null, ruta = null where id = new.id;
    end if;
    return null;
  end if;
  perform net.http_post(
    url := 'https://yomjqdbaatydpvazkvvg.supabase.co/functions/v1/precio-viaje',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlvbWpxZGJhYXR5ZHB2YXprdnZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA2MDAzODUsImV4cCI6MjEwNjE3NjM4NX0.7qNU5RVjZ-am6wg5qXf9J85wikDHstVemt8fJaoOca4'
    ),
    body := jsonb_build_object('viaje_id', new.id)
  );
  return null;
end;
$$;
create trigger viajes_calcular_precio after insert or update of origen, destino on public.viajes
  for each row execute function public.viajes_calcular_precio();

-- El chofer (o gestión) anota los km y la espera al cargar el pago.
create or replace function public.anotar_km_espera(p_viaje bigint, p_km numeric, p_espera_min integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_km < 0 or p_km > 2000 or p_espera_min < 0 or p_espera_min > 1440 then
    raise exception 'Los km o la espera no tienen sentido.';
  end if;
  if not (public.puede_gestionar(p_viaje)
          or exists (select 1 from public.viajes where id = p_viaje and chofer_id = auth.uid())) then
    raise exception 'No podés cambiar este viaje.';
  end if;
  update public.viajes set km = p_km, espera_min = p_espera_min where id = p_viaje;
end;
$$;
revoke execute on function public.anotar_km_espera(bigint, numeric, integer) from public, anon;
grant execute on function public.anotar_km_espera(bigint, numeric, integer) to authenticated;

-- Qué tan bien viene sugiriendo la app (solo admins): viajes cobrados y aprobados desde p_desde, sin demora, con el
-- precio sugerido de cada tipo (el del viaje guardado y el por km). "acerto" = lo cobrado quedó a menos de un 10%.
create or replace function public.acierto_precios(p_desde date)
returns table (tipo text, viajes bigint, acerto bigint, diferencia_promedio numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.mi_rol() is distinct from 'admin' then raise exception 'Solo los administradores.'; end if;
  return query
    with v as (
      select importe, precio, precio_km from public.viajes
      where estado = 'finalizado' and aprobado_en is not null and coalesce(importe, 0) > 0
        and coalesce(demora, 0) = 0 and finalizado_en >= p_desde
    )
    select 'guardado', count(*), count(*) filter (where abs(importe - precio) <= 0.10 * precio),
           round(avg((importe - precio) / precio * 100), 1)
    from v where precio > 0
    union all
    select 'km', count(*), count(*) filter (where abs(importe - precio_km) <= 0.10 * precio_km),
           round(avg((importe - precio_km) / precio_km * 100), 1)
    from v where precio_km > 0;
end;
$$;
revoke execute on function public.acierto_precios(date) from public, anon;
grant execute on function public.acierto_precios(date) to authenticated;

-- Cuántos viajes usaron cada lugar (para revisar primero los más usados). La usa la función precio-viaje.
create or replace function public.sumar_uso_lugares(p_ids bigint[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.lugares set usos = usos + 1 where id = any (p_ids)
$$;
revoke execute on function public.sumar_uso_lugares(bigint[]) from public, anon, authenticated;

-- Para arrancar la lista: lo más escrito en los viajes de los últimos 90 días que todavía no es un lugar. Un número adelante
-- es un lote ("303 terravista" → "Terravista"); un número atrás puede ser la altura de una calle ("Mitre 123"), así que
-- queda entero. Los números solos son la base y no van.
create or replace function public.lugares_para_sembrar(p_cuantos integer)
returns table (nombre text, usos bigint)
language sql
stable
security definer
set search_path = public
as $$
  with p as (
    select unnest(array[origen, destino]) as d from public.viajes
    where estado = 'finalizado' and finalizado_en > now() - interval '90 days'
  ), k as (
    select d, public.clave_cliente(d) as c from p where public.clave_cliente(d) is not null
      and d !~ '📍'  -- "Ubicación compartida (ver 📍)": no es un lugar
  ), g as (
    select d, case when c ~ '^(lote\s*)?\d+([/-]\d+)?\s+\D'
                   then trim(regexp_replace(c, '^(lote\s*)?\d+([/-]\d+)?\s+', ''))
                   else c end as grupo
    from k where c !~ '^(lote\s*)?\d+([\s/-]*\d+)?$'
  )
  select case when min(grupo) <> min(public.clave_cliente(d)) or count(distinct public.clave_cliente(d)) > 1
              then initcap(min(grupo)) else min(trim(regexp_replace(d, '\s+', ' ', 'g'))) end,
         count(*)
  from g
  where public.lugar_de(grupo) is null
  group by grupo
  order by count(*) desc
  limit p_cuantos
$$;
revoke execute on function public.lugares_para_sembrar(integer) from public, anon, authenticated;

-- Los caminos del viaje para el mapa (no se guardan en el viaje: pesan). [base → origen | null, origen → destino,
-- destino → base | null]: el de la base es el que se cobra (hasta la punta más cercana).
create or replace function public.camino_viaje(p_viaje bigint)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r jsonb;
  b jsonb; o jsonb; d jsonb;
  c text[] := array[null, null, null];
  uno text;
begin
  if not public.puede_gestionar(p_viaje) then raise exception 'No podés ver este viaje.'; end if;
  select ruta into r from public.viajes where id = p_viaje;
  if r is null or r -> 'origen' ->> 'lat' is null or r -> 'destino' ->> 'lat' is null then return null; end if;
  b := r -> 'base'; o := r -> 'origen'; d := r -> 'destino';
  select camino into uno from public.tramos
    where desde_lat = round((o ->> 'lat')::numeric, 5) and desde_lng = round((o ->> 'lng')::numeric, 5)
      and hasta_lat = round((d ->> 'lat')::numeric, 5) and hasta_lng = round((d ->> 'lng')::numeric, 5);
  c[2] := uno;
  if r ->> 'base_hasta' = 'origen' then
    select camino into uno from public.tramos
      where desde_lat = round((b ->> 'lat')::numeric, 5) and desde_lng = round((b ->> 'lng')::numeric, 5)
        and hasta_lat = round((o ->> 'lat')::numeric, 5) and hasta_lng = round((o ->> 'lng')::numeric, 5);
    c[1] := uno;
  else
    select camino into uno from public.tramos
      where desde_lat = round((d ->> 'lat')::numeric, 5) and desde_lng = round((d ->> 'lng')::numeric, 5)
        and hasta_lat = round((b ->> 'lat')::numeric, 5) and hasta_lng = round((b ->> 'lng')::numeric, 5);
    c[3] := uno;
  end if;
  return c;
end;
$$;
revoke execute on function public.camino_viaje(bigint) from public, anon;
grant execute on function public.camino_viaje(bigint) to authenticated;
