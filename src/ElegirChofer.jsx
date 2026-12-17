import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

// Orden alfabético por el nombre que se ve, sin importar tildes ni mayúsculas ("Álvaro" va con la A).
export const porNombre = (a, b) => a.trim().localeCompare(b.trim(), 'es', { sensitivity: 'base' })

// Claudia, Lucca y Fernando van siempre últimos, en este orden, en todas las listas para elegir chofer (pedido del 10/12/2026;
// Fernando desde el 17/12/2026, cuando empezó a manejar).
const AL_FINAL = ['aa150835-9686-4b7e-b52c-b7fb3d2e3ffc', '6ddb90af-f59f-4b82-92a5-779cf29014b3',
  '66430d98-cc7c-4d5c-a672-31db726d56b2']
const lugarFijo = (id) => { const i = AL_FINAL.indexOf(id); return i < 0 ? -1 : i }
export const alFinal = (a, b) => lugarFijo(a.id) - lugarFijo(b.id)

// Orden de la lista para elegir chofer (pedido del 10/12/2026). Inmediatos: primero los que están en servicio y
// después los fuera de servicio, cada grupo de la A a la Z. Programados (y viajes fijos): solo de la A a la Z.
// Siempre con Claudia, Lucca y Fernando al final. Los que tienen aviso ("el cliente no lo quiere") quedan en su lugar.
export function ordenarParaElegir(choferes, inmediato = false) {
  const fuera = (c) => (inmediato && c.estado === 'fuera_de_servicio' ? 1 : 0)
  return [...choferes].sort((a, b) => alFinal(a, b) || fuera(a) - fuera(b)
    || porNombre(a.perfiles?.nombre ?? a.nombre, b.perfiles?.nombre ?? b.nombre))
}

// Lista de todos los choferes activos, con su estado, para elegir a quién asignar un viaje (el orden lo pone
// ElegirChofer según el tipo de viaje).
export function useChoferesParaAsignar() {
  const [choferes, setChoferes] = useState([])

  useEffect(() => {
    supabase.from('choferes').select('id, estado, anunciado_en, oculto, perfiles(nombre, activo)')
      .then(({ data }) => setChoferes((data ?? [])
        .filter((c) => c.perfiles?.activo)
        .sort((a, b) => porNombre(a.perfiles.nombre, b.perfiles.nombre))))
  }, [])

  return choferes
}

// Solo el nombre (pedido del 26/10/2026: sin el estado). excluido: el viaje tiene a este chofer en "No ofrecer a"
// (26/10/2026): gestión lo puede elegir igual, con el aviso.
export function textoOpcionChofer(c, excluido = false) {
  return `${excluido ? '⚠️ ' : ''}${c.perfiles.nombre}${excluido ? ' — el cliente no lo quiere' : ''}`
}

// Selector de chofer. valor = id del chofer o '' (sin chofer). excluidos: ids de "No ofrecer a" (se marcan con ⚠️).
// inmediato: el viaje es inmediato (primero los que están en servicio).
export default function ElegirChofer({ valor, onCambiar, choferes, excluidos = [], inmediato = false, textoVacio = 'Sin chofer (asignación automática)' }) {
  return (
    <select value={valor} onChange={(e) => onCambiar(e.target.value)}>
      <option value="">{textoVacio}</option>
      {ordenarParaElegir(choferes, inmediato).map((c) => <option key={c.id} value={c.id}>{textoOpcionChofer(c, excluidos.includes(c.id))}</option>)}
    </select>
  )
}
