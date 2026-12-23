import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { cuantoTiempo, textoError } from './estados.js'
import { fechaCorta, fechaLocal, hora } from './viajes.js'

const CADA_CUANTO = 30 * 1000

// Viajes sin chofer, para los choferes (sin datos del cliente). Se actualiza cada 30 segundos, salvo con la app en segundo plano.
// Lo usan dos partes de la pantalla a la vez: si una ya lo pidió hace menos de 5 segundos, la otra usa ese mismo pedido
// (17/12/2026: antes se pedía dos veces).
let ultimoPedido = { cuando: 0, pedido: null }
function pedirViajesEsperando(forzar) {
  if (!forzar && ultimoPedido.pedido && Date.now() - ultimoPedido.cuando < 5000) return ultimoPedido.pedido
  // .then: el pedido de supabase sale de nuevo cada vez que se lo espera; así sale una sola vez y se comparte el resultado.
  ultimoPedido = { cuando: Date.now(), pedido: supabase.rpc('viajes_esperando').then((r) => r) }
  return ultimoPedido.pedido
}
function useViajesEsperando() {
  const [viajes, setViajes] = useState(null)
  const cargar = useCallback((forzar = true) => pedirViajesEsperando(forzar).then(({ data }) => setViajes(data ?? [])), [])
  useEffect(() => {
    cargar(false)
    const intervalo = setInterval(() => { if (!document.hidden) cargar(false) }, CADA_CUANTO)
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(false) }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(intervalo); document.removeEventListener('visibilitychange', alVolver) }
  }, [cargar])
  return [viajes, cargar]
}

// Cartel rojo: viajes que ya se tendrían que estar haciendo y no tienen chofer.
// Al tocarlo muestra cuáles son (hora, origen y destino). Desde el 22/10/2026, si en un minuto nadie de la cola lo toma,
// el chofer lo puede tomar ("✋ Tomar este viaje"): el primero que lo toma se lo queda.
export function AlertaSinChoferChofer({ chofer }) {
  const [viajes, recargar] = useViajesEsperando()
  const [abierto, setAbierto] = useState(false)
  const [, setTic] = useState(0)
  const ahora = Date.now()
  const sinChofer = (viajes ?? []).filter((v) => v.estado === 'sin_chofer')
  const urgentes = sinChofer.filter((v) => new Date(v.hora_asignacion).getTime() <= ahora)
  const sePuedeTomar = (v) => !!v.tomar_desde && new Date(v.tomar_desde).getTime() <= ahora
  const hayParaTomar = urgentes.some(sePuedeTomar)

  // Mientras haya viajes sin chofer, se redibuja cada segundo: así aparecen a su hora y el botón se habilita al minuto.
  useEffect(() => {
    if (sinChofer.length === 0) return
    const reloj = setInterval(() => setTic((t) => t + 1), 1000)
    return () => clearInterval(reloj)
  }, [sinChofer.length])

  if (urgentes.length === 0) return null

  return (
    <div className="alerta-chofer">
      <button className="alerta-sin-chofer" onClick={() => setAbierto(!abierto)}>
        <strong>⚠️ {urgentes.length} {urgentes.length === 1 ? 'viaje' : 'viajes'} sin chofer</strong>
        <span className="detalle">
          {abierto ? '▲' : hayParaTomar ? '✋ Lo podés tomar: tocá para verlo' : 'Tocá para ver cuáles son'}
        </span>
      </button>
      {abierto && (
        <ul className="lista-alerta">
          {urgentes.map((v) => (
            <li key={v.id}>
              {/* El chofer no ve datos del cliente: lo más grande es el origen y el horario va abajo. Origen y destino
                  recién cuando se libera para que lo tome cualquiera (24/10/2026); antes, solo el horario. */}
              <strong>{v.origen ?? 'Viaje sin chofer'}</strong>
              {v.destino && <span>→ {v.destino}</span>}
              <span className="viaje-cuando">
                {v.tipo === 'programado' ? `Presentarse ${hora(v.hora_presentacion)}` : `Para ya (desde ${hora(v.hora_asignacion)})`}
              </span>
              <TomarViaje viaje={v} chofer={chofer} ahora={ahora} onTomado={recargar} />
            </li>
          ))}
          {/* "Cerrar" aparte (auditoría del 17/11/2026: "Tocá para cerrar" quedaba pegado a "Tomar este viaje"). */}
          <li>
            <button type="button" className="boton secundario" onClick={() => setAbierto(false)}>Cerrar</button>
          </li>
        </ul>
      )}
    </div>
  )
}

