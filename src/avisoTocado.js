// Al tocar un aviso del celular, la app va a donde corresponde (pedido del 11/12/2026). Por ejemplo, a un admin que
// también maneja y le tiran un viaje, lo lleva a "🚗 Manejar" para aceptarlo; "Nadie tomó el viaje" abre ese viaje.
// Llega de la app Android (notificacionesApp.js) o del navegador (sw.js → main.jsx) con la etiqueta del aviso
// ("viaje-123", "alerta-123"…); lo atiende Gestion.jsx (el chofer ya tiene una sola pantalla: no hace falta moverse).

let pendiente = null
const oyentes = new Set()

export function avisoTocado(etiqueta) {
  if (!etiqueta || typeof etiqueta !== 'string') return
  pendiente = etiqueta
  for (const f of oyentes) f(etiqueta)
}

// Llama a `funcion` con cada aviso tocado (también con uno tocado antes de que la pantalla estuviera lista).
export function alTocarAviso(funcion) {
  oyentes.add(funcion)
  if (pendiente) funcion(pendiente)
  return () => oyentes.delete(funcion)
}

export function avisoAtendido() { pendiente = null }

// Qué aviso es: "alerta-…" son los de gestión (nadie tomó el viaje, viaje sin chofer, devolvió el viaje): se abre el
// viaje. Los demás (viaje para vos, gestión te asignó, es hora de salir, cambió, se anuló, viaje sin chofer para
// tomar…) son de manejar.
export function destinoDelAviso(etiqueta) {
  const [tipo, numero] = etiqueta.split('-')
  return { deGestion: tipo === 'alerta', viaje: Number(numero) || null }
}
