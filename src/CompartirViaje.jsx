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

// Logo de WhatsApp (el globo con el teléfono adentro), en blanco.
export function LogoWhatsApp() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="#fff">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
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
        aria-label={titulo} title={titulo} onClick={(e) => e.stopPropagation()}><LogoWhatsApp /></a>
    )
  }
  async function mandar(e) {
    e.stopPropagation()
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
