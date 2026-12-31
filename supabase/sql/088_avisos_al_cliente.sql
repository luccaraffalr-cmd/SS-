-- 088: avisos del chofer al cliente por el link de seguimiento (31/12/2026, pedido del usuario).
-- Algunos clientes, después de que el chofer les escribe por WhatsApp, le piden el próximo viaje a él y no a la remisería.
-- Ahora "En 5 minutos llego", "Estoy con demora" y "Ya estoy" le aparecen al cliente en la página del link, sin que el
-- chofer le pase su número. El chofer ve si el cliente ya lo vio. WhatsApp queda para cuando haga falta.
-- En una tabla aparte (no en viajes) para no disparar los avisos y triggers de cada cambio del viaje.

create table if not exists public.avisos_cliente (
  id bigint generated always as identity primary key,
  viaje_id bigint not null references public.viajes (id) on delete cascade,
  aviso text not null check (aviso in ('cinco_minutos', 'demora', 'llegue')),
  creado_en timestamptz not null default now(),
  visto_en timestamptz
);
create index if not exists avisos_cliente_viaje on public.avisos_cliente (viaje_id, creado_en desc);

alter table public.avisos_cliente enable row level security;
-- Los ve el chofer de ese viaje y gestión (admin). Se escriben solo con avisar_cliente() y ver_seguimiento().
drop policy if exists "chofer del viaje y admin ven los avisos" on public.avisos_cliente;
create policy "chofer del viaje y admin ven los avisos" on public.avisos_cliente for select to authenticated
  using (public.mi_rol() = 'admin'
         or exists (select 1 from public.viajes v where v.id = viaje_id and v.chofer_id = auth.uid()));

-- Para que el chofer vea al instante cuando el cliente lo vio.
do $$ begin
  alter publication supabase_realtime add table public.avisos_cliente;
exception when duplicate_object then null; end $$;

-- El número de la remisería, para el mensaje "Para tu próximo viaje" (no va en el repo: se pone a mano).
alter table public.config_app add column if not exists telefono_remiseria text;

create or replace function public.avisar_cliente(p_viaje bigint, p_aviso text)
returns public.avisos_cliente
language plpgsql security definer set search_path = public
as $$
declare
  v public.viajes;
  fila public.avisos_cliente;
begin
  if not public.soy_chofer() then raise exception 'Solo para choferes'; end if;
  select * into v from public.viajes where id = p_viaje;
  if not found or v.chofer_id is distinct from auth.uid() or v.estado <> 'asignado' or v.iniciado_en is null then
    raise exception 'Este viaje no está en curso.';
  end if;
  if v.codigo_seguimiento is null then raise exception 'Este viaje no tiene link de seguimiento.'; end if;

  insert into public.avisos_cliente (viaje_id, aviso) values (p_viaje, p_aviso) returning * into fila;
  perform public.registrar(p_viaje, 'Le avisó al cliente por el link: ' || case p_aviso
    when 'cinco_minutos' then 'en 5 minutos llega' when 'demora' then 'está con demora' else 'ya llegó' end);
  return fila;
end;
$$;
revoke all on function public.avisar_cliente(bigint, text) from public, anon;
grant execute on function public.avisar_cliente(bigint, text) to authenticated;

-- ver_seguimiento: igual que antes, más el último aviso del chofer mientras va a buscarlo (y lo marca como visto).
-- Deja de ser STABLE porque anota cuándo lo vio el cliente.
create or replace function public.ver_seguimiento(codigo text)
returns json
language plpgsql volatile security definer set search_path = public
as $function$
declare
  v public.viajes;
  ch public.choferes;
  pr public.choferes_privado;
  u public.ubicaciones;
  a public.avisos_cliente;
begin
  select * into v from public.viajes where codigo_seguimiento = codigo;
  if not found then return json_build_object('estado', 'inexistente'); end if;

  -- Terminado: el chofer y cómo pagarle, sin dónde está.
  if v.estado in ('pago_pendiente', 'finalizado') and v.chofer_id is not null then
    select * into ch from public.choferes where id = v.chofer_id;
    select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
    return json_build_object(
      'estado', 'terminado',
      'chofer', public.nombre_de(v.chofer_id),
      'modelo', ch.auto_modelo,
      'color', ch.auto_color,
      'patente', ch.patente,
      'foto', ch.foto_auto,
      'dni', pr.dni,
      'alias', pr.alias
    );
  end if;
  -- Eliminado o fallido: 'terminado' con cancelado = true (así la página vieja sigue diciendo 'Viaje terminado').
  if v.estado in ('anulado', 'fallido') then return json_build_object('estado', 'terminado', 'cancelado', true); end if;
  if v.estado not in ('ofrecido', 'asignado', 'sin_chofer') then return json_build_object('estado', 'terminado'); end if;

  -- Todavía no salió a buscarlo: la fecha y la hora, y el chofer si ya lo aceptó, con su DNI (sin dónde está).
  if v.iniciado_en is null then
    if v.estado = 'asignado' then
      select * into ch from public.choferes where id = v.chofer_id;
      select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
    end if;
    return json_build_object(
      'estado', 'esperando',
      'tipo', v.tipo,
      'presentacion', v.hora_presentacion,
      'chofer', case when v.estado = 'asignado' then public.nombre_de(v.chofer_id) end,
      'modelo', ch.auto_modelo,
      'color', ch.auto_color,
      'patente', ch.patente,
      'foto', ch.foto_auto,
      'dni', pr.dni
    );
  end if;

  select * into ch from public.choferes where id = v.chofer_id;
  select * into pr from public.choferes_privado where chofer_id = v.chofer_id;
  select * into u from public.ubicaciones where chofer_id = v.chofer_id;
  -- Solo los de este viaje desde que salió (si se lo sacaron a otro chofer, no se ven los avisos de aquel).
  select * into a from public.avisos_cliente
  where viaje_id = v.id and creado_en >= v.iniciado_en order by creado_en desc limit 1;
  if a.id is not null and a.visto_en is null then
    update public.avisos_cliente set visto_en = now() where id = a.id;
  end if;

  return json_build_object(
    'estado', 'activo',
    'chofer', public.nombre_de(v.chofer_id),
    'modelo', ch.auto_modelo,
    'color', ch.auto_color,
    'patente', ch.patente,
    'foto', ch.foto_auto,
    'dni', pr.dni,
    'alias', pr.alias,
    'lat', u.lat,
    'lon', u.lon,
    'velocidad', u.velocidad,
    'segundos', case when u.reportado_en is not null then extract(epoch from now() - u.reportado_en)::int end,
    'aviso', a.aviso,
    'aviso_en', a.creado_en
  );
end;
$function$;
