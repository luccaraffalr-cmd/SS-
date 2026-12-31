import { useCallback, useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { urlFotoAuto } from './fotos.js'
import { NOMBRE_ESTADO, textoError } from './estados.js'
import { cuando } from './viajes.js'
import MisViajes from './MisViajes.jsx'
import ViajesSinCargar from './ViajesSinCargar.jsx'
import Ajustes from './Ajustes.jsx'
import MisCuentas from './MisCuentas.jsx'
import AvisosNuevos from './AvisosNuevos.jsx'
import OfertasEnCurso from './OfertasEnCurso.jsx'
import ActivarNotificaciones from './ActivarNotificaciones.jsx'
import ProximosViajes, { AlertaSinChoferChofer } from './ViajesEsperando.jsx'
import UbicacionApp from './UbicacionApp.jsx'
import { esAppAndroid } from './ubicacionApp.js'
import { useArribaAlCambiar } from './atras.js'
import BotonSalir from './BotonSalir.jsx'
import { alTocarAviso, avisoAtendido } from './avisoTocado.js'

// App del chofer: su estado, la cola y quién está libre o en viaje.
// enGestion: la pestaña "Manejar" de alguien de gestión (el cierre de sesión y los avisos están en las otras pestañas).
// Barra de arriba como la de gestión (14/12/2026): "Inicio" y "Historial" (sus viajes cobrados y sus cuentas, MisCuentas).
// Desde el 21/12/2026 también "⚙️ Ajustes": el modo oscuro, las notificaciones y "Cerrar sesión" (antes, abajo de Inicio).
// En "Manejar" no hay barra: el historial va como desplegable abajo de todo.
export default function Chofer({ perfil, enGestion = false }) {
  const [seccion, setSeccion] = useState('inicio')
  useArribaAlCambiar(seccion)
  const [chofer, setChofer] = useState(null)
  const [companeros, setCompaneros] = useState([])
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [pendientes, setPendientes] = useState(null) // viajes sin hacer, al querer terminar el día
  const [bajando, setBajando] = useState(false) // tocó "Darme de baja de la cola" y falta que confirme
  const [sinPago, setSinPago] = useState([]) // viajes hechos sin cargar el pago (los trae MisViajes)

  // Al tocar un aviso del celular (un viaje), a "Inicio".
  useEffect(() => {
    if (enGestion) return
    return alTocarAviso(() => { avisoAtendido(); setSeccion('inicio') })
  }, [enGestion])

  const cargarTablero = useCallback(async () => {
    const { data, error } = await supabase.from('choferes')
      .select('id, estado, anunciado_en, perfiles(nombre)')
      .in('estado', ['en_cola', 'libre', 'en_viaje'])
      .or(`oculto.eq.false,id.eq.${perfil.id}`) // (gestión ve también a los ocultos)
    if (!error) setCompaneros(data) // sin señal, se queda la cola que estaba
  }, [perfil.id])

  // Carga sus datos al abrir la app y al volver a ella. ("Último reporte" se anota
  // solo cuando el chofer toca un botón, en el servidor.)
  useEffect(() => {
    async function cargarMisDatos() {
      const { data, error } = await supabase.from('choferes').select('*').eq('id', perfil.id).maybeSingle()
      if (error || !data) setError(error ? textoError(error) : 'No se pudo conectar con el servidor. Revisá tu internet.')
      else { setError(''); setChofer(data) }
    }
    cargarMisDatos()
    cargarTablero()
    const alVolver = () => {
      if (document.visibilityState === 'visible') { cargarMisDatos(); cargarTablero() }
    }
    document.addEventListener('visibilitychange', alVolver)
    // Al volver la señal, se actualiza todo.
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) { cargarMisDatos(); cargarTablero() } })

    // Cualquier cambio en los choferes (el propio o los compañeros) llega al instante.
    const canal = supabase.channel('tablero-chofer')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'choferes' }, (cambio) => {
        if (cambio.new?.id === perfil.id) setChofer(cambio.new)
        cargarTablero()
      })
      .subscribe()

    return () => {
      document.removeEventListener('visibilitychange', alVolver)
      dejarDeEscuchar()
      supabase.removeChannel(canal)
    }
  }, [perfil.id, cargarTablero])

  async function llamar(funcion, parametros) {
    setError('')
    setOcupado(true)
    const { data, error } = await supabase.rpc(funcion, parametros)
    setOcupado(false)
    if (error) setError(textoError(error))
    else { setChofer(data); cargarTablero() }
  }
  const cambiarEstado = (nuevo) => llamar('cambiar_mi_estado', { nuevo })

  // "Terminar el día": si tiene viajes asignados para más tarde, se lo recuerda (y lo deja terminar igual).
  async function terminarElDia() {
    setError('')
    setOcupado(true)
    const { data, error } = await supabase.from('viajes')
      .select('id, estado, tipo, origen, asignado_por, hora_presentacion, hora_asignacion')
      .eq('chofer_id', perfil.id).in('estado', ['ofrecido', 'asignado']).is('iniciado_en', null)
      .order('hora_asignacion')
    setOcupado(false)
    // (Antes, sin señal no pasaba nada al tocarlo.)
    if (error) setError('No se pudo terminar el día: ' + textoError(error))
    else if (data.length) setPendientes(data)
    else cambiarEstado('fuera_de_servicio')
  }
  async function terminarIgual() {
    setPendientes(null)
    await cambiarEstado('fuera_de_servicio')
  }

  if (!chofer) {
    return (
      <main className="pantalla">
        {error ? <p className="aviso error">{error}</p> : <p>Cargando…</p>}
        {!enGestion && <BotonSalir />}
      </main>
    )
  }

  const estado = chofer.estado
  const cola = companeros.filter((c) => c.estado === 'en_cola')
    .sort((a, b) => new Date(a.anunciado_en) - new Date(b.anunciado_en))
  const libres = companeros.filter((c) => c.estado === 'libre')
  const enViaje = companeros.filter((c) => c.estado === 'en_viaje')
  const miPuesto = cola.findIndex((c) => c.id === perfil.id) + 1
  const puedeAnunciarse = !chofer.oculto && (estado === 'libre' || estado === 'fuera_de_servicio')

  // MisViajes arma sus viajes (ofertas, en curso y asignados), que van arriba de todo (auditoría del 17/11/2026 y pedido
  // del 23/11/2026).
  return (
    <MisViajes perfil={perfil} chofer={chofer} dosViajes={!!chofer.dos_viajes} onSinPago={setSinPago}>
      {({ arriba, paraContestar }) => (
    <>
    {!enGestion && (
      <nav className="pestanas">
        {[['inicio', 'Inicio'], ['historial', '📒 Historial'], ['ajustes', '⚙️ Ajustes']].map(([id, texto]) => (
          <button key={id} className={seccion === id ? 'activa' : ''} onClick={() => setSeccion(id)}>{texto}</button>
        ))}
      </nav>
    )}
    {/* En "Historial" (y en "Ajustes") no van sus viajes en grande (17/12/2026): quedan escondidos, no se sacan, así no se pierde lo que
        estaba escribiendo. Si hay uno para contestar, un renglón que lleva a "Inicio" (tiene poco tiempo para aceptarlo). */}
    {seccion !== 'inicio' ? (
    <main className="pantalla">
      <AlertaSinChoferChofer chofer={chofer} />
      <AvisosNuevos perfil={perfil} />
      <div className="mis-viajes-arriba" hidden>{arriba}</div>
      {paraContestar > 0 && (
        <button className="aviso-pagos" onClick={() => setSeccion('inicio')}>
          🔔 Tenés {paraContestar === 1 ? 'un viaje' : `${paraContestar} viajes`} para contestar — tocá para verlo{paraContestar > 1 && 's'}
        </button>
      )}
      {seccion === 'historial' ? <MisCuentas fijo /> : <Ajustes perfil={perfil} avisos={['chofer']} />}
    </main>
    ) : (
    <main className="pantalla">
      <AlertaSinChoferChofer chofer={chofer} />
      <AvisosNuevos perfil={perfil} />
      <div className="mis-viajes-arriba">{arriba}</div>
      <h1>Hola, {perfil.nombre}</h1>
      {!enGestion && <ActivarNotificaciones discreto />}

      <div className={'estado-grande ' + estado}>
        {NOMBRE_ESTADO[estado]}
        {estado === 'en_cola' && miPuesto > 0 && <div className="puesto">Puesto {miPuesto}</div>}
      </div>

      <div className="botonera">
        {puedeAnunciarse && (
          <button className="boton grande verde" disabled={ocupado} onClick={() => llamar('anunciarme')}>✋ Anunciarme</button>
        )}
        {estado === 'fuera_de_servicio' && (
          <button className="boton grande" disabled={ocupado} onClick={() => cambiarEstado('libre')}>Empezar a trabajar</button>
        )}
        {/* (31/12/2026) Primero pregunta: un chofer se dio de baja sin querer y perdió el primer puesto. El "No" va arriba,
            donde queda el dedo: dos toques seguidos no lo sacan. */}
        {estado === 'en_cola' && !bajando && (
          <button className="boton secundario" disabled={ocupado} onClick={() => setBajando(true)}>Darme de baja de la cola</button>
        )}
        {estado === 'en_cola' && bajando && (
          <div className="confirmar-baja">
            <p className="sin-margen"><strong>⚠️ ¿Seguro que querés salir de la cola?</strong></p>
            <p className="sin-margen">Perdés tu puesto.</p>
            <button type="button" className="boton" onClick={() => setBajando(false)}>No</button>
            <button type="button" className="boton peligro" disabled={ocupado}
              onClick={() => { setBajando(false); llamar('salir_de_cola') }}>Sí, darme de baja</button>
          </div>
        )}
        {(estado === 'libre' || estado === 'en_cola') && (
          <button className="boton secundario" disabled={ocupado} onClick={terminarElDia}>Terminar el día</button>
        )}
      </div>
      {pendientes && (
        <section className="tarjeta separada aviso-pendientes">
          <p className="sin-margen">
            <strong>{pendientes.length === 1 ? 'Tenés un viaje pendiente:' : `Tenés ${pendientes.length} viajes pendientes:`}</strong>
          </p>
          <ul className="lista-pendientes">
            {pendientes.map((v) => (
              <li key={v.id}>
                {/* Oferta de la cola sin aceptar: sin el origen (10/12/2026; desde el SQL 061 la base ni la devuelve). */}
                <strong>{v.estado === 'ofrecido' && !v.asignado_por ? '🔒 Viaje de la cola' : v.origen}</strong> · {cuando(v)}
                {v.estado === 'ofrecido' && <small> (todavía no lo aceptaste)</small>}
              </li>
            ))}
          </ul>
          <button className="boton peligro" disabled={ocupado} onClick={terminarIgual}>Sí, terminar el día igual</button>
          <button className="boton secundario" onClick={() => setPendientes(null)}>No, seguir trabajando</button>
        </section>
      )}
      {error && <p className="aviso error">{error}</p>}

      {esAppAndroid && <UbicacionApp perfil={perfil} estadoChofer={estado} />}
      <ProximosViajes />
      <OfertasEnCurso yo={perfil.id} />

      <section className="tarjeta separada">
        <h2>Cola ({cola.length})</h2>
        {cola.length === 0 && <p className="ayuda sin-margen">No hay nadie en la cola.</p>}
        <ol className="cola">
          {cola.map((c) => (
            <li key={c.id} className={c.id === perfil.id ? 'yo' : ''}>{c.perfiles?.nombre}{c.id === perfil.id && ' (vos)'}</li>
          ))}
        </ol>
        {libres.length > 0 && (
          <p className="sin-margen"><strong>Libres:</strong> {libres.map((c) => c.perfiles?.nombre).join(', ')}</p>
        )}
        {enViaje.length > 0 && (
          <p className="sin-margen"><strong>En viaje:</strong> {enViaje.map((c) => c.perfiles?.nombre).join(', ')}</p>
        )}
      </section>

      <div className="tarjeta separada">
        {chofer.foto_auto && (
          <div className="foto-auto"><img src={urlFotoAuto(chofer.foto_auto)} alt="Tu auto" /></div>
        )}
        <p className="sin-margen">
          <strong>{[chofer.auto_modelo, chofer.auto_color].filter(Boolean).join(' · ') || 'Auto sin cargar'}</strong>
          {chofer.patente && <><br />Patente: {chofer.patente}</>}
        </p>
      </div>

      {enGestion && <MisCuentas />}
      <ViajesSinCargar viajes={sinPago} />
    </main>
    )}
    </>
      )}
    </MisViajes>
  )
}
