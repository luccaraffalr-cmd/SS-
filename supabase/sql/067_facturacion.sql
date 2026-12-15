-- 067: facturación de la remisería y saldos de todos los choferes en la app (15/12/2026). Segunda etapa para dejar el Excel.
-- Reemplaza las hojas "TD Comision", "Facturacion por dia" y "Facturacion Mensual" de la planilla, con la misma cuenta:
--   comisión = (importe + demora) × el % del viaje, sin peaje · en dólares = comisión ÷ dólar blue (venta) de ese día.
-- Desde el 19/10/2026 (cuando arrancó la planilla de la app). Solo admin. Se ejecuta una sola vez en Supabase → SQL Editor.

-- El dólar blue de cada día. Lo trae sola la base (cron "dolar-blue") de una página pública y gratis; no se le manda ningún dato.
create table public.dolar_blue (
  fecha date primary key,
  venta numeric(12, 2) not null check (venta > 0)
);
alter table public.dolar_blue enable row level security;
create policy "admin ve el dolar" on public.dolar_blue for select to authenticated using (public.mi_rol() = 'admin');

-- Una sola fila: el pedido en curso (pg_net contesta después) y cuándo se hizo el último.
create table public.dolar_pedido (
  unico boolean primary key default true check (unico),
  pedido bigint,
  pedido_en timestamptz
);
insert into public.dolar_pedido default values;
alter table public.dolar_pedido enable row level security; -- sin políticas: solo la usa la función

-- Cada 5 minutos: si ya llegó la respuesta, la guarda; si pasaron 3 horas del último pedido, pide de nuevo. Trae toda la lista, así
-- que si la página no anda unos días, se completa sola cuando vuelve.
create function public.actualizar_dolar()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  p public.dolar_pedido;
  r record;
begin
  select * into p from public.dolar_pedido for update;
  if p.pedido is not null then
    select status_code, content into r from net._http_response where id = p.pedido;
    if found then
      update public.dolar_pedido set pedido = null;
      if r.status_code = 200 then
        insert into public.dolar_blue (fecha, venta)
        select (x ->> 'fecha')::date, (x ->> 'venta')::numeric
        from jsonb_array_elements(r.content::jsonb) x
        where (x ->> 'fecha')::date >= date '2026-10-01' and (x ->> 'venta')::numeric > 0
        on conflict (fecha) do update set venta = excluded.venta where dolar_blue.venta <> excluded.venta;
      end if;
      return;
    end if;
  end if;
  if p.pedido_en is null or p.pedido_en < now() - interval '3 hours' then
    update public.dolar_pedido
    set pedido = net.http_get(url := 'https://api.argentinadatos.com/v1/cotizaciones/dolares/blue/', timeout_milliseconds := 20000),
        pedido_en = now();
  end if;
end;
$$;
revoke execute on function public.actualizar_dolar() from public, anon, authenticated;

-- Los viajes cobrados (los mismos que van a la planilla: finalizados con el pago cargado), con su día y su comisión. Uso interno.
create function public.viajes_cobrados()
returns table (chofer_id uuid, dia date, forma_pago text, porcentaje numeric, importe numeric, demora numeric, peaje numeric,
               nafta numeric, total numeric, comision numeric)
