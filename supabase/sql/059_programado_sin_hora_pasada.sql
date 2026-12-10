-- Un viaje programado no se puede guardar con una fecha u hora que ya pasó (pedido del 10/12/2026). La app ya lo frena;
-- esto es para que no se pueda saltear.
--  - Vale al crear un programado y al cambiarle la fecha u hora (o pasar un inmediato a programado).
--  - Si se edita un programado cuya hora ya pasó sin tocarle la fecha ni la hora (observaciones, chofer, destino…), se guarda.
--  - Los inmediatos no cambian.
--  - Solo frena lo que hace una persona desde la app (gestión). Las funciones de la base (viajes fijos que se cargan solos,
--    cambiar la serie, devolver, vigilar salidas…) corren como el dueño de la base y no se tocan.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create function public.viajes_programado_sin_hora_pasada()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.tipo = 'programado'
     and new.hora_presentacion <= now()
     and (tg_op = 'INSERT'
          or new.hora_presentacion is distinct from old.hora_presentacion
          or old.tipo is distinct from 'programado') then
    raise exception 'Esa hora ya pasó. Si es para ahora, cargalo como inmediato.';
  end if;
  return new;
end;
$$;

create trigger viajes_programado_sin_hora_pasada
  before insert or update of tipo, hora_presentacion on public.viajes
  for each row execute function public.viajes_programado_sin_hora_pasada();
