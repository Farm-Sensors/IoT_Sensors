# Cómo funciona el sistema (fuente de verdad)

Este documento describe el sistema **tal como está en `main`**. Si un diagrama antiguo o un SRS de `docs/deliverables/` contradice esto, gana este archivo.

Contrato de máquina: [`contracts/edge-cloud/v2/`](../contracts/edge-cloud/v2/).  
Comportamiento detallado: `openspec/changes/archive/2026-10-08-edge-cloud-gateway-provisioning/` (cerrado el 2026-10-08) y `openspec/specs/`.

## Qué es cada pieza

| Pieza | Rol |
|---|---|
| **Agro.io** | Appliance en cada Raspberry Pi: radio/sensores, SQLite, pantalla local, envío HTTPS |
| **IoT_Sensors** | Core cloud: usuarios, jerarquía agrícola, histórico, dashboard, exportación |
| **Predio** | Un rancho. **Una Raspberry / un gateway por predio** |
| **Área de riego** | Zona dentro del predio. **Un nodo lógico por área** |
| **Nodo IoT** | Punto de monitoreo del área (la “torre”), no la Raspberry |
| **Gateway** | La Raspberry autenticada ante el core |

```text
Sensores LoRa → Raspberry Agro.io → HTTPS (contrato v2) → IoT_Sensors → MySQL / dashboard
```

Agro.io **no** se despliega en la VPS. El cloud no habla LoRa.

## Jerarquía cloud

```text
Cliente
  └── Predio (1 gateway)
        └── Área de riego (1 cultivo + 1 nodo lógico)
              └── Lecturas cada 10 min (12 campos)
```

GPS, cultivo y tamaño **no** van en cada lectura. NDVI **no** es un campo 13: es `POST /api/v1/ndvi-snapshots`.

## Instalación de un rancho

1. Un **administrador** prepara en IoT_Sensors cliente, predio y áreas (puede usar plantillas globales) y en *Equipos* → **Nuevo equipo** elige el predio y sus áreas de riego → **Crear y continuar**. Esa sola operación crea el **nodo lógico** de cada área que aún no lo tiene ("Nodo <área>") y restaura el que se haya eliminado (mismo id, conserva sus lecturas), **aprovisiona el gateway** del predio (queda `pending_activation`) y **publica su configuración** (versión 1), lista para que el equipo la lea en cuanto se vincule. Registrar nodos a mano en *Nodos* sigue siendo opcional (nombre, GPS). Publicar de nuevo (`POST /gateways/{id}/configuration`) solo hace falta para enlaces creados antes de este cambio.
2. **Emparejamiento (camino principal).** Con `GATEWAY_PAIRING_ENABLED` activa, la Raspberry muestra en su pantalla un **código corto** (`XXXX-XXXX`, 10 min) y un QR; el **administrador** aprueba la sesión desde su móvil o escritorio en IoT_Sensors (`/pair`) contra el gateway ya aprovisionado. El dispositivo obtiene su credencial al consultar el token. La pareja de operaciones de máquina (`pairing-sessions`, `pairing-sessions/token`) es **sin credencial** y está oculta del OpenAPI (`backend/app/api/v1/endpoints/gateway_pairing.py`); toda la superficie vive detrás de la flag, **OFF por defecto**.
3. **Respaldo: referencia de activación.** Igual que antes, un administrador puede emitir un **código/QR de un solo uso, 24 h** (`ar_`) y el **técnico** consumirlo en la Raspberry (pantalla Agro local, con internet al activar) vía `POST /api/v1/gateways/activate`. Sigue siendo válido y no cambia.
4. Agro detecta hardware por **UID/serie inmutable**. El **técnico elige el área/slot**; el core **no infiere el área desde el UID** ni desde ningún código de emparejamiento: aprobar una sesión solo liga la sesión a un gateway ya existente, nunca crea predio, área, nodo ni vínculo.
5. Agro envía candidatos; el **mismo gateway confirma** (sin JWT de usuario).
6. Se permite **activación parcial**: las áreas confirmadas operan; las faltantes quedan pendientes.
7. Un sensor inesperado solo puede proponerse a un **área ya existente**.
8. El histórico cloud de un nodo empieza **al activarse**. La **ubicación de referencia del predio** la captura el técnico en la pantalla del equipo (preferencias de la UI) y Agro la reporta al cloud con `POST /api/v1/gateways/me/location` (revisión 4 del contrato); es la que alimenta el clima de referencia y el mapa. El GPS del nodo sigue siendo opcional; el tamaño de área también.

