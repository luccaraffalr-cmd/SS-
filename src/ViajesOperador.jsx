import { useCallback, useEffect, useRef, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { textoError } from './estados.js'
import { useArriba, useAtras } from './atras.js'
import FormViaje from './FormViaje.jsx'
import TarjetaViaje, { CONSULTA_VIAJES } from './TarjetaViaje.jsx'
import MisAvisos from './MisAvisos.jsx'
import BotonSalir from './BotonSalir.jsx'

// Pantalla "Viajes" del operador (17/12/2026: quien queda de noche, solo para cargar viajes): "+ Nuevo viaje" y los que
// cargó él mientras están en marcha, para corregirlos, pasarlos a otro chofer o eliminarlos. Sin plata, filtros ni viajes
// de otros (SQL 072: la base tampoco se los da). Cuando el viaje termina, desaparece de su lista.
// abrir ({ id }): el viaje de un aviso tocado.
export default function ViajesOperador({ perfil, abrir = null }) {
  const [viajes, setViajes] = useState(null)
  const [editando, setEditando] = useState(null) // null = lista; 'nuevo'; o el id de un viaje
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ahora, setAhora] = useState(Date.now())
  const ultimoPedido = useRef(0)

  const cargar = useCallback(async () => {
    const pedido = ++ultimoPedido.current
    const { data, error } = await supabase.from('viajes').select(CONSULTA_VIAJES)
      .eq('creado_por', perfil.id).in('estado', ['sin_chofer', 'ofrecido', 'asignado'])
      .order('hora_asignacion').order('id')
    if (pedido !== ultimoPedido.current) return
    setError(error ? textoError(error) : '')
    if (!error) setViajes(data) // sin señal: se queda la lista que ya estaba a la vista
  }, [perfil.id])

  useEffect(() => {
    cargar()
    const canal = supabase.channel('operador-viajes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viajes', filter: `creado_por=eq.${perfil.id}` }, cargar)
      .subscribe()
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) cargar() })
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 5 * 1000) // en segundo plano, no
    // Pasa al siguiente las ofertas vencidas, y vuelve a leer: cuando un viaje termina, la base deja de dárselo y no avisa.
    const revisar = setInterval(async () => {
      if (document.hidden) return
      await supabase.rpc('revisar_asignaciones')
      cargar()
    }, 20 * 1000)
    return () => {
      supabase.removeChannel(canal)
      dejarDeEscuchar()
      document.removeEventListener('visibilitychange', alVolver)
      clearInterval(reloj)
      clearInterval(revisar)
    }
  }, [perfil.id, cargar])

  useEffect(() => { if (abrir?.id) { setAviso(''); setEditando(abrir.id) } }, [abrir])
  useAtras(editando !== null, () => { setEditando(null); cargar() })
  useArriba(editando)

  // El viaje abierto que terminó (o lo eliminó un admin) se cierra solo: ya no se puede cambiar.
  const abierto = typeof editando === 'number' ? viajes?.find((v) => v.id === editando) : null
  const yaNoEsta = typeof editando === 'number' && viajes !== null && !abierto
  useEffect(() => {
    if (!yaNoEsta) return
    setEditando(null)
    setAviso('Ese viaje ya terminó o se eliminó.')
  }, [yaNoEsta])

  if (editando === 'nuevo' || abierto) {
    return <FormViaje key={editando} viaje={abierto} onListo={() => { setEditando(null); cargar() }} />
  }

  return (
    <main className="pantalla">
      <h1>Viajes</h1>
      <button className="boton grande" onClick={() => { setAviso(''); setEditando('nuevo') }}>+ Nuevo viaje</button>
      {aviso && <p className="aviso separada">{aviso}</p>}
      {error && <p className="aviso error separada">No se pudieron cargar los viajes: {error}</p>}

      <h2 className="separada">Los que cargaste</h2>
      {viajes === null && !error && <p>Cargando…</p>}
      {viajes?.length === 0 && <p className="ayuda">No tenés viajes en marcha.</p>}
      <ul className="lista">
        {viajes?.map((v) => (
          <li key={v.id}>
            <TarjetaViaje v={v} ahora={ahora} mostrarFecha onAbrir={() => { setAviso(''); setEditando(v.id) }} />
          </li>
        ))}
      </ul>

      <MisAvisos perfil={perfil} desplegable />
      <div className="separada"><BotonSalir /></div>
    </main>
  )
}
