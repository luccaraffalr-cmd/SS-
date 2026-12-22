import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { crearMapa, puntoMovible } from './mapa.js'
import { dinero } from './viajes.js'
import { useTarifa } from './precios.js'

// Cuentas → 💲 Precios (solo admin; SQL 081, 22/12/2026): qué tan bien viene sugiriendo la app, la lista de precios vigente
// y los lugares conocidos con su punto en el mapa (los que encontró Google quedan "sin revisar" hasta que se miran).
export default function Precios() {
  const tarifa = useTarifa()
  const [acierto, setAcierto] = useState(null)
  const [lugares, setLugares] = useState(null)
  const [abierto, setAbierto] = useState(null) // el lugar que se está revisando
  const [verTodos, setVerTodos] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const [resultado, setResultado] = useState('')
  useAtras(!!abierto, () => setAbierto(null))
  useArriba(abierto?.id)

  async function cargar() {
    const { data, error } = await supabase.from('lugares').select('*').order('revisado').order('usos', { ascending: false })
    if (error) setError('No se pudieron traer los lugares: ' + error.message)
    else setLugares(data)
  }
  useEffect(() => {
    cargar()
    const desde = new Date(Date.now() - 30 * 86400000).toLocaleDateString('sv-SE')
    supabase.rpc('acierto_precios', { p_desde: desde }).then(({ data }) => setAcierto(data ?? []))
  }, [])

  async function sembrar() {
    setError('')
    setResultado('')
    setBuscando(true)
    const { data, error } = await supabase.functions.invoke('precio-viaje', { body: { accion: 'sembrar', cuantos: 50 } })
    setBuscando(false)
    if (error || data?.error) return setError('No se pudo: ' + (data?.error ?? error.message))
    setResultado(`${data.agregados} lugares nuevos` + (data.sinEncontrar ? ` (${data.sinEncontrar} sin encontrar)` : ''))
    cargar()
  }

  if (abierto) return <RevisarLugar lugar={abierto} onListo={() => { setAbierto(null); cargar() }} />

  const sinRevisar = (lugares ?? []).filter((l) => !l.revisado)
  const mostrar = verTodos ? lugares ?? [] : sinRevisar
  const fijos = Object.entries(tarifa?.km_fijos ?? {}).sort((a, b) => a[0] - b[0])
  return (
    <main className="pantalla precios">
      <h1>Precios</h1>

      {acierto?.some((a) => a.viajes > 0) && (
        <div className="tarjeta">
          <h2>Lo sugerido y lo cobrado</h2>
          <small className="texto-dato">Últimos 30 días, sin demora</small>
          {acierto.filter((a) => a.viajes > 0).map((a) => (
            <p key={a.tipo} className="sin-margen">
              {a.tipo === 'km' ? '🗺️ Por km' : '💲 De siempre'}: <strong>{a.acerto} de {a.viajes}</strong> (±10%)
              {' · '}{a.diferencia_promedio > 0 ? '+' : ''}{Number(a.diferencia_promedio).toLocaleString('es-AR')}%
            </p>
          ))}
        </div>
      )}

      {tarifa && (
        <div className="tarjeta separada">
          <h2>Lista de precios</h2>
          <small className="texto-dato">Desde el {tarifa.vigente_desde.split('-').reverse().join('/')}</small>
          <p className="sin-margen">Km: <strong>{dinero(tarifa.por_km)}</strong></p>
          {fijos.length > 0 && (
            <p className="sin-margen texto-dato">{fijos.map(([k, p]) => `${k} km ${dinero(p)}`).join(' · ')}</p>
          )}
          <p className="sin-margen">
            Espera: <strong>{dinero(tarifa.espera_hora)}</strong> la hora, desde {tarifa.espera_desde_min} min, de a {tarifa.espera_fraccion_min} min
          </p>
          {tarifa.adicional_vuelta && <p className="sin-margen">Si vuelve: <strong>{dinero(tarifa.adicional_vuelta)}</strong></p>}
        </div>
      )}

      <div className="tarjeta separada">
        <h2>Lugares {sinRevisar.length > 0 && <span className="cuenta-ambar">{sinRevisar.length} sin revisar</span>}</h2>
        <div className="dos-columnas">
          <button type="button" className={'boton secundario' + (!verTodos ? ' activo' : '')} onClick={() => setVerTodos(false)}>Sin revisar</button>
          <button type="button" className={'boton secundario' + (verTodos ? ' activo' : '')} onClick={() => setVerTodos(true)}>Todos ({lugares?.length ?? 0})</button>
        </div>
        {lugares === null && !error && <p>Cargando…</p>}
        {lugares && mostrar.length === 0 && <p className="sin-margen">{verTodos ? 'No hay lugares.' : 'Están todos revisados.'}</p>}
        <ul className="lista lista-lugares">
          {mostrar.map((l) => (
            <li key={l.id}>
              <button type="button" className="fila" onClick={() => setAbierto(l)}>
                <span>
                  <strong>{l.nombre}</strong>{l.es_base && ' 🏠'}
                  <small className="texto-dato">
                    {l.lat === null ? '❌ Sin ubicar' : l.revisado ? '✓ Revisado' : '📍 ' + (l.google ?? 'Sin revisar')}
                    {l.usos > 0 && ` · ${l.usos} viajes`}
                  </small>
                </span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="boton secundario" disabled={buscando} onClick={sembrar}>
          {buscando ? 'Buscando…' : '🔎 Buscar los lugares más usados'}
        </button>
        {resultado && <p className="aviso ok sin-margen">{resultado}</p>}
        {error && <p className="aviso error">{error}</p>}
      </div>
    </main>
  )
}

// Un lugar: el punto en el mapa (se mueve tocando el mapa o arrastrándolo), el nombre y otras formas de escribirlo.
function RevisarLugar({ lugar, onListo }) {
  const elemento = useRef(null)
  const [punto, setPunto] = useState(lugar.lat === null ? null : { lat: lugar.lat, lng: lugar.lng })
  const [nombre, setNombre] = useState(lugar.nombre)
  const [alias, setAlias] = useState((lugar.alias ?? []).join(', '))
  const [borrando, setBorrando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const mapa = crearMapa(elemento.current)
    if (lugar.lat !== null) mapa.setView([lugar.lat, lugar.lng], 16)
    puntoMovible(mapa, lugar.lat, lugar.lng, (lat, lng) => setPunto({ lat, lng }))
    return () => mapa.remove()
  }, [lugar])

  async function guardar() {
    setError('')
    if (!nombre.trim()) return setError('Escribí el nombre.')
    if (!punto) return setError('Tocá el mapa donde está el lugar.')
    setEnviando(true)
    const { error } = await supabase.from('lugares').update({
      nombre: nombre.trim(), lat: punto.lat, lng: punto.lng, revisado: true,
      alias: alias.split(',').map((a) => a.trim()).filter(Boolean),
    }).eq('id', lugar.id)
    setEnviando(false)
    if (error?.code === '23505') return setError('Ya hay otro lugar con ese nombre.')
    if (error) return setError('No se pudo guardar: ' + error.message)
    onListo()
  }

  async function eliminar() {
    setEnviando(true)
    const { error } = await supabase.from('lugares').delete().eq('id', lugar.id)
    setEnviando(false)
    if (error) return setError('No se pudo eliminar: ' + error.message)
    onListo()
  }

  return (
    <main className="pantalla">
      <h1>{lugar.nombre}</h1>
      {lugar.google && <small className="texto-dato">Google: {lugar.google}</small>}
      <div ref={elemento} className="mapa-lugar" />
      <div className="formulario-apretado">
        <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <label>
          También se escribe
          <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="ej: k41, km 41" />
        </label>
        {error && <p className="aviso error">{error}</p>}
        <button type="button" className="boton verde" disabled={enviando} onClick={guardar}>
          {enviando ? 'Guardando…' : '✓ Está bien'}
        </button>
        {!lugar.es_base && (borrando ? (
          <div className="botonera">
            <p className="sin-margen">¿Eliminar «{lugar.nombre}»?</p>
            <button type="button" className="boton peligro" disabled={enviando} onClick={eliminar}>Sí, eliminar</button>
            <button type="button" className="boton secundario" onClick={() => setBorrando(false)}>No</button>
          </div>
        ) : (
          <button type="button" className="boton secundario" onClick={() => setBorrando(true)}>🗑️ Eliminar</button>
        ))}
      </div>
    </main>
  )
}