Si se reemplaza el sensor físico, **se conserva el nodo cloud** y se registra el nuevo UID. Si se reemplaza la Raspberry, es un **gateway nuevo** y se revoca el anterior.

## Autenticación

| Actor | Cómo |
|---|---|
| Admin / Cliente | JWT (`Authorization: Bearer`) |
| Raspberry / simulador | Credencial de **gateway** en `X-API-Key` |

Telemetría además lleva `X-Logical-Node-Id` y `X-Event-ID`.  
Las API keys por nodo **ya no autentican**. Pueden quedar en BD solo como observación.

No hay ventana dual-auth: o gateway, o nada.

## Flujo diario de datos

1. Agro calibra y arma **12 campos** (`soil`, `irrigation`, `environmental`). Lo no medido va `null`; `0` es un cero real. Hoy el mapper de suelo existe; riego/ambiente pueden ir `null`.
2. Si no hay red, Agro **encola** hasta que el core confirme. Datos confirmados se pueden guardar ~30 días en el Pi; si el disco se llena, se protegen los pendientes.
3. `POST /api/v1/readings` → MySQL. Idempotencia: **gateway + nodo lógico + event ID**. Mismo body → `200`; body distinto → `409`.
4. Lecturas tardías se guardan con su **timestamp de captura**. Horas imposibles se marcan sospechosas; no se usan como frescura normal.
5. Si un nodo cambia de área, las lecturas viejas **se quedan** en el área que tenían al capturarse.

Heartbeat cada **5 minutos**: `POST /api/v1/gateways/me/heartbeat`.  
En el mismo ciclo, si el equipo tiene ubicación configurada, la reporta con `POST /api/v1/gateways/me/location` (204); sin ubicación no envía nada.  
Estado de gateway (conectado / retrasado / desconectado / pendiente) es **distinto** de la frescura del nodo.

## Configuración

El core es la fuente de verdad. Agro hace **polling** (`304` si no cambió). Si el core está caído, Agro sigue con la última config válida.

Cambiar un nodo de área se **propone** en el core y se **confirma en campo**.

## Actualizaciones de Agro (v2)

El admin **autoriza** una imagen (versión + digest). El técnico **confirma** en la Raspberry. No hay OTA automática, rollback de flota ni despliegue gradual en esta versión.

## Frontend cloud

