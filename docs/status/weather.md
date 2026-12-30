# Weather — status

## Files
- `src/weather.js` — complete `NC.Weather` implementation (classic script, offline, no assets).
- `tests/modules/weather_test.html` — headless self-test harness (19 assertions) + storm frame screenshot `tests/artifacts/weather_storm.png`.

## API (per CONTRACTS §4)
- `init()` idempotent; starts in heavy `rain`, first cycle 35–60s. Safe if never called: `getState()`/`update()`/`drawGround()`/`drawScreen()` all lazy-init.
- `update(dt)` dt-clamped (≤0.1s), drives auto-cycle, wetness, gusts, lightning, particles. No own RAF.
- `set(type, opts)` — types `rain|drizzle|storm|fog|clear` (unknown → `rain`). Forces immediately, resets auto timer, emits `weather:changed {type,label}`. `opts`: `{duration, hold, intensity, rain, fog, wind, windAngle, silent}` — `hold:true` pins weather (Story's storm→rain overrides work; auto-cycle resumes on next plain `set()`).
- `getState()` → `{type,label,intensity,rain,fog,wind,windAngle,windSpeed,windX,windY,flash,wetness,gust,elapsed,duration,nextIn,hold,raining,time,counts}`. `wind` = speed px/s; `windAngle` 0=east, π/2=south; `windX/windY` are the gust-scaled components. `flash` 0..1 lightning intensity (Sky can sync to it).
- `isRaining()` → `rain > 0.04`.
- `reset()` (extra, §2): fresh deterministic pools, back to heavy rain, flash 0.
- Events: `weather:changed {type,label}`; `weather:thunder {x,y,intensity}` 0.25–1.15s after the flash, plus guarded `NC.Audio.sfx('thunder')` (try/catch, only if present).

## Behaviour
- Auto-cycle: weighted pick excluding current type (rain 24 / drizzle 22 / storm 16 / fog 22 / clear 16), duration `rng.range(35,60)`s each. Deterministic xorshift RNG (seeded, no `Math.random` in weather state; puddle layout uses its own fixed seed so it is stable across call order).
- Storm: strikes every ~3.5–9.5s (first 0.6–2.4s after entering), flash decays `exp(-5.2dt)`, 38% double-strike flicker, gust envelope.
- `drawGround(ctx, cam, t)` world-space: 150 fixed puddles (72% road-biased via `World.randomRoadPoint`, clamped to land) with dark slick body, tinted sheen (cyan/amber/sodium/magenta…), pulsing wet-reflection glint streaks, two phase-cycled ripple rings per puddle while raining; plus camera-local splash crowns (≤120) and expanding ripples (≤90). All culled to view + 90px pad. Tolerates callers that already translated by `-cam` (detects existing transform, never double-translates).
- `drawScreen(ctx, w, h, t)` screen-space (drops any world translation, keeps caller scale): subtle atmospheric dim (≤0.34), fog vertical gradient + 4 soft drifting fog strata, wind-slanted rain streaks in 3 batched alpha layers (≤340), faint lens droplets (≤56) creeping downward, lightning flash whitening. All alphas kept low for readability at 1280×720.
- Wetness: soaks toward `rain+0.22` while raining, dries slowly to 0.10 under clear skies (puddles fade, don't pop).

## Test evidence
Chrome headless (`--dump-dom`, virtual-time) on `tests/modules/weather_test.html`: **ALL PASS (19/19)** — pre-init `getState`/`isRaining`/draws, idempotent `init`, `set()` presets + timer reset + `weather:changed`, storm flash + `weather:thunder`, auto-cycle advance (`rain→fog` on a 1s forced duration), draws in all 5 types under both identity and cam-translated transforms, particle caps after 10s storm sim (`drops=340 splashes=24 ripples=17 puddles=150`), `reset()`. Screenshot `tests/artifacts/weather_storm.png` visually checked: slanted streaks, tinted puddles with ripples/glints, splash crowns, readable.

## Deviations / notes for lead
- None from contract. `wind` unit (px/s speed, with `windAngle`/`windX`/`windY` also provided) is documented above since §4 doesn't pin it down — Sky/Audio should prefer `rain`/`fog`/`flash`/`label`, which are exact.
- `drawGround` double-translation guard: if main already applies `-cam` transform, weather detects it via `getTransform()` and skips its own; safe either way.
- No dependencies beyond `NC.CFG`/`NC.Util`-free fallbacks (`NC.World.randomRoadPoint` optional), `NC.Events`, `NC.Camera`, guarded `NC.Audio`.
