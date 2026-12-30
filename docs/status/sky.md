# Sky — status

## Files
- `src/sky.js` — `NC.Sky` implementation (classic script, procedural/no assets).

## API
- `init()`, `reset()`, `update(dt)`, `drawScene(ctx, w, h, t, opts)`, `drawVignette(ctx, w, h, opts)`.
- Helpers: `drawHorizon(...)` alias, `setVariant()`, `invalidateCache()`, `getState()`.

## Behavior / notes
- `drawScene` supports `opts.variant`/state variants: `title`, `cutscene`, `ending` (ending has dawn lift; title has left/center readability veil).
- Reads weather live via `NC.Weather.getState()` (fallback safe when missing): rain/fog/flash/wind influence clouds, rain streaks, fog bank/sheets, lightning, water ripples. Internal deterministic bolt also provides occasional lightning; weather flash is respected.
- Scene includes parallax skyline (baked offscreen layers per size/variant), moon/haze, clouds, harbour water reflections, pier/boats, lighthouse beam/glow, rain, fog, film grain.
- `drawVignette` is subtle (radial darkening + optional grain) and safe over gameplay.
- Deterministic seeded layout; bounded per-frame work (cached skyline blits + simple strokes/gradients).

## Deviations / deps
- No contract deviations. No required deps beyond optional `NC.Weather`/`NC.CFG`.

## Test evidence
- `node --check` unavailable in this environment; manual inspection confirms required API and weather-synced rendering paths.