- **Interfaz: rediseño v2** (integrado el 2026-11-05; estudio, decisiones y auditorías en `docs/redesign/`). Identidad provisional «Sensores Agrícolas». Vocabulario de pantalla: la Raspberry con Agro (técnicamente el *gateway*) se llama **equipo** y la zona con un cultivo y un nodo es el **área de riego** (o solo **área**); "gateway", "parcela" y "ranura" no aparecen en pantalla (la API está documentada en Swagger, `/api/v1/docs`).
- **Productor (cliente)**, tres destinos: **Mis predios** (`/cliente`, portada: todas sus áreas agrupadas por predio; cada área muestra humedad (como nivel), flujo, ETO y «Último dato hace…», y arriba «N de M áreas al día»; botón «Ordenar» guarda el orden en el navegador), **Mapa** (`/cliente/mapa`) y **Cuenta** (`/cliente/perfil`). Cada área tiene dirección propia, `/cliente/area/:areaId`, con pestañas **Ahora** (frescura del área una sola vez, humedad, flujo y ETO con unidades, otras mediciones, estado del equipo y fuentes externas), **Historial** (filtros visibles, gráfica, «Ver registros» y descarga CSV/Excel/PDF con la misma consulta, deshabilitada si no hay registros; un área que nunca ha reportado dice «Sin lecturas todavía» en lugar de «No hay datos para el rango»; los días son los de la zona horaria del navegador; al elegir un ciclo de cultivo, el rango pasa a ser el del ciclo y las fechas quedan fijas) y **Detalles**. Las rutas antiguas redirigen: `/cliente/areas` → `/cliente`; `/cliente/historico` y `/cliente/exportar` → Historial del área activa.
- **Admin**, cuatro destinos: **Inicio** (`/admin`), **Clientes** (directorio con clientes → predios → áreas y ciclos de cultivo), **Red** (Equipos, Nodos y Mapa) y **Ajustes** (Catálogo de cultivos, con foto opcional de Wikimedia Commons, y Registro de eventos). Las rutas de siempre (`/admin/clientes/:id/predios`, `/admin/predios/:id/areas`, `/admin/nodos`, `/admin/mapa`, `/admin/auditoria`…) siguen funcionando.
- **Fase 2 (solo presentación):** el rediseño incluye las pantallas de alertas, umbrales, correo/WhatsApp y asistente agrupadas en dos secciones (*Alertas* y *Asistente*). Con los flags apagados (estado actual) esas secciones **se muestran igual** en el menú (escritorio y móvil): las pestañas de un módulo apagado llevan «Desactivado» y cada página abre con el aviso «Esta función está desactivada por ahora…» y su estado vacío; las que dependen de endpoints que responden 503 (Preguntar, Reportes automáticos, Consumo) no hacen la petición. El admin llega a Umbrales desde *Alertas* y desde un enlace en Inicio. Nada de Fase 2 se activa.
- Admin: menú **Equipos**, `/admin/gateways`. Abre en la **lista de equipos**: una tarjeta por rancho · cliente con su estado (icono + texto + color: «Falta vincular», «Asignando nodos», «Esperando primera lectura» —todas las áreas asignadas y alguna aún sin su primera lectura; con un nodo real puede tardar hasta 10 min—, «Funcionando» —todas las áreas con lecturas de los últimos 20 min—, «Sin datos recientes» —alguna área dejó de reportar—), «N de M áreas con datos» y una sola acción («Vincular equipo» / «Ver avance» / «Ver detalle»); botón principal **Nuevo equipo**; los revocados van plegados al final en «Revocados (N)». **Nuevo equipo** o una tarjeta abren el **asistente** (`?nuevo=1` o `?gateway=N` en la URL, así que recargar o volver no lo pierde): 1. *Rancho y áreas* — elige el rancho y marca sus áreas → «Crear y continuar» (crea el enlace, los nodos que falten y deja lista la configuración); 2. *Vincular equipo* — en la pantalla del equipo «Vincular equipo» y escribir aquí el código → «Aprobar código» (al aprobar muestra «Equipo vinculado» y pasa solo al paso 3); la referencia de activación queda como respaldo en «¿El equipo no muestra código?»; 3. *Asignar nodos* — cada área con «Esperando nodo» / «Recibiendo datos» y su última lectura, se actualiza solo cada 15 s y termina en «Listo» cuando todas reportan (el técnico asigna en la pantalla del equipo, *Pasos 3 y 4* → «Enviar asignaciones»). Solo el paso en curso está abierto; los hechos quedan en una línea con su resumen. `/admin/gateways/pair` sigue para aprobar/denegar un código suelto (`/pair` redirige allí). El **detalle** (`/admin/gateways/{id}`) muestra estado, áreas y última señal; IDs, versión de configuración e identidad física de los nodos quedan en «Datos para soporte» (plegado). También configura, **por cliente**, qué tarjetas ve ese cliente en su dashboard (`/admin/clientes/{id}/dashboard`).
- **Revocar enlace** (acción secundaria en «Más acciones» del detalle del equipo y enlace discreto al pie del asistente; no aparece en equipos ya revocados): pide confirmación y llama a `POST /api/v1/gateways/{id}/revoke`. El equipo deja de poder enviar datos y las lecturas ya recibidas se conservan; pasa a «Revocados» y el rancho puede enlazarse de nuevo (el paso 1 reutiliza el mismo enlace revocado). **Mover un equipo a otro rancho** (o reinstalarlo en el mismo): 1. en el panel, *Revocar enlace* del rancho actual; 2. en la pantalla del equipo, «Desvincular equipo»; 3. en *Equipos* → **Nuevo equipo** con el rancho destino y seguir los pasos 2 y 3 del asistente.
- Admin, supervisión: en el panel de cada área, **Ver como el cliente** abre `/admin/areas/:areaId/ver` (pestañas Ahora, Historial y Detalles del cliente, solo lectura). **Inicio** separa lo urgente (áreas sin comunicación y **equipos sin conexión**, según el heartbeat de `/gateways/{id}/status`) de lo que falta configurar (áreas sin lecturas todavía, sin nodo, sin ciclo, equipos por vincular); los conteos son por área, «lecturas hoy» usa el día local, y el directorio, el detalle del nodo y el del equipo se actualizan cada 30 s. Un ciclo que termina hoy sigue activo. El diálogo **Editar predio** captura o corrige la **ubicación de referencia** (`PUT /properties/{id}` con `latitude` y `longitude`, juntas; `null` en ambas la borra); el equipo la reporta al vincularse y la usan el mapa y el clima.
- Admin (páginas de gestión): cada página tiene un solo `h1`, su acción principal («Nuevo Cliente», «Nuevo Predio», «Nueva Área»…) y migas con nombres (Clientes → cliente → predio → áreas). Las altas y ediciones abren un diálogo con foco atrapado; borrar pide confirmar nombrando lo que se elimina («¿Eliminar el predio X?»). Número de serie e ID de un nodo van en «Datos para soporte» (plegado) y un dato que falta se muestra «Sin datos», nunca `0`.
- Cliente: ve estado simple del equipo ("Equipo conectado", "Equipo retrasado"…, siempre con icono y texto) junto a la frescura de datos, que aparece **una sola vez por área** (las tarjetas no la repiten); un dato que falta se muestra «Sin datos» (sin unidad), nunca `0`, e `irrigation.active` nulo no se muestra como «apagado».
- **Cómo se muestran los datos** (`frontend/src/app/utils/metricFormat.ts`, una sola tabla para todas las pantallas): humedad, flujo, temperaturas y viento con 1 decimal; ETO («mm/día»), conductividad y potencial hídrico con 2; litros, humedad relativa y radiación sin decimales. La frescura siempre lleva fecha y hora local: «Último dato dd/MM HH:mm · hace N min». «Sin lecturas todavía» (el área nunca reportó) es distinto de «Sin comunicación» (reportaba y dejó de hacerlo). Humedad, flujo y ETO se muestran siempre, aunque el sensor no los mande; las categorías Suelo/Riego/Ambiental también.
- **Mapa** (cliente y admin): un nodo sin GPS se dibuja en la ubicación del predio (`location_source` de `/nodes/geo`) y se lee «Ubicación del predio (aproximada)»; varios pines en el mismo punto se separan un poco para poder tocarlos. Mis predios y el detalle del predio muestran los últimos valores conocidos de cada área y su frescura.
- Tarjeta "Clima de referencia": pronóstico Open-Meteo para la **ubicación del predio** (API gratuita sin clave); si el predio aún no tiene ubicación, la tarjeta no se muestra. La fuente se lee «Open-Meteo» y el día de referencia en dd/MM/yyyy.
- **Gráficas**: el Historial, la gráfica de 24 h de *Ahora* y el resumen de *Mis predios* piden promedios por intervalo al servidor (`GET /readings/series`), así cubren todo el rango aunque el área mande una lectura cada 10 min o cada 2 s; la tabla de registros y la exportación siguen dando cada lectura.
- **Modo demostración en vivo** (`frontend/src/app/utils/liveDemo.ts`): `?vivo=1` en la URL lo enciende para esa pestaña y `?vivo=0` lo apaga. Encendido, *Ahora* y *Mis predios* se actualizan cada 2 s (en vez de 30 s) y *Ahora* agrega, además de la gráfica de 24 h, una sección «En vivo · últimos minutos» con humedad, flujo y ETO lectura por lectura (hora a segundos). Se usa con `simulator_fast.py --mode demo-live --interval 2`; sin el parámetro nada cambia.
- No se muestran secretos ni API keys de nodo.

