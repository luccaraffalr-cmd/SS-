import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { textoError } from './estados.js'
import { normalizar } from './clientes.js'
import { MESES, dinero, fechaCorta, fechaLocal, leerImporte } from './viajes.js'
import { armarCuentaCliente, textoDeuda } from './cuentasClientes.js'

const TIPOS = { empresa: 'Empresa', cliente: 'Cliente' }
const VACIA = { nombre: '', tipo: 'empresa', telefono: '', activo: true }
const mediodia = (dia) => new Date(dia + 'T12:00')
// "15/12": el último día que entra en el saldo inicial (el anterior al que arranca la app).
function cierre(desde) {
  const d = mediodia(desde)
  d.setDate(d.getDate() - 1)
  return `${d.getDate()}/${d.getMonth() + 1}`
}

// Cuentas corrientes de clientes y empresas (solo admin). Desde el 15/12/2026 (SQL 066) llevan el saldo: lo que debía cada uno al
// terminar el 15/12, más sus viajes a cuenta, menos lo que pagó. onVerViaje(id): abre ese viaje en "Viajes".
export default function CuentasCorrientes({ onVerViaje }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [abierta, setAbierta] = useState(null) // null = lista; 'nueva'; id = una cuenta
  const [texto, setTexto] = useState('')

  async function cargar() {
    const { data, error } = await supabase.rpc('cuentas_clientes')
    if (error) return setError('No se pudieron cargar las cuentas: ' + textoError(error))
    setError('')
    setDatos(data)
  }
  useEffect(() => { cargar() }, [])
  const volver = () => { setAbierta(null); cargar() }
  useAtras(!!abierta, volver)
  useArriba(abierta)

  if (abierta === 'nueva') {
    return (
      <main className="pantalla">
        <h1>Nueva cuenta corriente</h1>
        <FormCuenta cuenta={VACIA} onListo={volver} />
      </main>
    )
  }
  const cuenta = datos?.cuentas.find((c) => c.id === abierta)
  if (cuenta) return <FichaCuenta key={cuenta.id} cuenta={cuenta} onCambio={cargar} onVerViaje={onVerViaje} />

  const buscado = normalizar(texto)
  const lista = datos?.cuentas.filter((c) => !buscado || normalizar(c.nombre).includes(buscado))
  const deudores = datos?.cuentas.filter((c) => c.saldo > 0.005) ?? []

  return (
    <main className="pantalla">
      <h1>Cuentas corrientes</h1>
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!datos && !error && <p>Cargando…</p>}
      {datos && (
        <>
          <div className={'saldo-grande' + (deudores.length ? ' debe' : '')}>
            <span>{deudores.length ? `Te deben entre ${deudores.length === 1 ? '1 cuenta' : `${deudores.length} cuentas`}` : 'Nadie te debe nada'}</span>
            {deudores.length > 0 && <strong>{dinero(deudores.reduce((s, c) => s + c.saldo, 0))}</strong>}
          </div>
          <SinLinkear datos={datos} onCambio={cargar} onVerViaje={onVerViaje} />
          <button className="boton separada" onClick={() => setAbierta('nueva')}>+ Nueva cuenta</button>
          {datos.cuentas.length > 8 && (
            <input className="buscador-clientes separada" type="search" value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder="🔍 Buscar una cuenta" autoComplete="off" />
          )}
          {datos.cuentas.length === 0 && <p className="ayuda">Todavía no hay cuentas.</p>}
          {datos.cuentas.length > 0 && lista.length === 0 && <p className="ayuda">No hay ninguna cuenta así.</p>}
          <ul className="lista">
            {lista.map((c) => (
              <li key={c.id}>
                <button className={'fila' + (c.activo ? '' : ' inactivo')} onClick={() => setAbierta(c.id)}>
                  <span>
                    <strong>{c.nombre}</strong>
                    {!c.activo && <small>Desactivada</small>}
                    {c.activo && !c.con_inicial && <small>Falta cargar cuánto debía al {cierre(datos.desde)}</small>}
                  </span>
                  <span className={'saldo-fila' + (c.saldo > 0.005 ? ' debe' : c.saldo < -0.005 ? ' a-favor' : '')}>
                    <small>{textoDeuda(c.saldo)}</small>
                    {Math.abs(c.saldo) > 0.005 && <strong>{dinero(Math.abs(c.saldo))}</strong>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}

// Clientes que viajan a cuenta y todavía no tienen su cuenta linkeada. Se linkean una sola vez: de ahí en más, al chofer le
// aparece ya elegida al cobrar, y los viajes que cobró como "Otro" desde el arranque caen solos en la cuenta.
function SinLinkear({ datos, onCambio, onVerViaje }) {
  const [abierto, setAbierto] = useState(false)
  useAtras(abierto, () => setAbierto(false))
  const { sin_linkear: clientes, sin_cliente: sueltos, cuentas } = datos
  if (!clientes.length && !sueltos.length) return null
  const partes = [
    clientes.length && `${clientes.length} ${clientes.length === 1 ? 'cliente' : 'clientes'} sin su cuenta`,
    sueltos.length && `${sueltos.length} ${sueltos.length === 1 ? 'viaje' : 'viajes'} sin cliente`,
  ].filter(Boolean)
  return (
    <div className="separada">
      <button className="alerta-sin-chofer suave" onClick={() => setAbierto(!abierto)}>
        <strong>🔗 {partes.join(' y ')}</strong>
        <span className="detalle">{abierto ? 'Tocá para cerrar' : 'Viajan a cuenta corriente: tocá para linkearlos'}</span>
      </button>
      {abierto && (
        <div className="lista-sin-cargar">
          {sueltos.map((v) => (
            <div key={v.id} className="proximo">
              <strong className="viaje-titulo">{v.escrito || v.nombre || v.origen}</strong>
              <span className="ayuda sin-margen">
                {fechaCorta(mediodia(v.dia))} · {v.origen}{v.destino && <> → {v.destino}</>} · <strong>{dinero(v.total)}</strong>
              </span>
              <small>Este viaje no tiene un cliente guardado. Abrilo y elegile el cliente.</small>
              <button className="boton secundario" onClick={() => onVerViaje(v.id)}>Abrir el viaje</button>
            </div>
          ))}
          {clientes.map((c) => <Linkear key={c.id} cliente={c} cuentas={cuentas} onListo={onCambio} />)}
        </div>
      )}
    </div>
  )
}

function Linkear({ cliente, cuentas, onListo }) {
  const activas = cuentas.filter((c) => c.activo).sort((a, b) => a.nombre.localeCompare(b.nombre))
  const sugerida = activas.find((c) => c.id === cliente.sugerida_id)
    ?? activas.find((c) => normalizar(c.nombre) === normalizar(cliente.nombre))
  const [eleccion, setEleccion] = useState(sugerida ? String(sugerida.id) : 'nueva')
  const [nombre, setNombre] = useState(cliente.nombre)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function linkear() {
    setError('')
    if (eleccion === 'nueva' && !nombre.trim()) return setError('Escribí el nombre de la cuenta.')
    setGuardando(true)
    const { error } = await supabase.rpc('linkear_cuenta', {
      p_cliente: cliente.id, ...(eleccion === 'nueva' ? { p_nombre: nombre } : { p_cuenta: Number(eleccion) }),
    })
    if (!error) await onListo()
    setGuardando(false)
    if (error) setError(textoError(error))
  }

  return (
    <div className="proximo">
      <strong className="viaje-titulo">👤 {cliente.nombre}</strong>
      <span className="ayuda sin-margen">
        {cliente.cantidad === 1 ? '1 viaje' : `${cliente.cantidad} viajes`} a cuenta desde el 19/10
        {cliente.escritos?.length > 0 && <> · los choferes escribieron: {cliente.escritos.map((e) => `"${e}"`).join(', ')}</>}
        {cliente.sugerida_id && sugerida && <> · {cliente.sugerida_veces} {cliente.sugerida_veces === 1 ? 'vez' : 'veces'} eligieron {sugerida.nombre}</>}
      </span>
      <label>
        Su cuenta corriente
        <select value={eleccion} onChange={(e) => setEleccion(e.target.value)}>
          <option value="nueva">➕ Crearle una cuenta nueva</option>
          {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c === sugerida ? ' (sugerida)' : ''}</option>)}
        </select>
      </label>
      {eleccion === 'nueva' && (
        <label>Nombre de la cuenta<input value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
      )}
      {error && <p className="aviso error sin-margen">{error}</p>}
      <button className="boton verde" disabled={guardando} onClick={linkear}>
        {guardando ? 'Guardando…' : eleccion === 'nueva' ? 'Crear y linkear' : 'Linkear'}
      </button>
    </div>
  )
}

// Una cuenta: cuánto debe, registrar un pago y todo lo que fue sumando y restando, mes por mes.
function FichaCuenta({ cuenta, onCambio, onVerViaje }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(false)
  useAtras(editando, () => setEditando(false))

  async function cargar() {
    const { data, error } = await supabase.rpc('cuenta_cliente', { p_cuenta: cuenta.id })
    if (error) return setError('No se pudo cargar la cuenta: ' + textoError(error))
    setError('')
    setDatos({ ...data, ...armarCuentaCliente(data) })
  }
  useEffect(() => { cargar() }, [cuenta.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const recargar = () => { cargar(); onCambio() }

  async function borrar(m) {
    if (!window.confirm('¿Borrarlo? El saldo se vuelve a calcular sin esto.')) return
    const { error } = await supabase.from('movimientos_cuenta').delete().eq('id', m.id)
    if (error) window.alert('No se pudo borrar: ' + textoError(error))
    else recargar()
  }

  const inicial = datos?.filas.find((f) => f.tipo === 'inicial')
  const meses = []
  for (const f of [...(datos?.filas ?? [])].reverse()) {
    if (f.tipo === 'inicial') continue
    const clave = f.dia.slice(0, 7)
    if (meses.at(-1)?.clave !== clave) meses.push({ clave, filas: [] })
    meses.at(-1).filas.push(f)
  }

  return (
    <main className="pantalla">
      <h1>{cuenta.nombre}</h1>
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!datos && !error && <p>Cargando…</p>}
      {datos && (
        <section className="tarjeta mis-cuentas fija">
          <div className={'saldo-grande' + (datos.saldo > 0.005 ? ' debe' : datos.saldo < -0.005 ? ' a-favor' : '')}>
            <span>{textoDeuda(datos.saldo)}</span>
            {Math.abs(datos.saldo) > 0.005 && <strong>{dinero(Math.abs(datos.saldo))}</strong>}
          </div>
          {!inicial && <SaldoInicial cuentaId={cuenta.id} desde={datos.desde} alGuardar={recargar} />}
          <NuevoMovimiento key={datos.saldo} saldo={datos.saldo} cuentaId={cuenta.id} desde={datos.desde} alGuardar={recargar} />
          {meses.length === 0 && <p className="ayuda sin-margen">Todavía no tiene viajes ni pagos desde el {fechaCorta(mediodia(datos.desde))}.</p>}
          {meses.map((m) => {
            const [anio, mes] = m.clave.split('-').map(Number)
            const viajes = m.filas.filter((f) => f.tipo === 'viaje')
            const pagos = m.filas.filter((f) => f.tipo === 'pago')
            return (
              <div key={m.clave} className="mes-cuentas">
                <h3>{MESES[mes - 1]} {anio}</h3>
                <p className="ayuda sin-margen">
                  {viajes.length === 1 ? '1 viaje' : `${viajes.length} viajes`}: {dinero(viajes.reduce((s, f) => s + f.suma, 0))}
                  {' · '}Pagó {dinero(-pagos.reduce((s, f) => s + f.suma, 0))}
                </p>
                <ul className="movimientos-cuenta">
                  {m.filas.map((f) => (f.tipo === 'viaje'
                    ? <FilaViaje key={f.clave} v={f} onVer={() => onVerViaje(f.id)} />
                    : <FilaMovimiento key={f.clave} m={f} onBorrar={() => borrar(f)} />))}
                </ul>
              </div>
            )
          })}
          {inicial && (
            <ul className="movimientos-cuenta">
              <FilaMovimiento m={inicial} desde={datos.desde} onBorrar={() => borrar(inicial)} />
            </ul>
          )}
        </section>
      )}
      {datos && (
        <div className="tarjeta separada">
          <h2>Clientes con esta cuenta</h2>
          <p className="sin-margen">
            {datos.clientes.length ? datos.clientes.map((c) => c.nombre).join(', ') : 'Ninguno todavía.'}
          </p>
          <p className="ayuda sin-margen">Se cambia en la pestaña Clientes, en la ficha de cada uno.</p>
        </div>
      )}
      <div className="separada">
        {editando ? <FormCuenta cuenta={cuenta} onListo={() => { setEditando(false); onCambio() }} />
          : <button className="boton secundario" onClick={() => setEditando(true)}>✏️ Cambiar el nombre o los datos de la cuenta</button>}
      </div>
    </main>
  )
}

function FilaViaje({ v, onVer }) {
  return (
    <li>
      <div>
        <strong>{fechaCorta(mediodia(v.dia))}</strong> · 🚕 {v.cliente_nombre || v.origen}
        <small className="ayuda">
          {v.origen}{v.destino && <> → {v.destino}</>} · {v.chofer}
          {Number(v.demora) > 0 && ` · demora ${dinero(v.demora)}`}
          {Number(v.peaje) > 0 && ` · peaje ${dinero(v.peaje)}`}
          {/* Cobrado como "Otro": cayó acá por el cliente. Se ve lo que escribió el chofer, por si era de otro. */}
          {!v.elegida_id && v.escrito && ` · el chofer escribió "${v.escrito}"`}
        </small>
        <button type="button" className="boton-texto" onClick={onVer}>Ver el viaje #{v.id}</button>
      </div>
      <span className="monto-cuenta"><strong>{dinero(v.suma)}</strong><small>Saldo {dinero(v.saldo)}</small></span>
    </li>
  )
}

function FilaMovimiento({ m, desde, onBorrar }) {
  const titulo = m.tipo === 'inicial' ? `📌 ${m.suma < 0 ? 'Tenía a favor' : 'Debía'} al ${cierre(desde)}`
    : m.tipo === 'pago' ? '💵 Pagó' : '✏️ Corrección'
  return (
    <li className={m.tipo}>
      <div>
        {m.tipo !== 'inicial' && <><strong>{fechaCorta(mediodia(m.dia))}</strong> · </>}{titulo}
        {(m.nota || m.quien) && <small className="ayuda">{[m.nota, m.quien && `lo cargó ${m.quien}`].filter(Boolean).join(' · ')}</small>}
        <button type="button" className="boton-texto" onClick={onBorrar}>Borrar</button>
      </div>
      <span className="monto-cuenta"><strong>{m.suma < 0 ? '− ' : ''}{dinero(Math.abs(m.suma))}</strong><small>Saldo {dinero(m.saldo)}</small></span>
    </li>
  )
}

// Lo que debía al arrancar. Se carga una sola vez; si estaba mal, se borra y se vuelve a cargar.
function SaldoInicial({ cuentaId, desde, alGuardar }) {
  const [abierto, setAbierto] = useState(false)
  const [monto, setMonto] = useState('')
  const [aFavor, setAFavor] = useState(false)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  if (!abierto) {
    return <button type="button" className="boton secundario" onClick={() => setAbierto(true)}>📌 Cargar cuánto debía al {cierre(desde)}</button>
  }
  async function guardar() {
    setError('')
    const n = leerImporte(monto)
    if (n === null) return setError('Escribí el monto (0 si no debía nada).')
    setGuardando(true)
    const { error } = await supabase.from('movimientos_cuenta')
      .insert({ cuenta_id: cuentaId, tipo: 'inicial', monto: aFavor ? -n : n, fecha: desde })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    alGuardar()
  }
  return (
    <div className="nuevo-ajuste">
      <label>
        Cuánto debía al terminar el {cierre(desde)}
        <input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" />
        <small className="ayuda">La app le suma los viajes desde el {fechaCorta(mediodia(desde))}.</small>
      </label>
      <label className="casilla">
        <input type="checkbox" checked={aFavor} onChange={(e) => setAFavor(e.target.checked)} />
        No debía: tenía plata a favor
      </label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <button type="button" className="boton" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
    </div>
  )
}

const QUE_PASO = {
  pago: 'El cliente pagó (baja lo que debe)',
  mas: 'Corregir: debe más',
  menos: 'Corregir: debe menos',
}
function NuevoMovimiento({ saldo, cuentaId, desde, alGuardar }) {
  const hoy = fechaLocal()
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('pago')
  // De entrada, todo lo que debe (muchos pagan el total): si pagó otra cosa, se cambia.
  const [monto, setMonto] = useState(saldo > 0.005 ? saldo.toLocaleString('es-AR') : '')
  const [fecha, setFecha] = useState(hoy < desde ? desde : hoy)
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  if (!abierto) return <button type="button" className="boton verde" onClick={() => setAbierto(true)}>💵 Registrar un pago</button>

  async function guardar() {
    setError('')
    const n = leerImporte(monto)
    if (!n) return setError('Escribí el monto.')
    if (!fecha) return setError('Elegí el día.')
    if (fecha < desde) return setError(`Lo que pagó hasta el ${cierre(desde)} ya está en el saldo inicial.`)
    if (tipo !== 'pago' && !nota.trim()) return setError('Escribí por qué lo corregís.')
    setGuardando(true)
    const { error } = await supabase.from('movimientos_cuenta').insert({
      cuenta_id: cuentaId, fecha, tipo: tipo === 'pago' ? 'pago' : 'ajuste', monto: tipo === 'menos' ? -n : n, nota: nota.trim() || null,
    })
    setGuardando(false)
    if (error) return setError('No se pudo guardar: ' + textoError(error))
    setAbierto(false)
    setTipo('pago')
    setMonto('')
    setNota('')
    alGuardar()
  }
  return (
    <div className="nuevo-ajuste">
      <label>
        Qué pasó
        <select value={tipo} onChange={(e) => { setTipo(e.target.value); if (tipo === 'pago') setMonto('') }}>
          {Object.entries(QUE_PASO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      <label>Monto<input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="ej: 50.000" /></label>
      <label>Día<input type="date" min={desde} value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label>
        {tipo === 'pago' ? 'Nota (opcional)' : 'Por qué'}
        <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder={tipo === 'pago' ? 'ej: transferencia' : 'ej: se cobró dos veces'} />
      </label>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <button type="button" className="boton verde" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cancelar</button>
    </div>
  )
}

function FormCuenta({ cuenta, onListo }) {
  const esNueva = !cuenta.id
  const [datos, setDatos] = useState({ nombre: cuenta.nombre, tipo: cuenta.tipo, telefono: cuenta.telefono ?? '', activo: cuenta.activo })
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    const fila = { nombre: datos.nombre.trim(), tipo: datos.tipo, telefono: datos.telefono.trim() || null, activo: datos.activo }
    const { error } = esNueva
      ? await supabase.from('cuentas_corrientes').insert(fila)
      : await supabase.from('cuentas_corrientes').update(fila).eq('id', cuenta.id)
    setEnviando(false)
    if (error) setError(error.code === '23505' ? 'Ya hay una cuenta con ese nombre.' : 'No se pudo guardar: ' + error.message)
    else onListo()
  }

  return (
    <form className="tarjeta" onSubmit={guardar}>
      <label>Nombre<input value={datos.nombre} onChange={cambiar('nombre')} required placeholder="ej: Clínica San Juan" /></label>
      <label>
        Tipo
        <select value={datos.tipo} onChange={cambiar('tipo')}>
          {Object.entries(TIPOS).map(([id, t]) => <option key={id} value={id}>{t}</option>)}
        </select>
      </label>
      <label>Teléfono<input type="tel" value={datos.telefono} onChange={cambiar('telefono')} /></label>
      {!esNueva && (
        <label className="casilla">
          <input type="checkbox" checked={datos.activo} onChange={(e) => setDatos({ ...datos, activo: e.target.checked })} />
          Activa (si la desmarcás, no aparece para elegir en los viajes nuevos)
        </label>
      )}
      {error && <p className="aviso error">{error}</p>}
      <button className="boton" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar'}</button>
    </form>
  )
}
