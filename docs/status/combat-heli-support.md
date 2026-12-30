# Combat heli/tank target support (status)

**File:** `src/combat.js` (only file changed)

## What was verified
- `addTarget(t)`: accepts arbitrary target objects; preserves custom `r` (large radii for heli/tank) and defaults only when missing (`alive`, `team`, `r`).
- `removeTarget(t)`: works for any registered target reference.
- Bullet hit detection: segment-vs-circle uses `tg.r + bullet.radius`, so larger targets are hittable; same-team targets are ignored; `enabled === false`/`alive === false` skipped.
- `onHit(damage, bullet)`: invoked safely (try/catch) for any target with a custom handler; bullet stores `b.target` on hit.
- `draw()`: renders bullets/sparks only (no assumptions about target shapes/sizes).

No special-casing needed for helis/tanks; existing target contract already supports them.

## Small addition
- Added optional `NC.Combat.explode(x, y, radius, damage, team, opts)` splash helper:
  - damages targets within `radius + target.r` (team-filtered, same rules as bullets)
  - calls `target.onHit(damage, {splash:true,...})` safely
  - spawns sparks, emits `explosion` event, prunes dead targets
  - iterates a snapshot to stay safe if `onHit` removes targets

## Notes
- No other files modified.
- Syntax check attempted (`node --check`) but `node` not available in this shell; change is minimal/straightforward.
