import {
  FORMAS_PAGO, dinero, esRechazado, nombreEstado, fechaCorta, hora, problemaDelViaje, recorridoDebajo, tituloViaje, totalCobrado,
} from './viajes.js'
import { haceCuanto } from './estados.js'
import { BotonWhatsApp, sePuedeCompartir } from './CompartirViaje.jsx'

// Datos que necesita la tarjeta (se agregan al select de viajes).
export const CONSULTA_VIAJES = '*, chofer:perfiles!viajes_chofer_id_fkey(nombre, telefono),'
  + ' rechazo:perfiles!viajes_rechazado_por_fkey(nombre), fijo:perfiles!viajes_chofer_fijo_fkey(nombre),'
  + ' cuenta:cuentas_corrientes(nombre), aprobador:perfiles!viajes_aprobado_por_fkey(nombre)'

// ¿Este viaje está para aprobar? Los finalizados (el pago; 24/10/2026) y los fallidos (16/12/2026, SQL 069), sin aprobar todavía.
export const paraAprobar = (v) => ['finalizado', 'fallido'].includes(v.estado) && !v.aprobado_en

// Cuándo se le ofrece el viaje al chofer fijo (7 días antes de la hora de asignación).
export function cuandoSeOfrece(v) {
  return new Date(new Date(v.hora_asignacion).getTime() - 7 * 24 * 60 * 60 * 1000)
}

// Un viaje en la lista o en el calendario de gestión. Con onTickear (lista, admins), los finalizados y los fallidos sin
// aprobar tienen un tick a la derecha para elegirlos y aprobarlos (elegido = tickeado).
export default function TarjetaViaje({ v, ahora, mostrarFecha, onAbrir, onTickear, elegido }) {
  // En rojo: llegó la hora y no tiene chofer, no lo aceptó o no salió (ver problemaDelViaje).
  const problema = problemaDelViaje(v, ahora)
  const urgente = !!problema
  const esperando = v.estado === 'sin_chofer' && !urgente
  const esperaFijo = v.estado === 'sin_chofer' && v.chofer_fijo
  // Asignado a mano por gestión (chofer elegido, reasignado o chofer fijo): en naranja.
  const fijo = (['ofrecido', 'asignado'].includes(v.estado) && v.asignado_por) || esperaFijo
  const etiqueta = problema === 'no_salio' ? '⚠️ No salió'
    : problema === 'sin_aceptar' ? '⚠️ Sin aceptar'
    : esRechazado(v) ? '❌ Rechazado'
    : esperaFijo ? 'Chofer fijo'
    : esperando ? `Se asigna ${hora(v.hora_asignacion)}`
    : v.estado === 'ofrecido' && !v.asignado_por ? `Ofrecido ${haceCuanto(v.asignado_en, ahora)}`
    : ['finalizado', 'fallido'].includes(v.estado) && v.aprobado_en ? '✅ Aprobado'
    : nombreEstado(v) // el mismo nombre que en el detalle y en el filtro (auditoría del 17/11/2026)
  const rechazado = esRechazado(v)
  const porAprobar = paraAprobar(v)
  const conTick = !!onTickear && porAprobar
  const conWhatsApp = sePuedeCompartir(v) // botoncito para mandar el link (10/12/2026)

  // Con el botón de WhatsApp (10/12/2026), la tarjeta es un div que se toca como botón: así el botón va adentro, a la
  // derecha, entre la etiqueta y el chofer, sin correr lo demás.
  const Caja = conWhatsApp ? 'div' : 'button'
  const comoBoton = conWhatsApp
    ? { role: 'button', tabIndex: 0, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir() } } }
    : {}
  const tarjeta = (
    <Caja {...comoBoton} className={'tarjeta-viaje' + (urgente || rechazado ? ' urgente' : fijo ? ' fijo' : '')
      + (v.estado === 'pago_pendiente' ? ' pago-pendiente' : '') + (elegido ? ' elegido' : '')
      + (conWhatsApp ? ' con-whatsapp' : '') + (porAprobar ? ' por-aprobar ' + v.estado : '')}
      onClick={onAbrir}>
      <div className="viaje-arriba">
        <span className="viaje-titulo">
          {v.prioritario && ['sin_chofer', 'ofrecido'].includes(v.estado) && '⭐ '}
          {tituloViaje(v)}
        </span>
        {conTick
          ? <span className="lugar-tick" />
          : <span className={'etiqueta viaje ' + v.estado + (v.aprobado_en ? ' aprobado' : '') + (rechazado ? ' rechazado' : '')}>{etiqueta}</span>}
      </div>
      {conWhatsApp ? (
        <div className="viaje-medio">
          <div className="viaje-ruta">{recorridoDebajo(v)}</div>
          <BotonWhatsApp viaje={v} />
        </div>
      ) : recorridoDebajo(v) && <div className="viaje-ruta">{recorridoDebajo(v)}</div>}
      {porAprobar ? <DatosPorAprobar v={v} /> : <>
      <div className="viaje-abajo">
        <span>
          <strong className="viaje-hora-chica">
            {v.tipo === 'programado' ? hora(v.hora_presentacion) : hora(v.hora_asignacion)}
          </strong>
          {mostrarFecha && ` ${fechaCorta(v.hora_asignacion)}`}
          {/* Sin "Inmediato" / "Programado" (24/10/2026: menos cosas escritas) ni el número (14/12/2026). */}
          {v.viaje_fijo_id && ' · 🔁'}
        </span>
        <span>
          {v.chofer ? (fijo ? '📌 ' : '') + v.chofer.nombre
            : esperaFijo ? `📌 ${v.fijo?.nombre ?? ''} (se le ofrece el ${fechaCorta(cuandoSeOfrece(v))})`
            : v.espera_gestion && v.rechazo ? `❌ Lo rechazó ${v.rechazo.nombre}`
            : urgente ? '⚠️ Falta chofer' : ''}
        </span>
      </div>
      {v.estado === 'finalizado' && (
        <div className="viaje-abajo">
          <span />
          <span className="importe">
            {dinero(totalCobrado(v))} · {(v.cuenta?.nombre || v.cuenta_otro)
              ? `Cta. cte. ${v.cuenta?.nombre ?? v.cuenta_otro}` : FORMAS_PAGO[v.forma_pago]}
          </span>
        </div>
      )}
      {/* El fallido se aprueba viendo el motivo; y aprobado, que no se confunda con uno cobrado (16/12/2026). */}
      {v.estado === 'fallido' && (
        <div className="viaje-fallido">❌ Fallido{v.motivo_fallido ? `: ${v.motivo_fallido}` : ' (sin motivo)'}</div>
      )}
      </>}
    </Caja>
  )
  if (!conTick) return tarjeta

  // El tick va afuera del botón de la tarjeta (tocarlo no abre el viaje).
  return (
    <div className="tarjeta-con-tick">
      {tarjeta}
      <button type="button" className={'tick-aprobar' + (elegido ? ' elegido' : '')} onClick={onTickear}
        aria-label={elegido ? 'Destickear' : v.estado === 'fallido' ? 'Tickear para aprobar el fallido' : 'Tickear para aprobar el pago'} aria-pressed={!!elegido}>✓</button>
    </div>
  )
}

