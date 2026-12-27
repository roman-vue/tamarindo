# Performance

Measured on the AppImage with temporary data, just before 1.0.0. Each cell is the median and, in parentheses, the worst case.

- **Computer:** Intel Core i5-1135G7 (8 threads), 11 GB of memory, Linux 6.18 (Manjaro), Electron 45.8.2. December 2026.
- **Large database:** 10,000 notes, 5,000 tasks, 5,000 pomodoros and two years of workdays.

| Measure | Empty database | Large database |
| --- | --- | --- |
| Open the app | 2026 ms (2195 ms) | 1468 ms (1490 ms) |
| Open the panel | 139 ms (258 ms) | 169 ms (292 ms) |
| Search the notes, almost all match | 13 ms (31 ms) | 82 ms (110 ms) |
| Search the notes, few match | 13 ms (15 ms) | 47 ms (63 ms) |
| History of the week | 14 ms (29 ms) | 40 ms (46 ms) |
| Export two years to CSV | 4 ms (11 ms) | 449 ms (569 ms) |

These are single readings, or percentiles where it says so:

| Measure | Empty database | Large database |
| --- | --- | --- |
| CPU at rest, 5 minutes | 0.09 % | 0.09 % |
| Memory at rest | 275 MB | 273 MB |
| Memory with the panel open | 322 MB | 425 MB |
| Memory after opening and closing the panel 200 times | 323 MB | 417 MB |
| API, 1000 requests, p50 / p95 | 2.6 / 5.2 ms | 9.0 / 37 ms |
| MCP, 1000 requests, p50 / p95 | 3.7 / 6.7 ms | 11 / 40 ms |

The search does not count the pause of 150 ms while you type. The CSV does not count the time to choose a folder.

To repeat it on Linux, without touching your data:

```bash
npm run package:linux
npm run measure             # about 10 minutes
npm run measure -- --quick  # fewer repetitions
```
