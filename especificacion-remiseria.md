# App de gestión de remisería — Especificación funcional

> Documento armado con el dueño de la remisería a partir de cómo funciona hoy el negocio.
> Describe **reglas de negocio**. Las decisiones técnicas quedan a criterio del desarrollador,
> salvo el stack indicado. Lo marcado como **[A CONFIRMAR]** tiene un comportamiento por
> defecto que se puede usar hasta hablarlo con el dueño.

---

## 1. Contexto

- Hoy los clientes piden viajes por **WhatsApp**. El dueño/coordinador los reenvía a un grupo de choferes y el viaje le toca al que llegó primero a la base.
- Hay unos **12 choferes**, cada uno con su celular Android y **auto fijo**.
- Para compartir la ubicación con el cliente se usa **Traccar**, pero se pierde la señal por varios minutos. No se sabe si es porque bloquean el celular o cierran la app.
- El objetivo es reemplazar el grupo de WhatsApp con una app de dos partes:
  - **Panel de gestión** (dueño y operadores)
  - **App de choferes**
- El uso principal es **desde el celular**, tanto en gestión como en la app de choferes.

**Stack:** Netlify (hosting) + Supabase (Postgres, Auth, Realtime, Storage, Edge Functions).

---

## 2. Roles y usuarios

| Rol | Puede |
|---|---|
| **Admin (dueño)** | Todo: usuarios, roles, comisiones, cuentas corrientes, reportes, configuración. |
| **Operador** | Desde el 17/12/2026, **solo carga viajes**: ve, corrige, asigna o elimina los que cargó él hasta que terminan, y además maneja. No ve nada más (ver 10 bis). |
| **Chofer** | Anunciarse o darse de baja de la cola, ver su viaje asignado, finalizarlo y cargar el pago, ver su propio saldo. |

- Los usuarios y roles se crean desde gestión.
- El perfil del chofer incluye nombre, teléfono, **foto del auto**, datos del auto (modelo, color, patente) y **% de comisión**.

---

## 3. Cola de choferes (base)

- El chofer toca **"Anunciarse"** y queda al **final** de la cola. No se verifica por GPS.
  - Lo puede tocar **aunque no esté en la base**. Por ejemplo, el coordinador lo llama y le dice "anunciate que tenés un viaje".
- El chofer puede **darse de baja solo** de la cola.
- Al **finalizar un viaje**, el chofer no vuelve solo a la cola: tiene que anunciarse de nuevo, y queda al final. El importe o la distancia del viaje no importan.
- **Anulación:** si gestión anula un viaje ya asignado, el chofer vuelve al **puesto 1** de la cola, aunque el que estaba atrás ya haya tomado otro viaje.
- **Gestión de la cola desde el panel:**
  - Botón **"Agregar a la cola"**: abre la lista de choferes que no están anunciados, y al tocar uno lo anuncia (entra al final, igual que si lo hubiera hecho él).
  - Botón **"Sacar"** al lado de cada chofer en la cola.
  - Opcional: poder mover a un chofer de posición.

---

## 3 bis. Estados del chofer: conectado, yendo, en cola

### Flujo del chofer
1. **Abre la app → Conectado** (automático, sin tocar nada). Significa solo que tiene la app abierta, **no que esté trabajando**.
2. Cuando sale para la base toca **"Yendo"** → avisa que está en camino a trabajar.
3. Cuando llega a la base toca **"Anunciarse"** → entra al final de la **cola**.
4. Para dejar de trabajar toca **"Desconectarme"**.

### Estados
| Estado | Significado | Quién lo ve |
|---|---|---|
| **Desconectado** | No está usando la app. | Gestión |
| **Conectado** | Abrió la app, todavía no trabaja. | **Solo gestión** |
| **Yendo** | En camino a la base. | Gestión y choferes |
| **En cola** | Anunciado en la base, con su posición. | Gestión y choferes |
| **En viaje** | Tiene un viaje asignado. | Gestión y choferes |

- **"Yendo" no reserva lugar en la cola.** La cola sigue siendo por orden de llegada (orden en que se anuncian).
- La asignación automática toma **solo a los que están en cola**. Gestión sí puede asignar a mano un viaje a un chofer que está "Yendo" (o en cualquier estado).
- Se puede tocar "Anunciarse" sin haber pasado por "Yendo" (ej. el coordinador lo llama y le dice que se anuncie).
- **No puede desconectarse con un viaje asignado sin finalizar.** Primero lo finaliza.
- Gestión puede cambiar el estado de cualquier chofer.

### Qué ve el chofer (en cualquier estado)
- Sus propios viajes: historial, viajes con pago pendiente (para cargarlos) y programados que tiene asignados.
- **Los viajes esperando chofer y los programados próximos**, para que un chofer que no está trabajando vea que hace falta gente y salga a trabajar.
- De esos viajes ajenos ve solo lo necesario (hora, zona de origen y destino). **Los datos del cliente** (nombre, teléfono, dirección exacta) **se muestran solo cuando el viaje se le asigna**.
- La cola y quién está "Yendo".
- Ver un viaje no le da derecho a elegirlo: cuando se anuncia, se le asigna el que corresponda según las reglas de asignación.

### Choferes ocultos
- En el perfil del chofer, gestión puede activar la opción **"Oculto"**.
- El chofer oculto **ve todo** lo que ve cualquier chofer (viajes, cola, quién está yendo).
- **Los demás choferes no lo ven en ningún lado** (ni en la cola, ni "Yendo", ni en viaje). Gestión lo ve siempre.
- **No entra en la cola ni recibe asignaciones automáticas.** Solo recibe viajes que gestión le asigna a mano (ej. choferes de refuerzo o que trabajan de vez en cuando). Desde el 27/10/2026 también puede tomar los viajes sin chofer (ver "10 bis").
- En la app no tiene botón de "Anunciarse" (sí de "Yendo" y "Desconectarme", que solo ve gestión).
- Comisión, cuenta corriente, notificaciones y cierre de viaje funcionan igual que para cualquier chofer.
- **Viajes asignados a un chofer oculto:** para los demás choferes el viaje aparece como **"No disponible"**. Gestión y el chofer oculto ven el estado real.

### Cortes de señal
- El estado se guarda en la base de datos, así que se sigue viendo aunque el chofer cierre la app o apague el celular.
- Junto a cada chofer se muestra **"último reporte hace X min"**.
- Si un chofer **Yendo, En cola o En viaje** pasa más de X minutos sin reportar (configurable, ej. 5), **no cambia de estado**: aparece una **alerta "sin señal"** en gestión para que lo llamen.
- Si un chofer que solo estaba **Conectado** (no trabajando) cierra la app, pasa a **Desconectado** sin alerta.

---

## 4. Viajes

### 4.1 Datos del viaje
Cliente (guardado o suelto), teléfono, origen, destino, observaciones, **hora de asignación** y **chofer elegido** (opcional).

- **El precio no se carga al crear el viaje.** Se carga siempre al finalizar (ver sección 5).
- Viajes con espera, ida y vuelta, etc.: no tienen lógica especial. Se aclaran en observaciones y se reflejan en el importe final.

### 4.2 Hora de asignación
**Todos los viajes tienen una hora de asignación:**
- **Viaje programado:** gestión carga la hora de presentación en la dirección del cliente (ej. 15:00) y la hora de asignación, que por defecto es 20 minutos antes (14:40; hasta el 2/11/2026 eran 30) y es editable.
- **Viaje inmediato:** la hora de asignación es **el momento en que se carga** en la app.

Un viaje es **asignable** cuando su hora de asignación ya llegó o ya pasó.

### 4.3 Reglas de asignación

**Orden de prioridad entre viajes:** si hay varios viajes asignables y un solo chofer, se asigna **el que tenga la hora de asignación más temprana**.

**Regla A — Un viaje se vuelve asignable:** se asigna automáticamente al **primero de la cola**. Si la cola está vacía, queda **sin chofer** esperando.

**Regla B — Se anuncia un chofer:** si hay viajes asignables sin chofer, se le asigna **en ese momento** el de hora de asignación más temprana, sin pasar por la cola. Si no hay ninguno, entra a la cola.
- Los programados no se asignan *solo* a su hora exacta: se asignan a esa hora **o en cualquier momento posterior** en que haya un chofer disponible.

**Regla C — Asignación manual:** gestión puede asignar cualquier viaje a cualquier chofer, cambiar el chofer asignado o **dejar el viaje sin chofer**.

**Regla D — Chofer elegido al cargar el viaje:**
- Hay clientes que piden un chofer en particular. Al cargar el viaje, gestión puede elegir el chofer.
- Ese viaje **queda asignado a ese chofer** aunque no esté en la cola y aunque esté ocupado. La cola no lo toma.
- En gestión estos viajes se muestran **resaltados en naranja**, para saber que tienen chofer fijo.
- Gestión puede **cambiarlo a otro chofer** o **dejarlo sin chofer**. Si lo deja sin chofer, pasa a ser un **viaje común** y entra en las reglas A y B.
- **[A CONFIRMAR]** Si el chofer elegido estaba en la cola cuando se le asigna el viaje, ¿sale de la cola? *Por defecto: sí, sale de la cola cuando le toca hacer ese viaje (a su hora de asignación).*

**Regla E — Cola:** cuando un chofer recibe un viaje, sale de la cola.

**Ejemplo que tiene que funcionar:**
- Hay un programado con presentación 15:00 y asignación 14:30. Hay un solo chofer en la cola.
- A las 14:29 entra un viaje inmediato (asignación 14:29) → se le asigna al único chofer.
- A las 14:30 el programado se vuelve asignable, pero la cola está vacía → queda sin chofer.
- A las 14:45 se anuncia otro chofer → se le asigna el programado en ese momento.

**Alertas en gestión:** los viajes asignables sin chofer tienen que verse de forma muy visible, sobre todo los programados cerca de su hora de presentación.

**Notificación al chofer:** cuando se le asigna un viaje, le llega una **notificación push al celular, con sonido**.

**El chofer no puede rechazar viajes.** Solo gestión anula o reasigna.

### 4.4 Estados del viaje

| Estado | Significado |
|---|---|
| **Sin chofer** | Asignable pero todavía sin chofer (o programado cuya hora de asignación todavía no llegó). |
| **Asignado** | Tiene chofer y todavía no lo finalizó. |
| **Pago pendiente** | El chofer finalizó el viaje pero eligió "cargar pago después". |
| **Finalizado** | Viaje hecho y con pago cargado. |
| **Fallido** | El chofer lo marcó como fallido (ej. el cliente no estaba). |
| **Anulado** | Anulado desde gestión. |

- **En gestión se ven TODOS los viajes con su estado**, con filtros por estado, chofer y fecha.
- Los viajes en **Pago pendiente** tienen que destacarse, para que el admin vea qué choferes deben cargar pagos.

### 4.5 Flujo del chofer al terminar
El chofer toca **"Finalicé"** y elige una de tres opciones:
1. **Cargar pago:** ingresa importe y forma de pago → estado **Finalizado**.
2. **Cargar después:** estado **Pago pendiente**. Después puede cargarlo desde una lista de "mis viajes sin pago".
3. **Fallido:** estado **Fallido**. No genera importe ni comisión. **[A CONFIRMAR]** ¿Tiene que cargar un motivo? *Por defecto: motivo opcional.*

En los tres casos, el chofer queda libre y se tiene que anunciar de nuevo para volver a la cola.

- **[A CONFIRMAR]** Si el viaje es fallido, ¿el chofer vuelve al puesto 1, como con una anulación, o al final? *Por defecto: al final, como un viaje normal.*

---

## 5. Importe y forma de pago

- El **importe se carga siempre al finalizar** (lo carga el chofer).
- Formas de pago:
  1. Efectivo (cobra el chofer)
  2. Transferencia al chofer
  3. Transferencia al dueño
  4. Cuenta corriente del cliente o empresa
- Gestión puede **cargar o corregir** importe y forma de pago de cualquier viaje. Los cambios quedan registrados.

---

## 6. Comisiones y cuenta corriente del chofer

La liquidación es **situacional**: a veces el dueño le paga al chofer en el momento, a veces queda a cuenta, a veces el chofer le debe al final del día. Por eso **no hay fecha fija de rendición**. Cada chofer tiene una **cuenta corriente** con saldo acumulado.

- Comisión **configurable por chofer**, por defecto **20%**. Se guarda el % vigente en cada viaje, para que un cambio de comisión no altere el historial.
- **Movimientos automáticos al cargar el pago de un viaje:**
  - Efectivo o transferencia al chofer → el chofer le debe al dueño la **comisión** (20%).
  - Transferencia al dueño o cuenta corriente → el dueño le debe al chofer el **neto** (80%).
- **Movimientos manuales** (solo admin), en cualquier dirección y en cualquier momento:
  - "El chofer me pagó $X"
  - "Le pagué al chofer $X"
  - Ajustes, con motivo.
- **Saldo neto** en tiempo real: quién le debe a quién y cuánto.
- **Resumen por chofer** (filtrable por fechas): viajes por estado, total recaudado por forma de pago, comisiones, movimientos manuales y saldo.
- El chofer ve **su propio** saldo y movimientos, pero no los de otros.

---

## 7. Clientes

- Se guardan **solo los que el dueño elija**: nombre, teléfono y direcciones frecuentes.
- Al cargar un viaje, se busca el cliente por nombre o teléfono y se autocompletan los datos.
- **Cuenta corriente de clientes y empresas:** los viajes pagados "a cuenta" suman deuda, y gestión registra los pagos. Saldo e historial por cliente.

---

## 8. Seguimiento en vivo (etapa 2)

- En gestión, cada viaje **asignado** tiene un botón **"Compartir"** que genera un **link único** para reenviar por WhatsApp (idealmente con la opción de compartir nativa del celular).
- El link muestra:
  - **Mapa con la ubicación del auto en tiempo real**
  - **Foto del auto**, modelo, color, patente y nombre del chofer
