// Service worker de la app: recibe las notificaciones push aunque la app esté cerrada.
// (No guarda copias de la app: siempre se carga la última versión desde internet.)

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (evento) => evento.waitUntil(self.clients.claim()))

self.addEventListener('push', (evento) => {
  let datos = {}
  try { datos = evento.data ? evento.data.json() : {} } catch { datos = { cuerpo: evento.data?.text() } }

  // silencio: lo puso sin sonido en "Mis avisos" (2/11/2026): llega igual, callado.
  const sonido = datos.silencio
    ? { silent: true }
    : {
        renotify: true,             // vuelve a sonar aunque haya una notificación anterior
        requireInteraction: true,   // queda en pantalla hasta que la toque
        vibrate: [300, 150, 300, 150, 600],
      }
  evento.waitUntil(self.registration.showNotification(datos.titulo || 'Remisería', {
    body: datos.cuerpo || '',
    tag: datos.etiqueta || 'remiseria',
    ...sonido,
    icon: '/icono-192.png',
    badge: '/icono-192.png',
    data: { url: '/', etiqueta: datos.etiqueta || '' },
  }))
})

// Al tocar la notificación, abre la app (o la trae al frente si ya estaba abierta) y la lleva a donde corresponde
// según el aviso (11/12/2026; ver src/avisoTocado.js).
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const etiqueta = evento.notification.data?.etiqueta || ''
  evento.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const v of ventanas) {
      if ('focus' in v) {
        if (etiqueta) v.postMessage({ avisoTocado: etiqueta })
        return v.focus()
      }
    }
    return self.clients.openWindow(etiqueta ? '/?aviso=' + encodeURIComponent(etiqueta) : '/')
  })())
})
