# Pendientes — Senda Segura (actualizado el 17/12/2026)

## 1. Hecho pero sin publicar (en esta compu, sin commit)
- Cuentas de los autos de otro dueño (SQL 073, 17/12): "le paga directo al dueño", Cuentas → Dueños (los tres hermanos) y
  "⛽ Cargué nafta" con el ticket. Ver "10 bis" del 17/12. SQL 073 corrido y probado con datos inventados. Falta: cargar los dueños y el % en las fichas,
  probarlo con datos reales y publicar.
- Sin textos de ayuda en toda la app (17/12). Quedan 4 "vitales" a definir con el usuario (¿con una "i"?): devolver un viaje,
  corregir un pago aprobado, pasos de la ubicación del chofer y "Motivo (lo ve el chofer)".
- Más rápido (17/12): la app se baja por partes (`src/cargar.js`), `public/_headers` (el celular guarda los archivos), relojes
  y consultas que no corren con la app en segundo plano. **SQL 074** (permisos que se calculan una vez por consulta: la lista de
  viajes de 82 a 3 ms; índices; limpieza de ubicaciones a las 4 AM): corrido y verificado (cada rol ve lo mismo que antes).
- "Pendientes" abajo del buscador en Viajes y Fernando siempre al final de las listas para elegir chofer (`src/Viajes.jsx`,
  `src/ElegirChofer.jsx`, `src/ViajesFijos.jsx`, `src/estilos.css`): compilado y probado con datos inventados, sin commit.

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
- 6 choferes activos siguen con la app v1 (se ven en `tokens_app.version`): mandarles
  `Descargas\Remiseria.apk` (1.4) por WhatsApp e instalarla una vez.

## 3. Bugs conocidos o reportados
- **Comisión sobre el peaje (reportado, no encontrado en el código).** En la app la comisión es
  (importe + demora) × %, sin el peaje: `src/cuentas.js` (`cuentasDelViaje`), `viajes_cobrados()` en
  `supabase/sql/067_facturacion.sql` y `guardar_pago()`. Para encontrarlo hace falta **un viaje concreto** (número) donde
  se vea mal. Sospechas: el chofer sumó el peaje dentro del importe al cargar el pago, o es una fórmula de la planilla y
  no de la app.
- **Saldos de los choferes vs. la planilla del dueño**: el 14/12 daban igual en 12 de 14 choferes (las diferencias de esos
  2 están explicadas en "10 bis"). Comparar de nuevo, sobre todo el chofer que no es dueño del auto: su cuenta depende de
  que se cargue la nafta en cada viaje.
- Facturación: igual a la planilla salvo dos viajes de prueba de p2 (no es un error de la app).
- Auditoría UX del 17/11, crítico 2: sin señal, el chofer pierde la pantalla del viaje. Confirmar si sigue pasando.

## 4. Próximos cambios pedidos
- **Gastos del auto** (service, arreglos, seguro, patente) a cargo de los dueños: el usuario lo tiene que charlar.
- **A futuro**: un usuario para el dueño del auto, que vea sus cuentas y los tickets de nafta.
- **Pedidos de Fernando**: no hay ninguno anotado en el repo ni en las conversaciones con Claude. Anotarlos acá.
- **Dejar el Excel (etapa 3)**: comparar unas semanas la app con la planilla, un botón para bajar todo (viajes, cuentas,
  saldos) y después dejar de escribir en la planilla.
- Cargar los precios de los viajes guardados de cada cliente (la lista existe, faltan los precios).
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
