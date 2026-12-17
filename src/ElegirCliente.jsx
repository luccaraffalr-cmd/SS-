import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { CONSULTA_CLIENTES, CONSULTA_GUARDADOS, buscarClientes, cantidadDeViajes, mismoRecorrido, normalizar, telefonoParaWhatsApp } from './clientes.js'
import { precioParaCampo, textoPrecio } from './viajes.js'

// "23 viajes"
export const textoViajes = (n) => (n === 1 ? '1 viaje' : `${n} viajes`)

// Aviso abajo del teléfono si así no le va a llegar el WhatsApp (por ejemplo, sin código de área).
export function AvisoTelefono({ telefono }) {
  if (!telefono?.trim() || telefonoParaWhatsApp(telefono)) return null
  return <small className="ayuda texto-alerta">⚠️ Así no sirve para WhatsApp: escribilo con el código de área (ej: 11 5555-1234).</small>
}

// Cliente de un viaje o viaje fijo (2/11/2026): buscador de los clientes guardados (por nombre o teléfono, sin importar
// tildes ni mayúsculas). Al tocar uno se completan su teléfono y su nota fija, y aparecen sus viajes guardados (SQL 056,
// 30/11/2026: al tocar uno se llenan origen, destino, observaciones y precio; nada se completa sin tocarlo). Si no está
// guardado, el viaje se carga igual con el nombre escrito.
// datos: { cliente_id, cliente_nombre, cliente_telefono, origen, destino, observaciones, precio }; onCambiar(cambios).
// puedeGuardar: tiene la pestaña Clientes (los admins).
export default function ElegirCliente({ datos, onCambiar, puedeGuardar = true }) {
  const [clientes, setClientes] = useState(null)
  const [guardados, setGuardados] = useState([]) // viajes guardados del cliente elegido
  const [usado, setUsado] = useState(null) // el viaje guardado que se tocó (para cambiar sus observaciones si se toca otro)
  const [buscando, setBuscando] = useState(false) // las sugerencias aparecen recién al escribir o tocar el campo
  const elegido = clientes?.find((c) => c.id === datos.cliente_id)

  useEffect(() => {
    supabase.from('clientes').select(CONSULTA_CLIENTES).then(({ data }) => setClientes(data ?? []))
  }, [])
  useEffect(() => {
    setUsado(null)
    if (!datos.cliente_id) return setGuardados([])
    supabase.from('viajes_guardados').select(CONSULTA_GUARDADOS).eq('cliente_id', datos.cliente_id).order('id')
      .then(({ data }) => setGuardados(data ?? []))
  }, [datos.cliente_id])

  const sugerencias = buscando && !datos.cliente_id && clientes ? buscarClientes(clientes, datos.cliente_nombre) : []
  const noEsta = buscando && !datos.cliente_id && clientes && normalizar(datos.cliente_nombre).length >= 2
    && sugerencias.length === 0

  function elegir(c) {
    setBuscando(false)
    const cambios = { cliente_id: c.id, cliente_nombre: c.nombre }
    if (c.telefono) cambios.cliente_telefono = c.telefono
    const nota = c.nota?.trim()
    if (nota && !datos.observaciones.includes(nota)) {
      cambios.observaciones = datos.observaciones.trim() ? datos.observaciones.trim() + '\n' + nota : nota
    }
    onCambiar(cambios)
  }

  // ✕: vuelve al buscador. Se saca lo que había puesto el cliente (su teléfono y su nota), si no lo cambiaron.
  function sacar() {
    const cambios = { cliente_id: null, cliente_nombre: '' }
    if (elegido?.telefono && datos.cliente_telefono === elegido.telefono) cambios.cliente_telefono = ''
    const nota = elegido?.nota?.trim()
    if (nota && datos.observaciones.includes(nota)) cambios.observaciones = datos.observaciones.replace(nota, '').trim()
    onCambiar(cambios)
    setBuscando(true)
  }

  const esEste = (g) => mismoRecorrido(g, datos)

  // Llena origen, destino y precio. Las observaciones se suman a lo que ya estaba escrito (la nota del cliente, por
  // ejemplo); si antes se había tocado otro viaje guardado, se sacan las de ese.
  function usarGuardado(g) {
    let obs = datos.observaciones
    const viejas = guardados.find((x) => x.id === usado)?.observaciones?.trim()
    if (viejas && obs.includes(viejas)) obs = obs.replace(viejas, '').trim()
    const nuevas = g.observaciones?.trim()
    if (nuevas && !obs.includes(nuevas)) obs = obs.trim() ? obs.trim() + '\n' + nuevas : nuevas
    setUsado(g.id)
    onCambiar({
      origen: g.origen, destino: g.destino ?? '', observaciones: obs,
      precio: precioParaCampo(g.precio), precio_fecha: g.precio === null ? null : g.precio_fecha,
    })
  }

  return (
    <div className="elegir-cliente">
      {datos.cliente_id ? (
        <div>
          <p className="etiqueta-campo">Cliente</p>
          <div className="cliente-elegido">
            <span>👤 <strong>{datos.cliente_nombre || elegido?.nombre}</strong></span>
            <button type="button" onClick={sacar} aria-label="Sacar el cliente y buscar otro">✕</button>
          </div>
        </div>
      ) : (
        <label>
          Cliente
          <input value={datos.cliente_nombre} placeholder="Buscalo por nombre o teléfono" autoComplete="off"
            onFocus={() => setBuscando(true)}
            onChange={(e) => { setBuscando(true); onCambiar({ cliente_nombre: e.target.value }) }} />
        </label>
      )}
      {sugerencias.length > 0 && (
        <ul className="lista-elegir">
          {sugerencias.map((c) => (
            <li key={c.id}>
              <button type="button" className="opcion-viaje" onClick={() => elegir(c)}>
                <strong>👤 {c.nombre}</strong>
                <small>
                  {[c.telefono, puedeGuardar && textoViajes(cantidadDeViajes(c)), c.cuenta && `💳 ${c.cuenta.nombre}`].filter(Boolean).join(' · ')}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {noEsta && (
        <small className="ayuda">No está en Clientes: el viaje se carga igual.{puedeGuardar && ' Para guardarlo: pestaña Clientes → ➕ Nuevo cliente.'}</small>
      )}

      <label>
        Teléfono del cliente
        <input type="tel" value={datos.cliente_telefono} onChange={(e) => onCambiar({ cliente_telefono: e.target.value })} />
        <AvisoTelefono telefono={datos.cliente_telefono} />
      </label>
      {elegido?.cuenta && (
        <p className="nota-cliente">💳 Cuenta corriente: <strong>{elegido.cuenta.nombre}</strong> (el chofer la ve elegida al cobrar)</p>
      )}
      {guardados.length > 0 && (
        <div>
          <p className="etiqueta-campo">Sus viajes guardados (tocá uno para llenar origen, destino, observaciones y precio)</p>
          <ul className="lista-elegir">
            {guardados.map((g) => (
              <li key={g.id}>
                <button type="button" className={'opcion-viaje' + (esEste(g) ? ' elegida' : '')} onClick={() => usarGuardado(g)}>
                  <span>{g.origen}{g.destino && <> → {g.destino}</>}</span>
                  {g.precio !== null && <small>💲 {textoPrecio(g.precio, g.precio_fecha)}</small>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
