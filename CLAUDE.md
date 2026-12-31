# Senda Segura — app de la remisería (instrucciones para Claude)

App para manejar una remisería: gestión carga viajes, la cola de choferes los reparte, el chofer los hace desde la app
Android, carga el pago y la app lleva las cuentas de choferes y clientes. El pasajero recibe un link de seguimiento.
Lo pendiente está en **`PENDIENTES.md`**. Las reglas del negocio completas, en `especificacion-remiseria.md`.

## Con quién trabajás
- El usuario (Lucca, hijo del dueño) **no sabe programar**. Hablale en **español rioplatense (voseo), en palabras simples**,
  y decí exactamente qué tocar y dónde (botón por botón). Trabaja en Windows (en español), a veces desde el celular.
- Reglas de negocio nuevas o "a confirmar": **preguntale antes de implementar**. Ante una idea, primero si es para ahora.
- Admins: Lucca y Fernando (los dos también manejan). Claudia (mamá de Lucca) es chofer. Los tres van siempre últimos en
  las listas para elegir chofer (`AL_FINAL` en `ElegirChofer.jsx`).

## Stack
- **Vite + React 19 (JavaScript, sin TypeScript)** + `@supabase/supabase-js`. Estilos a mano en `src/estilos.css`
  (sin framework). Pensado para celular. Mapa con Leaflet; cola ordenable con dnd-kit.
- **Supabase** (proyecto `yomjqdbaatydpvazkvvg`): base Postgres con RLS, funciones RPC, realtime, Storage, pg_cron y
  pg_net. Claves públicas en `.env` (commiteado: solo claves públicas). Secretos (VAPID, `FIREBASE_CUENTA`,
  `PLANILLA_ID`, `BACKUP_ID`) en los secrets de Supabase, **nunca en el repo**.
- **Cloudflare Pages** (principal): https://senda-segura.pages.dev. Publica solo con cada push a `main`. Gratis.
- **Netlify** (de reserva, para celulares con la app vieja): https://fastidious-cocada-43719b.netlify.app. **Suspendido desde
  el 23/12/2026** (sin créditos: 300/mes, 15 por publicación): `netlify.toml` tiene `ignore = "exit 0"` y no publica nada.
  Con datos de Claro no se llega a Netlify: por eso existe Cloudflare.
- **App Android** (Capacitor, `android/`): carga las pantallas desde Cloudflare, manda la ubicación (servicio nativo) y
  recibe los avisos por **Firebase** (proyecto `senda-segura`). Dentro de la app no andan las web push.
- **Google Sheets**: la función `planilla` escribe cada viaje cobrado en "PRUEBA app - Senda Segura" (la planilla de la app).
  **Nunca escribir en la planilla oficial del dueño.**
- **Traccar ya no se usa** (desde el 29/9/2026). El repo `remis` de Render quedó sin uso.

## Carpetas
- `src/`: pantallas (un `.jsx` por pantalla o pieza) y lógica compartida (`.js`). Entrada: `main.jsx` → `App.jsx`
  (login y elige la pantalla por rol) → `Gestion.jsx` (admin/operador, barra de pestañas) o `Chofer.jsx`.
  - Lógica sin pantalla: `estados.js` (nombres y tiempos), `viajes.js`, `cuentas.js` (cuentas del chofer),
    `atras.js` (botón atrás del celular: `useAtras`; scroll: `useArriba`), `notificaciones*.js`, `adjuntos.js`, `fotos.js`.
