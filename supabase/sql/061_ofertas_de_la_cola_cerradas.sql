-- Ofertas de la cola sin aceptar: el chofer no puede leerlas desde la base (pedido del 10/12/2026, sigue al 060).
-- Mientras no la acepta, la oferta le llega por mis_ofertas_de_la_cola() (solo el horario). Al aceptarla vuelve a leer
-- el viaje entero, como siempre. Los adjuntos de esas ofertas tampoco (la regla de la carpeta "adjuntos" mira esta).
-- IMPORTANTE: va DESPUÉS de publicar la página nueva y de que los celulares se actualicen ("Hay una versión nueva"):
-- las pantallas viejas leen las ofertas de la tabla y dejarían de verlas.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

alter policy "chofer ve sus viajes" on public.viajes
  using (public.mi_rol() = 'chofer' and chofer_id = auth.uid()
         and not (estado = 'ofrecido' and asignado_por is null));
