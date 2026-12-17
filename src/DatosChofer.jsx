import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { achicarFoto, urlFotoAuto } from './fotos.js'
import { soloNumerosDni } from './viajes.js'

// Ficha del chofer dentro de la edición de usuario (solo admin): auto, foto, DNI, alias, oculto y comisión.
// En la planilla va con su nombre de la app (2/12/2026): no hay nada que elegir (función "planilla").
export default function DatosChofer({ choferId }) {
  const [datos, setDatos] = useState(null)
  const [comision, setComision] = useState('')
  const [parteDuenio, setParteDuenio] = useState('') // vacío = el auto es suyo (SQL 064)
  const [directo, setDirecto] = useState(false) // le paga directo al dueño del auto (SQL 073)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('choferes').select('*').eq('id', choferId).maybeSingle(),
      supabase.from('comisiones').select('porcentaje, parte_duenio, duenio_directo').eq('chofer_id', choferId).maybeSingle(),
      supabase.from('choferes_privado').select('dni, alias').eq('chofer_id', choferId).maybeSingle(),
    ]).then(([ch, co, pr]) => {
      const c = ch.data ?? {}
      setDatos({
        auto_modelo: c.auto_modelo ?? '', auto_color: c.auto_color ?? '', patente: c.patente ?? '',
        foto_auto: c.foto_auto ?? null, oculto: c.oculto ?? false,
        dni: pr.data?.dni ?? '', alias: pr.data?.alias ?? '',
      })
      setComision(String(co.data?.porcentaje ?? 20))
      setDirecto(!!co.data?.duenio_directo)
      setParteDuenio(co.data?.parte_duenio === null || co.data?.parte_duenio === undefined ? '' : String(Number(co.data.parte_duenio)))
    })
  }, [choferId])

  if (!datos) return <div className="tarjeta separada"><p>Cargando datos del chofer…</p></div>

  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })

  async function guardar() {
    setError('')
    setMensaje('')
    const porcentaje = Number(comision.replace(',', '.'))
    if (Number.isNaN(porcentaje) || porcentaje < 0 || porcentaje > 100) {
      setError('La comisión tiene que ser un número entre 0 y 100.')
      return
    }
    const parte = parteDuenio.trim() === '' ? null : Number(parteDuenio.replace(',', '.'))
    if (parte !== null && (Number.isNaN(parte) || parte < 0 || parte > 100)) {
      setError('La parte del dueño del auto tiene que ser un número entre 0 y 100 (o vacío si el auto es suyo).')
      return
    }
    setGuardando(true)
    const [r1, r2, r3] = await Promise.all([
      supabase.from('choferes').upsert({
        id: choferId,
        auto_modelo: datos.auto_modelo.trim() || null,
        auto_color: datos.auto_color.trim() || null,
        patente: datos.patente.trim().toUpperCase() || null,
        oculto: datos.oculto,
      }),
      supabase.from('comisiones').upsert({ chofer_id: choferId, porcentaje, parte_duenio: parte, duenio_directo: parte !== null && directo }),
      // DNI y alias: tabla aparte, que los otros choferes no pueden ver (sí el pasajero, en su link).
      supabase.from('choferes_privado').upsert({
        chofer_id: choferId,
        dni: soloNumerosDni(datos.dni) || null,
        alias: datos.alias.trim() || null,
      }),
    ])
    setGuardando(false)
    const err = r1.error || r2.error || r3.error
    if (err) setError('No se pudo guardar: ' + err.message)
    else {
      setDatos({ ...datos, patente: datos.patente.trim().toUpperCase(), dni: soloNumerosDni(datos.dni), alias: datos.alias.trim() })
      setMensaje('Datos del chofer guardados ✅')
    }
  }

  async function subirFoto(e) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    setError('')
    setMensaje('')
    setSubiendo(true)
    try {
      const foto = await achicarFoto(archivo)
      const ruta = `${choferId}/${Date.now()}.jpg`
      const { error: errSubida } = await supabase.storage.from('autos')
        .upload(ruta, foto, { contentType: 'image/jpeg' })
      if (errSubida) throw errSubida
      const { error: errGuardar } = await supabase.from('choferes').upsert({ id: choferId, foto_auto: ruta })
      if (errGuardar) throw errGuardar
      if (datos.foto_auto) await supabase.storage.from('autos').remove([datos.foto_auto])
      setDatos({ ...datos, foto_auto: ruta })
      setMensaje('Foto guardada ✅')
    } catch (err) {
      setError('No se pudo subir la foto: ' + err.message)
    }
    setSubiendo(false)
  }

  return (
    <div className="tarjeta separada">
      <h2>Datos del chofer</h2>

      <div className="foto-auto">
        {datos.foto_auto
          ? <img src={urlFotoAuto(datos.foto_auto)} alt="Foto del auto" />
          : <span>Sin foto del auto</span>}
      </div>
      <label className="boton secundario boton-archivo">
        {subiendo ? 'Subiendo…' : datos.foto_auto ? 'Cambiar foto del auto' : 'Subir foto del auto'}
        <input type="file" accept="image/*" onChange={subirFoto} disabled={subiendo} hidden />
      </label>

      <label>Modelo del auto<input value={datos.auto_modelo} onChange={cambiar('auto_modelo')} placeholder="ej: Chevrolet Spin" /></label>
      <label>Color<input value={datos.auto_color} onChange={cambiar('auto_color')} placeholder="ej: Gris" /></label>
      <label>Patente<input value={datos.patente} onChange={cambiar('patente')} autoCapitalize="characters" placeholder="ej: AB123CD" /></label>
      <label>
        DNI
        <input inputMode="numeric" value={datos.dni} onChange={cambiar('dni')} placeholder="ej: 30123456" />
      </label>
      <label>
        Alias (para transferencias)
        <input value={datos.alias} onChange={cambiar('alias')} autoCapitalize="none" autoCorrect="off"
          placeholder="ej: juan.perez.mp" />
      </label>
      <label>
        Comisión (%)
        <input inputMode="decimal" value={comision} onChange={(e) => setComision(e.target.value)} />
      </label>
      <label>
        Parte del dueño del auto (%)
        <input inputMode="decimal" value={parteDuenio} onChange={(e) => setParteDuenio(e.target.value)} placeholder="Vacío si el auto es suyo" />
      </label>
      {parteDuenio.trim() !== '' && (
        <>
          <label className="casilla">
            <input type="checkbox" checked={directo} onChange={(e) => setDirecto(e.target.checked)} />
            Le paga directo al dueño
          </label>
          <DueniosDelAuto choferId={choferId} />
        </>
      )}
      <label className="casilla">
        <input type="checkbox" checked={datos.oculto}
          onChange={(e) => setDatos({ ...datos, oculto: e.target.checked })} />
        Oculto
      </label>

      {error && <p className="aviso error">{error}</p>}
      {mensaje && <p className="aviso ok">{mensaje}</p>}
      <button type="button" className="boton" disabled={guardando} onClick={guardar}>
        {guardando ? 'Guardando…' : 'Guardar datos del chofer'}
      </button>
    </div>
  )
}