// Botón para tomar un viaje sin chofer (con confirmación, para no tomarlo sin querer). Los ocultos también (27/10/2026).
// El que está en viaje elige si lo hace ahora, sin terminar el otro (por ejemplo, uno de pasada), o después.
// 23/12/2026: choferes en viaje tomaban otro sin querer. Antes de elegir, un paso más: "⚠️ Estás en un viaje", con el "No" arriba
// (donde quedó el dedo después de "Tomar este viaje": dos toques seguidos cancelan, no toman).
function TomarViaje({ viaje, chofer, ahora, onTomado }) {
  const [confirmando, setConfirmando] = useState(false)
  const [advertido, setAdvertido] = useState(false) // el que está en viaje ya pasó por "⚠️ Estás en un viaje"
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  if (!viaje.tomar_desde) return null

  const faltan = Math.ceil((new Date(viaje.tomar_desde).getTime() - ahora) / 1000)
  if (faltan > 0) return <small>Lo podés tomar en {cuantoTiempo(faltan * 1000)}</small>
  if (chofer.estado === 'fuera_de_servicio') return null

  async function tomar(hacerloAhora = null) {
    setError('')
    setOcupado(true)
    const { error } = await supabase.rpc('tomar_viaje',
      hacerloAhora === null ? { viaje: viaje.id } : { viaje: viaje.id, ahora: hacerloAhora })
    setOcupado(false)
    setConfirmando(false)
    setAdvertido(false)
    if (error) setError(textoError(error))
    onTomado()
  }

  if (!confirmando) {
    return (
      <>
        <button type="button" className="boton verde tomar-viaje" onClick={() => setConfirmando(true)}>✋ Tomar este viaje</button>
        {error && <p className="aviso error sin-margen">{error}</p>}
      </>
    )
  }
  const cancelar = () => { setConfirmando(false); setAdvertido(false) }
  if (chofer.estado === 'en_viaje' && !advertido) {
    return (
      <div className="botonera tomar-viaje advertencia-en-viaje">
        <p className="sin-margen"><strong>⚠️ Estás en un viaje</strong></p>
        <p className="sin-margen">¿Querés tomar otro viaje más?</p>
        <button type="button" className="boton" onClick={cancelar}>No</button>
        <button type="button" className="boton secundario" onClick={() => setAdvertido(true)}>Sí, quiero tomar otro</button>
      </div>
    )
  }
  if (chofer.estado === 'en_viaje' && chofer.dos_viajes) {
    return (
      <div className="botonera tomar-viaje">
        <p className="sin-margen"><strong>¿Lo tomás?</strong> Estás haciendo otro viaje.</p>
        <button type="button" className="boton verde" disabled={ocupado} onClick={() => tomar(true)}>🚗 Lo hago ahora</button>
        <button type="button" className="boton" disabled={ocupado} onClick={() => tomar(false)}>
          ⏳ Después de terminar el que estoy haciendo
        </button>
        <button type="button" className="boton secundario" onClick={cancelar}>No</button>
      </div>
    )
  }
  return (
    <div className="botonera tomar-viaje">
      <p className="sin-margen">
        <strong>¿Lo tomás?</strong>{' '}
        {chofer.estado === 'en_viaje' ? 'Te queda como próximo viaje.' : 'Salís a hacerlo ahora.'}
      </p>
      <div className="dos-columnas">
        <button type="button" className="boton secundario" onClick={cancelar}>No</button>
        <button type="button" className="boton verde" disabled={ocupado} onClick={() => tomar()}>Sí, lo tomo</button>
      </div>
    </div>
  )
}

// "Próximos viajes": programados sin chofer que todavía no llegaron a su hora de asignación.
export default function ProximosViajes() {
  const [viajes] = useViajesEsperando()
  if (viajes === null) return null
  const ahora = new Date()
  const proximos = viajes.filter((v) => new Date(v.hora_asignacion) > ahora)
  const hoy = fechaLocal()

  return (
    <section className="tarjeta separada">
      {/* Solo la hora: los choferes no ven datos de viajes ajenos (10 bis). Título que se entienda (auditoría 17/11). */}
      <h2>Viajes que todavía no tienen chofer ({proximos.length})</h2>
      {proximos.length === 0 && <p className="ayuda sin-margen">Por ahora no hay viajes para más tarde sin chofer.</p>}
      <ul className="esperando">
        {proximos.map((v) => (
          <li key={v.id}>
            <strong>{hora(v.hora_asignacion)}</strong>
            {fechaLocal(v.hora_asignacion) !== hoy && <small> {fechaCorta(v.hora_asignacion)}</small>}
          </li>
        ))}
      </ul>
    </section>
  )
}
