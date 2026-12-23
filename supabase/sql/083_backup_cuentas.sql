-- 083: copia de las cuentas corrientes a una planilla de Google, todas las noches (23/12/2026: "copia sola a Drive").
-- La escribe la función "backup" (secret BACKUP_ID: la planilla "Backup cuentas corrientes - Senda Segura", compartida como
-- editor con la cuenta de servicio de la app). Cada noche reescribe las hojas con todo lo de hoy y suma el saldo del día a un
-- historial. Si algo se borra en la app, queda en la planilla (y en su historial de versiones de Google).
-- Se ejecuta una sola vez en Supabase → SQL Editor.

-- Todo lo que va a la planilla. Solo para la función (service_role), nunca para los usuarios.
create or replace function public.backup_cuentas()
returns jsonb
language sql
stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'saldos', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.activo desc, x.nombre)
      from (
        select c.id, c.nombre, c.tipo, c.telefono, c.activo,
               coalesce(m.movimientos, 0) + coalesce(a.viajes, 0) as saldo,
               coalesce(a.cantidad, 0) as viajes,
               (select string_agg(cl.nombre, ', ' order by cl.nombre) from public.clientes cl where cl.cuenta_id = c.id) as clientes
        from public.cuentas_corrientes c
        left join (select cuenta_id, sum(case when tipo = 'pago' then -monto else monto end) as movimientos
                   from public.movimientos_cuenta group by cuenta_id) m on m.cuenta_id = c.id
        left join (select cuenta_id, sum(total) as viajes, count(*) as cantidad
                   from public.viajes_a_cuenta() where suma group by cuenta_id) a on a.cuenta_id = c.id
      ) x), '[]'::jsonb),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'cuenta', c.nombre, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto,
                                          'nota', m.nota, 'quien', p.nombre, 'creado_en', m.creado_en) order by c.nombre, m.fecha, m.id)
      from public.movimientos_cuenta m
      join public.cuentas_corrientes c on c.id = m.cuenta_id
      left join public.perfiles p on p.id = m.creado_por), '[]'::jsonb),
    'viajes', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'cuenta', c.nombre, 'dia', a.dia, 'cliente', a.cliente_nombre,
                                          'origen', a.origen, 'destino', a.destino, 'chofer', a.chofer, 'importe', a.importe,
                                          'demora', a.demora, 'peaje', a.peaje, 'total', a.total)
                       order by c.nombre nulls last, a.cuando, a.id)
      from public.viajes_a_cuenta() a left join public.cuentas_corrientes c on c.id = a.cuenta_id
      where a.suma), '[]'::jsonb)
  );
$$;
revoke execute on function public.backup_cuentas() from public, anon, authenticated;
grant execute on function public.backup_cuentas() to service_role;

-- Le pide a la función "backup" que haga la copia.
create or replace function public.pedir_backup()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://yomjqdbaatydpvazkvvg.supabase.co/functions/v1/backup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlvbWpxZGJhYXR5ZHB2YXprdnZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA2MDAzODUsImV4cCI6MjEwNjE3NjM4NX0.7qNU5RVjZ-am6wg5qXf9J85wikDHstVemt8fJaoOca4'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function public.pedir_backup() from public, anon, authenticated;

-- Todas las noches a las 3:00 de Argentina (6:00 UTC).
select cron.schedule('backup-cuentas', '0 6 * * *', 'select public.pedir_backup()');

notify pgrst, 'reload schema';
