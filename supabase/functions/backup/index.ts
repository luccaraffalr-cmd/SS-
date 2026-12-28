// Copia de las cuentas a una planilla de Google (23/12/2026: "copia sola a Drive"). La llama la base todas las noches (cron
// "backup-cuentas", SQL 083). No recibe datos: lee todo con backup_cuentas() (cuentas corrientes de los clientes) y
// backup_choferes() (SQL 084: choferes y dueños de los autos) y reescribe sus hojas; además suma el saldo del día de cada cuenta,
// chofer y dueño a "Historial de saldos" (una vez por día). Los saldos de choferes y dueños salen de las mismas cuentas de la app.
// Secrets: FIREBASE_CUENTA (la cuenta de servicio de Google, la misma de los avisos y la planilla) y BACKUP_ID (el pedazo
// largo del link de la planilla de backup, compartida como editor con el client_email de esa cuenta).
// cuentas.js es el mismo archivo de las pantallas (se sube con la función).
// Nunca apuntar BACKUP_ID a la planilla oficial del dueño: esta función borra y reescribe sus hojas.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { armarCuentas, cuentaDelDuenio } from '../../../src/cuentas.js'

type Cuenta = { client_email: string; private_key: string }
type Fila = (string | number | boolean)[]
const ZONA = 'America/Argentina/Buenos_Aires'

