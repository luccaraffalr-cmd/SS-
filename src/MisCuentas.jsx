import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useAtras } from './atras.js'
import { textoError } from './estados.js'
import { FORMAS_PAGO, MESES, dinero, fechaCorta, fechaLocal, hora, leerImporte } from './viajes.js'
import { armarCuentas, textoSaldo } from './cuentas.js'
import { subirArchivo } from './adjuntos.js'
import { BotonAdjunto } from './Adjuntos.jsx'
import Info from './Info.jsx'

// "📒 Mi historial y cuentas" (pedido del 14/12/2026, SQL 063): los viajes cobrados del chofer desde el 19/10/2026 y, día por día,
// las mismas cuentas que su hoja de la planilla (src/cuentas.js). Se abre al tocarlo, en la pantalla del chofer.
// Con choferId (ficha del chofer, solo admin): las cuentas de ese chofer y los ajustes de saldo.
// fijo: siempre abierto, como pantalla (pestaña "📒 Historial" del chofer, 14/12/2026; y en "Cuentas → Choferes", con su nombre de título).
export default function MisCuentas({ choferId = null, fijo = false, titulo = 'Historial' }) {
  const admin = !!choferId
  const [desplegado, setDesplegado] = useState(false)
  const abierto = fijo || desplegado
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [texto, setTexto] = useState('') // buscador de viajes
  const buscando = texto.trim().length >= 2
  useAtras(!fijo && desplegado, () => setDesplegado(false))
  useAtras(buscando, () => setTexto('')) // el botón atrás borra la búsqueda

  // Se lee de nuevo cada vez que se abre (por si se cargó un pago mientras tanto).
  useEffect(() => {
    if (!abierto) return
    let vigente = true
    setError('')
    supabase.rpc('cuentas_chofer', choferId ? { p_chofer: choferId } : {}).then(({ data, error }) => {
      if (!vigente) return
      if (error) setError('No se pudieron cargar las cuentas: ' + textoError(error))
      else setDatos({ ...data, ...armarCuentas(data) })
    })
    return () => { vigente = false }
  }, [abierto, choferId, recarga])

  const vos = !admin
  // Verde = a favor del que mira, rojo = en contra (15/12/2026): si el chofer debe, él lo ve en rojo y gestión en verde.
  const debe = datos?.saldo > 0.005, leDeben = datos?.saldo < -0.005
  const color = debe ? (vos ? ' rojo' : ' verde') : leDeben ? (vos ? ' verde' : ' rojo') : ''
  return (
    <section className={'mis-cuentas ' + (fijo ? 'fija' : 'tarjeta separada')}>
      {fijo ? <h1>{titulo}</h1> : (
        <button type="button" className="boton-desplegar" onClick={() => setDesplegado(!desplegado)}>
          <span>📒 {admin ? 'Historial y cuentas' : 'Mi historial y cuentas'}</span>
          <span>{abierto ? '▲' : '▼'}</span>
        </button>
      )}
      {abierto && error && (
        <>
          <p className="aviso error sin-margen">{error}</p>
          <button type="button" className="boton secundario" onClick={() => setRecarga(recarga + 1)}>Probar de nuevo</button>
        </>
      )}
      {abierto && !error && !datos && <p className="sin-margen">Cargando…</p>}
      {abierto && datos && (
        <>
          <div className={'saldo-grande' + color}>
            <span>{textoSaldo(datos.saldo, { vos })}</span>
            {Math.abs(datos.saldo) >= 0.005 && <strong>{dinero(Math.abs(datos.saldo))}</strong>}
          </div>
          {admin && <NuevoAjuste choferId={choferId} alGuardar={() => setRecarga(recarga + 1)} />}
          {datos.porVencer.length > 0 && (
            <div className="por-vencer">
              <strong>Por vencer</strong>
              {datos.porVencer.map((a) => <Ajuste key={a.id} a={a} admin={admin} alBorrar={() => setRecarga(recarga + 1)} />)}
            </div>
          )}
          {/* Cargas de nafta con el ticket (17/12/2026, SQL 073): por ahora, los que manejan un auto que no es suyo. */}
          {vos && datos.conDuenio && <NuevaCarga alGuardar={() => setRecarga(recarga + 1)} />}
          {datos.dias.length === 0 && <p className="ayuda sin-margen">Todavía no hay viajes cobrados.</p>}
          {datos.dias.length > 0 && (
            <input type="search" className="buscador-viajes" value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder="🔍 Buscar por cliente o dirección" autoComplete="off" aria-label="Buscar viajes" />
          )}
          {buscando
            ? <Encontrados datos={datos} texto={texto} vos={vos} alCambiar={() => setRecarga(recarga + 1)} />
            : <Meses datos={datos} vos={vos} admin={admin} alCambiar={() => setRecarga(recarga + 1)} />}
        </>
      )}
    </section>
  )
}

