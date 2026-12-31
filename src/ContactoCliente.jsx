import { useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { telefonoParaWhatsApp } from './clientes.js'
import { LogoWhatsApp } from './CompartirViaje.jsx'
import { AVISOS_LINK, MENSAJES_CLIENTE, mensajeProximoViaje } from './mensajesCliente.js'
import { textoError } from './estados.js'
import { hora } from './viajes.js'

// El chofer, en el viaje que está haciendo: llamar al cliente, escribirle por WhatsApp o mandarle un mensaje rápido ya
// escrito (pedido del 16/12/2026). WhatsApp se abre con el mensaje puesto: lo manda el chofer, desde su número.
// Desde el 31/12/2026 (SQL 088): si el viaje tiene link de seguimiento, "En 5 minutos llego", "Estoy con demora" y "Ya estoy"
// van por el link, sin WhatsApp (había clientes que después le pedían los viajes al chofer y no a la remisería), y el chofer
// ve si el cliente ya lo vio. WhatsApp queda para cuando haga falta, con "Para tu próximo viaje" para mandar al final.
export default function ContactoCliente({ viaje, perfil, chofer }) {
  const [dni, setDni] = useState(null)
  const [telefonoRemiseria, setTelefonoRemiseria] = useState(null)
  const numero = telefonoParaWhatsApp(viaje.cliente_telefono)
  const conLink = !!viaje.codigo_seguimiento

  // Su DNI (lo pide la guardia de los countries) y el número de la remisería. Si no había señal, al volver.
  useEffect(() => {
    if (!numero) return
    const cargar = () => {
      supabase.from('choferes_privado').select('dni').eq('chofer_id', perfil.id).maybeSingle()
        .then(({ data }) => { if (data) setDni(data.dni) })
      supabase.from('config_app').select('telefono_remiseria').limit(1).maybeSingle()
        .then(({ data }) => { if (data?.telefono_remiseria) setTelefonoRemiseria(data.telefono_remiseria) })
    }
    cargar()
    return alCambiarConexion((hay) => { if (hay) cargar() })
  }, [numero, perfil.id])

  if (!conLink && !viaje.cliente_telefono) return null
  const datos = { nombre: perfil.nombre, modelo: chofer?.auto_modelo, color: chofer?.auto_color, patente: chofer?.patente, dni }
  const link = (texto) => `https://wa.me/${numero}${texto ? '?text=' + encodeURIComponent(texto) : ''}`
  // Con link, los avisos que van por el link no se repiten por WhatsApp.
  const mensajes = MENSAJES_CLIENTE.filter(([id]) => !conLink || !AVISOS_LINK[id])

  return (
    <div className="contacto-cliente">
      {conLink && <AvisosPorLink viaje={viaje} />}
      {viaje.cliente_telefono && (
        <>
          <div className="dato"><small>Teléfono del cliente</small><strong>{viaje.cliente_telefono}</strong></div>
          <div className={numero ? 'dos-columnas' : ''}>
            <a className="boton secundario" href={'tel:' + viaje.cliente_telefono}>📞 Llamar</a>
            {numero && (
              <a className="boton boton-whatsapp" href={link()} target="_blank" rel="noreferrer"><LogoWhatsApp /> WhatsApp</a>
            )}
          </div>
        </>
      )}
      {numero && (
        <>
          <small className="titulo-mensajes">Mensajes ya escritos</small>
          <div className="mensajes-rapidos">
            {mensajes.map(([id, texto, armar]) => (
              <a key={id} href={link(armar(datos))} target="_blank" rel="noreferrer">{texto}</a>
            ))}
            {telefonoRemiseria && (
              <a href={link(mensajeProximoViaje(telefonoRemiseria))} target="_blank" rel="noreferrer">🙏 Para tu próximo viaje</a>
            )}
          </div>
        </>
      )}
    </div>
  )
}

// Los avisos por el link y el último que mandó, con si el cliente ya lo vio (llega al instante).
function AvisosPorLink({ viaje }) {
  const [ultimo, setUltimo] = useState(null)
  const [mandando, setMandando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // Solo los de esta vez que salió a hacerlo (si se lo sacaron a otro, no los de aquel).
    const cargar = () => supabase.from('avisos_cliente').select('*').eq('viaje_id', viaje.id)
      .gte('creado_en', viaje.iniciado_en).order('creado_en', { ascending: false }).limit(1)
      .then(({ data }) => { if (data) setUltimo(data[0] ?? null) })
    cargar()
    const canal = supabase.channel('avisos-cliente-' + viaje.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'avisos_cliente', filter: `viaje_id=eq.${viaje.id}` }, cargar)
      .subscribe()
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) cargar() })
    return () => { supabase.removeChannel(canal); dejarDeEscuchar() }
  }, [viaje.id, viaje.iniciado_en])

  async function avisar(aviso) {
    setError('')
    setMandando(true)
    const { data, error } = await supabase.rpc('avisar_cliente', { p_viaje: viaje.id, p_aviso: aviso })
    setMandando(false)
    if (error) setError('No se pudo avisar: ' + textoError(error))
    else setUltimo(data)
  }

  return (
    <>
      <small className="titulo-mensajes">Avisar en el link</small>
      <div className="avisos-link">
        {Object.entries(AVISOS_LINK).map(([id, texto]) => (
          <button key={id} type="button" disabled={mandando} onClick={() => avisar(id)}>{texto}</button>
        ))}
      </div>
      {ultimo && (
        <p className="aviso-mandado sin-margen">
          {AVISOS_LINK[ultimo.aviso]} · {hora(ultimo.creado_en)} ·{' '}
          {ultimo.visto_en ? <strong className="visto">✓ Lo vio</strong> : 'Todavía no lo vio'}
        </p>
      )}
      {error && <p className="aviso error sin-margen">{error}</p>}
    </>
  )
}
