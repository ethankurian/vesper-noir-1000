# Ammo Fix Status

## Report
- Symptom: ammo appeared stuck at `12/0` (mag full, reserve zero) and ammo pickups did not increase reserve.

## Root cause
- `src/player.js` tracked ammo as `ammoInMag` / `ammoReserve` (with `ammo` mirror), but other systems/UI also use legacy `reserveAmmo`.
- UI prefers `reserveAmmo` when present. `src/interactions.js` reset path sets `P.reserveAmmo = 0` (and does not clear/sync `ammoReserve`), leaving a stale legacy field that masked real reserve updates.
- Pickup/weapon integration also had schema mismatches (`mag`/`ammoPack`/`epic` vs `magSize`/`reserveMax`/`legendary`) and weapon-pickup options (`grantReserve`) were not treated as pickup grants in `equipWeapon`.

## Fix (minimal, `src/player.js` only)
- Added `_syncAmmoFields()` to keep `ammo`, `ammoInMag`, `ammoReserve`, and legacy `reserveAmmo`/`maxAmmo` in sync.
- Synced legacy fields in reset/equip/add/reload paths (`_applyFullReset`, `equipWeapon`, `addAmmo`, `_finishReload`).
- Added update self-heal: when unarmed, zero ammo fields; when armed, keep `reserveAmmo` mirrored from real `ammoReserve` (prevents stale `reserveAmmo=0` desync).
- Made `addAmmo()` accept object payloads and always update reserve + sync; auto-reload still triggers when mag is empty.
- Made weapon normalization/equip more tolerant:
  - accepts `mag`/`ammoPack`/`reserve` aliases
  - maps `epic` -> `legendary`
  - treats `grantReserve`/pickup-like equips as reserve grants (including same-weapon top-up)

## Result
- Ammo pickups add reserve to the real ammo pool and HUD-visible legacy field stays in sync.
- Weapon pickups grant reserve ammo (and top up on same-weapon pickup).
- Reload consumes `ammoReserve` and moves rounds into `ammoInMag`; UI-readable ammo fields remain consistent.

## Files changed
- `src/player.js`
- `docs/status/ammo-fix.md`

## Notes / not changed
- Did not edit `src/interactions.js` (ownership constraint). Fix was hardened in player-side API/state sync to tolerate its legacy field usage.
