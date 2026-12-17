# App de remisería — instrucciones para Claude

## Con quién trabajás
- El usuario **no sabe programar**. Explicá todo en **español rioplatense (voseo), en palabras simples**, y decí exactamente qué tocar y dónde (botón por botón).
- Trabaja casi siempre en esta computadora (Windows, en español); a veces desde el celular.
- Temas "a confirmar" o reglas de negocio nuevas: **preguntale antes de implementar**.

## Documentos
- `especificacion-remiseria.md`: reglas de negocio. La sección **"10 bis. Decisiones tomadas"** reemplaza lo que diga el resto (estados del chofer, aceptación de viajes, prioridad, etc.). Anotá ahí cada decisión nueva.
- `supabase/sql/NNN_*.sql`: cambios a la base, numerados y en orden.

## Stack
- Vite + React (JavaScript) + `@supabase/supabase-js`. Estilos en `src/estilos.css`. Pensado para celular.
- Supabase: proyecto `yomjqdbaatydpvazkvvg`. Claves públicas en `.env` (commiteado; solo claves públicas).
  Secretos (VAPID de notificaciones) están en los secrets de Supabase, nunca en el repo.
- Funciones de Supabase: `supabase/functions/usuarios` (crear usuarios / cambiar contraseña), `notificar` (push) y
  `planilla` (escribe los viajes en la planilla de Google Sheets; usa la misma cuenta de servicio `FIREBASE_CUENTA`).
- Notificaciones push web: `public/sw.js`, `src/notificaciones.js`; se disparan al insertar en `ofertas`.
- **Cloudflare Pages: https://senda-segura.pages.dev** (desde el 18/11/2026; publica solo y gratis al hacer push a `main`,
  conectado al repo de GitHub; cuenta de Cloudflare del usuario). La app Android 1.4 abre desde ahí.
- Netlify: https://fastidious-cocada-43719b.netlify.app (también publica con cada push a `main`; queda de reserva para
  los celulares con la app vieja). **18/11: con datos de Claro no se llega a Netlify** (la app quedaba en blanco; la base,
  que va por Cloudflare, sí andaba): por eso el cambio.

## Cómo trabajamos
1. **SQL**: escribí el archivo en `supabase/sql/`, copialo al portapapeles
   (`Get-Content -Raw -Encoding UTF8 <archivo> | Set-Clipboard`) y pedile al usuario que lo pegue en
   Supabase → SQL Editor → + New query → Ctrl+V → Run. Recién después de que diga "listo", verificá
   (consultando la API con la clave anon) y seguí.
2. **Probar en local** antes de publicar: el usuario usa http://localhost:5173 (gestión en ventana normal,
   chofer en incógnito) y en el celular http://192.168.0.101:5173 (mismo WiFi; ahí no andan las notificaciones).
   Levantá el servidor con la configuración `remiseria` de `.claude/launch.json`. Si ve una versión vieja,
   reiniciá el servidor y que recargue con Ctrl+Shift+R.
3. **No hagas push a `main` sin que el usuario lo pida** (publica en Cloudflare y en Netlify). Netlify cuesta créditos:
   plan gratis = 300 créditos/mes y cada publicación gasta 15; `netlify.toml` no publica si no cambió la app. Cuando
   todos los celulares tengan la 1.4, se frenan las publicaciones de Netlify y ya no hace falta publicar por tandas.
4. Funciones de Supabase: `npx.cmd supabase functions deploy <nombre> --project-ref yomjqdbaatydpvazkvvg --use-api`
   (la CLI ya está logueada).
5. En PowerShell, Git/Node pueden no estar en el PATH del proceso: anteponé
   `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User');`