// Los dueños del auto (17/12/2026, SQL 073 y 075): lo del dueño se reparte en partes iguales, y la cuenta de cada uno está en
// Cuentas → Dueños. Un mismo dueño puede tener varios autos: si se escribe un nombre que ya está, es el mismo dueño.
function DueniosDelAuto({ choferId }) {
  const [duenios, setDuenios] = useState(null)
  const [nombre, setNombre] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const [todos, setTodos] = useState([]) // los nombres de todos los dueños, para elegir uno que ya está

  async function cargar() {
    const [a, t] = await Promise.all([
      supabase.from('duenios_auto').select('id, duenios(nombre)').eq('chofer_id', choferId).order('id'),
      supabase.from('duenios').select('nombre').order('nombre'),
    ])
    if (a.error || t.error) return setError('No se pudieron cargar los dueños: ' + (a.error || t.error).message)
    setDuenios(a.data.map((x) => ({ id: x.id, nombre: x.duenios?.nombre ?? '?' })))
    setTodos(t.data.map((x) => x.nombre))
  }
  useEffect(() => { cargar() }, [choferId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function agregar() {
    setError('')
    if (!nombre.trim()) return setError('Escribí el nombre del dueño.')
    setOcupado(true)
    const { error } = await supabase.rpc('agregar_duenio_auto', { p_chofer: choferId, p_nombre: nombre.trim() })
    setOcupado(false)
    if (error) return setError('No se pudo agregar: ' + error.message)
    setNombre('')
    cargar()
  }
  async function sacar(d) {
    if (!window.confirm(`¿Sacar a ${d.nombre} de los dueños de este auto? Se borra lo que tiene anotado de este auto.`)) return
    setOcupado(true)
    const { error } = await supabase.rpc('sacar_duenio_auto', { p_id: d.id })
    setOcupado(false)
    if (error) return setError('No se pudo sacar: ' + error.message)
    cargar()
  }

  return (
    <div className="duenios-auto">
      <strong>Dueños del auto</strong>
      {duenios?.length === 0 && <small className="ayuda">Todavía no hay ninguno cargado.</small>}
      {duenios?.map((d) => (
        <div key={d.id} className="ajuste-cuentas">
          <span>{d.nombre}</span>
          <button type="button" className="boton-chico" disabled={ocupado} onClick={() => sacar(d)}>Sacar</button>
        </div>
      ))}
      <div className="fila-agregar">
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del dueño" list={'duenios-' + choferId} />
        <datalist id={'duenios-' + choferId}>
          {todos.filter((n) => !duenios?.some((d) => d.nombre === n)).map((n) => <option key={n} value={n} />)}
        </datalist>
        <button type="button" className="boton-chico" disabled={ocupado} onClick={agregar}>Agregar</button>
      </div>
      {error && <p className="aviso error sin-margen">{error}</p>}
    </div>
  )
}