Deno.serve(async () => {
  const planillaId = Deno.env.get('BACKUP_ID')
  const secreto = Deno.env.get('FIREBASE_CUENTA')
  if (!planillaId || !secreto) return respuesta({ ok: false, motivo: 'Falta configurar BACKUP_ID' })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const [r1, r2] = await Promise.all([admin.rpc('backup_cuentas'), admin.rpc('backup_choferes')])
    if (r1.error || r2.error) throw new Error((r1.error ?? r2.error)!.message)
    const data = r1.data
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date()) // 2026-12-23
    const hora = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, dateStyle: 'short', timeStyle: 'short', hour12: false })
      .format(new Date())
    const t = (s: unknown) => (s ?? '') as string
    const n = (x: unknown) => Number(x ?? 0)
    const cargado = (x: unknown) => t(x).slice(0, 16).replace('T', ' ')
    const redondo = (x: number) => Math.round(x * 100) / 100

    // Choferes: el saldo, como en Cuentas → Choferes (los desactivados, solo si les quedó algo).
    const ch = r2.data
    // deno-lint-ignore no-explicit-any
    const cuentasChofer = new Map<string, any>(ch.choferes.map((c: any) => [c.id, armarCuentas(c, hoy)]))
    // deno-lint-ignore no-explicit-any
    const choferes = ch.choferes.map((c: any) => {
      const cu = cuentasChofer.get(c.id)
      // deno-lint-ignore no-explicit-any
      return { nombre: t(c.nombre), activo: c.activo, saldo: cu.saldo, porVencer: redondo(cu.porVencer.reduce((s: number, a: any) => s + n(a.monto), 0)) }
    // deno-lint-ignore no-explicit-any
    }).filter((c: any) => c.activo || Math.abs(c.saldo) > 0.005)

    // Dueños: como en Cuentas → Dueños (CuentasDuenios.jsx): lo del auto se reparte entre sus dueños, menos lo que se les dio,
    // más los gastos (los de todos, repartidos; los de uno solo, enteros).
    // deno-lint-ignore no-explicit-any
    const nombreDuenio = new Map<number, string>(ch.duenios_auto.map((x: any) => [x.id, t(x.duenio)]))
    // deno-lint-ignore no-explicit-any
    const autos = ch.duenios_auto.map((x: any) => {
      // deno-lint-ignore no-explicit-any
      const delAuto = ch.duenios_auto.filter((y: any) => y.chofer_id === x.chofer_id)
      const cuenta = cuentaDelDuenio(cuentasChofer.get(x.chofer_id)?.dias ?? [], delAuto.length,
        // deno-lint-ignore no-explicit-any
        ch.movimientos_duenio.filter((m: any) => m.duenio_id === x.id),
        // deno-lint-ignore no-explicit-any
        ch.gastos_auto.filter((g: any) => g.chofer_id === x.chofer_id && (!g.duenio_id || g.duenio_id === x.id)), hoy)
      return { duenioId: x.duenio_id, duenio: t(x.duenio), chofer: t(x.chofer), saldo: cuenta.saldo }
    })
    const duenios = new Map<number, { nombre: string; saldo: number }>()
    for (const a of autos) {
      const d = duenios.get(a.duenioId) ?? { nombre: a.duenio, saldo: 0 }
      d.saldo = redondo(d.saldo + a.saldo)
      duenios.set(a.duenioId, d)
    }
    // deno-lint-ignore no-explicit-any
    const autoDe = new Map<number, string>(ch.duenios_auto.map((x: any) => [x.id, t(x.chofer)]))
    // deno-lint-ignore no-explicit-any
    const choferDe = new Map<string, string>(ch.choferes.map((c: any) => [c.id, t(c.nombre)]))

    const hojas: Record<string, Fila[]> = {
      'Saldos': [
        [`Copia del ${hora}. Saldo positivo: el cliente debe.`],
        ['Cuenta', 'Tipo', 'Teléfono', 'Activa', 'Saldo', 'Viajes a cuenta', 'Clientes'],
        // deno-lint-ignore no-explicit-any
        ...data.saldos.map((c: any) => [t(c.nombre), t(c.tipo), t(c.telefono), c.activo ? 'sí' : 'no', n(c.saldo), n(c.viajes), t(c.clientes)]),
      ],
      'Movimientos': [
        ['Cuenta', 'Fecha', 'Tipo', 'Monto', 'Nota', 'Quién', 'Cargado', 'N.º'],
        // deno-lint-ignore no-explicit-any
        ...data.movimientos.map((m: any) => [t(m.cuenta), t(m.fecha), t(m.tipo), n(m.monto), t(m.nota), t(m.quien),
          cargado(m.creado_en), n(m.id)]),
      ],
      'Viajes a cuenta': [
        ['Cuenta', 'Día', 'Cliente', 'Origen', 'Destino', 'Chofer', 'Importe', 'Demora', 'Peaje', 'Total', 'N.º viaje'],
        // deno-lint-ignore no-explicit-any
        ...data.viajes.map((v: any) => [v.cuenta ? t(v.cuenta) : '(sin cuenta)', t(v.dia), t(v.cliente), t(v.origen), t(v.destino),
          t(v.chofer), n(v.importe), n(v.demora), n(v.peaje), n(v.total), n(v.id)]),
      ],
      'Choferes': [
        [`Copia del ${hora}. Saldo positivo: el chofer le debe a la remisería; negativo: la remisería le debe.`],
        ['Chofer', 'Saldo', 'Activo', 'Préstamos por vencer'],
        ...choferes.map((c: { nombre: string; saldo: number; activo: boolean; porVencer: number }) =>
          [c.nombre, c.saldo, c.activo ? 'sí' : 'no', c.porVencer]),
      ],
      'Ajustes de choferes': [
        ['Chofer', 'Fecha', 'Tipo', 'Monto', 'Motivo', 'Quién', 'Cargado', 'N.º'],
        // deno-lint-ignore no-explicit-any
        ...ch.ajustes.map((a: any) => [t(a.chofer), t(a.fecha), t(a.tipo), n(a.monto), t(a.motivo), t(a.quien), cargado(a.creado_en), n(a.id)]),
      ],
      'Dueños': [
        [`Copia del ${hora}. Saldo positivo: lo que le falta cobrar al dueño.`],
        ['Dueño', 'Auto de', 'Saldo'],
        ...autos.map((a: { duenio: string; chofer: string; saldo: number }) => [a.duenio, a.chofer, a.saldo]),
        [],
        ['Total de cada dueño'],
        ...[...duenios.values()].map((d) => [d.nombre, '', d.saldo]),
      ],
      'Pagos a dueños': [
        ['Dueño', 'Auto de', 'Fecha', 'Tipo', 'Monto', 'Motivo', 'Quién', 'Cargado', 'N.º'],
        // deno-lint-ignore no-explicit-any
        ...ch.movimientos_duenio.map((m: any) => [nombreDuenio.get(m.duenio_id) ?? '?', autoDe.get(m.duenio_id) ?? '?', t(m.fecha), t(m.tipo),
          n(m.monto), t(m.motivo), t(m.quien), cargado(m.creado_en), n(m.id)]),
      ],
      'Gastos de autos': [
        ['Auto de', 'De', 'Fecha', 'Monto', 'Motivo', 'Lo pagó', 'Quién', 'Cargado', 'N.º'],
        // deno-lint-ignore no-explicit-any
        ...ch.gastos_auto.map((g: any) => [choferDe.get(g.chofer_id) ?? '?', g.duenio_id ? nombreDuenio.get(g.duenio_id) ?? '?' : 'Todos los dueños',
          t(g.fecha), n(g.monto), t(g.motivo), g.descuenta ? 'La remisería' : 'El dueño', t(g.quien), cargado(g.creado_en), n(g.id)]),
      ],
      // SQL 087: los gastos que se repiten (cada uno se anota solo el día que llega, y desde ahí está en "Gastos de autos").
      'Gastos programados': [
        ['Auto de', 'De', 'Motivo', 'Monto', 'Lo pagó', 'Cada', 'Unidad', 'Primero', 'Próximo', 'Hasta', 'Quién', 'N.º'],
        // deno-lint-ignore no-explicit-any
        ...(ch.gastos_fijos ?? []).map((f: any) => [choferDe.get(f.chofer_id) ?? '?', f.duenio_id ? nombreDuenio.get(f.duenio_id) ?? '?' : 'Todos los dueños',
          t(f.motivo), n(f.monto), f.descuenta ? 'La remisería' : 'El dueño', n(f.cada), t(f.unidad), t(f.desde), t(f.proxima), t(f.hasta),
          t(f.quien), n(f.id)]),
      ],
    }
    const HISTORIAL = 'Historial de saldos'

    const g = await Google.abrir(planillaId, JSON.parse(secreto) as Cuenta)
    await g.asegurarHojas([...Object.keys(hojas), HISTORIAL])
    for (const [nombre, filas] of Object.entries(hojas)) await g.reemplazar(nombre, filas)

    // Historial: una tanda por día (si ya está la de hoy, no se repite). Si la hoja tiene otros encabezados (el 23/12/2026 tenía
    // solo las cuentas corrientes, con 3 columnas), arranca de nuevo.
    const ENCABEZADO = ['Fecha', 'Qué', 'Nombre', 'Saldo']
    let previas = await g.leer(`'${HISTORIAL}'!A:D`)
    if (previas.length && previas[0].join('|') !== ENCABEZADO.join('|')) {
      await g.reemplazar(HISTORIAL, [])
      previas = []
    }
    if (!previas.length) await g.agregar(HISTORIAL, [ENCABEZADO])
    if (!previas.some((f) => String(f[0]) === hoy)) {
      await g.agregar(HISTORIAL, [
        // deno-lint-ignore no-explicit-any
        ...data.saldos.filter((c: any) => c.activo || n(c.saldo) !== 0).map((c: any) => [hoy, 'Cuenta corriente', t(c.nombre), n(c.saldo)]),
        ...choferes.map((c: { nombre: string; saldo: number }) => [hoy, 'Chofer', c.nombre, c.saldo]),
        ...[...duenios.values()].map((d) => [hoy, 'Dueño', d.nombre, d.saldo]),
      ])
    }
    return respuesta({ ok: true, cuentas: data.saldos.length, movimientos: data.movimientos.length, viajes: data.viajes.length,
      choferes: choferes.length, ajustes: ch.ajustes.length, duenios: duenios.size, pagosDuenios: ch.movimientos_duenio.length,
      gastos: ch.gastos_auto.length })
  } catch (e) {
    console.error(e)
    return respuesta({ ok: false, error: String((e as Error).message ?? e) }, 500)
  }
})

