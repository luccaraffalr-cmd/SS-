import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { achicarFoto, urlFotoAuto } from './fotos.js'
import { soloNumerosDni } from './viajes.js'

// Ficha del chofer dentro de la edición de usuario (solo admin): auto, foto, DNI, alias, oculto y comisión.
export default function DatosChofer({ choferId }) {
  const [datos, setDatos] = useState(null)
  const [comision, setComision] = useState('')
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  // Las hojas de los choferes en la planilla (lo que dice su celda A2). null = cargando; si falla, se escribe a mano.
  const [hojas, setHojas] = useState(null)
  const [errorHojas, setErrorHojas] = useState('')

  useEffect(() => {
    supabase.functions.invoke('planilla', { body: { accion: 'hojas' } }).then(async ({ data, error: err }) => {
      const motivo = err && (await err.context?.json?.().catch(() => null))?.error
      if (err || !Array.isArray(data?.nombres)) setErrorHojas(motivo || err?.message || 'sin respuesta')
      else setHojas(data.nombres)
    })
  }, [])

  useEffect(() => {
    Promise.all([
      supabase.from('choferes').select('*').eq('id', choferId).maybeSingle(),
      supabase.from('comisiones').select('porcentaje').eq('chofer_id', choferId).maybeSingle(),
      supabase.from('choferes_privado').select('dni, alias').eq('chofer_id', choferId).maybeSingle(),
    ]).then(([ch, co, pr]) => {
      const c = ch.data ?? {}
      setDatos({
        auto_modelo: c.auto_modelo ?? '', auto_color: c.auto_color ?? '', patente: c.patente ?? '',
        foto_auto: c.foto_auto ?? null, oculto: c.oculto ?? false, nombre_planilla: c.nombre_planilla ?? '',
        dni: pr.data?.dni ?? '', alias: pr.data?.alias ?? '',
      })
      setComision(String(co.data?.porcentaje ?? 20))
    })
  }, [choferId])

  if (!datos) return <div className="tarjeta separada"><p>Cargando datos del chofer…</p></div>

  const cambiar = (campo) => (e) => setDatos({ ...datos, [campo]: e.target.value })
  // La planilla no distingue mayúsculas (sí las tildes).
  const hoja = datos.nombre_planilla.trim()
  const hojaElegida = hojas?.find((h) => h.toLowerCase() === hoja.toLowerCase())

  async function guardar() {
    setError('')
    setMensaje('')
    const porcentaje = Number(comision.replace(',', '.'))
    if (Number.isNaN(porcentaje) || porcentaje < 0 || porcentaje > 100) {
      setError('La comisión tiene que ser un número entre 0 y 100.')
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
        nombre_planilla: datos.nombre_planilla.trim() || null,
      }),
      supabase.from('comisiones').upsert({ chofer_id: choferId, porcentaje }),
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
        <small className="ayuda">El DNI y el alias los ve el pasajero en el link de seguimiento. Los otros choferes no.</small>
      </label>
      <label>
        Su hoja en la planilla
        {hojas ? (
          <select value={hojaElegida ?? hoja} onChange={cambiar('nombre_planilla')}>
            <option value="">— Elegí su hoja —</option>
            {hoja && !hojaElegida && <option value={hoja}>{hoja} (no hay una hoja así)</option>}
            {hojas.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        ) : (
          <input value={datos.nombre_planilla} onChange={cambiar('nombre_planilla')} placeholder="ej: Pérez Juan"
            disabled={!errorHojas} />
        )}
        {!hoja && (hojas || errorHojas) && (
          <small className="aviso error">⚠️ Sin hoja: sus viajes no le suman en ninguna hoja de la planilla.</small>
        )}
        {hojas && hoja && !hojaElegida && (
          <small className="aviso error">⚠️ En la planilla no hay una hoja con ese nombre: sus viajes no le suman.</small>
        )}
        <small className="ayuda">
          {/* Sin el detalle técnico en inglés (auditoría del 17/11/2026). */}
          {errorHojas && 'No se pudo conectar con la planilla: escribí el nombre de la hoja a mano, tal cual dice en su hoja, arriba de todo. '}
          Sus viajes se anotan con este nombre en la columna "Chofer", y así le suman en su hoja. La primera vez que se
          elige, también se corrigen sus viajes ya anotados; si después se cambia a otra hoja, los anteriores quedan donde
          estaban.
        </small>
      </label>
      <label>
        Comisión (%)
        <input inputMode="decimal" value={comision} onChange={(e) => setComision(e.target.value)} />
        <small className="ayuda">Lo que se queda la remisería de cada viaje. Solo lo ve el admin (y el propio chofer).</small>
      </label>
      <label className="casilla">
        <input type="checkbox" checked={datos.oculto}
          onChange={(e) => setDatos({ ...datos, oculto: e.target.checked })} />
        Oculto (los demás choferes no lo ven y no entra en la cola; solo recibe viajes asignados a mano)
      </label>

      {error && <p className="aviso error">{error}</p>}
      {mensaje && <p className="aviso ok">{mensaje}</p>}
      <button type="button" className="boton" disabled={guardando} onClick={guardar}>
        {guardando ? 'Guardando…' : 'Guardar datos del chofer'}
      </button>
    </div>
  )
}
