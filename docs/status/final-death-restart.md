# Final death -> restart

## What changed
- `src/story.js`
  - Added `Story.isFinalShowdownActive()` (true only during final mission boss/showdown phase, not resolved/failed/finished).
  - Added `Story.onFinalShowdownFailed(kind)` to mark final failure and clean up final assault/enemies.
  - Reset final-failure flags on story reset/start.
  - Guarded `onRespawn()` so a final-showdown failure does not rebuild the boss fight.
- `src/main.js`
  - `Game.playerDown()` detects final showdown via `Story.isFinalShowdownActive()`; marks final-death lose path, emits game-over/fined event, sets dead/busted state, and does **not** do normal fine/respawn flow.
  - `Game.respawn()` forces `Game.restart()` when final-death lose is active (or showdown is active), preventing normal respawn.

## Result
- Death/bust during final showdown/boss fight no longer normal-respawns.
- Player gets lose state (dead/busted screen) and then restart is forced (auto-respawn timer/button both route to restart / page reload).
- Normal deaths/busts outside final showdown unchanged.

## Manual test
1. Start game, progress to final showdown (Chapter 6 boss fight).
2. Die or get busted during the showdown.
3. Confirm no respawn into fight; game reloads/restarts.
4. Die outside final showdown (earlier mission/free roam) and confirm normal respawn still works.
