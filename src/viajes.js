export const NOMBRE_ESTADO_VIAJE = {
  sin_chofer: 'Sin chofer',
  ofrecido: 'Esperando que acepte',
  asignado: 'Asignado',
  pago_pendiente: 'Pago pendiente',
  finalizado: 'Finalizado',
  fallido: 'Fallido',
  anulado: 'Eliminado', // (24/10/2026) en la base sigue "anulado"; solo se ven en el filtro "Eliminado"
}

// El nombre del estado que se ve en la lista, en el detalle y en el filtro: el mismo en todos lados (auditoría del
// 17/11/2026: la lista decía "Aceptado" y el detalle "Asignado"). Separa lo que en la base es un solo estado.
// Rechazado por un chofer y esperando que gestión decida. (espera_gestion solo no alcanza: también lo tienen los viajes
// de una serie con chofer fijo que esperan para ofrecérselos a él.)
export const esRechazado = (v) => v.estado === 'sin_chofer' && !!v.espera_gestion && !!v.rechazado_por

export function nombreEstado(v) {
  if (esRechazado(v)) return 'Rechazado'
  if (v.estado === 'sin_chofer' && v.chofer_fijo) return 'Chofer fijo'
  if (v.estado === 'asignado') return v.iniciado_en ? 'En viaje' : 'Aceptado'
  if (['finalizado', 'fallido'].includes(v.estado) && v.aprobado_en) return 'Aprobado'
  return NOMBRE_ESTADO_VIAJE[v.estado] ?? v.estado
}

// Opciones del filtro de estado de gestión, en el orden del viaje: [id, texto, cómo filtrar la consulta].
export const FILTROS_ESTADO = [
  ['sin_chofer', 'Sin chofer', (q) => q.eq('estado', 'sin_chofer')],
  ['rechazado', 'Rechazado', (q) => q.eq('estado', 'sin_chofer').eq('espera_gestion', true).not('rechazado_por', 'is', null)],
  ['ofrecido', 'Esperando que acepte', (q) => q.eq('estado', 'ofrecido')],
  ['aceptado', 'Aceptado', (q) => q.eq('estado', 'asignado').is('iniciado_en', null)],
  ['en_viaje', 'En viaje', (q) => q.eq('estado', 'asignado').not('iniciado_en', 'is', null)],
  ['pago_pendiente', 'Pago pendiente', (q) => q.eq('estado', 'pago_pendiente')],
  ['finalizado', 'Finalizado', (q) => q.eq('estado', 'finalizado')],
  ['aprobado', 'Aprobado', (q) => q.in('estado', ['finalizado', 'fallido']).not('aprobado_en', 'is', null)],
  ['fallido', 'Fallido', (q) => q.eq('estado', 'fallido')],
  ['anulado', 'Eliminado', (q) => q.eq('estado', 'anulado')],
]

export const FORMAS_PAGO = {
  efectivo: 'Efectivo',
  transferencia_chofer: 'Transferencia al chofer',
  transferencia_duenio: 'Transferencia al dueño',
  cuenta_corriente: 'Cuenta corriente',
}

// Ya no se eligen al cargar un pago (decidido el 21/10/2026); siguen apareciendo en los pagos viejos.
export const FORMAS_PAGO_VIEJAS = ['transferencia_duenio']

// "$ 12.500"
export function dinero(n) {
  return '$ ' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })
}

// Precio del viaje (SQL 056, 30/11/2026): el recomendado, para que todos los choferes cobren lo mismo. Con la fecha en
// que se cargó o cambió: "$ 9.000 (precio del 12/11/2026)".
export function textoPrecio(precio, fecha) {
  if (precio === null || precio === undefined) return ''
  if (!fecha) return dinero(precio)
  const d = new Date(fecha)
  return `${dinero(precio)} (precio del ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()})`
}

// "9000.00" → "9000" (para ponerlo en un campo).
export const precioParaCampo = (precio) => (precio === null || precio === undefined ? '' : String(Number(precio)))

// Lo que se ve más grande en cada viaje (pedido del 19/10/2026): el cliente o, si no tiene, el origen. El horario va abajo.
export const tituloViaje = (v) => v.cliente_nombre || v.origen

// Debajo del título: el recorrido si el título es el cliente; si el título ya es el origen, solo el destino.
export function recorridoDebajo(v) {
  if (v.cliente_nombre) return v.origen + (v.destino ? ' → ' + v.destino : '')
  return v.destino ? '→ ' + v.destino : ''
}

// Lo que pagó el pasajero: importe + demora + peaje (la nafta es un gasto del chofer, no se le cobra).
export function totalCobrado(v) {
  return Number(v.importe ?? 0) + Number(v.demora ?? 0) + Number(v.peaje ?? 0)
}

// Al cargar el pago: si el cliente del viaje tiene cuenta corriente, ya viene puesta. Para pasarle a FormPago (2/11/2026, SQL 050).
// "Cuenta corriente" aparece elegida solo si la cuenta es de una empresa; los demás clientes muchas veces pagan en efectivo, así que
// el chofer elige la forma de pago (15/12/2026).
export function pagoSugerido(v) {
  // El importe viene escrito con el precio sugerido (21/12/2026); el chofer lo cambia si hace falta.
  const importe = v.importe ?? v.precio
  return {
    ...(importe != null ? { importeInicial: importe } : {}),
    ...(v.cuenta_sugerida_id ? { cuentaInicial: v.cuenta_sugerida_id, sugerida: true } : {}),
  }
}

