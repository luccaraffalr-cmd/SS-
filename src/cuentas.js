// Cuentas del chofer (SQL 063, 14/12/2026): las mismas que su hoja de la planilla, versión básica igual para todos.
// Por día: total = importe + demora · comisión = total × su % · ganancia = total − comisión − nafta ·
// cuenta corriente = importe + demora + peaje de los viajes que cobra gestión ·
// saldo = saldo del día anterior + comisión − cuenta corriente ± ajustes (positivo: el chofer le debe a la remisería).

// Los que cobra gestión (en la planilla, "Cuenta Corriente"); los demás los cobró el chofer.
const COBRA_GESTION = ['cuenta_corriente', 'transferencia_duenio']

const num = (n) => Number(n ?? 0)
// Sin los centavos que quedan de las cuentas (0,1 + 0,2 = 0,30000000000000004).
const redondo = (n) => Math.round(n * 100) / 100

export function cuentasDelViaje(v) {
  const total = num(v.importe) + num(v.demora)
  const comision = total * num(v.comision) / 100
  const cuentaCorriente = COBRA_GESTION.includes(v.forma_pago) ? total + num(v.peaje) : 0
  return { total, comision, cuentaCorriente, ganancia: total - comision - num(v.nafta) }
}

// { viajes, ajustes } (lo que devuelve cuentas_chofer) → los días con viajes o ajustes, del más viejo al más nuevo, y el saldo de hoy.
export function armarCuentas({ viajes = [], ajustes = [] }) {
  const porDia = new Map()
  const delDia = (dia) => {
    if (!porDia.has(dia)) {
      porDia.set(dia, { dia, viajes: [], ajustes: [], cantidad: 0, total: 0, comision: 0, nafta: 0, peaje: 0,
        cuentaCorriente: 0, ganancia: 0 })
    }
    return porDia.get(dia)
  }
  for (const v of viajes) {
    const d = delDia(v.dia)
    const c = cuentasDelViaje(v)
    d.viajes.push({ ...v, ...c })
    d.cantidad++
    d.total += c.total
    d.comision += c.comision
    d.nafta += num(v.nafta)
    d.peaje += num(v.peaje)
    d.cuentaCorriente += c.cuentaCorriente
    d.ganancia += c.ganancia
  }
  for (const a of ajustes) delDia(a.dia).ajustes.push(a)

  const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia))
  let saldo = 0
  for (const d of dias) {
    // "Poner en 0" (fijar): el saldo con el que empieza ese día.
    const fijado = d.ajustes.filter((a) => a.tipo === 'fijar').at(-1)
    d.saldoAnterior = redondo(fijado ? num(fijado.monto) : saldo)
    d.ajustado = d.ajustes.filter((a) => a.tipo === 'sumar').reduce((s, a) => s + num(a.monto), 0)
    saldo = redondo(d.saldoAnterior + d.comision - d.cuentaCorriente + d.ajustado)
    d.saldo = saldo
    for (const k of ['total', 'comision', 'nafta', 'peaje', 'cuentaCorriente', 'ganancia']) d[k] = redondo(d[k])
  }
  return { dias, saldo }
}

// "Le debés a la remisería" / "La remisería te debe" (para el chofer) o "Le debe a la remisería" / "La remisería le debe" (gestión).
export function textoSaldo(saldo, { vos = true } = {}) {
  if (Math.abs(saldo) < 0.005) return vos ? 'Estás al día' : 'Está al día'
  if (saldo > 0) return vos ? 'Le debés a la remisería' : 'Le debe a la remisería'
  return vos ? 'La remisería te debe' : 'La remisería le debe'
}
