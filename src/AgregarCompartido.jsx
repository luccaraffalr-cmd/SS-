import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase.js'
import { adjuntoDeLink, esUbicacion, leerLink, subirArchivo } from './adjuntos.js'
import { archivoCompartido } from './compartidoApp.js'
import { useAtras } from './atras.js'
import { cuando, recorridoDebajo, tituloViaje } from './viajes.js'
import FormViaje from './FormViaje.jsx'
import { viajeAbierto } from './viajeAbierto.js'
import { normalizar } from './clientes.js'

const PARTES = [['origen', 'Buscar en'], ['destino', 'Destino'], ['observaciones', 'Observaciones']]
const NUEVO = 'nuevo' // en vez de un viaje: crear uno nuevo con lo compartido (2/11/2026)
const ABIERTO = 'abierto' // el viaje que se está cargando, todavía sin guardar (14/12/2026)
const ES_AUDIO = /\.(opus|ogg|oga|mp3|m4a|aac|wav|amr)$/i

// Qué llegó, en palabras.
function queEs(compartido) {
  const a = compartido.archivo
  if (a) {
    if (a.tipo.startsWith('image/')) return '🖼️ Una foto'
    if (a.tipo.startsWith('audio/') || a.tipo === 'application/ogg' || ES_AUDIO.test(a.nombre)) return '🔊 Un audio'
    return `📄 ${a.nombre}`
  }
  const link = leerLink(compartido.texto)
  if (!link) return '📝 Un texto (va a las observaciones)'
  return esUbicacion(link) ? '📍 Una ubicación' : '🔗 Un link'
}

