# Test Pass 1 (fresh, test-only)

Date: 2026-12-28  
Scope: static smoke via `tests/cdp.py` harness against `/index.html` (headless Chrome). No `src/` files changed.

## What was exercised

- Boot → title screen → Start Story → intro cutscene skipped → playing.
- Basic movement (D key) on foot.
- Shooting input (mouse click / simulated mouse-down + update) with and without weapon.
- Weapon pickup + ammo pickup (real spawned pickups) and manual repro scenarios for prior ammo bug.
- Car entry/drive/exit attempt.
- Store robbery minigame: open, actions 1-4 (threaten/scare/grab/exit), timer, payout, fail path, post-minigame movement.

Artifacts: `tests/artifacts/test-pass-1.json`, `tests/artifacts/test-pass-1b.json`, screenshots `tests/artifacts/p1_*.png`, `tests/artifacts/p1b_*.png`, `tests/artifacts/p1c_*.png`, `tests/artifacts/p1d_car.png`, `tests/artifacts/p1e_fail.png`.

## Results (requested focus)

### Boot / start / skip cutscene / movement / shooting / car entry
- **PASS** Boot/title/start: `NC.Game.state` went `title` → `cutscene` (intro) → `playing`; `NC.Story.skipCutscene()` worked.
- **PASS** Movement: player moved on `KeyD` (`x: 320 -> 322.905`, `y` unchanged) while playing.
- **PASS** Shooting: with no weapon, click produced no shots/bullets. After equipping weapon, mouse press fired (`shots 0->2`, ammo `10->8`; simulated input also fired). Firing is handled in player update from input state (`src/player.js` update, weapon fire path around `_startReload/_finishReload` and fire timer fields; no `_tryFire()` method exposed).
- **PASS (partial)** Car entry: pressing `E` near a car entered it (`inCar=true`, car id/kind set, speed non-zero) and driving updated position.
- **FAIL** Car exit via `E`: after entering a stopped/moving car, tapping `E` did not exit (player remained `inCar=true`). Direct `NC.Player.exitCar()` did exit successfully. Code path exists (`src/player.js:705-709` consumes `KeyE` in-car and calls `exitCar(false)`; `src/player.js:581-608` `exitCar()` works). Observed in harness; likely input/consumption/timing issue or exit condition regression.

### Ammo system / weapon pickups (prior "stuck 12/0" confusion)
- **PASS** Real weapon pickup collected: spawned `pistol` pickup (`alive` -> false) gave player `common` Street Pistol with ammo (`ammo 10`, `reserveAmmo 20`, `ammoInMag 10`, `ammoReserve 20`).
- **PASS** Ammo pickup collected: ammo pack increased reserve (`10/20 -> 10/40`) and was consumed.
- **PASS** Prior 12/0-style repro (reserve empty, then ammo pickup): setting mag full / reserve 0 then collecting ammo pickup increased reserve (`reserveAmmo 0 -> 24`) and pickup was consumed. Reload then worked (`reloadT` started, after delay `ammo 10 / reserve 14`). This confirms the earlier "pickup doesn't increase reserve / stuck 12/0 confusion" is fixed in the tested path.
- **PASS** Same-tier weapon pickup no longer leaves reserve stuck at 0: manual same-tier pistol pickup at `12/0` was collected and reserve became >0 (`reserveAmmo 5`) (prior repro C reported no top-up). 
- **PASS** Unarmed -> weapon pickup works (SMG pickup granted weapon + ammo/reserve).
- **NOTE (minor mismatch)** Weapon def schema still inconsistent between systems: interactions weapon defs use `mag/ammoPack` (`src/interactions.js:23-31`, e.g. pistol `mag:12, ammoPack:24`) while player normalizes to `magSize/reserveMax` (`src/player.js:36-45,64-103`). After pickup, weapon object carried mixed fields (`mag:12, magSize:10, reserveMax:40`) and effective mag/ammo used `magSize=10`. Not a crash; can confuse tuning/UI expectations.

### Store robbery minigame
- **PASS** Minigame opens (store prompt/E path observed in runs; direct start also works): `activeRobbery` populated with name, timer, cash totals, intimidation/civilians, action buttons.
- **PASS** Actions 1-3 work (direct calls / key path in successful run): Threaten increased intimidation and opened register (`intimidation 34`, `registerOpen true`); Scare reduced civilians/timer pressure (`civilians 3->2`); Grab took cash in chunks (`49/60` then `60/60`).
- **PASS** Action 4 Exit works (Digit4 / direct `chooseStoreAction('exit')`): minigame closed, payout applied (`coins 0 -> 60` in full-flow run), returned to playing.
- **PASS** Timer/fail path works: forcing timer expiry ended minigame, returned to playing, no payout, heat increased (`heat ~0.86` after fail in debug run).
- **PASS** Post-minigame gameplay resumed: player could move after exit/fail.
- **OBSERVED ISSUE** Exit via `E` key during active robbery did not close the minigame in harness taps (minigame remained active), though code handles it (`src/interactions.js:1324-1329` calls `chooseStoreAction('exit')` on `KeyE`). `Digit4`/direct exit did work. Could be harness timing, but reproduced across runs; worth sanity-checking manually.

## Other notes / bugs

1. **Car exit key (E) not working in harness while car entry works** — likely player-input/consumption issue. See `src/player.js:705-709` (in-car E exit) vs observed `exitCar()` works directly.
2. **Minigame E-exit not observed to work via harness tap** — code present at `src/interactions.js:1324-1329`; `Digit4` works.
3. **Weapon stat/schema mismatch (interactions vs player)** — `src/interactions.js:23-31` vs `src/player.js:36-45,64-103`; mixed `mag/magSize` fields after pickup.
4. No JS console errors/exceptions captured during the focused runs (`console_errors=[]`, `exceptions=[]`).

## Bottom line

- Core loop tested: boot/start/skip/move/shoot/car-enter work.
- Ammo/pickup fix appears effective for the reported 12/0 / reserve-not-updating cases.
- Store robbery minigame core actions/timer/payout/fail/return-to-gameplay work.
- Main blocking-feeling issue observed: **cannot exit car with E** in harness (but `exitCar()` works). Minigame E-exit also did not trigger in harness (Digit4 did).
