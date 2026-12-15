-- 065: el chofer puede cambiar el destino al cargar el pago (pedido del 15/12/2026): es muy normal que el cliente cambie de
-- destino una vez en el auto. Hasta ahora (041) solo lo podía escribir si el viaje se había cargado sin destino.
-- La usan finalizar_viaje y cargar_pago (no cambian), antes de guardar el pago: así a la planilla va el destino nuevo.
-- En el historial del viaje quedan el destino de antes y el nuevo.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create or replace function public.completar_destino(p_viaje bigint, p_destino text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes text;
  v_nuevo text := nullif(trim(p_destino), '');
begin
  if v_nuevo is null then return; end if;  -- no lo cambió
  select destino into v_antes from public.viajes where id = p_viaje for update;
  if v_nuevo is not distinct from v_antes then return; end if;

  update public.viajes set destino = v_nuevo where id = p_viaje;
  if v_antes is not null then
    perform public.registrar(p_viaje, 'El chofer cambió el destino: antes "' || v_antes || '", ahora "' || v_nuevo || '"');
  end if;
end;
$$;
revoke execute on function public.completar_destino(bigint, text) from public, anon, authenticated;
