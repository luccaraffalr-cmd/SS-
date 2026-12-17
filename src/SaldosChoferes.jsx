import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { textoError } from './estados.js'
import { dinero } from './viajes.js'
import { armarCuentas, textoSaldo } from './cuentas.js'
import MisCuentas from './MisCuentas.jsx'

// El saldo de todos los choferes en una pantalla (SQL 067). Con los colores de gestión: verde = le debe a la remisería, rojo = la
// remisería le debe. Al tocar uno, sus cuentas completas (las mismas de su ficha), con "Ajustar el saldo".
export default function SaldosChoferes() {
  const [choferes, setChoferes] = useState(null)
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null)

  async function cargar() {
    const { data, error } = await supabase.rpc('saldos_choferes')
    if (error) return setError('No se pudieron cargar los saldos: ' + textoError(error))
    setError('')
    setChoferes(data.map((c) => ({ id: c.id, nombre: c.nombre, activo: c.activo, saldo: armarCuentas(c).saldo }))
      // Los desactivados, solo si quedó algo pendiente.
      .filter((c) => c.activo || Math.abs(c.saldo) > 0.005)
      .sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre)))
  }
  useEffect(() => { cargar() }, [])
  useAtras(!!abierto, () => { setAbierto(null); cargar() })
  useArriba(abierto?.id)

  if (abierto) {
    return <main className="pantalla"><MisCuentas choferId={abierto.id} fijo titulo={abierto.nombre} /></main>
  }
  const deben = choferes?.filter((c) => c.saldo > 0.005) ?? []
  const lesDebemos = choferes?.filter((c) => c.saldo < -0.005) ?? []
  const suma = (lista) => dinero(Math.abs(lista.reduce((s, c) => s + c.saldo, 0)))
  return (
    <main className="pantalla">
      <h1>Saldos de los choferes</h1>
      {error && (
        <>
          <p className="aviso error">{error}</p>
          <button className="boton secundario" onClick={cargar}>Probar de nuevo</button>
        </>
      )}
      {!choferes && !error && <p>Cargando…</p>}
      {choferes && (
        <>
          <div className="dos-saldos">
            <div className="saldo-grande verde"><span>Le deben a la remisería</span><strong>{suma(deben)}</strong></div>
            <div className="saldo-grande rojo"><span>La remisería les debe</span><strong>{suma(lesDebemos)}</strong></div>
          </div>
          <ul className="lista">
            {choferes.map((c) => (
              <li key={c.id}>
                <button className={'fila' + (c.activo ? '' : ' inactivo')} onClick={() => setAbierto(c)}>
                  <span><strong>{c.nombre}</strong>{!c.activo && <small>Desactivado</small>}</span>
                  <span className={'saldo-fila' + (c.saldo > 0.005 ? ' verde' : c.saldo < -0.005 ? ' rojo' : '')}>
                    <small>{textoSaldo(c.saldo, { vos: false })}</small>
                    {Math.abs(c.saldo) > 0.005 && <strong>{dinero(Math.abs(c.saldo))}</strong>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
