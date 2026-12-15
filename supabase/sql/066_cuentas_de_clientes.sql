-- 066: cuentas corrientes de los clientes en la app (15/12/2026): cuánto debe cada uno, sus viajes a cuenta y sus pagos.
-- Primer paso para dejar la planilla. No es retroactivo: cada cuenta arranca con lo que debía al terminar el 15/12/2026 (el
-- "saldo inicial") y la app suma desde el 16/12.
--   saldo = saldo inicial + viajes a cuenta (importe + demora + peaje) − pagos ± correcciones   (positivo: el cliente debe)
-- De qué cuenta es cada viaje: la que eligió el chofer al cobrar; si escribió el nombre a mano ("Otro"), la que tiene linkeada el
-- cliente del viaje. Así, al linkear un cliente con su cuenta, sus viajes ya cobrados caen solos ahí (no se toca el pago).
-- Solo el admin (los operadores no ven plata).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create table public.movimientos_cuenta (
  id         bigint generated always as identity primary key,
  cuenta_id  bigint not null references public.cuentas_corrientes (id),
  fecha      date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  -- inicial: lo que debía al terminar el 15/12/2026 (uno por cuenta; negativo = tenía plata a favor).
  -- pago: lo que pagó (siempre positivo; baja la deuda). ajuste: corrección (positivo = debe más; negativo = debe menos).
  tipo       text not null check (tipo in ('inicial', 'pago', 'ajuste')),
  monto      numeric(12, 2) not null check (tipo <> 'pago' or monto > 0),
  nota       text,
  creado_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index movimientos_cuenta_cuenta on public.movimientos_cuenta (cuenta_id, fecha);
create unique index movimientos_cuenta_un_inicial on public.movimientos_cuenta (cuenta_id) where tipo = 'inicial';

alter table public.movimientos_cuenta enable row level security;
create policy "admin gestiona movimientos de cuentas" on public.movimientos_cuenta
  for all to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

-- Primer día que suma la app.
create function public.cuentas_clientes_desde() returns date language sql immutable as $$ select date '2026-12-16' $$;

-- Los viajes cobrados a cuenta, con la cuenta de cada uno (null = sin linkear). "suma": si entra en el saldo: los del 16/12 en
-- adelante, y los de antes que se cobraron tarde (después de cargar el saldo inicial, que entonces no los tenía).
create function public.viajes_a_cuenta()
returns table (id bigint, cuenta_id bigint, cuando timestamptz, dia date, cliente_id bigint, cliente_nombre text, origen text,
  destino text, chofer text, importe numeric, demora numeric, peaje numeric, total numeric, elegida_id bigint, escrito text, suma boolean)
language sql
stable security definer
set search_path = public
as $$
  select v.id, c.cuenta, f.cuando, d.dia, v.cliente_id, coalesce(cl.nombre, v.cliente_nombre), v.origen, v.destino, p.nombre,
         v.importe, v.demora, v.peaje, v.importe + coalesce(v.demora, 0) + coalesce(v.peaje, 0), v.cuenta_id, v.cuenta_otro,
         d.dia >= public.cuentas_clientes_desde()
           or coalesce((select min(cp.hecho_en) from public.cambios_pago cp where cp.viaje_id = v.id), v.pago_cargado_en) > ini.creado_en
           is true
  from public.viajes v
  left join public.clientes cl on cl.id = v.cliente_id
  left join public.perfiles p on p.id = v.chofer_id
  cross join lateral (select coalesce(v.cuenta_id, cl.cuenta_id) as cuenta) c
  left join public.movimientos_cuenta ini on ini.cuenta_id = c.cuenta and ini.tipo = 'inicial'
  -- La fecha del viaje, como en las cuentas del chofer (063).
  cross join lateral (select case when v.tipo = 'programado' and v.hora_presentacion is not null
                                  then v.hora_presentacion else coalesce(v.iniciado_en, v.hora_asignacion) end as cuando) f
  cross join lateral (select (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date as dia) d
  where v.forma_pago = 'cuenta_corriente' and v.estado = 'finalizado' and v.pago_cargado_en is not null
$$;
revoke execute on function public.viajes_a_cuenta() from public, anon, authenticated;

-- La lista: cada cuenta con su saldo, los clientes con viajes a cuenta que todavía no tienen una linkeada, y los viajes a cuenta
-- sin cliente guardado.
create function public.cuentas_clientes()
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso para ver estas cuentas.'; end if;
  return jsonb_build_object(
    'desde', public.cuentas_clientes_desde(),
    'cuentas', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.activo desc, x.saldo desc, x.nombre)
      from (
        select c.id, c.nombre, c.tipo, c.telefono, c.activo,
               coalesce(m.movimientos, 0) + coalesce(a.viajes, 0) as saldo,
               coalesce(m.con_inicial, false) as con_inicial, coalesce(a.cantidad, 0) as cantidad
        from public.cuentas_corrientes c
        left join (select cuenta_id, sum(case when tipo = 'pago' then -monto else monto end) as movimientos,
                          bool_or(tipo = 'inicial') as con_inicial
                   from public.movimientos_cuenta group by cuenta_id) m on m.cuenta_id = c.id
        left join (select cuenta_id, sum(total) as viajes, count(*) as cantidad
                   from public.viajes_a_cuenta() where suma group by cuenta_id) a on a.cuenta_id = c.id
      ) x), '[]'::jsonb),
    'sin_linkear', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.cantidad desc, x.nombre)
      from (
        select cl.id, cl.nombre, count(*) as cantidad, count(*) filter (where a.suma) as desde_el_corte,
               max(a.dia) as ultimo,
               array_agg(distinct trim(a.escrito)) filter (where trim(a.escrito) <> '') as escritos,
               -- La cuenta que le eligieron los choferes, si fue en más de la mitad de sus viajes (con menos, mejor no sugerir).
               max(e.elegida_id) filter (where e.veces * 2 > e.todos) as sugerida_id,
               max(e.veces) as sugerida_veces
        from public.viajes_a_cuenta() a join public.clientes cl on cl.id = a.cliente_id
        left join (
          select distinct on (cliente_id) cliente_id, elegida_id, count(elegida_id) as veces,
                 sum(count(*)) over (partition by cliente_id) as todos
          from public.viajes_a_cuenta() where dia >= date '2026-10-19'
          group by cliente_id, elegida_id order by cliente_id, count(elegida_id) desc) e on e.cliente_id = cl.id
        where cl.cuenta_id is null and a.dia >= date '2026-10-19'
        group by cl.id, cl.nombre
      ) x), '[]'::jsonb),
    'sin_cliente', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'dia', a.dia, 'nombre', a.cliente_nombre, 'escrito', a.escrito,
                                          'origen', a.origen, 'destino', a.destino, 'total', a.total) order by a.cuando desc)
      from public.viajes_a_cuenta() a where a.cliente_id is null and a.cuenta_id is null and a.suma), '[]'::jsonb)
  );
