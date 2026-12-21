import { useEffect, useState } from 'react'

// Modo claro u oscuro (21/12/2026). Cada dispositivo guarda su elección: 'claro', 'oscuro' o 'auto' (igual que el celular,
// y cambia solo cuando cambia el celular). Sin elegir nada, 'auto'. El pasajero (link de seguimiento) siempre va en 'auto'.
// El script de index.html hace lo mismo antes de que se vea la página, para que no aparezca un instante en blanco.
const CLAVE = 'tema'
// Color de la barra del celular: el mismo que la barra de pestañas.
const COLOR_BARRA = { claro: '#1f2937', oscuro: '#1a1f26' }
const celularOscuro = window.matchMedia('(prefers-color-scheme: dark)')
const avisar = new Set()

export function temaElegido() {
  try {
    const t = localStorage.getItem(CLAVE)
    return t === 'claro' || t === 'oscuro' ? t : 'auto'
  } catch {
    return 'auto'
  }
}

function aplicarTema() {
  const elegido = temaElegido()
  const tema = elegido === 'oscuro' || (elegido === 'auto' && celularOscuro.matches) ? 'oscuro' : 'claro'
  document.documentElement.dataset.tema = tema
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[tema])
  avisar.forEach((f) => f(elegido))
}

export function elegirTema(t) {
  try {
    if (t === 'auto') localStorage.removeItem(CLAVE)
    else localStorage.setItem(CLAVE, t)
  } catch { /* sin localStorage: vale hasta que se cierre */ }
  aplicarTema()
}

// Lo elegido, para el selector de ⚙️ Ajustes.
export function useTema() {
  const [elegido, setElegido] = useState(temaElegido)
  useEffect(() => {
    avisar.add(setElegido)
    return () => avisar.delete(setElegido)
  }, [])
  return elegido
}

celularOscuro.addEventListener('change', aplicarTema)
// Cambiado en otra pestaña del mismo navegador.
window.addEventListener('storage', (e) => { if (e.key === CLAVE || e.key === null) aplicarTema() })
aplicarTema()