- El cliente **no instala nada** ni se loguea.
- El link **se desactiva** cuando el chofer finaliza el viaje o gestión lo anula.
- En gestión también: **mapa con todos los choferes** en vivo.

### Problema actual a resolver
Hoy la ubicación "desaparece" por varios minutos. Hay que diseñar para que **no pase ni con la pantalla bloqueada ni con la app en segundo plano**.

- **No es obligatorio seguir con Traccar** ni ninguna tecnología en particular. Se puede hacer app Android, web o una combinación. El criterio es **que funcione de forma confiable**.
- Referencia técnica: una web/PWA en el navegador **no puede** mandar ubicación de forma confiable con la pantalla bloqueada en Android. Opciones razonables:
  - App Android nativa o híbrida (ej. Capacitor) con **servicio en primer plano** de ubicación.
  - Transitorio: seguir con Traccar Client y que mande los datos a un endpoint propio en Supabase.
- En cualquier caso, hay que **desactivar la optimización de batería** para la app en cada celular. Conviene que la app guíe al chofer para hacerlo.
- Gestión debería ver el **"último reporte"** de ubicación de cada chofer (ej. "hace 3 min") para detectar cortes.

---

## 8 bis. Idea a futuro: pedido de viajes por el pasajero (a evaluar)

> No entra en las primeras etapas. Queda anotado para definirlo más adelante con el dueño.

- **Solo pueden pedir clientes guardados.** Cada cliente tiene su **link personal** (único, generado desde gestión en su ficha, para mandárselo por WhatsApp). El link ya lo identifica, así que no necesita loguearse, y trae precargados sus datos y direcciones frecuentes.
  - Gestión puede **desactivar o regenerar** el link de un cliente (por ejemplo, si lo compartió o dejó de ser cliente).
- Pensado sobre todo para **programados**. Los viajes inmediatos siguen entrando por WhatsApp, como hoy.
- Datos del formulario: origen, destino, fecha y hora de presentación, observaciones (nombre y teléfono ya vienen del cliente).
- **El pedido no entra directo como viaje.** Llega a gestión como **"Solicitud"** y el dueño u operador la **confirma** (se convierte en viaje programado normal) o la **rechaza**.
  - **Al confirmar**, gestión define **con cuántos minutos de anticipación se asigna el chofer** (ej. 10, 30 o los que considere). La hora de asignación del viaje se calcula así: hora de presentación menos esos minutos.
  - El campo viene precargado con el valor por defecto (30 min) y conviene tener botones rápidos (10 / 20 / 30 / 45) además de poder escribir cualquier valor.
- Al confirmar o rechazar, gestión le avisa al cliente por WhatsApp (al principio a mano; más adelante se puede automatizar).
- Notificación en gestión cuando entra una solicitud nueva.
- **Anticipación mínima para pedir: 1 hora.**
- **Seguridad del link:** quien tenga el link puede usarlo, porque funciona como una llave. Lo cubren tres cosas:
  1. Toda solicitud requiere confirmación de gestión.
  2. El link se puede desactivar o regenerar en cualquier momento.
  3. **La confirmación siempre se envía al teléfono registrado del cliente**, nunca a un número cargado en el formulario. Si el pedido lo hizo otra persona con su link, el cliente real se entera.
  4. **Mejora opcional:** pedir un **PIN de 4 dígitos** por cliente (lo define gestión y se lo pasa al cliente) antes de enviar la solicitud.

---

## 8 ter. Idea a futuro: respuesta automática por WhatsApp (a evaluar)

> No entra en las primeras etapas.

- Objetivo: que cuando un cliente escribe al WhatsApp de la remisería, un bot lo salude y le pida los datos del viaje:
  1. ¿Para qué hora necesita el viaje?
  2. ¿A qué dirección se envía el auto?
  3. ¿Hasta dónde va? (opcional, puede no contestar)
- Con esas respuestas, el bot crea una **"Solicitud"** en gestión (la misma de la sección 8 bis), que el dueño confirma o rechaza. El bot **no confirma viajes solo**.
- Si el cliente escribe algo que el bot no entiende, o pide hablar con alguien, pasa a atención manual.
- **Requisito técnico:** usar la **API oficial de WhatsApp (WhatsApp Cloud API de Meta)**. No usar librerías no oficiales que automatizan WhatsApp Web, porque Meta puede **bloquear el número**. Revisar requisitos de verificación, costos vigentes y si el número actual puede seguir usándose en el celular al mismo tiempo.
- Mientras tanto, se usa el **mensaje de bienvenida automático de WhatsApp Business** (gratis, sin desarrollo).
- **Integración:** el bot tiene que ser **parte de esta misma app** (por ejemplo, un webhook en Supabase Edge Functions que recibe los mensajes de WhatsApp y crea las solicitudes). No es un sistema aparte.
- **Costos (a verificar al momento de desarrollarlo):** el acceso a la API es gratis y los mensajes entrantes también. Desde el 1/10/2026 las respuestas se cobran por mensaje, con un cupo gratis mensual por número (según varias fuentes, 1.000 mensajes; confirmar en la página oficial de precios de Meta). Conectarse **directo con Meta** es más barato que usar un intermediario (Twilio, Wati, etc.). Conviene que el bot use **pocos mensajes por pedido** (ej. un solo mensaje con las 3 preguntas).

---

## 8 quater. Ideas para la Etapa 3 (gestión de la plata) — anotadas el 6/10/2026, a definir

> Para cuando se haga la parte de gestión. Todavía no se decidió nada de esto.

- **Conectar la gestión con las planillas que usa hoy la remisería:** que la app cargue los números (viajes, pagos, comisiones) directamente en esa planilla. Cómo hacerlo depende de dónde esté: Google Sheets (la app escribe sola), Excel en OneDrive (también, con más trabajo) o Excel solo en una compu (botón para bajar los números). Hace falta una copia de la planilla para ver cómo está armada.
- **Pantalla final en el link del pasajero:** al terminar el viaje, el mismo link muestra "Viaje terminado", el **precio** y el **alias al que transferir**. El alias se elige según las cuentas: si el chofer que hizo el viaje está en negativo (le debe a la remisería), el pasajero le transfiere a una **cuenta de gestión** o a **otro chofer con saldo a favor**, en vez de a él. Necesita la cuenta corriente de los choferes. A definir: la regla exacta para elegir el alias, cuándo carga el precio el chofer y hasta cuándo se ve esa pantalla.

---

## 9. Etapas sugeridas

1. **Etapa 1 — Operación:** usuarios y roles, perfiles de chofer, cola, carga de viajes, reglas de asignación, notificaciones, flujo de finalización, listado de todos los viajes con estados.
2. **Etapa 2 — Seguimiento:** ubicación confiable en segundo plano, link compartible, mapa de flota.
3. **Etapa 3 — Plata y clientes:** cuenta corriente de choferes, comisiones, resúmenes, clientes guardados, cuentas corrientes de clientes y empresas.
4. **Etapa 4 (a evaluar):** link para que el pasajero pida viajes programados (sección 8 bis).
5. **Etapa 5 (a evaluar):** bot de WhatsApp que toma los datos del viaje y crea la solicitud (sección 8 ter).

---

## 10. Requisitos técnicos a tener en cuenta

- La asignación por hora de asignación tiene que ocurrir **en el servidor** (función programada o cron). No puede depender de que alguien tenga la app abierta.
- Evitar condiciones de carrera: dos viajes asignados al mismo chofer, o dos choferes al mismo viaje. La asignación tiene que ser atómica (por ejemplo, con una función en la base).
- Cola y viajes en **tiempo real** en gestión y en la app del chofer.
- Registro (log) de quién asignó, reasignó, anuló o corrigió cada cosa y cuándo.

---

## 10 bis. Decisiones tomadas durante el desarrollo

> Reemplazan lo que diga el resto del documento sobre el mismo tema.

- **(2026-09-28) Estados del chofer simplificados a 4, sin cambios automáticos.** Reemplaza la sección 3 bis:

  | Estado | Significado | Cómo se entra |
  |---|---|---|
  | **Fuera de servicio** | No está trabajando. | "Terminar el día" o lo pone gestión. |
  | **Libre** | Trabajando pero no anunciado (yendo a la base, volviendo de un viaje). | "Empezar a trabajar", o al terminar un viaje. |
  | **En cola** | Anunciado en la base, con su puesto. | "Anunciarme" o gestión "Agregar a la cola". |
  | **En viaje** | Tiene un viaje asignado. | Al asignarle un viaje. |

  - Los estados **no cambian solos por tiempo**: no hay alerta "sin señal" ni desconexión automática, y abrir la app no cambia el estado. Es normal que un chofer tarde mucho en volver a la base.
  - "Último reporte hace X min" se muestra como dato informativo: es la última vez que el chofer hizo algo en la app (cambió su estado). Tener la app abierta no cuenta, y los cambios que hace gestión tampoco.
  - Los choferes ven la cola, quién está Libre y quién En viaje.
- **(2026-09-28) Cola ordenable "tipo Spotify":** en gestión se arrastra a cada chofer al puesto que se quiera.
- **(2026-09-28) Asignación con aceptación del chofer.** Reemplaza "El chofer no puede rechazar viajes" (4.3):
  - **Oferta automática:** el viaje se le ofrece al primero de la cola. ~~Sin tiempo límite~~ **Desde el 22/10/2026 tiene
    2 minutos y medio para contestar** (ver la decisión del 22/10 más abajo; **desde el 3/11, 1 minuto y 15 segundos**). (El 28/9 se había sacado el límite de 3 minutos.)
    - **Rechaza:** el viaje pasa al siguiente y él **sigue primero en la cola** (cambiado el 28/9/2026: antes salía de la cola).
    - No se le vuelve a ofrecer el mismo viaje.
  - **Asignación manual (gestión):** el chofer la acepta al recibirla (sin tiempo límite) y, cuando llega la hora o termina el viaje que está haciendo, toca **"Salir a hacer el viaje"**. Si la rechaza, el viaje **vuelve a gestión** (no se asigna solo).
  - Gestión puede asignar a un chofer que está **En viaje**: queda como su **próximo viaje**.
  - Si gestión le saca un viaje que ya estaba haciendo (reasigna o anula), el chofer vuelve al **puesto 1**.
  - Si todos están ocupados, el viaje que espera se le ofrece al **primero que se anuncie** (como la regla B).
- **(2026-09-28) Viajes ajenos que ve el chofer:** "Próximos viajes" (programados sin chofer, solo la hora de asignación) y el cartel de viajes sin chofer (hora, origen y destino; nunca datos del cliente). ~~Por ahora **solo los ve**: no puede elegirlos; los asigna gestión.~~ **Desde el 22/10/2026 los puede tomar** (ver más abajo).
- **(2026-09-28) Prioridad entre viajes esperando:** primero los marcados **⭐ Priorizar** por gestión, después los **programados**, después los **inmediatos**; dentro de cada grupo, el de hora de asignación más temprana.
- **(2026-09-28) Tema a confirmar n.º 1:** el chofer elegido para un programado **sigue en la cola** hasta su hora (puede rechazar ofertas si sabe que no llega). Destino: opcional, pero se le muestra al chofer en la oferta.
- **(2026-09-28) Choferes entran con un usuario** (ej. `juanperez`), no necesitan email.
- **(2026-10-02) Avisos y alertas de los viajes programados aceptados:**
  - A la **hora de asignación** (ej. 14:00 para presentarse 14:30), al chofer que lo aceptó le suena **"🚗 Es hora de salir"** (app y navegador), **aunque esté fuera de servicio**. Queda anotado en el historial del viaje. Si gestión cambia la hora o el chofer, se vuelve a avisar.
  - En gestión, el **cartel rojo** de arriba (y la lista y el calendario, en rojo) muestra, además de los viajes sin chofer: **"⏰ no salió"** (llegó la hora y el chofer no tocó "Salir a hacer el viaje") y **"⏳ sin aceptar"** (asignación a mano o de chofer fijo sin aceptar al llegar la hora). Con botón para **llamar al chofer** y para pasárselo a otro. Las ofertas automáticas de la cola no entran.
  - Si el chofer toca **"Terminar el día"** con viajes pendientes, la app se los muestra y **lo deja terminar igual**; el aviso de la hora le suena igual.
- **(2026-10-09) Etapa 3: la app reemplaza al formulario de Google y la planilla sigue siendo la principal para la plata.**
  Hoy cada chofer carga sus viajes en un formulario de Google que llena la planilla de la remisería (Google Sheets), y el
  dueño anota ahí los pagos y lleva las cuentas de choferes y clientes. Pasar la planilla a la app queda para muy a futuro.
  - Cuando se carga el pago de un viaje en la app, la app escribe sola la misma fila que el formulario en la planilla. El resto
    de la planilla (hoja de cada chofer, cuenta corriente de clientes, comisiones, facturación) sigue funcionando igual.
  - En la planilla, **"Efectivo" = cobró el chofer** (en efectivo o por transferencia) y **"Cuenta Corriente" = cobra gestión**.
  - Las correcciones de un viaje conviene hacerlas en la app (la app corrige la fila de la planilla). El dueño hoy hace todo en
    la planilla; se puede cambiar.
  - La app sigue con sus **4 formas de pago**: efectivo y transferencia al chofer → "Efectivo"; cuenta corriente y transferencia
    al dueño → "Cuenta Corriente". **Pendiente** (lo charla el usuario con el dueño): qué va en "Cliente Cuenta Corriente"
    cuando el pasajero le transfiere al dueño; por ahora se escribe "Transferencia al dueño".
  - Como en el formulario, al cargar el pago se pueden poner **demora** (paga comisión), **peaje** (sin comisión) y
    **nafta/gas** (lo que cargó el chofer). Lo que paga el pasajero = importe + demora + peaje.
  - **Un nombre por chofer** en la planilla ("Nombre en la planilla" en su ficha; vacío = el nombre del usuario).
  - Los clientes de cuenta corriente de la app tienen **el mismo nombre** que las columnas de la hoja "Cuenta Corriente".
  - Como la planilla lleva las cuentas, **la cuenta corriente de los choferes, el resumen por chofer y las cuentas de los
    clientes dentro de la app quedan para cuando se pase la planilla a la app**.
