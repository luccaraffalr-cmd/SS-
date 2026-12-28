# Pendientes — Senda Segura (actualizado el 28/12/2026)

## 1. Hecho últimamente
- Gastos futuros y programados en las cuentas de los dueños (SQL 087 corrido, 28/12, publicado): "Lo pagó" el dueño o la
  remisería, días futuros ("Próximos") y "🔁 Se repite" cada N días/semanas/meses, se anota solo. Admins y dueños. Probado en la
  base (rollback) y con datos inventados; el backup los copia en "Gastos programados".
- Copia de las cuentas en Drive (SQL 083 y 084 corridos, función `backup` subida, 23/12): todas las noches a las 3:00, en la
  planilla "Backup cuentas corrientes - Senda Segura": cuentas corrientes, saldos y ajustes de los choferes, y cuentas, pagos y
  gastos de los dueños, más el historial de saldos. Revisada: los saldos dan igual que en la app.
- Chofer en viaje que toca "Tomar este viaje": primero "⚠️ Estás en un viaje" (23/12). Probado con datos inventados.
- Los dueños anotan pagos y gastos en su cuenta (SQL 082 corrido, 23/12, publicado). Probado en la base (rollback) y con
  datos inventados.
- **Precios** (22/12, publicado): precio sugerido que aprende de lo cobrado (SQL 080, corrido: 595 viajes guardados con
  precio) y precio por km con Google Maps (SQL 081 corrido, función `precio-viaje` subida). Falta: revisar los lugares
  (Cuentas → 💲 Precios → "🔎 Buscar los lugares más usados" y revisarlos en el mapa).
- Peajes de los autos que rinden a gestión, para gestión desde el 18/12, no para los dueños; y los gastos del auto suman al dueño
  en vez de restar (21/12). Publicado.
- Usuario para los dueños de los autos (SQL 079 corrido, función `usuarios` subida, publicado: 21/12): rol "Dueño de auto", ve
  solo su cuenta. 23/12: creados los de los 3 dueños del auto que rinde a gestión. El del dueño de los otros dos autos, después de escuchar lo que
  opinan ellos.
- Gastos de un solo dueño y el total de los dueños de un auto (SQL 078, 18/12): corrido y publicado.
- Préstamos con vencimiento en la cuenta del chofer (18/12): "Por vencer" y se suman solos el día que vencen. Publicado.
- Gastos de los autos con dueño (SQL 076, 18/12): "🔧 Anotar un gasto" en la cuenta de cada dueño; se reparte entre los dueños del
  auto. SQL 076 corrido; publicado.
- SQL 077 (18/12, corrido): el registro de las tareas automáticas (cron.job_run_details, 72 MB y casi 1 MB por día) se borra solo
  y deja 3 días.
- Un dueño con varios autos (SQL 075, 17/12): Cuentas → Dueños agrupado por chofer, cada chofer por separado y el total del dueño.
  SQL 075 corrido y verificado; publicado.
- Cuentas por partes (17/12): arranca con la lista de las 4 y se entra a cada una. Publicado.
- Sin textos de ayuda en toda la app (17/12, publicado). Los 4 "vitales" (23/12, sin publicar): devolver un viaje y "Motivo"
  con una "i" (`Info.jsx`); corregir un pago aprobado y los pasos de la ubicación quedan a la vista.

## 2. A medias o sin verificar en un celular real
- Avisos que no suenan (a Claudia y a otro chofer): la app borra sola los avisos viejos al abrirla (16/12). Falta confirmar con
  ellos que ya no les pasa.
- Mensajes rápidos de WhatsApp del chofer al cliente: confirmar que abren WhatsApp con el texto.
- Tocar el WhatsApp de una tarjeta ya no la pinta de azul: verlo en un celular.
- Barra "Inicio / 📒 Historial" del chofer y la línea "Tenés un viaje para contestar": verla en el celular de un chofer.
- **Operador**: hecho y publicado (17/12), pero no hay ninguno cargado. Darle el rol al chico de la noche: Choferes → su
  nombre → ⚙️ Datos y configuración → Rol: Operador → Guardar. Probarlo con él la primera noche.
- Ficha del chofer: el usuario la quiere ir armando "por etapas". La primera etapa (estado con botones de colores,
  "Historial y cuentas" y "Datos y configuración" aparte) está publicada; faltan definir las siguientes.
