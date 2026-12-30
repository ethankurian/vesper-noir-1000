# Civilians car-hit fix

## What changed
- `src/civilians.js` only (ownership respected).

## Fix
- Pedestrian car-hit check now iterates all live vehicles from `NC.Vehicles` (not just player-owned cars), so pedestrians can be knocked down/killed by any fast-moving car (player, traffic, etc.) as appropriate.
- Hit test remains bounded/perf-safe: car loop x pedestrian loop with cheap distance-squared reject, then car-local rect-distance check (`speed > 55`, body proximity).
- Uses current vehicle fields (`car.speed`, `car.x/y/angle/w/h`) and treats a car as player-driven when `car.driver === 'player'` or `NC.Player.inCar === car`.
- On player-driven car hit: applies knockdown/death, blood decal, `crime:civilianKilled` event, and police heat (`addHeat`/`raise` fallback) as before.
- On non-player car hit: applies knockdown/death + blood/event, but does **not** attribute police heat to the player (`blamePlayer` gated).
- `_knockDown` now accepts an options arg (`{ blamePlayer }`) while keeping default blame-player behavior for existing shot/kill paths.

## Notes / scope
- This fixes pedestrian damage/death from cars. "Cops take damage from cars" is outside `src/civilians.js` ownership (handled by police/vehicle/combat systems), so not changed here.
- No syntax/runtime check toolchain (`node`) was available in this environment; change is small/localized.