- **(2026-10-14) Más de la Etapa 3:**
  - ~~Se descartan los clientes guardados~~ (el usuario no los veía necesarios). **Cambiado el 2026-11-02: sí hay
    clientes guardados** (ver "Clientes guardados", más abajo).
  - Las formas de pago quedan como están (el dueño no definió nada para "Transferencia al dueño").
  - **La app se empieza a usar de verdad escribiendo en la copia de la planilla**, en paralelo con el sistema actual
    (formulario + planilla de verdad). ~~Cuando esté todo probado, se pasa a la planilla de verdad.~~ **Cambiado el
    2026-11-06:** no se pasa a la de verdad (ver "La planilla de la app", más abajo).
- **(2026-10-14) Calendario como el de Samsung** (pedido del dueño):
  - En el mes, **cada día muestra sus viajes**: hora y origen, 2 por día y "+N" si hay más. En rojo, los que necesitan
    atención (sin chofer, sin aceptar, no salió). Los anulados no se muestran.
  - Se pasa de mes **deslizando con el dedo** (las flechas siguen).
  - Al tocar un día se ven sus viajes y está el botón **"+ Nuevo viaje para el …"**, que abre el viaje nuevo con esa fecha
    (programado si no es hoy). Para días que ya pasaron no aparece.
- **(2026-10-20) "📣 Salió un viaje para Juan"** (pedido del dueño): cuando la cola le ofrece un viaje a un chofer, a los
  demás choferes que están trabajando (no fuera de servicio, no ocultos) les llega un aviso con el sonido común y lo ven en
  su pantalla mientras nadie lo acepte, con el **nombre del cliente** (no el origen ni el destino), para poder avisarle si
  no lo ve. Si pasa a otro chofer, el aviso nuevo reemplaza al anterior. Solo para los viajes de la cola (no los asignados a
  mano). Cambia, para este caso, lo de "nunca datos del cliente" en los viajes ajenos.
  **(2026-10-27) Ya no dice el cliente** (solo "Salió un viaje para Juan" y "Si no lo ve, avisale."): ningún chofer puede
  saber quién hizo un viaje (ver la decisión del 27/10).
- **(2026-10-27) Ningún chofer puede saber quién hizo un viaje** (pedido del dueño, regla para todo lo que venga): en
  ninguna parte de la app un chofer puede ver qué chofer tomó o hizo un viaje ajeno (ni el cliente, ni el recorrido, ni el
  número de viaje junto al nombre de un chofer). Revisado el 27/10: los viajes ajenos, el registro, los recorridos y las
  ubicaciones son solo de gestión; lo único que lo mostraba era el cliente en "Salió un viaje para Juan" (se sacó). Se
  sigue viendo la cola, los libres y "En viaje: Juan, Pedro" (no dice qué viaje hace cada uno).
- **(2026-10-27) Tomar un viaje estando en otro: ahora o después** (pedido del dueño: por ejemplo, va a Ezeiza y cae un
  viaje corto o uno de pasada, como Moreno → Merlo):
  - Sigue igual que el viaje queda "sin chofer" solo si la cola no lo tomó (o sea, cuando no hay autos en la cola).
  - El chofer que está en viaje y lo toma elige **"🚗 Lo hago ahora"** (sale a hacerlo ya, sin terminar el otro) o
    **"⏳ Después de terminar el que estoy haciendo"** (le queda como próximo viaje). Un próximo viaje también lo puede
    empezar cuando quiera con "Salir a hacer el viaje", aunque esté haciendo otro.
  - **Como mucho 2 viajes a la vez**, cada uno con su "🏁 Finalicé" y su "↩️ devolver". Al terminar o devolver uno sigue
    "En viaje" con el otro; queda Libre (o vuelve a la cola, si fue fallido) cuando termina los dos.
  - Para **todos los choferes** (columna `choferes.dos_viajes`, en true; para sacárselo a alguno se cambia ahí: SQL 045).
  - El recorrido del viaje largo (km y demora) incluye el desvío del corto.
- **(2026-10-27) Los ocultos también pueden tomar los viajes sin chofer** (y les suena "🆘 Viaje sin chofer"). Siguen sin
  entrar en la cola ni recibir ofertas automáticas.
  **(2026-11-02) Confirmado:** cuando un viaje se libera para todos, el aviso les llega a **todos los choferes que están
  trabajando** (ocultos incluidos); no a los que no empezaron o terminaron el día, ni a los marcados en "🚫 No ofrecer a".
  Cuando alguien lo toma **no se le avisa a nadie** (así nadie se entera de quién lo tomó, aunque sea un oculto).
- **(2026-11-02) Tiempos con una sola unidad, la más grande:** "faltan 2 días", "hace 3 horas", "25 minutos" (con menos de
  un minuto, "40 segundos"). Se redondea para abajo (1 hora y 50 minutos → "1 hora"). Vale para todo lo que muestra un
  tiempo que falta o que pasó: el tiempo para contestar una oferta, "Ofrecido hace…", "Salió un viaje… hace…", las alertas
  de gestión, el recorrido (duración y demora), "Sin señal hace…" en el link del pasajero, la última ubicación de los
  choferes y el envío de la ubicación en la app. No cambian las horas del día (14:30) ni el cronómetro al grabar un audio.
- **(2026-11-02) Crear un viaje con lo compartido desde WhatsApp:** al compartir una ubicación, un audio, una foto, un link o
  un texto hacia la app, además de elegir un viaje ya cargado está **"+ Nuevo viaje"** (botón azul oscuro): se elige en qué
  parte va (Buscar en, Destino u Observaciones; ninguna marcada de entrada, tampoco con una ubicación) y se abre "Nuevo
  viaje" con eso ya puesto.
  Con una ubicación en "Buscar en", el origen se completa con "Ubicación compartida (ver 📍)" (se puede escribir la
  dirección encima).
- **(2026-11-02) "🔔 Mis avisos": cada uno elige qué avisos le suenan** (choferes: desplegable abajo en su pantalla;
  gestión: en "Mi cuenta"). Cada aviso está en "🔊 Suena" o "🔕 Sin sonido"; **sin sonido le llega igual** al celular,
  pero callado (sin sonido ni vibración). De entrada suenan todos. Se guarda por usuario (`perfiles.avisos_sin_sonido`,
  SQL 047), así que vale en todos sus celulares.
  - Choferes: 🔄 Cambió tu viaje, ❌ Se anuló tu viaje, ⌛ Se te pasó el viaje, 🆘 Viaje sin chofer, 📣 Salió un viaje
    para otro chofer.
  - Admins: ⚠️ Nadie tomó el viaje, ⚠️ Viaje sin chofer, ⚠️ Un chofer devolvió el viaje. Los operadores no reciben avisos.
  - **Siempre suenan** (no se pueden callar, porque son sus propios viajes): 🔔 Viaje para vos / 📌 Gestión te asignó un
    viaje y 🚗 Es hora de salir.
- **(2026-11-02) Sacarle el viaje a un chofer, aunque ya lo esté haciendo:** dentro del viaje, gestión tiene
  **"Pasárselo a otro chofer"** (elige el chofer → "Asignar a este chofer"; el nuevo lo tiene que aceptar) y
  **"↩️ Mandar a la cola"** (con confirmación). Ej.: Martín está haciendo un viaje, sale otro que le quieren dar a él, y el
  primero lo hace otro chofer.
  - Mandado a la cola, el viaje queda **⭐ prioritario**: se le ofrece al primero de la cola antes que los otros que esperan.
  - Al chofer que lo tenía le llega "❌ Se anuló tu viaje" (no dice a quién se lo dieron) y, si lo estaba haciendo y no
    está haciendo otro, vuelve al **puesto 1** de la cola (los ocultos quedan Libres).
  - **Ese viaje no se le vuelve a ofrecer**: ni la cola, ni el aviso "🆘 Viaje sin chofer", ni lo puede tomar (tabla
    `viajes_sacados`, que ningún chofer puede leer; SQL 048). Gestión sí se lo puede volver a asignar a mano.
  - En el historial del viaje queda "Gestión le sacó el viaje a …".
- **(2026-11-02) Viaje asignado que el chofer no sale a hacer** (ej. un viaje de las 3:00 asignado a un chofer que se
  quedó dormido, del que solo saben gestión y él). A toda hora, desde la hora de salir (hora de asignación):
  - En ese momento: "🚗 Es hora de salir", con la hora límite (5 minutos después).
  - Cada 2 minutos: "⏰ Todavía no saliste" (o "⏰ Todavía no aceptaste el viaje", si gestión se lo asignó y no lo
    aceptó), con el sonido fuerte. **No se puede poner sin sonido.**
  - **A los 5 minutos**, si no tocó "Salir a hacer el viaje": **la app se lo saca y lo manda a la cola como prioritario**
    (igual que "↩️ Mandar a la cola": no se le vuelve a ofrecer). Le llega "⌛ Se te pasó el viaje"; si estaba en la
    cola, queda Libre (para que no frene la cola sin contestar). Nadie más se entera de que era de él.
  - Si está haciendo otro viaje, la cuenta espera y arranca de cero cuando lo termina.
  - Sin alarma a los admins (decidido así): gestión ve el cartel rojo con la hora a la que se lo saca la app.
  - En la pantalla del chofer se ve la hora límite. SQL 049 (`vigilar_salidas`, en el cron "aviso-hora-de-salir").
- **(2026-11-02) Clientes guardados** (paso 1 para que el link del pasajero le llegue solo al cliente por WhatsApp: hace
  falta su teléfono; cambia lo decidido el 14/10). SQL 050.
  - **Pestaña "Clientes"** (admin y operadores, al lado de Viajes): buscador, lista con teléfono, cuenta y cantidad de
    viajes, y la ficha de cada uno: nombre, **teléfono**, **nota fija** y **cuenta corriente**, sus viajes de siempre y los
    últimos, "➕ Nuevo viaje para …", **"🔗 Juntar con otro cliente"** (repetidos: queda uno con los viajes de los dos y
    completa lo que le falte con el otro) y "Borrar" (sus viajes quedan con el nombre escrito).
  - **Los clientes se crean solo a mano**, desde esa pestaña. Al cargar un viaje no se guarda ningún cliente nuevo: si no
    está, el viaje se carga igual con el nombre escrito ("No está en Clientes: el viaje se carga igual").
  - Se cargaron de entrada **todos los clientes que estaban escritos en los viajes** (juntando los que se escriben igual
    sin contar tildes, mayúsculas ni espacios), con el último teléfono cargado y la última cuenta corriente con la que
    pagaron. Los repetidos con otra forma de escribirse se juntan a mano.
  - **En el viaje** (nuevo, editar, viajes fijos y lo compartido desde WhatsApp) el campo Cliente va **arriba de todo** y
    es un buscador (por nombre o teléfono, sin importar tildes ni mayúsculas; hasta 5, primero los que empiezan así y los
    que más viajan). Al tocar uno queda "👤 Nombre ✕" y se completan su teléfono (se puede cambiar solo para ese viaje) y
    su nota fija (se agrega a Observaciones). Aparecen **sus viajes de siempre** (los 4 recorridos que más repite): al
    tocar uno se llenan origen y destino. Nada se completa sin tocarlo.
  - **Cuenta corriente:** si el cliente tiene, al cobrar al chofer le aparece **ya elegida** ("Cuenta corriente: X") y la
    puede cambiar a efectivo u otra forma de pago. El viaje copia la cuenta del cliente (`viajes.cuenta_sugerida_id`);
    si gestión le cambia la cuenta al cliente, la toman sus viajes que todavía no se cobraron.
  - **Botón "WhatsApp" del link del pasajero:** si el viaje tiene un teléfono que sirve, abre **directo el chat del
    cliente** con el mensaje listo. Un teléfono sirve con el código de área ("11 5555-1234", "011 15 5555-1234",
    "+54 9 11…"); si no, la app avisa "Así no sirve para WhatsApp".
  - La lista de clientes es **solo de gestión** (ningún chofer la puede leer); el chofer sigue viendo el nombre y el
    teléfono de **su** viaje, como antes.
  - Más adelante (pasos 2 y 3): que el link le llegue solo por WhatsApp (con la conexión oficial de WhatsApp) y recibir
    mensajes.
- **(2026-12-14) Historial y cuentas del chofer (SQL 063):** los datos salen de la base de la app, no de la planilla (más rápido
  y no se rompe si alguien mueve una columna). **Todo se corrige desde la app, nada a mano en la planilla** (hoy solo el usuario
  la edita). El chofer tiene una **barra arriba, "Inicio" y "📒 Historial"**: su saldo grande ("Le debés a la remisería" /
  "La remisería te debe"), sus días desde el 19/10 agrupados por mes y, al tocar un día, total, comisión, nafta, ganancia,
  peajes, cuenta corriente, saldos y cada viaje. Cuentas **básicas, iguales para todos** (las de la hoja de la planilla):
  comisión = (importe + demora) × su % (el de cada viaje); saldo = anterior + comisión − cuenta corriente (importe + demora +
  peaje de lo que cobra gestión) ± ajustes. Verificado el 14/12: da igual que la planilla día por día en 12 de 14 choferes.
  El admin carga **ajustes de saldo** (el chofer pagó, la remisería le pagó o poner en 0 desde un día, con motivo que ve el
  chofer). Los operadores no ven plata.
