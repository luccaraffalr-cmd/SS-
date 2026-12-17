-- 070: buscador de viajes en gestión (pedido del 16/12/2026).
--   - Busca en los viajes de todas las fechas, por cliente, teléfono, dirección, destino, observaciones, chofer o número de
--     viaje, sin importar tildes ni mayúsculas. Con varias palabras, tienen que estar todas ("perez terminal").
--   - No muestra los eliminados (esos, solo con su filtro).
--   - No es "security definer": cada uno busca solo en los viajes que ya puede ver; y además, solo gestión.
-- Se ejecuta una sola vez en Supabase → SQL Editor.

create or replace function public.buscar_viajes(p_texto text)
returns setof public.viajes
language sql
stable
set search_path = public
as $$
  with busqueda as (
    select array_remove(regexp_split_to_array(
      lower(translate(trim(coalesce(p_texto, '')), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '\s+'), '') as palabras,
      (select public.mi_rol()) as rol
  )
  select v.*
  from busqueda b
  join public.viajes v on b.rol in ('admin', 'operador') and cardinality(b.palabras) > 0 and v.estado <> 'anulado'
  left join public.perfiles p on p.id = v.chofer_id
  cross join lateral (
    select lower(translate(concat_ws(' ', v.cliente_nombre, v.cliente_telefono, v.origen, v.destino, v.observaciones, p.nombre),
        'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')) as texto,
      regexp_replace(coalesce(v.cliente_telefono, ''), '\D', '', 'g') as telefono
  ) t
  where not exists (
    select 1 from unnest(b.palabras) w
    where strpos(t.texto, w) = 0
      and ltrim(w, '#') <> v.id::text
      and not (w ~ '^\d{4,}$' and strpos(t.telefono, w) > 0)
  );
$$;
revoke execute on function public.buscar_viajes(text) from public, anon;
grant execute on function public.buscar_viajes(text) to authenticated;
