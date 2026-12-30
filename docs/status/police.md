# Police status

## Files owned
- `src/police.js` (edited)
- `docs/status/police.md`

## What was verified / fixed
- Wanted API present: `heat`, `getHeat()`, `getStars()`, `addHeat(n,reason)`, `raise()` alias, `setWanted(stars)`, `clear(reason)`, `isWanted()`, `getUnits()`, `getBlips()`, `getState()`, `reset()`, `init()`, `update(dt)`, `draw(ctx,cam,t)`.
- Heat clamped to 0..6; `addHeat()` resets hidden timer, emits `police:heat {heat,stars,reason}` on increase. `setWanted(0)`/`clear()` clear units and emit `police:heatCleared` when transitioning from wanted.
- Decay/evasion: hidden when no cop/car/heli has LOS within ~520px of player; per-star hidden delay 1★4s,2★6s,3★8s,4★10s,5★12s,6★14s; drops heat by 1 per interval, emits heat change; at 0 despawns units.
- Busted: on foot, heat>0, cop within 42px, player hasn't fired for 1.8s => `NC.Game.playerDown('busted')` once (1.4s progress). Guarded.
- Gunshot listener: player-team gunshot adds 0.5 heat only if a police unit has LOS within 480px of player; throttled 1.5s. Tracks last player shot time for bust rule.
- Spawning: offscreen road/sidewalk points (450–700px, camera-avoiding, solid-avoiding), tier caps by star (foot/cars): 1★2/0,2★3/1,3★5/2,4★6/3,5★8/4,6★9/5; heli only at 6★. Cop cars spawned via `NC.Vehicles.spawn({kind:'police'|'swat', owner:'police', driver:'police', ai})` with pursuit AI; deploy 1–2 foot cops once when close. Foot cops registered as Combat targets team `police` (r13) with `onHit` damage/death; respect solids via `World.resolveCircle` and LOS.
- Cleanup: `reset()`/`clear()` remove combat targets and cop cars/heli; prunes dead/exploded car units; no own RAF loop.

## Minimal fix applied
- Tightened "seen" LOS distance from 560px to 520px for foot cops, cop cars, and heli to match contract hidden-decay visibility rule (gunshot heat LOS remains 480px as specified).

## Assumptions / dependencies
- Main calls `Police.init()`/`update(dt)`/`draw(ctx,cam,t)` in playing loop; main handles siren audio from `getStars()`.
- `NC.World.lineOfSight/randomRoadPointNear/randomRoadPoint/resolveCircle/circleHits/inCamera` available (guards/fallbacks included).
- `NC.Combat.addBullet/addTarget/removeTarget` and `NC.Vehicles.spawn/remove` available (guarded); Vehicles handles car combat targets.
- Civilians already add civilian-harm heat; police does not also handle `crime:civilianKilled` to avoid double-counting.
