# Traffic / vehicles fix status

## Files changed (owned only)
- `src/civilians.js`
- `src/vehicles.js`

## What was fixed
- **Ambient traffic not spawning (main cause):** `_spawnTrafficCar()` was rejecting almost every candidate.
  - Intersection check treated a car's own lane centerline as an intersection (`EW_Y`/`NS_X` distance < 96) so every lane point was rejected. Fixed to only check cross-streets (horiz checks NS_X only, vert checks EW_Y only).
  - Spawn positions were biased around camera center and then rejected by `inView`, leaving too few valid offscreen points. Fixed to pick lane points from offscreen ranges within ~950px of camera center, with a fallback pass.
- **Traffic maintenance:** keeps ~10-14 civilian traffic cars (`TARGET_CARS=12`), recycles far/offscreen/stuck/end-of-road cars, spawns 1-2/frame when depleted. Never reclaims cars whose driver is no longer `civilian` (jacked/player-driven cars are dropped from tracking only).
- **Traffic validity:** spawn validates not in view, not too close to player, not in intersection, not inside solids (`World.circleHits`), and not overlapping other cars; lane metadata (horiz/idx/dir) kept for AI.
- **Vehicles API hardening:** `Vehicles.getNearest(x,y,maxDist,filter?)` now defensively ignores dead/removed/invalid entries and accepts flexible arg forms; still supports function/string/object filters. `findByTag`/`spawn`/remove behavior unchanged except existing safety.
- **Floating/drifting render bug:** removed duplicate camera `ctx.translate(...)` in `Vehicles.draw()` and `Civilians.draw()` (main already applies world camera transform).

## Notes / assumptions
- Did not edit non-owned files. Player enter logic already supports jacking occupied cars (`E` within 70px); traffic fix should make enterable civilian cars common.
- Traffic cars remain AI-driven only while `driver==='civilian'`; player-jacked cars are left alone.
- No Node runtime available in shell for `--check`; changes were kept minimal/surgical. No full gameplay runtime executed here.
