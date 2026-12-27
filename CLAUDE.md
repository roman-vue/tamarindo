# Tamarindo

Compañero de escritorio local: notas, pomodoro y registro de jornada. Un servidor local con varios clientes: la ventana de Electron y cualquier IA por MCP.

- Este repo es el proyecto **Tamarindo**, aunque la carpeta sea un worktree con otra ruta.
- Plan completo: `docs/plan.md`. Lee la sección de tu tarea antes de proponer cambios. Si algo contradice el plan, pregunta.

## Stack
- TypeScript estricto, Node.js, Express, SQLite, Vitest, SDK oficial de MCP, Electron.
- Framework HTTP: Express. Usa menos memoria, arranca más rápido y las reglas ya viven en `src/core`.

## Arquitectura
- `src/core`: reglas de negocio. No importa Electron, ni HTTP, ni MCP.
- `src/db`: esquema y repositorios. Solo el servidor abre la base de datos.
- `src/server`: API y `/mcp`. Los dos llaman a los servicios de `core`; no repiten reglas.
- `src/desktop`: ventana y personaje. Lee y cambia datos solo por HTTP; `onChange` del servidor solo le avisa qué cambió.

## Reglas que no se rompen
- Fechas guardadas en UTC. El día de una jornada se decide con la hora local (America/Bogota en los tests).
- Horas extra y ánimo se calculan; no se guardan.
- Máximo un pomodoro y una jornada activos a la vez.
- El servidor escucha solo en `127.0.0.1`, exige token y valida `Host` y `Origin`.
- La IA no puede editar, marcar como hechas, archivar ni restaurar notas, ni cambiar la jornada. Tampoco marcar, editar ni borrar tareas. Tampoco corregir, borrar o exportar el historial, ni cambiar cuánto se conserva. Tampoco conectar o desconectar programas, ni cambiar el token.
- La configuración de otros programas de IA nunca se edita a mano: solo con su comando oficial, sin shell y después de un "sí". En los tests, siempre con configuración temporal.
- El historial antiguo solo se borra después de un "sí" a lo que se mostró. Nunca notas, tareas pendientes, rutinas ni nada activo.
- Antes de actualizar una base existente se guarda una copia. Si la copia falla, no se actualiza.
- No registrar teclas ni capturas. No escribir en los logs el contenido de las notas ni el token.
- En los textos es "compañero", nunca "mascota".

## Idioma
- Código, comentarios y nombres de tests en inglés.

## Tests
- Cada regla de negocio lleva su test. Los casos de horas extra están en `docs/plan.md`.
- Un bug se arregla empezando por un test que falle.
- No cambies un test solo para que pase.
- Usa una base de datos temporal, nunca la real.

## Comandos
- `npm ci`: instala las dependencias, pero no el binario de Electron.
- `npx install-electron`: descarga ese binario. Hace falta una vez después de `npm ci`, antes de `npm run desktop`.
- `npm run dev`: servidor local con datos de desarrollo, nunca los reales, en el puerto 4781; se reinicia al cambiar el código.
- `npm run desktop`: compila y abre la ventana en desarrollo. Levanta su propio servidor en el 4781, así que no corre a la vez que `npm run dev`.
- `npm run package:linux`: genera el AppImage en `dist/package/`. Usa los datos reales y el puerto 4780.
- `npm run test:watch`: tests en modo watch.
- `npm test`: todos los tests, una vez.
- `npm run typecheck`: revisa los tipos.

## Alcance
Solo la v1 del plan. Las ideas nuevas van a "Después"; no se programan.
