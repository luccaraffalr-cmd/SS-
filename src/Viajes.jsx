import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { alCambiarConexion, supabase, traerTodo } from './supabase.js'
import { textoError } from './estados.js'
import { useArriba, useAtras } from './atras.js'
import FormViaje from './FormViaje.jsx'
import TarjetaViaje, { CONSULTA_VIAJES, paraAprobar } from './TarjetaViaje.jsx'
import Calendario from './Calendario.jsx'
import ViajesFijos from './ViajesFijos.jsx'
import { FILTROS_ESTADO, dinero, fechaLocal, totalCobrado, unirFechaHora } from './viajes.js'

// Orden de la lista (pedido del dueño, 26/10/2026): arriba los que se están haciendo, después los próximos (sin tomar o
// aceptados que todavía no salieron), los terminados (los que faltan aprobar) y los aprobados. (Los eliminados solo se
// ven con su filtro.)
function grupoDelViaje(v) {
  if (v.estado === 'asignado' && v.iniciado_en) return 0 // en viaje
  if (['sin_chofer', 'ofrecido', 'asignado'].includes(v.estado)) return 1 // próximos
  if (['finalizado', 'fallido'].includes(v.estado) && v.aprobado_en) return 3 // pago o fallido aprobado
  if (v.estado === 'anulado') return 4
  return 2 // hechos: pago pendiente, finalizado o fallido sin aprobar
}

// Título de cada grupo en la lista (auditoría del 17/11/2026: los grupos estaban, pero no se veían).
const TITULO_GRUPO = ['🚗 En viaje', '🕒 Próximos', '⏳ Hechos, falta aprobar', '✅ Aprobados', '🗑️ Eliminados']

// "Todas las fechas": los viajes que todavía piden algo van todos; los cerrados, de a tandas (auditoría del 17/11/2026).
const ESTADOS_VIVOS = 'sin_chofer,ofrecido,asignado,pago_pendiente'
const VIVOS = `estado.in.(${ESTADOS_VIVOS}),and(estado.in.(finalizado,fallido),aprobado_en.is.null)`
const POR_TANDA = 200
const MAXIMO_BUSCADOS = 100 // el buscador trae los más nuevos

// Opciones del filtro de estado: los mismos nombres que la lista y el detalle (FILTROS_ESTADO, en viajes.js). "Aprobado"
// (24/10/2026) y "Aceptado", "En viaje" y "Rechazado" (23/11/2026) no son estados de la base: separan uno.

