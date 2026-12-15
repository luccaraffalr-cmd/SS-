import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { textoError } from './estados.js'
import { MESES, dinero, fechaCorta } from './viajes.js'

const entero = (n) => Number(n ?? 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })
const pesos = (n) => '$ ' + entero(n)
const dolares = (n) => (n === null || n === undefined ? '—' : 'US$ ' + entero(n))
const nombreMes = (mes) => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${a}` }
const cuantos = (n) => (n === 1 ? '1 viaje' : `${entero(n)} viajes`)

// Lo que gana la remisería (SQL 067), con las mismas cuentas que la planilla: comisión = (importe + demora) × el % de cada viaje, y en
// dólares, al blue de cada día. Por mes, y adentro de cada mes por día y por chofer.
export default function Facturacion() {
  const [mes, setMes] = useState(null) // null = el actual
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [ver, setVer] = useState('dias')
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let vigente = true
    setError('')
    supabase.rpc('facturacion', mes ? { p_mes: mes } : {}).then(({ data, error }) => {
      if (!vigente) return
      if (error) setError('No se pudo cargar la facturación: ' + textoError(error))
      else setDatos(data)
    })
    return () => { vigente = false }
  }, [mes, recarga])

  if (!datos) {
    return (
      <main className="pantalla">
        <h1>Facturación</h1>
        {error ? (
          <>
            <p className="aviso error">{error}</p>
            <button className="boton secundario" onClick={() => setRecarga(recarga + 1)}>Probar de nuevo</button>
          </>
        ) : <p>Cargando…</p>}
      </main>
    )
  }
  const elegido = datos.meses.find((m) => m.mes === datos.mes)
  const i = datos.meses.indexOf(elegido) // del más nuevo al más viejo
  // El mes recién empezado puede no tener viajes todavía: de ahí se va al último que tenga.
  const anterior = elegido ? datos.meses[i + 1] : datos.meses[0]
  const siguiente = elegido ? datos.meses[i - 1] : null
  const filas = ver === 'dias'
    ? datos.dias.map((d) => ({ ...d, clave: d.dia, titulo: fechaCorta(new Date(d.dia + 'T12:00')) }))
    : datos.choferes.map((c) => ({ ...c, clave: c.id, titulo: c.nombre }))

  return (
    <main className="pantalla">
      <h1>Facturación</h1>
      {error && <p className="aviso error">{error}</p>}
      <div className="elegir-mes">
        <button aria-label="Mes anterior" disabled={!anterior} onClick={() => setMes(anterior.mes)}>‹</button>
        <strong>{nombreMes(datos.mes)}</strong>
        <button aria-label="Mes siguiente" disabled={!siguiente} onClick={() => setMes(siguiente.mes)}>›</button>
      </div>
      {!elegido && <p className="ayuda">Todavía no hay viajes cobrados este mes.</p>}
      {elegido && (
        <>
          <div className="saldo-grande">
            <span>Comisión de la remisería</span>
            <strong>{pesos(elegido.comision)}</strong>
            <span>{dolares(elegido.usd)}</span>
          </div>
          <dl className="filas-cuentas sueltas">
            <div><dt>Promedio por día</dt><dd>{pesos(elegido.comision / elegido.dias)}</dd></div>
            <div><dt>Viajes cobrados</dt><dd>{entero(elegido.viajes)}</dd></div>
            <div><dt>Total de los viajes (sin peajes)</dt><dd>{pesos(elegido.total)}</dd></div>
          </dl>
          <div className="partes-cuentas adentro">
            <button className={ver === 'dias' ? 'activa' : ''} onClick={() => setVer('dias')}>Por día</button>
            <button className={ver === 'choferes' ? 'activa' : ''} onClick={() => setVer('choferes')}>Por chofer</button>
          </div>
          <ul className="movimientos-cuenta">
            {filas.map((f) => (
              <li key={f.clave}>
                <div><strong>{f.titulo}</strong><small className="ayuda">{cuantos(f.viajes)} · total {pesos(f.total)}</small></div>
                <span className="monto-cuenta"><strong>{pesos(f.comision)}</strong><small>{dolares(f.usd)}</small></span>
              </li>
            ))}
          </ul>
        </>
      )}
      {datos.meses.length > 1 && (
        <>
          <h2>Todos los meses</h2>
          <ul className="movimientos-cuenta">
            {datos.meses.map((m) => (
              <li key={m.mes}>
                <div>
                  <button type="button" className="boton-texto" onClick={() => { setMes(m.mes); window.scrollTo(0, 0) }}>{nombreMes(m.mes)}</button>
                  <small className="ayuda">
                    {m.mes === '2026-10-01' && 'Desde el 19 · '}{cuantos(m.viajes)} · {pesos(m.comision / m.dias)} por día
                  </small>
                </div>
                <span className="monto-cuenta"><strong>{pesos(m.comision)}</strong><small>{dolares(m.usd)}</small></span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ayuda">
        {datos.dolar
          ? `Dólares al blue (venta) de cada día. El último: ${dinero(datos.dolar.venta)}, del ${fechaCorta(new Date(datos.dolar.fecha + 'T12:00'))}.`
          : 'La cotización del dólar todavía no llegó: aparece sola en unos minutos.'}
      </p>
    </main>
  )
}
