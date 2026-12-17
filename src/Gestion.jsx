import { Suspense, useEffect, useMemo, useState, useRef } from 'react'
import { supabase } from './supabase.js'
import { useArribaAlCambiar } from './atras.js'
import BotonSalir from './BotonSalir.jsx'
import ActivarNotificaciones from './ActivarNotificaciones.jsx'
import MisAvisos from './MisAvisos.jsx'
import { esAppAndroid } from './ubicacionApp.js'
import { sonarConLaAppAbierta } from './notificacionesApp.js'
import Usuarios from './Usuarios.jsx'
import Choferes from './Choferes.jsx'
import Chofer from './Chofer.jsx'
import Viajes from './Viajes.jsx'
import ViajesOperador from './ViajesOperador.jsx'
import Cuentas from './Cuentas.jsx'
import Clientes from './Clientes.jsx'
import { cargarPantalla } from './cargar.js'
import AlertaSinChofer from './AlertaSinChofer.jsx'
import { NOMBRE_ROL } from './usuarios.js'
import { alTocarAviso, avisoAtendido, destinoDelAviso } from './avisoTocado.js'

// El mapa (Leaflet) se baja recién al abrir la pestaña (17/12/2026).
const Mapa = cargarPantalla(() => import('./Mapa.jsx'))

// Panel de gestión. Los admins, todo; el operador (17/12/2026: quien queda de noche), solo "Viajes" (los que carga él,
// ViajesOperador) y "Manejar". El que también maneja (SQL 058, 2/12/2026) tiene además la pestaña "Manejar": la
// misma pantalla que los choferes.
export default function Gestion({ perfil }) {
  const esAdmin = perfil.rol === 'admin'
  const [seccion, setSeccion] = useState('viajes')

  // Mapa va siempre al final de todo (pedido del 21/10/2026; para todos desde el 5/12/2026). Clientes, al lado de Viajes
  // (2/11/2026). "Manejar", justo antes de Mapa (5/12/2026).
  const pestanas = esAdmin
    ? [['viajes', 'Viajes'], ['choferes', 'Choferes'], ['calendario', 'Calendario'], ['clientes', 'Clientes'], ['cuentas', 'Cuentas'],
        ['usuarios', 'Usuarios'], ['cuenta', 'Mi cuenta'], ['mapa', 'Mapa']]
    : [['viajes', 'Viajes']]

  if (perfil.maneja) pestanas.splice(esAdmin ? pestanas.length - 1 : 1, 0, ['manejar', '🚗 Manejar'])
  // La pestaña abierta siempre a la vista (la barra se desliza de costado y "Manejar" quedó al final).
  const barra = useRef(null)
  useEffect(() => {
    barra.current?.querySelector('.activa')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [seccion])
  useArribaAlCambiar(seccion)
  const comoChofer = useMemo(() => ({ ...perfil, rol: 'chofer' }), [perfil])
  // Al tocar un aviso del celular, a donde corresponde (11/12/2026): los de gestión ("Nadie tomó el viaje"…) abren ese
  // viaje en Viajes; los de manejar (viaje para vos, gestión te asignó, es hora de salir…), la pestaña "Manejar".
  const [viajeParaAbrir, setViajeParaAbrir] = useState(null) // { id } (objeto nuevo cada vez, así abre aunque se repita)
  const porAviso = useRef(false)
  useEffect(() => alTocarAviso(async (etiqueta) => {
    avisoAtendido()
    let { deGestion, viaje } = destinoDelAviso(etiqueta)
    // Al operador le suenan los de todos los viajes, pero abre solo los que cargó él: los demás van a "Manejar", donde los
    // puede tomar (17/12/2026).
    if (deGestion && viaje && !esAdmin && perfil.maneja) {
      porAviso.current = true
      const { data } = await supabase.from('viajes').select('id').eq('id', viaje).eq('creado_por', perfil.id)
        .in('estado', ['sin_chofer', 'ofrecido', 'asignado']).maybeSingle()
      if (!data) deGestion = false
    }
    if (deGestion) {
      porAviso.current = true
      setSeccion('viajes')
      if (viaje) setViajeParaAbrir({ id: viaje })
    } else if (perfil.maneja) {
      porAviso.current = true
      setSeccion('manejar')
    }
  }), [perfil.id, perfil.maneja, esAdmin])
  // Si está trabajando (abrió la app en medio de un viaje, por ejemplo), arranca en "Manejar" (salvo que la haya abierto
  // un aviso, que ya eligió a dónde ir).
  useEffect(() => {
    if (!perfil.maneja) return
    supabase.from('choferes').select('estado').eq('id', perfil.id).maybeSingle().then(({ data }) => {
      if (porAviso.current) return
      if (data && data.estado !== 'fuera_de_servicio') setSeccion((s) => (s === 'viajes' ? 'manejar' : s))
    })
  }, [perfil.id, perfil.maneja])

  // Gestión recibe avisos (los admins desde el 21/10/2026; desde el 24/10, solo cuando nadie toma un viaje; el operador,
  // los mismos desde el 17/12/2026).
  useEffect(() => {
    if (!esAppAndroid) return
    const escucha = sonarConLaAppAbierta()
    return () => { escucha.then((e) => e.remove()) }
  }, [])

  return (
    <>
      <nav className="pestanas" ref={barra}>
        {pestanas.map(([id, texto]) => (
          <button key={id} className={seccion === id ? 'activa' : ''} onClick={() => { setViajeParaAbrir(null); setSeccion(id) }}>{texto}</button>
        ))}
      </nav>
      {/* En "Manejar" está el cartel del chofer, que además deja tomarlos. */}
      {seccion !== 'manejar' && <AlertaSinChofer soloDe={esAdmin ? null : perfil.id} onVer={() => setSeccion('viajes')} />}
      <div className="avisos-gestion">
        <ActivarNotificaciones discreto />
      </div>

      {seccion === 'viajes' && (esAdmin ? <Viajes esAdmin abrir={viajeParaAbrir} />
        : <ViajesOperador perfil={perfil} abrir={viajeParaAbrir} />)}
      {seccion === 'calendario' && esAdmin && <Viajes esAdmin calendario />}
      {seccion === 'manejar' && <Chofer perfil={comoChofer} enGestion />}
      {seccion === 'clientes' && esAdmin && <Clientes esAdmin />}
      {seccion === 'choferes' && esAdmin && <Choferes esAdmin yo={perfil} />}
      {seccion === 'mapa' && esAdmin && <Suspense fallback={<main className="pantalla"><p>Cargando…</p></main>}><Mapa /></Suspense>}
      {seccion === 'cuentas' && esAdmin && <Cuentas onVerViaje={(id) => { setSeccion('viajes'); setViajeParaAbrir({ id }) }} />}
      {seccion === 'usuarios' && esAdmin && <Usuarios yo={perfil} />}
      {seccion === 'cuenta' && (
        <main className="pantalla">
          <h1>Mi cuenta</h1>
          <p className="aviso ok">
            {perfil.nombre}<br />
            <small>Rol: {NOMBRE_ROL[perfil.rol]}</small>
          </p>
          <MisAvisos perfil={perfil} />
          <BotonSalir />
        </main>
      )}
    </>
  )
}
