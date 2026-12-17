-- 071: el chofer puede corregir el destino de un viaje ya terminado, también después de cargar el pago (pedido del 16/12/2026).
-- Hasta ahora (065) lo podía cambiar solo mientras cargaba el pago. Se hace desde su "📒 Historial".
--   - Solo en sus viajes terminados (con el pago cargado o pendiente). No toca la plata ni la aprobación.
--   - En el historial del viaje quedan el destino de antes y el nuevo (completar_destino, 065), y la planilla se corrige sola.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create or replace function public.corregir_mi_destino(p_viaje bigint, p_destino text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.mi_rol() is null then raise exception 'No tenés permiso.'; end if;
  if nullif(trim(p_destino), '') is null then raise exception 'Escribí el destino.'; end if;
  perform 1 from public.viajes
    where id = p_viaje and chofer_id = auth.uid() and estado in ('pago_pendiente', 'finalizado');
  if not found then raise exception 'Solo podés cambiar el destino de tus viajes terminados.'; end if;
  perform public.completar_destino(p_viaje, p_destino);
end;
$$;
revoke execute on function public.corregir_mi_destino(bigint, text) from public, anon;
grant execute on function public.corregir_mi_destino(bigint, text) to authenticated;