- `supabase/sql/NNN_*.sql`: todos los cambios a la base, numerados y en orden (van del 001 al 088).
- `supabase/functions/`: `usuarios` (crear usuarios, contraseñas), `notificar` (push web + Firebase), `precio-viaje`
  (km y precio sugerido con Google Maps, SQL 081), `planilla`
  (Google Sheets), `backup` (cada noche copia las cuentas corrientes, los saldos de los choferes y las cuentas de los dueños a la planilla "Backup cuentas corrientes - Senda
  Segura" del Drive de Lucca, SQL 083 y 084; importa `src/cuentas.js`) y `arreglar-planilla` (de una sola vez; no está subida).
- `public/`: `sw.js` (web push), `sin-internet.html` (lo muestra la app sin conexión), íconos y logo.
- `android/`: parte nativa (`UbicacionService.java`, `UbicacionPlugin.java`, `CompartidoPlugin.java`, `MainActivity.java`).
- `especificacion-remiseria.md`: reglas. **La sección "10 bis. Decisiones tomadas" manda** sobre el resto; anotá ahí cada
  decisión nueva con la fecha. `etapa-3-gestion.md`: la planilla y la plata.
- `auditoria-ux/`: informe del 17/11 (fuera de git las capturas: tienen datos reales).

## Correr y probar
- Servidor local: configuración `remiseria` de `.claude/launch.json` (`npm run dev`, puerto 5173). El usuario prueba en
  http://localhost:5173 (gestión en ventana normal, chofer en incógnito) y en el celular http://192.168.0.101:5173.
  Si ve una versión vieja: reiniciar el servidor y Ctrl+Shift+R.
- `npm run build` antes de publicar. No hay tests automáticos: se prueba en el navegador, con datos inventados
  (reemplazando `window.fetch`) o con viajes reales de cliente "PRUEBA UX …" que nunca se finalizan.
- En PowerShell, si Git/Node no están en el PATH:
  `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`.
  En Bash: `export PATH="$PATH:/c/Program Files/nodejs"`. No hay Python en esta compu.

## Publicar
- **No hagas push a `main` sin que el usuario lo pida** (publica en Cloudflare; Netlify está suspendido). Después del push, verificá que
  Cloudflare tenga la versión nueva (buscando un texto nuevo en su `assets/index-*.js`).
- Commits en español, autor "Lucca Raffa" (`git -c user.name="Lucca Raffa" commit`).
- **SQL**: escribí `supabase/sql/NNN_*.sql`, copialo (`Get-Content -Raw -Encoding UTF8 <archivo> | Set-Clipboard`) y pedile
  que lo pegue en Supabase → SQL Editor → + New query → Ctrl+V → Run. Recién cuando diga "listo", verificá y seguí.
- Consultas de solo lectura (sin que pegue nada):
  `npx.cmd supabase db query --linked --project-ref yomjqdbaatydpvazkvvg "select …"` (después,
  `git checkout supabase/.temp`). Para probar un cambio: `begin; … rollback;`.
- Funciones: `npx.cmd supabase functions deploy <nombre> --project-ref yomjqdbaatydpvazkvvg --use-api`.
- **APK**: `.\compilar-app.ps1` → `android\app\build\outputs\apk\debug\app-debug.apk` (Java 21 de `%LOCALAPPDATA%\jdk21`,
  SDK en `%LOCALAPPDATA%\Android\Sdk`; `-Prueba` arma una con las pantallas locales). `.\publicar-apk.ps1 -Novedades "…"`
  la sube y a los celulares les aparece "Hay una versión nueva". Solo hace falta APK nuevo si cambia `android/` o
  `capacitor.config.json`. Se firma con `%USERPROFILE%\.android\debug.keystore`: **no borrarla** (si no, hay que
  desinstalar en cada celular). Versión actual: **1.4 (código 5)**, en `Descargas\Remiseria.apk`.

## Tablas principales (Supabase)
- `perfiles`: cada usuario (`rol`: admin | operador | chofer | duenio; `maneja`: también hace viajes; `activo`).
- `choferes`: estado (fuera_de_servicio | libre | en_cola | en_viaje), puesto en la cola, `oculto`, `dos_viajes`, auto.
  `choferes_privado`: DNI y alias. `comisiones`: % de cada chofer y `parte_duenio` (si el auto no es suyo).
- `viajes`: el viaje (cliente, origen, destino, horas, estado, chofer, pago: importe, demora, peaje, nafta, forma de
  pago, cuenta, `comision_porcentaje` guardado, aprobación). `ofertas`: a quién se le ofreció y qué contestó.
  `viajes_fijos`: series que se repiten. `viajes_sacados`, `registro` (historial de cada viaje), `cambios_pago`.
- `clientes`, `viajes_guardados` (con precio recomendado), `cuentas_corrientes` + `movimientos_cuenta` (saldos de clientes).
- `ajustes_saldo`: pagos y arreglos del saldo de cada chofer (un "fijar" = saldo de arranque; con fecha futura = préstamo por
  vencer). `dolar_blue`: cotización.
- Dueños de los autos: `duenios` (con `perfil_id` si tiene usuario), `duenios_auto` (qué autos), `movimientos_duenio`, `gastos_auto` (con `descuenta`: lo pagó la remisería; fecha futura = todavía no cuenta), `gastos_fijos` (gastos que se repiten, SQL 087),
  `cargas_nafta` (con ticket).
- `avisos_cliente` (lo que el chofer le avisa al cliente por el link de seguimiento, SQL 088). `avisos` (todas las notificaciones; `crear_aviso()` → función `notificar`), `tokens_app`, `push_suscripciones`.
- `ubicaciones`, `historial_ubicacion` (7 días), `claves_ubicacion`, `recorridos`. `planilla_envios`, `config_app`.
- Funciones clave: `mi_rol()`, `soy_chofer()`, `puede_gestionar()`, `asignar_pendientes()` (cron cada minuto),
  `guardar_pago()`, `cuentas_chofer()`, `saldos_choferes()`, `facturacion()`, `cuentas_clientes()`.
  Crons: asignar-pendientes, viajes-fijos, aviso-hora-de-salir, planilla-reintentos, avisos de gestión, dolar-blue, backup-cuentas (3:00), gastos-fijos (0:05).

## Reglas del negocio (resumen; el detalle en "10 bis")
- **Cola**: el chofer toca "Anunciarme" y entra al final; gestión lo agrega, lo saca o lo mueve (arrastrando). Al terminar
  un viaje queda Libre y tiene que anunciarse de nuevo. Si le sacan un viaje que estaba haciendo, vuelve al puesto 1.
  Los **ocultos** no entran a la cola, pero se les asigna a mano o toman viajes sin chofer.
- **Asignación**: el viaje se le **ofrece** al primero de la cola, que tiene **1:15** para aceptar; si rechaza o no contesta,
  pasa al siguiente y él sigue primero. Prioridad: ⭐ priorizados → programados → inmediatos (por hora de asignación).
  Gestión puede asignar a cualquiera (también a uno En viaje: queda como su próximo viaje). "🚫 No ofrecer a" excluye
  choferes. Viaje sin chofer: cualquier chofer lo puede tomar al minuto. Asignado que no sale: se lo saca la app a los 5 min.
  La oferta de la cola no muestra destino ni dirección hasta aceptar. El chofer puede devolver un viaje (vuelve prioritario).
- **Privacidad**: ningún chofer puede saber quién hizo un viaje. El operador no ve plata ni viajes ajenos.
- **Roles**: admin ve todo. **Operador**: solo carga viajes y ve los suyos hasta que terminan, más "Manejar". Chofer:
  Inicio + Historial. Todos tienen "⚙️ Ajustes" (modo oscuro de cada dispositivo en `tema.js`, avisos, cerrar sesión). Gestión que maneja tiene la pestaña "🚗 Manejar". **Dueño de auto** (`duenio`): solo su cuenta
  (`CuentaDuenio.jsx`, `cuenta_de_duenio()`), sin datos de clientes; anota lo que cobró y sus gastos (SQL 082). Un permiso nuevo nunca puede ser "cualquiera con rol".
- **Pago**: al terminar, el chofer carga importe, demora, peaje, nafta y forma de pago (efectivo, transferencia al chofer,
  transferencia al dueño, cuenta corriente). Los pagos y los fallidos los **aprueba** un admin.
- **Comisiones**: % por chofer (20% por defecto), guardado en cada viaje. **Comisión = (importe + demora) × %; el peaje no
  paga comisión.** Si el auto no es del chofer, la ganancia (total − comisión − nafta) se reparte con el dueño del auto.
- **Cuenta del chofer (rendición)**: no hay fecha fija de rendición; es un saldo que se acumula. Saldo = anterior +
  comisión − lo que cobra gestión de sus viajes (importe + demora + peaje) ± ajustes. Positivo = el chofer le debe a la
  remisería (rojo); negativo = la remisería le debe (verde). Los saldos arrancan el 15/12/2026 (un "fijar" por chofer).
- **Cuentas corrientes de clientes**: cada viaje a cuenta suma; los pagos restan; saldos desde el 15/12/2026. El viaje se
  carga con el cliente guardado, que ya trae su cuenta linkeada.
- **Facturación**: comisión de la remisería por mes, día y chofer (desde el 19/10/2026), también en dólares (blue).

## Convenciones de código
- Nombres y comentarios **en español** (variables, funciones, tablas, columnas). Comentarios que expliquen el porqué,
  con la fecha del pedido cuando es una decisión del negocio.
- Componentes funcionales con hooks; nada de librerías de estado ni de estilos. Lecturas con `supabase.from(...)`;
  todo lo que cambia datos importantes, por **RPC security definer** que controla permisos en la base (RLS siempre).
- Pantallas internas: se vuelve con el botón atrás (`useAtras`), **sin botones "Volver"**; lo que se abre desde una lista
  arranca arriba (`useArriba`). Sin carteles flotantes. **Sin textos que expliquen qué hace cada cosa** (17/12):
  solo datos, estados, errores y confirmaciones; si algo es vital, se charla con el usuario y va con una "i" de info. Hora en 24 hs. Tiempos con una sola unidad (`cuantoTiempo`).
- Archivos con CRLF. Una FK nueva entre dos tablas que ya tienen una rompe los embeds de PostgREST (pasó con el 050).

## Reglas que no se rompen
- **El repo es público**: nada de nombres de clientes, montos ni datos de la planilla en el repo. Esos datos van solo en
  SQL que se copia al portapapeles (y no se guarda). Nunca commitear `auditoria-ux/capturas/` ni `supabase/.temp/cli-latest`.
- No escribir contraseñas ni loguearse por el usuario. Viajes de prueba: cliente "PRUEBA UX …", nunca finalizarlos.
- Borrar las funciones de Supabase temporales después de usarlas.
