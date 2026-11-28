# Datos de Prueba (verificado 2026-11-28)

El sistema parte de una base limpia (2026-10-10). Hoy hay dos ranchos: «predioprueba» (cliente Test, creado para la prueba con la
Raspberry) y «Rancho Demo» (Agricola del Norte, datos simulados para demos).

## 👥 Usuarios

### Administrador
- **Login:** `admin@sensores.com`
- **Password:** `admin123`

### Clientes (usuarios finales)
- **Login:** `alan2203mx@gmail.com` · **Password:** `123` — empresa "Agricola del Norte", predio **Rancho Demo** (ver abajo).
- **Login:** `test@gmail.com` · **Password:** `123` — empresa "Test", predio 24 **predioprueba** con el área 53 «areaprueba1» (nodo 51) y el equipo 25, que la Raspberry dejó de usar al desvincularse el 2026-11-13 15:51 (hora local).

## 🎬 Demo con datos simulados (2026-11-28)

- Predio 25 **Rancho Demo** (Delicias, Chihuahua; ubicación de referencia 28.1931, -105.4717) con las áreas 54 «Nogal Norte», 55 «Alfalfa Sur» y 56 «Chile Oriente», cada una con un ciclo activo desde 45 días antes. Sus nodos lógicos son 52, 53 y 54, y el equipo es la gateway 26, creada con `scripts/dev_gateway.py`.
- Tiene 30 días de historial cada 10 min (relleno con `simulator/simulator_fast.py --backfill 30`). Desde el 2026-11-28 el simulador manda una lectura por área **cada 2 s** en modo `demo-live` (ciclos de riego de ~5 min: riega bajo 45 % de humedad y para sobre 62 %). Eso son ~130 000 lecturas al día: apagarlo al terminar la demo. Para verlo en vivo, abrir cualquier pantalla con `?vivo=1` (p. ej. `/cliente/area/54?vivo=1`): Ahora y Mis predios se actualizan cada 2 s y Ahora grafica humedad, flujo y ETO de los últimos minutos; `?vivo=0` vuelve al modo normal. Corre en el servidor, fuera de Docker; su bitácora está en `~/demo-sim.log` y la credencial en `~/.demo_gw.env` (permisos 600, no se versiona).
- Junto al simulador corre un ciclo de `curl` que manda el heartbeat del equipo 26 cada 60 s (`POST /gateways/me/heartbeat`), para que el panel lo muestre «Equipo conectado». Se lanza con `setsid nohup bash -c 'while :; do curl -s -o /dev/null -X POST -H "X-API-Key: $SIM_GATEWAY_KEY" http://10.32.81.230:3022/api/v1/gateways/me/heartbeat; sleep 60; done' &` (con `~/.demo_gw.env` cargado) y se detiene con `pkill -f gateways/me/heartbeat`.
- Para pararlo: `pkill -f simulator_fast.py` y `pkill -f gateways/me/heartbeat`. Para reanudar solo el envío en vivo: `set -a; . ~/.demo_gw.env; set +a; cd simulator && setsid nohup python3 -u simulator_fast.py --gateway-key "$SIM_GATEWAY_KEY" --logical-node-id 52 --logical-node-id 53 --logical-node-id 54 --base-url http://10.32.81.230:3022/api/v1 --mode demo-live --interval 2 > ~/demo-sim.log 2>&1 &`. Ninguno de los dos sobrevive a un reinicio del servidor.
- Para retirarlo: parar ambos procesos, *Revocar enlace* del equipo 26 y borrar el predio 25.

## 🗄️ Qué conserva la base del cloud

- Catálogos administrables: `tipos_cultivo` (**Nogal, Alfalfa, Manzana, Maíz, Chile, Algodón**) y `perfiles_hardware` (3 perfiles).
- Nada más activo: se borraron clientes, predios, áreas, nodos, lecturas, gateways, ranuras, vínculos,
  configuraciones publicadas, referencias de activación, sesiones de emparejamiento, snapshots NDVI,
  preferencias y tokens.
- Residuo del E2E con tramas reales del 2026-10-26 (no visible en ninguna pantalla): la **gateway 20
  revocada** y el predio 19 "E2E tramas reales (temporal)" con sus áreas 47/48 y nodos 45/46
  **eliminados** (borrado lógico), que conservan 30 lecturas de `H845D` en la base.

## 🍓 Raspberry de pruebas (`10.32.90.229`, `agroio@`)

