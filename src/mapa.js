import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const CENTRO_INICIAL = [-34.65, -58.79]

// sinSenal y MINUTOS_SIN_SENAL están en estados.js (17/12/2026): así la pestaña Choferes no baja el mapa entero.
export { MINUTOS_SIN_SENAL, sinSenal } from './estados.js'

// Crea un mapa de OpenStreetMap dentro de un elemento de la página.
export function crearMapa(elemento) {
  const mapa = L.map(elemento).setView(CENTRO_INICIAL, 13)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap',
  }).addTo(mapa)
  return mapa
}

const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// Marcador del auto: 🚕 con el nombre abajo (opcional). `clase` le da el color (estado del chofer).
export function iconoAuto(nombre, clase = '') {
  return L.divIcon({
    className: 'marcador-auto ' + clase,
    html: '🚕' + (nombre ? `<b>${escapar(nombre)}</b>` : ''),
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  })
}

// De celeste (principio del viaje) a azul oscuro (final): así se distingue la ida de la vuelta por la misma calle.
function colorDelTramo(fraccion) {
  const desde = [56, 189, 248], hasta = [30, 41, 120]
  return `rgb(${desde.map((x, i) => Math.round(x + (hasta[i] - x) * fraccion)).join(',')})`
}

// Recorrido de un viaje en una capa del mapa (se puede borrar y volver a dibujar). puntos: [[lat, lon]…];
// paradas: [{ lat, lon, minutos, texto }] (detenido 3 minutos o más, en rojo). Devuelve el área para encuadrarlo.
export function dibujarRecorrido(capa, puntos, paradas, enCurso) {
  const tramos = Math.min(40, puntos.length - 1)
  for (let t = 0; t < tramos; t++) {
    const desde = Math.floor((t * (puntos.length - 1)) / tramos)
    const hasta = Math.floor(((t + 1) * (puntos.length - 1)) / tramos)
    L.polyline(puntos.slice(desde, hasta + 1), {
      color: colorDelTramo(tramos === 1 ? 0 : t / (tramos - 1)), weight: 5, opacity: 0.9,
    }).addTo(capa)
  }
  for (const p of paradas) {
    L.circleMarker([p.lat, p.lon], {
      radius: Math.min(14, 7 + p.minutos / 3), color: '#991b1b', weight: 2, fillColor: '#ef4444', fillOpacity: 0.85,
    }).bindPopup(escapar(p.texto)).addTo(capa)
  }
  const marca = (texto) => L.divIcon({ className: 'marca-recorrido', html: texto, iconSize: [26, 26], iconAnchor: [13, 13] })
  L.marker(puntos[0], { icon: marca('🟢') }).addTo(capa)
  L.marker(puntos[puntos.length - 1], { icon: enCurso ? iconoAuto('') : marca('🏁') }).addTo(capa)
  return L.latLngBounds(puntos)
}

export const crearCapa = (mapa) => L.layerGroup().addTo(mapa)

export function crearMarcador(lat, lon, icono) {
  return L.marker([lat, lon], { icon: icono })
}

// Precio por km (SQL 081, 22/12/2026): la base, el origen, el destino y los caminos que se cobran (el de la base hasta la
// punta más cercana, en gris, y el del viaje, en azul). caminos: [[[lat, lng]…] | null, …]. Devuelve el área para encuadrar.
export function dibujarRuta(capa, ruta, caminos) {
  const marca = (texto) => L.divIcon({ className: 'marca-recorrido', html: texto, iconSize: [26, 26], iconAnchor: [13, 13] })
  const puntos = []
  caminos.forEach((camino, i) => {
    if (!camino?.length) return
    L.polyline(camino, { color: i === 1 ? '#1d4ed8' : '#6b7280', weight: i === 1 ? 5 : 4, opacity: 0.85, dashArray: i === 1 ? null : '6 6' }).addTo(capa)
    puntos.push(...camino)
  })
  const poner = (p, texto, titulo) => {
    if (p?.lat === null || p?.lat === undefined) return
    L.marker([p.lat, p.lng], { icon: marca(texto) }).bindPopup(escapar(titulo)).addTo(capa)
    puntos.push([p.lat, p.lng])
  }
  poner(ruta.base, '🏠', 'Base')
  poner(ruta.origen, '🟢', ruta.origen?.nombre ?? 'Origen')
  poner(ruta.destino, '🏁', ruta.destino?.nombre ?? 'Destino')
  return puntos.length ? L.latLngBounds(puntos) : null
}

// Un punto que se puede mover (tocando el mapa o arrastrándolo): para ubicar un lugar. onMover(lat, lng).
export function puntoMovible(mapa, lat, lng, onMover) {
  const marca = L.marker([lat ?? CENTRO_INICIAL[0], lng ?? CENTRO_INICIAL[1]], {
    draggable: true, icon: L.divIcon({ className: 'marca-recorrido punto-lugar', html: '📍', iconSize: [32, 32], iconAnchor: [16, 30] }),
  }).addTo(mapa)
  marca.on('dragend', () => { const p = marca.getLatLng(); onMover(p.lat, p.lng) })
  mapa.on('click', (e) => { marca.setLatLng(e.latlng); onMover(e.latlng.lat, e.latlng.lng) })
  return marca
}