- **(2026-12-14) Sin el 2% por referidos:** la hoja de un chofer le restaba el 2% de lo que facturaban otros dos; se sacó (de la
  planilla también). Las cuentas de la app no lo tienen.
- **(2026-12-14) Choferes que no son dueños del auto (SQL 064):** en la ficha, "parte del dueño del auto (%)" (vacío = el auto
  es suyo). Como en la planilla: la ganancia (total − comisión − nafta) se reparte con el dueño, los peajes son del auto, y lo
  del dueño (su parte + peajes) se suma al saldo del chofer (lo cobra él y lo entrega). El chofer ve "Tu parte" y "Para el
  dueño del auto". Por ahora, uno solo con 50%; otros dos con la ganancia partida en la planilla no suman lo del dueño a su
  saldo (a ver con el usuario). Ese chofer paga **15% desde siempre** (decidido el 14/12): todos sus viajes al 15%, en la app y en
  la planilla.
- **(2026-12-15) Los saldos arrancan de 0 el 15/12:** cada chofer arranca con el saldo de **la planilla del dueño** al cierre del
  14/12 (él tiene el dato), cargado como saldo inicial ("fijar" el 15/12, motivo "Saldo al empezar a usar la app"). Se borraron
  los ajustes anteriores y de ahí en adelante suma la app. Dos choferes sin hoja al día en esa planilla quedaron con lo que
  calculaba la app, y uno quedó sin el 2% por referidos que esa planilla todavía le cuenta.
  Lo de antes del 15/12 queda solo para mirar: un viaje con fecha anterior que se cobre después ya no cambia el saldo. Los
  montos no van al repo.
- **(2026-12-15) Color del saldo del chofer:** verde = a favor del que mira, rojo = en contra. Si el chofer debe, él lo ve en rojo y
  gestión en verde; si la remisería le debe, él lo ve en verde y gestión en rojo.
- **(2026-12-15) Se deja el Excel: toda la plata pasa a la app** (decidido por el usuario), por etapas: 1) cuentas corrientes de los
  clientes, 2) facturación por día, mes y chofer, y los saldos de todos los choferes juntos, 3) comparar unas semanas y, si da
  igual, la app deja de escribir en la planilla (con un botón para bajar todo como respaldo). No es retroactivo: se pasan
  los saldos y lo viejo queda en la planilla para consultar.
- **(2026-12-15) Cuentas corrientes de los clientes (SQL 066), solo admin:** pestaña "Cuentas": cuánto debe cada una, sus viajes, sus
  pagos ("Registrar un pago") y correcciones (con motivo). Saldo = lo que debía al terminar el 15/12 + viajes a cuenta desde el
  16/12 (importe + demora + peaje) − pagos. Un viaje de antes cobrado después de cargar ese saldo inicial también suma.
  - **Los nombres se ordenan por el cliente:** cada cliente guardado se linkea una vez con su cuenta (varios clientes pueden
    tener la misma). Desde ahí, al chofer le aparece ya elegida al cobrar; y si un viaje se cobró como "Otro", cuenta para la
    cuenta de su cliente, sin tocar el pago ni la aprobación (se ve lo que escribió el chofer, por si era de otro).
  - Arriba, "🔗 clientes sin su cuenta": los que viajan a cuenta y falta linkear. Sugiere una cuenta solo si los choferes la
    eligieron en más de la mitad de sus viajes; siempre confirma el admin. Un cliente puede quedar sin cuenta: si sus viajes a
    cuenta fueron a la de otro (una empresa que le pagó uno), no aparece acá (SQL 068).
  - **Cada cliente con su cuenta propia:** los que en la planilla iban todos juntos en dos cuentas genéricas ("Otro" y una más) tienen
    cada uno la suya; la genérica queda desactivada. Los de una misma casa o empresa comparten cuenta.
  - **Al cobrar,** "Cuenta corriente" aparece ya elegida solo si la cuenta es de una **empresa**. Si es de un **cliente**, el chofer
    elige la forma de pago (muchos pagan en efectivo casi siempre) y, si toca cuenta corriente, ya viene puesta la suya.
  - "Registrar un pago" viene con todo lo que debe ya escrito (se puede cambiar).
- **(2026-12-15) Facturación y saldos de todos los choferes (SQL 067), solo admin:** la pestaña "Cuentas" tiene tres partes:
  Clientes, Choferes y Facturación.
  - **Facturación** = lo que gana la remisería, con la cuenta de la planilla: comisión = (importe + demora) × el % del viaje, sin
    peaje. Por mes (desde el 19/10), y cada mes por día y por chofer, con el promedio por día (días corridos).
  - **En dólares:** al blue, precio de venta, de cada día (o el último anterior). Lo trae sola la base de argentinadatos.com. La
    planilla lo tomaba de otra planilla, que seguía ese mismo precio.
  - **Choferes:** el saldo de cada uno y los dos totales (lo que deben y lo que se les debe), con los colores de gestión.
- **(2026-12-14) Choferes y Usuarios en un solo lugar:** en Choferes, el admin toca un chofer y se abre toda su ficha (llamar,
  estado, historial y cuentas, datos, auto, comisión, contraseña), con "+ Nuevo chofer" y los desactivados abajo. Usuarios
  queda para la gente de gestión. Los operadores siguen viendo solo llamar y cambiar estado.
- **(2026-12-14) Compartir desde WhatsApp con un viaje a medio cargar:** la pantalla de compartir ofrece primero "📝 Al viaje que
  estás cargando" (o "que tenés abierto", si se estaba editando uno): lo compartido se suma al formulario y se vuelve a él, sin
  perder lo escrito (se guarda con su botón). Además tiene un **buscador** de viajes (cliente, dirección o chofer).
- **(2026-12-11) Tocar un aviso lleva a su lugar:** los de gestión ("Nadie tomó el viaje", "Viaje sin chofer", "… devolvió el
  viaje") abren ese viaje en Viajes; los de manejar (viaje para vos, gestión te asignó, es hora de salir, cambió, se anuló,
  viaje sin chofer para tomar) llevan a "🚗 Manejar" a quien está en gestión y maneja. El chofer ya tiene una sola pantalla.
- **(2026-12-10) Sin botones "Volver"** en ninguna pantalla (celular y compu): se vuelve con el botón atrás del celular o la
  flecha del navegador. **Botoncito verde de WhatsApp** en cada tarjeta de viaje al que se le puede mandar el link (lista y
  calendario de gestión): lo manda sin entrar al viaje. El bloque "Seguimiento para el pasajero" sigue donde estaba.
- **(2026-12-10) Link del pasajero con la marca:** arriba dice **Senda Segura** con el logo de las dos S; la pestaña, el ícono
  y la vista previa en WhatsApp también. El **DNI** del chofer aparece apenas acepta el viaje (antes, recién cuando salía; SQL 062);
  el alias, como antes, con el viaje en curso o terminado.
- **(2026-12-10) Listas para elegir chofer, de la A a la Z** (nuevo viaje, editar, "Pasárselo a otro chofer", viajes fijos):
  todos los choferes activos por nombre, sin importar tildes ni mayúsculas. En los **inmediatos**, primero los que están
  en servicio (en la cola, libres o en viaje) y después los fuera de servicio, cada grupo de la A a la Z; en los programados
  y viajes fijos, solo de la A a la Z. **Claudia y Lucca, siempre los últimos dos** (en ese orden; desde el 17/12/2026 también Fernando, último de todos). Los que tienen aviso
  ("el cliente no lo quiere") quedan en su lugar. La cola de choferes no cambia.
- **(2026-12-10) Qué ve el chofer antes de aceptar** (reemplaza lo del 24/10, 26/10 y 2/11 sobre destino y dirección ocultos):
  - Viaje que le asigna **gestión a mano** (inmediato o programado; también el chofer fijo de un viaje fijo): ve **todo**
    (origen, destino, observaciones, links, ubicaciones y adjuntos).
  - **Oferta de la cola automática** (inmediata o programada): **solo el horario** (y que es programado, si lo es) hasta
    aceptarla. Ni origen, ni destino, ni observaciones, ni adjuntos. La base tampoco se los da (SQL 060 y 061).
  - **Viaje sin chofer que puede tomar cualquiera:** como antes, origen y destino.
  - Los avisos del celular siguen la misma regla ("Viaje para vos", "Cambió tu viaje", "Se anuló tu viaje" y
    "Se te pasó el viaje"). Después de aceptar, todo como siempre.
- **(2026-12-10) Programado con hora pasada: no se guarda.** Un viaje programado no se puede crear ni cambiar a una fecha u
  hora que ya pasó (hora argentina); aparece "Esa hora ya pasó. Si es para ahora, cargalo como inmediato." Si se edita un
  programado cuya hora ya pasó sin tocarle la fecha ni la hora (observaciones, chofer, destino…), se guarda normal. Los
  inmediatos no cambian. Lo frenan la app y la base (SQL 059); los viajes fijos que se cargan solos y las demás funciones de
  la base no se tocan.
- **(2026-12-02) Gestión también puede manejar:** el usuario (admin) sale a veces a tapar un agujero, y lo hace con su mismo usuario. En
  Usuarios, a alguien de gestión se le marca **"También maneja"** y le aparece la pestaña **"🚗 Manejar"** (la pantalla del chofer).
  De entrada queda **Oculto**: no entra en la cola; se asigna viajes o toma los que quedan sin chofer (se cambia en su ficha). En
  la planilla sus viajes van a la hoja de respuestas con su nombre; no tiene hoja propia (no lleva su control). SQL 058.
- **(2026-11-03) La hoja de cada chofer en la planilla:** en la planilla, cada chofer tiene su hoja (en la celda A2 dice
  su nombre) y le suman las filas que en la columna "Chofer" dicen **exactamente** eso. La app anotaba a casi todos con el
  nombre del usuario ("Roberto Casco" en vez de "Roberto"), así que sus viajes no les sumaban. Ahora:
  - **(2026-12-02, reemplaza lo de abajo)** En la planilla cada chofer va **con su nombre de la app**: no se elige ninguna hoja. Si no tiene hoja propia, sus viajes quedan solo en "Respuestas de formulario 1"; si después se le arma una con su nombre, le suman también los anteriores. La planilla de la app **arranca de cero el 19/10/2026**, con los saldos en 0.
  - En la ficha del chofer, **"Su hoja en la planilla"** se elige de una lista con las hojas de la planilla (las que en A1
    dicen "Nombre del Chofer"), con un aviso ⚠️ si está vacía o no coincide con ninguna. SQL 053.
  - **La primera vez que se elige**, se vuelven a anotar sus viajes ya pasados con ese nombre (así le suman). **Si después
    se cambia a otra hoja**, los viajes ya anotados quedan en la anterior y solo los nuevos van a la otra (por ejemplo, si
    cambia de auto y el dueño le arma otra hoja).
  - Se eligieron las hojas de todos los choferes reales y se reescribieron las 618 filas que ya había anotado la app.
  - Las filas nuevas van **al final** de la hoja de respuestas (antes la app las metía arriba, desde la fila 2) y se
    escriben todas juntas, para no pasarse del límite de Google al reescribir muchas.
  - **(2026-11-04)** En la planilla, "Comisiones" pasa a ser una lista fija (todos con 20%): al armar la hoja de un chofer
    nuevo hay que agregarlo ahí. "Facturacion por dia" ahora suma a todos los choferes del día. Detalle en
    `etapa-3-gestion.md`.
- **(2026-11-18) La app abre desde Cloudflare Pages:** desde ese día, con datos de Claro no se llega a Netlify (la app
  quedaba en blanco; la base sí andaba). Las pantallas se publican en **https://senda-segura.pages.dev** (gratis, sin
  límite de publicaciones; cada push a `main` publica solo) y la app Android **1.4** abre desde ahí. Cada uno tiene que
  entrar una vez con su usuario (dirección nueva). Netlify queda de reserva para los celulares que todavía no
  actualizaron; cuando todos tengan la 1.4, se frenan sus publicaciones.
- **(2026-11-30) Viajes guardados de cada cliente** (SQL 056): reemplazan a "sus viajes de siempre", que se calculaban
  con sus viajes anteriores y no se podían corregir. Cada viaje guardado tiene origen, destino, observaciones y **precio,
  con la fecha en que se cargó o cambió** (sin adjuntos por ahora). Gestión los crea, edita y elimina desde la ficha del
  cliente, sin tener que cargar un viaje. Al cargar un viaje y elegir al cliente aparecen sus viajes guardados: al tocar
  uno se llenan origen, destino, observaciones y precio (nada se llena sin tocarlo). No se repiten: el mismo origen y
  destino (sin tildes, mayúsculas ni espacios de más) no se puede guardar dos veces para el mismo cliente, pero "Mitre 12"
  y "Mitre 123" son distintos (sin comparación aproximada). Se cargaron de entrada los 4 más repetidos de cada cliente y
  todos los que se repitieron 2 veces o más; el dueño borra los que sobran.
  - **El precio es el precio recomendado del viaje, para que todos los choferes cobren lo mismo** (antes se lo pasaban
    entre ellos y alguno cobraba de más o de menos). El chofer lo ve con su fecha en el viaje aceptado y en el viaje en
    curso, no en la oferta. El viaje guarda una copia: si después cambia el precio guardado, los viajes ya cargados no
    cambian. También se puede escribir a mano en el viaje, y las series lo pasan a cada viaje.
  - Más adelante (otro cambio): comparar el importe que carga el chofer con el precio, y los precios por lista.
