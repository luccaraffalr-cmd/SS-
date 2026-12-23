// Copia de las cuentas corrientes a una planilla de Google (23/12/2026: "copia sola a Drive"). La llama la base todas las
// noches (cron "backup-cuentas", SQL 083). No recibe datos: lee todo con backup_cuentas() y reescribe las hojas "Saldos",
// "Movimientos" y "Viajes a cuenta"; además suma el saldo de cada cuenta del día a "Historial de saldos" (una vez por día).
// Secrets: FIREBASE_CUENTA (la cuenta de servicio de Google, la misma de los avisos y la planilla) y BACKUP_ID (el pedazo
// largo del link de la planilla de backup, compartida como editor con el client_email de esa cuenta).
// Nunca apuntar BACKUP_ID a la planilla oficial del dueño: esta función borra y reescribe sus hojas.
import { createClient } from 'npm:@supabase/supabase-js@2'

type Cuenta = { client_email: string; private_key: string }
type Fila = (string | number | boolean)[]
const ZONA = 'America/Argentina/Buenos_Aires'

Deno.serve(async () => {
  const planillaId = Deno.env.get('BACKUP_ID')
  const secreto = Deno.env.get('FIREBASE_CUENTA')
  if (!planillaId || !secreto) return respuesta({ ok: false, motivo: 'Falta configurar BACKUP_ID' })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data, error } = await admin.rpc('backup_cuentas')
    if (error) throw new Error(error.message)
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date()) // 2026-12-23
    const hora = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, dateStyle: 'short', timeStyle: 'short', hour12: false })
      .format(new Date())
    const t = (s: unknown) => (s ?? '') as string
    const n = (x: unknown) => Number(x ?? 0)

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
          t(m.creado_en).slice(0, 16).replace('T', ' '), n(m.id)]),
      ],
      'Viajes a cuenta': [
        ['Cuenta', 'Día', 'Cliente', 'Origen', 'Destino', 'Chofer', 'Importe', 'Demora', 'Peaje', 'Total', 'N.º viaje'],
        // deno-lint-ignore no-explicit-any
        ...data.viajes.map((v: any) => [v.cuenta ? t(v.cuenta) : '(sin cuenta)', t(v.dia), t(v.cliente), t(v.origen), t(v.destino),
          t(v.chofer), n(v.importe), n(v.demora), n(v.peaje), n(v.total), n(v.id)]),
      ],
    }
    const HISTORIAL = 'Historial de saldos'

    const g = await Google.abrir(planillaId, JSON.parse(secreto) as Cuenta)
    await g.asegurarHojas([...Object.keys(hojas), HISTORIAL])
    for (const [nombre, filas] of Object.entries(hojas)) await g.reemplazar(nombre, filas)

    // Historial: una tanda por día (si ya está la de hoy, no se repite).
    const fechas = (await g.leer(`'${HISTORIAL}'!A:A`)).map((f) => String(f[0] ?? ''))
    if (!fechas.length) await g.agregar(HISTORIAL, [['Fecha', 'Cuenta', 'Saldo']])
    if (!fechas.includes(hoy)) {
      // deno-lint-ignore no-explicit-any
      await g.agregar(HISTORIAL, data.saldos.filter((c: any) => c.activo || n(c.saldo) !== 0)
        // deno-lint-ignore no-explicit-any
        .map((c: any) => [hoy, t(c.nombre), n(c.saldo)]))
    }
    return respuesta({ ok: true, cuentas: data.saldos.length, movimientos: data.movimientos.length, viajes: data.viajes.length })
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