// Sin tildes ni mayúsculas, para que "san martin" encuentre "San Martín".
const normalizar = (t) => (t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Buscador del historial (31/12/2026, pedido del usuario): los viajes cobrados que coinciden, del más nuevo al más viejo,
// con el día. Busca en lo que ya trajo cuentas_chofer (solo los viajes de ese chofer), sin ir al servidor.
function Encontrados({ datos, texto, vos, alCambiar }) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean)
  const viajes = [...datos.dias].reverse().flatMap((d) => [...d.viajes].reverse().map((v) => ({ ...v, dia: d.dia })))
    .filter((v) => {
      const donde = normalizar([v.cliente_nombre, v.origen, v.destino, v.cuenta].join(' '))
      return palabras.every((p) => donde.includes(p))
    })
  if (!viajes.length) return <p className="ayuda sin-margen">No hay viajes con “{texto.trim()}”.</p>
  return (
    <>
      <p className="ayuda sin-margen">{viajes.length === 1 ? '1 viaje' : `${viajes.length} viajes`}</p>
      <ul className="viajes-cuentas encontrados">
        {viajes.map((v) => <ViajeCobrado key={v.id} v={v} conDia vos={vos} alCambiar={alCambiar} />)}
      </ul>
    </>
  )
}

// Los días agrupados por mes, del más nuevo al más viejo, con lo que suma cada mes.
function Meses({ datos, vos, admin, alCambiar }) {
  const meses = []
  for (const d of [...datos.dias].reverse()) {
    const clave = d.dia.slice(0, 7)
    if (meses.at(-1)?.clave !== clave) meses.push({ clave, dias: [] })
    meses.at(-1).dias.push(d)
  }
  return meses.map((m) => {
    const suma = (k) => m.dias.reduce((s, d) => s + d[k], 0)
    const [anio, mes] = m.clave.split('-').map(Number)
    return (
      <div key={m.clave} className="mes-cuentas">
        <h3>{MESES[mes - 1]} {anio}</h3>
        <p className="ayuda sin-margen">
          {suma('cantidad')} viajes · Total {dinero(suma('total'))} ·{' '}
          {datos.conDuenio ? `${vos ? 'Tu' : 'Su'} parte ${dinero(suma('miParte'))}` : `Ganancia ${dinero(suma('ganancia'))}`}
        </p>
        {m.dias.map((d) => <Dia key={d.dia} d={d} datos={datos} vos={vos} admin={admin} alCambiar={alCambiar} />)}
      </div>
    )
  })
}