- **(2026-11-23) Arreglos de la auditoría de UX del 17/11:**
  - **Importe que parece raro:** al cargar un pago de **$ 0 o de más de $ 100.000**, la app pregunta "¿Seguro que el viaje
    fue de $ X?" antes de guardar (se puede guardar igual). Abajo del importe se ve siempre "Se va a guardar: $ X", y ya no
    se aceptan cosas como "1e5".
  - **Sin cambios (decidido ese día):** los viajes sin cargar el pago siguen como cartel naranja **abajo de todo** en la
    pantalla del chofer (como el 19/10), y "Anunciarme" / "Empezar a trabajar" quedan como están.
  - Sin señal, la pantalla del chofer ya no se vacía (queda lo último que se vio), aparece un cartel rojo "Sin señal" arriba
    y lo escrito en el pago queda guardado en el celular hasta que se guarde.
  - Pantalla del chofer: las ofertas y el viaje en curso van **arriba de todo** (antes del estado). Los avisos "🔄 Cambió
    tu viaje", "❌ Se anuló tu viaje" y "⌛ Se te pasó el viaje" se muestran también como cartel arriba hasta "Entendido"
    (SQL 055: cada uno lee solo sus avisos).
  - Gestión: los estados se llaman igual en la lista, el detalle y el filtro ("Aceptado", "En viaje", "Rechazado"…).
    **Rechazado** = sin chofer, esperando a gestión y con un chofer que lo rechazó (los de una serie con chofer fijo que
    esperan su semana no lo son). En un viaje hecho o eliminado ya no se cambia entre Inmediato y Programado.
  - Link del pasajero: un viaje eliminado o fallido dice "Este viaje se canceló" (SQL 055), y si el auto no manda
    ubicación hace más de 10 minutos no se dibuja (dice "Tu chofer ya salió").
- **(2026-11-06) La planilla de la app:** no se pasa nada a la planilla oficial de la remisería. La copia ("PRUEBA app -
  Senda Segura", la que usa la app hoy) **pasa a ser la planilla nuestra**: la app sigue escribiendo cada viaje ahí y se la
  va a personalizar. La oficial queda como está, con el formulario de Google.
- **(2026-11-06) Link del pasajero con el viaje terminado:** se corta la ubicación (no hay mapa), pero **siguen apareciendo
  el nombre del chofer, el auto y los datos para transferir (DNI y alias, con "Copiar")**, para que el pasajero pueda pagar
  después. Si el viaje se anuló o no se pudo hacer, el link no muestra nada del chofer. Sin límite de tiempo. SQL 054.
- **(2026-10-26) Link del pasajero con anticipación:** en los **programados** se puede mandar el link (WhatsApp / Copiar)
  desde que se cargan, aunque no tengan chofer (por ejemplo, a la noche para un viaje de la madrugada). Hasta que el chofer
  toca "Salir a hacer el viaje", el link muestra **la fecha y la hora** y, si ya hay un chofer que lo aceptó, su nombre, el
  auto y la patente, **sin el mapa** (no se ve dónde está el chofer). El mapa en vivo aparece cuando sale a buscarlo. El
  mensaje de WhatsApp dice la fecha y la hora (SQL 044).
- **(2026-10-26) Al asignar a mano, la lista de choferes muestra solo el nombre** (sin el estado: libre, fuera de servicio…).
  Sigue el aviso "⚠️ … — el cliente no lo quiere" para los de "No ofrecer a".
- **(2026-10-26) Devolver un viaje** (pedido del dueño: por ejemplo, si al chofer se le rompe el auto):
  - El chofer que ya tiene el viaje (aceptado o haciéndolo) toca **"↩️ No puedo seguir: devolver el viaje"** y cuenta qué
    pasó **escribiendo y/o con un audio** grabado ahí mismo (necesita la app Android 1.3 para el micrófono). Queda en las
    observaciones del viaje.
  - Si ya estaba con el pasajero, dice **dónde está**: escribiéndolo y/o con **"📍 Está donde estoy yo"** (la última
    ubicación de su auto). Eso pasa a ser el nuevo "Buscar en" (el anterior queda anotado en las observaciones).
  - **(2026-12-17) Se puede arrepentir:** tocar "devolver" solo abre el formulario; el viaje sigue siendo suyo hasta que toca
    **"Enviar y devolver"**. Abajo tiene **"No, me quedo con el viaje"** (o el botón atrás del celular).
  - El viaje **vuelve a la cola solo, como ⭐ prioritario**. Al que lo devolvió no se le vuelve a ofrecer y **queda Libre**.
  - A los admins les suena **"⚠️ Juan devolvió el viaje"** con lo que pasó (SQL 042).
- **(2026-10-26) Destino al cargar el pago:** si el viaje se cargó **sin destino**, cuando el chofer carga el pago (al
  finalizar, o después desde "viajes sin cargar") tiene que escribir **"¿A dónde lo llevaste?"**; sin eso no lo deja
  guardar. Se guarda en el viaje y va a la planilla. En "Fallido" no se pide (SQL 041).
  **(2026-12-15) Si el viaje ya tenía destino, también lo puede cambiar ahí** (es muy normal que el cliente cambie de destino
  una vez en el auto): le aparece el que estaba y lo corrige si fue a otro lado. En el historial del viaje quedan el de antes
  y el nuevo, y a la planilla va el nuevo. Una vez guardado el pago, solo lo cambia gestión (SQL 065).
- **(2026-10-26) "No ofrecer a": choferes que no pueden hacer un viaje** (pedido del dueño: por ejemplo, a un cliente no le
  gusta que lo lleven 2 de los 6 choferes):
  - Se marcan **en cada viaje** (y en los viajes fijos, donde queda guardado y se copia a cada viaje): "🚫 No ofrecer a",
    tocando los choferes. Se marcan los que **no** (si entra un chofer nuevo, ese sí puede).
  - La cola se lo ofrece **al primero de los que sí pueden**. A los otros no se les ofrece, no lo pueden tomar, no lo ven
    en el cartel de viajes sin chofer y no les suena el aviso.
  - ~~Si no hay ninguno de los que pueden: a los 2 minutos se le da igual al primero de la cola.~~ **Cambiado el mismo
    26/10:** a los marcados **no se les ofrece en ningún momento** (por ejemplo, viajes que necesitan un auto con baúl). Si
    ninguno de los demás lo toma, a gestión le suena "Nadie tomó el viaje" como en todos los viajes y lo asigna a mano
    (SQL 043).
  - Gestión se lo puede **asignar a mano** a uno de esos: en la lista para elegir chofer aparece "⚠️ … — el cliente no lo
    quiere", pero decide gestión. (SQL 040)
- **(2026-10-26) Viajes inmediatos: nada de la dirección hasta aceptar** (pedido del dueño): en la oferta de un inmediato
  el chofer no ve el origen, ni el destino, ni las observaciones (dice "Buscar en: 🔒 Lo ves cuando lo aceptes"); el aviso
  del celular dice "Aceptalo en la app para ver a dónde ir", y los avisos de cambios tampoco muestran la dirección (SQL 039).
  Al aceptar ve todo. En los programados sigue como el 24/10: se ve "Buscar en" y las observaciones; el destino, al aceptar.
- **(2026-10-26) App Android "Senda Segura" 1.2** (reemplaza a la "Remisería" vieja; se instala a mano una vez en cada
  celular y de ahí en adelante se actualiza sola con el cartel "Hay una versión nueva — Actualizar"):
  - Lo de la versión 2 (19/10): se actualiza sola, la ubicación vuelve sola si el celular se reinicia, sonido propio y
    largo para los viajes, ícono de las dos S y nombre "Senda Segura", cada cuánto manda la ubicación lo decide el servidor
    (menos seguido cuando está libre) y el botón atrás del celular.
  - **Compartir desde WhatsApp** (WhatsApp → Compartir → Senda Segura → elegir el viaje y la parte). Solo gestión.
  - **Los avisos suenan y aparecen arriba también con la app abierta** (antes, con la app abierta no sonaban).
- **(2026-10-24) Pedidos del dueño:**
  - **Recorrido de cada viaje** (por ahora para controlar; más adelante, para calcular precios): desde que el chofer toca
    "Salir a hacer el viaje" hasta que lo finaliza, con las ubicaciones que manda la app. En el viaje (gestión) se ve el
    **mapa**, los **km**, la **duración** y la **demora**: suma de las veces que el auto estuvo **detenido 3 minutos o más**
    (así no cuentan los frenos del tránsito; SQL 037). La espera del cliente no se puede medir exacta (el auto puede moverse
    mientras espera): es aproximada; se decidió no agregar un botón de espera. En el mapa, cada lugar donde estuvo detenido
    es un **punto rojo** (al tocarlo: cuánto tiempo y de qué hora a qué hora), la línea va de **celeste (principio) a azul
    oscuro (final)** para distinguir la ida de la vuelta, y hay un botón **"Ver en grande"** (pantalla completa). Se guarda
    para siempre al finalizar (SQL 036); mientras se hace, se ve el de hasta ahora.
  - **Lista de viajes** (gestión): arriba los que nadie tomó todavía, después los aceptados que no salieron, los que se están
    haciendo, los terminados (primero los que faltan aprobar), los aprobados y al final los anulados. **Cambiado el
    26/10/2026:** arriba los que **se están haciendo**, después los **próximos** (sin tomar o aceptados que todavía no
    salieron, del más próximo al más lejano), los **terminados sin aprobar** y los **aprobados** (los dos, el más reciente
    arriba).
  - **El chofer no ve el destino hasta aceptar** (ofertas de la cola y asignaciones a mano), para que no elija los viajes
    por a dónde van: en la oferta dice "Llevar a: 🔒 lo ves cuando lo aceptes", y ni el aviso del celular ni "Cambió tu
    viaje" lo muestran. Cuando el viaje se libera para que lo tome cualquiera, ahí sí se ve origen y destino (antes de eso, el
    cartel de viajes sin chofer muestra solo el horario). Reemplaza "el destino se le muestra al chofer en la oferta" (28/9).
    **(2026-11-02) Salvo en los programados que asigna gestión** (a mano o con chofer fijo): ahí el chofer ve el destino
    antes de aceptar (en la pantalla, en el aviso del celular y en "Cambió tu viaje" / "Se anuló tu viaje"; SQL 046). Sigue
    oculto en las ofertas de la cola, y en los inmediatos sin aceptar no se ve nada de la dirección.
  - **La hora se escribe** con el teclado de números ("1430" → "14:30"), siempre en 24 hs (reemplaza las dos listas del 22/10).
  - **Avisos al admin: solo cuando no hay nadie para tomar un viaje**: le suena "⚠️ Nadie tomó el viaje" en el momento en que
    se libera para todos los choferes. Ya no le suenan "Salió un viaje para Juan", "no aceptó" ni "no salió" (siguen en el
    cartel rojo). De los viajes que esperan a gestión (un chofer rechazó una asignación a mano) le sigue sonando "Viaje sin
    chofer" a su hora, porque esos no se liberan nunca.
  - El botón **"Agregar"** de los adjuntos va a la derecha, para no tocarlo sin querer al ir a escribir. **(2026-11-02)** Ahora es
    un **📎 clip adentro del campo**, a la derecha (sin el renglón "Agregar" abajo), y el formulario del viaje (y el de
    viajes fijos) quedó más apretado (pedido del dueño).
  - **Aprobar los pagos:** en la lista de viajes, los finalizados sin aprobar tienen un **tick a la derecha**. Se tickean uno
    o varios y aparece abajo una **burbuja verde "✅ Aprobar N pagos"** para confirmar (o "Cancelar"). Quedan **"✅ Aprobado"**.
    Arriba de la lista, "✓ N pagos para aprobar" lleva a los finalizados (no hay una categoría aparte: los que faltan
    aprobar están en "Finalizado", con el tick, y en el filtro de estado está también "Aprobado"). En la lista, **los que
    faltan aprobar van arriba de los aprobados**. **Solo los admins aprueban.** Adentro del viaje se ve quién y cuándo lo aprobó, y el admin puede
    **"Quitar aprobación"** de un toque (sin confirmación: está adentro del viaje, no en la lista). **Si el pago cambia** (lo corrige gestión o lo
    vuelve a cargar el chofer), deja de estar aprobado y hay que volver a aprobarlo. No es un estado nuevo: el viaje sigue
    "finalizado" (la planilla y las cuentas no cambian) y se anota quién lo aprobó y cuándo (SQL 038).
  - En la tarjeta de cada viaje ya no dice "Inmediato" ni "Programado" (menos cosas escritas).
  - **Los viajes anulados pasan a llamarse "Eliminados" y no se ven en ningún lado** (ni en la lista ni en el calendario),
    salvo con el filtro de estado **"Eliminado"**. En gestión, "Anular viaje" ahora es **"Eliminar viaje"** (con la misma
    confirmación). En la base siguen guardados como "anulado" (con su historial); al chofer le sigue llegando "❌ Se anuló
    tu viaje".
- **(2026-10-22) Los choferes pueden tomar los viajes sin chofer** (cuando nos quedamos sin choferes disponibles):
  - Cuando un viaje queda sin chofer (llegó su hora y la cola no lo tomó: nadie en la cola, o todos rechazaron o no
    contestaron), se **espera 1 minuto**: si alguien se anuncia, se le ofrece como siempre (2:30 para aceptar; 1:15 desde el 3/11).
  - Pasado el minuto, en el cartel rojo de viajes sin chofer aparece **"✋ Tomar este viaje"** (con "¿Lo tomás? Sí, lo tomo"
    para no tomarlo sin querer) y a los choferes que están trabajando les suena **"🆘 Viaje sin chofer"** (con dónde buscar).
  - **El primero que lo toma se lo queda**, sin tener que aceptarlo. Lo pueden tomar los que están **Libres, en la cola o en
    viaje**: los libres o en la cola salen a hacerlo en el momento; al que está en viaje le queda como próximo viaje (desde
    el 27/10/2026 elige: ahora o después). Los fuera de servicio no (los ocultos tampoco hasta el 27/10/2026; ahora sí). Lo
    puede tomar también el que lo había rechazado o no había contestado.
  - Los viajes que esperan a gestión (un chofer rechazó una asignación a mano, chofer fijo) no se pueden tomar.
  - Queda anotado en el historial ("Juan tomó el viaje desde la app").