## Qué queda fuera de este sistema (aún)

- IA, alertas activas, WhatsApp/email, n8n (código puede existir **dormido** detrás de flags; con el flag apagado la campana de alertas y el semáforo del dashboard se ocultan vía `GET /api/v1/settings/modules`; el menú ya no oculta las secciones *Alertas* y *Asistente*: las muestra con el aviso de «desactivada»). **La Fase 2 está bloqueada hasta nuevo aviso**: no se enciende ninguno de sus flags ni se arranca el perfil `phase2`; las excepciones vigentes aprobadas por el dueño son el NDVI de último punto (evento propio), la tarjeta de clima de referencia (`OPEN_METEO_ENABLED`, API gratuita, por predio) y el **rediseño de la presentación** de sus pantallas dentro del rediseño v2 (2026-11-05; solo interfaz, sin activar nada).
- NDVI histórico/polígonos.
- Interfaz móvil para QR/GPS.
- Comandos físicos hacia riego.
- PostgreSQL.

## Estado actual y pendientes (2026-11-05)

Foto de dónde estamos; se actualiza aquí mismo cuando cambia algo. Detalle del laboratorio y
credenciales en `test-data.md`; puertas de la integración en `integration/README.md`.

- **IoT_Sensors (cloud)**: el stack de laboratorio responde en Dokploy. MVP completo; Fase 2 dormida
  tras flags salvo las dos excepciones aprobadas (NDVI de último punto y clima de referencia).
  Contrato v2 en **revisión 4** (operación `location`), **aceptada el 2026-10-26** (commit `f336997`,
  digest `9e964fff…`; registro en `integration/README.md`).
  Laboratorio: admin, `alan2203mx@gmail.com` y `test@gmail.com` + catálogos, , sin ranchos (el 2026-11-13 se borró el rancho «nuevo» y se
  revocó su enlace 24 para repetir el flujo completo desde cero).
