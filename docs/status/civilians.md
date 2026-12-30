# Civilians status

## Files owned
- `src/civilians.js` (reviewed; no code changes needed)
- `docs/status/civilians.md`

## What was verified
- API present: `init()`, `reset()`, `update(dt)`, `draw(ctx,cam,t)`, `peds`, `cars` (traffic refs), `getCounts()`.
- Peds: target 32 active (28-36 range) spawned offscreen on sidewalk loops (rectangular block/edge/waterfront loops, solid-validated). Walk loops with idle variation; flee/cower on `gunshot`, `car:jacked` (spawns fleeing ejected driver), nearby fast player car, and wanted+cop proximity (siren/heat response). Resume after 5-8s.
- Combat integration: each ped registered as `NC.Combat.addTarget` team `civ` (r10), removed on despawn/down; `onHit` knocks down/kills.
- Harm/heat: on knockdown/death (shot or run-over by fast player car, speed>65 and within body/20px) adds blood decal (capped), emits `crime:civilianKilled` (guarded), and applies one-time heat `NC.Police.addHeat(0.6,'Civilian harmed')` guarded (no double-apply because down state is terminal).
- Traffic: target 12 ambient cars (10-14 range) spawned offscreen via `NC.Vehicles.spawn({owner:'traffic', driver:'civilian', ai, data})` with lane-following AI (right-hand lanes: east y=EW+28, west y=EW-28, south x=NS-28, north x=NS+28). Slows for cars/peds ahead, recycles at road ends/stuck/far offscreen (>900px), avoids intersections/player/other cars on spawn. Never reclaims cars whose driver is no longer `civilian` (also checks vehicle list membership).
- `reset()` removes owned traffic cars still driven by civilians (guarded), despawns all peds (unregisters combat targets), clears blood, rebuilds loops, reseeds.
- All optional modules guarded (`World/Combat/Vehicles/Police/Weather/Events/Util/Camera/Player/CFG`). No own RAF/timers; update is frame-driven.

## Assumptions / dependencies
- Main calls `Civilians.init()` once and `Civilians.update(dt)` before `Vehicles.update(dt)` so traffic AI is maintained/set up before vehicle physics step (Vehicles invokes `ai.update`).
- `NC.World` solids/circleHits/resolveCircle available for sidewalk validation and collision; falls back safely if missing.
- `NC.Vehicles.getAll()/list/remove/spawn` used defensively; traffic only controls cars it spawned while driver remains `civilian`.
- Player car detection uses `Player.inCar` and vehicle driver=='player' scan.
