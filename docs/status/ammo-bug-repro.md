# Ammo bug repro: "stuck at 12/0"

## Scope / method
- Used `tests/cdp.py` harness (headless Chrome via CDP) against local game (`/index.html`).
- Booted game, `NC.Game.startGame()`, skipped cutscene to `playing`.
- Drove state via `NC.Player` / `NC.Interactions` / `NC.Events` / `NC.Combat` APIs (no src edits).
- Observed `Player.weapon`, `ammoInMag`, `ammoReserve` (`ammo` mirrors mag), `reserveAmmo` legacy mirror, reloadT, and HUD `.vn-ammo` text.

## Baseline (fresh start)
- After start+skip: player has **no weapon**, `0/0` ammo (`ammoInMag=0 ammoReserve=0`).
- `Interactions.reset()` spawns ground pickups (weapons/ammo/armor). Nearest weapon in sampled run was a common pistol ~210px from spawn (not auto-collected).
- HUD ammo element exists as `.vn-ammo` and shows `12 / 0` when in that state.

## Repro A — natural "12/0" (reserve exhausted, mag still full)
1. `NC.Player.equipWeapon('uncommon')` (Vesper .45, magSize 12, reserveMax 72).
   - Result: `12/36` (mag/reserve).
2. Fire until auto-reload cycles consume reserve (held mouse + `Player.update/Combat.update` ticks).
   - Observed transitions: `12/36 -> 11/36 -> ... -> 0/36 (reloading) -> 12/24 -> ... -> 12/0`.
3. At `12/0`: player can still fire (`12/0 -> 10/0`), but reserve is empty.
4. After firing remaining mag at `12/0`: becomes `0/0`, reload does not start (no reserve). Player is effectively out of ammo until reserve is replenished.
5. Replenish works when weapon exists: `NC.Events.emit('pickup:ammo',{amount:24})` at `12/0` => `12/24`; at `0/0` it adds reserve and auto-reload starts.

**This reproduces the visible "12/0" state** (HUD displays `12 / 0`). It is the natural end-of-reserve state for the uncommon (12-round mag) weapon.

## Repro B — ammo pickup lost when player has no gun
1. Fresh reset (no weapon).
2. `NC.Player.addAmmo(24)` / ammo pickup collected while weapon is null.
   - Result: `ammoInMag=0 ammoReserve=0` (no change). `Player.addAmmo` returns `0` when `!this.weapon` (`src/player.js` ~addAmmo).
3. Equip gun afterward -> gun gets default reserve (e.g. uncommon `12/36`), but the picked-up ammo was discarded.

**Impact:** ammo pickups can be consumed/lost if collected before a weapon is equipped (feels like ammo is broken/missing).

## Repro C — duplicate same-tier weapon pickup gives no reserve top-up (real pickup path)
1. Set player to uncommon at `12/0`.
2. Collect a ground weapon pickup of same tier (`heavy`, uncommon) via `Interactions._collectPickup` path (`givePlayerWeapon -> Player.equipWeapon(def,{grantReserve:true})`).
   - Result stayed `12/0` (no reserve gained).
3. Direct `Player.equipWeapon(def,{grantReserve:true})` in same-tier/no-explicit-ammo case keeps existing ammo; reserve top-up only happens when `opts.pickup` is true (`src/player.js` equipWeapon same-weapon branch). Interactions passes `grantReserve:true` but not `pickup:true`.
4. Picking up a *different* (downgrade) weapon also replaced to base defaults in testing; not a fix for "need ammo".

**Impact:** picking up a same-tier weapon on the ground does not refill reserve; player can remain stuck at 12/0 after "getting a gun".

## Mismatch / contributing code smell (not the primary 12/0 cause)
- `src/interactions.js` weapon defs use `{mag, ammoPack, tier:'epic', ...}` while `src/player.js` expects/normalizes `{magSize, reserveMax, tier:'legendary', ...}`.
- `Player.resolveWeaponDef/cloneWeapon` overlays def but keeps base `magSize/reserveMax` (ignores `mag/ammoPack`), and unknown tier (`epic`) falls back to custom def with default mag/reserve. This creates inconsistent weapon stats/naming across systems.

## Likely cause (most plausible for report)
- **Primary visible state:** normal reserve exhaustion => `12/0` for 12-round mag weapons (`src/player.js` reload consumes `ammoReserve`; no reserve => no reload). HUD correctly shows `12 / 0`.
- **Why it feels "broken/stuck":**
  1. `Player.addAmmo` discards ammo when no weapon equipped (`src/player.js` addAmmo early return).
  2. Same-tier weapon pickups via interactions do not grant reserve because `givePlayerWeapon` uses `{grantReserve:true}` but not `pickup:true`, and equipWeapon only tops up same-weapon reserve when `opts.pickup` is true (`src/interactions.js` givePlayerWeapon, `src/player.js` equipWeapon).
  3. Def schema mismatch (`mag/ammoPack/epic` vs `magSize/reserveMax/legendary`) adds confusion.

## Files implicated
- `src/player.js` — ammo reserve/reload logic, `addAmmo` no-weapon drop, `equipWeapon` same-weapon top-up condition, legacy `reserveAmmo` sync.
- `src/interactions.js` — weapon pickup defs + `givePlayerWeapon` options; ammo pickup can be consumed while useless.

## Notes
- Could not fully automate "walk over pickup" in one scripted pass because `Interactions.reset()`/game-loop timing confounded manual pickup setup; the direct API paths above were confirmed.
- No source files edited.