- **Agro (appliance)**: `main` en `6a95681` (tag `0.9.5`, producción, canal **stable**) y
  `integration/iot-v2` (canal **beta**) con `main` 0.9.5 unido y los PRs #22–#28 fusionados. La
  Raspberry de pruebas corre **beta `2.0.0-alpha.32`**, `mode: serial` leyendo un **radio virtual**
  (tramas reales de `H845D` renombradas a `RPL01`, cada 30–60 s para pruebas manuales; un nodo
  real manda cada 10 min), **sin vincular** (desvinculada el 2026-11-13). Su stable es el asset oficial 0.9.5. Datos reales
  conservados (`H845D`, `H4EBF`: 50 972 mediciones); ningún nodo físico transmite desde el 15 sep.
- **Pantalla *Instalación* del equipo** (Agro beta): Paso 1 dice «Sin vincular» / «Vinculada a la
  nube» y ofrece **Desvincular equipo** (local; conserva los datos). Paso 2 marca **«Este nodo no es
  compatible con la nube: hay que actualizar su programa.»** cuando su última trama no es el formato
  compacto (`"s1":…`), y Paso 3 no deja asignarlo: antes un nodo con firmware viejo quedaba
  «Confirmado» sin mandar nada a la nube.
- **Panel *Equipos*** (este repo): lista de tarjetas con estado (Falta vincular / Asignando nodos /
  Funcionando / Sin datos recientes), asistente de 3 pasos con un paso abierto a la vez y
  **Revocar enlace** en el detalle. Mover un equipo a otro rancho: Revocar enlace (panel) →
  Desvincular equipo (pantalla) → Nuevo equipo.
