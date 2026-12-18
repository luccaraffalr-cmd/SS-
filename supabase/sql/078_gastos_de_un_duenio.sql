-- 078: un gasto del auto puede ser de todos sus dueños o de uno solo (pedido del 18/12/2026).
-- duenio_id vacío = de todos (se reparte en partes iguales, como hasta ahora); con un dueño (su fila de duenios_auto, como en
-- movimientos_duenio) = lo paga entero ese dueño.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

alter table public.gastos_auto add column duenio_id bigint references public.duenios_auto (id) on delete cascade;
