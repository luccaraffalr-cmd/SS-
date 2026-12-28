-- 086: precio fijo del viaje (23/12/2026, pedido del usuario).
-- Al cargar el viaje, gestión puede cerrar un candado al lado del precio: es el precio ya arreglado con el cliente, no una
-- sugerencia. El chofer no lo puede cambiar al cobrar, salvo que cambie el destino (ahí carga el precio como siempre).
-- La demora, el peaje y "volvió a entrar" se suman igual. Sin precio, no hay candado.

alter table public.viajes add column if not exists precio_fijo boolean not null default false;