6. Commits en español, con autor "Lucca Raffa".
7. **App Android** (Capacitor, carpeta `android/`): se arma con `.\compilar-app.ps1` (build web + `cap sync` +
   Gradle) → `android\app\build\outputs\apk\debug\app-debug.apk`. Usa Java 21 de `%LOCALAPPDATA%\jdk21`
   (el Java 25 de Android Studio no anda con Gradle 8.14) y el SDK de `%LOCALAPPDATA%\Android\Sdk`.
   `.\compilar-app.ps1 -Prueba` arma una app de prueba con las pantallas de esta compu adentro (para probar
   en el celular antes de publicar). Avisos de viajes en la app: Firebase (proyecto `senda-segura`,
   `android/app/google-services.json`, no es secreto); la clave de la cuenta de servicio está en el secret
   `FIREBASE_CUENTA` de Supabase y la usa `notificar` (tabla `tokens_app`).
   La app **carga las pantallas desde Cloudflare Pages** desde la 1.4 (antes, Netlify; `server.url` en `capacitor.config.json`; sin internet muestra
   `public/sin-internet.html`): los cambios de pantallas llegan solos al publicar (push a `main`). Solo hace falta
   un APK nuevo si cambia la parte nativa (`android/`) o `capacitor.config.json`. La usan choferes **y el dueño**
   (gestión desde el celular). Dentro de la app no andan las web push: por eso los avisos van por Firebase.
   Se firma con la clave de depuración de esta compu (`%USERPROFILE%\.android\debug.keystore`): no borrarla,
   o los celulares no van a poder actualizar sin desinstalar. Parte nativa: `UbicacionService.java`
   (servicio en primer plano que manda a `reportar_mi_ubicacion`), `UbicacionPlugin.java` y `MainActivity.java`
   (desde el 19/10 le pasa el botón atrás del celular a la página: ver `src/atras.js`; APK nuevo en
   `Descargas\Remiseria.apk`, el anterior quedó como `Remiseria-29-9.apk`).

## Estado (6/10/2026)
- **Etapa 1 terminada.** Publicado en Netlify el 29/9/2026 (quedaban ~6 deploys de septiembre; publicar por tandas).
- **Sin Traccar** (decidido 29/9): todos los choferes usan la app Android (`Descargas\Remiseria.apk`, carga las
  pantallas desde Netlify). SQL 021: limpieza y arranque de cero (sin viajes, sin viajes fijos, sin `prueba1`/`prueba2`;
  `ubicaciones` e `historial_ubicacion` por `chofer_id`). Render (repo `remis`) quedó sin uso: se puede borrar
  cuando el usuario quiera (lo hace él: Render → el servicio → Settings → Delete; GitHub → remis → Settings → Archive).
- App Android: ubicación automática (Empezar a trabajar → Terminar el día), revisión de permisos, avisos por Firebase.
  Se mide la confiabilidad con el uso real (`historial_ubicacion` guarda 7 días).
- Hecho también: viajes fijos (`019`) y calendario en Viajes.
- **19/10, después de publicar:** SQL 027 aplicado (números de viaje: crear_viajes_fijos ya no gasta números; renumerados
  desde el 1, FKs a viajes con on update cascade). Se borraron todos los viajes pasados (arranque de cero; quedaron los
  futuros) y las filas de la app en la copia de la planilla; a p2 se le sacó "Alejandro". Falta publicar: viajes sin
  cargar como cartel desplegable abajo de todo en la pantalla del chofer (`ViajesSinCargar.jsx`).
- **Publicado en Netlify el 19/10/2026** (todo lo de abajo; SQL hasta el 026 aplicados). Ese día la publicación se canceló
  sola por la regla `ignore` de `netlify.toml` (sin caché, no tenía con qué comparar): ya está arreglada. Si una publicación
  no aparece, mirar el log en https://app.netlify.com/projects/fastidious-cocada-43719b/deploys (se ve sin entrar).
  **Falta el APK nuevo** (botón atrás, `Descargas\Remiseria.apk`, ya armado): el usuario tiene pendiente decir qué más
  meter en ese APK (actualizarse sola, ubicación tras reiniciar, sonido propio, ícono/nombre, ubicación que ahorra batería).
