import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import AvisoVersion from './AvisoVersion.jsx'
import ActualizarApp from './ActualizarApp.jsx'
import Seguimiento from './Seguimiento.jsx'
import './estilos.css'
import { registrarServiceWorker } from './notificaciones.js'
import { avisoTocado } from './avisoTocado.js'
import { esAppAndroid } from './ubicacionApp.js'
import { escucharToquesDeAvisos } from './notificacionesApp.js'

// Link de seguimiento del pasajero (/seguir/<código>): página pública, sin usuario ni notificaciones.
const codigoSeguimiento = window.location.pathname.match(/^\/seguir\/([^/]+)/)?.[1]

if (!codigoSeguimiento) {
  registrarServiceWorker()
  // Avisos tocados (11/12/2026): en la app Android los pasa Firebase; en el navegador, sw.js (con un mensaje si la
  // página ya estaba abierta, o con ?aviso=… si la abrió).
  if (esAppAndroid) escucharToquesDeAvisos(avisoTocado)
  navigator.serviceWorker?.addEventListener('message', (e) => avisoTocado(e.data?.avisoTocado))
  const aviso = new URLSearchParams(window.location.search).get('aviso')
  if (aviso) {
    window.history.replaceState(window.history.state, '', window.location.pathname)
    avisoTocado(aviso)
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {codigoSeguimiento ? <Seguimiento codigo={codigoSeguimiento} /> : (
      <>
        <AvisoVersion />
        <ActualizarApp />
        <App />
      </>
    )}
  </React.StrictMode>,
)
