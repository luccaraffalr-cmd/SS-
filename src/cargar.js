import { createElement, lazy } from 'react'

// Pantallas que se bajan aparte (17/12/2026, para que la app abra más rápido): el pasajero baja solo su seguimiento, el chofer
// no baja las pantallas de gestión, y el mapa se baja recién al usarlo.
// Si se publicó una versión nueva con la app abierta, el pedazo viejo ya no está en el servidor: se recarga la página una vez
// (trae la versión nueva). Si vuelve a fallar (sin señal), un botón para probar de nuevo.
const MARCA = 'recargo-por-version'

export function cargarPantalla(importar) {
  return lazy(() => importar().then(
    (modulo) => { sessionStorage.removeItem(MARCA); return modulo },
    () => {
      if (!sessionStorage.getItem(MARCA)) {
        sessionStorage.setItem(MARCA, '1')
        window.location.reload()
        return new Promise(() => {}) // hasta que recarga
      }
      sessionStorage.removeItem(MARCA)
      return { default: NoSePudoCargar }
    },
  ))
}

function NoSePudoCargar() {
  return createElement('main', { className: 'pantalla' },
    createElement('p', { className: 'aviso error' }, 'No se pudo cargar. Revisá tu internet.'),
    createElement('button', { className: 'boton', onClick: () => window.location.reload() }, 'Probar de nuevo'))
}
