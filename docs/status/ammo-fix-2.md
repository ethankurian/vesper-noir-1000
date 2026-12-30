# Ammo Fix 2 (player.js)

## Symptom (from user)
- Mag counter (`12/`) was not going down when shooting.
- Reserve (`/inventory ammo`) did go down on reload (correct).
- Ammo should stay consistent across different guns (one ammo type).

## Root causes found
1. **UI was reading stale weapon `mag` as current mag ammo.**
   - Pickup/weapon defs include `mag` as magazine capacity.
   - `cloneWeapon()` copied it through, and UI priority reads `weapon.mag` as current ammo before falling back to player fields.
   - Result: left-side mag display stayed stuck at capacity (e.g. `12/` never changed), even though internal ammo was consumed.
2. **Ammo state not mirrored onto weapon object during fire/sync.**
   - Player updated `ammoInMag`, but weapon object mirrors were not kept current, so UI (which prefers weapon fields) could show stale values.
3. **Reserve pool could be lost/inconsistent on weapon switches.**
   - Equip logic effectively replaced reserve in some cases and clamped to per-weapon cap.
   - User requirement: one shared ammo type across guns.

## Fix (src/player.js only)
- `cloneWeapon()` now normalizes `magSize/clipSize` and **deletes ambiguous static `mag`** field.
- Added authoritative sync in `_syncAmmoFields()`:
  - Clamps/sanitizes `ammoInMag` + shared `ammoReserve`.
  - Mirrors current ammo to both player legacy fields (`ammo`, `reserveAmmo`, `reserve`, `magAmmo`) and weapon fields (`ammoInMag`, `mag`, `ammo`, `reserveAmmo`, `ammoReserve`, `reserve`, `magSize/clipSize`).
  - Keeps reserve as a shared pool (sane shared cap, not lost on gun switch).
- `equipWeapon()` now preserves shared reserve across gun switches (one ammo type), while still supporting pickup/grant payloads (`ammo`, `ammoInMag`, `ammoReserve`, `reserve`, `mag`, `ammoBonus`).
  - Same-tier pickup with no explicit ammo keeps mag/reserve and tops up reserve a bit.
  - New/different gun keeps existing reserve pool; fills/clamps mag safely.
- `addAmmo()` now:
  - Accepts object payload shapes (`amount/ammo/count/reserve/ammoReserve/value`).
  - Adds to shared reserve pool (even if unarmed, so pickups aren’t lost).
  - Auto-reloads when gun is equipped, mag empty, reserve available.
  - Emits both `player:ammoChanged` and legacy `player:ammo`.
- Fire path now decrements mag with integer clamp and calls `_syncAmmoFields()` immediately (fixes stuck `12/` display).
- Update/reset reconciliation hardened for mixed legacy fields (`ammo` vs `ammoInMag`, `reserveAmmo` vs `ammoReserve`) without breaking interactions.reset() zeroing behavior.

## Expected result
- Shooting decrements mag (`12 -> 11 -> ...`).
- Reload transfers reserve -> mag; reserve decreases.
- Picking up ammo increases reserve (and auto-reloads if mag empty).
- Switching guns keeps the same shared reserve pool (one ammo type).
- UI/player weapon ammo fields stay in sync.
