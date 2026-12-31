import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { urlFotoAuto } from './fotos.js'
import { fechaCorta, formatoDni, hora } from './viajes.js'
import { cuantoTiempo } from './estados.js'
import { crearMapa, crearMarcador, iconoAuto } from './mapa.js'

const CADA_CUANTO = 5 * 1000
// Ubicación más vieja que esto: no se dibuja el auto (auditoría del 17/11/2026: se veía donde estuvo hace 42 días).
const UBICACION_VIEJA = 10 * 60 // segundos
const sinUbicacion = (d) => d.lat == null || d.segundos == null || d.segundos > UBICACION_VIEJA

// Lo que avisa el chofer desde su app (SQL 088).
const AVISOS = {
  cinco_minutos: '⏱️ Tu chofer llega en 5 minutos',
  demora: '⏳ Tu chofer viene con un poco de demora',
  llegue: '📍 Tu chofer ya llegó y te está esperando',
}

// Qué dice la barra de abajo según lo que devuelve el servidor.
function textos(d) {
  if (!d) return ['Cargando…', '']
  if (d.estado === 'inexistente') return ['Link no válido', 'Pedile uno nuevo a la remisería.']
  // Eliminado o fallido (SQL 055).
  if (d.cancelado) return ['Este viaje se canceló', 'Si tenés dudas, comunicate con la remisería.']
  if (d.estado === 'terminado' && d.chofer) return ['Viaje terminado', 'Ya no se ve el auto en el mapa. Los datos del chofer siguen acá.']
  if (d.estado === 'terminado') return ['Viaje terminado', 'Este link ya no muestra el auto.']
  // El chofer todavía no salió a buscarlo (link mandado antes, 26/10/2026): la fecha y la hora, sin mapa.
  if (d.estado === 'esperando' && d.tipo === 'programado' && d.presentacion) {
    return [`Tu viaje: ${fechaCorta(d.presentacion)} a las ${hora(d.presentacion)}`,
      'Cuando el chofer salga a buscarte, acá vas a ver el auto en el mapa.']
  }
  if (d.estado === 'esperando' || d.estado === 'sin_chofer') {
    return ['Buscando chofer', 'Cuando un chofer salga a buscarte, acá vas a ver el auto en el mapa.']
  }
  if (sinUbicacion(d)) return ['Tu chofer ya salió', 'Todavía no tenemos su ubicación: el auto aparece acá apenas llegue.']
  if (d.segundos > 120) return ['Última ubicación conocida', `Sin señal hace ${cuantoTiempo(d.segundos * 1000)}.`]
  if (d.velocidad > 4) return ['Tu remis está en camino', `${d.velocidad} km/h`]
  return ['Tu remis está detenido', 'Actualizado recién.']
}

// Página pública del link de seguimiento (/seguir/<código>): el pasajero no necesita usuario.
export default function Seguimiento({ codigo }) {
  const elementoMapa = useRef(null)
  const mapa = useRef(null)
  const marcador = useRef(null)
  const seguir = useRef(true) // si el pasajero mueve el mapa, deja de centrarlo solo
  const [datos, setDatos] = useState(null)
  const [fotoGrande, setFotoGrande] = useState(false)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    document.title = 'Tu remis · Senda Segura'
    mapa.current = crearMapa(elementoMapa.current)
    mapa.current.on('dragstart', () => { seguir.current = false })
    return () => { mapa.current.remove(); mapa.current = null; marcador.current = null }
  }, [])

  useEffect(() => {
    let activo = true
    async function actualizar() {
      const { data, error } = await supabase.rpc('ver_seguimiento', { codigo })
      if (!activo || error) return
      setDatos(data)
      if (data.estado !== 'activo' || sinUbicacion(data)) {
        marcador.current?.remove()
        marcador.current = null
        return
      }
      if (!marcador.current) {
        marcador.current = crearMarcador(data.lat, data.lon, iconoAuto()).addTo(mapa.current)
        mapa.current.setView([data.lat, data.lon], 16)
      } else {
        marcador.current.setLatLng([data.lat, data.lon])
        if (seguir.current) mapa.current.panTo([data.lat, data.lon])
      }
    }
    actualizar()
    const intervalo = setInterval(actualizar, CADA_CUANTO)
    return () => { activo = false; clearInterval(intervalo) }
  }, [codigo])

  function centrar() {
    seguir.current = true
    if (marcador.current) mapa.current.setView(marcador.current.getLatLng(), 16)
  }

  async function copiarAlias() {
    try {
      await navigator.clipboard.writeText(datos.alias)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 1500)
    } catch { /* sin permiso para copiar: el alias queda a la vista */ }
  }

  const [titulo, detalle] = textos(datos)
  const auto = [datos?.modelo, datos?.color].filter(Boolean).join(' · ')

  return (
    <div className="seguimiento">
      {/* Arriba, el nombre y el logo de la remisería (pedido del 10/12/2026) */}
      <header className="seguimiento-marca">
        <img src="/logo-senda-segura.png" alt="" />
        <strong>Senda Segura</strong>
      </header>
      <div ref={elementoMapa} className="seguimiento-mapa" />
      <div className="seguimiento-barra">
        {/* El último aviso del chofer (31/12/2026, SQL 088): así no hace falta que le escriba por WhatsApp. */}
        {datos?.estado === 'activo' && AVISOS[datos.aviso] && (
          <div className={'seguimiento-aviso ' + datos.aviso}>
            <strong>{AVISOS[datos.aviso]}</strong>
            <small>Avisó a las {hora(datos.aviso_en)}</small>
          </div>
        )}
        {(datos?.estado === 'activo' || (['esperando', 'terminado'].includes(datos?.estado) && datos.chofer)) && (
          <div className="seguimiento-auto">
            {datos.foto && (
              <button type="button" className="seguimiento-foto" onClick={() => setFotoGrande(true)} aria-label="Ver la foto del auto en grande">
                <img src={urlFotoAuto(datos.foto)} alt="Foto del auto" />
                <span>🔍</span>
              </button>
            )}
            <div>
              <strong>{datos.chofer}</strong>
              {auto && <span>{auto}</span>}
              {datos.patente && <span className="patente">{datos.patente}</span>}
              {datos.dni && <span>DNI {formatoDni(datos.dni)}</span>}
            </div>
          </div>
        )}
        {['activo', 'terminado'].includes(datos?.estado) && datos.alias && (
          <div className="seguimiento-alias">
            <span>Alias: <strong>{datos.alias}</strong></span>
            <button type="button" className="boton" onClick={copiarAlias}>{copiado ? 'Copiado ✅' : 'Copiar'}</button>
          </div>
        )}
        <div className="seguimiento-estado">
          <div>
            <strong>{titulo}</strong>
            <small>{detalle}</small>
          </div>
          {datos?.estado === 'activo' && !sinUbicacion(datos) && <button className="boton" onClick={centrar}>Centrar</button>}
        </div>
      </div>
      {fotoGrande && datos?.foto && (
        <button type="button" className="foto-pantalla-completa" onClick={() => setFotoGrande(false)} aria-label="Cerrar la foto">
          <img src={urlFotoAuto(datos.foto)} alt="Foto del auto" />
          <span>Tocá para cerrar</span>
        </button>
      )}
    </div>
  )
}
