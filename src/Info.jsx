import { useState } from 'react'

// La "i" de info (17/12/2026): la app no explica qué hace cada cosa, salvo lo vital, charlado con el usuario, que va acá:
// una "i" chiquita al lado del título, y el texto aparece recién si la tocan.
export default function Info({ children }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <span className="info">
      <button type="button" className={'boton-info' + (abierto ? ' abierto' : '')} aria-label="Más información"
        aria-expanded={abierto} onClick={(e) => { e.preventDefault(); setAbierto(!abierto) }}>i</button>
      {abierto && <small className="info-texto">{children}</small>}
    </span>
  )
}
