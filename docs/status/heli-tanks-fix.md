# Heli/Tank Fix (police.js)

## Reported
- "Helicopters seem unkillable rn"
- "Where are the tanks" (expected at 6 stars and in final assault)

## Root causes (from `src/police.js`)
- **Heli felt unkillable in normal 6-star mode:** when heli HP hit 0 it was destroyed, but normal update logic calls `ensureHeli()` every frame at 6 stars with no cooldown, so a new heli respawned immediately. This looked like an invincible heli.
- **Heli damage path was otherwise wired correctly:** heli has a Combat target (`team:'police'`, `onHit -> damageHeli()`), synced position/radius, and is removed on kill. No Combat-side mismatch found in police.js.
- **Tanks in final assault could silently fail to appear:** `spawnTank()` made a single `NC.Vehicles.spawn()` attempt and returned null on failure (placement/blocked spawn), and final assault did not retry.
- **Tank spawn in normal 6-star mode existed** (priority before foot/car fill, cap allows +1 tank slot) but was also single-attempt; a failed placement meant "no tank".

## Changes (minimal, `src/police.js` only)
- Added `Police.heliDownT` cooldown (reset/clear/final-assault safe). After heli kill: 12s cooldown in normal mode (prevents instant respawn), no respawn loop during final assault.
- `ensureHeli()` now respects cooldown, defensively re-registers heli target if it was dropped from `NC.Combat.targets`, and only spawns when player pos exists.
- Heli balance/tuning: HP `220 -> 180` (still tough, but killable with good weapons), target radius `28 -> 30` for reliable hits.
- `damageHeli()` ignores non-positive damage and applies flash/kill normally.
- `spawnTank()` now retries up to 4 spawn points; HP tuned `520 -> 420` (moderate/winnable, still heavy). Wraps vehicle damage safely.
- `spawnFinalAssaultWave()` now retries tank spawn once with fallback offset and resets `heliDownT` before spawning heli, so final assault reliably includes tank + heli.

## Expected result
- Player bullets damage heli target via Combat (`onHit`) and heli is destroyed at 0 HP (explosion + `police:heliDown` event).
- Heli does not instantly respawn after being shot down in normal 6-star wanted mode.
- Tank spawns at 6 stars (normal escalation) and in final assault wave; final assault has a retry to avoid silent no-tank.
- Balance kept moderate (tank/heli dangerous but destroyable).

## Validation
- `node --check` not available in this environment; `python3` brace/paren/bracket balance check passed (`0/0/0`).
- No other files changed.