- **Integración con sensores reales**: verificada el 2026-10-26 con **tramas reales** del log de la
  Raspberry, reproducidas por el agente `alpha.25` instalado en la propia Raspberry (workspace
  aislado) contra el cloud: pairing por código → detección de `mesh-H845D` y `mesh-H4EBF` → dos
  áreas confirmadas → 30 lecturas `201` con los valores exactos de la trama → ubicación del
  predio → dashboard del cliente (última lectura, prioridades y clima). Antes, 9 346 tramas reales
  pasaron el esquema v2. Las tres correcciones de `alpha.25`: no enviar lecturas sin ningún valor
  (firmware viejo), usar el reloj del agente cuando la trama no trae hora, y calcular la humedad
  ECH-5 con la misma calibración que la pantalla.
- **Canales**: ida y vuelta `beta → stable → beta` verificada dos veces sin pérdida de datos. **Solo
  `beta` integra con IoT_Sensors**: `stable` (0.9.x) no tiene el carril v2, y la línea v2 no se
  fusiona a `main`. Desde `alpha.26` el botón "buscar actualizaciones" ya no ofrece releases de otro
  canal.
- **Flujo de producto completo sin nodo físico** (2026-10-26): con el radio virtual, el servicio
  real del agente, la pantalla *Instalación* del equipo, el panel admin y el dashboard del cliente:
  admin crea predio y área y, en *Equipos*, el enlace (nodo y configuración incluidos) → técnico vincula con el código → `mesh-RPL01`
  aparece detectado → se asigna a su área y la nube confirma → el cliente ve humedad, suelo,
  frescura, "Equipo conectado" y clima. Funciona de punta a punta. Los puntos de usabilidad de ese
  recorrido quedaron corregidos el mismo día: panel en 3 pasos con vocabulario "equipo" / "área de
  riego" (este repo) y pantalla *Instalación* clara en Agro `alpha.29` (PRs #22 y #23), verificada
  en el equipo.

**Pendientes / a pulir**

1. **Política vigente: `main` de Agro no se toca** hasta que se complete la **transferencia del repo
   Agro.io**. Decisión (2026-10-27): después de la transferencia, la línea v2 se fusiona a `main` y
   se publica por el camino normal de releases. Hasta entonces todo se desarrolla y se prueba en
   **beta** (`integration/iot-v2`, `2.0.0-alpha.N`).
2. **Firmware de nodos**: solo el payload compacto (`"s1":…`) llega a la nube; la pantalla ya avisa
   cuando un nodo no es compatible, pero hay que reflashearlo. Los nodos solo miden suelo: flujo y
   ETO llegan `null`.
3. **Endpoint público con HTTPS** para ranchos fuera de la red ITESM (hoy solo `10.32.81.230:3022`
   por HTTP).
