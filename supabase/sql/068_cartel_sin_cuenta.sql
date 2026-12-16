-- 068: el cartel "clientes sin su cuenta" (15/12/2026) muestra solo a los que tienen algún viaje a cuenta que no cayó en ninguna. Si el
-- chofer ya eligió una cuenta (por ejemplo, la de una empresa que pagó un viaje), el cliente puede quedar sin cuenta propia.
-- Es cuentas_clientes() del 066 con ese único cambio. Se ejecuta una sola vez en Supabase → SQL Editor.

create or replace function public.cuentas_clientes()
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
        -- Solo si algún viaje no cayó en ninguna cuenta (068).
        having bool_or(a.cuenta_id is null)
      ) x), '[]'::jsonb),
    'sin_cliente', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'dia', a.dia, 'nombre', a.cliente_nombre, 'escrito', a.escrito,
                                          'origen', a.origen, 'destino', a.destino, 'total', a.total) order by a.cuando desc)
      from public.viajes_a_cuenta() a where a.cliente_id is null and a.cuenta_id is null and a.suma), '[]'::jsonb)
  );
end;
$$;

notify pgrst, 'reload schema';
