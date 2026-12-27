# Tamarindo

## Rendimiento

Medido con el AppImage y datos temporales. Cada celda es la mediana y, entre paréntesis, el peor caso.

- **Equipo:** Intel Core i5-1135G7 (8 hilos), 11 GB de memoria, Linux 6.18 (Manjaro), Electron 45.8.2. Diciembre de 2026.
- **Base grande:** 10.000 notas, 5.000 tareas, 5.000 pomodoros y dos años de jornadas.

| Medida | Base vacía | Base grande |
| --- | --- | --- |
| Abrir la app | 2026 ms (2195 ms) | 1468 ms (1490 ms) |
| Abrir el panel | 139 ms (258 ms) | 169 ms (292 ms) |
| Buscar en las notas, casi todas coinciden | 13 ms (31 ms) | 82 ms (110 ms) |
| Buscar en las notas, pocas coinciden | 13 ms (15 ms) | 47 ms (63 ms) |
| Historial de la semana | 14 ms (29 ms) | 40 ms (46 ms) |
| Exportar dos años a CSV | 4 ms (11 ms) | 449 ms (569 ms) |
| CPU en reposo, 5 minutos | 0,09 % | 0,09 % |
| Memoria en reposo | 275 MB | 273 MB |
| Memoria con el panel abierto | 322 MB | 425 MB |
| Memoria tras abrir y cerrar el panel 200 veces | 323 MB | 417 MB |
| API, 1000 peticiones, p50 / p95 | 2,6 / 5,2 ms | 9,0 / 37 ms |
| MCP, 1000 peticiones, p50 / p95 | 3,7 / 6,7 ms | 11 / 40 ms |

La búsqueda no cuenta la pausa de 150 ms al escribir. El CSV no cuenta el tiempo de elegir la carpeta.

Para repetirlo en Linux, sin tocar tus datos:

```bash
npm run package:linux
npm run measure             # unos 10 minutos
npm run measure -- --quick  # menos repeticiones
```
