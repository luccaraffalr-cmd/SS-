import { useState } from 'react'
import { supabase } from './supabase.js'
import { fechaCorta, hora } from './viajes.js'
import { telefonoParaWhatsApp } from './clientes.js'

const linkDe = (codigo) => `${window.location.origin}/seguir/${codigo}`

// El mensaje para el pasajero: si es un programado que todavía no salió (link mandado antes, 26/10/2026), con la fecha.
function mensajeDe(link, viaje) {
  if (viaje.tipo === 'programado' && !viaje.iniciado_en && viaje.hora_presentacion) {
    return `Tu remis del ${fechaCorta(viaje.hora_presentacion)} a las ${hora(viaje.hora_presentacion)}: `
      + `con este link vas a poder seguirlo cuando salga a buscarte: ${link}`
  }
  return `Tu remis está en camino. Seguilo acá: ${link}`
}
// Con un teléfono que sirve, abre directo el chat del cliente (2/11/2026); si no, WhatsApp pregunta a quién mandarlo.
const urlWhatsApp = (link, viaje) => 'https://wa.me/' + (telefonoParaWhatsApp(viaje.cliente_telefono) ?? '')
  + '?text=' + encodeURIComponent(mensajeDe(link, viaje))

// Abre un link afuera de la app (como tocar un link): en la app Android, WhatsApp se abre solo.
function abrirAfuera(url) {
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.rel = 'noreferrer'
  a.click()
}

// ¿Se le puede mandar el link al pasajero? Con chofer, o en los programados desde que se cargan (26/10/2026),
// mientras el viaje no terminó.
export const sePuedeCompartir = (v) => ['sin_chofer', 'ofrecido', 'asignado'].includes(v.estado)
  && (!!v.chofer_id || v.tipo === 'programado')

// Logo de WhatsApp (globo con el teléfono), en blanco.
export function LogoWhatsApp() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path fill="none" stroke="#fff" strokeWidth="1.9" strokeLinejoin="round"
        d="M12 2.9a9.1 9.1 0 0 0-7.85 13.7L3 21l4.5-1.15A9.1 9.1 0 1 0 12 2.9z" />
      <path fill="#fff" d="M9.1 7.3c.22 0 .44 0 .62.48l.82 1.95c.08.2.04.42-.1.6l-.55.66c-.12.13-.2.3-.05.55.42.75 1.02 1.45
        1.72 1.97.6.43 1.12.65 1.42.76.22.08.4.03.53-.12l.63-.78c.16-.2.33-.22.55-.13l1.85.9c.22.1.38.17.43.28.07.2.07.88-.22
        1.62-.3.73-1.6 1.33-2.2 1.36-.57.04-1.2.22-3.75-.82-2.63-1.08-4.25-3.82-4.38-4-.12-.18-1.03-1.38-1.03-2.68
        0-1.3.68-1.93.93-2.2.24-.27.53-.33.7-.33z" />
    </svg>
  )
}

// Botoncito verde de WhatsApp en la tarjeta del viaje (lista y calendario de gestión; pedido del 10/12/2026): manda el
// link sin entrar al viaje. Si el viaje todavía no tiene link, lo genera al tocarlo.
export function BotonWhatsApp({ viaje }) {
  const [codigo, setCodigo] = useState(viaje.codigo_seguimiento)
  const [generando, setGenerando] = useState(false)
  const titulo = 'Mandar el link del viaje por WhatsApp'
  if (codigo) {
    return (
      <a className="whatsapp-tarjeta" href={urlWhatsApp(linkDe(codigo), viaje)} target="_blank" rel="noreferrer"
        aria-label={titulo} title={titulo}><LogoWhatsApp /></a>
    )
  }
  async function mandar() {
    setGenerando(true)
    const { data, error } = await supabase.rpc('compartir_viaje', { viaje: viaje.id })
    setGenerando(false)
    if (error) { window.alert('No se pudo generar el link: ' + error.message); return }
    setCodigo(data)
    abrirAfuera(urlWhatsApp(linkDe(data), viaje))
  }
  return (
    <button type="button" className="whatsapp-tarjeta" disabled={generando} onClick={mandar}
      aria-label={titulo} title={titulo}><LogoWhatsApp /></button>
  )
}

// Gestión: link de seguimiento de un viaje para mandárselo al pasajero. Directamente "WhatsApp" o "Copiar link"
// (pedido del 22/10/2026): el link se genera solo la primera vez que se toca uno de los dos.
export default function CompartirViaje({ viaje }) {
  const [codigo, setCodigo] = useState(viaje.codigo_seguimiento)
  const [error, setError] = useState('')
  const [copiado, setCopiado] = useState(false)
  const [generando, setGenerando] = useState(false)
  const link = codigo ? linkDe(codigo) : ''

  // Devuelve el link (generándolo si todavía no existe) o null si no se pudo.
  async function obtenerLink() {
    if (codigo) return link
    setError('')
    setGenerando(true)
    const { data, error } = await supabase.rpc('compartir_viaje', { viaje: viaje.id })
    setGenerando(false)
    if (error) { setError('No se pudo generar el link: ' + error.message); return null }
    setCodigo(data)
    return linkDe(data)
  }

  async function mandarPorWhatsApp() {
    const nuevo = await obtenerLink()
    if (nuevo) abrirAfuera(urlWhatsApp(nuevo, viaje))
  }

  async function copiar() {
    const nuevo = await obtenerLink()
    if (!nuevo) return
    try {
      await navigator.clipboard.writeText(nuevo)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 3000) // 3 segundos, que se llegue a ver (auditoría del 17/11/2026)
    } catch {
      setError('No se pudo copiar. Mantené apretado el link de abajo para copiarlo a mano.')
    }
  }

  return (
    <div className="tarjeta separada">
      <h2>📍 Seguimiento para el pasajero</h2>
      <p className="ayuda sin-margen">
        Un link con el mapa del auto en vivo, la foto, el modelo y la patente. Al terminar el viaje deja de mostrar el mapa (siguen el chofer y sus datos para transferir); si se elimina, dice que se canceló.
        {viaje.tipo === 'programado' && !viaje.iniciado_en
          && ' Lo podés mandar desde ya: hasta que el chofer salga a buscarlo, muestra la fecha y la hora (sin el mapa).'}
        {telefonoParaWhatsApp(viaje.cliente_telefono) && ` "WhatsApp" abre directo el chat con ${viaje.cliente_telefono}.`}
      </p>
      <div className="dos-columnas">
        {codigo ? (
          <a className="boton verde" href={urlWhatsApp(link, viaje)} target="_blank" rel="noreferrer">WhatsApp</a>
        ) : (
          <button type="button" className="boton verde" disabled={generando} onClick={mandarPorWhatsApp}>
            {generando ? 'Generando…' : 'WhatsApp'}
          </button>
        )}
        <button type="button" className="boton secundario" disabled={generando} onClick={copiar}>
          {copiado ? 'Copiado ✅' : 'Copiar link'}
        </button>
      </div>
      {link && <a className="link-seguimiento" href={link} target="_blank" rel="noreferrer">{link}</a>}
      {error && <p className="aviso error">{error}</p>}
    </div>
  )
}
