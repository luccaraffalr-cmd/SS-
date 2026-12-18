-- 077: el registro de las tareas automáticas (pg_cron) se borra solo (18/12/2026).
-- Cada tarea que corre cada minuto (repartir viajes, avisos…) deja una fila en cron.job_run_details que nunca se borraba: llegó a
-- 72 MB (casi la mitad de la base, con un límite de 500 MB en el plan gratis) y crecía casi 1 MB por día. Solo sirve para ver si
-- una tarea falló hace poco: alcanza con los últimos 3 días.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

delete from cron.job_run_details where end_time < now() - interval '3 days';

select cron.schedule('limpiar-registro-de-tareas', '30 7 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);
