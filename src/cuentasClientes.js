// Cuentas corrientes de los clientes (SQL 066, 15/12/2026):
// saldo = saldo inicial + viajes a cuenta (importe + demora + peaje) − pagos ± correcciones (positivo: el cliente debe).

const redondo = (n) => Math.round(n * 100) / 100

// Lo que devuelve cuenta_cliente() → los renglones del más viejo al más nuevo, cada uno con cuánto suma y cómo queda el saldo.
export function armarCuentaCliente({ viajes = [], movimientos = [] }) {
  const filas = [
    ...movimientos.map((m) => ({ ...m, clave: 'm' + m.id, suma: m.tipo === 'pago' ? -Number(m.monto) : Number(m.monto) })),
    ...viajes.map((v) => ({ ...v, clave: 'v' + v.id, tipo: 'viaje', suma: Number(v.total) })),
  ]
  // El saldo inicial, primero. En un mismo día, los viajes antes que los pagos.
  const orden = { inicial: 0, viaje: 1, pago: 2, ajuste: 2 }
  filas.sort((a, b) => (b.tipo === 'inicial') - (a.tipo === 'inicial')
    || a.dia.localeCompare(b.dia) || orden[a.tipo] - orden[b.tipo]
    || (a.cuando ?? '').localeCompare(b.cuando ?? '') || a.id - b.id)
  let saldo = 0
  for (const f of filas) { saldo = redondo(saldo + f.suma); f.saldo = saldo }
  return { filas, saldo }
}

export const textoDeuda = (saldo) => (saldo > 0.005 ? 'Debe' : saldo < -0.005 ? 'Tiene a favor' : 'Está al día')
