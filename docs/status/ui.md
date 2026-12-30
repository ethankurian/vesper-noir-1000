# UI status (NC.UI)

## Files owned/changed
- `src/ui.js` — fixed pause/map key handling (P no longer pauses behind open map; Esc closes map/help cleanly), removed broken `showTitle` override tail, kept existing HUD/overlay logic.
- `css/ui.css` — **created** (was missing though linked by `index.html`). Styles title, HUD, minimap, full-map overlay, pause/help/dead-busted/won overlays, toasts/banners; pointer-events safe (HUD non-interactive, overlays/buttons interactive).

## API / behavior
- Public: `init()`, `update(dt)`, `toast(text,opts)`, `banner(kicker,title,sub,duration)`, `showWin(stats)`, `showTitle()`, `hideAll()` all exist and are safe before/after init (toast/banner queue pre-init).
- Title: `VESPER NOIR / 1000` over Sky scene, Start Story (`Audio.unlock()` guarded + `Game.startGame()`), How to Play, mute toggle. HUD hidden on title.
- HUD (playing/paused/dead/busted, dimmed when not playing): 6 wanted stars + `CLEAN` at 0, health bar, car name+HP+speed when in car, coins + `/1000` bar + bump/+toast on `coins:added`, objective chapter/title/text/progress from `Story.getObjective()`, weather/clock chip, interaction prompt from `Interactions.getPrompt()` with hold/progress bar, foot/car controls hint.
- Minimap (210x156 canvas, ~0.09s redraw): bay/land/roads, landmarks, Sal/banks (robbed/locked dim), mission marker pulse (`Story.getMarker()`), police blips (`Police.getBlips()`), player arrow.
- Full map (Tab/M toggle, non-pausing): larger labeled map with same entities; closes on Tab/M/Esc/button/backdrop; does not trap input.
- Pause: Esc/P toggles only in playing/paused (not cutscene/title/won). Resume/How to Play/Restart/Mute.
- Wasted/Busted: fine text (-25/-50), 2.6s countdown auto-respawn (`Game.respawn()` once) + immediate button.
- Won: `CASE CLOSED`, `1,000 COINS`, stats (time/cars sold/banks robbed/kills/deaths/busted), Play Again reloads via `Game.restart()`.

## Assumptions / notes
- Reads APIs guarded (`Game/Wallet/Police/Player/Story/Interactions/Weather/Audio/Cfg/World/Events`). No edits outside owned files.
- `hideAll()` is transient (cleared on next `update`) to match main's start/transition flow.
- No automated browser test run here (no node/headless harness in this pass); JS bracket sanity check passed for `src/ui.js`.