language sql stable
set search_path = public
as $$
  select v.chofer_id, (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date, v.forma_pago::text, p.porcentaje,
         coalesce(v.importe, 0), coalesce(v.demora, 0), coalesce(v.peaje, 0), coalesce(v.nafta, 0),
         coalesce(v.importe, 0) + coalesce(v.demora, 0),
         (coalesce(v.importe, 0) + coalesce(v.demora, 0)) * p.porcentaje / 100
  from public.viajes v
  cross join lateral (select case when v.tipo = 'programado' and v.hora_presentacion is not null
                                  then v.hora_presentacion else coalesce(v.iniciado_en, v.hora_asignacion) end as cuando) f
  cross join lateral (select coalesce(v.comision_porcentaje, 20) as porcentaje) p
  where v.estado = 'finalizado' and v.pago_cargado_en is not null
    and (f.cuando at time zone 'America/Argentina/Buenos_Aires')::date >= date '2026-10-19'
$$;
revoke execute on function public.viajes_cobrados() from public, anon, authenticated;

-- Todos los meses, y el mes pedido (cualquier día de ese mes; sin nada, el actual) por día y por chofer.
create function public.facturacion(p_mes date default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_mes date := date_trunc('month', coalesce(p_mes, v_hoy))::date;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso para ver la facturación.'; end if;
  return (
    with dias as (select distinct dia from public.viajes_cobrados()),
    -- El dólar de ese día o, si no hay (fin de semana, o todavía no llegó), el último anterior.
    cotizado as (
      select d.dia, (select b.venta from public.dolar_blue b where b.fecha <= d.dia order by b.fecha desc limit 1) as dolar
      from dias d),
    t as (
      select v.chofer_id, v.dia, date_trunc('month', v.dia)::date as mes, v.total, v.comision, c.dolar, v.comision / c.dolar as usd
      from public.viajes_cobrados() v join cotizado c using (dia))
    select jsonb_build_object(
      'mes', v_mes, 'hoy', v_hoy,
      'dolar', (select jsonb_build_object('fecha', fecha, 'venta', venta) from public.dolar_blue order by fecha desc limit 1),
      'meses', coalesce((
        select jsonb_agg(jsonb_build_object('mes', mes, 'viajes', viajes, 'total', total, 'comision', comision, 'usd', usd,
            -- Días que ya pasaron (octubre, desde el 19), para el promedio por día.
            'dias', least((mes + interval '1 month - 1 day')::date, v_hoy) - greatest(mes, date '2026-10-19') + 1) order by mes desc)
        from (select mes, count(*) as viajes, round(sum(total), 2) as total, round(sum(comision), 2) as comision,
                     round(sum(usd), 2) as usd from t group by mes) m), '[]'::jsonb),
      'dias', coalesce((
        select jsonb_agg(to_jsonb(d) order by d.dia desc)
        from (select dia, count(*) as viajes, round(sum(total), 2) as total, round(sum(comision), 2) as comision,
                     round(sum(usd), 2) as usd, max(dolar) as dolar from t where mes = v_mes group by dia) d), '[]'::jsonb),
      'choferes', coalesce((
        select jsonb_agg(to_jsonb(c) order by c.comision desc, c.nombre)
        from (select t.chofer_id as id, coalesce(p.nombre, 'Sin chofer') as nombre, count(*) as viajes, round(sum(t.total), 2) as total,
                     round(sum(t.comision), 2) as comision, round(sum(t.usd), 2) as usd
              from t left join public.perfiles p on p.id = t.chofer_id where t.mes = v_mes group by t.chofer_id, p.nombre) c), '[]'::jsonb)));
end;
$$;
revoke execute on function public.facturacion(date) from public, anon;
grant execute on function public.facturacion(date) to authenticated;

-- Lo necesario para el saldo de cada chofer. La cuenta la hace src/cuentas.js, la misma de su ficha: acá van sus viajes sumados por día,
-- forma de pago y %, desde la última vez que se le puso un saldo (lo de antes ya no cambia nada).
create function public.saldos_choferes()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No tenés permiso para ver estas cuentas.'; end if;
  return (
    with ch as (
      select p.id, p.nombre, p.activo, co.parte_duenio,
             coalesce((select max(a.fecha) from public.ajustes_saldo a where a.chofer_id = p.id and a.tipo = 'fijar'), date '2026-10-19') as desde
      from public.perfiles p left join public.comisiones co on co.chofer_id = p.id
      where p.rol::text = 'chofer' or p.maneja),
    v as (
      select chofer_id, dia, forma_pago, porcentaje as comision, sum(importe) as importe, sum(demora) as demora, sum(peaje) as peaje,
             sum(nafta) as nafta
      from public.viajes_cobrados() group by 1, 2, 3, 4)
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', ch.id, 'nombre', ch.nombre, 'activo', ch.activo, 'parte_duenio', ch.parte_duenio,
      'viajes', coalesce((select jsonb_agg(to_jsonb(v) - 'chofer_id') from v where v.chofer_id = ch.id and v.dia >= ch.desde), '[]'::jsonb),
      'ajustes', coalesce((select jsonb_agg(jsonb_build_object('dia', a.fecha, 'tipo', a.tipo, 'monto', a.monto) order by a.fecha, a.creado_en)
                           from public.ajustes_saldo a where a.chofer_id = ch.id and a.fecha >= ch.desde), '[]'::jsonb)) order by ch.nombre), '[]'::jsonb)
    from ch);
end;
$$;
revoke execute on function public.saldos_choferes() from public, anon;
grant execute on function public.saldos_choferes() to authenticated;

-- El primer pedido sale ahora y se guarda en la primera pasada del cron (5 minutos).
select cron.schedule('dolar-blue', '*/5 * * * *', 'select public.actualizar_dolar()');
select public.actualizar_dolar();

notify pgrst, 'reload schema';
