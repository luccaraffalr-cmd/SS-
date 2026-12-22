import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { crearCapa, crearMapa, dibujarRuta } from './mapa.js'
import { decodificarCamino, textoKm } from './precios.js'
import { dinero } from './viajes.js'

// Precio por km de un viaje, con el mapa (SQL 081, 22/12/2026): los km que se cobran (el viaje + desde la base hasta la
// punta más cercana), el precio con la tarifa, y los lugares que encontró Google sin revisar o que no encontró.
// ruta: la que guarda la función precio-viaje (viajes.ruta; los caminos se traen aparte con viajeId) o la que devuelve al
// calcular antes de guardar (con los caminos). conMapa: false = solo el texto.
export default function RutaPrecio({ km, precio, ruta, viajeId = null, conMapa = true }) {
  const elemento = useRef(null)
  const mapa = useRef(null)
  const capa = useRef(null)
  const [guardados, setGuardados] = useState(null)
  useEffect(() => {
    if (!conMapa || !viajeId || ruta?.caminos || km === null || km === undefined) return
    supabase.rpc('camino_viaje', { p_viaje: viajeId }).then(({ data }) => setGuardados(data ?? []))
  }, [viajeId, ruta, km, conMapa])
  const crudos = ruta?.caminos ?? guardados
  const caminos = useMemo(() => (crudos ?? []).map((c) => (c ? decodificarCamino(c) : null)), [crudos])

  useEffect(() => {
    if (!conMapa || !ruta || !elemento.current) return
    if (!mapa.current) {
      mapa.current = crearMapa(elemento.current)
      capa.current = crearCapa(mapa.current)
    }
    capa.current.clearLayers()
    const area = dibujarRuta(capa.current, ruta, caminos)
    if (area) mapa.current.fitBounds(area, { padding: [24, 24], maxZoom: 15 })
  }, [ruta, caminos, conMapa])

  if (!ruta) return null
  const dudosos = [ruta.origen, ruta.destino].filter((l) => l && l.lat !== null && l.revisado === false)
  const faltan = ruta.faltan ?? []
  return (
    <div className="ruta-precio">
      {km !== null && km !== undefined && (
        <p className="sin-margen">
          🗺️ <strong>{textoKm(km)}</strong> → <strong>{dinero(precio)}</strong>
          {ruta.km_viaje !== undefined && (
            <small className="texto-dato"> (viaje {textoKm(ruta.km_viaje)} + base {textoKm(ruta.km_base)})</small>
          )}
        </p>
      )}
      {faltan.map((f) => <small key={f} className="texto-alerta">📍 No encontré «{f}»</small>)}
      {dudosos.map((l) => <small key={l.nombre} className="texto-dato">📍 «{l.nombre}» sin revisar</small>)}
      {conMapa && (km !== null && km !== undefined) && <div ref={elemento} className="mapa-ruta" />}
    </div>
  )
}