4. **Unir `main` de Agro hacia v2** cada vez que `main` publique, hasta la fusión a `main` (la última
   unión, 0.9.5, se hizo el 2026-10-26 con el PR #24 de Agro).
5. Validar con **nodos reales encendidos** en campo (alcance de radio, energía, calibración, y que el
   stick USB actual `…0B3FA3` escuche la red de los nodos).
6. **Hora en campo: la Raspberry de pruebas no tiene pila de reloj.** Lo confirma el equipo: el reloj
   interno (`rpi-rtc`) marca `battery_voltage` ≈ 0 V y todos sus arranques comienzan con la misma
   hora fija (2026-07-27 14:44) hasta que el NTP corrige. Las tramas no traen hora; la pone la
   Raspberry. Sin internet al arrancar, el agente no deja que la hora retroceda
   (`PersistentTimekeeper`: usa la última hora válida guardada + 1 s por lectura), así que no se
   pierde ni se duplica nada y la cola v2 guarda las lecturas hasta que hay red, pero las lecturas de
   ese tramo quedan con hora equivocada (amontonadas justo después de la última hora conocida).
   Solución sin código: instalar la pila oficial del reloj de la Raspberry 5 en cada equipo de campo.
7. **Actualizaciones**: los `2.0.0-alpha.N` se instalan a mano. Se resuelve con la fusión a `main`
   (punto 1): las Raspberry de campo se actualizarán por el botón «buscar actualizaciones» con los
   releases normales.
8. **Guía de instalación en campo** (pospuesta por decisión del dueño, 2026-10-27): una página con
   pila del reloj, nodos compatibles, los 3 pasos y cómo saber que quedó bien.
   Nota sobre el punto 7: las actualizaciones de Agro son de **salida** (la Raspberry pregunta a
   `api.github.com` y descarga), no un webhook de entrada como el autodeploy de Dokploy, así que
   funcionan desde la red ITESM o desde un rancho con internet (verificado: la Pi de pruebas llega a
   `api.github.com`). El repo Agro.io es **privado**: hoy cada equipo necesita un token de lectura en
   `/etc/agroio/github-release.env` (`AGROIO_GITHUB_TOKEN`; sin él GitHub responde 404). Un token por
   equipo expone el código si un equipo se pierde, caduca (≤ 1 año) en silencio y obliga a tocar cada
   Raspberry para rotarlo.
   **Decisión (2026-10-27, opción A): repo público solo de versiones.** Al hacer la transferencia y la
   fusión a `main`: (1) crear en la cuenta nueva un repo público `Agro.io-releases` sin código, solo
   con los releases y sus paquetes `agroio-rpi-arm64-<versión>.tar.gz`; (2) el flujo de publicación
   de Agro sube cada release ahí (el código sigue privado); (3) apuntar el updater a ese repo
   (`DefaultRemote` en `GitHubReleaseUpdateService.cs`; `AGROIO_GITHUB_REPOSITORY` ya permite
   cambiarlo por equipo); (4) quitar el token de `/etc/agroio/github-release.env` en los equipos
   existentes; (5) verificar en la Pi de pruebas que «buscar actualizaciones» encuentra la versión
   sin token. Consultarlo antes con el equipo de Agro, porque cambia dónde publican.
   La opción A resuelve **el acceso** (sin token). Para que las actualizaciones en campo queden
   completas faltan además: (a) la **fusión de v2 a `main`** tras la transferencia, para que el canal
   normal ya traiga la integración; (b) **nadie las dispara**: no hay revisión automática, alguien
   tiene que tocar «buscar actualizaciones» en la pantalla de cada equipo (el *update gate* del
   contrato v2 solo registra autorización/confirmación, no descarga ni instala); decidir entre
   revisión automática periódica o un aviso al técnico; (c) **el panel no sabe qué versión corre cada
   equipo**: la versión del agente solo se ve al aprobar el código de vinculación, no después.
9. **Mapeo NDVI por nodo** (hoy se configura a mano); **`http_sync` al backend del cliente** (hoy
   apagado).

## Dónde leer más

| Tema | Dónde |
|---|---|
| Cable HTTP exacto | `contracts/edge-cloud/v2/README.md` |
| Corte / rollback | `docs/integration/gateway-v2-cutover-runbook.md` |
| API de usuarios | `docs/api.md` |
| Tablas | `docs/data-model.md` |
| Integración con Agro: contrato, gates y entorno de desarrollo | `docs/integration/README.md` |
| Credenciales y datos de la demo | `docs/test-data.md` |
| Agro edge: código de la línea v2, despliegue y visor | repo Agro.io, rama `integration/iot-v2` (ver `docs/integration/v2-release-line.md` allí) |
