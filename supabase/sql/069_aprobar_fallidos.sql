-- 069: los viajes fallidos también los tiene que aprobar gestión, igual que los pagos (pedido del 16/12/2026).
--   - Se aprueban con el mismo tick y la misma burbuja verde. Solo los admins.
--   - No es un estado nuevo: el viaje sigue "fallido" y se anota quién y cuándo lo aprobó (aprobado_en / aprobado_por, SQL 038).
--   - Aprobarlo no mueve plata: un fallido no tiene importe ni comisión.
--   - Los fallidos viejos quedan para aprobar.
-- Cambia las tres funciones del 038. Se ejecuta una sola vez en Supabase → SQL Editor.

-- La aprobación se pierde si cambia el pago o si el viaje cambia de estado (antes: si dejaba de estar "finalizado").
create or replace function public.viajes_cuidar_aprobacion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.aprobando', true), '') <> '1' then
    if tg_op = 'INSERT' then
      new.aprobado_en := null;
      new.aprobado_por := null;
      return new;
    end if;
    new.aprobado_en := old.aprobado_en;
    new.aprobado_por := old.aprobado_por;
  end if;

  if tg_op = 'UPDATE' and old.aprobado_en is not null and new.aprobado_en is not null
     and ((new.importe, new.forma_pago, new.cuenta_id, new.cuenta_otro, new.demora, new.peaje, new.nafta, new.pago_cargado_en)
          is distinct from
          (old.importe, old.forma_pago, old.cuenta_id, old.cuenta_otro, old.demora, old.peaje, old.nafta, old.pago_cargado_en)
          or new.estado is distinct from old.estado) then
    new.aprobado_en := null;
    new.aprobado_por := null;
    perform public.registrar(new.id, case when old.estado = 'fallido'
      then 'Se quitó la aprobación del fallido (cambió el viaje)'
      else 'Se quitó la aprobación del pago (cambió el pago): hay que volver a aprobarlo' end);
  end if;
  return new;
end;
$$;

-- Aprobar varios de una vez: pagos y fallidos (los que ya estaban aprobados o no están terminados se saltean).
create or replace function public.aprobar_pagos(p_viajes bigint[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  aprobado record;
  cuantos integer := 0;
begin
  if public.mi_rol() is distinct from 'admin' then raise exception 'Solo los administradores aprueban pagos.'; end if;
  perform set_config('app.aprobando', '1', true);
  for aprobado in
    update public.viajes set aprobado_en = now(), aprobado_por = auth.uid()
    where id = any (p_viajes) and estado in ('finalizado', 'fallido') and aprobado_en is null
    returning id, estado
  loop
    perform public.registrar(aprobado.id, case when aprobado.estado = 'fallido' then 'Fallido aprobado' else 'Pago aprobado' end);
    cuantos := cuantos + 1;
  end loop;
  perform set_config('app.aprobando', '', true);
  return cuantos;
end;
$$;

create or replace function public.quitar_aprobacion(p_viaje bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estado text;
begin
  if public.mi_rol() is distinct from 'admin' then raise exception 'Solo los administradores quitan la aprobación.'; end if;
  perform set_config('app.aprobando', '1', true);
  update public.viajes set aprobado_en = null, aprobado_por = null where id = p_viaje and aprobado_en is not null
  returning estado into v_estado;
  if found then
    perform public.registrar(p_viaje, case when v_estado = 'fallido' then 'Se quitó la aprobación del fallido'
      else 'Se quitó la aprobación del pago' end);
  end if;
  perform set_config('app.aprobando', '', true);
end;
$$;
