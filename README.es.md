# Tamarindo

**Trabaja con foco. Cierra a tiempo.**

[Full version in English](README.md)

Tamarindo es un compañero de escritorio que te ayuda a enfocarte y te dice cuándo parar. Guarda tus notas, tareas, pomodoros y jornadas en tu computador, y tu IA también puede usarlo por MCP.

El personaje es un tití cabeciblanco, un mono en peligro crítico que solo vive en el norte de Colombia. [Proyecto Tití](https://www.proyectotiti.com) trabaja para proteger a los de verdad.

## Instalar

Descarga el archivo de tu sistema en [Releases](https://github.com/roman-vue/tamarindo/releases).

| Sistema | Archivo | Estado |
| --- | --- | --- |
| Linux (x64) | `.AppImage` | Probado en Manjaro con X11 |
| Windows (x64) | `.exe` | **Sin probar** |
| macOS (Apple Silicon) | `.dmg` | **Sin probar** |

Los paquetes no están firmados: Windows y macOS mostrarán un aviso o bloquearán la app. Compara antes el archivo con `SHA256SUMS`. En Linux, dale permiso con `chmod +x` y ábrelo.

## Conectar una IA

En el panel, abre *Ajustes > Conectar IA*. Claude Code se conecta con un clic; OpenCode y Codex, con pasos para copiar. **En Windows todavía no funciona.**

## Privacidad

Todo se queda en tu computador, sin cuentas ni telemetría. Pero si conectas una IA en la nube, las notas y tareas que ella lea salen de tu computador. No guardes ahí claves ni datos confidenciales.

## Desarrollo

Necesitas Node.js 24 o más nuevo.

```bash
npm ci
npx install-electron   # npm ci no descarga el binario de Electron
npm run desktop
```

El código, los tests y el pixel art se hicieron con agentes de IA, sobre todo Claude Code. Una persona decidió qué construir, puso las reglas, revisó el trabajo y usó la app.

## Contribuir

¿Encontraste un error o tienes una idea? Abre un [issue](https://github.com/roman-vue/tamarindo/issues). Los pull requests son bienvenidos.

Los issues son públicos: no pegues tokens ni notas privadas, y revisa tus logs y capturas antes de compartirlos.

## Licencia

[MIT](LICENSE), para el código y el pixel art.
