# Sistema de progreso: rating y XP

Implementado en `engine/progress-engine.js` y aplicado por el servidor. Los valores son **provisionales y configurables** en `DEFAULT_CONFIG`.

## 1. Principios aprobados

- **Separación total:** el rating (habilidad por modalidad) y la XP (actividad global) son módulos separados. Ninguno lee ni escribe los datos del otro.
- **Un rating por modalidad:** jugar una modalidad nunca modifica el rating de otra. No existe rating general.
- **Una actualización por ronda:** el rating se actualiza una sola vez por **ronda completa**.
- **XP que solo sube:** la XP **nunca disminuye**, ni al perder, ni al romper una racha, ni al bajar de rating.
- **Sin duplicados:** procesar dos veces la misma ronda no cambia nada.
- **Temporadas sin reinicio:** las temporadas solo organizan la clasificación; el rating es continuo.

## 2. Rating

Cada ronda produce un rendimiento `S ∈ [0, 1]` y una dificultad global `D` (promedio de los retos).

- **Esperado:** `E = 1 / (1 + 10^((D − R) / 400))`
- **Cambio:** `Δ = round(K × (S − E))`, con rating mínimo 100
- **K:** 16 si `R > 1600`; si no, 40 en las primeras 20 rondas de esa modalidad; si no, 24
- **Inicial:** 1000

| Ejemplo (K = 24) | Ganar (S=1) | Perder (S=0) |
|---|---|---|
| R 1000 vs D 800 | +6 | −18 |
| R 1000 vs D 1250 | +19 | −5 |
| R 1400 vs D 800 | +1 | −23 |

**Victoria / derrota** (estadísticas): una ronda es victoria si `Δ > 0` (rendimiento mayor que el esperado), derrota si `Δ < 0` y empate si `Δ = 0`.

## 3. Rendimiento S de cada modalidad

| Modalidad | S | D |
|---|---|---|
| Vocabulario, Duelo auditivo, Expresiones | aciertos ÷ preguntas | promedio de la dificultad de las preguntas |
| Escritura | palabras exactas ÷ palabras. Mayúsculas y espacios extra no cuentan; acentos y letras sí. Sin puntos parciales. | promedio |
| Memorama | eficiencia = `1 − (intentos − parejas) / (máximo − parejas)`, limitada a [0, 1]. Con 6 parejas y máximo 18: 6 intentos → 1; 12 → 0.5; 18 → 0. Tablero sin terminar → 0. El tiempo no influye. | promedio de las parejas |

## 4. XP, niveles y logros

| Evento | XP |
|---|---|
| Ronda completada (se gane o no) | 20 |
| Respuesta correcta / pareja encontrada | 2 cada una |
| Ronda perfecta (S = 1) | +10 |
| Racha (1.ª ronda del día) | 5 × (días − 1), máximo 30 |
| Logros (una vez) | primera ronda 30 · 10 rondas 50 · ronda perfecta 40 · racha de 3 días 30 · racha de 7 días 80 |

- **Anti-abuso:** las rondas 1 a 5 del día dan XP completa; de la 6 a la 15, la mitad; desde la 16, 0 XP por actividad (los logros y la racha siguen sumando).
- **Niveles:** pasar del nivel `n` al `n+1` cuesta `100 + 25·n` XP (125, 150, 175…).

## 5. Partidas incompletas

| Estado | Cuándo | Efecto |
|---|---|---|
| `in_progress` | Ronda abierta | Se puede reanudar |
| `abandoned` | Se inicia otra ronda de la misma modalidad | Ninguno sobre rating ni XP |
| `expired` | Pasan 30 minutos | Ninguno sobre rating ni XP |
| `completed` | Todas las respuestas (o memorama terminado o sin intentos) | Actualiza rating y XP una sola vez |

## 6. Temporadas

Cada ronda registra su temporada (mensual por defecto, `AAAA-MM`). La clasificación se calcula con el último rating de cada usuario dentro de la temporada.

`npm run close-season -- AAAA-MM` guarda la clasificación final en `season_results` sin tocar los ratings. Es idempotente.

## 7. Pruebas

`node tests/progress-engine.test.js` (33 pruebas). El backend repite las comprobaciones críticas contra la base de datos real (`tests/backend.test.js`, 39 pruebas).
