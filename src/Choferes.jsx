import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase.js'
import { NOMBRE_ESTADO, haceCuanto, sinSenal, textoError } from './estados.js'
import ColaOrdenable from './ColaOrdenable.jsx'
import { armarCuentas, textoSaldo } from './cuentas.js'
import { dinero } from './viajes.js'
import { useArriba, useAtras } from './atras.js'
import { EditarUsuario, NuevoUsuario } from './Usuarios.jsx'

const ORDEN_ESTADO = { en_viaje: 0, en_cola: 1, libre: 2, fuera_de_servicio: 3 }

// Gestión: la cola (ordenable) y todos los choferes con su estado, en tiempo real.
// Admin (14/12/2026, antes estaba repartido con Usuarios): tocando un chofer se abre toda su ficha (llamar, estado, historial
// y cuentas, datos, contraseña); "+ Nuevo chofer" y los desactivados, abajo. (Desde el 17/12/2026 la ven solo los admins.)
export default function Choferes({ esAdmin = false, yo = null }) {
  const [ficha, setFicha] = useState(null) // id del chofer abierto, o 'nuevo'
  const [verDesactivados, setVerDesactivados] = useState(false)
  const [todos, setTodos] = useState([])
  const [lista, setLista] = useState(null)
  const [ahora, setAhora] = useState(Date.now())
  const [abierto, setAbierto] = useState(null) // chofer al que se le está cambiando el estado
  const [eligiendo, setEligiendo] = useState(false) // lista de "Agregar a la cola" abierta
  const [editandoCola, setEditandoCola] = useState(false) // con "Editar cola" se puede mover y sacar choferes
  const [error, setError] = useState('')
  const [ubicaciones, setUbicaciones] = useState({}) // chofer -> cuándo mandó su última ubicación (app Android)
  const ubicacionDe = (c) => ubicaciones[c.id]
  const [saldos, setSaldos] = useState({}) // chofer -> su saldo (solo admin)
  const [errorSaldos, setErrorSaldos] = useState('')

  // El saldo de cada chofer en la lista (21/12/2026), igual que en Cuentas → Choferes: saldos_choferes (una sola llamada para
  // todos) y armarCuentas. Solo admin (la función de la base tampoco se lo da a nadie más).
  async function cargarSaldos() {
    if (!esAdmin) return
    const { data, error } = await supabase.rpc('saldos_choferes')
    if (error) return setErrorSaldos('No se pudieron cargar los saldos: ' + textoError(error))
    setErrorSaldos('')
    setSaldos(Object.fromEntries((data ?? []).map((c) => [c.id, armarCuentas(c).saldo])))
  }

  async function cargarUbicaciones() {
    const { data } = await supabase.from('ubicaciones').select('chofer_id, reportado_en')
    setUbicaciones(Object.fromEntries((data ?? []).map((u) => [u.chofer_id, u.reportado_en])))
  }

  async function cargar() {
    const { data } = await supabase.from('choferes').select('*, perfiles(*)')
    setTodos(data ?? [])
    setLista((data ?? [])
      .filter((c) => c.perfiles?.activo && c.perfiles.maneja)
      .sort((a, b) => (ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]) || a.perfiles.nombre.localeCompare(b.perfiles.nombre)))
  }

  useEffect(() => {
    cargar()
    cargarUbicaciones()
    cargarSaldos()
    const canal = supabase.channel('gestion-choferes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'choferes' }, cargar)
      .subscribe()
    const reloj = setInterval(() => { if (!document.hidden) { setAhora(Date.now()); cargarUbicaciones() } }, 30 * 1000)
    return () => { supabase.removeChannel(canal); clearInterval(reloj) }
  }, [])

  async function llamar(funcion, parametros) {
    setError('')
    const { error } = await supabase.rpc(funcion, parametros)
    if (error) { setError(textoError(error)); cargar() }
    else { setAbierto(null); setEligiendo(false); cargar() }
  }

  const cola = useMemo(() => (lista ?? []).filter((c) => c.estado === 'en_cola')
    .sort((a, b) => new Date(a.anunciado_en) - new Date(b.anunciado_en)), [lista])
  useEffect(() => { if (cola.length === 0) setEditandoCola(false) }, [cola.length])
  const cerrarFicha = () => { setFicha(null); cargar(); cargarSaldos() }
  useAtras(!!ficha, cerrarFicha)
  useArriba(ficha)

  const acciones = (c) => (
    <div className="acciones">
      {c.perfiles.telefono && <a className="boton secundario" href={'tel:' + c.perfiles.telefono}>📞 Llamar</a>}
      {c.estado !== 'en_viaje' && <p className="ayuda">Cambiar estado a:</p>}
      {c.estado !== 'en_viaje' && ['libre', 'fuera_de_servicio'].filter((e) => e !== c.estado).map((e) => (
        <button key={e} className="boton secundario"
          onClick={() => llamar('cambiar_estado_chofer', { chofer: c.id, nuevo: e })}>{NOMBRE_ESTADO[e]}</button>
      ))}
    </div>
  )

  if (ficha === 'nuevo') return <NuevoUsuario rolInicial="chofer" onListo={cerrarFicha} />
  const abiertaFicha = ficha && todos.find((c) => c.id === ficha)
  if (abiertaFicha) {
    const c = abiertaFicha
    return (
      <EditarUsuario key={c.id} perfil={{ ...c.perfiles, id: c.id }} esYo={c.id === yo?.id} onListo={cerrarFicha}
        onGuardado={cargar} arriba={
        <EstadoChofer chofer={c} ahora={ahora} error={error}
          onCambiar={(nuevo) => llamar('cambiar_estado_chofer', { chofer: c.id, nuevo })} />
      } />
    )
  }

  const desactivados = todos.filter((c) => c.perfiles && !c.perfiles.activo && c.perfiles.rol === 'chofer')
    .sort((a, b) => a.perfiles.nombre.localeCompare(b.perfiles.nombre))
  const paraAgregar =(lista ?? []).filter((c) => !c.oculto && c.estado !== 'en_cola' && c.estado !== 'en_viaje')

  return (
    <main className="pantalla">
      <div className="titulo-con-boton">
        <h1>Cola</h1>
        {cola.length > 0 && (
          <button className={'boton-chico ' + (editandoCola ? 'listo' : 'editar')} onClick={() => setEditandoCola(!editandoCola)}>
            {editandoCola ? '✓ Listo' : '✏️ Editar cola'}
          </button>
        )}
      </div>
      {error && <p className="aviso error">{error}</p>}
      <section className="tarjeta">
        {lista !== null && cola.length === 0 && <p className="ayuda sin-margen">No hay nadie en la cola.</p>}
        <ColaOrdenable
          cola={cola}
          editando={editandoCola}
          onMover={(chofer, puesto) => llamar('mover_en_cola', { chofer, puesto })}
          onSacar={(chofer) => llamar('salir_de_cola', { chofer })}
        />
        <button className="boton" onClick={() => setEligiendo(!eligiendo)}>
          {eligiendo ? 'Cerrar' : '+ Agregar a la cola'}
        </button>
        {eligiendo && (
          <div className="elegir">
            {paraAgregar.length === 0 && <p className="ayuda sin-margen">No hay choferes para agregar.</p>}
            {paraAgregar.map((c) => (
              <button key={c.id} className="fila" onClick={() => llamar('agregar_a_cola', { chofer: c.id })}>
                <span><strong>{c.perfiles.nombre}</strong></span>
                <span className={'etiqueta estado ' + c.estado}>{NOMBRE_ESTADO[c.estado]}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="titulo-con-boton titulo-seccion">
        <h1>Choferes</h1>
        {esAdmin && <button className="boton-chico editar" onClick={() => setFicha('nuevo')}>+ Nuevo chofer</button>}
      </div>
      {lista === null && <p>Cargando…</p>}
      {lista?.length === 0 && <p className="ayuda">Todavía no hay choferes.</p>}
      {errorSaldos && <p className="aviso error">{errorSaldos}</p>}
      <ul className="lista">
        {lista?.map((c) => (
          <li key={c.id} className="tarjeta-chofer">
            <button className="fila" onClick={() => (esAdmin ? setFicha(c.id) : setAbierto(abierto === c.id ? null : c.id))}>
              <span>
                <strong>
                  {c.perfiles.nombre} <LuzUbicacion reportadoEn={ubicacionDe(c)} ahora={ahora} />
                  {c.oculto && <span className="etiqueta oculto">Oculto</span>}
                </strong>
                <small>Último reporte: {haceCuanto(c.ultimo_reporte, ahora)}</small>
                {esAdmin && saldos[c.id] !== undefined && <SaldoChofer saldo={saldos[c.id]} />}
              </span>
              <span className={'etiqueta estado ' + c.estado}>{NOMBRE_ESTADO[c.estado]}</span>
            </button>
            {!esAdmin && abierto === c.id && acciones(c)}
          </li>
        ))}
      </ul>
      {esAdmin && desactivados.length > 0 && (
        <section className="tarjeta separada">
          <button type="button" className="boton-desplegar" onClick={() => setVerDesactivados(!verDesactivados)}>
            <span>Desactivados ({desactivados.length})</span><span>{verDesactivados ? '▲' : '▼'}</span>
          </button>
          {verDesactivados && (
            <ul className="lista sin-margen">
              {desactivados.map((c) => (
                <li key={c.id}>
                  <button className="fila inactivo" onClick={() => setFicha(c.id)}>
                    <span><strong>{c.perfiles.nombre}</strong></span><span className="etiqueta">Desactivado</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  )
}

// La ubicación en la lista (21/12/2026): un 📍 con una luz verde si la app manda la ubicación y roja si no la manda hace más de
// MINUTOS_SIN_SENAL (o nunca la mandó). El detalle, al dejar el dedo o el mouse encima.
function LuzUbicacion({ reportadoEn, ahora }) {
  const activa = !!reportadoEn && !sinSenal(reportadoEn, ahora)
  const texto = reportadoEn ? 'Ubicación: ' + haceCuanto(reportadoEn, ahora) : 'Sin ubicación'
  return <span className={'luz-ubicacion ' + (activa ? 'activa' : 'apagada')} role="img" aria-label={texto} title={texto}>📍</span>
}

// El saldo en la lista (21/12/2026), con los colores de gestión (10 bis, 15/12/2026): verde si le debe a la remisería, rojo si la
// remisería le debe.
function SaldoChofer({ saldo }) {
  const color = saldo > 0.005 ? ' verde' : saldo < -0.005 ? ' rojo' : ''
  return (
    <small className={'saldo-lista' + color}>
      {textoSaldo(saldo, { vos: false })}{Math.abs(saldo) > 0.005 && <strong> {dinero(Math.abs(saldo))}</strong>}
    </small>
  )
}

// Arriba de la ficha del chofer (17/12/2026): su estado, "Llamar" y "Cambiar estado", que abre los botones de cada estado
// con su color (amarillo Libre, gris Fuera de servicio). En viaje no se le puede cambiar.
function EstadoChofer({ chofer: c, ahora, error, onCambiar }) {
  const [cambiando, setCambiando] = useState(false)
  useAtras(cambiando, () => setCambiando(false))
  useEffect(() => { setCambiando(false) }, [c.estado]) // ya cambió: se cierra
  const opciones = ['libre', 'fuera_de_servicio'].filter((e) => e !== c.estado)
  return (
    <section className="tarjeta estado-chofer">
      <p className="sin-margen"><span className={'etiqueta estado ' + c.estado}>{NOMBRE_ESTADO[c.estado]}</span>
        {' '}<small className="ayuda">Último reporte: {haceCuanto(c.ultimo_reporte, ahora)}</small></p>
      {error && <p className="aviso error sin-margen">{error}</p>}
      <div className="dos-columnas">
        {c.perfiles.telefono
          ? <a className="boton secundario" href={'tel:' + c.perfiles.telefono}>📞 Llamar</a>
          : <span />}
        {c.estado !== 'en_viaje' && (
          <button type="button" className={'boton secundario' + (cambiando ? ' activo' : '')} aria-expanded={cambiando}
            onClick={() => setCambiando(!cambiando)}>Cambiar estado</button>
        )}
      </div>
      {cambiando && (
        <div className="botones-estado">
          {opciones.map((e) => (
            <button key={e} type="button" className={'boton boton-estado ' + e} onClick={() => onCambiar(e)}>{NOMBRE_ESTADO[e]}</button>
          ))}
        </div>
      )}
    </section>
  )
}
