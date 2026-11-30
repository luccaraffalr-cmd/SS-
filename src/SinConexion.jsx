import { useEffect, useState } from 'react'
import { alCambiarConexion, conexionActual, probarConexion } from './supabase.js'

// Cartel rojo fijo arriba mientras no hay señal (en una sola línea, para que entre en el celular) (auditoría del 17/11/2026). Mientras está, cada 10 segundos prueba si
// volvió; al volver, desaparece solo y las pantallas se vuelven a cargar (cada una escucha alCambiarConexion).
export default function SinConexion() {
  const [hay, setHay] = useState(conexionActual())

  useEffect(() => alCambiarConexion(setHay), [])
  useEffect(() => { document.body.classList.toggle('sin-senal', !hay) }, [hay])

  useEffect(() => {
    if (hay) return
    const probar = setInterval(probarConexion, 10 * 1000)
    return () => clearInterval(probar)
  }, [hay])

  if (hay) return null
  return (
    <div className="sin-conexion" role="alert">
      📵 Sin señal: no se guarda nada
    </div>
  )
}
