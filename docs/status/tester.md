# Tester Report — Vesper Noir: 1000

**Date:** 2026-12-28  
**Scope:** Static contract checks + runnable smoke tests (no product code edited).  
**Env:** macOS (darwin), Python 3.13 available, Node not installed, Playwright not installed. Used built-in CDP harness (`tests/smoke.py` / `tests/run_ui.py --quick`) with system Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`).

## Test run

Command: `python3 tests/smoke.py` (quick mode; skips long decay waits)  
Result: **7 PASS / 7 FAIL / 3 BLOCKED** (16.8s). Report: `tests/artifacts/report.json`, screenshot: `tests/artifacts/title.png`.

### Smoke results
- PASS: `modules_page_load`
- PASS: `core_unit (config/world/wallet/util)` (CFG/World/Input/Util/Wallet/Camera present; 8 landmarks; banks [firstMeridian 260, harborSavings 140, vesperTrust 200])
- PASS: `input_unit (synthetic keydown/consume)`
- PASS: `module_apis_smoke` (present modules init/draw/heat etc. smoke)
- PASS: `weather_cycle/set (rain/drizzle/storm/fog/clear)` (getState numeric rain/fog/flash/label observed)
- PASS: `title_visible` (VESPER + 1000 + "START STORY" button visible)
- PASS: `wanted_heat 0..6 cap6+decay-hidden` (cap at heat 6/stars 6 confirmed; decay/state sequence observed)
- FAIL: `index_load_zero_console_errors` — 2 console errors at boot (see defect D1)
- FAIL: `start+skip` — harness could not complete start/skip flow (blocked by D1 / broken story init)
- BLOCKED: `player_moves/aims/shoots` (state remained `title`; needs playing)
- BLOCKED: `steal/enter_car+drive` (state remained `title`)
- FAIL: `sell_car_at_Sals (debug teleport + E)` — "no car to sell" (no playing session)
- BLOCKED: `bank_vault hold-E robbery` (state remained `title`)
- FAIL: `story_progression` — `[Errno 32] Broken pipe` (CDP connection dropped after earlier failure)
- FAIL: `water_collides` — `[Errno 32] Broken pipe`
- FAIL: `60fps_sanity+pixels` — `[Errno 32] Broken pipe`
- FAIL: `final_console_errors` — includes D1 error

> Note: the Broken pipe failures occurred after the initial Story.init exception; they are likely secondary to the page/session becoming unstable, but the root blocking issue is D1.

## Static checks (requested)

### 1) Script/load order / file presence
- **PASS**. `index.html` script order matches contract §1 exactly: core (`config.js`, `input.js`, `world.js`) → environment (`weather.js`, `water.js`, `roads.js`, `sky.js`, `buildings.js`) → gameplay (`combat.js`, `vehicles.js`, `player.js`, `civilians.js`, `police.js`, `interactions.js`, `audio.js`, `story.js`, `ui.js`) → `main.js`. CSS refs `css/base.css`, `css/ui.css`, `css/story.css` all exist. All referenced JS/CSS files exist.

### 2) Key APIs present (static)
- **PASS (present by symbol/name).** `Game.startGame/respawn/playerDown/finishGame/setState/togglePause` (`src/main.js`). `Wallet.reset/add/fine` (`src/core/config.js`). `Story.startNewGame/onRespawn/getObjective/getMarker/skipCutscene/isMissionActive/hasCompleted/getChapter/getMood` (`src/story.js`). `Interactions.reset/getPrompt/update/draw/getBanks` (`src/interactions.js`). `Player.reset/respawn/update/draw/takeDamage/heal/getPos/isOnFoot` (`src/player.js`). `Police.reset/clear/getStars/getHeat/addHeat/setWanted/isWanted/getUnits/getBlips/getState/update` (`src/police.js`). `Vehicles.reset/spawn/removeByTag/findByTag/getAll/getNearest/update/draw` (`src/vehicles.js`). `UI.init/update/toast/banner/showWin/showTitle/hideAll` (`src/ui.js`). `Audio.init/unlock/update/sfx/setMusic/setEngine/setSiren/setAmbience/toggleMuted/isMuted/setMuted/getState` (`src/audio.js`).
- **Caveat:** Story has required API names but `init()` throws at boot (D1), so runtime availability is broken.

### 3) Main loop ordering
- **PASS**. `src/main.js` `update()` (playing): `Civilians.update` → `Vehicles.update` → `Interactions.update` → `Player.update` → `Police.update` → `Story.update` → `Combat.update` → `Buildings.update` → `Roads.update`, then camera follow, `Input.endFrame()` in frame. Interactions is before Player (E-consume order satisfied).

### 4) Respawn preserves progression (R1)
- **PASS (static).** `Game.startGame()` resets: `Audio.unlock, Wallet.reset, Combat.reset, Vehicles.reset, Civilians.reset, Player.reset, Police.reset, Interactions.reset, Weather.set('rain')`, then `Story.startNewGame()`. `Game.respawn()` (dead/busted only) applies fine via `Wallet.fine` in `playerDown()` (25 wasted / 50 busted) and then calls only `Player.respawn()`, `Police.clear('respawn')`, `Story.onRespawn()`, sets state playing. It does **not** reset Wallet/Interactions/Vehicles/Civilians/mission progress. `Story.onRespawn()` preserves `_completed`, preserves M3 robbed state (`_bankRobbed` kept for return step), respawns mission car only when missing, rebuilds boss/enemies for current step.

### 5) Weather cycle/hold reset (R4) + story storm/rain
- **PASS (static) / minor nuance.** `Weather.set(type, opts)` applies preset, resets `S.elapsed=0`, sets duration (35–60s), sets `hold=!!opts.hold` (default false), emits `weather:changed`. Manual `set()` therefore resets the auto-cycle timer (prevents immediate override), though it does not force hold unless `opts.hold` is passed. `Weather.reset()` returns to rain and emits change. Story uses `NC.Weather.set('storm')` on final boss/betrayal path (`src/story.js:434,634`) and `NC.Weather.set('rain')` on ending (`src/story.js:454`). 

### 6) Car sale snapshot includes tags
- **PASS**. `Interactions` sale path snapshots before removal: `{ id, kind, name, value, tags: Array.isArray(car.tags)?car.tags.slice():[], data: {...car.data} }` and emits `car:sold { car: snapshot, price, atSal:true }` (`src/interactions.js:309-345`).

## Defects

### D1 (P0, blocking) — Story.init throws: missing `_wireListeners`
- **Evidence:** console error on boot: `[main] Story.init TypeError: this._wireListeners is not a function` at `src/story.js:214` (from smoke run / `index_load_zero_console_errors` and `final_console_errors`).
- **Cause:** `init()` calls `this._wireListeners()` (`src/story.js:214`) but no `_wireListeners` method is defined anywhere in `src/story.js` (`rg` finds only the call).
- **Impact:** Story init fails; event wiring for `car:sold` / `car:exploded` / `bank:robbed` (lines after the throw in `init()`) is never installed. `startNewGame()` also calls `init()`, so story startup is broken. This blocks gameplay/story progression (smoke could not reach playing flow reliably).
- **Recommended fix (product code, for owning agent):** either implement `_wireListeners()` (wiring the Events handlers) or remove the call and keep the existing guarded wiring. Ensure init is idempotent and does not throw.

### D2 (P2, observation) — Possible duplicate `story:finished` emission
- **Evidence (static):** `Game.finishGame()` emits `story:finished` (`src/main.js:141`) and sets won; Story also emits `story:finished` on boss resolution/end path (`src/story.js:460/464`). 
- **Impact:** Low; listeners may see duplicate finished event.
- **Recommended fix:** keep a single source of truth (either main or story) or guard with a one-time flag.

### D3 (P2, test-harness observation) — CDP session broke after D1
- **Evidence:** after start/skip failure, subsequent tests failed with `[Errno 32] Broken pipe`.
- **Impact:** Limits automated coverage in this run; not a product defect by itself.

## Coverage limits / not verified at runtime
Due to D1 blocking the playing flow, the following were **not** runtime-verified in this pass: full start→M1..M6→win flow, car steal/drive/sell in live play, bank hold-E robbery in live play, pause/wasted/busted respawn overlays, cutscene DOM behavior, minimap/full-map rendering, audio gesture playback, performance soak (60fps) beyond the failed probe. Static checks for the requested R1/R2/R4/E-consume/tag-snapshot items pass.

## Overall
- **Static contract checks:** mostly PASS (script order, files, key APIs present, Interactions-before-Player, respawn progression preservation, weather set timer reset + storm/rain use, car:sold tag snapshot).
- **Runtime smoke:** **FAIL (blocked by D1 P0 Story.init exception).** Fix `src/story.js` missing `_wireListeners()` then rerun `python3 tests/smoke.py` and a manual browser QA pass for the P0 checklist.
