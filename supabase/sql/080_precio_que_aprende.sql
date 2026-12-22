-- 080: el precio sugerido de cada viaje guardado aprende de lo que cobran los choferes (pedido del 21/12/2026).
-- Hasta ahora el precio de los viajes guardados (056) lo cargaba gestión a mano y casi ninguno lo tenía. Ahora:
--   - Cuando un admin aprueba el pago de un viaje, si coincide con un viaje guardado del cliente (mismo origen y destino,
--     con clave_cliente de 050), lo cobrado pasa a ser el precio sugerido. Solo si:
--       · no tuvo demora (un día con demora no es el precio de siempre),
--       · el destino es el mismo (si el chofer lo cambió al finalizar, 065, ya no coincide),
--       · es más nuevo que el precio que había.
--   - Si cambia mucho (más de un 25% para arriba o para abajo) no cambia de una: queda "a confirmar" (precio_pendiente)
--     y pasa recién si el viaje siguiente se cobra parecido a ese (es un aumento, no un caso raro).
--   - Si el precio no cambia, se actualiza la fecha ("precio del …"): se sigue cobrando eso.
--   - Si gestión cambia el precio a mano, se borra el "a confirmar".
--   - Para arrancar se pasan por esta misma regla todos los viajes cobrados (aprobados o no), del más viejo al más nuevo.
--   - Historial de lo cobrado en cada viaje guardado: historial_precio_guardado(), solo admins (el operador no ve plata).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.viajes_guardados
  add column precio_pendiente numeric(12, 2) check (precio_pendiente >= 0);  -- un salto grande, hasta que se repita

-- La fecha del precio: se pone sola al cargarlo o cambiarlo a mano. Cuando lo aprende de un viaje (app.precio_aprendido),
-- la fecha es la del viaje. Cambiarlo a mano borra el "a confirmar".
create or replace function public.viajes_guardados_fecha_precio()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('app.precio_aprendido', true), '') = '1' then
    return new;  -- lo pone aprender_precio, con la fecha del viaje
  end if;
  if new.precio is null then
    new.precio_fecha := null;
  elsif tg_op = 'INSERT' or new.precio is distinct from old.precio then
    new.precio_fecha := now();
  else
    new.precio_fecha := old.precio_fecha;
  end if;
  if tg_op = 'UPDATE' and new.precio is distinct from old.precio then
    new.precio_pendiente := null;
  end if;
  return new;
end;
$$;

-- Aprende el precio de un viaje cobrado. p_sin_aprobar = true solo para el arranque (viajes viejos sin aprobar).
create or replace function public.aprender_precio(p_viaje bigint, p_sin_aprobar boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.viajes;
  g public.viajes_guardados;
  fecha timestamptz;
  parecido constant numeric := 0.25;  -- hasta un 25% de diferencia es "parecido"
begin
  select * into v from public.viajes where id = p_viaje;
  if not found or v.estado <> 'finalizado' or v.cliente_id is null or coalesce(v.importe, 0) <= 0
     or coalesce(v.demora, 0) > 0 or (v.aprobado_en is null and not p_sin_aprobar) then
    return;
  end if;
  fecha := coalesce(v.finalizado_en, v.hora_presentacion, v.creado_en);

  select * into g from public.viajes_guardados
  where cliente_id = v.cliente_id and clave_cliente(origen) = clave_cliente(v.origen)
    and coalesce(clave_cliente(destino), '') = coalesce(clave_cliente(v.destino), '')
  for update;
  if not found or (g.precio_fecha is not null and fecha <= g.precio_fecha) then
    return;  -- no hay viaje guardado, o el precio que tiene es más nuevo
  end if;

  perform set_config('app.precio_aprendido', '1', true);
  if g.precio is null or abs(v.importe - g.precio) <= parecido * g.precio
     or (g.precio_pendiente is not null and abs(v.importe - g.precio_pendiente) <= parecido * g.precio_pendiente) then
    update public.viajes_guardados set precio = v.importe, precio_fecha = fecha, precio_pendiente = null where id = g.id;
  else
    update public.viajes_guardados set precio_pendiente = v.importe where id = g.id;
  end if;
  perform set_config('app.precio_aprendido', '', true);
end;
$$;
revoke execute on function public.aprender_precio(bigint, boolean) from public, anon, authenticated;

-- Al aprobar un pago, aprende el precio.
create or replace function public.viajes_aprender_precio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.aprender_precio(new.id);
  return null;
end;
$$;
create trigger viajes_aprender_precio after update of aprobado_en on public.viajes
  for each row when (old.aprobado_en is null and new.aprobado_en is not null and new.estado = 'finalizado')
  execute function public.viajes_aprender_precio();

-- Lo cobrado cada vez en un viaje guardado (los más nuevos primero). Solo admins.
-- cuenta = si entra en la regla del precio (aprobado y sin demora).
create or replace function public.historial_precio_guardado(p_guardado bigint)
returns table (viaje_id bigint, fecha timestamptz, importe numeric, demora numeric, aprobado boolean, cuenta boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.mi_rol() is distinct from 'admin' then raise exception 'Solo los administradores ven lo cobrado.'; end if;
  return query
    select v.id, coalesce(v.finalizado_en, v.hora_presentacion, v.creado_en), v.importe, v.demora,
           v.aprobado_en is not null, v.aprobado_en is not null and coalesce(v.demora, 0) = 0
    from public.viajes_guardados g
    join public.viajes v on v.cliente_id = g.cliente_id and v.estado = 'finalizado' and coalesce(v.importe, 0) > 0
      and clave_cliente(v.origen) = clave_cliente(g.origen)
      and coalesce(clave_cliente(v.destino), '') = coalesce(clave_cliente(g.destino), '')
    where g.id = p_guardado
    order by 2 desc
    limit 50;
end;
$$;
revoke execute on function public.historial_precio_guardado(bigint) from public, anon;
grant execute on function public.historial_precio_guardado(bigint) to authenticated;

-- Arranque: todos los viajes cobrados pasan por la regla, del más viejo al más nuevo.
do $$
declare
  r record;
begin
  for r in
    select v.id from public.viajes v
    where v.estado = 'finalizado' and v.cliente_id is not null and coalesce(v.importe, 0) > 0
    order by coalesce(v.finalizado_en, v.hora_presentacion, v.creado_en)
  loop
    perform public.aprender_precio(r.id, true);
  end loop;
end;
$$;
