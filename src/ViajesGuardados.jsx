import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { useAtras } from './atras.js'
import { CONSULTA_GUARDADOS, mismoRecorrido } from './clientes.js'
import { dinero, fechaCorta, leerImporte, precioParaCampo, textoPrecio } from './viajes.js'

const VACIO = { origen: '', destino: '', observaciones: '', precio: '' }

// Viajes guardados de un cliente, en su ficha (SQL 056, 30/11/2026): gestión los crea, edita y elimina. Al cargarle un
// viaje, se eligen y llenan origen, destino, observaciones y precio. El precio lo ve el chofer (precio sugerido).
// Desde el 21/12/2026 (SQL 080) el precio aprende de lo que cobran los choferes: al aprobar un pago sin demora y con el
// mismo destino. Un salto de más del 25% queda "a confirmar" hasta que se repite. Se ve lo cobrado cada vez.
export default function ViajesGuardados({ cliente }) {
  const [lista, setLista] = useState(null)
  const [editando, setEditando] = useState(null) // null | { id?, origen, destino, observaciones, precio } (sin id = nuevo)
  const [borrando, setBorrando] = useState(null) // el que se pregunta antes de eliminar
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [cobrado, setCobrado] = useState(null) // { id, filas | null } lo cobrado en un viaje guardado

  useAtras(!!cobrado, () => setCobrado(null))

  useAtras(!!editando, () => setEditando(null))
  useAtras(!!borrando, () => setBorrando(null))

  async function cargar() {
    const { data, error } = await supabase.from('viajes_guardados').select(CONSULTA_GUARDADOS + ', precio_pendiente')
      .eq('cliente_id', cliente.id).order('id')
    if (error) setError('No se pudieron traer sus viajes guardados: ' + error.message)
    else setLista(data)
  }
  useEffect(() => { cargar() }, [cliente.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function abrir(g) {
    setError('')
    setBorrando(null)
    setEditando(g ? {
      id: g.id, origen: g.origen, destino: g.destino ?? '', observaciones: g.observaciones ?? '', precio: precioParaCampo(g.precio),
    } : VACIO)
  }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    const fila = {
      origen: editando.origen.trim().replace(/\s+/g, ' '),
      destino: editando.destino.trim().replace(/\s+/g, ' ') || null,
      observaciones: editando.observaciones.trim() || null,
      precio: editando.precio.trim() === '' ? null : leerImporte(editando.precio),
    }
    if (!fila.origen) return setError('Escribí el origen.')
    if (editando.precio.trim() !== '' && fila.precio === null) return setError('El precio tiene que ser un número (ej: 9000).')
    // No repetir: mismo origen y destino (sin tildes, mayúsculas ni espacios de más) que otro de este cliente.
    const repetido = (lista ?? []).find((g) => g.id !== editando.id && mismoRecorrido(g, fila))
    if (repetido) return setError('Ya tiene ese viaje guardado: editá ese en lugar de crear otro.')
    setEnviando(true)
    const { error } = editando.id
      ? await supabase.from('viajes_guardados').update(fila).eq('id', editando.id)
      : await supabase.from('viajes_guardados').insert({ ...fila, cliente_id: cliente.id })
    setEnviando(false)
    if (error?.code === '23505') return setError('Ya tiene ese viaje guardado: editá ese en lugar de crear otro.')
    if (error) return setError('No se pudo guardar: ' + error.message)
    setEditando(null)
    cargar()
  }

  async function eliminar() {
    setError('')
    setEnviando(true)
    const { error } = await supabase.from('viajes_guardados').delete().eq('id', borrando.id)
    setEnviando(false)
    if (error) return setError('No se pudo eliminar: ' + error.message)
    setBorrando(null)
    cargar()
  }

  async function verCobrado(g) {
    if (cobrado?.id === g.id) return setCobrado(null)
    setError('')
    setCobrado({ id: g.id, filas: null })
    const { data, error } = await supabase.rpc('historial_precio_guardado', { p_guardado: g.id })
    if (error) { setCobrado(null); return setError('No se pudo traer lo cobrado: ' + error.message) }
    setCobrado({ id: g.id, filas: data })
  }

  const cambiar = (campo) => (e) => setEditando({ ...editando, [campo]: e.target.value })
  const precioEscrito = editando && editando.precio.trim() !== '' ? leerImporte(editando.precio) : null
  // La fecha del precio cambia sola al cargarlo o cambiarlo (la pone la base).
  const original = editando?.id && lista?.find((g) => g.id === editando.id)
  const fechaDelPrecio = original && Number(original.precio) === precioEscrito ? original.precio_fecha : new Date()

  const formulario = editando && (
    <form className="formulario-apretado form-guardado" onSubmit={guardar}>
      {!editando.id && <p className="etiqueta-campo">Nuevo viaje guardado</p>}
      <label>Origen<input value={editando.origen} onChange={cambiar('origen')} required placeholder="ej: Mitre 123" /></label>
      <label>Destino<input value={editando.destino} onChange={cambiar('destino')} placeholder="ej: Hospital Italiano" /></label>
      <label>
        Observaciones
        <textarea rows={2} value={editando.observaciones} onChange={cambiar('observaciones')} placeholder="ej: con espera" />
      </label>
      <label>
        Precio sugerido (opcional)
        <input inputMode="decimal" placeholder="$" value={editando.precio} onChange={cambiar('precio')} />
        {editando.precio.trim() !== '' && (
          <small className="ayuda">
            {precioEscrito === null ? 'Escribí solo números (ej: 9000).' : <>Se ve: <strong>{textoPrecio(precioEscrito, fechaDelPrecio)}</strong></>}
          </small>
        )}
      </label>
      <button className="boton" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar'}</button>
      <button type="button" className="boton secundario" onClick={() => { setEditando(null); setError('') }}>Cancelar</button>
    </form>
  )

  return (
    <div className="tarjeta separada viajes-guardados">
      <h2>Viajes guardados</h2>
      {lista === null && !error && <p className="sin-margen">Cargando…</p>}
      {lista?.length === 0 && !editando && <p className="ayuda sin-margen">Todavía no tiene viajes guardados.</p>}
      {lista?.length > 0 && (
        <ul className="lista-elegir">
          {lista.map((g) => (
            <li key={g.id} className="proximo viaje-guardado">
              <span><strong>{g.origen}</strong>{g.destino && <> → <strong>{g.destino}</strong></>}</span>
              {g.observaciones && <small className="texto-dato">📝 {g.observaciones}</small>}
              <small>
                {g.precio !== null ? <>💲 {textoPrecio(g.precio, g.precio_fecha)}</> : 'Sin precio'}
                {g.precio_pendiente !== null && g.precio_pendiente !== undefined && <> · ⏳ {dinero(g.precio_pendiente)} a confirmar</>}
              </small>
              {cobrado?.id === g.id && (
                <ul className="lo-cobrado">
                  {cobrado.filas === null && <li>Cargando…</li>}
                  {cobrado.filas?.length === 0 && <li>Sin viajes cobrados.</li>}
                  {cobrado.filas?.map((c) => (
                    <li key={c.viaje_id} className={c.cuenta ? '' : 'no-cuenta'}>
                      <span>{fechaCorta(c.fecha)}/{String(new Date(c.fecha).getFullYear()).slice(2)}</span>
                      <strong>{dinero(c.importe)}</strong>
                      <small>{Number(c.demora) > 0 ? 'demora ' + dinero(c.demora) : !c.aprobado ? 'sin aprobar' : ''}</small>
                    </li>
                  ))}
                </ul>
              )}
              {borrando?.id === g.id ? (
                <div className="botonera">
                  <p className="sin-margen">
                    ¿Eliminar este viaje guardado? No se puede deshacer. Los viajes que ya se cargaron no cambian.
                  </p>
                  <button type="button" className="boton peligro" disabled={enviando} onClick={eliminar}>Sí, eliminar</button>
                  <button type="button" className="boton secundario" onClick={() => setBorrando(null)}>No</button>
                </div>
              ) : editando?.id !== g.id && (
                <div className="tres-columnas">
                  <button type="button" className="boton secundario" onClick={() => verCobrado(g)}>
                    {cobrado?.id === g.id ? '🔼 Cobrado' : '🧾 Cobrado'}
                  </button>
                  <button type="button" className="boton secundario" onClick={() => abrir(g)}>✏️ Editar</button>
                  <button type="button" className="boton secundario" onClick={() => { setEditando(null); setError(''); setBorrando(g) }}>
                    🗑️ Eliminar
                  </button>
                </div>
              )}
              {editando?.id === g.id && formulario}
            </li>
          ))}
        </ul>
      )}
      {editando && !editando.id && formulario}
      {error && <p className="aviso error">{error}</p>}
      {!editando && (
        <button type="button" className="boton secundario" onClick={() => abrir(null)}>➕ Agregar un viaje guardado</button>
      )}
    </div>
  )
}
