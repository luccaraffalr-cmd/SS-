import { Suspense, useState } from 'react'
import { useArriba, useAtras } from './atras.js'
import CuentasCorrientes from './CuentasCorrientes.jsx'
import SaldosChoferes from './SaldosChoferes.jsx'
import Facturacion from './Facturacion.jsx'
import CuentasDuenios from './CuentasDuenios.jsx'
import { cargarPantalla } from './cargar.js'

// Precios (SQL 081, 22/12/2026): con el mapa, se baja aparte.
const Precios = cargarPantalla(() => import('./Precios.jsx'))

// Pestaña "Cuentas" (solo admin): toda la plata de la remisería en un lugar (15/12/2026, para dejar el Excel).
// Por partes, como la ficha del chofer (17/12/2026): arranca con la lista y se entra a cada una; se vuelve con el botón atrás.
const PARTES = [
  ['clientes', '🧾 Clientes'],
  ['choferes', '🚗 Choferes'],
  ['duenios', '🔑 Dueños de los autos'],
  ['facturacion', '📈 Facturación'],
  ['precios', '💲 Precios'],
]

export default function Cuentas({ onVerViaje }) {
  const [parte, setParte] = useState(null) // null = la lista de partes
  useAtras(!!parte, () => setParte(null))
  useArriba(parte)

  if (parte === 'clientes') return <CuentasCorrientes onVerViaje={onVerViaje} />
  if (parte === 'choferes') return <SaldosChoferes />
  if (parte === 'duenios') return <CuentasDuenios />
  if (parte === 'facturacion') return <Facturacion />
  if (parte === 'precios') return <Suspense fallback={<main className="pantalla"><p>Cargando…</p></main>}><Precios /></Suspense>
  return (
    <main className="pantalla">
      <h1>Cuentas</h1>
      <ul className="lista partes-ficha">
        {PARTES.map(([id, texto]) => (
          <li key={id}>
            <button type="button" className="fila" onClick={() => setParte(id)}>
              <span><strong>{texto}</strong></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
