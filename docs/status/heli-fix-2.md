# Heli Fix 2 (police.js)

## Issue
Helicopter teleported/jittered and could become unkillable (especially after Combat reset during final assault).

## Changes (`src/police.js` only)
- **No teleport/jitter:** Replaced hard orbit snap (`heli.x/hx` direct set + `resolve`) with smoothed movement toward orbit point (`maxStep = 520*dt`). Removed world-solid resolve for heli (flies over buildings; resolve caused snap/jitter).
- **Actually killable:** In heli update, if target is missing recreate/register it; if target exists but was dropped from `Combat.targets` (e.g. `Combat.reset()`), re-add it. This keeps the Combat hit target registered in normal and final-assault modes.
- **Registered once / no dupes:** `Combat.addTarget` is idempotent; defensive re-register only runs when missing.
- **No instant respawn:** Kept existing cooldown (`heliDownT = 12s` normal, `9999` in final assault). `ensureHeli` respects cooldown; final-assault path does not respawn.
- **Final assault rules intact:** Final assault still spawns one heli via `spawnFinalAssaultWave()`, no prune/respawn loop; killed heli stays down.

## Notes
- Bullet damage path unchanged: heli target `onHit -> damageHeli -> killHeli` (HP 180).
- No other files edited.
