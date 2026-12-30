# Roads — status

## Files
- `src/roads.js` — `NC.Roads` implementation (classic script, offline, deterministic detail).

## API
- `init()`, `reset()`, `update(dt)`, `drawGround(ctx, cam, t)`.
- `isRoad(x,y)`, `isSidewalk(x,y)`, `roadAt(x,y)`, `getStreetName(x,y)`, `getRoadSegments()`, `randomRoadPoint(rng)`.

## Behavior / notes
- `drawGround()` paints the full land base first (0..LAND_RIGHT x 0..LAND_BOTTOM) with block/edge-strip fills and damp stains, then promenade, sidewalks, asphalt roads, markings, intersections, parking, manholes/drains, cracks/oil/sheen, arrows, and street labels. Does not paint over water outside land.
- Road grid matches contract: NS centers `[420,1080,1740,2400,3060]` (y 0..2400), EW `[360,980,1600,2220]` (x 0..3400), road half 64, sidewalk 22.
- Markings include double amber center lines, dashed white lane/parking dividers at ±43 (right-hand lane convention), crosswalks and stop bars at intersections.
- `randomRoadPoint(rng)` returns lane-correct points (eastbound y=EW_Y+28, westbound y=EW_Y-28, southbound x=NS_X-28, northbound x=NS_X+28) with angle/roadKind/roadIndex/dir/name; avoids intersection boxes when possible.
- Defensive world-transform handling (translates only when caller has not already applied -cam).
- Rain sheen reads `NC.Weather.getState().rain` when available (guarded).

## Deviations / deps
- No contract deviations. `drawMinimap` not implemented (optional).
- Depends on `NC.CFG`/`NC.World` geometry/constants; optional `NC.Weather`.

## Test evidence
- `node --check` unavailable in this environment; manual inspection confirms required API names/signatures and full land-base paint order.
