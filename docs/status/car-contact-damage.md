# Car contact damage (on-foot)

## What changed
- `src/vehicles.js`: when a moving car overlaps the on-foot player, it deals damage via `NC.Player.takeDamage(dmg, 'car')`.

## Behavior
- Only applies when player exists, is alive, and is on foot (`!P.inCar`). Player-driven/in-car cases are naturally excluded.
- Applies to any moving car (traffic/cop/enemy/player-owned coasting cars) since no owner-specific exclusion is needed beyond the on-foot guard.
- Damage scales with car speed (`|speed|`): no hit below 50 px/s; damage `clamp(round((spd-30)*0.12), 2, 38)` (small bump at low speed, serious at high speed).
- Per-car cooldown (`playerHitTimers`, 0.55s) prevents frame-by-frame insta-kill while overlapping.
- Contact uses a car-local rect check (car half-size + player radius margin) for a reasonable body fit.
- Guards: player/alive/on-foot, car alive, speed threshold, cooldown, `takeDamage` call wrapped in try/catch; timers cleaned up in init/reset/remove.

## Files
- Edited: `src/vehicles.js`
- Status: `docs/status/car-contact-damage.md`