// "Compartir desde WhatsApp" (22/10/2026): WhatsApp → Compartir → Senda Segura abre esta pantalla. Se elige el viaje y la
// parte (Buscar en, Destino u Observaciones) y queda como adjunto de esa parte, igual que con "Agregar" al cargar el viaje.
// Un texto sin link se suma a las observaciones. Solo gestión.
// Desde el 2/11/2026 también se puede crear un viaje nuevo con eso: se abre "Nuevo viaje" con lo compartido ya puesto.
export default function AgregarCompartido({ compartido, perfil, onListo }) {
  useAtras(true, onListo)
  const [viajes, setViajes] = useState(null)
  const [elegido, setElegido] = useState(null) // un viaje, o NUEVO
  const [campo, setCampo] = useState('')
  const [nombre, setNombre] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState(null)
  const [inicial, setInicial] = useState(null) // datos para el viaje nuevo (con esto, se muestra el formulario)
  useAtras(!!inicial, () => setInicial(null))
  // El viaje que estaba cargando o editando antes de compartir (14/12/2026). Se toma al abrir esta pantalla.
  const [abierto] = useState(() => viajeAbierto())
  const [busqueda, setBusqueda] = useState('') // buscador de viajes (14/12/2026)

  const archivo = compartido.archivo
  const link = archivo ? null : leerLink(compartido.texto)
  const soloTexto = !archivo && !link
  const esGestion = perfil.rol !== 'chofer'

  // Viaje nuevo: la parte se elige siempre, también con una ubicación (2/11/2026: sin ninguna marcada de entrada).
  function elegirNuevo() {
    setElegido(NUEVO)
    setCampo('')
  }

  // Al viaje a medio cargar: se suma al formulario y se vuelve a él (se guarda con su botón, como siempre).
  async function agregarAlAbierto() {
    setError('')
    const parte = soloTexto ? 'observaciones' : campo
    if (!parte) return setError('Elegí en qué parte del viaje va.')
    if (soloTexto) {
      abierto.agregar({ texto: compartido.texto.trim() })
      return onListo()
    }
    setEnviando(true)
    try {
      const adjunto = archivo ? await subirArchivo(parte, archivoCompartido(archivo)) : adjuntoDeLink(parte, compartido.texto, nombre)
      const origen = parte === 'origen' && link && esUbicacion(link) ? 'Ubicación compartida (ver 📍)' : ''
      abierto.agregar({ adjunto, origen })
      onListo()
    } catch (e) {
      setError('No se pudo agregar: ' + e.message)
      setEnviando(false)
    }
  }

  async function crear() {
    setError('')
    const parte = soloTexto ? 'observaciones' : campo
    if (!parte) return setError('Elegí en qué parte del viaje va.')
    if (soloTexto) return setInicial({ observaciones: compartido.texto.trim() })
    setEnviando(true)
    try {
      const nuevo = archivo ? await subirArchivo(parte, archivoCompartido(archivo)) : adjuntoDeLink(parte, compartido.texto, nombre)
      // Con una ubicación en "Buscar en", el origen no queda vacío (se puede escribir la dirección encima).
      const origen = parte === 'origen' && link && esUbicacion(link) ? 'Ubicación compartida (ver 📍)' : ''
      setInicial({ origen, adjuntos: [nuevo] })
    } catch (e) {
      setError('No se pudo preparar: ' + e.message)
    }
    setEnviando(false)
  }

  useEffect(() => {
    if (!esGestion || compartido.error) return
    const consulta = supabase.from('viajes')
      .select('id, tipo, estado, origen, destino, cliente_nombre, hora_presentacion, hora_asignacion, chofer:perfiles!viajes_chofer_id_fkey(nombre)')
      .in('estado', ['sin_chofer', 'ofrecido', 'asignado'])
    const suyos = perfil.rol === 'operador' ? consulta.eq('creado_por', perfil.id) : consulta // el operador, solo los que cargó él
    suyos.order('hora_asignacion').limit(500)
      .then(({ data, error }) => {
        if (error) setError('No se pudieron cargar los viajes: ' + error.message)
        setViajes((data ?? []).sort((a, b) =>
          new Date(a.hora_presentacion ?? a.hora_asignacion) - new Date(b.hora_presentacion ?? b.hora_asignacion)))
      })
  }, [esGestion, compartido.error, perfil.id, perfil.rol])

  // Buscador (14/12/2026): por cliente, dirección de búsqueda, destino o chofer, sin importar tildes ni mayúsculas.
  const filtrados = useMemo(() => {
    const q = normalizar(busqueda)
    if (!q) return viajes ?? []
    return (viajes ?? []).filter((v) => normalizar([v.cliente_nombre, v.origen, v.destino, v.chofer?.nombre].join(' ')).includes(q))
  }, [viajes, busqueda])

  const foto = useMemo(() => (archivo?.tipo.startsWith('image/') ? `data:${archivo.tipo};base64,${archivo.base64}` : null),
    [archivo])

  async function agregar() {
    setError('')
    const parte = soloTexto ? 'observaciones' : campo
    if (!parte) return setError('Elegí en qué parte del viaje va.')
    setEnviando(true)
    try {
      // Se lee el viaje de nuevo, por si alguien lo cambió mientras tanto.
      const { data: actual, error: errLeer } = await supabase.from('viajes')
        .select('adjuntos, observaciones').eq('id', elegido.id).single()
      if (errLeer) throw new Error(errLeer.message)
      let cambios
      if (soloTexto) {
        cambios = { observaciones: [actual.observaciones, compartido.texto.trim()].filter(Boolean).join('\n') }
      } else {
        const nuevo = archivo ? await subirArchivo(parte, archivoCompartido(archivo)) : adjuntoDeLink(parte, compartido.texto, nombre)
        cambios = { adjuntos: [...(actual.adjuntos ?? []), nuevo] }
      }
      const { error } = await supabase.from('viajes').update(cambios).eq('id', elegido.id)
      if (error) throw new Error(error.message)
      setHecho(elegido)
    } catch (e) {
      setError('No se pudo agregar: ' + e.message)
    }
    setEnviando(false)
  }

  if (!esGestion || compartido.error) {
    return (
      <main className="pantalla">
        <h1>📎 Compartir</h1>
        <p className="aviso error">
          {compartido.error ? `No se pudo leer lo que compartiste: ${compartido.error}` : 'Solo gestión puede agregar cosas a los viajes.'}
        </p>
      </main>
    )
  }

  if (inicial) {
    return <FormViaje inicial={inicial} esAdmin={perfil.rol === 'admin'} onListo={onListo} onVolver={() => setInicial(null)} />
  }

  if (hecho) {
    return (
      <main className="pantalla">
        <h1>✅ Listo</h1>
        <p className="aviso ok">
          Se agregó al viaje <strong>{tituloViaje(hecho)}</strong>.
          {!soloTexto && hecho.chofer?.nombre && ['ofrecido', 'asignado'].includes(hecho.estado) && (
            <> A {hecho.chofer.nombre} le llega un aviso.</>
          )}
        </p>
        <button className="boton" onClick={onListo}>Listo</button>
      </main>
    )
  }

  return (
    <main className="pantalla">
      <h1>📎 Agregar a un viaje</h1>
      <section className="tarjeta">
        <p className="sin-margen"><strong>{queEs(compartido)}</strong></p>
        {foto && <img className="foto-compartida" src={foto} alt="Foto compartida" />}
        {compartido.texto && <p className="texto-compartido sin-margen">{compartido.texto}</p>}
        {link && !esUbicacion(link) && (
          <label>Nombre (opcional)<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="ej: Autorización" /></label>
        )}
      </section>

      {!elegido ? (
        <section className="tarjeta separada">
          <h2>¿A qué viaje?</h2>
          {abierto && (
            <button type="button" className="opcion-viaje viaje-abierto" onClick={() => { setElegido(ABIERTO); setCampo('') }}>
              <strong className="viaje-titulo">📝 {abierto.esNuevo ? 'Al viaje que estás cargando' : 'Al viaje que tenés abierto'}</strong>
              <span>{abierto.titulo() || 'Todavía sin datos'}</span>
              <small>Volvés a ese viaje con esto agregado (sin guardar todavía).</small>
            </button>
          )}
          <button type="button" className="boton azul-oscuro" onClick={elegirNuevo}>+ Nuevo viaje</button>
          {viajes?.length > 0 && (
            <input type="search" className="buscador-viajes" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
              placeholder="🔍 Buscar por cliente, dirección o chofer" />
          )}
          {viajes === null && <p className="sin-margen">Cargando…</p>}
          {viajes?.length === 0 && <p className="ayuda sin-margen">No hay viajes sin terminar.</p>}
          {viajes?.length > 0 && filtrados.length === 0 && <p className="ayuda sin-margen">Ningún viaje coincide con la búsqueda.</p>}
          <ul className="lista-elegir">
            {filtrados.map((v) => (
              <li key={v.id}>
                <button type="button" className="opcion-viaje" onClick={() => setElegido(v)}>
                  <strong className="viaje-titulo">{tituloViaje(v)}</strong>
                  {recorridoDebajo(v) && <span>{recorridoDebajo(v)}</span>}
                  <small>{cuando(v)}{v.chofer?.nombre ? ` · ${v.chofer.nombre}` : ' · sin chofer'}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="tarjeta separada">
          <h2>Viaje</h2>
          {elegido === NUEVO ? (
            <div className="opcion-viaje elegida"><strong className="viaje-titulo">➕ Viaje nuevo</strong></div>
          ) : elegido === ABIERTO ? (
            <div className="opcion-viaje elegida">
              <strong className="viaje-titulo">📝 {abierto.esNuevo ? 'El viaje que estás cargando' : 'El viaje que tenés abierto'}</strong>
              <span>{abierto.titulo() || 'Todavía sin datos'}</span>
            </div>
          ) : (
            <div className="opcion-viaje elegida">
              <strong className="viaje-titulo">{tituloViaje(elegido)}</strong>
              {recorridoDebajo(elegido) && <span>{recorridoDebajo(elegido)}</span>}
              <small>{cuando(elegido)}</small>
            </div>
          )}
          <button type="button" className="boton secundario" onClick={() => { setElegido(null); setCampo('') }}>Elegir otro viaje</button>
          {!soloTexto && (
            <div>
              <p className="etiqueta-campo">¿En qué parte va?</p>
              <div className="selector-tipo selector-repetir">
                {PARTES.map(([id, texto]) => (
                  <button key={id} type="button" className={campo === id ? 'activo' : ''} onClick={() => setCampo(id)}>{texto}</button>
                ))}
              </div>
            </div>
          )}
          {error && <p className="aviso error sin-margen">{error}</p>}
          {elegido === ABIERTO ? (
            <button type="button" className="boton verde" disabled={enviando} onClick={agregarAlAbierto}>
              {enviando ? 'Agregando…' : 'Agregar y volver al viaje'}
            </button>
          ) : elegido === NUEVO ? (
            <button type="button" className="boton verde" disabled={enviando} onClick={crear}>
              {enviando ? 'Preparando…' : 'Cargar el viaje'}
            </button>
          ) : (
            <button type="button" className="boton verde" disabled={enviando} onClick={agregar}>
              {enviando ? 'Agregando…' : 'Agregar al viaje'}
            </button>
          )}
        </section>
      )}
      {!elegido && error && <p className="aviso error">{error}</p>}
      <button className="boton secundario" onClick={onListo}>Cancelar</button>
    </main>
  )
}
