import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

// Precio sugerido por km y espera (SQL 081, 22/12/2026). La lista de precios está en la tabla "tarifas" (no en el código:
// el repo es público). Las cuentas son las mismas que precio_por_km (SQL) y la función precio-viaje.

// Km → precio: se redondea al km más cercano; los primeros km tienen precio fijo y después km × precio por km.
export function precioPorKm(km, t) {
  if (km === null || km === undefined || km === '' || !t) return null
  let k = Math.round(Number(km))
  const fijos = Object.keys(t.km_fijos ?? {}).map(Number)
  if (fijos.length && k < Math.min(...fijos)) k = Math.min(...fijos)
  const fijo = t.km_fijos?.[String(k)]
  return fijo !== undefined ? Number(fijo) : k * Number(t.por_km)
}

// Espera (22/12/2026): menos de 10 minutos no se cobra; desde ahí se cobra todo, de a 5 minutos redondeando para abajo, al
// precio de la hora. Devuelve { minutos que se cobran, precio }.
export function precioEspera(minutos, t) {
  const m = Math.floor(Number(minutos) || 0)
  if (!t || m < t.espera_desde_min) return { cobrados: 0, precio: 0 }
  const cobrados = Math.floor(m / t.espera_fraccion_min) * t.espera_fraccion_min
  return { cobrados, precio: Math.round((cobrados * Number(t.espera_hora)) / 60) }
}

// "14,2 km"
export const textoKm = (km) => `${Number(km).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km`

// La tarifa de hoy (se trae una vez por sesión).
let tarifaGuardada = null
export function useTarifa() {
  const [tarifa, setTarifa] = useState(tarifaGuardada)
  useEffect(() => {
    if (tarifaGuardada) return
    const hoy = new Date().toLocaleDateString('sv-SE') // aaaa-mm-dd, hora del celular
    supabase.from('tarifas').select('*').lte('vigente_desde', hoy)
      .order('vigente_desde', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (data) { tarifaGuardada = data; setTarifa(data) } })
  }, [])
  return tarifa
}

// Camino de Google (polilínea codificada) → [[lat, lng]…].
export function decodificarCamino(texto) {
  const puntos = []
  let i = 0, lat = 0, lng = 0
  while (texto && i < texto.length) {
    for (const eje of [0, 1]) {
      let b, desplazamiento = 0, resultado = 0
      do {
        b = texto.charCodeAt(i++) - 63
        resultado |= (b & 0x1f) << desplazamiento
        desplazamiento += 5
      } while (b >= 0x20)
      const d = resultado & 1 ? ~(resultado >> 1) : resultado >> 1
      if (eje === 0) lat += d
      else lng += d
    }
    puntos.push([lat / 1e5, lng / 1e5])
  }
  return puntos
}

// Gestión: calcula el precio de un origen y destino antes de guardar el viaje (función precio-viaje).
export async function calcularPrecio(origen, destino) {
  const { data, error } = await supabase.functions.invoke('precio-viaje', { body: { origen, destino } })
  if (error) {
    let detalle = ''
    try { detalle = (await error.context.json()).error } catch { /* sin detalle */ }
    return { error: 'No se pudo calcular: ' + (detalle || error.message) }
  }
  return data
}
