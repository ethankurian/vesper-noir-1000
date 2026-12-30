# Buildings — status

## Files
- `src/buildings.js` — `NC.Buildings` implementation (classic script, procedural/no assets).

## API
- `init()`, `reset()`, `update(dt)`, `draw(ctx, cam, t)`, `drawForeground(ctx, cam, t)`, `list`.
- `list` records: `{x,y,w,h,kind,name}` (includes landmarks/generic records for minimap).

## Behavior / notes
- `init()` clears and rebuilds: resets lists/sprites/neons, calls `NC.World.clearSolids()`, registers collision solids via `NC.World.addSolid(...)`.
- Landmarks implemented per contract: Sal's scrapyard (fence with east gate open at y618..762, edge clutter solids only, sale circle kept clear), Vesper Grand Hotel (solid footprint, open forecourt), First Meridian/Harbor Savings/Vesper Trust banks (solid footprints, open south marker plazas), Vesper City PD (solid footprint, open forecourt), Pier 9 warehouse (solid footprint, open yard; containers/crates only at outer yard edges), St. Jude Lighthouse (tower solid 116x116 around r58 center 2890,1800; keeper cottage solid; park/plaza open including marker 2740,2012 r96).
- Generic buildings generated only in `NC.World.GENERIC_BLOCKS` (c0r0,c0r1,c2r1,c3r1) and non-reserved edge strips; alleys/gaps preserved. No solids placed on road/sidewalk grid centers (validated), and no solids in forbidden clear zones (forecourts, Sal gate/approach/sale circle, bank markers, Pier 9 fight area, lighthouse plaza).
- `draw()` renders baked sprites + live flicker windows/neon in world space (camera culled). `drawForeground()` renders lighthouse beam/glow above entities (subtle additive).
- Defensive world-transform handling in draw/drawForeground (translates only when caller has not already applied -cam).

## Deviations / deps
- No contract deviations identified. Validation logs warnings to console if a solid violates clear-zone/land/road checks.
- Depends on `NC.CFG`, `NC.Util`, `NC.World` (landmarks/blocks/generic blocks/clearSolids/addSolid/roadGridAt).

## Test evidence
- `node --check` unavailable in this environment; manual inspection for required landmark/solid placement rules completed. Buildings.js brace balance sanity check passed via Python structural scan (other files false-positived due to naive string/comment handling).
