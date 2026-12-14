// El viaje que se está cargando o editando en gestión (FormViaje), todavía sin guardar (pedido del 14/12/2026): así lo
// que se comparte desde WhatsApp (AgregarCompartido) se le puede sumar sin perder lo escrito.
// { titulo(): string, esNuevo, agregar({ adjunto, texto, origen }) }. Si hay más de uno abierto (por ejemplo, un viaje
// nuevo armado desde lo compartido encima de otro a medio cargar), cuenta el último.

const abiertos = []

export function registrarViajeAbierto(viaje) {
  abiertos.push(viaje)
  return () => {
    const i = abiertos.indexOf(viaje)
    if (i !== -1) abiertos.splice(i, 1)
  }
}

export const viajeAbierto = () => abiertos[abiertos.length - 1] ?? null
