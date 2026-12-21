import { elegirTema, useTema } from './tema.js'
import { NOMBRE_ROL } from './usuarios.js'
import ActivarNotificaciones from './ActivarNotificaciones.jsx'
import MisAvisos from './MisAvisos.jsx'
import BotonSalir from './BotonSalir.jsx'

const TEMAS = [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['auto', 'Automático']]

// ⚙️ Ajustes (21/12/2026): una pestaña para cada uno (gestión, operador, chofer y dueño) con el modo claro u oscuro de este
// dispositivo, las notificaciones y "Cerrar sesión". avisos: de qué avisos elige si suenan ('admin', 'chofer'); el dueño, ninguno.
export default function Ajustes({ perfil, avisos = [] }) {
  const tema = useTema()
  return (
    <>
      <h1>⚙️ Ajustes</h1>
      <p className="aviso ok">
        {perfil.nombre}<br />
        <small>Rol: {NOMBRE_ROL[perfil.rol]}</small>
      </p>

      <section className="tarjeta separada">
        <h2>🌓 Pantalla</h2>
        <div className="partes-cuentas elegir-tema">
          {TEMAS.map(([id, texto]) => (
            <button key={id} type="button" className={tema === id ? 'activa' : ''} onClick={() => elegirTema(id)}>{texto}</button>
          ))}
        </div>
      </section>

      {avisos.length > 0 && (
        <>
          <ActivarNotificaciones />
          <MisAvisos perfil={perfil} para={avisos} />
        </>
      )}

      <BotonSalir />
    </>
  )
}
