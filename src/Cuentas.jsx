import { useState } from 'react'
import { useArribaAlCambiar } from './atras.js'
import CuentasCorrientes from './CuentasCorrientes.jsx'
import SaldosChoferes from './SaldosChoferes.jsx'
import Facturacion from './Facturacion.jsx'
import CuentasDuenios from './CuentasDuenios.jsx'

// Pestaña "Cuentas" (solo admin): toda la plata de la remisería en un lugar (15/12/2026, para dejar el Excel).
// "Dueños": los dueños de los autos que manejan otros (17/12/2026).
const PARTES = [['clientes', 'Clientes'], ['choferes', 'Choferes'], ['duenios', 'Dueños'], ['facturacion', 'Facturación']]

export default function Cuentas({ onVerViaje }) {
  // "vez" cambia con cada toque: al tocar la parte en la que ya está, vuelve a su lista.
  const [{ parte, vez }, setDonde] = useState({ parte: 'clientes', vez: 0 })
  useArribaAlCambiar(vez)
  return (
    <>
      <div className="partes-cuentas">
        {PARTES.map(([id, texto]) => (
          <button key={id} className={parte === id ? 'activa' : ''} onClick={() => setDonde({ parte: id, vez: vez + 1 })}>{texto}</button>
        ))}
      </div>
      {parte === 'clientes' && <CuentasCorrientes key={vez} onVerViaje={onVerViaje} />}
      {parte === 'choferes' && <SaldosChoferes key={vez} />}
      {parte === 'duenios' && <CuentasDuenios key={vez} />}
      {parte === 'facturacion' && <Facturacion key={vez} />}
    </>
  )
}
