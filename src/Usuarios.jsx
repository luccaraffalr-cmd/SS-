import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { NOMBRE_ROL, llamarFuncionUsuarios } from './usuarios.js'
import DatosChofer from './DatosChofer.jsx'
import MisCuentas from './MisCuentas.jsx'

const ORDEN_ROL = { admin: 0, operador: 1, chofer: 2 }

// Lista de usuarios (solo admin): crear, editar datos, rol, activar/desactivar y contraseña.
// Desde el 14/12/2026 los choferes están en la pestaña Choferes (tocando uno se abre toda su ficha): acá queda la gente de
// gestión (admins y operadores), y "+ Nuevo usuario" arranca como operador.
export default function Usuarios({ yo }) {
  const [lista, setLista] = useState(null)
  const [editando, setEditando] = useState(null) // null = lista; 'nuevo' = alta; objeto = edición

  async function cargar() {
    const { data } = await supabase.from('perfiles').select('*')
    setLista((data ?? []).filter((p) => p.rol !== 'chofer').sort((a, b) =>
      (b.activo - a.activo) || (ORDEN_ROL[a.rol] - ORDEN_ROL[b.rol]) || a.nombre.localeCompare(b.nombre)))
  }
  useEffect(() => { cargar() }, [])

  function volver() { setEditando(null); cargar() }
  useAtras(!!editando, volver) // el botón atrás del celular hace lo mismo que "Volver"
  useArriba(editando?.id ?? editando)

  if (editando === 'nuevo') return <NuevoUsuario rolInicial="operador" onListo={volver} />
  if (editando) return <EditarUsuario perfil={editando} esYo={editando.id === yo.id} onListo={volver} />

  return (
    <main className="pantalla">
      <h1>Usuarios</h1>
      <p className="ayuda">La gente de gestión. Los choferes están en la pestaña Choferes.</p>
      <button className="boton" onClick={() => setEditando('nuevo')}>+ Nuevo usuario</button>
      {lista === null && <p>Cargando…</p>}
      <ul className="lista">
        {lista?.map((p) => (
          <li key={p.id}>
            <button className={'fila' + (p.activo ? '' : ' inactivo')} onClick={() => setEditando(p)}>
              <span>
                <strong>{p.nombre}</strong>
                <small>{p.usuario}{p.telefono ? ' · ' + p.telefono : ''}</small>
              </span>
              <span className={'etiqueta ' + p.rol}>{p.activo ? NOMBRE_ROL[p.rol] : 'Desactivado'}</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}

export function NuevoUsuario({ onListo, rolInicial = 'chofer' }) {
  const [datos, setDatos] = useState({ nombre: '', telefono: '', usuario: '', clave: '', rol: rolInicial })
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    try {
      await llamarFuncionUsuarios({ accion: 'crear', ...datos })
      onListo()
    } catch (err) {
      setError(err.message)
      setEnviando(false)
    }
  }

  return (
    <main className="pantalla">
      <h1>{rolInicial === 'chofer' ? 'Nuevo chofer' : 'Nuevo usuario'}</h1>
      <form className="tarjeta" onSubmit={guardar}>
        <label>Nombre<input value={datos.nombre} onChange={cambiar('nombre')} required /></label>
        <label>Teléfono<input type="tel" value={datos.telefono} onChange={cambiar('telefono')} /></label>
        <label>
          Rol
          <select value={datos.rol} onChange={cambiar('rol')}>
            <option value="chofer">Chofer</option>
            <option value="operador">Operador</option>
            <option value="admin">Administrador</option>
          </select>
          {datos.rol === 'operador' && (
            <small className="ayuda">Solo carga viajes y maneja: ve los que cargó él hasta que terminan, y nada más.</small>
          )}
        </label>
        <label>
          Usuario para entrar
          <input value={datos.usuario} onChange={cambiar('usuario')} required
            autoCapitalize="none" autoCorrect="off" placeholder="ej: juanperez" />
          <small className="ayuda">Sin espacios ni acentos. También puede ser un email.</small>
        </label>
        <label>
          Contraseña provisoria
          <input value={datos.clave} onChange={cambiar('clave')} required minLength={6}
            autoCapitalize="none" autoCorrect="off" autoComplete="new-password" />
          <small className="ayuda">Mínimo 6 caracteres. Pasásela por WhatsApp: la primera vez que entre, la app le pide que elija una propia (que vos no vas a saber).</small>
        </label>
        {error && <p className="aviso error">{error}</p>}
        <button className="boton" disabled={enviando}>{enviando ? 'Creando…' : 'Crear usuario'}</button>
        <button type="button" className="boton secundario" onClick={onListo}>Cancelar</button>
      </form>
    </main>
  )
}

// La ficha de cada usuario. Para los que manejan (pestaña Choferes), por partes (17/12/2026: era todo junto y muy largo):
// arriba, lo que se hace seguido (llamarlo, cambiarle el estado: "arriba"), y dos botones que abren cada uno su pantalla:
// "Historial y cuentas" y "Datos y configuración". Los que no manejan, todo junto (es poco).
// onGuardado: al guardar los datos, vuelve a la ficha (y avisa para releer); si no, onListo.
export function EditarUsuario({ perfil, esYo, onListo, onGuardado = null, arriba = null }) {
  const porPartes = perfil.maneja
  const [parte, setParte] = useState(null) // null = la ficha; 'cuentas' | 'datos'
  useAtras(!!parte, () => setParte(null))
  useArriba(parte)
  const [datos, setDatos] = useState({
    nombre: perfil.nombre, telefono: perfil.telefono ?? '', rol: perfil.rol, activo: perfil.activo,
    maneja: perfil.maneja,
  })
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [enviando, setEnviando] = useState(false)
  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    const { error } = await supabase.from('perfiles').update({
      nombre: datos.nombre.trim(), telefono: datos.telefono.trim() || null, rol: datos.rol, activo: datos.activo,
      maneja: datos.maneja,
    }).eq('id', perfil.id)
    setEnviando(false)
    if (error) setError('No se pudo guardar: ' + error.message)
    else if (onGuardado && parte) { onGuardado(); setParte(null) }
    else onListo()
  }

  async function cambiarClave() {
    setError('')
    setMensaje('')
    try {
      await llamarFuncionUsuarios({ accion: 'cambiar_clave', id: perfil.id, clave })
      setClave('')
      setMensaje('Contraseña cambiada ✅')
    } catch (err) {
      setError(err.message)
    }
  }

  if (porPartes && !parte) {
    return (
      <main className="pantalla">
        <h1>{perfil.nombre}</h1>
        {arriba}
        <ul className="lista partes-ficha">
          <li>
            <button type="button" className="fila" onClick={() => setParte('cuentas')}>
              <span><strong>📒 Historial y cuentas</strong><small>Sus viajes, su saldo y los ajustes</small></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
          <li>
            <button type="button" className="fila" onClick={() => setParte('datos')}>
              <span><strong>⚙️ Datos y configuración</strong><small>Nombre, rol, auto, DNI, comisión y contraseña</small></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
        </ul>
      </main>
    )
  }
  if (parte === 'cuentas') {
    return (
      <main className="pantalla">
        <p className="ayuda sin-margen">{perfil.nombre}</p>
        <MisCuentas choferId={perfil.id} fijo titulo="Historial y cuentas" />
      </main>
    )
  }

  return (
    <main className="pantalla">
      {porPartes ? <><p className="ayuda sin-margen">{perfil.nombre}</p><h1>Datos y configuración</h1></> : <h1>{perfil.nombre}</h1>}
      <p className="ayuda separada">Usuario para entrar: <strong>{perfil.usuario}</strong></p>
      <form className="tarjeta" onSubmit={guardar}>
        <label>Nombre<input value={datos.nombre} onChange={cambiar('nombre')} required /></label>
        <label>Teléfono<input type="tel" value={datos.telefono} onChange={cambiar('telefono')} /></label>
        <label>
          Rol
          <select value={datos.rol} onChange={cambiar('rol')} disabled={esYo}>
            <option value="chofer">Chofer</option>
            <option value="operador">Operador</option>
            <option value="admin">Administrador</option>
          </select>
          {esYo && <small className="ayuda">No podés cambiar tu propio rol.</small>}
        </label>
        {datos.rol === 'operador' && (
          <small className="ayuda">
            El operador solo carga viajes: ve los que cargó él hasta que terminan, y nada más (ni plata, ni los viajes de otros).
          </small>
        )}
        {datos.rol !== 'chofer' && perfil.rol !== 'chofer' && (
          <label className="casilla">
            <input type="checkbox" checked={datos.maneja}
              onChange={(e) => setDatos({ ...datos, maneja: e.target.checked })} />
            También maneja (le aparece la pestaña "🚗 Manejar" para tomar y hacer viajes)
          </label>
        )}
        {!esYo && (
          <label className="casilla">
            <input type="checkbox" checked={datos.activo}
              onChange={(e) => setDatos({ ...datos, activo: e.target.checked })} />
            Activo (si lo desmarcás, no puede entrar a la app)
          </label>
        )}
        {error && <p className="aviso error">{error}</p>}
        <button className="boton" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar'}</button>
      </form>

      {perfil.maneja && <DatosChofer choferId={perfil.id} />}

      <div className="tarjeta separada">
        <label>
          Nueva contraseña provisoria
          <input value={clave} onChange={(e) => setClave(e.target.value)} minLength={6}
            autoCapitalize="none" autoCorrect="off" autoComplete="new-password" />
          {!esYo && <small className="ayuda">Por si se la olvidó: cuando entre con esta, la app le pide que elija una propia.</small>}
        </label>
        {mensaje && <p className="aviso ok">{mensaje}</p>}
        <button type="button" className="boton secundario" disabled={clave.length < 6} onClick={cambiarClave}>
          Cambiar contraseña
        </button>
      </div>
    </main>
  )
}