- **(2026-10-22) Hora en 24 hs y link del pasajero más directo:** la hora de presentación (viaje y viaje fijo) se elige
  con dos listas, hora y minutos, siempre en 24 hs (el campo del celular o la compu a veces mostraba a. m./p. m.). El link de
  seguimiento ya no tiene "Generar link": están directo **WhatsApp** y **Copiar link** (el link se genera solo al tocar uno).
- **(2026-10-22) Vuelve el tiempo límite de las ofertas de la cola: 2 minutos y medio** (pasaba que un chofer no tomaba el
  viaje y, si nadie estaba atento, quedaba sin hacer):
  - Si el chofer no acepta ni rechaza en 2:30, el viaje **pasa solo al siguiente de la cola** y él **sigue primero** (igual
    que cuando rechaza). Ese viaje no se le vuelve a ofrecer.
  - Le suena **"⌛ Se te pasó el viaje"** (no contestaste a tiempo, seguís primero). En la oferta ve la cuenta regresiva
    "⏱️ Te quedan 2:12 para contestar" (en rojo los últimos 30 segundos).
  - Si no queda nadie en la cola, el viaje queda sin chofer: cartel rojo y aviso con sonido a los admins.
  - Si un chofer no contesta varias seguidas, por ahora no pasa nada más (gestión lo puede sacar de la cola a mano).
  - Las asignaciones a mano de gestión siguen sin tiempo límite.
  - **(2026-11-03) Pasa a 1 minuto y 15 segundos** (pedido del dueño; SQL 052). Todo lo demás sigue igual.
- **(2026-10-22) Origen destacado para el chofer** (los choferes se confundían con el destino): en la oferta, "Tu viaje"
  y "Tus viajes asignados", el origen va en un **recuadro verde "📍 BUSCAR EN"** con letra grande; el destino queda abajo,
  más chico y gris, como **"Llevar a: …"**. En los avisos "🔔 Viaje para vos", "📌 Gestión te asignó un viaje" y
  "🚗 Es hora de salir" también: primero "Buscar en: …" y abajo "Llevar a: …" (SQL 032).
- **(2026-10-22) Adjuntos en los viajes** (pedido del dueño: autorizaciones de los countries, audios, ubicaciones):
  - No van en una lista aparte: se **pegan a una parte del viaje** (Origen, Destino u Observaciones) con el botón
    **📎 clip** que hay en cada una (desde el 2/11/2026, adentro del campo). Así, si el cliente manda dos ubicaciones, una va al origen y otra al destino.
  - Se puede **pegar un link o una ubicación** (si es de Google Maps o Waze, o unas coordenadas, se guarda como ubicación; a un
    link se le puede poner un nombre, ej. "Autorización") o **subir una foto, un audio o un archivo** (las fotos se achican).
  - Los carga gestión. **Los ve el chofer de ese viaje desde la oferta**, como botoncitos chicos debajo de cada dato (para no
    recargar la pantalla): "📍 Ver en el mapa", "🔗 Autorización", "🖼️ Ver foto", "🔊 Escuchar audio". Los otros choferes y el
    pasajero no los ven nunca. Fotos, audios y archivos van a una carpeta privada de Supabase.
  - **Viajes fijos y series:** lo que se carga en el viaje fijo (o en "Nuevo viaje" con Repetir) queda en todos sus viajes. Al
    cambiar un viaje de la serie se pregunta "Solo este viaje" o "Todos los que faltan", como con el resto de los datos.
  - Si gestión le agrega algo a un viaje que el chofer ya tiene, le llega **"🔄 Cambió tu viaje"** con lo que se agregó.
  - Pendiente: borrar solas las fotos y audios viejos (hay lugar de sobra por meses) y **"Compartir desde WhatsApp"** (APK
    nueva para el celular del dueño: WhatsApp → Compartir → Senda Segura → elegir el viaje y la parte).
- **(2026-10-21) Correcciones con la app en uso:**
  - **Menú del admin:** "Mapa" va al final de todo (Viajes, Choferes, Cuentas, Usuarios, Mi cuenta, Mapa). Los operadores
    siguen como antes.
  - **Se saca "Transferencia al dueño"** de las formas de pago para cargar un pago (chofer y gestión). Quedan efectivo,
    transferencia al chofer y cuenta corriente. Los pagos viejos que la tenían se siguen viendo igual (y al corregirlos
    aparece la opción).
  - **Cola en gestión con botón "✏️ Editar cola":** la cola se ve sin manijas; al tocar "Editar cola" aparecen la manija ≡
    para arrastrar y "Sacar". "✓ Listo" la vuelve a bloquear. Así no se mueve a un chofer sin querer.
  - **Avisos a los administradores** (en el celular, con sonido; los operadores no):
    - **"📣 Salió un viaje para Juan"**, igual que a los choferes (con el cliente y el recorrido).
    - **Las alertas del cartel rojo:** "⚠️ Viaje sin chofer" y "⏳ Juan no aceptó el viaje" cuando llega la hora de
      asignación, y **"⏰ Juan no salió" 3 minutos después** de la hora de salir (para darle tiempo al chofer). Cada alerta
      suena una vez; si el viaje cambia de estado, de chofer o de horario y vuelve a tener un problema, suena de nuevo.
    - El admin activa las notificaciones con el cartel "🔔 Activá las notificaciones" que le aparece arriba en gestión.
- **(2026-10-19) Arranque de cero de los viajes:** se borraron todos los viajes que ya habían pasado (también los sin
  chofer y los que nadie tomó, y sus filas en la copia de la planilla); quedaron solo los futuros. Los números de viaje
  saltaban de a miles (los viajes fijos gastaban un número cada 10 minutos aunque no crearan nada): se arregló y los
  viajes se renumeraron desde el 1 (SQL 027). El link del pasajero no depende del número.
- **(2026-10-19) Viajes sin cargar el pago (chofer):** ya no aparecen abiertos en el medio de la pantalla. Abajo de todo
  (antes de "Cerrar sesión") hay un cartel naranja que se despliega, como el de viajes sin chofer: **"⏳ N viajes sin
  cargar"**; al tocarlo se ven cuáles son, cada uno con su botón **"Cargar pago"**.
- **(2026-10-19) Botón "atrás" del celular o del navegador:** hace lo mismo que los botones "Volver" (cierra el viaje
  abierto, viajes fijos, la ficha de un usuario o de una cuenta, corregir el pago, y los pasos de "Finalicé" del chofer).
  Si no hay nada abierto, sale de la app como siempre. En la app Android hace falta el APK nuevo (19/10).
- **(2026-10-19) Cómo se ve cada viaje:** en todas las listas lo más grande es **el cliente** (o **el origen** si no tiene
  cliente); abajo, el recorrido y después el horario. En la app del chofer, lo más grande es el origen ("Buscar en"), porque
  el chofer no ve los datos del cliente en los viajes que no son suyos.
- **(2026-10-15) Viajes que se repiten** (pedido del dueño). Se cargan desde **"Nuevo viaje" → Repetir** (programados):
  - **No** (como siempre), **Días sueltos** (se tocan los días en un calendario chico, ej. jue 15, lun 19 y vie 23, y nada más)
    o **Todas las semanas** (días de la semana + **desde** y **hasta**; sin "hasta" no termina, como los viajes fijos de antes).
    **(2026-10-27)** Sin el botón "No": solo están **Días sueltos** y **Todas las semanas**, se marcan y desmarcan tocándolos
    (nunca los dos juntos); si no se marca ninguno, es un solo viaje.
  - Cada serie se guarda como un viaje fijo (se ve y se cambia en "🔁 Viajes fijos"; las terminadas dicen "Terminado"). El
    servidor carga los viajes: los días sueltos, todos; los semanales, los de las próximas 4 semanas.
  - **Agrupados:** al guardar cambios de un viaje de una serie, la app pregunta **"Solo este viaje" o "Todos los que faltan"**
    (todos los que todavía no salieron, aunque se hubieran cambiado a mano; los anulados quedan anulados). Cambiar la fecha o
    pasarlo a inmediato es solo para ese viaje. Al anular: **"Anular solo este viaje" o "Anular este y los que siguen"** (la
    serie termina el día anterior; si no le queda ningún día, queda pausada).
  - Con chofer elegido, a cada viaje de la serie se le ofrece a ese chofer 7 días antes y lo tiene que aceptar (como el chofer
    fijo).
- **(2026-10-06) Link del pasajero:** la foto del auto se toca y se ve a **pantalla completa**. Además muestra el **DNI completo** del chofer y su **alias** para transferencias (con botón **Copiar**). DNI y alias se cargan en la ficha del chofer (solo admin) y van en una tabla aparte (`choferes_privado`): los ven gestión, el propio chofer y el pasajero por el link, **nunca los otros choferes**.
- **(2026-10-05) Avisos al chofer cuando gestión toca un viaje suyo** (desde que se lo asignan, aunque no lo haya aceptado, hasta que lo finaliza, incluso con el viaje en curso):
  - **"🔄 Cambió tu viaje"** si cambia el **horario** (presentación o asignación) o el **origen / destino**, con lo que cambió. **No lo tiene que volver a aceptar.** Los cambios de cliente u observaciones no avisan.
  - **"❌ Se anuló tu viaje"** si gestión lo anula, se lo pasa a otro chofer o lo deja sin chofer (decidido el 6/10: para el chofer es el mismo aviso).
  - Lo que hace el propio chofer (rechazar, finalizar) no se le avisa. Cada aviso queda en el historial del viaje.
- **(2026-12-16) Avisos que a veces no suenan:** en el celular de una chofer los avisos viejos habían quedado acumulados arriba y los
  nuevos llegaban mudos; al borrarlos volvieron a sonar (parece el error conocido de Android 16). La app **borra sola los avisos ya
  llegados** al abrirla y al volver a ella. Si llega uno con la app abierta, queda arriba hasta que toquen la pantalla (pedido del
  usuario: que no desaparezca si no lo vieron) y no se borra antes de los 20 segundos; si llega otro mientras tanto, la página hace su
  pitido (`borrarAvisosViejos`). No cubre dos avisos seguidos sin abrir la app: para eso hace falta un APK nuevo (a decidir).
- **(2026-12-16) Los fallidos también se aprueban**, igual que los pagos (SQL 069): mismo tick, misma burbuja verde y se pueden aprobar
  juntos. Solo los admins. Sin aprobar quedan en "Hechos, falta aprobar" y arriba de la lista aparece "✓ N fallidos para aprobar";
  aprobados pasan a "Aprobados". En la lista se ve "❌ Fallido" con el motivo. No mueve plata ni cambia el estado. Los viejos quedan
  para aprobar.
- **(2026-12-16) Buscador de viajes** en la lista de gestión (SQL 070, `buscar_viajes`): por cliente, teléfono, dirección, destino,
  observaciones, chofer o número, sin importar tildes; con varias palabras, tienen que estar todas. Busca en **todas las fechas**
  y no usa los filtros (se esconden mientras se busca). No muestra los eliminados. Hasta 100, los más nuevos.
