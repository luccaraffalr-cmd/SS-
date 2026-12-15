import { useEffect, useMemo, useState, useRef } from 'react'
import { supabase } from './supabase.js'
import BotonSalir from './BotonSalir.jsx'
import ActivarNotificaciones from './ActivarNotificaciones.jsx'
import MisAvisos from './MisAvisos.jsx'
import { esAppAndroid } from './ubicacionApp.js'
import { sonarConLaAppAbierta } from './notificacionesApp.js'
import Usuarios from './Usuarios.jsx'
import Choferes from './Choferes.jsx'
import Chofer from './Chofer.jsx'
import Viajes from './Viajes.jsx'
import Cuentas from './Cuentas.jsx'
import Clientes from './Clientes.jsx'
import Mapa from './Mapa.jsx'
import AlertaSinChofer from './AlertaSinChofer.jsx'
import { NOMBRE_ROL } from './usuarios.js'
import { alTocarAviso, avisoAtendido, destinoDelAviso } from './avisoTocado.js'

// Panel de gestión (admin y operadores). El que también maneja (SQL 058, 2/12/2026) tiene además la pestaña "Manejar": la
// misma pantalla que los choferes.
export default function Gestion({ perfil }) {
  const esAdmin = perfil.rol === 'admin'
  const [seccion, setSeccion] = useState('viajes')

  // Mapa va siempre al final de todo (pedido del 21/10/2026; para todos desde el 5/12/2026). Clientes, al lado de Viajes
  // (2/11/2026). "Manejar", justo antes de Mapa (5/12/2026).
  const pestanas = esAdmin
    ? [['viajes', 'Viajes'], ['choferes', 'Choferes'], ['clientes', 'Clientes'], ['cuentas', 'Cuentas'],
        ['usuarios', 'Usuarios'], ['cuenta', 'Mi cuenta'], ['mapa', 'Mapa']]
    : [['viajes', 'Viajes'], ['choferes', 'Choferes'], ['clientes', 'Clientes'], ['cuenta', 'Mi cuenta'], ['mapa', 'Mapa']]

  if (perfil.maneja) pestanas.splice(pestanas.length - 1, 0, ['manejar', '🚗 Manejar'])
  // La pestaña abierta siempre a la vista (la barra se desliza de costado y "Manejar" quedó al final).
  const barra = useRef(null)
  useEffect(() => {
    barra.current?.querySelector('.activa')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [seccion])
  const comoChofer = useMemo(() => ({ ...perfil, rol: 'chofer' }), [perfil])
  // Al tocar un aviso del celular, a donde corresponde (11/12/2026): los de gestión ("Nadie tomó el viaje"…) abren ese
  // viaje en Viajes; los de manejar (viaje para vos, gestión te asignó, es hora de salir…), la pestaña "Manejar".
  const [viajeParaAbrir, setViajeParaAbrir] = useState(null) // { id } (objeto nuevo cada vez, así abre aunque se repita)
  const porAviso = useRef(false)
  useEffect(() => alTocarAviso((etiqueta) => {
    avisoAtendido()
    const { deGestion, viaje } = destinoDelAviso(etiqueta)
    if (deGestion) {
      porAviso.current = true
      setSeccion('viajes')
      if (viaje) setViajeParaAbrir({ id: viaje })
    } else if (perfil.maneja) {
      porAviso.current = true
      setSeccion('manejar')
    }
  }), [perfil.maneja])
  // Si está trabajando (abrió la app en medio de un viaje, por ejemplo), arranca en "Manejar" (salvo que la haya abierto
  // un aviso, que ya eligió a dónde ir).
  useEffect(() => {
    if (!perfil.maneja) return
    supabase.from('choferes').select('estado').eq('id', perfil.id).maybeSingle().then(({ data }) => {
      if (porAviso.current) return
      if (data && data.estado !== 'fuera_de_servicio') setSeccion((s) => (s === 'viajes' ? 'manejar' : s))
    })
  }, [perfil.id, perfil.maneja])

  // Los admins reciben avisos (21/10/2026; desde el 24/10, solo cuando nadie toma un viaje).
  useEffect(() => {
    if (!esAdmin || !esAppAndroid) return
    const escucha = sonarConLaAppAbierta()
    return () => { escucha.then((e) => e.remove()) }
  }, [esAdmin])

  return (
    <>
      <nav className="pestanas" ref={barra}>
        {pestanas.map(([id, texto]) => (
          <button key={id} className={seccion === id ? 'activa' : ''} onClick={() => { setViajeParaAbrir(null); setSeccion(id) }}>{texto}</button>
        ))}
      </nav>
      {/* En "Manejar" está el cartel del chofer, que además deja tomarlos. */}
      {seccion !== 'manejar' && <AlertaSinChofer onVer={() => setSeccion('viajes')} />}
      {(esAdmin || perfil.maneja) && (
        <div className="avisos-gestion">
          <ActivarNotificaciones discreto explicacion={perfil.maneja
            ? 'Así te suena el celular con tus viajes (y cuando nadie toma uno), aunque tengas la app cerrada.'
            : 'Así te suena el celular cuando nadie toma un viaje, aunque tengas la app cerrada.'} />
        </div>
      )}

      {seccion === 'viajes' && <Viajes esAdmin={esAdmin} abrir={viajeParaAbrir} />}
      {seccion === 'manejar' && <Chofer perfil={comoChofer} enGestion />}
      {seccion === 'clientes' && <Clientes esAdmin={esAdmin} />}
      {seccion === 'choferes' && <Choferes esAdmin={esAdmin} yo={perfil} />}
      {seccion === 'mapa' && <Mapa />}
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
