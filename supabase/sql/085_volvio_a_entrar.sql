-- 085: "Volvió a entrar" en el pago del chofer (23/12/2026, pedido del usuario).
-- En el ticket del pago, el botón de nafta se reemplaza por "Volvió a entrar": cada toque suma el adicional de la lista
-- (tarifas.adicional_vuelta) al precio del viaje. La plata va dentro del importe (paga comisión como el precio) y acá se
-- guarda cuántas veces fue, para que esos viajes no cambien el precio de siempre ni cuenten en el acierto (como la demora).

alter table public.viajes add column if not exists vueltas smallint not null default 0
  check (vueltas between 0 and 20);

-- Los km, la espera y las vueltas que cargó el chofer (la anterior no tenía vueltas).
drop function if exists public.anotar_km_espera(bigint, numeric, integer);
create or replace function public.anotar_km_espera(p_viaje bigint, p_km numeric, p_espera_min integer, p_vueltas integer default 0)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_km < 0 or p_km > 2000 or p_espera_min < 0 or p_espera_min > 1440 or p_vueltas < 0 or p_vueltas > 20 then
    raise exception 'Los km, la espera o las vueltas no tienen sentido.';
  end if;
  if not (public.puede_gestionar(p_viaje)
          or exists (select 1 from public.viajes where id = p_viaje and chofer_id = auth.uid())) then
    raise exception 'No podés cambiar este viaje.';
  end if;
  update public.viajes set km = p_km, espera_min = p_espera_min, vueltas = coalesce(p_vueltas, 0) where id = p_viaje;
end;
$$;
revoke execute on function public.anotar_km_espera(bigint, numeric, integer, integer) from public, anon;
grant execute on function public.anotar_km_espera(bigint, numeric, integer, integer) to authenticated;

-- Aprende el precio de un viaje cobrado (080), salteando también los que volvieron a entrar.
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
     or coalesce(v.demora, 0) > 0 or v.vueltas > 0 or (v.aprobado_en is null and not p_sin_aprobar) then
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

-- Lo cobrado en un viaje guardado (080): cuenta = aprobado, sin demora y sin vueltas.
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
           v.aprobado_en is not null, v.aprobado_en is not null and coalesce(v.demora, 0) = 0 and v.vueltas = 0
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

-- Qué tan bien viene sugiriendo la app (081), sin los viajes con demora ni vueltas.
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
        and coalesce(demora, 0) = 0 and vueltas = 0 and finalizado_en >= p_desde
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