- Hecho y publicado el 19/10 (funciones `usuarios`, `notificar` y `planilla` en Supabase):
  - Contraseña propia al primer ingreso (SQL 022, `ElegirClave.jsx`).
  - Link del pasajero: foto a pantalla completa, DNI y alias del chofer (SQL 024, tabla `choferes_privado`).
  - Avisos al chofer (2 y 5/10), todos por la tabla `avisos` + `crear_aviso()` (SQL 023) → `notificar` `{aviso_id}`:
    "Es hora de salir" (cron `aviso-hora-de-salir`), "Cambió tu viaje" (horario/origen/destino), "Se anuló tu
    viaje" (también si se lo pasan a otro o queda sin chofer; trigger `viajes_avisar_cambios`). Más alertas
    "no salió" / "sin aceptar" en gestión y advertencia al "Terminar el día". Los avisos en la app los probó
    el usuario el 6/10: andan bien.
- **21-22/10: la app ya está en uso y se van corrigiendo cosas. Publicado en Netlify el 22/10/2026** (SQL hasta el 034
  aplicados, `notificar` subida): Mapa al final para el admin, sin "Transferencia al dueño", botón "Editar cola", avisos a
  los admins ("Salió un viaje" y alertas del cartel rojo, SQL 030; el admin los activa con el cartel amarillo de gestión),
  **adjuntos** en Origen/Destino/Observaciones (SQL 031, `Adjuntos.jsx`, `adjuntos.js`, carpeta privada `adjuntos`),
  origen en recuadro verde "BUSCAR EN" (SQL 032), ofertas de la cola con 2:30 (SQL 033), hora en 24 hs (`ElegirHora.jsx`),
  link del pasajero directo, y los choferes pueden **tomar viajes sin chofer** al minuto (SQL 034, `tomar_viaje`).
  Cuando haya ofertas reales, confirmar que vencen a los 2:30 (no se pudo ver el 22/10).
- **Publicado en Netlify el 24/10/2026** (SQL hasta el 038, `notificar` subida): pedidos del dueño — **recorrido de cada viaje**
  (SQL 036/037, tabla `recorridos`, `RecorridoViaje.jsx`: km, duración, demora = paradas de 3 min o más con puntos rojos,
  línea celeste→azul, ver en grande; solo gestión), lista de viajes por grupos (sin tomar → por salir → en viaje →
  terminados sin aprobar → aprobados), **destino oculto en la oferta hasta aceptar** (SQL 035), hora escrita en 24 hs
  (`ElegirHora.jsx`), al admin le suena solo "Nadie tomó el viaje" (al liberarse para todos), "Agregar" a la derecha,
  **aprobar pagos** (SQL 038: `aprobado_en`/`aprobado_por`, tick + burbuja verde en la lista, solo admins; si cambia el pago
  se pierde la aprobación) y **anulados = "Eliminados"**, solo visibles con su filtro.
- **Publicado en Netlify el 26/10/2026** (SQL hasta el 043): inmediatos sin dirección hasta aceptar (039), "🚫 No ofrecer a"
  por viaje y viaje fijo — nunca se les ofrece a los marcados (040 y 043, `excluidos_vigentes`), destino al cargar el pago
  si faltaba (041), **devolver el viaje** con texto/audio y dónde está el pasajero, vuelve a la cola prioritario (042,
  `DevolverViaje.jsx`, `GrabarAudio.jsx`, audios de choferes en `adjuntos/chofer/<id>/`), lista de viajes: en viaje →
  próximos → terminados sin aprobar → aprobados. **App 1.3 (código 4)**: lo de la 1.2 + permiso de micrófono (para grabar
  al devolver). Es la que se reparte a mano en cada celular (`Descargas\Remiseria.apk`); la 1.2 no se llegó a repartir.
- **Publicado en Netlify el 2/11/2026** (SQL hasta el 045, `notificar` subida): link del pasajero con anticipación en los
  programados (044), chofer y "No ofrecer a" dentro del formulario del viaje, lista de choferes al asignar solo con el
  nombre, "Repetir" sin el botón "No", "Minutos antes para asignar", **tomar un viaje estando en otro: "Lo hago ahora" o
  "Después"**, hasta 2 viajes a la vez (045, `choferes.dos_viajes`, todos en true), los **ocultos** toman viajes sin
  chofer, **ningún chofer puede saber quién hizo un viaje** ("Salió un viaje para Juan" sin el cliente; regla en "10 bis"),
  tiempos con una sola unidad (`cuantoTiempo` en `estados.js`) y **crear un viaje con lo compartido desde WhatsApp**.
  Sin probar con datos reales: dos viajes a la vez y compartir → viaje nuevo (solo en el celular).