function Dia({ d, datos, vos, admin, alCambiar }) {
  const p = datos.parteDuenio
  const fecha = new Date(d.dia + 'T12:00')
  const filas = [
    ['Total', d.total],
    ['Comisión', d.comision],
    d.nafta ? ['Nafta', d.nafta] : null,
    ['Ganancia', d.ganancia],
    // Si el auto no es suyo (SQL 064): la ganancia repartida y lo del dueño, que se suma al saldo.
    datos.conDuenio ? [`${vos ? 'Tu' : 'Su'} parte (${100 - p}%)`, d.miParte] : null,
    datos.conDuenio
      ? [`Para el dueño del auto (${p}%${d.peajeDuenio ? ' + peajes' : ''})${datos.directo ? (vos ? ', se lo pagás vos' : ', se lo paga él') : ''}`, d.paraDuenio]
      : null,
    d.peaje ? [datos.conDuenio && !datos.directo && !d.peajeDuenio ? 'Peajes (para la remisería)' : 'Peajes', d.peaje] : null,
    ['Cuenta corriente', d.cuentaCorriente],
    ['Saldo del día anterior', d.saldoAnterior],
    ['Saldo del día', d.saldo],
  ].filter(Boolean)
  return (
    <details className="dia-cuentas">
      <summary>
        <span>
          <strong>{fechaCorta(fecha)}</strong>
          {d.cantidad > 0 && (d.cantidad === 1 ? ' · 1 viaje' : ` · ${d.cantidad} viajes`)}
          {d.cargas.length > 0 && ' · ⛽ nafta'}
          {d.ajustes.length > 0 && ' · ✏️ ajuste'}
        </span>
        <span>{dinero(d.total)}</span>
      </summary>
      <dl className="filas-cuentas">
        {filas.map(([nombre, valor]) => (
          <div key={nombre}><dt>{nombre}</dt><dd>{dinero(valor)}</dd></div>
        ))}
      </dl>
      {d.ajustes.map((a) => <Ajuste key={a.id} a={a} admin={admin} alBorrar={alCambiar} />)}
      {d.cargas.map((n) => <Carga key={n.id} n={n} admin={admin} alBorrar={alCambiar} />)}
      <ul className="viajes-cuentas">
        {d.viajes.map((v) => <ViajeCobrado key={v.id} v={v} vos={vos} alCambiar={alCambiar} />)}
      </ul>
    </details>
  )
}

// conDia: en el buscador, con la fecha adelante (los viajes no están agrupados por día).
function ViajeCobrado({ v, conDia = false, vos, alCambiar }) {
  return (
    <li>
      <div>
        <strong>{conDia && `${fechaCorta(new Date(v.dia + 'T12:00'))} · `}{hora(v.cuando)}</strong> {v.cliente_nombre || v.origen}
        {v.cliente_nombre ? <small> · {v.origen}</small> : null}
        {v.destino && <small> → {v.destino}</small>}
      </div>
      <div className="ayuda sin-margen">
        {FORMAS_PAGO[v.forma_pago] ?? v.forma_pago}{v.cuenta ? ` (${v.cuenta})` : ''}
        {' · '}<strong>{dinero(v.total)}</strong>
        {Number(v.demora) > 0 && ` (demora ${dinero(v.demora)})`}
        {Number(v.peaje) > 0 && ` · peaje ${dinero(v.peaje)}`}
        {Number(v.nafta) > 0 && ` · nafta ${dinero(v.nafta)}`}
      </div>
      {vos && <CambiarDestino viaje={v} alGuardar={alCambiar} />}
    </li>
  )
}

// El chofer corrige a dónde lo llevó, en un viaje ya terminado (16/12/2026, SQL 071). No cambia la plata.
function CambiarDestino({ viaje, alGuardar }) {
  const antes = viaje.destino ?? ''
  const [abierto, setAbierto] = useState(false)
  const [destino, setDestino] = useState(antes)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  useAtras(abierto, () => setAbierto(false))

  if (!abierto) {
    return (
      <button type="button" className="boton-chico gris cambiar-destino" onClick={() => { setDestino(antes); setError(''); setAbierto(true) }}>
        ✏️ {antes ? 'Cambiar destino' : 'Poner el destino'}
      </button>
    )
  }
  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!destino.trim()) return setError('Escribí el destino.')
    if (destino.trim() === antes.trim()) return setAbierto(false)
    setGuardando(true)
    const { error } = await supabase.rpc('corregir_mi_destino', { p_viaje: viaje.id, p_destino: destino.trim() })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    setAbierto(false)
    alGuardar()
  }
  return (
    <form className="form-destino" onSubmit={guardar}>
      <label>¿A dónde lo llevaste?<input value={destino} onChange={(e) => setDestino(e.target.value)} autoFocus /></label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
        <button className="boton verde" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}

