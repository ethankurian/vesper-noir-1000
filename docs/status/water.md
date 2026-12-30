# Water — status

## Files
- `src/water.js` — `NC.Water` implementation (classic script, offline, deterministic).

## API
- `init()`, `reset()`, `update(dt)`, `draw(ctx, cam, t)`, `isWater(x,y)`, `drawMinimap(ctx,w,h,opts)`, `getState()`.
- `isWater(x,y)` matches World boundary exactly: `x > CFG.LAND_RIGHT || y > CFG.LAND_BOTTOM` (east/south bay only; no land inlets).

## Behavior / notes
- `draw()` paints full-viewport ocean-dark base first (safe underlay), then clips all bay detail to east/south water regions (and SE corner). Roads paints land base over it, so no land/water seam artifacts.
- Visuals: animated wave bands/cells, shoreline foam, seawall edge + lamps, breakwaters, timber piers (bay-only), anchored bobbing boats, buoys, neon/amber reflections near coast, rain ripples driven by `NC.Weather.getState()` (`rain/intensity/fog`).
- Deterministic seeded decor; bounded ripple pool (130); pre-rendered tile/mist/glow sprites; no per-frame gradient/sprite explosions beyond small base gradients. Camera-culled.
- Defensive world-transform handling (translates only when caller has not already applied -cam).
- Minimap draws bay/land split with seawall line using world->rect mapping (0..WORLD_W/H).

## Deviations / deps
- No contract deviations. Optional deps only: `NC.Weather.getState()`, `NC.Camera`, `NC.CFG/Util` fallbacks.
- Extra helper methods kept: `isBayPoint/isLand/getState/reset` (harmless).

## Test evidence
- `node --check` unavailable in this environment; file parsed by manual inspection and project load structure is consistent with classic-script style.