- **Publicado en Netlify el 3/11/2026** (SQL hasta el 051, `notificar` subida): "🔔 Mis avisos" (047,
  `MisAvisos.jsx`), destino en los programados asignados (046), "+ Nuevo viaje" azul oscuro, 20 min de anticipación,
  **sacarle el viaje a un chofer / "↩️ Mandar a la cola"** (048, `viajes_sacados`), **viaje asignado que no sale: se lo saca
  la app a los 5 min** (049, `vigilar_salidas`), clip adentro del campo y formulario más apretado, y **clientes guardados**
  (050: tabla `clientes` solo de gestión, pestaña `Clientes.jsx`, buscador `ElegirCliente.jsx`, `clientes.js`; cuenta
  corriente ya elegida al cobrar con `viajes.cuenta_sugerida_id`; WhatsApp directo al teléfono del cliente). Es el paso 1
  para mandarle el link solo al cliente por WhatsApp (pasos 2 y 3, después). El 050 rompió un rato la lista de viajes
  (dos FK a `cuentas_corrientes`; arreglado con el 051) y desde entonces `src/supabase.js` no usa la caché del navegador.
- **18/11/2026: con datos de Claro la app no abría (Netlify inalcanzable desde Claro). Publicado todo en Cloudflare Pages
  y en Netlify** (SQL hasta el 054; función `planilla` con CORS para la página) y **app 1.4 (código 5)** que abre desde
  https://senda-segura.pages.dev (`Descargas\Remiseria.apk`; la anterior, `Remiseria-1.3.apk`). Cada uno entra una vez
  con su usuario. Los de la 1.3 ven "Hay una versión nueva" (con WiFi si son de Claro); los que tienen la v1 (7 celulares
  el 18/11, ver `tokens_app.version`) y los de Claro la reciben por WhatsApp. Auditoría de UX del 17/11 en
  `auditoria-ux/informe-2026-11-17.md` (fuera de git; capturas con datos reales): quedan sus críticos 1 (calendario y
  "Todas las fechas" cortados por el límite de 1000/500 filas) y 2 (sin señal, el chofer pierde la pantalla del viaje).