function Ajuste({ a, admin, alBorrar }) {
  const [borrando, setBorrando] = useState(false)
  async function borrar() {
    if (!window.confirm('¿Borrar este ajuste? El saldo se vuelve a calcular sin él.')) return
    setBorrando(true)
    const { error } = await supabase.from('ajustes_saldo').delete().eq('id', a.id)
    setBorrando(false)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else alBorrar()
  }
  // Préstamo con vencimiento (18/12/2026): se anotó antes del día en que cuenta.
  const anotado = a.creado_en ? fechaLocal(a.creado_en) : a.dia
  const vence = a.dia > fechaLocal(), vencio = !vence && anotado < a.dia
  const texto = a.tipo === 'fijar'
    ? `Saldo puesto en ${dinero(a.monto)} desde este día`
    : vence ? `${dinero(a.monto)}, vence el ${fechaCorta(new Date(a.dia + 'T12:00'))}`
    : vencio ? `Venció: se sumaron ${dinero(a.monto)}`
    : Number(a.monto) < 0 ? `Se restaron ${dinero(-a.monto)}` : `Se sumaron ${dinero(a.monto)}`
  return (
    <div className="ajuste-cuentas">
      <span>{vence || vencio ? '⏳' : '✏️'} {texto}{a.motivo ? ` — ${a.motivo}` : ''}</span>
      {admin && <button type="button" className="boton-chico" disabled={borrando} onClick={borrar}>Borrar</button>}
    </div>
  )
}

// Una carga de nafta, con su ticket. El chofer la puede borrar el mismo día (si se equivocó); después, solo el admin.
function Carga({ n, admin, alBorrar }) {
  const [borrando, setBorrando] = useState(false)
  const puedeBorrar = admin || Date.now() - new Date(n.creado_en).getTime() < 23 * 60 * 60 * 1000
  async function borrar() {
    if (!window.confirm(`¿Borrar la carga de nafta de ${dinero(n.monto)}?`)) return
    setBorrando(true)
    const { error } = await supabase.from('cargas_nafta').delete().eq('id', n.id)
    setBorrando(false)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else alBorrar()
  }
  const esFoto = /\.(jpe?g|png|webp|gif|heic)$/i.test(n.ticket)
  return (
    <div className="ajuste-cuentas carga-nafta">
      <span>⛽ Cargó nafta: <strong>{dinero(n.monto)}</strong>{n.nota ? ` — ${n.nota}` : ''}</span>
      <BotonAdjunto adjunto={{ tipo: esFoto ? 'foto' : 'archivo', ruta: n.ticket, nombre: 'Ver ticket' }} />
      {puedeBorrar && <button type="button" className="boton-chico" disabled={borrando} onClick={borrar}>Borrar</button>}
    </div>
  )
}

// "⛽ Cargué nafta" (17/12/2026, SQL 073): cada vez que pone nafta, con la foto del ticket o el ticket digital, así el dueño del
// auto puede ver en qué se fue. Cuenta el día de la carga (no hace falta que sea por un viaje).
function NuevaCarga({ alGuardar }) {
  const [abierto, setAbierto] = useState(false)
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal())
  const [nota, setNota] = useState('')
  const [ticket, setTicket] = useState(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  useAtras(abierto, () => setAbierto(false))

  if (!abierto) {
    return <button type="button" className="boton secundario" onClick={() => { setError(''); setAbierto(true) }}>⛽ Cargué nafta</button>
  }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    const importe = leerImporte(monto)
    if (!importe) return setError('Escribí cuánto cargaste.')
    if (!fecha) return setError('Elegí el día.')
    if (!ticket) return setError('Sacale una foto al ticket (o subí el ticket digital).')
    setGuardando(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const yo = session?.user?.id
      if (!yo) throw new Error('Se cerró la sesión. Volvé a entrar.')
      const { ruta } = await subirArchivo('nafta', ticket, `chofer/${yo}/nafta/`)
      const { error } = await supabase.from('cargas_nafta').insert({ chofer_id: yo, fecha, monto: importe, ticket: ruta, nota: nota.trim() || null })
      if (error) {
        supabase.storage.from('adjuntos').remove([ruta]) // que no quede el ticket suelto
        throw error
      }
    } catch (err) {
      setGuardando(false)
      return setError('No se pudo guardar: ' + textoError(err))
    }
    setGuardando(false)
    setAbierto(false)
    setMonto('')
    setNota('')
    setTicket(null)
    setFecha(fechaLocal())
    alGuardar()
  }

  return (
    <form className="nuevo-ajuste" onSubmit={guardar}>
      <h3 className="sin-margen">⛽ Cargué nafta</h3>
      <label>Cuánto cargaste<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="$" /></label>
      {monto.trim() !== '' && (
        <small className="ayuda sin-margen">
          {leerImporte(monto) === null ? 'Escribí solo números (ej: 30000).' : <>Se va a guardar: <strong>{dinero(leerImporte(monto))}</strong></>}
        </small>
      )}
      <label>Día<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label className="boton secundario boton-archivo">
        {ticket ? '✅ Ticket listo (tocá para cambiarlo)' : '📷 Foto del ticket o ticket digital'}
        <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setTicket(e.target.files?.[0] ?? null)} />
      </label>
      <label>Nota (si hace falta)<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="ej: tanque lleno, GNC" /></label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
        <button className="boton verde" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}

