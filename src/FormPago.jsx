import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { FORMAS_PAGO, FORMAS_PAGO_VIEJAS, dinero, leerImporte } from './viajes.js'
import { precioEspera, precioPorKm, useTarifa } from './precios.js'

// Importe que hace preguntar "¿Seguro?" antes de guardar (decidido el 23/11/2026): 0 o más de $ 100.000.
const IMPORTE_RARO = 100000
const esImporteRaro = (n) => n === 0 || n > IMPORTE_RARO

const textoInicial = (n) => (n === null || n === undefined ? '' : String(n))

// Borrador del pago (auditoría del 17/11/2026): lo escrito se guarda en el celular, así no se pierde si se corta la señal,
// se cierra la app o se apaga la pantalla. Se borra al guardar el pago.
function leerBorrador(clave) {
  if (!clave) return null
  try { return JSON.parse(localStorage.getItem(clave)) } catch { return null }
}

// Importe + forma de pago (+ cuenta corriente si corresponde: una de la lista u "Otro" con el nombre).
// Además, como el formulario de la planilla: demora y peaje (se cobran aparte) y nafta (lo que cargó el chofer).
// onGuardar(importe, forma, cuenta, otro, { demora, peaje, nafta, destino? }) devuelve una promesa con el texto del error,
// o nada si salió bien. Los que manejan un auto que no es suyo no cargan la nafta acá: van a "⛽ Cargué nafta" con el ticket
// (17/12/2026, SQL 073); el campo solo aparece si el viaje ya tenía nafta. choferId: el del viaje (sin él, el que está usando la app). pedirDestino (chofer): muestra el destino para que lo corrija si el cliente cambió (15/12/2026); si el
// viaje se cargó sin destino, lo tiene que escribir (26/10/2026). Se manda solo si lo cambió: así no pisa un cambio de gestión.
// precioDe (el viaje; SQL 081, 22/12/2026): km (los del mapa, para corregir) y minutos de espera, y la app arma el precio:
// el de siempre (viaje guardado) o por km, más la espera (va a "Demora"). El importe viene escrito y se puede cambiar.
export default function FormPago({
  importeInicial = '', formaInicial = '', cuentaInicial = null, otroInicial = '',
  demoraInicial = null, peajeInicial = null, naftaInicial = null, pedirDestino = false, destinoInicial = '',
  sugerida = false, // cuentaInicial es la del cliente del viaje (pagoSugerido), no una ya guardada
  textoBoton = 'Guardar pago', onGuardar, onCancelar, borrador = null, choferId = null, precioDe = null,
  precioLibre = false, // gestión, desde el viaje: el candado del precio no la frena
}) {
  const [guardado] = useState(() => leerBorrador(borrador))
  const tarifa = useTarifa()
  const [km, setKm] = useState(guardado?.km ?? textoInicial(precioDe?.km ?? precioDe?.km_previstos))
  const [espera, setEspera] = useState(guardado?.espera ?? textoInicial(precioDe?.espera_min))
  // El importe lo pone la app (lo sugerido) hasta que se escribe a mano.
  const [importeTocado, setImporteTocado] = useState(!!guardado?.importe || (precioDe?.importe ?? null) !== null)
  // null = no lo tocó: vale el del viaje (aunque gestión lo cambie con esta pantalla abierta).
  const [destinoEscrito, setDestinoEscrito] = useState(guardado?.destino || null)
  const destinoDeAntes = (destinoInicial ?? '').trim()
  const destino = destinoEscrito ?? destinoDeAntes
  const cambioElDestino = destino.trim() !== destinoDeAntes
  const [importe, setImporte] = useState(guardado?.importe ?? textoInicial(importeInicial))
  const [forma, setForma] = useState(guardado?.forma ?? formaInicial ?? '')
  // id de la cuenta, 'otro' o '' (sin elegir)
  const [cuenta, setCuenta] = useState(guardado?.cuenta ?? (cuentaInicial ? String(cuentaInicial) : otroInicial ? 'otro' : ''))
  const [otro, setOtro] = useState(guardado?.otro ?? otroInicial ?? '')
  const [extras, setExtras] = useState(guardado?.extras ?? {
    demora: textoInicial(demoraInicial), peaje: textoInicial(peajeInicial), nafta: textoInicial(naftaInicial),
  })
  const [verExtras, setVerExtras] = useState(!!(demoraInicial || peajeInicial || naftaInicial
    || guardado?.extras?.demora || guardado?.extras?.peaje || guardado?.extras?.nafta))
  const [cuentas, setCuentas] = useState([])
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [preguntaImporte, setPreguntaImporte] = useState(false) // "¿Seguro que fueron $ X?"
  const [naftaAparte, setNaftaAparte] = useState(false)
  // Ticket: el precio sugerido del viaje cuenta de entrada; si no tiene, los km.
  const precioSugerido = precioDe?.precio ?? null
  const [modo, setModo] = useState(guardado?.modo ?? (precioSugerido !== null ? 'sugerido' : 'km'))
  // Precio fijo (candado, SQL 086, 23/12/2026): es el arreglado con el cliente y no se cambia, salvo que cambie el destino.
  const fijo = !precioLibre && !!precioDe?.precio_fijo && precioSugerido !== null && !cambioElDestino
  // Las barritas que ya se agregaron (demora, peaje, nafta).
  // "Volvió a entrar" (SQL 085, 23/12/2026): cada vuelta suma el adicional de la lista al precio del viaje.
  const [vueltas, setVueltas] = useState(guardado?.vueltas ?? precioDe?.vueltas ?? 0)
  const [abiertos, setAbiertos] = useState(() => guardado?.abiertos ?? [
    ...((guardado?.espera ?? precioDe?.espera_min ?? null) !== null || demoraInicial ? ['demora'] : []),
    ...(peajeInicial ? ['peaje'] : []), ...(naftaInicial ? ['nafta'] : []),
  ])

  useEffect(() => {
    let vigente = true
    ;(async () => {
      const id = choferId ?? (await supabase.auth.getSession()).data.session?.user?.id
      if (!id) return
      const { data } = await supabase.from('comisiones').select('parte_duenio').eq('chofer_id', id).maybeSingle()
      if (vigente) setNaftaAparte(data?.parte_duenio !== null && data?.parte_duenio !== undefined)
    })()
    return () => { vigente = false }
  }, [choferId])

  useEffect(() => {
    supabase.from('cuentas_corrientes').select('id, nombre, tipo').eq('activo', true).order('nombre')
      .then(({ data }) => {
        setCuentas(data ?? [])
        // La de una empresa, elegida de entrada (si todavía no tocó ninguna forma de pago).
        if (sugerida && data?.some((c) => c.id === cuentaInicial && c.tipo === 'empresa')) setForma((f) => f || 'cuenta_corriente')
      })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda el borrador y, al cambiar algo, saca el error anterior (antes quedaba hasta volver a tocar el botón).
  useEffect(() => {
    setError('')
    setPreguntaImporte(false)
    if (!borrador) return
    try { localStorage.setItem(borrador, JSON.stringify({ destino: destinoEscrito, importe, forma, cuenta, otro, extras, km, espera, modo, abiertos, vueltas })) } catch { /* sin lugar */ }
  }, [borrador, destinoEscrito, importe, forma, cuenta, otro, extras, km, espera, modo, abiertos, vueltas])

  // Ticket (22/12/2026): el precio sugerido del viaje (si lo tiene) o el de los km. El que cuenta es el "modo"; el otro se ve
  // en gris ("provisorio" el de km) y tocándolo pasa a contar. El monto del que cuenta se puede escribir a mano.
  const kmNum = km.trim() === '' ? null : leerImporte(km)
  const porKm = tarifa && kmNum !== null ? precioPorKm(kmNum, tarifa) : null
  const sugerido = (fijo || modo === 'sugerido') && precioSugerido !== null ? precioSugerido : porKm
  useEffect(() => {
    if (!importeTocado && sugerido !== null) setImporte(String(Number(sugerido)))
  }, [sugerido, importeTocado])
  useEffect(() => {
    if (fijo) setImporteTocado(false) // vuelve a ser el precio fijo (y si cambia el destino, arranca del sugerido)
  }, [fijo])
  const adicional = Number(tarifa?.adicional_vuelta ?? 0)
  const plataVueltas = vueltas * adicional
  // Al editar un pago con vueltas, el importe guardado ya las incluye: se separan cuando llega la lista de precios.
  const separoVueltas = useRef(!!guardado || !(precioDe?.vueltas > 0) || (precioDe?.importe ?? null) === null)
  useEffect(() => {
    if (separoVueltas.current || !tarifa) return
    separoVueltas.current = true
    setImporte((i) => { const n = leerImporte(i); return n === null ? i : String(n - plataVueltas) })
  }, [tarifa]) // eslint-disable-line react-hooks/exhaustive-deps
  const elegir = (m) => { setModo(m); setImporteTocado(false) }
  const esperaMin = espera.trim() === '' ? null : Number(espera.replace(/\D/g, ''))
  // La espera va en minutos y la app pone la demora en plata; una demora vieja cargada en plata (sin minutos) sigue en plata.
  const demoraEnPlata = !tarifa || (espera.trim() === '' && extras.demora.trim() !== '')
  function cambiarEspera(texto) {
    setEspera(texto)
    const p = tarifa ? precioEspera(Number(texto.replace(/\D/g, '')), tarifa).precio : 0
    setExtras((x) => ({ ...x, demora: p > 0 ? String(p) : '' }))
  }

  const cambiarExtra = (campo) => (e) => setExtras({ ...extras, [campo]: e.target.value })
  // Vacío = no hubo (null); si escribió algo que no es un número, undefined.
  const leerExtra = (texto) => (texto.trim() === '' ? null : leerImporte(texto) ?? undefined)

  async function guardar(seguro = false) {
    setError('')
    setPreguntaImporte(false)
    if (pedirDestino && !destino.trim()) return setError('Escribí a dónde lo llevaste (el destino).')
    const escrito = fijo ? Number(precioSugerido) : leerImporte(importe)
    if (escrito === null) return setError('Escribí el importe (solo números).')
    const n = escrito + plataVueltas  // el adicional de las vueltas va dentro del importe
    const demora = leerExtra(extras.demora), peaje = leerExtra(extras.peaje), nafta = leerExtra(extras.nafta)
    if (demora === undefined) return setError('La demora tiene que ser un número.')
    if (peaje === undefined) return setError('El peaje tiene que ser un número.')
    if (nafta === undefined) return setError('La nafta tiene que ser un número.')
    if (!forma) return setError('Elegí la forma de pago.')
    const esCuenta = forma === 'cuenta_corriente'
    if (esCuenta && !cuenta) return setError('Elegí a qué cuenta corriente va.')
    if (esCuenta && cuenta === 'otro' && !otro.trim()) return setError('Escribí el nombre del cliente.')
    if (esImporteRaro(n) && !seguro) return setPreguntaImporte(true)
    setEnviando(true)
    const err = await onGuardar(n, forma,
      esCuenta && cuenta !== 'otro' ? Number(cuenta) : null,
      esCuenta && cuenta === 'otro' ? otro.trim() : null,
      { demora, peaje, nafta, ...(pedirDestino && cambioElDestino ? { destino: destino.trim() } : {}) })
    if (!err && precioDe?.id && (kmNum !== null || esperaMin !== null || vueltas !== (precioDe.vueltas ?? 0))) {
      // Los km y la espera que cargó (para comparar lo previsto con lo cobrado). Si falla, el pago ya quedó guardado.
      await supabase.rpc('anotar_km_espera', { p_viaje: precioDe.id, p_km: kmNum, p_espera_min: esperaMin, p_vueltas: vueltas })
    }
    setEnviando(false)
    if (err) return setError(err)
    if (borrador) try { localStorage.removeItem(borrador) } catch { /* nada */ }
  }

  // Lo que paga el pasajero en total (la nafta es un gasto del chofer, no se le cobra).
  const importeNum = fijo ? Number(precioSugerido) : leerImporte(importe) ?? 0
  const demoraNum = leerImporte(extras.demora) ?? 0
  const peajeNum = leerImporte(extras.peaje) ?? 0
  const total = importeNum + plataVueltas + demoraNum + peajeNum
  const conNafta = !naftaAparte || extras.nafta.trim() !== ''

  return (
    <div className="form-pago">
      {pedirDestino && (
        <label>
          ¿A dónde lo llevaste? {destinoDeAntes ? '(si fue a otro lado, cambialo)' : '(el viaje no tenía destino)'}
          <input className="campo-destino" value={destino} onChange={(e) => setDestinoEscrito(e.target.value)}
            placeholder="ej: Hospital Italiano" />
          {destinoDeAntes && cambioElDestino && <small className="ayuda">Antes decía: {destinoDeAntes}</small>}
        </label>
      )}
      {precioDe ? (
        <TicketPago {...{ km, setKm, kmNum, porKm, precioSugerido, modo, elegir, importe, total, abiertos, vueltas, setVueltas, adicional, fijo,
          setAbiertos, espera, cambiarEspera, demoraEnPlata, extras, cambiarExtra, demoraNum, peajeNum, setImporte, setImporteTocado }} />
      ) : (<>
      <label>
        Importe del viaje
        <input inputMode="decimal" placeholder="$" value={importe} onChange={(e) => { setImporte(e.target.value); setImporteTocado(true) }} />
      </label>
      {/* Cómo se va a guardar lo que escribió (que se note si puso un punto o un cero de más). */}
      {importe.trim() !== '' && (
        <small className="ayuda sin-margen">
          {leerImporte(importe) === null ? 'Escribí solo números (ej: 12500).' : <>Se va a guardar: <strong>{dinero(importeNum)}</strong></>}
        </small>
      )}
      {verExtras ? (
        <>
          <div className="extras-pago">
            <label>Demora<input inputMode="decimal" placeholder="$" value={extras.demora} onChange={cambiarExtra('demora')} /></label>
            <label>Peaje<input inputMode="decimal" placeholder="$" value={extras.peaje} onChange={cambiarExtra('peaje')} /></label>
            {conNafta && <label>Nafta/gas<input inputMode="decimal" placeholder="$" value={extras.nafta} onChange={cambiarExtra('nafta')} /></label>}
          </div>
          {(demoraNum > 0 || peajeNum > 0) && importeNum > 0 && <small className="ayuda sin-margen">Total que pagó el pasajero: <strong>{dinero(total)}</strong></small>}
          {/* Se puede volver a cerrar si no escribió nada (auditoría del 17/11/2026). */}
          {!extras.demora.trim() && !extras.peaje.trim() && !extras.nafta.trim() && (
            <button type="button" className="boton-texto" onClick={() => setVerExtras(false)}>Cerrar demora, peaje{conNafta ? ' y nafta' : ''}</button>
          )}
        </>
      ) : (
        <button type="button" className="boton secundario" onClick={() => setVerExtras(true)}>
          {conNafta ? '+ Agregar demora, peaje o nafta' : '+ Agregar demora o peaje'}
        </button>
      )}
      </>)}
      <div className="formas-pago">
        {Object.entries(FORMAS_PAGO).filter(([id]) => !FORMAS_PAGO_VIEJAS.includes(id) || id === formaInicial).map(([id, texto]) => (
          <button key={id} type="button" className={forma === id ? 'activo' : ''} onClick={() => setForma(id)}>{texto}</button>
        ))}
      </div>
      {forma === 'cuenta_corriente' && (
        <label>
          ¿A qué cuenta corriente?
          <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
            <option value="">Elegir…</option>
            {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            <option value="otro">Otro (escribir el nombre)</option>
          </select>
        </label>
      )}
      {forma === 'cuenta_corriente' && cuenta === 'otro' && (
        <label>
          Nombre del cliente
          <input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="ej: Juan Pérez" />
        </label>
      )}
      {error && <p className="aviso error">{error}</p>}
      {preguntaImporte ? (
        <div className="aviso error pregunta-importe">
          <p className="sin-margen">
            {importeNum === 0 ? <>El importe es <strong>$ 0</strong>. ¿Seguro que el viaje no se cobró?</>
              : <>¿Seguro que el viaje fue de <strong>{dinero(importeNum)}</strong>? Fijate que no sobre un cero.</>}
          </p>
          <button type="button" className="boton verde" disabled={enviando} onClick={() => guardar(true)}>
            {enviando ? 'Guardando…' : `Sí, es ${dinero(importeNum)}`}
          </button>
          <button type="button" className="boton secundario" onClick={() => setPreguntaImporte(false)}>No, corregir</button>
        </div>
      ) : (
        <button type="button" className="boton verde" disabled={enviando} onClick={() => guardar()}>
          {enviando ? 'Guardando…' : textoBoton}
        </button>
      )}
    </div>
  )
}

// El pago en formato ticket (22/12/2026, pedido del usuario): renglón de los km con su precio a la derecha (arriba, el precio
// sugerido si el viaje lo tiene, que es solo una sugerencia: al escribir los km pasa a contar el de km), barritas celestes con un + para agregar demora (en minutos), peaje y "volvió a entrar", y el total.
// La nafta salió del ticket el 23/12/2026 (si el pago ya tenía, se guarda igual). "Volvió a entrar" se suma las veces que haga falta.
const BARRITAS = [['demora', 'Demora'], ['peaje', 'Peaje']]

function TicketPago({ km, setKm, kmNum, porKm, precioSugerido, modo, elegir, importe, total, abiertos, vueltas, setVueltas, adicional, fijo,
  setAbiertos, espera, cambiarEspera, demoraEnPlata, extras, cambiarExtra, demoraNum, peajeNum, setImporte, setImporteTocado }) {
  const cuentaKm = !fijo && (modo === 'km' || precioSugerido === null)
  // El monto del renglón que cuenta: se escribe a mano.
  const monto = (
    <input className="monto-ticket" inputMode="decimal" aria-label="Importe" value={importe}
      onChange={(e) => { setImporte(e.target.value); setImporteTocado(true) }} />
  )
  const barritas = BARRITAS
  // El chofer también puede escribir el total (22/12/2026): el importe es el total menos la demora y el peaje.
  const [totalEscrito, setTotalEscrito] = useState(null)
  function escribirTotal(texto) {
    setTotalEscrito(texto)
    const n = leerImporte(texto)
    setImporte(n === null ? texto : String(n - demoraNum - peajeNum - vueltas * adicional))
    setImporteTocado(true)
  }
  return (
    <div className="ticket ticket-cargar">
      {fijo ? (
        <div className="ticket-renglon">
          <span>Precio fijo 🔒</span><span className="monto-fijo">{dinero(precioSugerido)}</span>
        </div>
      ) : precioSugerido !== null && (
        <div className={'ticket-renglon' + (cuentaKm ? ' apagado' : '')}>
          <span>Precio sugerido</span>
          {cuentaKm
            ? <button type="button" className="monto-apagado" onClick={() => elegir('sugerido')}>{dinero(precioSugerido)}</button>
            : monto}
        </div>
      )}
      <div className={'ticket-renglon' + (cuentaKm ? '' : ' apagado')}>
        <span className="con-cajita">
          Km <input className="cajita" inputMode="decimal" aria-label="Km" value={km}
            onChange={(e) => { setKm(e.target.value); if (!cuentaKm && !fijo) elegir('km') }} />
        </span>
        {fijo ? null : cuentaKm ? monto : (
          <button type="button" className="monto-apagado" onClick={() => elegir('km')}>
            {porKm !== null ? <>{dinero(porKm)} <small>provisorio</small></> : '—'}
          </button>
        )}
      </div>
      {km.trim() !== '' && kmNum === null && <small className="texto-alerta">Los km tienen que ser un número.</small>}
      {importe.trim() !== '' && leerImporte(importe) === null && <small className="texto-alerta">El importe tiene que ser un número.</small>}
      {barritas.filter(([id]) => abiertos.includes(id)).map(([id, nombre]) => (
        <div key={id} className="ticket-renglon">
          <span className="con-cajita">
            {nombre}
            {id === 'demora' && !demoraEnPlata ? (
              <><input className="cajita" inputMode="numeric" aria-label="Minutos de demora" value={espera}
                onChange={(e) => cambiarEspera(e.target.value)} autoFocus={espera === ''} /> min</>
            ) : (
              <input className="cajita ancha" inputMode="decimal" placeholder="$" aria-label={nombre} value={extras[id]}
                onChange={cambiarExtra(id)} autoFocus={extras[id] === ''} />
            )}
          </span>
          {id === 'demora' && !demoraEnPlata ? (
            // La plata de la demora la pone la app con los minutos, pero se puede escribir otra.
            <input className="monto-ticket chico" inputMode="decimal" placeholder="$" aria-label="Plata de la demora"
              value={extras.demora} onChange={cambiarExtra('demora')} />
          ) : <span>{id === 'demora' ? (demoraNum > 0 ? dinero(demoraNum) : '') : (peajeNum > 0 ? dinero(peajeNum) : '')}</span>}
        </div>
      ))}
      {barritas.filter(([id]) => !abiertos.includes(id)).map(([id, nombre]) => (
        <button key={id} type="button" className="barrita-agregar" onClick={() => setAbiertos([...abiertos, id])}>
          <span>{nombre}</span><span className="mas" aria-hidden="true" />
        </button>
      ))}
      {Array.from({ length: vueltas }, (_, i) => (
        <div key={'vuelta' + i} className="ticket-renglon">
          <span className="con-cajita">
            Volvió a entrar
            <button type="button" className="sacar-renglon" aria-label="Sacar" onClick={() => setVueltas(vueltas - 1)}>✕</button>
          </span>
          <span>{dinero(adicional)}</span>
        </div>
      ))}
      {adicional > 0 && (
        <button type="button" className="barrita-agregar" onClick={() => setVueltas(vueltas + 1)}>
          <span>Volvió a entrar</span><span className="mas" aria-hidden="true" />
        </button>
      )}
      <div className="ticket-renglon ticket-total">
        <span>Total</span>
        {fijo ? <span>{dinero(total)}</span> : (
          <input className="monto-ticket total" inputMode="decimal" aria-label="Total"
            value={totalEscrito ?? String(total)} onChange={(e) => escribirTotal(e.target.value)}
            onBlur={() => setTotalEscrito(null)} />
        )}
      </div>
    </div>
  )
}
