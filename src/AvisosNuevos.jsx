import { useCallback, useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'

// Los avisos que cambian algo de sus viajes, como cartel arriba de todo en la pantalla del chofer, hasta que toque
// "Entendido" (auditoría del 17/11/2026: solo llegaban como notificación del celular, y si no la veía no se enteraba).
// Lo que ya entendió se recuerda en el celular. Necesita el SQL 055 (sin él no trae nada, sin error).
const TIPOS = ['🔄', '❌', '⌛'] // Cambió tu viaje, Se anuló tu viaje, Se te pasó el viaje
const HORAS_ATRAS = 12
const PRIMERA_VEZ_HORAS = 2 // la primera vez en este celular, solo los de las últimas 2 horas

function leerEntendido(clave) {
  try { return Number(localStorage.getItem(clave)) || null } catch { return null }
}

export default function AvisosNuevos({ perfil }) {
  const clave = 'avisos-entendidos-' + perfil.id
  const [avisos, setAvisos] = useState([])

  const cargar = useCallback(async () => {
    const desde = new Date(Date.now() - HORAS_ATRAS * 3600 * 1000)
    const { data, error } = await supabase.from('avisos').select('id, titulo, cuerpo, creado_en')
      .eq('chofer_id', perfil.id).gte('creado_en', desde.toISOString()).order('id')
    if (error) return // sin señal: queda lo que había
    const entendido = leerEntendido(clave)
    const primeraVez = Date.now() - PRIMERA_VEZ_HORAS * 3600 * 1000
    setAvisos(data.filter((a) => TIPOS.some((t) => a.titulo.startsWith(t))
      && (entendido ? a.id > entendido : new Date(a.creado_en).getTime() >= primeraVez)))
  }, [perfil.id, clave])

  useEffect(() => {
    cargar()
    const canal = supabase.channel('avisos-nuevos')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'avisos', filter: `chofer_id=eq.${perfil.id}` }, cargar)
      .subscribe()
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) cargar() })
    return () => {
      supabase.removeChannel(canal)
      document.removeEventListener('visibilitychange', alVolver)
      dejarDeEscuchar()
    }
  }, [perfil.id, cargar])

  function entendido() {
    try { localStorage.setItem(clave, String(avisos.at(-1).id)) } catch { /* sin lugar: se vuelve a mostrar */ }
    setAvisos([])
  }

  if (avisos.length === 0) return null
  return (
    <section className="tarjeta separada avisos-nuevos" role="alert">
      {avisos.map((a) => (
        <div key={a.id} className="aviso-nuevo">
          <strong>{a.titulo}</strong>
          <span>{a.cuerpo}</span>
          <small>{new Date(a.creado_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}</small>
        </div>
      ))}
      <button type="button" className="boton" onClick={entendido}>Entendido</button>
    </section>
  )
}
