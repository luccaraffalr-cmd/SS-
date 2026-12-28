import { useCallback, useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { cuantoTiempo, textoError } from './estados.js'
import { textoKm } from './precios.js'
import { FORMAS_PAGO, cuando, dinero, hora, limiteParaSalir, MINUTOS_PARA_SALIR, pagoSugerido, textoPrecio, totalCobrado } from './viajes.js'
import FormPago from './FormPago.jsx'
import { useAtras } from './atras.js'
import { pitido } from './notificaciones.js'
import { avisosConLaAppAbierta } from './notificacionesApp.js'
import VerAdjuntos from './Adjuntos.jsx'
import DevolverViaje from './DevolverViaje.jsx'
import ContactoCliente from './ContactoCliente.jsx'
import { tieneAdjuntos } from './adjuntos.js'

// Origen destacado (22/10/2026: los choferes se confundían con el destino): recuadro verde "📍 BUSCAR EN" con letra grande.
function BloqueOrigen({ viaje }) {
  return (
    <div className="buscar-en">
      <small>📍 Buscar en</small>
      <strong className="viaje-titulo">{viaje.origen}</strong>
      <VerAdjuntos campo="origen" adjuntos={viaje.adjuntos} />
    </div>
  )
}

// El destino, abajo y más chico: "Llevar a: …". sinDestino: qué decir si no tiene (si no se pasa, no se muestra nada).
function LineaDestino({ viaje, sinDestino }) {
  if (!viaje.destino && !sinDestino && !tieneAdjuntos(viaje, 'destino')) return null
  return (
    <div className="llevar-a">
      Llevar a: <strong>{viaje.destino || sinDestino || 'sin destino cargado'}</strong>
      <VerAdjuntos campo="destino" adjuntos={viaje.adjuntos} />
    </div>
  )
}

// Ofertas de la cola: 1 minuto y 15 segundos para contestar (3/11/2026; antes 2:30); si no, el viaje pasa al siguiente.
// Lleva su propio reloj de cada segundo (17/12/2026): antes se redibujaba toda la pantalla del chofer cada segundo.
function TiempoParaContestar({ vence }) {
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(reloj)
  }, [])
  const quedan = Math.max(0, Math.ceil((new Date(vence).getTime() - ahora) / 1000))
  if (quedan === 0) return <p className="tiempo-oferta poco">⌛ Se terminó el tiempo: el viaje pasa al siguiente.</p>
  return (
    <p className={'tiempo-oferta' + (quedan <= 30 ? ' poco' : '')}>
      ⏱️ Te quedan <strong>{cuantoTiempo(quedan * 1000)}</strong> para contestar
    </p>
  )
}

