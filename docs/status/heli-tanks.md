# Heli + Tanks + Final Assault (police.js)

## Changed
- `src/police.js` only.

## 6-star helicopter
- Helicopter is now a registered Combat target (`team: 'police'`, 220 HP).
- Player bullets damage it; on 0 HP it is destroyed.
- Destruction: big explosion SFX/shake, AoE explosion damage, `police:heliDown` event, target unregistered/cleaned up.
- Heli target syncs each frame; cleaned up on clear/reset/prune/final-assault transitions.

## Tanks at 6 stars
- At 6 stars police can spawn a `VCPD Tank` (swat-based vehicle, 520 HP, armored/slower AI).
- Tank fires heavy cannon shots (higher damage) and applies ram pressure at close range.
- On destruction tank triggers an extra big explosion + AoE damage (defensive hook also handles `car:exploded`).
- Tank is limited (1 at a time in normal 6-star play) and removed when heat drops below 6.

## Explosion safety/defense
- Added defensive explosion AoE handling for cops/tanks/heli when police-owned big explosions occur.
- Added `car:exploded` listener to damage nearby cops defensively (and ensure tank big-boom fallback).

## Final assault mode (endgame support)
- Added `Police.finalAssault` flag and `Police.setFinalAssault(on)`.
- When active: forces 6-star pressure, spawns a limited no-respawn wave once (4 cops, 2 cop cars, 1 tank, 1 heli), no heat decay, no bust, no far despawn/refill.
- Exposes `Police.getRemainingForce()` and `Police.isFinalAssaultDefeated()` for story/endgame win detection.
- Tuned to be moderately hard but winnable with good weapons/armor (limited force, no reinforcements).

## Notes / follow-ups
- Tank uses existing `swat` vehicle type for visuals/physics baseline (no config/vehicle.js edits).
- `node` was not available in shell for syntax check; changes were kept minimal/defensive.