- **3/11 (publicado el 18/11):** ofertas de la cola con **1:15** (SQL 052) y **arreglo de la planilla**
  (SQL 053, función `planilla` subida): "Su hoja en la planilla" se elige de una lista en `DatosChofer` (las A2 de las hojas
  de los choferes, con `{ accion: 'hojas' }`); la primera vez reescribe sus viajes ya anotados. Filas nuevas al final y todo
  junto. Los nombres de las hojas de cada chofer se cargaron con un SQL aparte (no va al repo). Detalle en `etapa-3-gestion.md`.
  **4/11:** arreglada la copia (comisiones con #N/A, "Facturacion por dia" que sumaba un chofer por día, hoja "Brian" corta)
  con `supabase/functions/arreglar-planilla` (no queda subida). **6/11: la copia pasa a ser la planilla de la app**
  (ver Etapa 3, abajo). También en el 6/11, sin publicar: SQL 054 (link del pasajero con el viaje terminado:
  chofer, DNI y alias sin el mapa, `Seguimiento.jsx`).
- **Publicado el 2/12/2026** (SQL hasta el 058, función `planilla` subida): arreglos de la auditoría del 17/11 (055), **viajes
  guardados de cada cliente con precio recomendado** (056, `ViajesGuardados.jsx`; faltan cargar los precios), **planilla propia
  desde el 19/10, revisada viaje por viaje** (057; los choferes van con su nombre de la app; ver `etapa-3-gestion.md`) y
  **gestión que también maneja** (058: `perfiles.maneja`, pestaña "🚗 Manejar"; en la base se mira `maneja`/`soy_chofer()`, no el
  rol). Por definir con el usuario: una solapa de historial para el chofer (qué muestra y cuántos días).
- **Publicado el 10/12/2026** (SQL 059, 060 y 061 aplicados, `notificar` subida): barra de arriba en un renglón (Manejar antes
  de Mapa, que va último), programado con hora pasada no se guarda (059) y **las ofertas de la cola solo muestran el
  horario hasta aceptar** (060, `mis_ofertas_de_la_cola`; lo que asigna gestión, todo). El 061 (cierra la lectura
  en la base) se pegó el mismo 10/12, apenas publicado.
- **Publicado también el 10/12/2026, más tarde** (SQL 062 aplicado): listas para elegir chofer ordenadas (inmediatos: en servicio
  primero; Claudia y Lucca siempre al final), Choferes segundo en la barra, **sin botones "Volver"** (se vuelve con atrás),
  botoncito de **WhatsApp en cada tarjeta** para mandar el link, y link del pasajero con **Senda Segura y el logo** (también
  pestaña, ícono y vista previa de WhatsApp) y DNI del chofer apenas acepta (062). p2 y Roberto Casco quedaron desactivados.
- **Publicado el 14/12/2026** (SQL 063 aplicado, `notificar` subida): **tocar un aviso lleva a su lugar** (`avisoTocado.js`;
  los de gestión abren el viaje, los de manejar van a "Manejar" o a "Inicio"), número de viaje sacado o más chico, **compartir
  a un viaje a medio cargar** (`viajeAbierto.js`) con buscador, **historial y cuentas del chofer** (063: `cuentas_chofer()`,
  tabla `ajustes_saldo`, `cuentas.js`, `MisCuentas.jsx`; el chofer tiene barra "Inicio / 📒 Historial"; cuentas básicas
  iguales a la planilla, verificado en 12 de 14 choferes; los arreglos de cada uno, en "10 bis") y **ficha
  completa del chofer en Choferes** (Usuarios queda para gestión). Ese día se borraron las 57 hojas ocultas de la planilla
  (ver `etapa-3-gestion.md`). Falta ver la barra del chofer en un celular real (p2 está desactivado).
- **Publicado el 15/12/2026** (SQL 064 aplicado): **choferes que no son dueños del auto** (064: `comisiones.parte_duenio`, se carga
  en la ficha del chofer; por ahora uno solo) y **los saldos arrancan el 15/12** con los de la planilla del dueño (un "fijar" por
  chofer en `ajustes_saldo`, cargado con un SQL que no va al repo; ver "10 bis"). Falta comparar en unos días con esa planilla,
  sobre todo el que no es dueño del auto: su cuenta necesita la nafta cargada en los viajes.
- **Publicado también el 15/12/2026, más tarde** (SQL 065, 066 y 067 aplicados): el chofer puede **cambiar el destino al cargar el pago** (065) y **cuentas corrientes de
  los clientes con saldo** (SQL 066: `movimientos_cuenta`, `cuentas_clientes()`, `cuenta_cliente()`, `linkear_cuenta()`;
  `CuentasCorrientes.jsx`, `cuentasClientes.js`). Primera etapa para **dejar el Excel** (ver "10 bis"). Saldos al 15/12
  ya cargados (montos y nombres: nunca al repo). Los clientes ya están linkeados con su cuenta. SQL 068 aplicado (cartel de clientes sin cuenta). Segunda etapa: **facturación y saldos de todos los
  choferes** (SQL 067: `facturacion()`, `saldos_choferes()`, tabla `dolar_blue` con el cron `dolar-blue`; `Cuentas.jsx` con
  `Facturacion.jsx` y `SaldosChoferes.jsx`; igual a la planilla día por día, salvo dos viajes de prueba de p2). Sigue:
  comparar unas semanas, botón para bajar todo y dejar de escribir en la planilla.
- **Publicado el 16/12/2026:** la app borra sola los avisos viejos al abrirla (`borrarAvisosViejos` en `notificacionesApp.js`; con la app abierta, recién al tocar la pantalla): con avisos
  acumulados, los nuevos llegaban mudos en algún celular. Falta verlo en un celular real. 6 choferes activos siguen con la app v1.
- **Publicado el 17/12/2026** (SQL 069, 070 y 071 aplicados): los fallidos también se aprueban (SQL 069, aplicado); buscador de viajes (SQL 070, aplicado); WhatsApp y mensajes rápidos del chofer al cliente (`ContactoCliente.jsx`);
  el chofer corrige el destino de sus viajes terminados desde el Historial (SQL 071, aplicado);
  al tocar el WhatsApp de una tarjeta ya no se pinta toda de azul (falta verlo en un celular).
- **Publicado el 17/12/2026, más tarde** (SQL 072 aplicado): al devolver un viaje el chofer se puede arrepentir (`DevolverViaje.jsx`); el Historial del chofer ya no
  muestra sus viajes en grande; **operador solo para tirar viajes** (SQL 072, aplicado; `ViajesOperador.jsx`: ve solo los que
  cargó él hasta que terminan, más "Manejar"; hoy no hay ningún operador cargado). Reglas en "10 bis". Lo que se abre desde una lista arranca arriba de todo (`useArriba` en `atras.js`). Viajes sin título ni "Lista / Calendario": Calendario es pestaña propia (`<Viajes calendario />`) y los carteles van en un botón chico "Pendientes". Ficha del chofer por partes (estado con botones de colores; "Historial y cuentas" y "Datos y configuración" en su pantalla; `EditarUsuario` en `Usuarios.jsx`).
- La consulta de solo lectura a la base anda sin que el usuario pegue nada:
  `npx.cmd supabase db query --linked --project-ref yomjqdbaatydpvazkvvg "select …"` (para verificar SQL aplicados).
- **26/10: app Android "Senda Segura" 1.2 (código 3) armada y subida** (`config_app` en versión 3, archivo en Storage
  `app/remiseria-3.apk` y en `Descargas\Remiseria.apk`; la anterior quedó como `Remiseria-19-10.apk`). Trae lo de la v2
  (se actualiza sola, ubicación tras reiniciar, sonido propio, ícono/nombre, frecuencia desde el servidor), **Compartir desde
  WhatsApp** (`CompartidoPlugin.java`, `AgregarCompartido.jsx`) y **avisos con la app abierta** (`capacitor.config.json` →
  `presentationOptions` + `<meta-data>` en el manifest, sin el cual el plugin no los muestra; la página ya no hace pitido
  con la app 3+). Probada en el celular del usuario (compartir y aviso con la app abierta: andan). **Todos los celulares
  tenían la v1**: hay que instalarla a mano una vez en cada uno (se manda el archivo por WhatsApp); de ahí en adelante, con
  `.\publicar-apk.ps1 -Novedades "…"` (arreglado el 26/10) les aparece "Hay una versión nueva" solo. Más adelante: borrar
  solas las fotos y audios viejos.
- Pendiente antes de usarla en serio: cargar los choferes reales (fotos de autos en `Descargas\remises`), instalar la
  app en cada celular (permisos: ubicación "todo el tiempo", batería sin restricciones, notificaciones).
- **Etapa 3** (contexto y estado en `etapa-3-gestion.md`): la app **reemplaza al formulario de Google** y escribe cada viaje
  en la planilla de la remisería (Google Sheets), que sigue siendo la principal para la plata. Hecho y probado el 13/10 con
  una **copia** de la planilla (SQL 025, función `planilla`, secret `PLANILLA_ID`). **Decidido 6/11: no se pasa nada a la
  planilla oficial; la copia ("PRUEBA app - Senda Segura") es la planilla de la app** y se la va a personalizar.
  **El repo es público**: nada de la planilla (nombres, montos) va al repo.
  Decidido 14/10: se empieza a usar la app **en paralelo** con el sistema actual, escribiendo en la copia (los clientes guardados,
  descartados ese día, se hicieron el 2/11).
- **Calendario como el de Samsung** (14/10, falta publicar): cada día muestra sus viajes, se desliza para cambiar de mes y
  se carga un viaje desde un día.
- **Viajes que se repiten** (15/10, SQL 026, falta probar con datos reales y publicar): "Nuevo viaje" → Repetir (días sueltos o
  todas las semanas con desde/hasta), guardados como series en `viajes_fijos`; al cambiar o anular uno se pregunta si es
  solo ese o todos los que faltan (`cambiar_serie`, `anular_serie`). Después: pasada de UX/UI (que quede lindo y con menos
  toques), idealmente con unos días de uso real.
