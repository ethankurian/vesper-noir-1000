# THE END UI

## Scope
- Edited only: `src/ui.js`, `css/ui.css`
- Status doc: `docs/status/the-end-ui.md`

## What changed
- Enhanced the existing win overlay into a big noir **THE END** screen (kept existing win-overlay flow/hooks: `showWin()`, `game:state -> won`, `_renderWin()`).
- Win screen now presents:
  - Story-complete kicker/eyebrow (`STORY COMPLETE · VESPER CITY` / `THE LEDGER IS OPEN`)
  - Large `THE END` title
  - Coins summary (`<coins> / 1000 COINS`, pulled defensively from game/player/stats)
  - Story-complete subtext
  - Existing stats summary block (time, cars sold, banks robbed, kills, deaths, times busted)

## Buttons
- **Replay Again** (primary): calls `NC.Game.restart()` when available; falls back to `window.location.reload()`.
- **Close Browser Tab** (ghost): calls `window.close()`; after a short delay shows fallback message: `You can close this tab now.` (for browsers that block tab close).

## Styling
- Added polished noir treatment for the end screen in `css/ui.css` (larger hero title, gold accent glow, framed panel, centered actions, fallback message styling, small-screen sizing tweak).
- Did not remove existing win overlay logic/classes; extended them.

## Notes / verification
- JS syntax check passed (`node --check src/ui.js`).
- No other gameplay/state logic files were modified.
