# Final Ending / 1000-Coin Showdown Status

## Files changed (ownership respected)
- `src/story.js`
- `css/story.css`
- `docs/status/final-ending.md` (this status)

No other source files were modified.

## What was implemented
- **Trigger:** Existing final-sequence gate remains story-consistent: at **1000 coins** (after M5 / "appropriate mission conditions met") the final call unlocks; reaching St. Jude Lighthouse triggers the betrayal/final showdown. The 1000-coin condition is the unlock trigger (and is still messaged in-objective/toasts).
- **Final showdown (moderately hard, winnable with good weapons+armor):**
  - 6-star pressure via `NC.Police.setWanted(6)` (defensive).
  - Limited assault, **no respawns**: story arms the wave, then locks spawns (`Police.spawnT=99999`, defensive `noRespawn/finalAssault/spawnDisabled` flags set). Desired limited set is capped/moderate (cops/vehicles/heli; extras pruned defensively).
  - Crane + 3 enforcers (story enemies) remain as the noir boss core; combined with the limited police/air assault this is the final boss fight.
  - Objective shows remaining units (Crane crew + cops/vehicles/heli) and states "no respawns".
- **Win condition:** survive without dying and eliminate every last unit (all story enemies dead AND all final assault police/air units dead after assault is armed). On death/busted, `onRespawn()` resets the boss step and rebuilds a fresh limited assault attempt (no completed rewards re-granted).
- **Ending:** existing cutscene system (`playCutscene`, `variant:'ending'`, skip-safe). Final cutscene is a Mara Voss noir wrap-up, ends with "THE END...", then calls `NC.Game.finishGame()` (which emits finished/won state for UI). Weather returns to rain.
- **THE END screen prompt:** added a small story-owned end card (in `#story-layer`) after finishGame with **Replay** (`NC.Game.restart()`/reload fallback) and **Close Tab** (`window.close()` with manual-close fallback note). This satisfies the requested replay/close-tab choice while staying within owned files.
- **Defensive/compat:** all Police/Audio/Weather/Game calls guarded; no-police fallback does not block ending; cutscene skip drains callbacks; end card hidden on new game.

## Tuning notes
- Moderately hard: limited police wave + Crane crew, no respawns, but not full endless 6-star pressure.
- Winnable with good weapons/armor: finite enemy count, clear objective, assault can be cleared by eliminating units.

## Quick validation
- `node --check` not available in this shell; basic JS brace/paren balance check passed (`balanced`).
- Manual code-path review: trigger -> betrayal cutscene -> assault spawn/lock -> kill-all -> ending cutscene -> finishGame() -> end card.
