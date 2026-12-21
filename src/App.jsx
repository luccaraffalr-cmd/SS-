import { Suspense, useEffect, useState } from 'react'
import { alCambiarConexion, supabase } from './supabase.js'
import { textoError } from './estados.js'
import Ingreso from './Ingreso.jsx'
import { cargarPantalla } from './cargar.js'
import BotonSalir from './BotonSalir.jsx'
import ElegirClave from './ElegirClave.jsx'
import AgregarCompartido from './AgregarCompartido.jsx'
import { alCompartir, leerCompartido } from './compartidoApp.js'
import SinConexion from './SinConexion.jsx'

// Cada uno baja solo su parte (17/12/2026): el chofer no baja las pantallas de gestión.
const Gestion = cargarPantalla(() => import('./Gestion.jsx'))
const Chofer = cargarPantalla(() => import('./Chofer.jsx'))
const CuentaDuenio = cargarPantalla(() => import('./CuentaDuenio.jsx')) // el dueño de un auto: solo su cuenta (18/12/2026)

// Toda la app, con el cartel de "Sin señal" arriba (auditoría del 17/11/2026).
export default function App() {
  return <><SinConexion /><Pantallas /></>
}

function Pantallas() {
  // undefined = todavía cargando; null = sin sesión / sin perfil
  const [sesion, setSesion] = useState(undefined)
  const [perfil, setPerfil] = useState(undefined)
  const [errorPerfil, setErrorPerfil] = useState('') // sin señal al abrir: antes decía "no tiene permiso"
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSesion(data.session))
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => setSesion(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const usuarioId = sesion?.user.id
  useEffect(() => {
    if (!usuarioId) { setPerfil(null); return }
    setPerfil(undefined)
    setErrorPerfil('')
    supabase.from('perfiles').select('*').eq('id', usuarioId).maybeSingle()
      .then(({ data, error }) => {
        if (error) setErrorPerfil(textoError(error))
        else setPerfil(data && data.activo ? data : null)
      })
  }, [usuarioId, intento])
  // Si no se pudo por falta de señal, se reintenta solo cuando vuelve.
  useEffect(() => {
    if (!errorPerfil) return
    return alCambiarConexion((hay) => { if (hay) setIntento((n) => n + 1) })
  }, [errorPerfil])

  // Lo que compartieron desde WhatsApp hacia la app (versión 3): se lee recién con la sesión abierta.
  const [compartido, setCompartido] = useState(null)
  // Solo en esta compu (npm run dev), para probar "Compartir desde WhatsApp" sin el celular.
  if (import.meta.env.DEV) window.simularCompartido = setCompartido
  const conPerfil = !!perfil && !perfil.debe_cambiar_clave && perfil.rol !== 'duenio'
  useEffect(() => {
    if (!conPerfil) return
    const revisar = () => leerCompartido().then((c) => { if (c) setCompartido(c) })
    const dejarDeEscuchar = alCompartir(revisar)
    revisar()
    return dejarDeEscuchar
  }, [conPerfil])

  if (sesion === undefined) return <main className="pantalla"><p>Cargando…</p></main>
  if (!sesion) return <Ingreso />
  if (perfil === undefined) {
    return (
      <main className="pantalla">
        {errorPerfil ? (
          <>
            <p className="aviso error">No se pudo abrir: {errorPerfil}</p>
            <button className="boton" onClick={() => setIntento((n) => n + 1)}>Probar de nuevo</button>
          </>
        ) : <p>Cargando…</p>}
      </main>
    )
  }

  if (!perfil) {
    return (
      <main className="pantalla">
        <h1>Remisería</h1>
        <p className="aviso error">Tu usuario no tiene permiso para usar la app. Hablá con el administrador.</p>
        <BotonSalir />
      </main>
    )
  }

  if (perfil.debe_cambiar_clave) {
    return <ElegirClave perfil={perfil} onListo={() => setPerfil({ ...perfil, debe_cambiar_clave: false })} />
  }
  // Lo compartido va encima, sin cerrar lo de abajo (14/12/2026): así un viaje a medio cargar no se pierde y se le puede
  // sumar lo compartido.
  return (
    <>
      <div hidden={!!compartido}>
        <Suspense fallback={<main className="pantalla"><p>Cargando…</p></main>}>
          {perfil.rol === 'chofer' ? <Chofer perfil={perfil} />
            : perfil.rol === 'duenio' ? <CuentaDuenio perfil={perfil} />
            : <Gestion perfil={perfil} />}
        </Suspense>
      </div>
      {compartido && <AgregarCompartido compartido={compartido} perfil={perfil} onListo={() => setCompartido(null)} />}
    </>
  )
}
