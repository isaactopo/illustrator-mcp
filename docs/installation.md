# Instalación para usuarios

Cada ordenador necesita su propia instalación de Adobe Illustrator y de este MCP. Los documentos y las rutas pertenecen al ordenador que ejecuta Illustrator.

## Instalar en otro ordenador

1. Instala Node.js 22 o posterior desde https://nodejs.org si todavía no está instalado.
2. Clona o descarga este repositorio en una carpeta que vayas a conservar. Evita moverla después de instalarlo.
3. En macOS, abre `Install on Mac.command`. En Windows, abre `Install on Windows.cmd`.
4. El instalador descarga las dependencias fijadas y configura Claude Desktop, Claude Code y OpenCode. Detecta la versión más reciente de Illustrator en macOS. Guarda copias de seguridad de las configuraciones que modifica y conserva los demás servidores.
5. Reinicia Claude Desktop y abre una sesión nueva de Claude Code u OpenCode.

La alternativa desde una terminal es:

```sh
npm ci --ignore-scripts
npm run setup
npm run doctor
```

Para escoger una versión concreta en macOS:

```sh
ILLUSTRATOR_APP='/Applications/Adobe Illustrator 2027/Adobe Illustrator.app' npm run setup
```

Windows utiliza `Illustrator.Application` a través de COM. La versión de Windows incluye el puente y el instalador; su ejecución real requiere validación en un equipo Windows.

macOS puede pedir que la aplicación que lanza el MCP tenga permiso para automatizar Illustrator. Es un permiso del sistema, no una pregunta que el MCP deba mostrar en cada uso.

## Claude y OpenCode

Se conectan directamente al proceso local mediante stdio. No necesitan túnel, cuenta de Cloudflare ni contraseña del servidor.

Prueba: «Comprueba la conexión con Illustrator y dime qué documentos tengo abiertos».

Diagnósticos disponibles:

```sh
claude mcp get illustrator
opencode mcp list
```

El instalador activa automáticamente la entrada de OpenCode 2.3. Si necesitas hacerlo manualmente tras una actualización o una configuración anterior:

```sh
opencode api post '/api/experimental/mcp/illustrator/connect?location[directory]=/RUTA/ABSOLUTA/Illustrator'
```

Sustituye la ruta por la carpeta instalada; los espacios y caracteres especiales deben codificarse para una URL. El MCP se ha conectado correctamente por esta ruta. Para el uso habitual, basta con abrir el proyecto después de instalarlo.

## ChatGPT

ChatGPT debe poder alcanzar el MCP mediante HTTPS o un túnel MCP compatible de OpenAI. Cada ordenador tiene su propio punto de conexión y su propia autorización; no se comparten contraseñas entre usuarios.

### Primera conexión con un túnel temporal

Con `cloudflared` instalado desde Cloudflare, abre `Start ChatGPT on Mac.command` o `Start ChatGPT on Windows.cmd`. Desde una terminal:

```sh
npm run start:remote
```

Este comando crea un túnel temporal de Cloudflare hacia el servidor local. Crea una contraseña privada en `.remote/owner-password` si todavía no existe. No imprime esa contraseña. Comprueba que el servicio es accesible, que rechaza llamadas MCP sin autenticar y que publica los metadatos de OAuth correctos.

El comando espera a que se publique el dominio y muestra la dirección HTTPS que debes registrar en ChatGPT con autenticación OAuth y registro dinámico de cliente (DCR). Durante la conexión, abre el archivo de contraseña en tu ordenador y úsala en la página de autorización del servidor. No la pegues en el chat.

Mantén el proceso en marcha mientras lo usas. Control+C detiene el servidor y el túnel. El enlace deja de funcionar al detener el túnel y cambia al iniciarlo de nuevo. Es una conexión para pruebas, sin garantía de continuidad.

### Uso habitual

Configura un túnel de Cloudflare con nombre y dominio fijo, o un Secure MCP Tunnel de OpenAI. El punto de conexión estable evita tener que cambiar la dirección de la aplicación en ChatGPT. Es necesario completar la configuración de ese dominio o túnel con la cuenta de su propietario.

Para un dominio HTTPS que ya reenvíe al puerto local 3040:

1. Copia `.env.example` a `.env` y rellena la dirección y una contraseña privada de al menos 32 caracteres.
2. Ejecuta `node --env-file=.env src/cli.js --http`.
3. Registra la dirección `/mcp` en ChatGPT y completa OAuth una vez por cliente.

El servidor guarda los clientes y las autorizaciones en `.remote/oauth.json`, con permisos de lectura y escritura para el propietario en macOS. Los tokens se guardan como hashes. El archivo debe conservarse entre reinicios y quedar fuera de cualquier paquete compartido. La contraseña del servidor debe mantenerse privada.

Con el mismo punto de conexión y el mismo archivo de estado, reiniciar el servidor conserva las autorizaciones. Los tokens de acceso duran una hora y se renuevan con un token de renovación que rota y dura siete días. Si pasa ese plazo sin renovación, revocas el acceso o cambia el punto de conexión, será necesario volver a conectar.

La aprobación de Codex para abrir un túnel es una comprobación de seguridad de la herramienta que hace la instalación. No forma parte de las llamadas normales al MCP. Un servicio autorizado y configurado para arrancar con el sistema no necesita preguntarlo en cada uso.

## Reinstalar, actualizar o mover la carpeta

Ejecuta de nuevo el instalador desde la ubicación definitiva. Actualiza únicamente la entrada `illustrator`, conserva las demás opciones y guarda una copia de seguridad de los archivos modificados. Reinicia los clientes para que carguen el código actualizado.

No compartas `.remote`, `.env` ni los resultados de las pruebas; `.gitignore` ya los excluye. Cada usuario genera sus propias credenciales al activar la conexión remota.

## Alcance

Un cliente autorizado puede ejecutar scripts con la autoridad de Illustrator y acceder a sus archivos locales. Usa únicamente clientes de confianza. Los errores pueden dejar cambios parciales; el MCP no garantiza una transacción ni una reversión automática.

Tras una ejecución incierta, el MCP conserva un bloqueo de recuperación. Revisa Illustrator y pide al asistente que use `illustrator_recover`: comprueba que la operación anterior ha terminado, dice si llegó a completarse y retira el bloqueo. Si Illustrator se bloquea, guarda cualquier trabajo que puedas recuperar antes de reiniciarlo.

Referencias: [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), [OpenCode MCP](https://opencode.ai/docs/mcp-servers).