function respuesta(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })
}

class Google {
  private constructor(private id: string, private permiso: string) {}

  static async abrir(id: string, cuenta: Cuenta) {
    return new Google(id, await permisoDeGoogle(cuenta))
  }

  // Crea las hojas que falten.
  async asegurarHojas(nombres: string[]) {
    const datos = await this.pedir('?fields=sheets.properties.title')
    const hay = new Set((datos.sheets ?? []).map((h: { properties: { title: string } }) => h.properties.title))
    const faltan = nombres.filter((n) => !hay.has(n))
    if (faltan.length) {
      await this.pedir(':batchUpdate', { method: 'POST',
        body: JSON.stringify({ requests: faltan.map((title) => ({ addSheet: { properties: { title } } })) }) })
    }
  }

  // Borra todo lo de la hoja y escribe las filas (RAW: los textos quedan como texto y los números como números).
  async reemplazar(hoja: string, filas: Fila[]) {
    const a1 = `'${hoja}'`
    await this.pedir(`/values/${encodeURIComponent(a1)}:clear`, { method: 'POST', body: '{}' })
    if (!filas.length) return
    await this.pedir(`/values/${encodeURIComponent(a1 + '!A1')}?valueInputOption=RAW`,
      { method: 'PUT', body: JSON.stringify({ values: filas }) })
  }

  async agregar(hoja: string, filas: Fila[]) {
    if (!filas.length) return
    await this.pedir(`/values/${encodeURIComponent(`'${hoja}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { method: 'POST', body: JSON.stringify({ values: filas }) })
  }

  async leer(a1: string): Promise<unknown[][]> {
    return (await this.pedir(`/values/${encodeURIComponent(a1)}`)).values ?? []
  }

  private async pedir(ruta: string, opciones: RequestInit = {}) {
    const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${this.id}${ruta}`, {
      ...opciones,
      headers: { Authorization: 'Bearer ' + this.permiso, 'Content-Type': 'application/json' },
    })
    const datos = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(`Google respondió ${r.status}: ${datos?.error?.message ?? ''}`)
    return datos
  }
}

// Permiso de Google para escribir en planillas (igual que en "planilla").
function base64url(datos: Uint8Array | string) {
  const bytes = typeof datos === 'string' ? new TextEncoder().encode(datos) : datos
  let binario = ''
  for (const b of bytes) binario += String.fromCharCode(b)
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function permisoDeGoogle(cuenta: Cuenta) {
  const ahora = Math.floor(Date.now() / 1000)
  const sinFirmar = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + base64url(JSON.stringify({
    iss: cuenta.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600,
  }))
  const pem = cuenta.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')
  const clave = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const firma = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', clave, new TextEncoder().encode(sinFirmar)))
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: sinFirmar + '.' + base64url(firma),
    }),
  })
  const datos = await r.json()
  if (!datos.access_token) throw new Error('Google no dio permiso: ' + JSON.stringify(datos))
  return datos.access_token as string
}
