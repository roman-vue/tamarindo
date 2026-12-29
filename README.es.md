# Tamarindo

**Trabaja con foco. Cierra a tiempo.**

[English](README.md) | [Español](README.es.md)

[![Tests](https://github.com/roman-vue/tamarindo/actions/workflows/ci.yml/badge.svg)](https://github.com/roman-vue/tamarindo/actions/workflows/ci.yml)

![Tamarindo empieza un foco, toma café en el descanso y muestra una nota que Claude Code guardó por MCP](docs/demo.gif)

## Qué es

Tamarindo es un compañero de escritorio que te ayuda a concentrarte y te dice cuándo parar. Guarda tus notas, tareas, pomodoros y horas de trabajo en un solo lugar: tu computador. Tu asistente de IA también puede usarlo, por MCP.

Cuando trabajas con IA es fácil perder la noción del tiempo y terminar tarde en la noche, sin que quede registro de esas horas. Tamarindo se acuerda de lo que hiciste y te baja el ritmo.

El personaje es un tití cabeciblanco, un mono que solo vive en el norte de Colombia. Está en peligro crítico de extinción, en parte por el tráfico ilegal de fauna. Por eso Tamarindo es un compañero y no un animal para tener en casa. [Proyecto Tití](https://www.proyectotiti.com) trabaja para proteger a los de verdad.

## Funciones

- **Pomodoro:** empieza con un clic, suelto o en rutinas con rondas y descansos.
- **Tareas y notas:** una tarea es algo que haces; una nota, algo que quieres recordar.
- **Jornada (opcional, apagada por defecto):** cuenta tus horas extra según tu propio horario y separa las de actualizaciones programadas.
- **Historial:** revisa cada semana, corrige una jornada y exporta a CSV. Conserva 8 semanas por defecto y pregunta antes de borrar algo por primera vez.
- **Un compañero que reacciona:** seis aspectos, un saludo y una pequeña fiesta cuando completas una rutina. En reposo no se anima.
- **IA por MCP:** tu asistente puede guardar y buscar notas, usar el pomodoro y leer tu día.
- **Español e inglés:** usa el idioma de tu sistema o el que elijas en Ajustes.

## Instalar

Descarga el archivo para tu sistema desde [Releases](https://github.com/roman-vue/tamarindo/releases).

| Sistema | Archivo | Estado |
| --- | --- | --- |
| Linux (x64) | `.AppImage` | Probado en Manjaro con X11 |
| Windows (x64) | `.exe` | Probado en Windows 10 durante un día de trabajo |
| macOS (Apple Silicon) | `.dmg` | **Beta:** busco quien la pruebe |

En macOS los tests automáticos pasan, pero nadie ha usado la app ahí todavía. Si la pruebas, [cuéntame cómo te fue](https://github.com/roman-vue/tamarindo/issues).

**Los paquetes no están firmados**, así que Windows y macOS te van a mostrar una advertencia o a bloquear la app. Primero verifica el archivo. Descarga `SHA256SUMS` en la misma carpeta:

```bash
sha256sum --check --ignore-missing SHA256SUMS       # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS   # macOS
```

En Windows, compara el resultado de `Get-FileHash <archivo>` en PowerShell con la línea de `SHA256SUMS`.

Después:

- **Linux:** clic derecho en el archivo, abre *Propiedades > Permisos* y permite que se ejecute como un programa. Luego, doble clic. En la terminal: `chmod +x tamarindo-*.AppImage`.
- **Windows:** en la advertencia de SmartScreen, elige *Más información* y *Ejecutar de todas formas*.
- **macOS:** intenta abrirla una vez. Luego ve a *Configuración del Sistema > Privacidad y seguridad* y elige *Abrir de todos modos*.

## Conectar una IA

Abre el panel y ve a *Ajustes > Conectar IA*. Tamarindo tiene que estar abierto mientras la IA lo usa.

- **Claude Code:** un clic. Tamarindo te muestra los comandos exactos y espera tu sí.
- **OpenCode y Codex:** pasos para copiar.

> Conectar una IA **todavía no funciona en Windows**: los comandos y los pasos son para Linux y macOS.

| Herramienta | Qué hace |
| --- | --- |
| `create_note` | Guarda una nota |
| `search_notes` | Busca en tus notas por texto |
| `start_pomodoro` | Inicia un pomodoro o una rutina |
| `finish_pomodoro` | Termina el foco actual |
| `current_state` | Lee el pomodoro, la jornada y el ánimo |
| `day_summary` | Lee tu día, para que la IA pueda escribir sobre él |
| `overtime_report` | Lee las horas extra entre dos fechas. Solo con la jornada encendida |

Por MCP, la IA no puede editar, archivar ni restaurar notas, marcar ni borrar tareas, cambiar tu jornada o tu historial, ni tocar ningún ajuste.

## Arquitectura

```text
Ventana (Electron) ──HTTP──┐
                           ├─► Servidor local ─► Reglas ─► SQLite
IA (Claude Code…) ───MCP───┘     127.0.0.1
```

| Carpeta | Qué hay ahí |
| --- | --- |
| `src/core` | Las reglas. Sin Electron, HTTP ni MCP |
| `src/db` | El esquema y los repositorios |
| `src/server` | La API HTTP y `/mcp`, ambas sobre las mismas reglas |
| `src/desktop` | La ventana, el panel, la bandeja y el personaje |

Los detalles están en [docs/design.md](docs/design.md) (en inglés).

## Decisiones principales y sus razones

- **Un servidor local con varios clientes.** La ventana y la IA usan las mismas reglas, así que ninguna se escribe dos veces.
- **Un solo proceso abre la base de datos.** Nadie se pelea por los bloqueos y cada cambio se puede avisar.
- **Express y no NestJS.** En una prueba pequeña con 18 rutas, Express gastó unos 40 MB menos de memoria y arrancó más rápido. Esta app está abierta todo el día, y sus reglas no dependen del framework.
- **El SQLite que trae Node.** No hay que compilar un módulo nativo para cada sistema.
- **Otro token para la IA.** Solo abre `/mcp`, así que con él la IA no puede usar el resto de la API.
- **Las horas extra y el ánimo se calculan, nunca se guardan.** Así no pueden contradecir los datos.
- **Una copia antes de actualizar la base de datos.** Si la copia falla, la actualización no arranca.
- **Tamarindo nunca edita la configuración de un programa de IA.** Solo ejecuta el comando oficial, sin shell y después de tu sí.

## Privacidad y seguridad

- Todo se queda en tu computador: sin cuentas, sin telemetría y sin nube.
- El servidor solo escucha en `127.0.0.1`, pide un token aleatorio y revisa `Host` y `Origin`, así que una página web no puede usarlo.
- No registra lo que tecleas ni toma capturas de pantalla. En los logs nunca quedan el texto de tus notas ni el token.
- **Una IA en la nube recibe lo que lee.** Si conectas una, las notas y tareas que pida salen de tu computador. No guardes ahí contraseñas ni datos confidenciales.
- Una IA con acceso a tu terminal corre con tu usuario y podría leer tus archivos. Tamarindo solo controla lo que pasa por MCP.
- Los datos no están cifrados. En Linux y macOS, solo tu usuario puede leer los archivos.

## Rendimiento

Medido con el AppImage, en un computador con Intel Core i5-1135G7. La base grande tiene 10.000 notas, 5.000 tareas, 5.000 pomodoros y dos años de jornadas.

| Medida | Base vacía | Base grande |
| --- | --- | --- |
| Abrir el panel (mediana) | 139 ms | 169 ms |
| Buscar en las notas, casi todas coinciden (mediana) | 13 ms | 82 ms |
| CPU en reposo | 0,09 % | 0,09 % |
| Memoria en reposo | 275 MB | 273 MB |

Todos los números, los peores casos y cómo repetir las mediciones están en [docs/performance.md](docs/performance.md) (en inglés).

## Límites conocidos

- La versión de macOS es una beta. En Windows se usaron el pomodoro, las tareas y las notas un día completo, pero no la jornada. Los paquetes no están firmados.
- Conectar una IA todavía no funciona en Windows.
- No hay paquete para Macs con Intel ni actualizaciones automáticas.
- Con miles de notas, una búsqueda que coincide con casi todas puede tardar un poco más de 100 ms.
- Los campos de fecha y el diálogo para elegir carpeta usan el idioma del sistema, no el de Ajustes.
- Solo se guarda el horario actual: si lo cambias, las horas extra de los días pasados se vuelven a calcular.
- Las copias que se hacen antes de una actualización pueden conservar historial que ya borraste. Ajustes muestra en qué carpeta están.

## Desarrollo

Necesitas Node.js 24 o más nuevo.

```bash
npm ci
npx install-electron   # npm ci no descarga el binario de Electron
npm run desktop        # la app, con datos de desarrollo
```

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Solo el servidor, en el puerto 4781. No lo corras a la vez que `npm run desktop` |
| `npm test` | Todos los tests, con bases de datos temporales |
| `npm run typecheck` | Revisa los tipos |
| `npm run package:linux` | Crea el AppImage en `dist/package/` |

En desarrollo se usan otra carpeta y otro puerto, nunca tus datos reales.

## Hecho con agentes de IA

El código, los tests y el pixel art se hicieron con agentes de IA para programar, sobre todo Claude Code. Yo decidí qué construir, puse las reglas, revisé los planes y los resultados, y probé la app. Las reglas que siguen los agentes están en [CLAUDE.md](CLAUDE.md).

## Contribuir

¿Encontraste un error o tienes una idea? Abre un [issue](https://github.com/roman-vue/tamarindo/issues). Los pull requests son bienvenidos.

Los issues son públicos: no pegues tokens ni notas privadas, y revisa tus logs y capturas antes de compartirlos.

## Licencia

[MIT](LICENSE), para el código y el pixel art. El ícono de GitHub viene de [Octicons](https://github.com/primer/octicons) (MIT, © GitHub Inc.) y es una marca registrada de GitHub.
