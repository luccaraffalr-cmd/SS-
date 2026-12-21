import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { textoError } from './estados.js'
import BotonSalir from './BotonSalir.jsx'
import { Duenio, armarCuentaDeDuenio } from './CuentasDuenios.jsx'

// Lo que ve el dueño de un auto con su usuario (18/12/2026, SQL 079): su saldo, cada chofer por separado, los totales de cada día,
// los pagos, los gastos y los tickets de nafta. Sin clientes, direcciones ni horarios, y sin poder cambiar nada.
export default function CuentaDuenio() {
  const [duenio, setDuenio] = useState(null)
  const [error, setError] = useState('')

  async function cargar() {
    const { data, error } = await supabase.rpc('cuenta_de_duenio')
    if (error) return setError(textoError(error))
    setError('')
    setDuenio(armarCuentaDeDuenio(data))
  }
  useEffect(() => {
    cargar()
    // Al volver a la app, lee de nuevo (por si se anotó algo mientras tanto).
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [])

  return (
    <main className="pantalla">
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!duenio && !error && <p>Cargando…</p>}
      {duenio && <Duenio duenio={duenio} soloVer />}
      <div className="separada"><BotonSalir /></div>
    </main>
  )
}
