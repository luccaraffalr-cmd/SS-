// Calcula los km que se cobran y el precio sugerido de un viaje, con Google Maps (pedido del 22/12/2026; SQL 081).
//   Km que se cobran = el viaje (origen → destino) + el camino desde la base hasta la punta más cercana. La vuelta no se cobra.
//   Cada dirección se busca primero en "lugares" (lugar_de: número solo = la base, "303 terravista" = "terravista"); si no
//   está, la busca Google (Geocoding) y la guarda "sin revisar". Los km entre dos puntos se le preguntan a Google (Routes)
//   una sola vez y quedan en "tramos".
// Se llama de tres formas:
//   { viaje_id }            la base, al cargar un viaje o cambiarle origen o destino: guarda km_previstos, precio_km y ruta.
//   { origen, destino }     gestión, para ver el precio antes de guardar el viaje (no guarda nada en el viaje).
//   { accion: 'sembrar' }   admin, una vez: busca con Google los lugares más usados que todavía no están.
// Secret: GOOGLE_MAPS_CLAVE (proyecto de Google "senda-segura-mapas", con límite por día; solo Geocoding y Routes).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const respuesta = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } })

type Tarifa = {
  id: number; por_km: number; km_fijos: Record<string, number>; base_lat: number; base_lng: number
}
type Lugar = { id: number; nombre: string; lat: number | null; lng: number | null; es_base: boolean; revisado: boolean }
type Punto = { lat: number; lng: number }
type Tramo = { metros: number; camino: string | null }

const CLAVE = Deno.env.get('GOOGLE_MAPS_CLAVE') ?? ''
const LEJOS_KM = 120 // lo que Google encuentre más lejos que esto desde la base, no se toma (seguro es otro lugar)

// La misma cuenta que precio_por_km (SQL 081) y precios.js.
function precioPorKm(km: number, t: Tarifa): number {
  let k = Math.round(km)
  const fijos = Object.keys(t.km_fijos ?? {}).map(Number)
  if (fijos.length && k < Math.min(...fijos)) k = Math.min(...fijos)
  const fijo = t.km_fijos?.[String(k)]
  return fijo !== undefined ? Number(fijo) : k * Number(t.por_km)
}

function distanciaKm(a: Punto, b: Punto) {
  const r = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

// Busca una dirección con Google, cerca de la base. null si no la encuentra o queda muy lejos.
async function buscarEnGoogle(texto: string, base: Punto): Promise<{ punto: Punto; google: string } | null> {
  const d = 0.35 // ~35 km alrededor de la base: Google prefiere lo que está ahí
  const url = 'https://maps.googleapis.com/maps/api/geocode/json?' + new URLSearchParams({
    address: texto, region: 'ar', language: 'es', components: 'country:AR',
    bounds: `${base.lat - d},${base.lng - d}|${base.lat + d},${base.lng + d}`, key: CLAVE,
  })
  const r = await fetch(url)
  const datos = await r.json()
  if (datos.status === 'ZERO_RESULTS') return null
  if (datos.status !== 'OK') throw new Error('Google (direcciones): ' + datos.status + ' ' + (datos.error_message ?? ''))
  const res = datos.results[0]
  const punto = { lat: res.geometry.location.lat, lng: res.geometry.location.lng }
  if (distanciaKm(base, punto) > LEJOS_KM) return null
  return { punto, google: res.formatted_address }
}

// El lugar de lo escrito: de la lista, o lo busca Google y lo agrega (sin revisar).
async function lugarDe(admin: SupabaseClient, texto: string, base: Punto): Promise<Lugar | null> {
  const { data, error } = await admin.rpc('lugar_de', { p_texto: texto })
  if (error) throw new Error(error.message)
  if (data?.id) return data as Lugar
  if (texto.includes('📍')) return null // "Ubicación compartida (ver 📍)": no es un lugar
  const nombre = texto.trim().replace(/\s+/g, ' ')
  const encontrado = await buscarEnGoogle(nombre, base)
  const fila = { nombre, lat: encontrado?.punto.lat ?? null, lng: encontrado?.punto.lng ?? null, google: encontrado?.google ?? null }
  const nuevo = await admin.from('lugares').insert(fila).select().single()
  if (nuevo.error?.code === '23505') { // lo agregó otra llamada al mismo tiempo
    const ya = await admin.rpc('lugar_de', { p_texto: nombre })
    return ya.data?.id ? ya.data as Lugar : null
  }
  if (nuevo.error) throw new Error(nuevo.error.message)
  return nuevo.data as Lugar
}

const redondo = (n: number) => Math.round(n * 1e5) / 1e5

// Km entre dos puntos (y el camino), de "tramos" o preguntándole a Google.
async function tramo(admin: SupabaseClient, a: Punto, b: Punto): Promise<Tramo> {
  const k = { desde_lat: redondo(a.lat), desde_lng: redondo(a.lng), hasta_lat: redondo(b.lat), hasta_lng: redondo(b.lng) }
  if (k.desde_lat === k.hasta_lat && k.desde_lng === k.hasta_lng) return { metros: 0, camino: null }
  const ya = await admin.from('tramos').select('metros, camino').match(k).maybeSingle()
  if (ya.data) return ya.data as Tramo
  const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'X-Goog-Api-Key': CLAVE,
      'X-Goog-FieldMask': 'routes.distanceMeters,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
      destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
      travelMode: 'DRIVE', languageCode: 'es', regionCode: 'ar',
    }),
  })
  const datos = await r.json()
  if (!r.ok) throw new Error('Google (caminos): ' + (datos.error?.message ?? r.status))
  const ruta = datos.routes?.[0]
  if (!ruta) throw new Error('Google no encontró un camino')
  const t = { metros: ruta.distanceMeters ?? 0, camino: ruta.polyline?.encodedPolyline ?? null }
  await admin.from('tramos').upsert({ ...k, ...t })
  return t
}