- Corre el **canal beta** de Agro (**`2.0.0-alpha.32`**, `integration/iot-v2` con `main` 0.9.5 unido y PRs #22–#28), **sin vincular** (desvinculada el 2026-11-13 con el comando local `unlink`; datos locales intactos); radio virtual `RPL01` cada 60 s. Respaldo previo al reinicio de identidad del 2026-10-26 en `~/backups/app-before-reset-20261026_164524.db`. En *Instalación* aparece también `mesh-LEG01`, un nodo sintético de formato viejo inyectado el 2026-10-27 para ver el aviso «no compatible»; ya no transmite. Lee un **radio virtual** (`/opt/agroio/data/vradio`, herramienta `ops/dev/virtual-radio/vradio.py` de Agro) que reproduce tramas reales de `H845D` renombradas a `RPL01`, **una cada 60 s** para pruebas manuales (un nodo real manda cada 10 min); corre a mano, así que un reinicio lo detiene y el agente vuelve al stick USB. Para detenerlo antes: `pkill -f "^python3 vradio.py"` y `sudo -n /opt/agroio/current/ops/scripts/agroio-config.sh --set-serial-port /dev/serial/by-id/usb-Arduino_CatWan_USBStick2040_613863E6330B3FA3-if00` + `agroio-service-control.sh --restart-edge`. Para volver a estable: `sudo /opt/agroio/channel/agroio-channel.sh --switch stable` (instala el paquete local `0.9.5`; en estable la gateway se calla).
- **Canales stable/beta**: el equipo puede cambiar de release en un comando
  (`sudo /opt/agroio/channel/agroio-channel.sh --switch beta|stable`). Cambiar de canal guarda y
  aplica la configuración de cada uno (perfiles en `/etc/agroio/profiles/`) y enciende/apaga el visor
  noVNC: en estable queda apagado (interfaz más ligera) y en beta encendido — **hoy está encendido**. Detalles en el repo
  Agro.io, rama `integration/iot-v2`: `docs/integration/release-channels.md`. Hay paquetes de ambos
  canales en `/opt/agroio/packages/`.
- `demo_nodes: 0`: aunque se cambie a `mode: demo`, no fabrica datos. Hoy el agente está en `mode: serial` leyendo el radio virtual; el nodo `RPL01` quedó registrado localmente como no autorizado y sin mediciones, así que el histórico real no se toca.
- **Se conserva el histórico del sensor real**: equipos `H4EBF` y `H845D` (puerto `/dev/serial/by-id/usb-Arduino_CatWan_USBStick2040_613863E6332233A3-if00`) con **50 972 mediciones** (8 jul → 15 sep 2026), **8 497 lecturas crudas** y **16 512 alertas**. Los 4 nodos demo (`DEMO01..04`) y sus datos se eliminaron. `demo-node-01` sigue como fila inactiva; `C0` se escuchó el 20 oct pero no está habilitado (`is_allowed=0`) y no tiene lecturas.
- Configuración (`/etc/agroio/agent.json`): umbrales (humedad < 20, temperatura > 35), `cloud_lane: v2`, `http_sync` **apagado** y `serial.port` apuntando al radio virtual (`/opt/agroio/data/vradio`). Respaldos automáticos de config en `/etc/agroio/backups/` (el previo a este cambio: `agent.20261026_090539.json`).
- **Modo del agente**: hoy `serial` (lee el radio y los nodos reales). Se cambia desde la pantalla
  (*Ajustes → "Configuración real del agente" → Modo*) o con
  `sudo -n /opt/agroio/current/ops/scripts/agroio-config.sh --set-mode serial|demo`.
- Unidades de laboratorio: `agroio-ui-webviewer` está **habilitada y activa** (visor noVNC);
  `agroio-telemetry-receiver` queda en disco pero **deshabilitada**. El receptor del laboratorio que
  sí corre es el contenedor `agro-telemetry` del servidor, no esa unidad.

## 🧪 Laboratorio (servidor)

- **Simulador de demo**: el contenedor `iot-demo-simulator` está **detenido** (no se eliminó). `docker start iot-demo-simulator` lo reanuda y `docker stop iot-demo-simulator` lo pausa; alimenta un predio del cloud con lecturas simuladas.
- **Receptor de referencia** para `http_sync`: contenedor `agro-telemetry` en `http://10.32.81.230:8090/` (sigue corriendo).
- **Recargar datos de prueba completos** (jerarquía, lecturas y umbrales): `app.db.seed` y `app.db.demo_seed run-all` (ver [`operations.md`](operations.md)). Recrea `admin@sensores.com`, `alan2203mx@gmail.com` y `jlopez@test.com` con los predios demo y las estructuras del socio formador (`Granja Hogar`, `Campus Reforestado`).

## 🧷 Guion corto para probar desde cero

1. Entra como admin → *Clientes* → **Nuevo Cliente** → sus predios → **Nuevo Predio** → sus áreas → **Nueva Área**. No hace falta registrar nodos: el enlace los crea.
2. *Red → Equipos* → **Nuevo equipo** → paso *Rancho y áreas*: elige el rancho y marca sus áreas de riego → **Crear y continuar** (crea el nodo de cada área que no lo tenga, restaura el que se haya eliminado y deja lista la configuración).
3. En la pantalla del equipo: *Instalación → Paso 1 · Vincular el equipo con la nube* → **Vincular equipo** → copia el código (`XXXX-XXXX`) → en el panel, paso *Vincular equipo*: escribe el código → **Buscar código** → confirma → **Aprobar código**. El asistente muestra «Equipo vinculado» y pasa solo a *Asignar nodos*.
4. En la pantalla: *Paso 2 · Nodos que están transmitiendo* → *Paso 3 · Elegir el área de cada nodo* → *Paso 4 · Enviar y confirmar* → **Enviar asignaciones**.
5. Verifica: paso *Asignar nodos* (cada área pasa de «Esperando nodo» a «Recibiendo datos», se actualiza solo y termina en «Listo»); en la lista, la tarjeta dice «Funcionando»; como el cliente, *Mis predios* → el área → pestaña *Ahora* con humedad, flujo, ETO, frescura y "Equipo conectado".
6. Para repetir la prueba o mover el equipo a otro rancho: en *Red → Equipos* abre la tarjeta (*Ver detalle*) → *Más acciones* → **Revocar enlace** y confirma; en la pantalla del equipo toca **Desvincular equipo**; luego **Nuevo equipo** (el mismo rancho ya se puede elegir otra vez). Las lecturas recibidas se conservan.

## 🧾 Respaldos de la limpieza (2026-10-10 21:44 UTC)

- Cloud: `~/backups/cloud-sensores_riego-20261010_214434.sql`
- Raspberry: `~/backups/rpi-app-20261010_214434.db` (base local completa) y `~/backups/rpi-agent-20261010_214434.json` (configuración)