end;
$$;

-- Una cuenta: sus viajes, sus movimientos y qué clientes la tienen.
create function public.cuenta_cliente(p_cuenta bigint)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso para ver estas cuentas.'; end if;
  return jsonb_build_object(
    'desde', public.cuentas_clientes_desde(),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', cl.id, 'nombre', cl.nombre) order by cl.nombre)
                          from public.clientes cl where cl.cuenta_id = p_cuenta), '[]'::jsonb),
    'viajes', coalesce((select jsonb_agg(to_jsonb(a) order by a.cuando, a.id)
                        from public.viajes_a_cuenta() a where a.cuenta_id = p_cuenta and a.suma), '[]'::jsonb),
    'movimientos', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'dia', m.fecha, 'tipo', m.tipo, 'monto', m.monto,
                               'nota', m.nota, 'quien', p.nombre) order by m.fecha, m.id)
                             from public.movimientos_cuenta m left join public.perfiles p on p.id = m.creado_por
                             where m.cuenta_id = p_cuenta), '[]'::jsonb)
  );
end;
$$;

-- Linkear un cliente con su cuenta: una que ya existe (p_cuenta) o una nueva (p_nombre). Devuelve el id de la cuenta.
-- Sus viajes sin cobrar la toman solos (disparador clientes_cambio_de_cuenta, 050).
create function public.linkear_cuenta(p_cliente bigint, p_cuenta bigint default null, p_nombre text default null)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cuenta bigint := p_cuenta;
  v_nombre text := nullif(regexp_replace(trim(p_nombre), '\s+', ' ', 'g'), '');
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'Solo para el admin.'; end if;
  if v_cuenta is null then
    if v_nombre is null then raise exception 'Escribí el nombre de la cuenta.'; end if;
    if exists (select 1 from public.cuentas_corrientes where lower(nombre) = lower(v_nombre)) then
      raise exception 'Ya hay una cuenta que se llama así: elegila de la lista.';
    end if;
    insert into public.cuentas_corrientes (nombre, tipo) values (v_nombre, 'cliente') returning id into v_cuenta;
  end if;
  update public.clientes set cuenta_id = v_cuenta where id = p_cliente;
  if not found then raise exception 'No se encontró el cliente: recargá la pantalla.'; end if;
  return v_cuenta;
end;
$$;

revoke execute on function public.cuentas_clientes(), public.cuenta_cliente(bigint), public.linkear_cuenta(bigint, bigint, text),
  public.cuentas_clientes_desde() from public, anon;
grant execute on function public.cuentas_clientes(), public.cuenta_cliente(bigint), public.linkear_cuenta(bigint, bigint, text)
  to authenticated;
notify pgrst, 'reload schema';
