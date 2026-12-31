import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { textoError } from './estados.js'
import { MESES, dinero, fechaCorta, fechaLocal, leerImporte } from './viajes.js'
import { armarCuentas, cuentaDelDuenio } from './cuentas.js'
import { BotonAdjunto } from './Adjuntos.jsx'

// "Cuentas → Dueños" (solo admin, 17/12/2026, SQL 073 y 075): la cuenta de cada dueño de un auto que maneja otro. Un dueño puede
// tener varios autos: se ve cada chofer por separado y el saldo es la suma.
// Lo del dueño de cada día (su % de la ganancia, más los peajes solo si el chofer le paga directo: 21/12/2026) se reparte en partes iguales entre los dueños de ese auto, el día del viaje.
// Saldo positivo = le falta cobrar (en rojo); negativo = debe (cobró de más: 18/12/2026; los gastos le suman desde el 21/12/2026). Arriba los autos donde lo del dueño pasa por la remisería; abajo los que le pagan directo.
export default function CuentasDuenios() {
  const [duenios, setDuenios] = useState(null) // [{ id, nombre, directo, autos: [{ id, chofer, directo, otros, cuenta }], saldo }]
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null) // id del dueño

  async function cargar() {
    const [d, m, g, fi] = await Promise.all([
      supabase.from('duenios_auto').select('id, chofer_id, duenio_id, duenios(nombre, perfil_id), perfiles(nombre)').order('id'),
      supabase.from('movimientos_duenio').select('id, duenio_id, fecha, tipo, monto, motivo, creado_en, creado_por').order('fecha').order('id'),
      supabase.from('gastos_auto').select('id, chofer_id, duenio_id, fecha, monto, motivo, descuenta, creado_por').order('fecha').order('id'),
      supabase.from('gastos_fijos').select('id, chofer_id, duenio_id, monto, motivo, descuenta, cada, unidad, desde, proxima, hasta, creado_por')
        .order('proxima').order('id'),
    ])
    const err = d.error || m.error || g.error || fi.error
    if (err) return setError('No se pudieron cargar las cuentas: ' + textoError(err))
    const choferes = [...new Set(d.data.map((x) => x.chofer_id))]
    const respuestas = await Promise.all(choferes.map((id) => supabase.rpc('cuentas_chofer', { p_chofer: id })))
    const fallo = respuestas.find((r) => r.error)
    if (fallo) return setError('No se pudieron cargar las cuentas: ' + textoError(fallo.error))
    const cuentas = new Map(choferes.map((id, i) => [id, armarCuentas(respuestas[i].data)]))
    // Lo que anotó un dueño desde su usuario (SQL 082): se muestra quién fue.
    const nombreDeDuenio = new Map(d.data.filter((x) => x.duenios?.perfil_id).map((x) => [x.duenios.perfil_id, x.duenios.nombre]))
    for (const x of [...m.data, ...g.data, ...fi.data]) x.anoto = nombreDeDuenio.get(x.creado_por) ?? null
    // Los programados que todavía tienen alguno por delante (SQL 087).
    const fijos = fi.data.filter((x) => !x.hasta || x.proxima <= x.hasta)

    const porDuenio = new Map()
    for (const x of d.data) {
      if (!porDuenio.has(x.duenio_id)) porDuenio.set(x.duenio_id, { id: x.duenio_id, nombre: x.duenios?.nombre ?? '?', autos: [] })
      const delAuto = d.data.filter((y) => y.chofer_id === x.chofer_id)
      const c = cuentas.get(x.chofer_id)
      porDuenio.get(x.duenio_id).autos.push({
        id: x.id, duenio: x.duenios?.nombre ?? '?', chofer: { id: x.chofer_id, nombre: x.perfiles?.nombre ?? '?' },
        conDuenio: c.conDuenio, directo: c.directo,
        otros: delAuto.filter((y) => y.id !== x.id).map((y) => y.duenios?.nombre),
        cuenta: cuentaDelDuenio(c.dias, delAuto.length, m.data.filter((mv) => mv.duenio_id === x.id),
          // Los gastos del auto que son de todos, y los que son solo de él (SQL 078).
          g.data.filter((gasto) => gasto.chofer_id === x.chofer_id && (!gasto.duenio_id || gasto.duenio_id === x.id))),
        fijos: fijos.filter((y) => y.chofer_id === x.chofer_id && (!y.duenio_id || y.duenio_id === x.id)),
      })
    }
    const lista = [...porDuenio.values()].map((x) => {
      x.autos.sort((a, b) => a.directo - b.directo || a.chofer.nombre.localeCompare(b.chofer.nombre))
      return { ...x, directo: x.autos.every((a) => a.directo), saldo: redondo(x.autos.reduce((s, a) => s + a.cuenta.saldo, 0)) }
    })
    setError('')
    setDuenios(lista)
  }
  useEffect(() => { cargar() }, [])
  useAtras(!!abierto, () => setAbierto(null))
  useArriba(abierto)

  const duenio = abierto && duenios?.find((x) => x.id === abierto)
  if (duenio) return <main className="pantalla"><Duenio duenio={duenio} alCambiar={cargar} /></main>

  // Agrupados por los choferes de sus autos ("Martín": sus tres dueños; "Darío y Francisca": el dueño de los dos).
  const grupos = new Map()
  for (const x of duenios ?? []) {
    const clave = x.autos.map((a) => a.chofer.id).join()
    if (!grupos.has(clave)) grupos.set(clave, { titulo: x.autos.map((a) => a.chofer.nombre).join(' y '), directo: x.directo, duenios: [] })
    grupos.get(clave).duenios.push(x)
  }
  const ordenados = [...grupos.values()].sort((a, b) => a.directo - b.directo || a.titulo.localeCompare(b.titulo))
  return (
    <main className="pantalla">
      <h1>Dueños de los autos</h1>
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!duenios && !error && <p>Cargando…</p>}
      {duenios?.length === 0 && <p className="ayuda">No hay dueños cargados.</p>}
      {ordenados.map((g) => (
        <section key={g.titulo}>
          {/* Si son varios (los dueños de un mismo auto), lo de todos juntos (18/12/2026). En pesos enteros: al dividir en tres
              quedan centavos sueltos. */}
          <div className="titulo-auto-duenio">
            <h2>{g.titulo}</h2>
            {g.duenios.length > 1 && <SaldoFila saldo={Math.round(g.duenios.reduce((t, x) => t + x.saldo, 0))} varios />}
          </div>
          <ul className="lista">
            {g.duenios.sort((a, b) => a.nombre.localeCompare(b.nombre)).map((x) => (
              <li key={x.id}>
                <button className="fila" onClick={() => setAbierto(x.id)}>
                  <span><strong>{x.nombre}</strong></span>
                  <SaldoFila saldo={x.saldo} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}

const redondo = (n) => Math.round(n * 100) / 100
// vos: el mismo dueño, con su usuario (31/12/2026: se le habla a él).
const textoSaldoDuenio = (saldo, varios = false, vos = false) => (Math.abs(saldo) < 0.005
  ? (vos ? 'Estás al día' : varios ? 'Están al día' : 'Está al día')
  : saldo > 0 ? (vos ? 'Te falta cobrar' : varios ? 'Les falta cobrar' : 'Le falta cobrar')
  : (vos ? 'Debés' : varios ? 'Deben' : 'Debe'))
// Rojo = en contra del que mira (como en la cuenta del chofer): para gestión, lo que le falta cobrar al dueño; para el dueño, lo que debe.
const colorSaldoDuenio = (saldo, vos = false) => (saldo > 0.005 ? (vos ? ' verde' : ' rojo')
  : saldo < -0.005 ? (vos ? ' rojo' : ' verde') : '')

function SaldoFila({ saldo, varios = false, vos = false }) {
  return (
    <span className={'saldo-fila' + colorSaldoDuenio(saldo, vos)}>
      <small>{textoSaldoDuenio(saldo, varios, vos)}</small>
      {Math.abs(saldo) > 0.005 && <strong>{dinero(Math.abs(saldo))}</strong>}
    </span>
  )
}

// Un dueño: el saldo total y cada auto por separado (su saldo, lo anotado y el detalle de cada día).
// comoDuenio: lo que ve el mismo dueño con su usuario (CuentaDuenio.jsx, SQL 079). Desde el 23/12/2026 (SQL 082) también anota lo
// que cobró y los gastos del auto que pagó, y borra solo lo que anotó él.
export function Duenio({ duenio, alCambiar, comoDuenio = false }) {
  const { saldo } = duenio
  const varios = duenio.autos.length > 1
  if (comoDuenio) return <DuenioPorPartes duenio={duenio} alCambiar={alCambiar} />
  return (
    <section className="mis-cuentas fija">
      <h1>{duenio.nombre}</h1>
      <div className={'saldo-grande' + colorSaldoDuenio(saldo, comoDuenio)}>
        <span>{textoSaldoDuenio(saldo, false, comoDuenio)}</span>
        {Math.abs(saldo) >= 0.005 && <strong>{dinero(Math.abs(saldo))}</strong>}
      </div>
      {duenio.autos.map((a) => (
        <div key={a.id} className="auto-duenio">
          <div className="titulo-auto-duenio">
            <h2>{a.chofer.nombre}</h2>
            {varios && <SaldoFila saldo={a.cuenta.saldo} vos={comoDuenio} />}
          </div>
          {a.otros.length > 0 && <small className="ayuda">Con {a.otros.join(' y ')}</small>}
          {!a.conDuenio && !comoDuenio && <p className="aviso error sin-margen">Falta la parte del dueño en la ficha de {a.chofer.nombre}.</p>}
          <AnotarEnAuto auto={a} comoDuenio={comoDuenio} alGuardar={alCambiar} />
          <Proximos auto={a} comoDuenio={comoDuenio} alCambiar={alCambiar} />
          {[...a.cuenta.dias].reverse().map((d) => <DiaDuenio key={d.dia} d={d} auto={a} comoDuenio={comoDuenio} alCambiar={alCambiar} />)}
        </div>
      ))}
    </section>
  )
}

// La cuenta del dueño con su usuario, separada por partes (31/12/2026, pedido de un dueño): arriba el saldo y un botón por parte,
// que se abre sola (como "Cuentas" de gestión). La nafta va dentro de Gastos. Si tiene varios autos, cada parte los muestra por chofer.
const PARTES_DUENIO = [['recaudacion', '🚗 Recaudación'], ['gastos', '🔧 Gastos'], ['cobros', '💵 Cobros'], ['dias', '📅 Día por día']]

function DuenioPorPartes({ duenio, alCambiar }) {
  const [parte, setParte] = useState(null)
  useAtras(!!parte, () => setParte(null))
  useArriba(parte)
  const { saldo } = duenio
  const varios = duenio.autos.length > 1

  if (parte) {
    return (
      <section className="mis-cuentas fija">
        <h1>{PARTES_DUENIO.find(([id]) => id === parte)[1]}</h1>
        {duenio.autos.map((a) => (
          <div key={a.id} className="auto-duenio">
            {varios && <h2>{a.chofer.nombre}</h2>}
            {parte === 'recaudacion' && <Recaudacion auto={a} />}
            {parte === 'gastos' && <GastosDelAuto auto={a} alCambiar={alCambiar} />}
            {parte === 'cobros' && <CobrosDelAuto auto={a} alCambiar={alCambiar} />}
            {parte === 'dias' && [...a.cuenta.dias].reverse()
              .map((d) => <DiaDuenio key={d.dia} d={d} auto={a} comoDuenio alCambiar={alCambiar} />)}
          </div>
        ))}
      </section>
    )
  }
  return (
    <section className="mis-cuentas fija">
      <h1>{duenio.nombre}</h1>
      <div className={'saldo-grande' + colorSaldoDuenio(saldo, true)}>
        <span>{textoSaldoDuenio(saldo, false, true)}</span>
        {Math.abs(saldo) >= 0.005 && <strong>{dinero(Math.abs(saldo))}</strong>}
      </div>
      {duenio.autos.map((a) => (varios || a.otros.length > 0) && (
        <div key={a.id} className="titulo-auto-duenio">
          <span>
            <strong>{a.chofer.nombre}</strong>
            {a.otros.length > 0 && <small className="ayuda"> · con {a.otros.join(' y ')}</small>}
          </span>
          {varios && <SaldoFila saldo={a.cuenta.saldo} vos />}
        </div>
      ))}
      <ul className="lista partes-ficha">
        {PARTES_DUENIO.map(([id, texto]) => (
          <li key={id}>
            <button type="button" className="fila" onClick={() => setParte(id)}>
              <span><strong>{texto}</strong></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Los días con viajes, por mes (el más nuevo arriba), con lo que le toca.
function Recaudacion({ auto }) {
  const meses = []
  for (const d of [...auto.cuenta.dias].reverse()) {
    if (!d.viajes) continue
    const clave = d.dia.slice(0, 7)
    if (meses.at(-1)?.clave !== clave) meses.push({ clave, dias: [] })
    meses.at(-1).dias.push(d)
  }
  if (!meses.length) return <p className="ayuda sin-margen">Todavía no hay viajes.</p>
  return meses.map((m) => {
    const [anio, mes] = m.clave.split('-').map(Number)
    const viajes = m.dias.reduce((s, d) => s + d.viajes, 0)
    return (
      <div key={m.clave} className="mes-cuentas">
        <h3>{MESES[mes - 1]} {anio}</h3>
        <p className="ayuda sin-margen">{viajes === 1 ? '1 viaje' : `${viajes} viajes`} · Te toca {dinero(m.dias.reduce((s, d) => s + d.leToca, 0))}</p>
        <dl className="filas-cuentas">
          {m.dias.map((d) => (
            <div key={d.dia}>
              <dt>{fechaCorta(new Date(d.dia + 'T12:00'))} · {d.viajes === 1 ? '1 viaje' : `${d.viajes} viajes`}</dt>
              <dd>{dinero(d.leToca)}</dd>
            </div>
          ))}
        </dl>
      </div>
    )
  })
}

// Los próximos (programados y con día que no llegó), los gastos ya anotados (el más nuevo arriba) y la nafta del chofer.
function GastosDelAuto({ auto, alCambiar }) {
  const [anotando, setAnotando] = useState(false)
  const dias = [...auto.cuenta.dias].reverse()
  const gastos = dias.flatMap((d) => [...d.gastos].reverse())
  const cargas = dias.flatMap((d) => [...d.cargas].reverse().map((n) => ({ ...n, dia: d.dia })))
  return (
    <>
      {anotando
        ? <NuevoGasto auto={auto} comoDuenio alCerrar={() => setAnotando(false)} alGuardar={() => { setAnotando(false); alCambiar() }} />
        : <button type="button" className="boton secundario" onClick={() => setAnotando(true)}>🔧 Nuevo gasto</button>}
      <Proximos auto={auto} comoDuenio alCambiar={alCambiar} />
      {gastos.map((g) => <Gasto key={g.id} g={g} auto={auto} comoDuenio alBorrar={alCambiar} conDia />)}
      {!gastos.length && !auto.fijos.length && !auto.cuenta.proximos.length && <p className="ayuda sin-margen">Sin gastos.</p>}
      {cargas.length > 0 && (
        <>
          <h3>⛽ Nafta</h3>
          {cargas.map((n) => <CargaNafta key={n.id} n={n} conDia />)}
        </>
      )}
    </>
  )
}

// Lo que fue cobrando (el más nuevo arriba). El saldo inicial no es un cobro: queda en el día por día.
function CobrosDelAuto({ auto, alCambiar }) {
  const [anotando, setAnotando] = useState(false)
  const movimientos = [...auto.cuenta.dias].reverse().flatMap((d) => [...d.movimientos].reverse()).filter((m) => m.tipo !== 'fijar')
  return (
    <>
      {anotando
        ? <NuevoMovimiento auto={auto} comoDuenio alCerrar={() => setAnotando(false)} alGuardar={() => { setAnotando(false); alCambiar() }} />
        : <button type="button" className="boton secundario" onClick={() => setAnotando(true)}>💵 Nuevo cobro</button>}
      {movimientos.map((m) => <Movimiento key={m.id} m={m} auto={auto} comoDuenio alBorrar={alCambiar} conDia />)}
      {!movimientos.length && <p className="ayuda sin-margen">Sin cobros.</p>}
    </>
  )
}

function DiaDuenio({ d, auto, comoDuenio, alCambiar }) {
  return (
    <details className="dia-cuentas">
      <summary>
        <span>
          <strong>{fechaCorta(new Date(d.dia + 'T12:00'))}</strong>
          {d.viajes > 0 && (d.viajes === 1 ? ' · 1 viaje' : ` · ${d.viajes} viajes`)}
          {d.movimientos.length > 0 && ' · 💵'}
          {d.gastos.length > 0 && ' · 🔧'}
          {d.cargas.length > 0 && ' · ⛽'}
        </span>
        <span>{dinero(d.saldo)}</span>
      </summary>
      {/* Textos cortos (31/12/2026); "Le toca" solo si hubo algo que repartir. */}
      <dl className="filas-cuentas">
        {(d.viajes > 0 || Math.abs(d.leToca) >= 0.005) && (
          <div><dt>{comoDuenio ? 'Te toca' : 'Le toca'}</dt><dd>{dinero(d.leToca)}</dd></div>
        )}
        {d.gasto > 0 && (
          <div><dt>{auto.otros.length > 0 ? (comoDuenio ? 'Tu parte de gastos' : 'Su parte de gastos') : 'Gastos'}</dt><dd>{dinero(d.gasto)}</dd></div>
        )}
        {d.descuento > 0 && <div><dt>Pagó la remisería</dt><dd>−{dinero(d.descuento)}</dd></div>}
        {d.cobro > 0 && <div><dt>{comoDuenio ? 'Cobraste' : 'Cobró'}</dt><dd>{dinero(d.cobro)}</dd></div>}
        <div><dt>{textoSaldoDuenio(d.saldo, false, comoDuenio)}</dt><dd>{dinero(Math.abs(d.saldo))}</dd></div>
      </dl>
      {d.cargas.map((n) => <CargaNafta key={'n' + n.id} n={n} />)}
      {d.gastos.map((g) => <Gasto key={'g' + g.id} g={g} auto={auto} comoDuenio={comoDuenio} alBorrar={alCambiar} />)}
      {d.movimientos.map((m) => <Movimiento key={m.id} m={m} auto={auto} comoDuenio={comoDuenio} alBorrar={alCambiar} />)}
    </details>
  )
}

function Movimiento({ m, auto, comoDuenio, alBorrar, conDia = false }) {
  const [borrando, setBorrando] = useState(false)
  async function borrar() {
    const aviso = m.tipo === 'pago_chofer' && !auto.directo ? ' También se borra el descuento que se le hizo al chofer.' : ''
    if (!window.confirm('¿Borrar este movimiento?' + aviso)) return
    setBorrando(true)
    const { error } = comoDuenio
      ? await supabase.rpc('duenio_borrar', { p_que: 'pago', p_id: m.id })
      : await supabase.rpc('borrar_movimiento_duenio', { p_id: m.id })
    setBorrando(false)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else alBorrar()
  }
  const texto = m.tipo === 'fijar' ? `Saldo inicial: ${dinero(m.monto)}`
    : m.tipo === 'pago_chofer' ? `${comoDuenio ? 'Te' : 'Le'} pagó ${auto.chofer.nombre}: ${dinero(m.monto)}`
    : comoDuenio ? `Cobraste ${dinero(m.monto)}` : `Se le dio ${dinero(m.monto)}`
  return (
    <div className="ajuste-cuentas">
      <span>💵 {conDia && <strong>{fechaCorta(new Date(m.fecha + 'T12:00'))} · </strong>}{texto}{m.motivo && m.motivo !== 'Saldo inicial' ? ` — ${m.motivo}` : ''}<Anoto quien={m.anoto} vos={comoDuenio && m.mio} /></span>
      {(!comoDuenio || m.mio) && <button type="button" className="boton-chico" disabled={borrando} onClick={borrar}>Borrar</button>}
    </div>
  )
}

// "💵 Anotar un pago" y "🔧 Anotar un gasto" de cada auto: uno solo abierto a la vez.
function AnotarEnAuto({ auto, comoDuenio, alGuardar }) {
  const [abierto, setAbierto] = useState(null) // null | 'pago' | 'gasto'
  const listo = () => { setAbierto(null); alGuardar() }
  if (abierto === 'pago') return <NuevoMovimiento auto={auto} comoDuenio={comoDuenio} alCerrar={() => setAbierto(null)} alGuardar={listo} />
  if (abierto === 'gasto') return <NuevoGasto auto={auto} comoDuenio={comoDuenio} alCerrar={() => setAbierto(null)} alGuardar={listo} />
  return (
    <div className="dos-columnas">
      <button type="button" className="boton secundario" onClick={() => setAbierto('pago')}>{comoDuenio ? '💵 Cobré' : '💵 Pago'}</button>
      <button type="button" className="boton secundario" onClick={() => setAbierto('gasto')}>🔧 Gasto</button>
    </div>
  )
}

// El dueño (comoDuenio) anota solo lo que cobró: "Se le dio plata", o "Le pagó" el chofer si le paga directo (SQL 082).
function NuevoMovimiento({ auto, comoDuenio, alCerrar, alGuardar }) {
  const [tipo, setTipo] = useState(auto.directo ? 'pago_chofer' : 'pago')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal())
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  // Si el chofer le paga directo al dueño, lo único que se anota es lo que le pagó (no se le descuenta nada al chofer: SQL 075).
  const tipos = auto.directo
    ? { pago_chofer: `Le pagó ${auto.chofer.nombre}`, fijar: 'Saldo inicial: lo que le faltaba cobrar ese día' }
    : {
      pago: 'Se le dio plata',
      pago_chofer: `Se la pagó ${auto.chofer.nombre} directo (también se le descuenta de lo que debe)`,
      fijar: 'Saldo inicial: lo que le faltaba cobrar ese día',
    }
  async function guardar(e) {
    e.preventDefault()
    setError('')
    const importe = leerImporte(monto)
    if (importe === null || (tipo !== 'fijar' && importe === 0)) return setError('Escribí el monto.')
    if (!fecha) return setError('Elegí el día.')
    setGuardando(true)
    const { error } = comoDuenio
      ? await supabase.rpc('duenio_anotar_pago', { p_auto: auto.id, p_monto: importe, p_fecha: fecha, p_motivo: motivo.trim() || null })
      : await supabase.rpc('registrar_movimiento_duenio', {
        p_duenio: auto.id, p_tipo: tipo, p_monto: importe, p_fecha: fecha, p_motivo: motivo.trim() || null,
      })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    alGuardar()
  }
  return (
    <form className="nuevo-ajuste" onSubmit={guardar}>
      {comoDuenio ? <strong>💵 {auto.directo ? `Te pagó ${auto.chofer.nombre}` : 'Cobraste'}</strong> : (
        <label>
          Qué pasó
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {Object.entries(tipos).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
      )}
      <label>Monto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" /></label>
      <label>
        Día<input type="date" value={fecha} max={comoDuenio ? fechaLocal() : undefined} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <label>Nota<input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ej: transferencia" /></label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={alCerrar}>Cancelar</button>
        <button className="boton verde" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}

// Un gasto del auto (seguro, arreglos…; SQL 076, 18/12/2026): se reparte en partes iguales entre los dueños del auto.
// conDia: con la fecha adelante (fuera del día por día). futuro: en "Próximos", todavía no pasó.
function Gasto({ g, auto, comoDuenio, alBorrar, conDia = false, futuro = false }) {
  const [borrando, setBorrando] = useState(false)
  async function borrar() {
    if (!window.confirm(`¿Borrar el gasto "${g.motivo}"?`)) return
    setBorrando(true)
    const { error } = comoDuenio
      ? await supabase.rpc('duenio_borrar', { p_que: 'gasto', p_id: g.id })
      : await supabase.from('gastos_auto').delete().eq('id', g.id)
    setBorrando(false)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else alBorrar()
  }
  return (
    <div className="ajuste-cuentas">
      <span>
        🔧 {conDia && <strong>{fechaCorta(new Date(g.fecha + 'T12:00'))} · </strong>}{g.motivo}: {dinero(g.monto)}
        {auto.otros.length > 0 && (g.duenio_id ? ` (solo ${comoDuenio ? 'vos' : auto.duenio})` : ` (entre los ${auto.otros.length + 1})`)}
        {g.descuenta && (futuro ? ' · lo va a pagar la remisería' : ' · pagó la remisería')}
        <Anoto quien={g.anoto} vos={comoDuenio && g.mio} />
      </span>
      {(!comoDuenio || g.mio) && <button type="button" className="boton-chico" disabled={borrando} onClick={borrar}>Borrar</button>}
    </div>
  )
}

// "Próximos" de cada auto (SQL 087, 23/12/2026): los gastos programados que se repiten y los gastos con un día que todavía no llegó.
// No cuentan en el saldo hasta ese día.
function Proximos({ auto, comoDuenio, alCambiar }) {
  const { proximos } = auto.cuenta
  if (!auto.fijos.length && !proximos.length) return null
  return (
    <div className="por-vencer">
      <strong>Próximos</strong>
      {auto.fijos.map((f) => <GastoFijo key={'f' + f.id} f={f} auto={auto} comoDuenio={comoDuenio} alCambiar={alCambiar} />)}
      {proximos.map((g) => <Gasto key={'g' + g.id} g={g} auto={auto} comoDuenio={comoDuenio} alBorrar={alCambiar} conDia futuro />)}
    </div>
  )
}

const UNIDADES = { dia: ['día', 'días'], semana: ['semana', 'semanas'], mes: ['mes', 'meses'] }
function textoCada(cada, unidad, desde) {
  if (Number(cada) === 1) {
    return unidad === 'dia' ? 'todos los días' : unidad === 'semana' ? 'todas las semanas' : `todos los meses el ${Number(desde.slice(8))}`
  }
  return `cada ${cada} ${UNIDADES[unidad][1]}`
}

// Un gasto programado: cada cuánto, el próximo y hasta cuándo. Se le cambia el monto (los que vienen) o se borra (los que ya se
// anotaron quedan).
function GastoFijo({ f, auto, comoDuenio, alCambiar }) {
  const [editando, setEditando] = useState(false)
  const [monto, setMonto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const puede = !comoDuenio || f.mio

  async function cambiar(nuevo) {
    setError('')
    setOcupado(true)
    const { error } = await supabase.rpc('cambiar_gasto_fijo', nuevo === null ? { p_id: f.id } : { p_id: f.id, p_monto: nuevo })
    setOcupado(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    setEditando(false)
    alCambiar()
  }
  function borrar() {
    if (window.confirm(`¿Borrar el gasto programado "${f.motivo}"? Los que ya se anotaron quedan.`)) cambiar(null)
  }
  function guardar(e) {
    e.preventDefault()
    const importe = leerImporte(monto)
    if (!importe) return setError('Escribí el monto.')
    cambiar(importe)
  }
  return (
    <div className="ajuste-cuentas gasto-fijo">
      <span>
        🔁 {f.motivo}: {dinero(f.monto)}
        {auto.otros.length > 0 && (f.duenio_id ? ` (solo ${comoDuenio ? 'vos' : auto.duenio})` : ` (entre los ${auto.otros.length + 1})`)}
        {f.descuenta && ' · lo va a pagar la remisería'}
        <br />
        <small>
          {textoCada(f.cada, f.unidad, f.desde)} · próximo: {fechaCorta(new Date(f.proxima + 'T12:00'))}
          {f.hasta && ` · hasta el ${fechaCorta(new Date(f.hasta + 'T12:00'))}`}
        </small>
        <Anoto quien={f.anoto} vos={comoDuenio && f.mio} />
      </span>
      {puede && !editando && (
        <span className="botones-gasto-fijo">
          <button type="button" className="boton-chico" onClick={() => { setMonto(''); setEditando(true) }}>Cambiar monto</button>
          <button type="button" className="boton-chico" disabled={ocupado} onClick={borrar}>Borrar</button>
        </span>
      )}
      {editando && (
        <form className="cambiar-monto" onSubmit={guardar}>
          <input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder={String(Number(f.monto))} autoFocus />
          <button type="button" className="boton-chico" onClick={() => setEditando(false)}>Cancelar</button>
          <button className="boton-chico" disabled={ocupado}>Guardar</button>
        </form>
      )}
      {error && <p className="aviso error sin-margen">{error}</p>}
    </div>
  )
}

// Quién lo anotó, si fue un dueño desde su usuario (SQL 082).
function Anoto({ quien, vos }) {
  if (vos) return <small className="ayuda"> · anotaste vos</small>
  return quien ? <small className="ayuda"> · anotó {quien}</small> : null
}

// Una carga de nafta del chofer, con su ticket (18/12/2026: el dueño ve los tickets de su auto).
function CargaNafta({ n, conDia = false }) {
  const esFoto = /\.(jpe?g|png|webp|gif|heic)$/i.test(n.ticket)
  return (
    <div className="ajuste-cuentas carga-nafta">
      <span>⛽ {conDia && <strong>{fechaCorta(new Date(n.dia + 'T12:00'))} · </strong>}Nafta:{' '}<strong>{dinero(n.monto)}</strong>{n.nota ? ` — ${n.nota}` : ''}</span>
      <BotonAdjunto adjunto={{ tipo: esFoto ? 'foto' : 'archivo', ruta: n.ticket, nombre: 'Ver ticket' }} />
    </div>
  )
}

// La cuenta que manda la base al dueño (cuenta_de_duenio, SQL 079) → lo mismo que arma la pestaña Dueños para cada uno.
export function armarCuentaDeDuenio(datos) {
  const autos = datos.autos.map((a) => {
    const c = armarCuentas({ viajes: a.viajes, cargas: a.cargas, parte_duenio: a.parte_duenio, duenio_directo: a.duenio_directo })
    return {
      id: a.id, duenio: datos.nombre, chofer: { id: a.chofer_id, nombre: a.chofer }, conDuenio: c.conDuenio, directo: c.directo,
      otros: a.otros, cuenta: cuentaDelDuenio(c.dias, a.otros.length + 1, a.movimientos, a.gastos), fijos: a.fijos ?? [],
    }
  }).sort((a, b) => a.directo - b.directo || a.chofer.nombre.localeCompare(b.chofer.nombre))
  return { nombre: datos.nombre, autos, saldo: redondo(autos.reduce((s, a) => s + a.cuenta.saldo, 0)) }
}

function NuevoGasto({ auto, comoDuenio, alCerrar, alGuardar }) {
  const [motivo, setMotivo] = useState('')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal())
  const [soloEl, setSoloEl] = useState(false) // de todos los dueños del auto o solo de este (SQL 078, 18/12/2026)
  // SQL 087 (23/12/2026): quién lo pagó (el dueño: le suma; la remisería: le descuenta), y si se repite.
  // Desde el 29/12/2026 gestión arranca con "La remisería" (el seguro y casi todo lo paga la remisería: le resta); el dueño que
  // anota su gasto, con "Yo".
  const [descuenta, setDescuenta] = useState(!comoDuenio)
  const [repite, setRepite] = useState(false)
  const [cada, setCada] = useState('1')
  const [unidad, setUnidad] = useState('mes')
  const [hasta, setHasta] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!motivo.trim()) return setError('Escribí de qué es el gasto.')
    const importe = leerImporte(monto)
    if (!importe) return setError('Escribí el monto.')
    if (!fecha) return setError('Elegí el día.')
    const veces = Number(cada)
    if (repite && (!Number.isInteger(veces) || veces < 1)) return setError('Elegí cada cuánto se repite.')
    if (repite && fecha < fechaLocal()) return setError('El primer día tiene que ser hoy o más adelante.')
    if (repite && hasta && hasta < fecha) return setError('El último día no puede ser antes del primero.')
    setGuardando(true)
    const { error } = repite
      ? await supabase.rpc('programar_gasto', {
        p_auto: auto.id, p_monto: importe, p_motivo: motivo.trim(), p_descuenta: descuenta, p_solo: soloEl, p_desde: fecha,
        p_cada: veces, p_unidad: unidad, p_hasta: hasta || null,
      })
      : comoDuenio
        ? await supabase.rpc('duenio_anotar_gasto', {
          p_auto: auto.id, p_monto: importe, p_fecha: fecha, p_motivo: motivo.trim(), p_solo_yo: soloEl, p_descuenta: descuenta,
        })
        : await supabase.from('gastos_auto').insert({
          chofer_id: auto.chofer.id, duenio_id: soloEl ? auto.id : null, fecha, monto: importe, motivo: motivo.trim(), descuenta,
        })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    alGuardar()
  }
  return (
    <form className="nuevo-ajuste" onSubmit={guardar}>
      <label>De qué es<input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ej: seguro" /></label>
      <label>Monto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" /></label>
      {auto.otros.length > 0 && (
        <label>
          Para
          <select value={soloEl ? 'solo' : 'todos'} onChange={(e) => setSoloEl(e.target.value === 'solo')}>
            <option value="todos">Los {auto.otros.length + 1}</option>
            <option value="solo">{comoDuenio ? 'Solo yo' : `Solo ${auto.duenio}`}</option>
          </select>
        </label>
      )}
      <label>
        Lo pagó
        <select value={descuenta ? 'remiseria' : 'duenio'} onChange={(e) => setDescuenta(e.target.value === 'remiseria')}>
          <option value="duenio">{comoDuenio ? 'Yo' : auto.otros.length > 0 && !soloEl ? 'Los dueños' : auto.duenio}</option>
          <option value="remiseria">La remisería</option>
        </select>
      </label>
      <label>{repite ? 'Primer día' : 'Día'}<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label className="casilla">
        <input type="checkbox" checked={repite} onChange={(e) => setRepite(e.target.checked)} />
        🔁 Se repite
      </label>
      {repite && (
        <>
          <div className="cada-cuanto">
            <label>Cada<input type="number" inputMode="numeric" min="1" max="365" value={cada} onChange={(e) => setCada(e.target.value)} /></label>
            <label>
              &nbsp;
              <select value={unidad} onChange={(e) => setUnidad(e.target.value)}>
                {Object.entries(UNIDADES).map(([k, [uno, varios]]) => <option key={k} value={k}>{Number(cada) === 1 ? uno : varios}</option>)}
              </select>
            </label>
          </div>
          <label>Hasta<input type="date" value={hasta} min={fecha} onChange={(e) => setHasta(e.target.value)} /></label>
        </>
      )}
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={alCerrar}>Cancelar</button>
        <button className="boton verde" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}
