// Los 4 estados del chofer. Solo cambian cuando alguien toca un botón
// (o al asignar / terminar un viaje), nunca solos por tiempo.
export const NOMBRE_ESTADO = {
  fuera_de_servicio: 'Fuera de servicio',
  libre: 'Libre',
  en_cola: 'En cola',
  en_viaje: 'En viaje',
}

// Un tiempo con una sola unidad, la más grande (pedido del 2/11/2026): "2 días", "3 horas", "25 minutos" y, si falta
// menos de un minuto, "40 segundos". Redondea para abajo (1 hora y 50 minutos → "1 hora"). ms: milisegundos.
const UNIDADES = [[86400, 'día', 'días'], [3600, 'hora', 'horas'], [60, 'minuto', 'minutos'], [1, 'segundo', 'segundos']]
export function cuantoTiempo(ms) {
  const segundos = Math.max(0, Math.floor(ms / 1000))
  for (const [cada, uno, varios] of UNIDADES) {
    const n = Math.floor(segundos / cada)
    if (n >= 1) return `${n} ${n === 1 ? uno : varios}`
  }
  return '0 segundos'
}

// "recién", "hace 3 minutos", "hace 2 horas"…
export function haceCuanto(fecha, ahora = Date.now()) {
  if (!fecha) return 'nunca'
  const ms = ahora - new Date(fecha).getTime()
  return ms < 60000 ? 'recién' : `hace ${cuantoTiempo(ms)}`
}

// ¿El error es por falta de señal / internet? (fetch falla con textos en inglés que cambian según el navegador.)
export function esErrorDeRed(error) {
  const m = String(error?.message ?? error ?? '')
  return (typeof navigator !== 'undefined' && navigator.onLine === false)
    || /failed to fetch|networkerror|load failed|network request failed|fetch failed|timeout|timed out/i.test(m)
}

// Mensaje de error legible a partir de un error de Supabase. Sin señal, en castellano (auditoría del 17/11/2026: el
// chofer veía "TypeError: Failed to fetch").
export function textoError(error) {
  if (esErrorDeRed(error)) return 'No hay señal (o internet anda mal). Probá de nuevo cuando vuelva.'
  return error?.message ?? 'Algo salió mal.'
}

// Más de 3 minutos sin ubicación = se muestra como sin señal (pasado de mapa.js el 17/12/2026, para no bajar el mapa sin usarlo).
export const MINUTOS_SIN_SENAL = 3

export function sinSenal(reportadoEn, ahora = Date.now()) {
  return ahora - new Date(reportadoEn).getTime() > MINUTOS_SIN_SENAL * 60 * 1000
}
