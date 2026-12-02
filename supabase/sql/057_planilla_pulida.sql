-- Planilla de la app pulida (revisión del 2/12/2026). La planilla tenía los 1776 viajes, sin repetidos ni faltantes, pero:
--  1. Cuando dos choferes cargaban el pago al mismo tiempo, la función "planilla" corría dos veces a la vez y anotaba mal el
--     número de fila (pasó 4 veces; los viajes quedaron bien, pero así se podía llegar a anotar un viaje dos veces).
--     Ahora hay un candado: corre de a una vez, y la que llega mientras otra trabaja deja el viaje para esa.
--  2. Clientes, orígenes y destinos que parecen números o fechas ("1347 2", "1052 mar", "0000") quedaban como un número raro.
--     La función ahora los escribe siempre como texto, y estos 6 viajes se vuelven a anotar (se corrige su fila).
--  3. En la planilla los choferes van con su nombre de la app (decidido el 2/12/2026), así que ya no se elige "Su hoja en la
--     planilla": choferes.nombre_planilla lo maneja solo la función (es el nombre con el que está hoy en la planilla). Si tiene
--     hoja propia (la que en A2 dice su nombre), le suma ahí; si no, queda en la hoja de respuestas.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.planilla_candado (
  id    integer primary key default 1 check (id = 1),
  desde timestamptz -- null = libre; si una vuelta se cortó, a los 2 minutos se libera solo
);
alter table public.planilla_candado enable row level security; -- sin políticas: solo la función (service role)
insert into public.planilla_candado (id) values (1);

create or replace function public.tomar_candado_planilla()
returns boolean
language sql
security definer
set search_path = public
as $$
  with tomado as (
    update public.planilla_candado set desde = now()
    where id = 1 and (desde is null or desde < now() - interval '2 minutes')
    returning 1)
  select exists (select 1 from tomado);
$$;

create or replace function public.soltar_candado_planilla()
returns void
language sql
security definer
set search_path = public
as $$
  update public.planilla_candado set desde = null where id = 1;
$$;
revoke execute on function public.tomar_candado_planilla() from public, anon, authenticated;
revoke execute on function public.soltar_candado_planilla() from public, anon, authenticated;

-- Lo del SQL 053 (volver a anotar los viajes de un chofer la primera vez que se le elegía la hoja) ya no hace falta.
drop trigger choferes_hoja_elegida on public.choferes;
drop function public.choferes_hoja_elegida();

-- Los 6 viajes con el cliente o el destino escrito como número: se vuelven a anotar (se corrige la misma fila).
update public.planilla_envios
set pendiente = true, pedido_en = now(), intentos = 0, error = null, tomado_en = null
where viaje_id in (665, 1200, 1255, 1529, 1734, 2039);

-- Los 4 viajes de prueba de p2 cuyas filas se borraron de la planilla el 2/12/2026.
update public.planilla_envios
set pendiente = false, tomado_en = null, fila = null, error = 'Viaje de prueba: se borró de la planilla el 2/12/2026.'
where viaje_id in (232, 1561, 1563, 1832);