const puntoDe = (l: Lugar | null): Punto | null => (l && l.lat !== null && l.lng !== null ? { lat: l.lat, lng: l.lng } : null)
const datosDe = (l: Lugar | null, texto: string) =>
  l ? { nombre: l.nombre, lat: l.lat, lng: l.lng, revisado: l.revisado, es_base: l.es_base } : { nombre: texto, lat: null, lng: null }

// Calcula todo para un origen y un destino.
async function calcular(admin: SupabaseClient, t: Tarifa, origen: string, destino: string) {
  const base = { lat: t.base_lat, lng: t.base_lng }
  const lo = await lugarDe(admin, origen, base)
  const ld = await lugarDe(admin, destino, base)
  const o = puntoDe(lo), d = puntoDe(ld)
  const ruta: Record<string, unknown> = { origen: datosDe(lo, origen), destino: datosDe(ld, destino), base }
  if (!o || !d) return { km: null, precio: null, ruta: { ...ruta, faltan: [!o && origen, !d && destino].filter(Boolean) }, lugares: [lo, ld] }
  // Los tres caminos: base → origen, origen → destino, destino → base. Se cobra el del medio + el más corto de los otros dos.
  const [ida, viaje, vuelta] = await Promise.all([tramo(admin, base, o), tramo(admin, o, d), tramo(admin, d, base)])
  const desdeLaBase = ida.metros <= vuelta.metros ? ida : vuelta
  const km = Math.round((viaje.metros + desdeLaBase.metros) / 100) / 10
  ruta.caminos = [desdeLaBase === ida ? ida.camino : null, viaje.camino, desdeLaBase === vuelta ? vuelta.camino : null]
  ruta.km_viaje = Math.round(viaje.metros / 100) / 10
  ruta.km_base = Math.round(desdeLaBase.metros / 100) / 10
  ruta.base_hasta = desdeLaBase === ida ? 'origen' : 'destino'
  return { km, precio: precioPorKm(km, t), ruta, lugares: [lo, ld] }
}

async function rolDe(admin: SupabaseClient, req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data } = await admin.auth.getUser(token)
  if (!data.user) return null
  const { data: p } = await admin.from('perfiles').select('rol, activo').eq('id', data.user.id).maybeSingle()
  return p?.activo ? p.rol as string : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (!CLAVE) return respuesta({ error: 'Falta configurar la clave de Google (GOOGLE_MAPS_CLAVE)' }, 500)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const cuerpo = await req.json().catch(() => ({}))
  const { data: t } = await admin.rpc('tarifa_vigente')
  if (!t?.id) return respuesta({ error: 'No hay una tarifa cargada' }, 500)
  const tarifa = t as Tarifa

  try {
    // La base, al cargar o cambiar un viaje.
    if (cuerpo.viaje_id) {
      const { data: v } = await admin.from('viajes').select('id, origen, destino, estado').eq('id', cuerpo.viaje_id).maybeSingle()
      if (!v || !v.destino || ['finalizado', 'fallido', 'anulado'].includes(v.estado)) return respuesta({ ok: true, nada: true })
      const r = await calcular(admin, tarifa, v.origen, v.destino)
      // Solo si no cambió mientras se calculaba. Sin los caminos (pesan; están en "tramos": camino_viaje, SQL 081).
      const { caminos: _caminos, ...ruta } = r.ruta
      await admin.from('viajes').update({ km_previstos: r.km, precio_km: r.precio, ruta })
        .eq('id', v.id).eq('origen', v.origen).eq('destino', v.destino)
      const ids = r.lugares.filter(Boolean).map((l) => (l as Lugar).id)
      if (ids.length) await admin.rpc('sumar_uso_lugares', { p_ids: ids })
      return respuesta({ ok: true, km: r.km, precio: r.precio })
    }

    const rol = await rolDe(admin, req)
    // Gestión: ver el precio antes de guardar el viaje.
    if (cuerpo.origen && cuerpo.destino) {
      if (rol !== 'admin' && rol !== 'operador') return respuesta({ error: 'Solo gestión' }, 403)
      const r = await calcular(admin, tarifa, String(cuerpo.origen), String(cuerpo.destino))
      return respuesta({ km: r.km, precio: r.precio, ruta: r.ruta })
    }

    // Admin, una vez: los lugares más usados (sin los números) que todavía no están, buscados con Google.
    if (cuerpo.accion === 'sembrar') {
      if (rol !== 'admin') return respuesta({ error: 'Solo los administradores' }, 403)
      const { data: lista, error } = await admin.rpc('lugares_para_sembrar', { p_cuantos: Math.min(Number(cuerpo.cuantos) || 50, 150) })
      if (error) throw new Error(error.message)
      const base = { lat: tarifa.base_lat, lng: tarifa.base_lng }
      let agregados = 0, sinEncontrar = 0
      for (const fila of lista as { nombre: string; usos: number }[]) {
        const l = await lugarDe(admin, fila.nombre, base)
        if (l) { agregados++; if (l.lat === null) sinEncontrar++; await admin.from('lugares').update({ usos: fila.usos }).eq('id', l.id) }
      }
      return respuesta({ ok: true, agregados, sinEncontrar })
    }
    return respuesta({ error: 'Pedido desconocido' }, 400)
  } catch (e) {
    return respuesta({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
