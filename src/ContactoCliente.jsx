import { useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { telefonoParaWhatsApp } from './clientes.js'
import { LogoWhatsApp } from './CompartirViaje.jsx'
import { MENSAJES_CLIENTE } from './mensajesCliente.js'

// El chofer, en el viaje que está haciendo: llamar al cliente, escribirle por WhatsApp o mandarle un mensaje rápido ya
// escrito (pedido del 16/12/2026). WhatsApp se abre con el mensaje puesto: lo manda el chofer, desde su número.
export default function ContactoCliente({ viaje, perfil, chofer }) {
  const [dni, setDni] = useState(null)
  const numero = telefonoParaWhatsApp(viaje.cliente_telefono)

  // Su DNI (lo pide la guardia de los countries). Si no había señal, al volver.
  useEffect(() => {
    if (!numero) return
    const cargar = () => supabase.from('choferes_privado').select('dni').eq('chofer_id', perfil.id).maybeSingle()
      .then(({ data }) => { if (data) setDni(data.dni) })
    cargar()
    return alCambiarConexion((hay) => { if (hay) cargar() })
  }, [numero, perfil.id])

  if (!viaje.cliente_telefono) return null
  const datos = { nombre: perfil.nombre, modelo: chofer?.auto_modelo, color: chofer?.auto_color, patente: chofer?.patente, dni }
  const link = (texto) => `https://wa.me/${numero}${texto ? '?text=' + encodeURIComponent(texto) : ''}`

  return (
    <div className="contacto-cliente">
      <div className="dato"><small>Teléfono del cliente</small><strong>{viaje.cliente_telefono}</strong></div>
      <div className={numero ? 'dos-columnas' : ''}>
        <a className="boton secundario" href={'tel:' + viaje.cliente_telefono}>📞 Llamar</a>
        {numero && (
          <a className="boton boton-whatsapp" href={link()} target="_blank" rel="noreferrer"><LogoWhatsApp /> WhatsApp</a>
        )}
      </div>
      {numero && (
        <>
          <small className="titulo-mensajes">Mensajes ya escritos (los mandás vos desde WhatsApp):</small>
          <div className="mensajes-rapidos">
            {MENSAJES_CLIENTE.map(([id, texto, armar]) => (
              <a key={id} href={link(armar(datos))} target="_blank" rel="noreferrer">{texto}</a>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
