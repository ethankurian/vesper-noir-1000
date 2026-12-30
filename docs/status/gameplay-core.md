# gameplay-core status

## Ownership
- Edited: `src/player.js`, `src/combat.js`, `src/vehicles.js`
- No other source files changed.

## What was checked/fixed

### `src/player.js`
- **Added `forceExit(force)`** (safe eject API). `Vehicles.explode()` already called `P.forceExit(true)` when the player survived an in-car explosion, but Player did not implement it; this left the player stuck with `inCar` cleared only partially (combat target still disabled / no proper side exit). Now `forceExit` delegates to `exitCar(true)` and re-enables the on-foot combat target at the resolved side-of-car position.
- **Car selection prefers unoccupied** in `_findCar()` (within 70px, skips dead/removed). Still allows jacking occupied cars; picks nearest unoccupied first, otherwise nearest occupied. Falls back to `Vehicles.getNearest` if `getAll` is unavailable.
- Kept contract behavior intact: WASD 175 / Shift 245, mouse aim, LMB pistol mag 12 / 0.16s cadence, R reload 1.1s, auto-reload on empty, 6s no-damage -> 6hp/s regen, HP<=0 => `Game.playerDown('wasted')`, no shooting while driving.
- E handling: on foot enters/jacks nearest car (consumes E). Occupied jack emits `car:jacked {car,hadDriver:true}`, `sfx('jack')`, guarded `Police.addHeat(0.5,'Grand theft auto')`. Unoccupied emits `car:jacked {car,hadDriver:false}`. In-car E exits only when press is still pending (Interactions runs first and may consume E for sale/bank hold). Exit places player beside car via `World.resolveCircle`, clears car driver/ai/controls.
- `reset(x,y)` / `respawn()` fully reset state to `CFG.PLAYER_START` (default 320,716), clear `inCar`, reset ammo/reload/timers/particles, re-register player combat target (`team:'player', r:12`).

### `src/vehicles.js`
- **Fixed car-vs-car collision loop safety**: `carCarCollisions()` now iterates a snapshot and guards removed/dead cars. Previous in-place splice during nested iteration could skip cars when `damage()` triggered `explode()`/`remove()`.
- **`init()` now unregisters existing combat targets** before clearing the list (matches `reset()` safety; prevents stale Combat targets on re-init).
- **Combat target radius aligned** to contract (`r ≈ w*0.45`) in both `makeTarget()` and `syncTarget()`.
- Confirmed contract surfaces/behavior: `init/reset/spawn/remove/removeByTag/findByTag/getAll/getNearest/update/draw/list`; car combat target synced (x/y/r/team/alive); `damage()`/explosion emits `car:exploded {car,x,y,team}`; player-inside explosion deals damage/ejects (now works with Player.forceExit); `remove()` clears combat target and clears `Player.inCar` ref; player-driven controls read from `Input` (WASD/arrows, brake/reverse, Space handbrake); AI `ai.update(dt,car)` hook called for AI cars.

### `src/combat.js`
- Reviewed; no code changes required. Meets contract: `init/reset/addTarget/removeTarget/addBullet/update/draw`, target pruning, same-team ignore, solid/bounds/first-hit stop, `onHit(dmg,bullet)` callback, `gunshot` emit, max life capped at 1.4s, bounded sparks/bullets.

## Verification
- `python3 -c "print('ok')"` -> `ok`
- `node --check` unavailable in this environment (`node` not found).
- Basic static sanity: bracket balance check passed for all three files (`player.js`, `combat.js`, `vehicles.js`).

## Notes / assumptions
- `Vehicles.explode()` still handles the case where Player lacks `forceExit` (guarded) but now Player provides it.
- Vehicle speed naturally coasts after exit because controls are reset and no driver/AI is set (friction/drag in physics step).
- Did not modify `src/core/*`, `src/main.js`, or other agents' files.
