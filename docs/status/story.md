# Story status (story agent)

## Files owned/edited
- `src/story.js` (minimal fixes)
- `css/story.css` (created; was missing though referenced by index.html)
- `docs/status/story.md`

## Fixes made
- **Ending double-fire guard:** `_finishStory()` now guards on `_finished || _endingPending` and sets `_endingPending` only (prevents duplicate ending trigger). Ending completion flag is finalized by `_finishCutscene()`.
- **Duplicate `story:finished` emit:** ending callback no longer emits `story:finished` directly when `Game.finishGame()` exists; `Game.finishGame()` is the single emitter/state transition. Fallback emits only if `finishGame` missing.
- **New-game ending state reset:** `startNewGame()` now clears `_endingPending`.
- **Boss storm re-assert (R4):** `_spawnBossFight()` sets `Weather.set('storm')` guarded (covers betrayal start and boss-step respawn rebuild). Ending still sets `Weather.set('rain')` guarded.

## Story flow (contract-aligned)
- M1: tagged Sabre (`m1`, 720,1004, PI, muscle, 45) spawned once; respawns if missing/destroyed. `car:sold` tag `m1` => +80 (`mission_m1`) then M2 cutscene/start.
- M2: Oracle (`m2`, 1410,848, PI/2, oracle, 160) spawned once; first entry adds heat +2 once (`Silent alarm — Oracle stolen`); sale completes M2.
- M3: First Meridian bank robbery detected via `bank:robbed bankId=firstMeridian` (active M3 only) => +1 heat, objective return to Sal's (r110). Reaching Sal's clears police (`Sal cooled the heat`) and completes M3.
- M4: evidence van (`m4`, 2030,840, 0, evidence, 160); first entry +2 heat once; sale completes M4.
- M5: entering Pier 9 yard (2070,2038 r130) spawns 6 collectors (hp55, enemy) once; all dead => +160 (`mission_m5`) once, completes M5.
- Final: unlock only when M5 done AND coins>=1000. If coins>=1000 before M5, one-time toast/banner "finish Crane's loose ends" (no unlock). Final call cutscene sets lighthouse marker/objective; reaching marker triggers betrayal cutscene, storm, Crane (~150hp) + 5 enforcers; all dead => ending cutscene => `finishGame()`. 1000 coins never deducted.
- Respawn: `onRespawn()` cancels cutscene DOM (safe no-op in normal play) and restarts current step only. Car missions keep/re-spawn tagged car as needed; M5 resets to yard-entry step and clears enemies; boss respawn rebuilds ambush (no duplicate via clear+spawn); completed rewards/heat-once flags preserved.
- Cutscenes: DOM in `#story-layer`, typewriter, Space/Enter/click advance, Esc skip, click-to-advance, skip drains chained cutscenes safely. `skipCutscene()` exposed.

## Deps/assumptions
- Guards all optional modules (`Events/Audio/UI/Wallet/Police/Weather/Game/Input/Combat/Vehicles/World`).
- Relies on Interactions emitting `car:sold` snapshot with tags and `bank:robbed {bankId,...}`; relies on main frame order (Interactions before Player) and no Interactions.reset() on respawn.
- Enemy AI uses simple chase/strafe + LOS shooting (≤~350px), arena leash; Combat targets registered/removed.

## Test evidence
- `node --check` unavailable; structural brace/string/comment check passed (`OK`) for `src/story.js`.
- Manual code review against CONTRACTS/STORY/QA (tag detection, M2/M4 heat once, M3 clear heat on return, M5 6 enemies/bonus once, final gate, boss/ending, respawn no-dup/no-regrant, storm/rain). No runtime browser run from this agent.
