import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

// Nunca se usa la memoria del navegador (caché) con la base (2/11/2026): algunos errores (como "more than one
// relationship", que es un 300) el navegador los guarda sin vencimiento y los seguía mostrando después de arreglarlos.
// Además, cada pedido avisa si hay conexión o no (auditoría del 17/11/2026: sin señal, el chofer no se enteraba). Con el
// WiFi o los datos prendidos pero sin internet, navigator.onLine dice que hay: por eso se mira cómo salen los pedidos.
const sinCache = async (url, opciones) => {
  try {
    const respuesta = await fetch(url, { ...opciones, cache: 'no-store' })
    avisarConexion(true)
    return respuesta
  } catch (e) {
    if (e?.name !== 'AbortError') avisarConexion(false)
    throw e
  }
}

let hayConexion = true
const avisos = new Set()
function avisarConexion(hay) {
  if (hay === hayConexion) return
  hayConexion = hay
  for (const funcion of avisos) funcion(hay)
}
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => avisarConexion(false))
  window.addEventListener('online', () => probarConexion())
}
// Prueba con un pedido chiquito si volvió la señal (si anda, les avisa a todos).
export function probarConexion() {
  return fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/health`, {
    headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY }, cache: 'no-store',
  }).then(() => avisarConexion(true), () => {})
}
export const conexionActual = () => hayConexion
// alCambiarConexion(funcion): funcion(true | false) cada vez que se corta o vuelve. Devuelve cómo dejar de escuchar.
export function alCambiarConexion(funcion) {
  avisos.add(funcion)
  return () => avisos.delete(funcion)
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { fetch: sinCache } })

// La base devuelve como mucho 1000 filas por pedido: esto pide de a 1000 hasta traerlas todas (auditoría del 17/11/2026:
// el calendario de noviembre cortaba los viajes de fin de mes). `armar(desde, hasta)` arma la consulta con su .range();
// tiene que tener un orden fijo (por ejemplo, .order('hora_asignacion').order('id')) para no saltear ni repetir filas.
export async function traerTodo(armar, tamano = 1000) {
  const filas = []
  for (let desde = 0; ; desde += tamano) {
    const { data, error } = await armar(desde, desde + tamano - 1)
    if (error) return { data: filas.length ? filas : null, error }
    filas.push(...data)
    if (data.length < tamano) return { data: filas, error: null }
  }
}
