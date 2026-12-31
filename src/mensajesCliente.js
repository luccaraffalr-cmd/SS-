import { formatoDni } from './viajes.js'

// Mensajes rápidos del chofer al cliente, por WhatsApp (pedido del 16/12/2026). Cada uno se presenta y va completo.
// datos: { nombre, modelo, color, patente, dni } del chofer (lo que falte no se escribe).

const autoDe = ({ modelo, color }) => [modelo, color].map((t) => (t ?? '').trim()).filter(Boolean).join(' ')
const saludo = (d) => `¡Hola! Soy ${d.nombre}, de Senda Segura.`

// "Voy en un Chevrolet Spin Gris, patente AB123CD." (o lo que haya cargado)
function enQueAuto(d, empieza) {
  const auto = autoDe(d)
  if (auto) return ` ${empieza} en un ${auto}${d.patente ? `, patente ${d.patente}` : ''}.`
  return d.patente ? ` La patente del auto es ${d.patente}.` : ''
}

// Los que van por el link de seguimiento (31/12/2026, SQL 088): el cliente los ve en la página del link y el chofer no le pasa su
// número. Si el viaje no tiene link, siguen yendo por WhatsApp.
export const AVISOS_LINK = { cinco_minutos: '⏱️ En 5 minutos llego', demora: '⏳ Estoy con demora', llegue: '📍 Ya estoy' }

// Para mandar al final (31/12/2026): que el próximo viaje se lo pidan a la remisería, no al chofer. Solo si está cargado el número.
export const mensajeProximoViaje = (telefono) => `¡Gracias por viajar con Senda Segura! Para tu próximo viaje, por favor `
  + `pedilo directamente a la remisería: ${telefono}. ¡Te esperamos!`

export const MENSAJES_CLIENTE = [
  // Para entrar a un country o barrio cerrado: con los datos que pide la guardia.
  ['autorizacion', '🔑 Necesito autorización', (d) => [
    `${saludo(d)} Voy a hacer tu viaje y necesito que autorices mi ingreso.`,
    'Estos son mis datos:',
    d.dni && `DNI: ${formatoDni(d.dni)}`,
    autoDe(d) && `Auto: ${autoDe(d)}`,
    d.patente && `Patente: ${d.patente}`,
    '¡Gracias!',
  ].filter(Boolean).filter((linea, _, todas) => linea !== 'Estos son mis datos:' || todas.length > 3).join('\n')],
  ['cinco_minutos', '⏱️ En 5 minutos llego', (d) => `${saludo(d)} En 5 minutos llego a buscarte.${enQueAuto(d, 'Voy')}`],
  ['demora', '⏳ Estoy con demora', (d) => `${saludo(d)} Estoy con un poco de demora: voy a llegar unos minutos más tarde. `
    + `Disculpá la molestia.${enQueAuto(d, 'Voy')}`],
  ['llegue', '📍 Ya estoy', (d) => `${saludo(d)} Ya llegué, te estoy esperando.${enQueAuto(d, 'Estoy')}`],
]
