import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase.js'
import { versionDeLaApp } from './actualizacionApp.js'
import { pitido } from './notificaciones.js'

// Avisos de viajes en la app Android (Firebase). En el navegador se usan los de notificaciones.js.

let escuchando = false
let versionApp = null // versión de la app (se guarda con el token: "notificar" elige el canal según la versión)

// Cuando Firebase le da un "token" al celular, se guarda a nombre de quien está usando la app.
function escucharRegistro() {
  if (escuchando) return
  escuchando = true
  PushNotifications.addListener('registration', ({ value }) => {
    localStorage.setItem('token_app', value)
    // (El pedido a Supabase recién sale al esperar la respuesta: por eso el .then.)
    supabase.rpc('guardar_token_app', { p_token: value, p_version: versionApp })
      .then(({ error }) => { if (error) console.error('No se pudo guardar el token de avisos', error.message) })
  })
  PushNotifications.addListener('registrationError', (e) => console.error('No se pudo registrar para avisos', e))
}

// Al tocar un aviso (con la app cerrada o abierta), Firebase pasa la etiqueta que manda "notificar" (11/12/2026).
// Si la app arrancó por el toque, el aviso queda guardado hasta que se escucha.
export function escucharToquesDeAvisos(funcion) {
  PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    funcion(notification?.data?.etiqueta)
  }).catch((e) => console.error('No se pudo escuchar los avisos tocados', e))
}

// Canales de avisos: aparecen arriba de todo, con sonido y vibración, aunque la pantalla esté bloqueada.
//   "viajes": sonido común (cambió tu viaje, se anuló).
//   "avisos_viaje" (app versión 2 o más, que trae el sonido adentro): sonido propio y largo, para que se escuche con el
//   celular en el bolsillo (viaje para vos, gestión te asignó un viaje, es hora de salir).
//   "silencioso": los avisos que cada uno puso sin sonido en "Mis avisos" (2/11/2026): llegan, pero callados.
async function crearCanales() {
  const comun = { importance: 5, visibility: 1, vibration: true, lights: true }
  await PushNotifications.createChannel({ id: 'viajes', name: 'Viajes', description: 'Cambios y anulaciones de tus viajes', ...comun })
  await PushNotifications.createChannel({
    id: 'silencioso', name: 'Sin sonido', description: 'Los avisos que pusiste sin sonido en "Mis avisos"',
    importance: 2, visibility: 1, vibration: false, lights: false,
  })
  if (versionApp >= 2) {
    await PushNotifications.createChannel({
      id: 'avisos_viaje', name: 'Viaje para vos', description: 'Cuando te ofrecen o te asignan un viaje, y cuando es hora de salir',
      sound: 'aviso_viaje.wav', ...comun,
    })
  }
}

export async function permisoNotificacionesApp() {
  return (await PushNotifications.checkPermissions()).receive === 'granted'
}

// Si ya hay permiso, registra el celular (hay que hacerlo cada vez que se abre la app).
export async function prepararNotificacionesApp() {
  if (!(await permisoNotificacionesApp())) return false
  versionApp = (await versionDeLaApp())?.codigo ?? null
  escucharRegistro()
  await crearCanales()
  await PushNotifications.register()
  return true
}

// Pide el permiso (lo muestra Android) y, si lo dan, registra el celular.
export async function pedirNotificacionesApp() {
  const { receive } = await PushNotifications.requestPermissions()
  if (receive !== 'granted') return false
  return prepararNotificacionesApp()
}

// Desde la versión 3 de la app, los avisos suenan y aparecen arriba también con la app abierta (capacitor.config.json →
// presentationOptions). Las versiones viejas no: ahí la página hace un pitido.
export async function avisosConLaAppAbierta() {
  const version = await versionDeLaApp()
  return !!version && version.codigo >= 3
}

// Gestión (admin): con la app abierta, la app vieja no muestra el aviso; que al menos suene un pitido.
// Devuelve una promesa con la escucha (para sacarla con .remove()).
export function sonarConLaAppAbierta() {
  return PushNotifications.addListener('pushNotificationReceived', async () => {
    if (!(await avisosConLaAppAbierta())) pitido()
  })
}

// Borra de la barra de arriba los avisos ya llegados (16/12/2026). En algunos celulares (parece el error conocido de
// Android 16), si queda un aviso sin borrar, los que llegan después no suenan: pasó en el de una chofer.
// - Al abrir la app y al volver a ella, se borran todos: lo que avisaban está en la pantalla.
// - Si llega uno con la app abierta, queda arriba hasta que toquen la pantalla (y nunca antes de los 20 segundos, para que
//   termine de sonar): si nadie lo vio y cierran la app, el aviso sigue ahí.
// - Si llega otro mientras queda uno sin borrar, puede venir mudo: la página hace su pitido. Solo con los de sus propios
//   viajes, que suenan siempre (los demás los puede haber puesto sin sonido en "Mis avisos").
// El cartel fijo de la ubicación no se borra: Android no lo deja. Devuelve la función para dejar de hacerlo.
const SUENAN_SIEMPRE = ['🔔', '📌', '🚗', '⏰'] // viaje para vos, gestión te asignó, es hora de salir, todavía no aceptaste
const ESPERA_PARA_BORRAR = 20000

export function borrarAvisosViejos() {
  let reloj = null
  let llego = null // cuándo llegó el último aviso con la app abierta que sigue arriba (null: no queda ninguno)
  const borrar = () => {
    clearTimeout(reloj)
    if (document.visibilityState !== 'visible') return
    llego = null
    PushNotifications.removeAllDeliveredNotifications().catch((e) => console.error('No se pudieron borrar los avisos', e))
  }
  const alTocar = () => {
    if (llego === null) return
    clearTimeout(reloj)
    reloj = setTimeout(borrar, Math.max(0, llego + ESPERA_PARA_BORRAR - Date.now()))
  }
  borrar()
  document.addEventListener('visibilitychange', borrar)
  document.addEventListener('pointerdown', alTocar, true)
  const escucha = PushNotifications.addListener('pushNotificationReceived', async (aviso) => {
    const quedabaOtro = llego !== null
    clearTimeout(reloj)
    llego = Date.now()
    if (quedabaOtro && SUENAN_SIEMPRE.some((s) => aviso?.title?.startsWith(s)) && await avisosConLaAppAbierta()) pitido()
  })
  return () => {
    clearTimeout(reloj)
    document.removeEventListener('visibilitychange', borrar)
    document.removeEventListener('pointerdown', alTocar, true)
    escucha.then((e) => e.remove()).catch(() => {})
  }
}

// Al cerrar sesión: este celular deja de recibir avisos de ese usuario.
export async function olvidarNotificacionesApp() {
  const token = localStorage.getItem('token_app')
  if (token) await supabase.rpc('borrar_token_app', { p_token: token })
  localStorage.removeItem('token_app')
}
