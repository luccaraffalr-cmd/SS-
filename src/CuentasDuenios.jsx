import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { textoError } from './estados.js'
import { dinero, fechaCorta, fechaLocal, leerImporte } from './viajes.js'
import { armarCuentas, cuentaDelDuenio } from './cuentas.js'

// "Cuentas → Dueños" (solo admin, 17/12/2026, SQL 073): la cuenta de cada dueño de un auto que maneja otro, cuando lo del dueño
// pasa por la remisería (el chofer se lo entrega y la remisería se lo va dando a cada dueño cuando lo necesita).
// Lo del dueño de cada día (su % de la ganancia + los peajes) se reparte en partes iguales entre los dueños, el día del viaje.
// Saldo positivo = le falta cobrar (en rojo, como todo lo que la remisería debe).
export default function CuentasDuenios() {
  const [autos, setAutos] = useState(null) // [{ chofer, cuentas, duenios: [{ id, nombre, cuenta }] }]
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null) // { choferId, duenioId }

  async function cargar() {
    const [d, m] = await Promise.all([
      supabase.from('duenios_auto').select('id, nombre, chofer_id, perfiles(nombre)').order('id'),
      supabase.from('movimientos_duenio').select('id, duenio_id, fecha, tipo, monto, motivo, creado_en').order('fecha').order('id'),
    ])
    const err = d.error || m.error
    if (err) return setError('No se pudieron cargar las cuentas: ' + textoError(err))
    const porChofer = new Map()
    for (const x of d.data) {
      if (!porChofer.has(x.chofer_id)) porChofer.set(x.chofer_id, { chofer: { id: x.chofer_id, nombre: x.perfiles?.nombre ?? '?' }, duenios: [] })
      porChofer.get(x.chofer_id).duenios.push(x)
    }
    const lista = []
    for (const auto of porChofer.values()) {
      const { data, error } = await supabase.rpc('cuentas_chofer', { p_chofer: auto.chofer.id })
      if (error) return setError('No se pudieron cargar las cuentas: ' + textoError(error))
      const cuentas = armarCuentas(data)
      const n = auto.duenios.length
      lista.push({
        ...auto, cuentas,
        duenios: auto.duenios.map((x) => ({
          id: x.id, nombre: x.nombre,
          cuenta: cuentaDelDuenio(cuentas.dias, n, m.data.filter((mv) => mv.duenio_id === x.id)),
        })),
      })
    }
    setError('')
    setAutos(lista.sort((a, b) => a.chofer.nombre.localeCompare(b.chofer.nombre)))
  }
  useEffect(() => { cargar() }, [])
  useAtras(!!abierto, () => setAbierto(null))
  useArriba(abierto?.duenioId)

  const auto = abierto && autos?.find((a) => a.chofer.id === abierto.choferId)
  const duenio = auto?.duenios.find((x) => x.id === abierto.duenioId)
  if (duenio) return <main className="pantalla"><Duenio auto={auto} duenio={duenio} alCambiar={cargar} /></main>

  // En pesos enteros: al dividir en tres quedan centavos sueltos (3 × 2.066,67 = 6.200,01).
  const total = Math.round((autos ?? []).flatMap((a) => a.duenios).reduce((s, x) => s + x.cuenta.saldo, 0))
  return (
    <main className="pantalla">
      <h1>Dueños de los autos</h1>
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!autos && !error && <p>Cargando…</p>}
      {autos?.length === 0 && (
        <p className="ayuda">
          No hay dueños cargados.
        </p>
      )}
      {autos?.length > 0 && (
        <div className={'saldo-grande' + (total > 0.005 ? ' rojo' : '')}>
          <span>{total < -0.005 ? 'Cobraron de más' : 'Les falta cobrar'}</span>
          <strong>{dinero(Math.abs(total))}</strong>
        </div>
      )}
      {autos?.map((a) => (
        <section key={a.chofer.id}>
          <h2>Auto que maneja {a.chofer.nombre}</h2>
          {(!a.cuentas.conDuenio || a.cuentas.directo) && (
            <p className="aviso error">
              {a.cuentas.conDuenio
                ? 'Este chofer le paga directo al dueño: lo del dueño no pasa por la remisería.'
                : 'Este chofer no tiene cargada la parte del dueño del auto (en su ficha), así que no se les anota nada.'}
            </p>
          )}
          <ul className="lista">
            {a.duenios.map((x) => (
              <li key={x.id}>
                <button className="fila" onClick={() => setAbierto({ choferId: a.chofer.id, duenioId: x.id })}>
                  <span><strong>{x.nombre}</strong></span>
                  <SaldoFila saldo={x.cuenta.saldo} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}

const textoSaldoDuenio = (saldo) => (Math.abs(saldo) < 0.005 ? 'Está al día' : saldo > 0 ? 'Le falta cobrar' : 'Cobró de más')

function SaldoFila({ saldo }) {
  return (
    <span className={'saldo-fila' + (saldo > 0.005 ? ' rojo' : saldo < -0.005 ? ' verde' : '')}>
      <small>{textoSaldoDuenio(saldo)}</small>
      {Math.abs(saldo) > 0.005 && <strong>{dinero(Math.abs(saldo))}</strong>}
    </span>
  )
}

function Duenio({ auto, duenio, alCambiar }) {
  const { cuenta } = duenio
  const n = auto.duenios.length
  const p = auto.cuentas.parteDuenio
  const saldo = cuenta.saldo
  return (
    <section className="mis-cuentas fija">
      <h1>{duenio.nombre}</h1>
      <div className={'saldo-grande' + (saldo > 0.005 ? ' rojo' : saldo < -0.005 ? ' verde' : '')}>
        <span>{textoSaldoDuenio(saldo)}</span>
        {Math.abs(saldo) >= 0.005 && <strong>{dinero(Math.abs(saldo))}</strong>}
      </div>
      <p className="ayuda sin-margen">
        Dueño del auto que maneja {auto.chofer.nombre}
        {n > 1 ? `, con ${auto.duenios.filter((x) => x.id !== duenio.id).map((x) => x.nombre).join(' y ')}` : ''}.
      </p>
      <NuevoMovimiento duenio={duenio} chofer={auto.chofer} alGuardar={alCambiar} />
      {cuenta.dias.length === 0 && <p className="ayuda sin-margen">Todavía no hay nada anotado.</p>}
      {[...cuenta.dias].reverse().map((d) => <DiaDuenio key={d.dia} d={d} alCambiar={alCambiar} />)}
    </section>
  )
}

function DiaDuenio({ d, alCambiar }) {
  return (
    <details className="dia-cuentas">
      <summary>
        <span>
          <strong>{fechaCorta(new Date(d.dia + 'T12:00'))}</strong>
          {d.viajes > 0 && (d.viajes === 1 ? ' · 1 viaje' : ` · ${d.viajes} viajes`)}
          {d.movimientos.length > 0 && ' · 💵'}
        </span>
        <span>{dinero(d.saldo)}</span>
      </summary>
      <dl className="filas-cuentas">
        <div><dt>Le toca de ese día</dt><dd>{dinero(d.leToca)}</dd></div>
        {d.cobro > 0 && <div><dt>Cobró</dt><dd>{dinero(d.cobro)}</dd></div>}
        <div><dt>Le falta cobrar al terminar el día</dt><dd>{dinero(d.saldo)}</dd></div>
      </dl>
      {d.movimientos.map((m) => <Movimiento key={m.id} m={m} alBorrar={alCambiar} />)}
    </details>
  )
}

function Movimiento({ m, alBorrar }) {
  const [borrando, setBorrando] = useState(false)
  async function borrar() {
    const aviso = m.tipo === 'pago_chofer' ? ' También se borra el descuento que se le hizo al chofer.' : ''
    if (!window.confirm('¿Borrar este movimiento?' + aviso)) return
    setBorrando(true)
    const { error } = await supabase.rpc('borrar_movimiento_duenio', { p_id: m.id })
    setBorrando(false)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else alBorrar()
  }
  const texto = m.tipo === 'fijar' ? `Le faltaba cobrar ${dinero(m.monto)} al empezar el día`
    : m.tipo === 'pago_chofer' ? `Se lo pagó el chofer directo: ${dinero(m.monto)}`
    : `Se le dio ${dinero(m.monto)}`
  return (
    <div className="ajuste-cuentas">
      <span>💵 {texto}{m.motivo ? ` — ${m.motivo}` : ''}</span>
      <button type="button" className="boton-chico" disabled={borrando} onClick={borrar}>Borrar</button>
    </div>
  )
}

function NuevoMovimiento({ duenio, chofer, alGuardar }) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('pago')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal())
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  if (!abierto) {
    return <button type="button" className="boton secundario" onClick={() => { setError(''); setAbierto(true) }}>💵 Anotar un pago</button>
  }
  const tipos = {
    pago: 'Se le dio plata',
    pago_chofer: `Se la pagó ${chofer.nombre} directo (también se le descuenta de lo que debe)`,
    fijar: 'Saldo inicial: lo que le faltaba cobrar ese día',
  }
  async function guardar(e) {
    e.preventDefault()
    setError('')
    const importe = leerImporte(monto)
    if (importe === null || (tipo !== 'fijar' && importe === 0)) return setError('Escribí el monto.')
    if (!fecha) return setError('Elegí el día.')
    setGuardando(true)
    const { error } = await supabase.rpc('registrar_movimiento_duenio', {
      p_duenio: duenio.id, p_tipo: tipo, p_monto: importe, p_fecha: fecha, p_motivo: motivo.trim() || null,
    })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    setAbierto(false)
    setMonto('')
    setMotivo('')
    alGuardar()
  }
  return (
    <form className="nuevo-ajuste" onSubmit={guardar}>
      <label>
        Qué pasó
        <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {Object.entries(tipos).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      <label>Monto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" /></label>
      <label>
        Día<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <label>Motivo (si hace falta)<input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ej: transferencia" /></label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
        <button className="boton verde" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}