// App del chofer: ofertas para aceptar o rechazar, sus viajes en curso y los próximos.
// Los viajes sin cargar el pago los muestra ViajesSinCargar abajo de todo: se los pasa con onSinPago.
// dosViajes: puede hacer otro viaje sin terminar el que está haciendo, hasta 2 a la vez (27/10/2026).
// chofer: su ficha (el auto, para los mensajes al cliente).
export default function MisViajes({ perfil, chofer, dosViajes = false, onSinPago, children }) {
  const [viajes, setViajes] = useState([]) // ofrecidos y asignados, sin finalizar
  const [ahora, setAhora] = useState(Date.now())
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('') // "✓ Viaje terminado…" después de cada acción (auditoría del 17/11/2026)
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(''), 12 * 1000)
    return () => clearTimeout(t)
  }, [aviso])
  const [ocupado, setOcupado] = useState(false)
  const [confirmandoRechazo, setConfirmandoRechazo] = useState(null)
  // Al finalizar: null | 'elegir' | 'pago' | 'fallido', y de qué viaje (puede tener 2 en curso).
  const [finalizando, setFinalizando] = useState(null)
  const [finalizandoId, setFinalizandoId] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [devolviendo, setDevolviendo] = useState(null) // id del viaje que está devolviendo (26/10/2026)
  useAtras(devolviendo !== null, () => setDevolviendo(null))

  // El botón atrás del celular hace lo mismo que "Volver".
  useAtras(finalizando !== null, () => setFinalizando(null))
  useAtras(finalizando === 'pago' || finalizando === 'fallido', () => setFinalizando('elegir'))
  useAtras(confirmandoRechazo !== null, () => setConfirmandoRechazo(null))

  const cargar = useCallback(async () => {
    // Las ofertas de la cola sin aceptar no se leen de la tabla (10/12/2026, SQL 060/061): llegan aparte, solo con el
    // horario. Si la base todavía no tiene esa función, se sigue como antes.
    const [{ data, error }, cola] = await Promise.all([
      supabase.from('viajes').select('*')
        .eq('chofer_id', perfil.id).in('estado', ['ofrecido', 'asignado', 'pago_pendiente'])
        .order('asignado_en'),
      supabase.rpc('mis_ofertas_de_la_cola'),
    ])
    // Sin señal se queda lo que ya estaba a la vista (auditoría del 17/11/2026: antes se borraba el viaje en curso, y con
    // él el pago que estaba escribiendo).
    if (error) return
    const ids = new Set(data.map((v) => v.id))
    setViajes([...data, ...(cola.data ?? []).filter((v) => !ids.has(v.id))])
  }, [perfil.id])

  useEffect(() => {
    cargar()
    // Cambios en sus viajes y en sus ofertas (por ejemplo, si gestión se lo saca) llegan al instante.
    const canal = supabase.channel('mis-viajes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viajes', filter: `chofer_id=eq.${perfil.id}` }, cargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ofertas', filter: `chofer_id=eq.${perfil.id}` }, cargar)
      .subscribe()
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) { setError(''); cargar() } })
    // Respaldo: cada 20 segundos revisa (y hace pasar al siguiente las ofertas vencidas). Con la app en segundo plano no
    // (17/12/2026: gasta batería y datos); al volver, lee todo de nuevo.
    const revisar = setInterval(async () => {
      if (document.hidden) return
      await supabase.rpc('revisar_asignaciones')
      cargar()
    }, 20 * 1000)
    // Para "Salir a hacer el viaje" a su hora y el límite para salir: alcanza con cada 5 segundos (antes, cada segundo).
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 5 * 1000)
    return () => {
      supabase.removeChannel(canal)
      document.removeEventListener('visibilitychange', alVolver)
      dejarDeEscuchar()
      clearInterval(revisar)
      clearInterval(reloj)
    }
  }, [perfil.id, cargar])

  async function llamar(funcion, viaje) {
    setError('')
    setOcupado(true)
    const { error } = await supabase.rpc(funcion, { viaje })
    setOcupado(false)
    setConfirmandoRechazo(null)
    if (error) setError(textoError(error))
    cargar()
  }

  // Terminar el viaje actual: opcion = 'pago' | 'despues' | 'fallido'. Devuelve el error (texto) o nada.
  async function finalizar(viaje, opcion, extra = {}) {
    setError('')
    setOcupado(true)
    const { error } = await supabase.rpc('finalizar_viaje', { viaje, opcion, ...extra })
    setOcupado(false)
    if (error) return textoError(error)
    setFinalizando(null)
    setMotivo('')
    setAviso(opcion === 'despues'
      ? '✓ Viaje terminado. Te falta cargar el pago: está abajo de todo, en "⏳ viajes sin cargar".'
      : opcion === 'fallido' ? '✓ Viaje marcado como fallido.'
        : `✓ Pago guardado: ${dinero(totalCobrado(extra))}, ${(FORMAS_PAGO[extra.forma_pago] ?? '').toLowerCase()}.`)
    cargar()
  }

  const ofertas = viajes.filter((v) => v.estado === 'ofrecido')

  // Con la app abierta: pitido cuando aparece una oferta nueva.
  const idsOfertas = ofertas.map((v) => v.id).join(',')
  const [ofertasVistas, setOfertasVistas] = useState('')
  useEffect(() => {
    if (!idsOfertas) { setOfertasVistas(''); return }
    const vistas = new Set(ofertasVistas.split(','))
    // (La app versión 3 o más ya hace sonar el aviso con la app abierta: no hace falta el pitido.)
    if (idsOfertas.split(',').some((id) => !vistas.has(id))) avisosConLaAppAbierta().then((suena) => { if (!suena) pitido() })
    setOfertasVistas(idsOfertas)
  }, [idsOfertas]) // eslint-disable-line react-hooks/exhaustive-deps
  const actuales = viajes.filter((v) => v.estado === 'asignado' && v.iniciado_en)
  const aceptados = viajes.filter((v) => v.estado === 'asignado' && !v.iniciado_en)
  const puedeSalir = actuales.length === 0 || (dosViajes && actuales.length < 2)
  const sinPago = viajes.filter((v) => v.estado === 'pago_pendiente')
  const clavesSinPago = sinPago.map((v) => v.id).join(',')
  useEffect(() => { onSinPago?.(sinPago) }, [clavesSinPago]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ofertas, viajes en curso y viajes asignados van arriba de todo en la pantalla del chofer, antes de su estado
  // (auditoría del 17/11/2026: quedaban abajo del borde; los asignados, también arriba: pedido del 23/11/2026).
  // Chofer los ubica con children.
  const urgente = (
    <>
      {aviso && (
        <p className="aviso ok aviso-hecho" role="status">
          {aviso}
          <button type="button" className="cerrar-aviso" onClick={() => setAviso('')} aria-label="Cerrar">✕</button>
        </p>
      )}
      {error && <p className="aviso error">{error}</p>}

      {ofertas.map((v) => {
        const automatica = !v.asignado_por
        return (
          <section key={v.id} className="tarjeta separada oferta">
            <h2>{automatica ? '🔔 Viaje para vos' : '📌 Gestión te asignó un viaje'}</h2>
            {automatica && v.oferta_vence && <TiempoParaContestar vence={v.oferta_vence} />}
            {/* Que no elijan los viajes por a dónde van (pedido del 10/12/2026): en las ofertas de la cola (inmediatas o
                programadas) solo se ve el horario hasta aceptar; la base tampoco le da el resto (SQL 060/061). Los viajes que
                asigna gestión, con todo. */}
            {automatica ? (
              <div className="buscar-en">
                <small>📍 Buscar en</small>
                <strong className="viaje-titulo">🔒 Lo ves cuando lo aceptes</strong>
              </div>
            ) : (
              <>
                <BloqueOrigen viaje={v} />
                <LineaDestino viaje={v} />
              </>
            )}
            <div className="dato"><small>Cuándo</small><strong>{cuando(v)}</strong></div>
            {!automatica && limiteParaSalir(v, { ahora, conOtroEnCurso: actuales.length > 0 }) && (
              <p className="aviso error sin-margen">
                ⏰ Ya es hora de salir: aceptalo y tocá "Salir a hacer el viaje" antes de las
                {' '}{hora(limiteParaSalir(v, { ahora, conOtroEnCurso: actuales.length > 0 }))}.
                Si no, pasa a otro chofer.
              </p>
            )}
            {!automatica && (v.observaciones || tieneAdjuntos(v, 'observaciones')) && (
              <div className="dato">
                <small>Observaciones</small>{v.observaciones && <span className="texto-dato">{v.observaciones}</span>}
                <VerAdjuntos campo="observaciones" adjuntos={v.adjuntos} />
              </div>
            )}

            {confirmandoRechazo === v.id ? (
              <>
                <p className="aviso sin-margen">
                  {automatica
                    ? '¿Seguro? El viaje pasa al siguiente de la cola. Vos seguís primero.'
                    : '¿Seguro? El viaje vuelve a gestión.'}
                </p>
                <button className="boton peligro" disabled={ocupado} onClick={() => llamar('rechazar_viaje', v.id)}>Sí, rechazar</button>
                <button className="boton secundario" onClick={() => setConfirmandoRechazo(null)}>No, volver</button>
              </>
            ) : (
              <div className="dos-columnas">
                <button className="boton peligro" disabled={ocupado} onClick={() => setConfirmandoRechazo(v.id)}>Rechazar</button>
                <button className="boton verde" disabled={ocupado} onClick={() => llamar('aceptar_viaje', v.id)}>✅ Aceptar</button>
              </div>
            )}
          </section>
        )
      })}

      {actuales.map((actual) => {
        // Si tiene 2 en curso, cada uno se finaliza por separado.
        const paso = finalizandoId === actual.id ? finalizando : null
        return (
        <section key={actual.id} className="tarjeta separada mi-viaje">
          <h2>🚕 Tu viaje #{actual.id}</h2>
          <BloqueOrigen viaje={actual} />
          <LineaDestino viaje={actual} />
          {actual.cliente_nombre && <div className="dato"><small>Cliente</small><strong>{actual.cliente_nombre}</strong></div>}
          <div className="dato">
            <small>Cuándo</small>
            <strong>{actual.tipo === 'programado' ? <>Presentarse a las {hora(actual.hora_presentacion)}</> : 'Inmediato'}</strong>
          </div>
          {(actual.observaciones || tieneAdjuntos(actual, 'observaciones')) && (
            <div className="dato">
              <small>Observaciones</small>{actual.observaciones && <span className="texto-dato">{actual.observaciones}</span>}
              <VerAdjuntos campo="observaciones" adjuntos={actual.adjuntos} />
            </div>
          )}
          {/* Precio sugerido (SQL 056, 30/11/2026; aprende de lo cobrado desde el 080): para que todos cobren lo mismo. */}
          {/* Y por km con el mapa (SQL 081, 22/12/2026). */}
          {(actual.precio != null || actual.precio_km != null) && (
            <div className="dato">
              <small>{actual.precio_fijo && actual.precio != null ? 'Precio fijo 🔒' : 'Precio sugerido'}</small>
              {actual.precio != null && <strong>{textoPrecio(actual.precio, actual.precio_fecha)}</strong>}
              {actual.precio_km != null && (
                <span className="texto-dato">🗺️ {textoKm(actual.km_previstos)}: <strong>{dinero(actual.precio_km)}</strong></span>
              )}
            </div>
          )}
          <ContactoCliente viaje={actual} perfil={perfil} chofer={chofer} />

          {paso === null && devolviendo !== actual.id && (
            <>
              <button className="boton grande verde" onClick={() => { setFinalizandoId(actual.id); setFinalizando('elegir') }}>
                🏁 Finalicé
              </button>
              <button className="boton-devolver" onClick={() => setDevolviendo(actual.id)}>↩️ No puedo seguir: devolver el viaje</button>
            </>
          )}
          {devolviendo === actual.id && (
            <DevolverViaje viaje={actual} perfilId={perfil.id} otroEnCurso={actuales.length > 1}
              onListo={() => { setDevolviendo(null); cargar() }} onCancelar={() => setDevolviendo(null)} />
          )}
          {paso === 'elegir' && (
            <div className="botonera">
              <p className="sin-margen"><strong>¿Cómo terminó el viaje?</strong></p>
              <button className="boton verde" onClick={() => setFinalizando('pago')}>💵 Cargar el pago ahora</button>
              <button className="boton" disabled={ocupado} onClick={async () => {
                const err = await finalizar(actual.id, 'despues'); if (err) setError(err)
              }}>⏳ Cargar el pago después</button>
              <button className="boton peligro" onClick={() => setFinalizando('fallido')}>❌ Fallido (no se hizo)</button>
            </div>
          )}
          {paso === 'pago' && (
            <FormPago textoBoton="Finalizar viaje" pedirDestino destinoInicial={actual.destino} {...pagoSugerido(actual)} precioDe={actual}
              borrador={'pago-' + actual.id}
              onGuardar={(importe, forma_pago, cuenta, otro, extras) =>
                finalizar(actual.id, 'pago', { importe, forma_pago, cuenta, otro, ...extras })}
              onCancelar={() => setFinalizando('elegir')} />
          )}
          {paso === 'fallido' && (
            <div className="botonera">
              <label>
                Motivo (opcional)
                <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)}
                  placeholder="ej: el cliente no estaba" />
              </label>
              <button className="boton peligro" disabled={ocupado} onClick={async () => {
                const err = await finalizar(actual.id, 'fallido', { motivo }); if (err) setError(err)
              }}>Marcar como fallido</button>
            </div>
          )}
        </section>
        )
      })}
    </>
  )

  const asignados = aceptados.length > 0 && (
        <section className="tarjeta separada">
          <h2>Tus viajes asignados</h2>
          {aceptados.map((v) => {
            const llegoLaHora = new Date(v.hora_asignacion).getTime() <= ahora
            return (
              <div key={v.id} className={'proximo' + (llegoLaHora ? ' es-hora' : '')}>
                <BloqueOrigen viaje={v} />
                <LineaDestino viaje={v} />
                {v.cliente_nombre && <small>{v.cliente_nombre}</small>}
                {/* Antes se veían solo los adjuntos de las observaciones, no el texto (auditoría del 17/11/2026). */}
                {v.observaciones && <span className="texto-dato">📝 {v.observaciones}</span>}
                <VerAdjuntos campo="observaciones" adjuntos={v.adjuntos} />
                {v.precio != null && <span className="texto-dato">💲 {v.precio_fijo ? 'Precio fijo 🔒' : 'Precio sugerido'}: <strong>{textoPrecio(v.precio, v.precio_fecha)}</strong></span>}
                {v.precio == null && v.precio_km != null && (
                  <span className="texto-dato">💲 Precio sugerido: <strong>{dinero(v.precio_km)}</strong> ({textoKm(v.km_previstos)})</span>
                )}
                <span className="viaje-cuando grande">{cuando(v)} <small>· #{v.id}</small></span>
                {llegoLaHora && puedeSalir && (
                  <button className="boton verde" disabled={ocupado} onClick={() => llamar('salir_a_hacer_viaje', v.id)}>
                    🚗 Salir a hacer el viaje
                  </button>
                )}
                {llegoLaHora && puedeSalir && limiteParaSalir(v, { ahora, conOtroEnCurso: actuales.length > 0 }) && (
                  <small className="limite-salida">
                    ⏰ Tocalo antes de las {hora(limiteParaSalir(v, { ahora, conOtroEnCurso: actuales.length > 0 }))}: si no,
                    el viaje pasa a otro chofer.
                  </small>
                )}
                {llegoLaHora && !puedeSalir && (
                  <small>
                    {actuales.length > 1 ? 'Cuando termines uno de tus viajes, salí a hacer este.'
                      : 'Cuando termines el viaje actual, salí a hacer este.'}
                  </small>
                )}
                {!llegoLaHora && (
                  <p className="regla-salida">
                    Salí entre las <strong>{hora(v.hora_asignacion)}</strong> y las
                    {' '}<strong>{hora(new Date(new Date(v.hora_asignacion).getTime() + MINUTOS_PARA_SALIR * 60000))}</strong>
                    {' '}(te va a sonar un aviso). Si no, pasa a otro chofer.
                  </p>
                )}
                {devolviendo === v.id ? (
                  <DevolverViaje viaje={v} perfilId={perfil.id} otroEnCurso={actuales.length > 0}
                    onListo={() => { setDevolviendo(null); cargar() }} onCancelar={() => setDevolviendo(null)} />
                ) : (
                  <button className="boton-devolver" onClick={() => setDevolviendo(v.id)}>↩️ No lo puedo hacer: devolverlo</button>
                )}
              </div>
            )
          })}
        </section>
      )

  const arriba = <>{urgente}{asignados}</>
  if (children) return children({ arriba, paraContestar: ofertas.length })
  return arriba
}