// Gestión: todos los viajes con su estado, con filtros por fecha, estado y chofer. Los admins aprueban los pagos y
// los fallidos (16/12/2026): tickean los viajes y confirman con la burbuja verde de abajo.
// calendario: la pestaña "Calendario" (17/12/2026: antes era "📋 Lista / 📅 Calendario" adentro de Viajes); hace lo mismo
// que antes, y abre y carga los viajes igual que la lista.
export default function Viajes({ esAdmin, abrir = null, calendario = false }) {
  const [viajes, setViajes] = useState(null)
  const [choferes, setChoferes] = useState([])
  const [editando, setEditando] = useState(null) // null = lista; 'nuevo' = alta; objeto = edición
  const [vista, setVista] = useState(calendario ? 'calendario' : 'lista') // 'lista' | 'calendario' | 'fijos'
  const [verPendientes, setVerPendientes] = useState(false) // el botón "Pendientes" abierto (17/12/2026)
  const [filtroFecha, setFiltroFecha] = useState(fechaLocal())
  const [filtroEstado, setFiltroEstado] = useState('')
  const [filtroChofer, setFiltroChofer] = useState('')
  const [ahora, setAhora] = useState(Date.now())
  const [errorCarga, setErrorCarga] = useState('')
  const [pagosPendientes, setPagosPendientes] = useState(0) // de todas las fechas
  const [sinPlanilla, setSinPlanilla] = useState([]) // n.º de los viajes que no se pudieron pasar a la planilla
  const [diaCalendario, setDiaCalendario] = useState(fechaLocal()) // día elegido en el calendario (se recuerda al volver)
  const [fechaNueva, setFechaNueva] = useState(null) // viaje nuevo cargado desde un día del calendario
  const [elegidos, setElegidos] = useState([]) // viajes tickeados para aprobar
  const [paraAprobarTotal, setParaAprobarTotal] = useState(0) // pagos, de todas las fechas
  const [fallidosTotal, setFallidosTotal] = useState(0) // fallidos sin aprobar, de todas las fechas
  const [aprobando, setAprobando] = useState(false)
  const [errorAprobar, setErrorAprobar] = useState('')
  const [cuantosCerrados, setCuantosCerrados] = useState(POR_TANDA) // "Todas las fechas": cuántos cerrados se piden
  const [cerrados, setCerrados] = useState(null) // { mostrados, de }: para "Ver más"
  // Buscador (16/12/2026, SQL 070): en los viajes de todas las fechas; mientras se busca, los filtros no cuentan.
  const [texto, setTexto] = useState('') // lo que se va escribiendo
  const [busqueda, setBusqueda] = useState('') // lo que se busca (al dejar de escribir; '' = no se está buscando)
  const [encontrados, setEncontrados] = useState(null) // cuántos hay en total
  const ultimoPedido = useRef(0)

  useEffect(() => {
    const limpio = texto.trim().length >= 2 ? texto.trim() : ''
    const reloj = setTimeout(() => { setBusqueda(limpio); setElegidos([]) }, limpio ? 350 : 0)
    return () => clearTimeout(reloj)
  }, [texto])

  const cargar = useCallback(async () => {
    const pedido = ++ultimoPedido.current // si mientras tanto se pidió otra cosa, esta respuesta no se usa
    supabase.from('viajes').select('id', { count: 'exact', head: true }).eq('estado', 'pago_pendiente')
      .then(({ count }) => setPagosPendientes(count ?? 0))
    supabase.from('viajes').select('id', { count: 'exact', head: true }).eq('estado', 'finalizado').is('aprobado_en', null)
      .then(({ count }) => setParaAprobarTotal(count ?? 0))
    supabase.from('viajes').select('id', { count: 'exact', head: true }).eq('estado', 'fallido').is('aprobado_en', null)
      .then(({ count }) => setFallidosTotal(count ?? 0))
    supabase.from('planilla_envios').select('viaje_id').eq('pendiente', true).not('error', 'is', null).order('viaje_id')
      .then(({ data }) => setSinPlanilla((data ?? []).map((e) => e.viaje_id)))

    const filtrar = (consulta) => {
      if (filtroFecha) {
        const desde = unirFechaHora(filtroFecha, '00:00')
        const hasta = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + 1)
        consulta = consulta.gte('hora_asignacion', desde.toISOString()).lt('hora_asignacion', hasta.toISOString())
      }
      // Los eliminados (anulados) no se ven en ningún lado, salvo con el filtro "Eliminado" (24/10/2026).
      if (filtroEstado !== 'anulado') consulta = consulta.neq('estado', 'anulado')
      const filtro = FILTROS_ESTADO.find(([id]) => id === filtroEstado)
      if (filtro) consulta = filtro[2](consulta)
      if (filtroChofer === 'ninguno') consulta = consulta.is('chofer_id', null)
      else if (filtroChofer) consulta = consulta.eq('chofer_id', filtroChofer)
      return consulta
    }

    let data, error, total = null
    if (busqueda) {
      let count
      ;({ data, error, count } = await supabase.rpc('buscar_viajes', { p_texto: busqueda }, { count: 'exact' }).select(CONSULTA_VIAJES)
        .order('hora_asignacion', { ascending: false }).order('id', { ascending: false }).limit(MAXIMO_BUSCADOS))
      if (!error && pedido === ultimoPedido.current) setEncontrados(count ?? data.length)
    } else if (filtroFecha) {
      // Un día: todos.
      ;({ data, error } = await traerTodo((de, a) => filtrar(supabase.from('viajes').select(CONSULTA_VIAJES))
        .order('hora_asignacion').order('id').range(de, a)))
    } else {
      // Todas las fechas (auditoría del 17/11/2026: antes traía 500 cualquiera y faltaban viajes): los que todavía piden
      // algo (por salir, en viaje, pago pendiente, sin aprobar) van todos; los ya cerrados (aprobados,
      // eliminados), del más nuevo al más viejo, de a POR_TANDA con "Ver más".
      const [vivos, cerrados] = await Promise.all([
        traerTodo((de, a) => filtrar(supabase.from('viajes').select(CONSULTA_VIAJES)).or(VIVOS)
          .order('hora_asignacion').order('id').range(de, a)),
        filtrar(supabase.from('viajes').select(CONSULTA_VIAJES, { count: 'exact' }))
          .not('estado', 'in', `(${ESTADOS_VIVOS})`).or('estado.not.in.(finalizado,fallido),aprobado_en.not.is.null')
          .order('hora_asignacion', { ascending: false }).order('id', { ascending: false }).range(0, cuantosCerrados - 1),
      ])
      error = vivos.error || cerrados.error
      data = error ? null : [...vivos.data, ...cerrados.data]
      total = error ? null : { mostrados: cerrados.data.length, de: cerrados.count ?? cerrados.data.length }
    }
    if (pedido !== ultimoPedido.current) return
    setErrorCarga(error ? textoError(error) : '')
    if (error) return setViajes((antes) => antes ?? []) // sin señal: se queda la lista que ya estaba a la vista
    setCerrados(total)
    // Por grupo; dentro de cada grupo, los que faltan del más próximo al más lejano y los terminados, el más reciente arriba.
    setViajes(data.sort((a, b) => {
      const grupoA = grupoDelViaje(a), grupoB = grupoDelViaje(b)
      if (grupoA !== grupoB) return grupoA - grupoB
      const dif = new Date(a.hora_asignacion) - new Date(b.hora_asignacion)
      return grupoA <= 1 ? dif : -dif
    }))
  }, [filtroFecha, filtroEstado, filtroChofer, cuantosCerrados, busqueda])

  // Al cambiar un filtro, los cerrados vuelven a la primera tanda.
  useEffect(() => { setCuantosCerrados(POR_TANDA) }, [filtroFecha, filtroEstado, filtroChofer])

  useEffect(() => {
    if (calendario) return // el calendario lee sus viajes solo
    cargar()
    const canal = supabase.channel('gestion-viajes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'viajes' }, cargar)
      .subscribe()
    const dejarDeEscuchar = alCambiarConexion((hay) => { if (hay) cargar() }) // al volver la señal
    return () => { supabase.removeChannel(canal); dejarDeEscuchar() }
  }, [cargar, calendario])

  useEffect(() => {
    supabase.from('perfiles').select('id, nombre').eq('maneja', true).eq('activo', true).order('nombre')
      .then(({ data }) => setChoferes(data ?? []))
    // Cada pocos segundos: actualiza las cuentas regresivas y le pide al servidor que pase
    // al siguiente chofer las ofertas vencidas (sin esperar al minuto del servidor).
    // En segundo plano, ni lo uno ni lo otro (17/12/2026).
    const reloj = setInterval(() => { if (!document.hidden) setAhora(Date.now()) }, 5 * 1000)
    // (El pedido recién sale al esperar la respuesta: por eso el .then.)
    const revisar = setInterval(() => { if (!document.hidden) supabase.rpc('revisar_asignaciones').then(() => {}) }, 20 * 1000)
    return () => { clearInterval(reloj); clearInterval(revisar) }
  }, [])

  // El viaje abierto se actualiza solo (auditoría del 17/11/2026: seguía diciendo "Esperando que acepte" después de que
  // el chofer aceptó). Lo que se está escribiendo en el formulario no se pisa: FormViaje lo guarda aparte.
  const idEditando = editando && editando !== 'nuevo' ? editando.id : null
  useEffect(() => {
    if (!idEditando) return
    const canal = supabase.channel(`viaje-abierto-${idEditando}-${Date.now()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'viajes', filter: `id=eq.${idEditando}` }, async () => {
        const { data } = await supabase.from('viajes').select(CONSULTA_VIAJES).eq('id', idEditando).maybeSingle()
        if (data) setEditando((actual) => (actual && actual.id === data.id ? data : actual))
      })
      .subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [idEditando])

  async function abrirViaje(id) {
    const { data } = await supabase.from('viajes').select(CONSULTA_VIAJES).eq('id', id).single()
    if (data) setEditando(data)
  }
  // Un aviso tocado ("Nadie tomó el viaje"…) abre ese viaje (11/12/2026; lo manda Gestion.jsx).
  useEffect(() => {
    if (abrir?.id) abrirViaje(abrir.id)
  }, [abrir]) // eslint-disable-line react-hooks/exhaustive-deps

  // El botón atrás del celular hace lo mismo que "Volver" (con viajes tickeados, los destickea; y buscando, borra la búsqueda).
  useAtras(!!texto, () => setTexto(''))
  useAtras(!!editando, () => { setEditando(null); cargar() })
  useAtras(vista === 'fijos', () => setVista(calendario ? 'calendario' : 'lista'))
  useAtras(verPendientes, () => setVerPendientes(false))
  useArriba(editando?.id ?? editando)
  useArriba(vista === 'fijos')
  useAtras(elegidos.length > 0 && !editando, () => setElegidos([]))

  const alternarElegido = (id) => {
    setErrorAprobar('')
    setElegidos((lista) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]))
  }

  async function aprobarElegidos() {
    setErrorAprobar('')
    setAprobando(true)
    const { error } = await supabase.rpc('aprobar_pagos', { p_viajes: elegidos })
    setAprobando(false)
    if (error) return setErrorAprobar('No se pudieron aprobar: ' + error.message)
    setElegidos([])
    cargar()
  }

  // Títulos de grupo solo si hay más de un grupo en la lista.
  const conGrupos = new Set((viajes ?? []).map(grupoDelViaje)).size > 1

  // "#12, #15 · $ 25.000": los viajes tickeados y lo que pagaron los pasajeros en total.
  const tickeados = (viajes ?? []).filter((v) => elegidos.includes(v.id))
  const cuantosFallidos = tickeados.filter((v) => v.estado === 'fallido').length
  const queAprueba = elegidos.length === 1 ? (cuantosFallidos ? 'el fallido' : 'el pago')
    : cuantosFallidos === 0 ? `${elegidos.length} pagos`
    : cuantosFallidos === elegidos.length ? `${elegidos.length} fallidos` : `${elegidos.length} viajes`
  const detalleAprobar = `#${elegidos.slice(0, 6).join(', #')}${elegidos.length > 6 ? '…' : ''}`
    + (cuantosFallidos < elegidos.length ? ` · ${dinero(tickeados.reduce((suma, v) => suma + totalCobrado(v), 0))}` : '')
    + (cuantosFallidos > 0 && cuantosFallidos < elegidos.length ? ` · ${cuantosFallidos} ${cuantosFallidos === 1 ? 'fallido' : 'fallidos'}` : '')

  // Los carteles de arriba: todas las fechas, con ese estado (y sin la búsqueda).
  const verTodos = (estado) => {
    setVerPendientes(false); setTexto(''); setFiltroFecha(''); setFiltroEstado(estado); setFiltroChofer('')
  }

  if (editando) {
    return <FormViaje viaje={editando === 'nuevo' ? null : editando} fechaInicial={editando === 'nuevo' ? fechaNueva : null}
      esAdmin={esAdmin}
      onListo={() => { setEditando(null); cargar() }} />
  }
  if (vista === 'fijos') return <ViajesFijos onVolver={() => setVista(calendario ? 'calendario' : 'lista')} />
  const botones = (
    <div className="dos-columnas">
      <button className="boton" onClick={() => { setFechaNueva(null); setEditando('nuevo') }}>+ Nuevo viaje</button>
      <button className="boton secundario sin-margen-arriba" onClick={() => setVista('fijos')}>🔁 Viajes fijos</button>
    </div>
  )

  // Qué hay en "Pendientes", en corto ("12 pagos · 3 fallidos"). Lo que ya se está mirando con su filtro, no.
  const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
  const pendientes = [
    esAdmin && paraAprobarTotal > 0 && !(filtroEstado === 'finalizado' && !filtroFecha && !busqueda)
      && cuantos(paraAprobarTotal, 'pago para aprobar', 'pagos para aprobar'),
    esAdmin && fallidosTotal > 0 && !(filtroEstado === 'fallido' && !filtroFecha && !busqueda)
      && cuantos(fallidosTotal, 'fallido', 'fallidos'),
    pagosPendientes > 0 && cuantos(pagosPendientes, 'sin cargar el pago', 'sin cargar el pago'),
    sinPlanilla.length > 0 && cuantos(sinPlanilla.length, 'sin pasar a la planilla', 'sin pasar a la planilla'),
  ].filter(Boolean)

  if (vista === 'calendario') {
    return (
      <main className="pantalla">
        {botones}
        <Calendario ahora={ahora} onAbrir={setEditando} elegido={diaCalendario} onElegir={setDiaCalendario}
          onNuevo={(fecha) => { setFechaNueva(fecha); setEditando('nuevo') }} />
      </main>
    )
  }

  return (
    <main className={'pantalla' + (elegidos.length > 0 ? ' con-burbuja' : '')}>
      {errorAprobar && <p className="aviso error">{errorAprobar}</p>}
      {botones}

      <input type="search" className="buscador-viajes separada" value={texto} onChange={(e) => setTexto(e.target.value)}
        placeholder="🔍 Buscar por cliente, dirección o chofer" autoComplete="off" aria-label="Buscar viajes" />
      {/* Todo lo que está esperando algo, en un solo botón (17/12/2026: la pantalla estaba muy cargada), abajo del buscador. Al tocarlo se ven
          los carteles de siempre; cada uno lleva a esos viajes. */}
      {pendientes.length > 0 && (
        <button type="button" className={'boton-pendientes' + (verPendientes ? ' abierto' : '')} title={pendientes.join(' · ')}
          aria-label={'Pendientes: ' + pendientes.join(', ')} aria-expanded={verPendientes}
          onClick={() => setVerPendientes(!verPendientes)}>
          Pendientes <span aria-hidden="true">{verPendientes ? '▴' : '▾'}</span>
        </button>
      )}
      {verPendientes && <div className="lista-pendientes-viajes">
      {esAdmin && paraAprobarTotal > 0 && !(filtroEstado === 'finalizado' && !filtroFecha && !busqueda) && (
        <button className="aviso-pagos aviso-aprobar"
          onClick={() => verTodos('finalizado')}>
          ✓ {paraAprobarTotal} {paraAprobarTotal === 1 ? 'pago' : 'pagos'} para aprobar — tocá para verlos
        </button>
      )}
      {esAdmin && fallidosTotal > 0 && !(filtroEstado === 'fallido' && !filtroFecha && !busqueda) && (
        <button className="aviso-pagos aviso-aprobar"
          onClick={() => verTodos('fallido')}>
          ✓ {fallidosTotal} {fallidosTotal === 1 ? 'fallido' : 'fallidos'} para aprobar — tocá para verlos
        </button>
      )}
      {pagosPendientes > 0 && (
        <button className="aviso-pagos" onClick={() => verTodos('pago_pendiente')}>
          ⏳ {pagosPendientes} {pagosPendientes === 1 ? 'viaje' : 'viajes'} con pago pendiente — tocá para verlos
        </button>
      )}
      {sinPlanilla.length > 0 && (
        <button className="aviso-pagos aviso-planilla" onClick={() => { setVerPendientes(false); abrirViaje(sinPlanilla[0]) }}>
          ⚠️ {sinPlanilla.length === 1 ? 'El viaje' : `${sinPlanilla.length} viajes`} #{sinPlanilla.slice(0, 5).join(', #')}
          {sinPlanilla.length > 5 && '…'} no se {sinPlanilla.length === 1 ? 'pudo' : 'pudieron'} pasar a la planilla — tocá para ver
        </button>
      )}
      </div>}
      {busqueda && encontrados !== null && !errorCarga && (
        <p className="ayuda sin-margen">
          {encontrados === 0 ? 'Ningún viaje coincide con la búsqueda.'
            : `${encontrados} ${encontrados === 1 ? 'viaje' : 'viajes'}, de todas las fechas.`
              + (encontrados > MAXIMO_BUSCADOS ? ` Se ven los ${MAXIMO_BUSCADOS} más nuevos.` : '')}
        </p>
      )}

      {!busqueda && <div className="filtros">
        <label>
          Fecha
          <input type="date" value={filtroFecha} onChange={(e) => setFiltroFecha(e.target.value)} />
        </label>
        <div className="botones-rapidos">
          <button className={filtroFecha === fechaLocal() ? 'activo' : ''} onClick={() => setFiltroFecha(fechaLocal())}>Hoy</button>
          <button className={filtroFecha === '' ? 'activo' : ''} onClick={() => setFiltroFecha('')}>Todas las fechas</button>
        </div>
        <label>
          Estado
          <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)}>
            <option value="">Todos</option>
            {FILTROS_ESTADO.map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
          </select>
        </label>
        <label>
          Chofer
          <select value={filtroChofer} onChange={(e) => setFiltroChofer(e.target.value)}>
            <option value="">Todos</option>
            <option value="ninguno">Sin chofer</option>
            {choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
      </div>}

      {viajes === null && <p>Cargando…</p>}
      {errorCarga && <p className="aviso error">No se pudieron cargar los viajes: {errorCarga}</p>}
      {!errorCarga && !busqueda && viajes?.length === 0 && (
        <>
          <p className="ayuda">No hay viajes con estos filtros.</p>
          {(filtroFecha !== fechaLocal() || filtroEstado || filtroChofer) && (
            <button className="boton secundario"
              onClick={() => { setFiltroFecha(fechaLocal()); setFiltroEstado(''); setFiltroChofer('') }}>
              Limpiar filtros (ver los de hoy)
            </button>
          )}
        </>
      )}
      <ul className="lista">
        {viajes?.map((v, i) => (
          <Fragment key={v.id}>
          {conGrupos && (i === 0 || grupoDelViaje(viajes[i - 1]) !== grupoDelViaje(v)) && (
            <li className="titulo-grupo">{TITULO_GRUPO[grupoDelViaje(v)]}</li>
          )}
          <li>
            <TarjetaViaje v={v} ahora={ahora} mostrarFecha={!filtroFecha || !!busqueda} onAbrir={() => setEditando(v)}
              onTickear={esAdmin && paraAprobar(v) ? () => alternarElegido(v.id) : undefined}
              elegido={elegidos.includes(v.id)} />
          </li>
          </Fragment>
        ))}
      </ul>
      {!busqueda && !filtroFecha && cerrados && cerrados.de > 0 && (
        <p className="ayuda" style={{ textAlign: 'center' }}>
          {cerrados.mostrados < cerrados.de
            ? `Viajes ya cerrados: se ven los ${cerrados.mostrados} más nuevos de ${cerrados.de}.`
            : `Se ven todos los viajes ya cerrados (${cerrados.de}).`}
        </p>
      )}
      {!busqueda && !filtroFecha && cerrados && cerrados.mostrados < cerrados.de && (
        <button className="boton secundario" onClick={() => setCuantosCerrados((n) => n + POR_TANDA)}>
          Ver {Math.min(POR_TANDA, cerrados.de - cerrados.mostrados)} más
        </button>
      )}

      {elegidos.length > 0 && (
        <div className="burbuja-aprobar">
          <button className="boton" disabled={aprobando} onClick={aprobarElegidos}>
            {aprobando ? 'Aprobando…' : `✅ Aprobar ${queAprueba}`}
            {/* Qué se aprueba (auditoría del 17/11/2026): los números y la plata. */}
            {!aprobando && <small className="detalle-aprobar">{detalleAprobar}</small>}
          </button>
          <button className="cancelar-burbuja" onClick={() => setElegidos([])}>Cancelar</button>
        </div>
      )}
    </main>
  )
}
