import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

// Los avisos que le llegan a cada uno (los mismos nombres que usa "notificar"). fijo: suena siempre (sus propios viajes).
const AVISOS = [
  { id: 'oferta', para: 'chofer', fijo: true, texto: '🔔 Viaje para vos / 📌 Gestión te asignó un viaje' },
  { id: 'hora_de_salir', para: 'chofer', fijo: true, texto: '🚗 Es hora de salir / ⏰ Todavía no saliste' },
  { id: 'cambio', para: 'chofer', texto: '🔄 Cambió tu viaje' },
  { id: 'anulado', para: 'chofer', texto: '❌ Se anuló tu viaje' },
  { id: 'se_paso', para: 'chofer', texto: '⌛ Se te pasó el viaje' },
  { id: 'para_tomar', para: 'chofer', texto: '🆘 Viaje sin chofer' },
  { id: 'salio', para: 'chofer', texto: '📣 Salió un viaje para otro chofer' },
  { id: 'nadie_tomo', para: 'admin', texto: '⚠️ Nadie tomó el viaje' },
  { id: 'sin_chofer', para: 'admin', texto: '⚠️ Viaje sin chofer' },
  { id: 'devolvio', para: 'admin', texto: '⚠️ Un chofer devolvió el viaje' },
]

// "Mis avisos" (pedido del 2/11/2026): cada uno elige qué avisos le suenan. Los que pone sin sonido le llegan igual,
// callados (SQL 047; los separa la función "notificar"). Desde el 21/12/2026 está en ⚙️ Ajustes. para: de quién son los avisos
// ('admin' para gestión y el operador, 'chofer' para los que manejan; gestión que maneja tiene los dos).
export default function MisAvisos({ perfil, para }) {
  const [sinSonido, setSinSonido] = useState(null) // null = cargando
  const [error, setError] = useState('')
  const avisos = AVISOS.filter((a) => para.includes(a.para))

  // Se lee de nuevo al abrir (por si lo cambió en otro celular).
  useEffect(() => {
    supabase.from('perfiles').select('avisos_sin_sonido').eq('id', perfil.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) setError('No se pudo cargar: ' + error.message)
        setSinSonido(data?.avisos_sin_sonido ?? [])
      })
  }, [perfil.id])

  async function alternar(id) {
    const anterior = sinSonido
    const nuevos = sinSonido.includes(id) ? sinSonido.filter((x) => x !== id) : [...sinSonido, id]
    setSinSonido(nuevos)
    setError('')
    const { error } = await supabase.rpc('guardar_avisos_sin_sonido', { p_tipos: nuevos })
    if (error) {
      setSinSonido(anterior)
      setError('No se pudo guardar: ' + error.message)
    }
  }

  return (
    <section className="tarjeta separada mis-avisos">
      <h2>🔔 Mis avisos</h2>
      {avisos.length > 0 && (
        <>
          {sinSonido === null && !error && <p className="sin-margen">Cargando…</p>}
          {sinSonido !== null && (
            <ul className="lista-avisos">
              {avisos.map((a) => {
                const suena = a.fijo || !sinSonido.includes(a.id)
                return (
                  <li key={a.id}>
                    <span>
                      <strong>{a.texto}</strong>
                    </span>
                    {/* Con un switch que muestra si suena (21/12/2026). */}
                    <button type="button" role="switch" aria-checked={suena} disabled={a.fijo}
                      className={'interruptor-aviso' + (suena ? ' suena' : '')} onClick={() => alternar(a.id)}>
                      <span>{suena ? '🔊 Suena' : '🔕 Sin sonido'}</span>
                      <span className="interruptor" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {error && <p className="aviso error sin-margen">{error}</p>}
        </>
      )}
    </section>
  )
}
