-- Alguien de gestión también puede manejar (pedido del 2/12/2026: cuando el usuario sale a tapar un agujero, con su mismo usuario).
-- perfiles.maneja = puede tomar y hacer viajes. Los choferes, siempre. A alguien de gestión se lo marca un admin en Usuarios
-- ("También maneja"): le aparece la pestaña "Manejar", con la misma pantalla que los choferes. De entrada queda Oculto (no entra
-- en la cola ni lo ven los choferes: se le asignan viajes o toma los que quedan sin chofer); se cambia en su ficha.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.perfiles add column maneja boolean not null default false;
update public.perfiles set maneja = true where rol = 'chofer';

-- Un chofer siempre maneja. Si deja de ser chofer (pasa a gestión), deja de manejar, salvo que después se lo marquen.
create function public.perfiles_maneja()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.rol = 'chofer' then
    new.maneja := true;
  elsif tg_op = 'UPDATE' and old.rol = 'chofer' then
    new.maneja := false;
  end if;
  return new;
end;
$$;
create trigger perfiles_maneja
  before insert or update of rol, maneja on public.perfiles
  for each row execute function public.perfiles_maneja();

-- Su ficha de chofer (antes, solo al pasar a ser chofer).
create or replace function public.crear_fichas_chofer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.maneja then
    insert into public.choferes (id, oculto) values (new.id, new.rol <> 'chofer') on conflict (id) do nothing;
    insert into public.comisiones (chofer_id) values (new.id) on conflict (chofer_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger perfiles_crear_fichas_chofer on public.perfiles;
create trigger perfiles_crear_fichas_chofer
  after insert or update of rol, maneja on public.perfiles
  for each row execute function public.crear_fichas_chofer();

create function public.soy_chofer()
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and maneja)
$$;

-- Las funciones del chofer (aceptar, salir, finalizar, tomar, devolver, ubicación…) y las que le asignan viajes miraban el rol:
-- ahora miran si maneja. Solo cambia esa parte; lo demás queda igual.
do $$
declare
  f record;
  antes text;
  despues text;
  cambiadas int := 0;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and p.proname in ('anunciarme', 'salir_de_cola', 'cambiar_mi_estado', 'salir_a_hacer_viaje', 'aceptar_viaje',
        'rechazar_viaje', 'crear_clave_ubicacion', 'cargar_pago', 'tomar_viaje', 'finalizar_viaje', 'devolver_viaje',
        'asignar_viaje', 'ofrecer_viajes_fijos')
  loop
    antes := pg_get_functiondef(f.oid);
    despues := replace(antes, 'public.mi_rol() is distinct from ''chofer''', 'not public.soy_chofer()');
    despues := replace(despues, 'public.mi_rol() = ''chofer'' and quien', 'public.soy_chofer() and quien');
    despues := replace(despues, 'rol = ''chofer'' and activo', 'maneja and activo');
    if despues = antes then raise exception 'No se encontró qué cambiar en %', f.oid::regprocedure; end if;
    execute despues;
    cambiadas := cambiadas + 1;
  end loop;
  if cambiadas <> 13 then raise exception 'Se esperaban 13 funciones y se cambiaron %', cambiadas; end if;
end;
$$;

-- Si no está oculto, los choferes ven su nombre en la cola.
alter policy "choferes ven nombres de compañeros" on public.perfiles
  using (public.mi_rol() = 'chofer' and maneja and activo and public.es_chofer_visible(id));

-- El usuario (admin) maneja desde ahora, y pasan a su nombre los 2 viajes que hizo con el usuario de prueba p2.
update public.perfiles set maneja = true where id = '6ddb90af-f59f-4b82-92a5-779cf29014b3';
update public.viajes set chofer_id = '6ddb90af-f59f-4b82-92a5-779cf29014b3'
where id in (1840, 1871) and chofer_id = (select id from public.perfiles where nombre = 'p2');
update public.planilla_envios set pendiente = true, pedido_en = now(), intentos = 0, error = null, tomado_en = null
where viaje_id in (1840, 1871);