- **(2026-12-16) El chofer le escribe al cliente por WhatsApp** (`ContactoCliente.jsx`, `mensajesCliente.js`): en el viaje que está
  haciendo, al lado de "Llamar", "WhatsApp" (abre el chat vacío) y cuatro mensajes ya escritos: **"Necesito autorización"** (para
  entrar a un country: con su DNI, auto y patente), **"En 5 minutos llego"**, **"Estoy con demora"** y **"Ya estoy"**. Todos se presentan ("Soy Juan, de
  Senda Segura") y dicen el auto. Se mandan desde el WhatsApp del chofer, que toca enviar.
- **(2026-12-16) El chofer puede corregir el destino de un viaje terminado**, también después de cargar el pago: en su
  "📒 Historial", tocando el día, cada viaje tiene "✏️ Cambiar destino" (SQL 071). Solo sus viajes. No cambia la plata ni quita la
  aprobación; en el historial del viaje quedan el de antes y el nuevo, y la planilla se corrige sola. (El pago no lo puede cambiar.)
- **(2026-12-17) El operador, solo para tirar viajes** (para quien queda de noche; SQL 072, `ViajesOperador.jsx`). Reemplaza lo que
  digan las reglas de antes sobre los operadores:
  - Tiene **dos pestañas: "Viajes" y "🚗 Manejar"** (igual a la de un admin que maneja). En "Viajes": "+ Nuevo viaje" y **solo los
    que cargó él, hasta que terminan**: los puede corregir, pasar a otro chofer, mandar a la cola, eliminar y mandarle el link al
    pasajero. Abajo, "Mis avisos" y "Cerrar sesión".
  - **No ve** plata, viajes de otros ni terminados, buscador, calendario, viajes fijos ni "Repetir", recorrido, historial del viaje,
    choferes, clientes, cuentas ni mapa. Está cerrado también en la base. Los clientes guardados los puede elegir al cargar un viaje.
  - **Le suena** "Nadie tomó el viaje", "Viaje sin chofer" y "devolvió el viaje" de **todos** los viajes (a cualquier hora; los
    puede callar en "Mis avisos"). Si el viaje no lo cargó él, el aviso va **sin el cliente ni el nombre del chofer** y al tocarlo
    va a "Manejar", donde lo puede tomar.
  - El operador nuevo arranca manejando y Oculto (no entra en la cola); un chofer que pasa a operador sigue manejando como estaba.
- **(2026-12-17) Viajes más limpio** (pedido del usuario): sin el título "Viajes" ni el selector "📋 Lista / 📅 Calendario"; el
  **Calendario pasa a ser una pestaña de la barra de arriba** (después de Choferes, solo admins), con lo mismo de siempre. Los carteles
  de lo que está esperando algo (pagos y fallidos para aprobar, viajes sin cargar el pago, viajes que no pasaron a la planilla) van
  juntos en **un solo botón chico "Pendientes"**, naranja apagado, abajo del buscador; al tocarlo se ven los carteles de siempre, y cada uno lleva
  a esos viajes. La pestaña Calendario va después de Choferes.
- **(2026-12-17) La ficha del chofer, por partes** (pestaña Choferes → tocar uno): arriba su estado, "📞 Llamar" y **"Cambiar estado"**,
  que abre los botones de cada estado con su color (**Libre** en amarillo, **Fuera de servicio** en gris; el que ya tiene no aparece;
  en viaje no se puede). Abajo, dos botones que abren cada uno su pantalla: **"📒 Historial y cuentas"** y **"⚙️ Datos y
  configuración"** (nombre, rol, auto, DNI, comisión, contraseña). Al guardar los datos vuelve a la ficha.
- **(2026-12-17) En "📒 Historial" del chofer no se muestran sus viajes en grande** (en curso, asignados ni ofertas). Si tiene uno para
  contestar, aparece un renglón "🔔 Tenés un viaje para contestar" que lleva a "Inicio".
- **(2026-12-17) Autos de otro dueño: cuentas de los dueños y cargas de nafta** (SQL 073, `CuentasDuenios.jsx`):
  - Tres choferes manejan un auto que no es suyo y reparten 50/50 la ganancia (total − comisión − nafta); los peajes son del auto.
    El % de cada uno lo carga el usuario en la ficha.
  - **Le paga directo al dueño** (casilla en la ficha; dos de los tres): lo del dueño se calcula y lo ve el chofer ("se lo pagás
    vos"), pero **no se suma** a lo que le debe a la remisería.
  - **Pasa por la remisería** (el auto de un chofer, con **tres dueños**: los hermanos del usuario): el chofer le entrega lo del dueño
    a Fernando (el dueño de la remisería), que se lo va dando a cada uno cuando lo necesita. Lo del dueño se reparte **en partes
    iguales** entre los dueños y se les anota **el día del viaje** (aunque el chofer todavía no haya pagado). Desde el 15/12, o desde
    un saldo inicial. Solo lo ven los admins (Lucca y Fernando): **Cuentas → Dueños**, con "💵 Anotar un pago" (se le dio plata, se
    la pagó el chofer directo —que también se le descuenta al chofer— o saldo inicial). Los dueños se cargan en la ficha del chofer.
  - **(2026-12-17, SQL 075) Un dueño puede tener varios autos** (uno tiene los autos de los dos choferes que le pagan directo). Su
    cuenta muestra el saldo total y cada chofer por separado (su saldo, lo anotado y cada día). En Cuentas → Dueños van agrupados
    por los choferes (solo el nombre, sin "auto que maneja"): arriba los que pasan por la remisería, abajo los que le pagan directo.
    Con los que le pagan directo se anota "Le pagó <chofer>" (no se le descuenta nada al chofer) o un saldo inicial.
- **(2026-12-18) Gastos de los autos con dueño** (SQL 076, `gastos_auto`): seguro, arreglos o lo que sea. Los cargan los admins en
  Cuentas → Dueños → el dueño → "🔧 Anotar un gasto", con de qué es, cuánto y el día. Son del auto: **se reparten en partes iguales**
  entre sus dueños (decisión de Claude, a confirmar si no es así) y les bajan lo que les falta cobrar ese día. Si les tocan más gastos
  de lo que tenían para cobrar, el saldo dice **"Debe"** (antes "Cobró de más").
  - **(2026-12-18, SQL 078) Para todos o para uno:** al anotar el gasto se elige "Los 3" (se reparte) o "Solo <dueño>" (lo paga
    entero ese dueño). En la lista de Dueños, al lado del chofer, **el total de todos sus dueños juntos** ("Les falta cobrar").
- **(2026-12-31) La cuenta del dueño le habla a él y con textos cortos** (pedido del usuario): "Te falta cobrar" / "Debés" /
  "Estás al día", "Te toca", "Cobraste", "Te pagó <chofer>", "(solo vos)"; botones "💵 Cobré" y "🔧 Gasto". Los colores, desde
  su lado: verde lo que le falta cobrar, rojo lo que debe (antes se veían al revés, como los ve gestión). "Te toca" solo los días
  con viajes. En gestión, textos igual de cortos ("Le toca", "Pagó la remisería", "Saldo inicial", "💵 Pago", "Nota").
- **(2026-12-31) La cuenta del dueño, separada por partes** (pedido de un dueño): arriba el saldo y cuatro botones que abren cada
  parte sola: 🚗 Recaudación (días con viajes, por mes, con lo que le toca), 🔧 Gastos (próximos, gastos anotados y la nafta con
  sus tickets; "🔧 Nuevo gasto"), 💵 Cobros (lo que cobró, sin el saldo inicial; "💵 Nuevo cobro") y 📅 Día por día (todo junto,
  como antes). Con varios autos, cada parte los muestra por chofer. La vista de gestión (Cuentas → Dueños) no cambia.
- **(2026-12-31) Los avisos del chofer al cliente van por el link de seguimiento** (SQL 088, `avisos_cliente`). Problema: algunos
  clientes, después de que el chofer les escribía por WhatsApp, le pedían los viajes siguientes a él y no a la remisería
  (incómodo, y un chofer se puede quedar con el cliente). Si el viaje tiene link, "⏱️ En 5 minutos llego", "⏳ Estoy con demora" y
  "📍 Ya estoy" le aparecen al cliente arriba en la página del link ("Tu chofer ya llegó y te está esperando", con la hora), sin
  WhatsApp; el chofer ve "✓ Lo vio" cuando el cliente abrió el link después del aviso, y queda en el historial del viaje.
  Sin link, siguen por WhatsApp como antes. "🔑 Necesito autorización" sigue por WhatsApp (decidido así: es el que más urge).
  Llamar y WhatsApp quedan para cuando haga falta. Nuevo mensaje de WhatsApp "🙏 Para tu próximo viaje", para mandar al final:
  que el próximo viaje se lo pidan a la remisería (con su número, guardado en `config_app.telefono_remiseria`, fuera del repo).
- **(2026-12-31) Buscador en el historial del chofer** ("📒 Historial", `MisCuentas.jsx`): "🔍 Buscar por cliente o dirección"
  busca en sus viajes cobrados (cliente, origen, destino, cuenta), sin tildes ni mayúsculas, y los muestra del más nuevo al más
  viejo con el día. También aparece en el historial de cada chofer que ve gestión.
- **(2026-12-31) "Darme de baja de la cola" pregunta primero**: "⚠️ ¿Seguro que querés salir de la cola? Perdés tu puesto."
  con el "No" arriba (dos toques seguidos no lo sacan). Pasó el 30/12: un chofer primero en la cola se dio de baja sin querer
  10 segundos antes de que se cargara un viaje, el viaje fue al segundo y al anunciarse de nuevo quedó último.
- **(2026-12-28) Gastos futuros y programados en las cuentas de los dueños** (SQL 087, pedido del dueño). Al anotar un gasto:
  - **"Lo pagó"**: el dueño (suma a lo que le falta cobrar, como antes) o **"La remisería"** (se le descuenta).
    Desde el 29/12/2026, cuando lo anota gestión **arranca marcado "La remisería"** (resta; ej. el seguro); el dueño que anota
    su gasto arranca con "Yo" (pedido del usuario).
  - **Día futuro**: no cuenta hasta que llega ese día; mientras tanto aparece en "Próximos".
  - **"🔁 Se repite"**: cada N días, semanas o meses (ej.: el seguro, todos los meses el 5), con un "Hasta" opcional. Se anota
    solo ese día (a las 0:05). Si arranca el 31, en los meses más cortos va el último día.
  - Lo pueden hacer los admins y los dueños (desde su cuenta). A una serie se le cambia el monto (vale desde el próximo) o se la
    borra (lo ya anotado queda). Un dueño solo cambia las series que armó él, y a los admins les llega un aviso. Ahora los dueños
    sí pueden anotar días que todavía no llegaron.
- **(2026-12-23) Tomar un viaje sin chofer estando en viaje: un paso más.** Había choferes que, en viaje, tomaban otro sin
  querer. Ahora, antes de elegir "Lo hago ahora" o "Después", les sale "⚠️ Estás en un viaje. ¿Querés tomar otro viaje más?" con
  el "No" arriba (dos toques seguidos no toman nada). Se eligió esto en vez de no dejarlos tomar: así siguen pudiendo agarrar uno
  de pasada.
- **(2026-12-23) Copia de las cuentas corrientes en Drive** (SQL 083, función `backup`): todas las noches a las 3:00 la app
  reescribe en la planilla "Backup cuentas corrientes - Senda Segura" (Drive de Lucca) los saldos, los movimientos y los viajes a
  cuenta; desde el SQL 084 también los saldos y ajustes de los choferes y las cuentas, pagos y gastos de los dueños. Suma el saldo
  del día de cada cuenta, chofer y dueño a "Historial de saldos". Las versiones viejas quedan en el historial de
  versiones de Google. Elegido entre esto y un botón para bajar un Excel ("copia sola a Drive").
- **(2026-12-23) Los dueños anotan en su cuenta** (SQL 082): desde su usuario, "💵 Anotar un pago" (lo que cobraron: "Se le dio
  plata", o "Le pagó" el chofer si le paga directo) y "🔧 Anotar un gasto" (un gasto del auto que pagaron: entre todos los dueños
  del auto o "Solo yo"). Cuenta enseguida, sin aprobación, y a los admins les llega un aviso. Cada dueño borra solo lo que anotó
  él (también con aviso); lo anotado por un dueño muestra "anotó X". No pueden anotar días que todavía no llegaron (desde el
  28/12, sí: ver gastos futuros).
- **(2026-12-21) Los peajes de los autos de gestión son de la remisería, desde el 18/12/2026**: si el chofer de un auto con dueño
  le rinde a gestión, los peajes los cobra gestión y **no** se suman a lo que les toca a los dueños; el chofer
  los rinde igual (su saldo no cambia). Lo de antes del 18/12 queda como estaba. Si el chofer le paga directo al dueño, los
  peajes siguen siendo del dueño.
- **(2026-12-21) Los gastos del auto le suman al dueño**: los paga el dueño y la remisería se los devuelve, así que suman a lo que
  le falta cobrar (antes restaban). Si la remisería paga algo por el dueño, se anota como "💵 Anotar un pago".
- **(2026-12-21) Modo oscuro y pestaña "⚙️ Ajustes"** (`Ajustes.jsx`, `tema.js`): cada uno tiene una pestaña **⚙️ Ajustes** con su
  nombre, **🌓 Pantalla: Claro / Oscuro / Automático**, las notificaciones (activarlas y "Mis avisos") y "Cerrar sesión".
  - Dónde: admin en lugar de "Mi cuenta" (antes de Manejar y Mapa); operador, al lado de Viajes; chofer, al lado de Inicio e
    Historial (sus avisos y "Cerrar sesión" ya no van abajo de Inicio; si las notificaciones están apagadas, el cartel para activarlas
    sigue arriba de Inicio); dueño, barra nueva "Mi cuenta" / "⚙️ Ajustes". Gestión que maneja elige ahí también los avisos de chofer
    (antes estaban abajo de "Manejar").
  - **Automático** = como el celular (cambia solo cuando cambia el celular). Es lo que tiene quien nunca eligió nada. La elección es
    **de cada celular o compu**, no del usuario. El link del pasajero y "Sin conexión" van siempre como el celular. El mapa queda claro.
  - "Sin conexión" de la app Android cambia recién con un APK nuevo (viene adentro de la app).
- **(2026-12-21) La lista de Choferes de gestión** (la de antes de entrar a la ficha): **sin la patente** (sigue en la ficha), con el
  **saldo de cada chofer** abajo de "Último reporte", solo el monto (el mismo que en Cuentas → Choferes, con los colores de gestión del 15/12:
  verde si le debe a la remisería, rojo si la remisería le debe; solo admin) y la ubicación como un **📍 con una luz** al lado del
  nombre: verde si la manda, roja si hace más de 3 minutos que no la manda o nunca la mandó (reemplaza a "📍 Ubicación hace X" y
  "📍 Sin ubicación ⚠️").
- **(2026-12-21) El precio sugerido aprende de lo que cobran los choferes** (SQL 080; paso 1 de "precios"). Cuando un admin
  **aprueba** el pago de un viaje que coincide con un viaje guardado del cliente (mismo origen y destino), lo cobrado pasa a ser
  el precio de ese viaje guardado, con la fecha del viaje. Solo si **no tuvo demora** (un día con demora no es el precio de
  siempre) y **el destino es el mismo** (si el chofer lo cambió al finalizar, no cuenta). Si se aleja **más de un 25%** del que
  venía, no cambia de una: queda "⏳ a confirmar" y pasa recién si el viaje siguiente se cobra parecido (es un aumento, no un caso
  raro). Si gestión lo cambia a mano, gana el de gestión hasta el próximo cobro. Se arrancó pasando por la misma regla todos los
  viajes cobrados desde el 29/9 (aprobados o no). Se llama **"Precio sugerido"**: al finalizar, el importe ya viene escrito con
  ese precio y el chofer lo cambia si hace falta (vía libre). En la ficha del cliente, cada viaje guardado tiene **"🧾 Cobrado"**:
  lo cobrado cada vez con su fecha (en gris lo que no cuenta: con demora o sin aprobar). Solo admin.
- **(2026-12-22) Precio sugerido por km, con Google Maps** (SQL 081, función `precio-viaje`, `precios.js`; pasos 2 y 3 de
  "precios"). Cuenta de Google Cloud aparte ("senda-segura-mapas"), solo Geocoding y Routes, con límite de 300 por día cada una
  (las 10.000 por mes gratis); la clave está en el secret `GOOGLE_MAPS_CLAVE`.
  - **Km que se cobran = el viaje (origen → destino) + el camino desde la base hasta la punta más cercana** (el origen o el
    destino). La vuelta no se cobra. Base: la **entrada normal del Country Banco Provincia** (nunca la del Acceso Oeste): el camino sale por Parque de Gorriti
    (confirmado por el usuario el 22/12).
    Ejemplos del usuario: Morón → Capital = base–Morón + Morón–Capital; Capital → Morón = base–Capital + el desvío por Morón
    (da lo mismo). Los km del GPS no sirven para esto (el chofer no siempre sale de la base).
  - **Lista de precios** en la tabla `tarifas` (no en el repo; la del 15/11/2026): los primeros km con precio fijo y después
    km × precio por km; los km se redondean al más cercano (de 0,5 para arriba, para arriba; confirmado el 22/12). **Espera**: menos de 10 minutos no se cobra; desde ahí se cobra
    todo, de a 5 minutos redondeando para abajo, al precio de la hora. Cuando cambia la lista, se carga una fila nueva.
  - **Lugares**: 1 de cada 4 direcciones es solo un número y muchas son nombres ("Abastecedor", "303 terravista"). **Un número
    solo es un lote del Country Banco Provincia** (= la base); si es de otro country se aclara siempre ("255 terravista" =
    Terravista). Los lugares tienen su punto en el mapa; lo que no está lo busca Google y queda **sin revisar** hasta que
    gestión mira el punto (Cuentas → 💲 Precios → Lugares; se corrige tocando el mapa). Unos 200 lugares son el 70% de los viajes.
  - **Prioridad**: si el viaje tiene precio establecido (viaje guardado), se sugiere ese; si no, el de km. Al cargar el viaje
    la app calcula sola los km y el precio; gestión tiene "🗺️ Precio por km" para saberlo antes de guardar (con el mapa).
    El chofer ve los dos; al finalizar carga **Km** (ya escritos con los del mapa) y **Espera (minutos)**, la espera va sola a
    "Demora" y el importe viene escrito (tocando "Precio de siempre" o la línea de los km cambia). Todo se puede cambiar.
  - **Lo previsto contra lo cobrado**: en Cuentas → 💲 Precios, cuántos viajes de los últimos 30 días (aprobados, sin demora)
    se cobraron a menos de un 10% de lo sugerido, por tipo.
  - **Más adelante (charlado, no hecho):** un agente de IA que mire todas las opciones y decida un precio; peajes del mapa;
    "adicional si vuelve" y los "viajes tarifados" de la lista (destinos con precio fijo).
- **(2026-12-22) El pago del chofer en formato ticket** (`FormPago.jsx`, pedido del usuario). Renglón de los **Km** con su
  precio a la derecha; barritas celestes con un **+** azul para agregar **Demora** (en minutos: la app pone la plata),
  **Peaje** y **Nafta/gas**, cada una con su subtotal a la derecha; abajo el **Total** (la nafta no suma: es gasto del chofer).
  Si el viaje tiene precio, arriba va **"Precio sugerido"** y es el que cuenta; los km quedan en gris como **"provisorio"**.
  Es solo una sugerencia: **en cuanto el chofer escribe los km, pasa a contar el precio de los km** (corregido por el usuario
  el 22/12). Tocando el gris también se pasa a cobrar por ese. El chofer siempre puede escribir a mano el precio del viaje, la plata de la demora o el
  **total** (y la app saca el precio restando demora y peaje), sin que la app multiplique nada (pedido del 22/12).
- **(2026-12-23) "Volvió a entrar" en vez de nafta en el ticket del pago** (SQL 085). La nafta sale del armado del precio. El
  botón nuevo **"Volvió a entrar"** suma el "adicional si vuelve" de la lista (hoy $4.000); cada vez queda un renglón en el
  ticket (con una ✕ para sacarlo) y el botón sigue abajo para sumarlo de nuevo. La plata va **dentro del importe** (paga
  comisión como el precio) y se guarda cuántas veces fue (`viajes.vueltas`): esos viajes, como los de demora, no cambian
  el precio de siempre ni cuentan en el acierto.
- **(2026-12-23) Precio fijo con candado** (SQL 086, `viajes.precio_fijo`). Al cargar el viaje, al lado del precio hay un
  candado dentro del mismo recuadro: abierto por defecto (precio sugerido); tocándolo se cierra y el precio queda **fijo** (el
  ya arreglado con el cliente). El chofer ve "Precio fijo 🔒" y **no lo puede cambiar al cobrar, salvo que cambie el destino**
  (ahí carga el precio como siempre). Demora, peaje y "volvió a entrar" se suman igual. Gestión, desde el viaje, lo puede
  cambiar siempre. Por ahora solo en viajes sueltos (una serie nueva no muestra el candado).
- **(2026-12-18) Usuario para los dueños de los autos** (SQL 079, `CuentaDuenio.jsx`): rol nuevo **"Dueño de auto"** (`duenio`).
  Entra a la misma página web (sin instalar nada; la app Android es para los choferes) y ve solo su cuenta, igual que en Cuentas →
  Dueños pero sin poder anotar ni borrar: el saldo, cada chofer por separado, **los totales de cada día** (cuántos viajes y cuánto le
  toca; **sin clientes, direcciones ni horarios**), los pagos, los gastos y **los tickets de nafta**. Se crea en Usuarios → "+ Nuevo
  usuario" → Rol "Dueño de auto" → "Es el dueño" (cuál). La base solo le da su cuenta (`cuenta_de_duenio()`, de cada viaje solo los
  números) y los tickets de sus autos; las cuentas corrientes, los viajes sin chofer y "Salió un viaje" pasaron a ser solo para
  admin, operador y chofer (antes, "cualquiera con rol").
- **(2026-12-18) Préstamos con vencimiento** (pedido del dueño: a un chofer le presta la tarjeta y se lo tiene que devolver en un
  mes). En la ficha del chofer → Historial y cuentas → "✏️ Ajustar el saldo" → "Préstamo con vencimiento": monto, "Vence el" (por
  defecto en un mes) y motivo. Va mezclado con el saldo del chofer: **hasta que vence no cuenta** (se ve en "Por vencer", también el
  chofer) y **el día que vence se le suma solo** a lo que debe. Es un ajuste común con el día del vencimiento: sin SQL.
- **(2026-12-17) Cuentas, por partes** (como la ficha del chofer): la pestaña arranca con la lista (Clientes, Choferes, Dueños de los
  autos, Facturación) y se entra a cada una; se vuelve con el botón atrás. Antes eran cuatro botones arriba, siempre a la vista.
  - **Nafta por carga, con el ticket**: el chofer con auto de otro dueño carga cada vez que pone nafta (📒 Historial → "⛽ Cargué
    nafta": monto, día, foto del ticket o ticket digital, nota). Cuenta el día de la carga; en el pago del viaje ya no se le pide
    nafta. Si un día solo cargó nafta, la mitad le toca al dueño (resta). La puede borrar el mismo día; después, solo el admin.
  - **A futuro (no ahora)**: que el dueño del auto tenga su propio usuario para ver sus cuentas y los tickets de nafta. Los gastos
    del auto (service, arreglos, seguro, patente) a cargo de los dueños: a charlar con el usuario.
- **(2026-12-17) Afuera todas las explicaciones de la app** (pedido del usuario: "ninguna aplicación en el mundo te explica qué hace
  cada botón"). Quedan solo datos, estados ("No hay viajes"), errores, avisos y confirmaciones. Si alguna es vital, se charla y
  va con una "i" de info que se toca para verla.
  **(2026-12-23) Los 4 que quedaban:** con una "i" (`Info.jsx`) el "Todavía lo tenés vos…" de "↩️ Devolver el viaje" y el "Lo ve
  el chofer" del Motivo de un ajuste. Quedan a la vista, porque avisan lo que va a pasar o se necesitan para que ande: "Este pago
  está aprobado: si lo corregís…" y la ayuda de cada paso que falta en la ubicación del chofer.
- **(2026-09-29) Viajes fijos** (se repiten todas las semanas, ej. "todos los lunes a las 12"):
  - Se cargan en Viajes → "🔁 Viajes fijos" (admin y operadores): días de la semana (uno o varios), hora de presentación, minutos de anticipación para asignar, datos del viaje y **chofer fijo opcional**.
  - El servidor crea solo los viajes programados de las **próximas 4 semanas**. Cada uno es un viaje normal: se puede cambiar o anular un día suelto (feriado, el cliente avisa que no va) sin tocar el viaje fijo.
  - Si se cambia el viaje fijo, se **actualizan los viajes futuros**, salvo los que se cambiaron o anularon a mano. Pausar o borrar el viaje fijo borra los viajes futuros que todavía no se ofrecieron a nadie (los ya ofrecidos quedan anulados).
  - Sin chofer fijo: van por la cola como cualquier programado. Con chofer fijo: a cada viaje se lo **ofrece al chofer 7 días antes** de su hora de asignación y lo tiene que aceptar (como una asignación a mano; si lo rechaza, vuelve a gestión). Se ven en naranja.
  - **Calendario** (desde el 17/12/2026, pestaña propia arriba, después de Choferes; antes "📋 Lista / 📅 Calendario" en Viajes): el mes entero con la cantidad de viajes de cada día (en rojo si alguno está sin chofer); al tocar un día se ven sus viajes.
- **Ubicación (Etapa 2):** integrar a esta app el sistema de ubicación que hoy se usa para mandar a los clientes (Traccar), y a futuro que la app del chofer reporte la ubicación sola.
- **(2026-09-29, tarde) Se deja Traccar y se arranca de cero.** Todos los choferes pasan directo a la app Android (sin prueba en paralelo con Traccar). Se sacó de la app todo lo de Traccar (N.º de Traccar, reenvío desde Render); la ubicación queda guardada por chofer. Se borraron todos los viajes de prueba, los viajes fijos y los usuarios `prueba1`/`prueba2`; los números de viaje vuelven a empezar desde 1. Lo de abajo sobre Traccar y Render queda como historia.
- **(2026-09-29) Etapa 2, parte 1 — ubicación desde Traccar Client** (reemplazado por lo de arriba):
  - Hoy cada celular tiene Traccar Client (identificador 1 a 12) mandando a un servidor propio en Render (repo `remis`, "Senda Segura", sin base de datos). **Render reenvía cada ubicación a Supabase** (como mucho una vez cada 10 s por auto), así no se reconfiguran los celulares antes de tener la app Android propia. La central vieja de Render sigue andando mientras tanto.
  - Cada chofer tiene en su ficha el **"N.º en Traccar Client"**. Se guarda solo la última ubicación de cada auto (no el recorrido).
  - Gestión (admin y operadores) tiene la pestaña **Mapa** con todos los autos, y en Choferes ve "📍 Ubicación hace X". Más de 3 min sin ubicación = se muestra como sin señal (solo aviso visual; el estado no cambia).
  - **Link para el pasajero:** en un viaje con chofer (ofrecido o asignado), gestión toca "Generar link" y lo comparte. Muestra mapa en vivo, foto del auto, modelo, color, patente y nombre del chofer. Si se cambia el chofer, el link sigue al nuevo. **Se apaga solo cuando el viaje se finaliza o se anula, sin límite de tiempo.**
  - El Mapa de gestión se actualiza cada 15 s (no en vivo), para no gastar el cupo gratis de mensajes en vivo de Supabase.
  - **(2026-09-29) Etapa 2, parte 2 — app Android propia (decidido):** hoy solo 2 choferes usan Traccar, y el dueño quiere una sola app. La app "Remisería" para Android reemplaza a Traccar Client:
    - Manda la ubicación **sola desde "Empezar a trabajar" hasta "Terminar el día"** (Libre, En cola y En viaje). Fuera de servicio no manda. **No hay botón para prenderla o apagarla**: sigue el estado del chofer (si gestión lo pone fuera de servicio, el celular deja de mandar solo; al cerrar sesión también se apaga).
    - Si falta configurar algo (permiso, batería, GPS), **puede trabajar igual**, pero ve un cartel rojo con lo que falta, y gestión ve "📍 Sin ubicación ⚠️" (en rojo) al lado de su nombre en Choferes.
    - La app carga las pantallas desde Netlify: al publicar, se actualiza sola en todos los celulares (dueño incluido). Solo se reinstala si cambia la parte de Android.
    - Las notificaciones de viajes tienen que llegar a la app misma (con Firebase), no por el navegador. Pendiente.
    - Guía al chofer con los permisos (ubicación "todo el tiempo", batería sin restricciones) y le avisa si se desactivan. Celulares: Samsung, Motorola y Xiaomi.
    - Se instala con un archivo mandado por WhatsApp (sin Play Store por ahora).
    - Se hace por pasos, sin tocar lo que ya anda: (1) prueba chica en el celular del usuario (Samsung) con la pantalla bloqueada — punto de corte; (2) juntar con la app de choferes; (3) prueba con los 2 choferes de Traccar usando las dos apps a la vez para comparar; (4) resto de los choferes. Traccar y Render siguen hasta que la app demuestre que anda igual o mejor.
  - **(2026-09-29) Se cierra la central vieja de Render** (pantalla de la central, links `/v/…` y diagnóstico): Render queda solo como puente de ubicaciones. Los links para el pasajero se generan únicamente desde esta app.

---

## 11. Temas a confirmar con el dueño

| # | Tema | Comportamiento por defecto |
|---|---|---|
| 1 | Chofer elegido que estaba en la cola: ¿sale de la cola? | ✅ Resuelto: sigue en la cola hasta su hora (ver 10 bis) |
| 2 | Viaje fallido: ¿motivo obligatorio? | ✅ Resuelto (28/9/2026): opcional |
| 3 | Viaje fallido: ¿el chofer vuelve al puesto 1 o al final? | ✅ Resuelto (28/9/2026): **vuelve al puesto 1** |