// Convierte lo que escribe la persona ("12.500", "12500,50") en número; null si no es válido.
export function leerImporte(texto) {
  const limpio = String(texto).trim().replace(/\$/g, '').replace(/\s/g, '')
  if (!limpio) return null
  // "12.500,50" → 12500.50 ; "12500.5" → 12500.5
  const normal = limpio.includes(',') ? limpio.replace(/\./g, '').replace(',', '.') : limpio.replace(/\.(?=\d{3}(\D|$))/g, '')
  // Solo números con decimales (auditoría del 17/11/2026: "1e5" pasaba como 100000 y "0x10" como 16).
  if (!/^\d+(\.\d+)?$/.test(normal)) return null
  const n = Number(normal)
  return Number.isFinite(n) && n >= 0 ? n : null
}

// DNI: se guarda sin puntos ("30.123.456" → "30123456"). Si no son solo números, queda como se escribió.
export function soloNumerosDni(texto) {
  const limpio = String(texto ?? '').trim()
  const numeros = limpio.replace(/[.\s-]/g, '')
  return /^\d+$/.test(numeros) ? numeros : limpio
}

// "30123456" → "30.123.456"
export function formatoDni(dni) {
  return /^\d+$/.test(dni ?? '') ? Number(dni).toLocaleString('es-AR') : dni
}

const dosDigitos = (n) => String(n).padStart(2, '0')

// "14:30"
export function hora(fecha) {
  const d = new Date(fecha)
  return `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`
}

// "2026-09-28" en hora local (para los campos de fecha)
export function fechaLocal(fecha = new Date()) {
  const d = new Date(fecha)
  return `${d.getFullYear()}-${dosDigitos(d.getMonth() + 1)}-${dosDigitos(d.getDate())}`
}

// "lun 28/9"
export function fechaCorta(fecha) {
  const d = new Date(fecha)
  const dia = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()]
  return `${dia} ${d.getDate()}/${d.getMonth() + 1}`
}

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre',
  'Octubre', 'Noviembre', 'Diciembre']

export const DIAS_GRILLA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

// Las 6 semanas que muestra la grilla de un mes (empieza en lunes).
export function diasDeLaGrilla(mes) {
  const primero = new Date(mes.getFullYear(), mes.getMonth(), 1)
  const corrimiento = (primero.getDay() + 6) % 7 // lunes = 0
  return Array.from({ length: 42 }, (_, i) => new Date(mes.getFullYear(), mes.getMonth(), 1 - corrimiento + i))
}

// "2026-10-15" → fecha a mediodía (para no correrse de día por la zona horaria).
export const deFechaLocal = (texto) => new Date(texto + 'T12:00')

// Une un "2026-09-28" y un "15:00" (hora local) en una fecha.
export function unirFechaHora(fecha, horaTexto) {
  const [a, m, d] = fecha.split('-').map(Number)
  const [h, min] = horaTexto.split(':').map(Number)
  return new Date(a, m - 1, d, h, min)
}

// Un viaje sin chofer cuya hora de asignación ya llegó: hay que conseguirle chofer.
export function esAsignableSinChofer(viaje, ahora = Date.now()) {
  return viaje.estado === 'sin_chofer' && new Date(viaje.hora_asignacion).getTime() <= ahora
}

// ¿Gestión tiene que ocuparse ya de este viaje? Llegó su hora de asignación y:
//   'sin_chofer'  → no tiene chofer;
//   'sin_aceptar' → se lo asignaron a mano (o es de chofer fijo) y todavía no lo aceptó;
//   'no_salio'    → lo aceptó pero todavía no tocó "Salir a hacer el viaje".
// Las ofertas automáticas (las de la cola) no cuentan: se están ofreciendo en ese momento.
export function problemaDelViaje(viaje, ahora = Date.now()) {
  if (viaje.iniciado_en || new Date(viaje.hora_asignacion).getTime() > ahora) return null
  if (viaje.estado === 'sin_chofer') return 'sin_chofer'
  if (viaje.estado === 'ofrecido' && viaje.asignado_por) return 'sin_aceptar'
  if (viaje.estado === 'asignado') return 'no_salio'
  return null
}

// Hasta qué hora tiene el chofer para salir a hacer el viaje (SQL 049, 2/11/2026): 5 minutos desde que le llegó la hora
// (si estaba haciendo otro viaje, desde que lo terminó). Pasado eso, la app se lo saca y lo manda a la cola.
// null: todavía no corre la cuenta.
// El servidor arranca la cuenta en la tarea de cada minuto: hasta entonces, si ya llegó la hora y el chofer no está
// haciendo otro viaje (conOtroEnCurso), se calcula desde la hora de asignación (auditoría del 17/11/2026: en el inmediato
// recién asignado no se veía la hora límite). Da hasta un minuto antes que la del servidor: nunca más tarde.
export const MINUTOS_PARA_SALIR = 5
export function limiteParaSalir(viaje, { ahora = Date.now(), conOtroEnCurso = false } = {}) {
  if (viaje.iniciado_en) return null
  const vigilado = viaje.estado === 'asignado' || (viaje.estado === 'ofrecido' && viaje.asignado_por)
  const desde = viaje.salida_vigilada_desde
    ?? (vigilado && !conOtroEnCurso && new Date(viaje.hora_asignacion).getTime() <= ahora ? viaje.hora_asignacion : null)
  if (!desde) return null
  return new Date(new Date(desde).getTime() + MINUTOS_PARA_SALIR * 60000)
}

// Tipo de viaje + hora para mostrar: "Presentarse 15:00" o "Inmediato".
export function cuando(viaje) {
  return viaje.tipo === 'programado'
    ? `${fechaCorta(viaje.hora_presentacion)} ${hora(viaje.hora_presentacion)}`
    : `Inmediato (${hora(viaje.hora_asignacion)})`
}
