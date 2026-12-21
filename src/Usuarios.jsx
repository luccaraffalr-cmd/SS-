import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useArriba, useAtras } from './atras.js'
import { NOMBRE_ROL, llamarFuncionUsuarios } from './usuarios.js'
import DatosChofer from './DatosChofer.jsx'
import MisCuentas from './MisCuentas.jsx'

const ORDEN_ROL = { admin: 0, operador: 1, chofer: 2, duenio: 3 }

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
  const [duenio, setDuenio] = useState('') // si es dueño de un auto: cuál (SQL 079)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    if (datos.rol === 'duenio' && !duenio) { setError('Elegí de qué dueño es.'); setEnviando(false); return }
    try {
      const { id } = await llamarFuncionUsuarios({ accion: 'crear', ...datos })
      if (datos.rol === 'duenio') {
        const { error } = await supabase.rpc('vincular_duenio', { p_duenio: Number(duenio), p_perfil: id })
        if (error) throw new Error('Se creó el usuario, pero no se pudo unir al dueño: ' + error.message)
      }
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
            <option value="duenio">Dueño de auto</option>
          </select>
        </label>
        {datos.rol === 'duenio' && (
          <ElegirDuenio valor={duenio} perfilId={null}
            onChange={(id, nombre) => { setDuenio(id); if (!datos.nombre.trim()) setDatos({ ...datos, nombre }) }} />
        )}
        <label>
          Usuario para entrar
          <input value={datos.usuario} onChange={cambiar('usuario')} required
            autoCapitalize="none" autoCorrect="off" placeholder="ej: juanperez" />
        </label>
        <label>
          Contraseña provisoria
          <input value={datos.clave} onChange={cambiar('clave')} required minLength={6}
            autoCapitalize="none" autoCorrect="off" autoComplete="new-password" />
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
  const [duenio, setDuenio] = useState(null) // de qué dueño es (SQL 079): '' = ninguno; null = todavía no se sabe
  const [duenioAntes, setDuenioAntes] = useState(null)
  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (datos.rol === 'duenio' && !duenio) { setError('Elegí de qué dueño es.'); return }
    setEnviando(true)
    if (datos.rol === 'duenio' && duenio !== duenioAntes) {
      const { error } = await supabase.rpc('vincular_duenio', { p_duenio: Number(duenio), p_perfil: perfil.id })
      if (error) { setEnviando(false); setError('No se pudo unir al dueño: ' + error.message); return }
    }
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
              <span><strong>📒 Historial y cuentas</strong></span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
          <li>
            <button type="button" className="fila" onClick={() => setParte('datos')}>
              <span><strong>⚙️ Datos y configuración</strong></span>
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
            <option value="duenio">Dueño de auto</option>
          </select>
        </label>
        {datos.rol === 'duenio' && (
          <ElegirDuenio valor={duenio ?? ''} perfilId={perfil.id}
            alCargar={(id) => { setDuenio(id); setDuenioAntes(id) }} onChange={(id) => setDuenio(id)} />
        )}
        {datos.rol !== 'chofer' && datos.rol !== 'duenio' && perfil.rol !== 'chofer' && (
          <label className="casilla">
            <input type="checkbox" checked={datos.maneja}
              onChange={(e) => setDatos({ ...datos, maneja: e.target.checked })} />
            También maneja
          </label>
        )}
        {!esYo && (
          <label className="casilla">
            <input type="checkbox" checked={datos.activo}
              onChange={(e) => setDatos({ ...datos, activo: e.target.checked })} />
            Activo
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
        </label>
        {mensaje && <p className="aviso ok">{mensaje}</p>}
        <button type="button" className="boton secundario" disabled={clave.length < 6} onClick={cambiarClave}>
          Cambiar contraseña
        </button>
      </div>
    </main>
  )
}

// De qué dueño de auto es el usuario (SQL 079): los dueños sin usuario, y el suyo. alCargar: el que ya tenía.
function ElegirDuenio({ valor, perfilId, onChange, alCargar }) {
  const [duenios, setDuenios] = useState(null)
  useEffect(() => {
    supabase.from('duenios').select('id, nombre, perfil_id').order('nombre').then(({ data }) => {
      const lista = (data ?? []).filter((d) => !d.perfil_id || d.perfil_id === perfilId)
      setDuenios(lista)
      const suyo = lista.find((d) => perfilId && d.perfil_id === perfilId)
      alCargar?.(suyo ? String(suyo.id) : '')
    })
  }, [perfilId]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label>
      Es el dueño
      <select value={valor} onChange={(e) => onChange(e.target.value, e.target.selectedOptions[0]?.text ?? '')}>
        <option value="">{duenios === null ? 'Cargando…' : 'Elegí uno'}</option>
        {duenios?.map((d) => <option key={d.id} value={String(d.id)}>{d.nombre}</option>)}
      </select>
    </label>
  )
}
