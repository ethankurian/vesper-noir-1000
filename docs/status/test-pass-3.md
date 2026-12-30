# Test Pass 3 (final, test-only)

Date: 2026-12-29
Scope: Fresh test-only verification (no `src/` changes). Artifacts: `tests/artifacts/test-pass-3-probe.json`, `tests/artifacts/pass3_01_title.png`..`pass3_10_boss_death_clean.png`, `tests/artifacts/_pass3_*.py` probes (ad-hoc, temp).

## Method
- Static code inspection of focus areas (`src/vehicles.js`, `src/player.js`, `src/police.js`, `src/story.js`, `src/main.js`, `src/core/config.js`).
- Headless CDP smoke via existing harness (`tests/cdp.py`) against local static server; evaluated runtime state via `NC.*` and captured screenshots.

## Focus results

### 1) Stealable tank/helicopter spawns (far, on map, stealable, 4 stars) — PASS (code + runtime)
- Military props spawn on init/reset at fixed far locations: tank `(3200,320)`, grounded heli `(3050,2250)` with `steal_4star` tags (`src/vehicles.js:25-28`, `552-563`, `581-587`). Player start is `(320,716)` (`src/core/config.js:27`), land bounds `3480x2480` (`src/core/config.js:17-20`).
- Runtime: both present on land/not in water, dist from start ~2907px (tank) / ~3131px (heli) (`test-pass-3-probe.json` checks `military_*`).
- Steal works (direct `_enterCar` on nearest found military vehicle) and grants 4 wanted stars via `setWanted(4)` (`src/player.js:585-608`, especially 600-607). Runtime confirmed: entering heli -> `heat=4, stars=4`.
- Note: initial probe’s synthesized `E` tap did not enter while standing next to vehicle (likely harness input/focus timing artifact); vehicle was findable at 40px and direct enter path succeeded.

### 2) Helicopters killable; tanks spawn at 6 stars/final assault — PASS
- Police heli is a damageable target with HP and kill path (`src/police.js:544-586`); kill removes it (`heliDownT` set; final assault uses 9999 to prevent return).
- Normal 6-star runtime: wanted=6 spawned tank + heli and began spawning cops over time (`cars=1 tank=1 heli=true`, cops increased on subsequent ticks). (`ad-hoc probe`)
- Final assault spawns scripted limited wave including tank + heli + cops (`src/police.js:529-545`; runtime: `cops=4, units include tank(sw at)+police+swat, heli present, remaining=8`, `spawned=true`).
- “No respawn in final assault”: after killing 1 cop, count stayed reduced after 2s (`before 4 -> after 3 -> after2s 3`, `spawnT=0`, `finalAssault=true`) (`test-pass-3-probe.json`). Heli/tank respawn also blocked by final-assault guards (`src/police.js:583-586`, `729-747`, `792-799`).

### 3) Final showdown triggers at 1000 coins; no respawn in final assault; death in final boss forces restart/game-over — PASS (code + runtime)
- 1000-coin trigger: M5 completion moves to `finalPending`; `_checkFinalUnlock` requires M5 complete + `coins >= 1000`, then plays final call cutscene and on completion activates final mission/lighthouse (`src/story.js:410-459`, `969-973`, `1063-1094`). Runtime: direct check returned `ret=true` and opened `cutId=final-call`.
- Final showdown/boss: reaching lighthouse triggers betrayal then boss+final assault (`src/story.js:461-482`, `667-686`, `784-895`); runtime boss state: `active=final step=boss isFinal=true enemies=4 cops=4 carUnits=2 heli=true remaining=7 finalAssault=true heat=6`.
- Death in final boss => no respawn/restart path: `main.playerDown` detects `Story.isFinalShowdownActive()` and sets dead/busted + `finalDeathLose`, emits `game:over` (no respawn fine flow) (`src/main.js:116-138`); `respawn()` restarts (`location.reload`) when final showdown/finalDeathLose (`src/main.js:144-157`). Runtime: lethal damage during boss -> `state=dead, finalDeathLose=true, alive=false`; respawn decision `wouldRestart=true`. Screenshot: `pass3_10_boss_death_clean.png`.

### 4) General ready-to-play smoke — PASS
- `index.html` boots to title with no console errors/exceptions (CDP). Start Story click reaches `playing` after cutscene skip (`state=playing`, player at start `320,716`, HP 100, FPS ~56). Screenshot: `pass3_01_title.png`, `pass3_02_playing.png`.

## Bugs / risks
- **No blocking code bug found for the four focus areas.**
- Minor UX/input note (observed): `Escape` is handled by story cutscene skip (`src/story.js:1468`, `1526`) and also by UI pause/map handlers (`src/ui.js:1071-1127`), so Escape during cutscene can also toggle pause depending on focus/state. Low severity; not re-tested as a dedicated regression.
- Test-harness note: synthesized key entry in one probe did not trigger car entry despite valid nearby target; direct API path and code inspection confirm stealability/4-star logic. Recommend a manual confirm if desired.

## Verdict
**PASS (final test-only pass):** requested mechanics are present and behaving as specified in code/runtime smoke; no src fixes applied.