// Los pagos y fallidos para aprobar (21/12/2026, pedido de Lucca): antes de entrar se ve la plata separada, estilo ticket
// (km, peaje, demora y el total que pagó el pasajero), y arriba el día, la hora y el chofer. La nafta es del chofer: va
// aparte, fuera del total. El fallido no tiene plata (SQL 069): en su lugar, el motivo en rojo.
function DatosPorAprobar({ v }) {
  const fallido = v.estado === 'fallido'
  const renglones = [['Km', v.importe ?? 0, true], ['Peaje', v.peaje], ['Demora', v.demora]]
    .filter(([, n, siempre]) => siempre || Number(n) > 0)
  const nafta = Number(v.nafta ?? 0)
  const cuenta = v.cuenta?.nombre || v.cuenta_otro
  const cuando = v.tipo === 'programado' ? v.hora_presentacion : v.hora_asignacion
  return (
    <>
      <div className="viaje-abajo por-aprobar-cuando">
        <span>
          {fechaCorta(cuando)}{' · '}<strong className="viaje-hora-chica">{hora(cuando)}</strong>
          {v.viaje_fijo_id && ' · 🔁'}
        </span>
        <strong className="por-aprobar-chofer">{v.chofer?.nombre ?? ''}</strong>
      </div>
      {fallido ? (
        <div className="ticket-fallido">
          <strong>❌ Fallido</strong>
          <span>{v.motivo_fallido || 'Sin motivo'}</span>
        </div>
      ) : (
        <>
          <div className="ticket">
            {renglones.map(([nombre, n]) => (
              <div key={nombre} className="ticket-renglon"><span>{nombre}</span><span>{dinero(n)}</span></div>
            ))}
            <div className="ticket-renglon ticket-total"><span>Total</span><span>{dinero(totalCobrado(v))}</span></div>
            <div className="ticket-renglon ticket-pago">
              <span>{cuenta ? 'Cta. cte.' : 'Pago'}</span><span>{cuenta || FORMAS_PAGO[v.forma_pago] || ''}</span>
            </div>
          </div>
          {nafta > 0 && (
            <div className="ticket-renglon ticket-nafta"><span>⛽ Nafta</span><span>{dinero(nafta)}</span></div>
          )}
        </>
      )}
    </>
  )
}