- Dos viajes a la vez y "compartir desde WhatsApp → viaje nuevo": sin probar con datos reales.
- Ofertas de la cola: confirmar con ofertas reales que vencen a los **1:15**.
- **Urgente desde el 23/12 (Netlify suspendido: la app v1 se queda con lo viejo)**: 6 choferes activos siguen con la app v1 (se ven en `tokens_app.version`): mandarles
  `Descargas\Remiseria.apk` (1.4) por WhatsApp e instalarla una vez.

## 3. Bugs conocidos o reportados
- **Comisión sobre el peaje (reportado, no encontrado en el código).** En la app la comisión es
  (importe + demora) × %, sin el peaje: `src/cuentas.js` (`cuentasDelViaje`), `viajes_cobrados()` en
  `supabase/sql/067_facturacion.sql` y `guardar_pago()`. Para encontrarlo hace falta **un viaje concreto** (número) donde
  se vea mal. Sospechas: el chofer sumó el peaje dentro del importe al cargar el pago, o es una fórmula de la planilla y
  no de la app.
- **Saldos de los choferes vs. la planilla del dueño** (revisado el 23/12, día por día desde el 15/12): sin errores de cuentas.
  Los autos con dueño dan igual hasta el 22/12. En los demás, las diferencias son un pago o un viaje anotado un día antes o
  después, y desde el 18-19/12 la planilla ya no tiene muchos viajes (los choferes dejaron de cargar el formulario): la app
  tiene más. A mirar con el dueño: un auto directo el 21-22/12 (la app tiene 6 viajes más; la planilla tiene un "Efectivo" que
  la app no tiene).
- Facturación: igual a la planilla salvo dos viajes de prueba de p2 (no es un error de la app).
- Auditoría UX del 17/11, crítico 2: sin señal, el chofer pierde la pantalla del viaje. Confirmar si sigue pasando.

## 4. Próximos cambios pedidos
- **Pedidos de Fernando**: no hay ninguno anotado en el repo ni en las conversaciones con Claude. Anotarlos acá.
- **Dejar el Excel (etapa 3)**: comparar unas semanas la app con la planilla, un botón para bajar todo (viajes, cuentas,
  saldos) y después dejar de escribir en la planilla.
- Precios, más adelante: agente de IA que decida el precio, peajes del mapa, "adicional si vuelve" y viajes tarifados.
- Link del pasajero: marcar el origen y cuánto le falta al auto para llegar (pedido del 22/12; el usuario lo dejó para más adelante). El tiempo que
  falta gasta consultas de Google: calcularlo cada 2 minutos por viaje y solo mientras va a buscarlo.
- Pendiente con el dueño: qué va en "Cliente Cuenta Corriente" de la planilla cuando el pasajero le transfiere al dueño.
- Más adelante: borrar solas las fotos y audios viejos de Storage.

## 5. Ideas ofrecidas que el usuario no contestó
- En un viaje fallido: "En realidad se hizo" → cargar el pago.
- Mensajes rápidos "No te encuentro" y "Te paso mi alias".
- Botón atrás en los pasos de "🏁 Finalicé".
- Achicar a un renglón la tarjeta "Activá las notificaciones".
- APK nuevo (para la parte nativa: actualizarse sola ya está; quedan ideas sueltas de batería y sonido).

## 6. Limpieza posible (no se borró nada: preguntarle antes al usuario)
- `supabase/functions/arreglar-planilla/`: función de una sola vez (4/11), no está subida. Se puede borrar del repo.
- `esAsignableSinChofer` en `src/viajes.js`: no la usa nadie.
- Clases CSS sin uso en `src/estilos.css`: `.sin-pago` y `.viaje-cliente`.
- Exports que solo se usan dentro de su propio archivo (se les puede sacar el `export`): `CartelAlertas`,
  `cuentasDelViaje`, `porNombre`, `alFinal`, `textoOpcionChofer`, `leerHora`, `esErrorDeRed`, `MINUTOS_SIN_SENAL`,
  `permisoNotificacionesApp`, `textoDias`.
- `etapa-3-gestion.md` y las secciones 3, 3 bis y 4.3 de `especificacion-remiseria.md` tienen partes viejas que ya
  reemplazó "10 bis" (por ejemplo "el chofer no puede rechazar viajes"). Se podrían marcar como reemplazadas.
- `android/app/build` (28 MB) y `dist/`: se generan solos y no están en git; se pueden borrar para liberar espacio.
- Fuera del repo (lo hace el usuario): borrar el servicio de Render y archivar el repo `remis` de GitHub.
