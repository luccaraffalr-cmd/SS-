-- 079: un usuario para cada dueño de auto (pedido del 18/12/2026). Entra a la misma app (la página web) y ve solo su cuenta:
-- el saldo, cada chofer por separado, los totales de cada día (cuántos viajes y cuánto le toca), los pagos, los gastos y los
-- tickets de nafta. Nada de clientes, direcciones ni horarios. No puede cambiar nada.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

-- 1) El rol nuevo, y qué dueño es cada usuario.
alter table public.perfiles drop constraint perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check check (rol in ('admin', 'operador', 'chofer', 'duenio'));

alter table public.duenios add column perfil_id uuid unique references public.perfiles (id) on delete set null;

-- 2) Lo que antes dejaba pasar a "cualquiera con rol" ahora es solo para la remisería (un dueño no ve nada de la operación).
alter policy "ver cuentas corrientes" on public.cuentas_corrientes
  using ((select public.mi_rol()) in ('admin', 'operador', 'chofer'));

do $$
declare
  f text;
  def text;
begin
  foreach f in array array['viajes_esperando', 'ofertas_en_curso'] loop
    def := pg_get_functiondef(('public.' || f)::regproc);
    if position('public.mi_rol() is not null' in def) = 0 then
      raise exception 'No encontré el control de permisos en %', f;
    end if;
    execute replace(def, 'public.mi_rol() is not null', 'public.mi_rol() in (''admin'', ''operador'', ''chofer'')');
  end loop;
end $$;

-- 3) Unir un usuario con un dueño (lo hace el admin desde Usuarios). p_perfil vacío = el dueño se queda sin usuario.
create function public.vincular_duenio(p_duenio bigint, p_perfil uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso.'; end if;
  if p_perfil is not null and not exists (select 1 from public.perfiles where id = p_perfil and rol = 'duenio') then
    raise exception 'Ese usuario no es de un dueño.';
  end if;
  if p_perfil is not null then update public.duenios set perfil_id = null where perfil_id = p_perfil; end if;
  update public.duenios set perfil_id = p_perfil where id = p_duenio;
end;
$$;

-- 4) La cuenta del dueño: lo mismo que arma Cuentas → Dueños, pero de cada viaje solo los números (sin cliente, origen, destino
--    ni hora). La arma src/cuentas.js (armarCuentas y cuentaDelDuenio). El admin la puede pedir de cualquier dueño (p_duenio).
create function public.cuenta_de_duenio(p_duenio bigint default null)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_duenio public.duenios;
begin
  if p_duenio is not null and coalesce(public.mi_rol(), '') = 'admin' then
    select * into v_duenio from public.duenios where id = p_duenio;
  elsif coalesce(public.mi_rol(), '') = 'duenio' then
    select * into v_duenio from public.duenios where perfil_id = auth.uid();
  else
    raise exception 'No tenés permiso.';
  end if;
  if v_duenio.id is null then raise exception 'Tu usuario todavía no está unido a tu cuenta. Avisale a la remisería.'; end if;

  return jsonb_build_object(
    'nombre', v_duenio.nombre,
    'autos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'chofer_id', a.chofer_id,
        'chofer', p.nombre,
        'parte_duenio', co.parte_duenio,
        'duenio_directo', coalesce(co.duenio_directo, false),
        'otros', coalesce((select jsonb_agg(d2.nombre order by d2.nombre) from public.duenios_auto a2
                           join public.duenios d2 on d2.id = a2.duenio_id
                           where a2.chofer_id = a.chofer_id and a2.id <> a.id), '[]'::jsonb),
        'viajes', coalesce((
          select jsonb_agg(to_jsonb(x) order by x.dia)
          from (
            select (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date as dia, v.forma_pago,
                   v.importe, v.demora, v.peaje, v.nafta, coalesce(v.comision_porcentaje, 20) as comision
            from public.viajes v
            -- La fecha del viaje, como en cuentas_chofer (073).
            cross join lateral (select case when v.tipo = 'programado' and v.hora_presentacion is not null
                                            then v.hora_presentacion else coalesce(v.iniciado_en, v.hora_asignacion) end as cuando) f
            where v.chofer_id = a.chofer_id and v.estado = 'finalizado' and v.pago_cargado_en is not null
              and (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date >= d.desde
          ) x), '[]'::jsonb),
        'cargas', coalesce((
          select jsonb_agg(jsonb_build_object('id', n.id, 'dia', n.fecha, 'monto', n.monto, 'ticket', n.ticket, 'nota', n.nota)
                           order by n.fecha, n.creado_en)
          from public.cargas_nafta n where n.chofer_id = a.chofer_id and n.fecha >= d.desde), '[]'::jsonb),
        'movimientos', coalesce((
          select jsonb_agg(jsonb_build_object('id', m.id, 'duenio_id', m.duenio_id, 'fecha', m.fecha, 'tipo', m.tipo,
                                              'monto', m.monto, 'motivo', m.motivo) order by m.fecha, m.id)
          from public.movimientos_duenio m where m.duenio_id = a.id), '[]'::jsonb),
        'gastos', coalesce((
          select jsonb_agg(jsonb_build_object('id', g.id, 'chofer_id', g.chofer_id, 'duenio_id', g.duenio_id, 'fecha', g.fecha,
                                              'monto', g.monto, 'motivo', g.motivo) order by g.fecha, g.id)
          from public.gastos_auto g where g.chofer_id = a.chofer_id and (g.duenio_id is null or g.duenio_id = a.id)), '[]'::jsonb)
      ) order by p.nombre)
      from public.duenios_auto a
      join public.perfiles p on p.id = a.chofer_id
      left join public.comisiones co on co.chofer_id = a.chofer_id
      -- Desde cuándo cuenta (como cuentaDelDuenio): el último saldo inicial, o el 15/12/2026.
      cross join lateral (select coalesce((select max(m.fecha) from public.movimientos_duenio m
                                           where m.duenio_id = a.id and m.tipo = 'fijar'), date '2026-12-15') as desde) d
      where a.duenio_id = v_duenio.id), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.vincular_duenio(bigint, uuid) from public, anon;
grant execute on function public.vincular_duenio(bigint, uuid) to authenticated;
revoke execute on function public.cuenta_de_duenio(bigint) from public, anon;
grant execute on function public.cuenta_de_duenio(bigint) to authenticated;

-- 5) Los tickets de nafta de sus autos (en la carpeta privada "adjuntos").
create function public.duenio_ve_ticket(p_ruta text)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cargas_nafta n
    join public.duenios_auto a on a.chofer_id = n.chofer_id
    join public.duenios d on d.id = a.duenio_id
    where n.ticket = p_ruta and d.perfil_id = auth.uid())
$$;
revoke execute on function public.duenio_ve_ticket(text) from public, anon;
grant execute on function public.duenio_ve_ticket(text) to authenticated;

create policy "duenio ve los tickets de sus autos" on storage.objects
  for select to authenticated
  using (bucket_id = 'adjuntos' and (select public.mi_rol()) = 'duenio' and public.duenio_ve_ticket(name));