// Solo admin: lo que antes se corregía a mano en la planilla (decidido el 14/12/2026: todo se hace desde la app).
const TIPOS_AJUSTE = {
  pago: 'El chofer pagó lo que debía (le resta)',
  cobro: 'La remisería le pagó al chofer (le suma)',
  prestamo: 'Préstamo con vencimiento',
  cero: 'Poner el saldo en 0',
}
function NuevoAjuste({ choferId, alGuardar }) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('pago')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal())
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  if (!abierto) {
    return <button type="button" className="boton secundario" onClick={() => setAbierto(true)}>✏️ Ajustar el saldo</button>
  }
  // El préstamo cuenta (se le suma a lo que debe) el día que vence: por defecto, dentro de un mes.
  function elegirTipo(nuevo) {
    if (nuevo === 'prestamo' && fecha <= fechaLocal()) {
      const d = new Date()
      d.setMonth(d.getMonth() + 1)
      setFecha(fechaLocal(d))
    } else if (tipo === 'prestamo' && nuevo !== 'prestamo') setFecha(fechaLocal())
    setTipo(nuevo)
  }

  async function guardar() {
    setError('')
    const importe = tipo === 'cero' ? 0 : leerImporte(monto)
    if (importe === null || (tipo !== 'cero' && importe === 0)) { setError('Escribí el monto.'); return }
    if (!fecha) { setError('Elegí el día.'); return }
    if (tipo === 'prestamo' && fecha <= fechaLocal()) { setError('El vencimiento tiene que ser después de hoy.'); return }
    setGuardando(true)
    const { error } = await supabase.from('ajustes_saldo').insert({
      chofer_id: choferId, fecha,
      tipo: tipo === 'cero' ? 'fijar' : 'sumar',
      monto: tipo === 'pago' ? -importe : importe,
      motivo: motivo.trim() || null,
    })
    setGuardando(false)
    if (error) { setError('No se pudo guardar: ' + textoError(error)); return }
    setAbierto(false)
    setMonto('')
    setMotivo('')
    alGuardar()
  }

  return (
    <div className="nuevo-ajuste">
      <label>
        Qué pasó
        <select value={tipo} onChange={(e) => elegirTipo(e.target.value)}>
          {Object.entries(TIPOS_AJUSTE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      {tipo !== 'cero' && (
        <label>Monto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" /></label>
      )}
      <label>
        {tipo === 'cero' ? 'Desde el día' : tipo === 'prestamo' ? 'Vence el' : 'Día'}
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </label>
      {/* Con una "i" (23/12/2026): que quien anota sepa que el chofer lo lee. */}
      <label>
        <span>Motivo<Info>Lo ve el chofer.</Info></span>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={tipo === 'prestamo' ? 'ej: tarjeta' : 'ej: pagó en efectivo'} /></label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <button type="button" className="boton" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar ajuste'}</button>
      <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
    </div>
  )
}
