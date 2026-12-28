// Cuentas del chofer (SQL 063, 14/12/2026): las mismas que su hoja de la planilla, versión básica igual para todos.
// Por día: total = importe + demora · comisión = total × su % · ganancia = total − comisión − nafta ·
// cuenta corriente = importe + demora + peaje de los viajes que cobra gestión ·
// saldo = saldo del día anterior + comisión − cuenta corriente ± ajustes (positivo: el chofer le debe a la remisería).
// Si no es dueño del auto (parte_duenio, SQL 064, 14/12/2026; como la hoja de la planilla de esos choferes): la ganancia se reparte
// con el dueño (su %, ej. 50), los peajes son del auto (los paga el dueño), y la parte del dueño + los peajes se suman al saldo
// (el chofer cobró la plata y se la entrega a la remisería, que se la pasa al dueño).
// Salvo que le pague directo al dueño (duenio_directo, SQL 073, 17/12/2026): ahí lo del dueño se muestra, pero no va al saldo.
// Nafta (SQL 073, 17/12/2026): la de cada carga (con su ticket) cuenta el día de la carga; la de los viajes viejos, el del viaje.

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

// { viajes, ajustes, cargas } (lo que devuelve cuentas_chofer) → los días con viajes, cargas de nafta o ajustes, del más viejo al
// más nuevo, y el saldo de hoy.
// Los ajustes con un día que todavía no llegó (préstamos con vencimiento, 18/12/2026) no cuentan en el saldo: van en porVencer y
// se suman solos el día que vencen.
export function armarCuentas({ viajes = [], ajustes = [], cargas = [], parte_duenio: parteDuenio = null, duenio_directo: directo = false }, hoy = hoyLocal()) {
  const conDuenio = parteDuenio !== null && parteDuenio !== undefined
  const porDia = new Map()
  const delDia = (dia) => {
    if (!porDia.has(dia)) {
      porDia.set(dia, { dia, viajes: [], ajustes: [], cargas: [], cantidad: 0, total: 0, comision: 0, nafta: 0, peaje: 0,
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
  for (const n of cargas) {
    const d = delDia(n.dia)
    d.cargas.push(n)
    d.nafta += num(n.monto)
    d.ganancia -= num(n.monto)
  }
  const porVencer = ajustes.filter((a) => a.dia > hoy)
  for (const a of ajustes) if (a.dia <= hoy) delDia(a.dia).ajustes.push(a)

  const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia))
  let saldo = 0
  for (const d of dias) {
    // "Poner en 0" (fijar): el saldo con el que empieza ese día.
    const fijado = d.ajustes.filter((a) => a.tipo === 'fijar').at(-1)
    d.saldoAnterior = redondo(fijado ? num(fijado.monto) : saldo)
    // Lo del dueño del auto: su parte de la ganancia. Al chofer le queda el resto de la ganancia.
    // Los peajes: si el chofer le paga directo al dueño, son del dueño. Si no, desde el 18/12/2026 son de la remisería (21/12/2026:
    // los cobra gestión, no se les pasan a los dueños; lo de antes queda como estaba). El chofer los rinde igual: su saldo no cambia.
    const parte = conDuenio ? d.ganancia * num(parteDuenio) / 100 : 0
    d.peajeDuenio = conDuenio && (directo || d.dia < PEAJES_PARA_GESTION_DESDE) ? d.peaje : 0
    d.paraDuenio = conDuenio ? parte + d.peajeDuenio : 0
    d.miParte = d.ganancia - parte
    d.ajustado = d.ajustes.filter((a) => a.tipo === 'sumar').reduce((s, a) => s + num(a.monto), 0)
    saldo = redondo(d.saldoAnterior + d.comision - d.cuentaCorriente + (conDuenio && !directo ? parte + d.peaje : 0) + d.ajustado)
    d.saldo = saldo
    for (const k of ['total', 'comision', 'nafta', 'peaje', 'peajeDuenio', 'cuentaCorriente', 'ganancia', 'paraDuenio', 'miParte']) d[k] = redondo(d[k])
  }
  return { dias, saldo, porVencer, conDuenio, directo: conDuenio && !!directo, parteDuenio: num(parteDuenio) }
}

// Desde cuándo los peajes de los autos con dueño que le rinden a gestión son de la remisería (21/12/2026).
export const PEAJES_PARA_GESTION_DESDE = '2026-12-18'

// "Le debés a la remisería" / "La remisería te debe" (para el chofer) o "Le debe a la remisería" / "La remisería le debe" (gestión).
export function textoSaldo(saldo, { vos = true } = {}) {
  if (Math.abs(saldo) < 0.005) return vos ? 'Estás al día' : 'Está al día'
  if (saldo > 0) return vos ? 'Le debés a la remisería' : 'Le debe a la remisería'
  return vos ? 'La remisería te debe' : 'La remisería le debe'
}

// Desde cuándo se le anota a cada dueño lo suyo (el día en que arrancaron los saldos de la app), salvo que tenga un saldo inicial.
export const DUENIOS_DESDE = '2026-12-15'

// La cuenta de cada dueño de un auto (SQL 073, 17/12/2026): lo del dueño de cada día (cuentas del chofer, armarCuentas) se reparte en
// partes iguales entre los dueños, en el día del viaje. Le resta lo que se le dio (o le pagó directo el chofer) y le suma su parte
// de los gastos del auto (seguro, arreglos: SQL 076, 18/12/2026, también en partes iguales; o entero, si es solo de él: SQL 078, con
// duenio_id). Los gastos los pagan los dueños y la remisería se los devuelve (21/12/2026: antes restaban). Se le pasan solo los gastos del auto que son de todos o de él. "fijar": lo que le faltaba cobrar al empezar ese día.
// Desde el 23/12/2026 (SQL 087): un gasto puede descontarle en vez de sumarle (descuenta: lo pagó la remisería), y los gastos con un
// día que todavía no llegó no cuentan: van en "proximos" y cuentan solos ese día (como los préstamos por vencer del chofer).
// Saldo positivo = le falta cobrar.
export function cuentaDelDuenio(diasDelChofer, cantidadDuenios, movimientos, gastos = [], hoy = hoyLocal()) {
  const parteDe = (g) => num(g.monto) / (g.duenio_id ? 1 : cantidadDuenios) // su parte: entera si es solo de él
  const fijado = movimientos.filter((m) => m.tipo === 'fijar').sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id).at(-1)
  const desde = fijado?.fecha ?? DUENIOS_DESDE
  const porDia = new Map()
  const delDia = (dia) => {
    if (!porDia.has(dia)) porDia.set(dia, { dia, leToca: 0, viajes: 0, movimientos: [], gastos: [], cargas: [] })
    return porDia.get(dia)
  }
  for (const d of diasDelChofer) {
    if (d.dia < desde || (!d.cantidad && !d.cargas?.length)) continue
    const e = delDia(d.dia)
    e.leToca += d.paraDuenio / cantidadDuenios
    e.viajes += d.cantidad
    e.cargas.push(...(d.cargas ?? [])) // las cargas de nafta del chofer, con el ticket (para que el dueño las vea)
  }
  for (const m of movimientos) if (m.fecha >= desde) delDia(m.fecha).movimientos.push(m)
  for (const g of gastos) if (g.fecha >= desde && g.fecha <= hoy) delDia(g.fecha).gastos.push(g)
  const proximos = gastos.filter((g) => g.fecha > hoy).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)
    .map((g) => ({ ...g, parte: redondo(parteDe(g)) }))
  const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia))
  let saldo = 0
  for (const d of dias) {
    const f = d.movimientos.filter((m) => m.tipo === 'fijar').at(-1)
    if (f) saldo = num(f.monto)
    d.cobro = d.movimientos.filter((m) => m.tipo !== 'fijar').reduce((s, m) => s + num(m.monto), 0)
    d.gasto = redondo(d.gastos.filter((g) => !g.descuenta).reduce((s, g) => s + parteDe(g), 0)) // los que pagó el dueño
    d.descuento = redondo(d.gastos.filter((g) => g.descuenta).reduce((s, g) => s + parteDe(g), 0)) // los que pagó la remisería
    saldo = redondo(saldo + d.leToca + d.gasto - d.descuento - d.cobro)
    d.leToca = redondo(d.leToca)
    d.saldo = saldo
  }
  return { dias, saldo, desde, proximos }
}

// Hoy, en la hora de la compu o el celular (como fechaLocal de viajes.js).
function hoyLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
