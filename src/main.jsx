import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import AvisoVersion from './AvisoVersion.jsx'
import ActualizarApp from './ActualizarApp.jsx'
import { cargarPantalla } from './cargar.js'
import './estilos.css'
import './tema.js'
import { registrarServiceWorker } from './notificaciones.js'
import { avisoTocado } from './avisoTocado.js'
import { esAppAndroid } from './ubicacionApp.js'
import { escucharToquesDeAvisos } from './notificacionesApp.js'

// Se bajan aparte (17/12/2026): el pasajero baja solo su seguimiento (con el mapa), sin la app de la remisería.
const App = cargarPantalla(() => import('./App.jsx'))
const Seguimiento = cargarPantalla(() => import('./Seguimiento.jsx'))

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
    {codigoSeguimiento ? <Suspense fallback={null}><Seguimiento codigo={codigoSeguimiento} /></Suspense> : (
      <>
        <AvisoVersion />
        <ActualizarApp />
        <Suspense fallback={<main className="pantalla"><p>Cargando…</p></main>}><App /></Suspense>
      </>
    )}
  </React.StrictMode>,
)
