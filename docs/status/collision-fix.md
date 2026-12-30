# Collision / access fix (buildings/roads/water/sky)

## Files changed (owned only)
- `src/buildings.js`
- `docs/status/collision-fix.md`

No changes to `src/roads.js`, `src/water.js`, `src/sky.js` (audited; no collision/transform bug found).

## Root causes found / fixed
1. **Invisible dock/promenade wall (main reported dock bug):** generic edge-building strips overlapped walkable promenade land.
   - Right "Bayfront" strip was `x=3154,w=318` (ended at 3472), intruding into east promenade `x>=3400..3480`.
   - Bottom "Dockside" strip was `y=2312,h=162` (ended at 2474), intruding into south promenade `y>=2400..2480`.
   - Fix: trimmed strips to stop before promenade (`right` ends at 3390, `bottom` ends at 2392). Added validator clear-zones for east/south promenade so no building solid can block docks.

2. **Solids could block objectives/access (no pruning):** `validate()` only warned. It now prunes offending solids (and logs) when they overlap protected clear zones, overlap promenade, or sit on road grid centers. Protected zones include Sal sale circle/gate/gate-approach, hotel/PD forecourts, Pier 9 fight yard, lighthouse plaza, all bank markers, and both promenades.

3. **Sal's yard car access tightened visually/collision-wise:** widened gate opening to `y=610..770` (solids + matching fence art/posts) and enlarged gate-approach clear zone. Sale circle (`165,690 r105` clear zone / landmark sale radius 95) remains solid-free; existing yard clutter solids verified outside it.

4. **Building draw transform safety (floating/misalignment risk):** `draw()`/`drawForeground()` catch fallback previously reapplied camera translation; changed to `/* assume caller already translated */` (matches roads/water pattern) to avoid double-transform misalignment if `getTransform()` throws.

## What was verified
- `resolveCircle` is core-owned (`src/core/world.js`) and was **not** edited; API unchanged. Reviewed: it clamps to land, pushes out of solids over 2 iterations, nearest-edge eject when center is inside rect, no NaN path observed in code.
- Sal gate/sale area: no solids in gate opening or sale circle; gate approach kept clear.
- Bank markers / hotel forecourt / PD forecourt / pier yard / lighthouse plaza: protected by clear zones; landmark footprints/solids do not cover them.
- M2 Oracle (hotel forecourt 1410,848), M4 van (PD forecourt 2030,840), M1 Sabre road spawn (720,1004) remain on open non-solid areas.
- Water boundary unchanged: `isWater` remains `x>LAND_RIGHT || y>LAND_BOTTOM`; promenade is walkable land.

## Not in owned files (for lead)
- "Mostly pedestrians/cops, few other cars" is likely in `src/civilians.js` / spawn logic (not owned). My fixes remove promenade/building solids that could strand vehicles, but traffic density/spawn ownership is outside this patch.
- If entities still appear to "float through" buildings after this, check non-owned movement/collision callers (`src/vehicles.js` body-sample resolution, `src/player.js`) and confirm no module reapplies camera transforms; core `World.resolveCircle` was not modified per ownership.

## Sanity
- `python3` brace-balance check: `buildings.js`, `roads.js`, `water.js`, `sky.js`, `core/world.js` all balanced.
