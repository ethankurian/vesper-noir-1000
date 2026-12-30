# Store Minigame UI Status

## Ownership
- Edited only: `src/ui.js`, `css/ui.css`, `src/audio.js`

## What was added
- **Store robbery popup overlay** (`#ui-layer` inside `.vn-ui`) in `src/ui.js`:
  - Built by `_buildStoreMinigame()` and appended during UI build.
  - Shows: store name, noir scene text, cops-arrival countdown timer bar + numeric seconds, intimidation/crowd/register status bars, action buttons, hint row, and result panel.
  - Actions: `[1] Threaten Clerk`, `[2] Scare Civilians`, `[3] Grab Register`, `[4] Exit` (also close button).
  - Keyboard shortcuts while minigame active: `1-4` / numpad `1-4`, `Esc` (bail/close), `Enter/Space/Esc` to dismiss result. `E` is swallowed while active to avoid conflicts.
  - Result states shown: escaped with cash, cops arrived, fled empty/bail out; then closes (auto-close for local fallback, manual dismiss supported).
- **UI update/polling**:
  - `update()` now calls `_syncStoreMinigame(dt)` each frame (HUD-visible states).
  - Polls Interactions defensively for active minigame state.
  - Normal prompt is hidden while minigame is active.
- **Defensive Interactions API support**:
  - State getters: `getStoreMinigame()`, `getStoreRobbery()`, `getRobberyMinigame()`, `getRobbery()`, `getMinigame()`, or properties `storeMinigame`/`robberyMinigame`/`minigame`; also `isStoreMinigameActive()`/`isRobberyActive()`.
  - Action dispatch tries: `storeAction(action)`, `robberyAction(action)`, `doStoreAction(action)`, `minigameAction(action)`, `handleStoreAction(action)`, `storeMinigameAction(action)`.
  - Close tries: `closeStoreMinigame()`, `exitStoreRobbery()`, `endStoreRobbery()`, `closeRobbery()`.
  - Start tries (fallback trigger): `startStoreRobbery()`, `startStoreMinigame()`, `openStoreMinigame()`, `beginStoreRobbery()`.
  - Accepts flexible field names (`timer/timeLeft/copsTimer/remaining`, `intimidation/threat`, `civilians/crowd/scare/panic`, `register/cash/loot`, `phase/state`, etc.).
- **Local fallback minigame (works even without Interactions minigame API)**:
  - If no external minigame API is present, pressing `E` at a store loot prompt starts a local popup minigame.
  - Local flow: threaten/scare build meters, grab pays register cash (scaled by intimidation/crowd), exit escapes/flees, timer expiry = cops arrived (or getaway if cash already grabbed).
  - On local cash grab: uses `grantStoreLoot`/`payoutStoreRobbery`/`completeStoreRobbery` if present, else falls back to `NC.Wallet.add` + marks store looted + emits `store:robbed` + adds heat.
  - Local mode resets underlying store hold progress while active to avoid conflicting with hold-to-loot.

## Styling
- Added noir-styled popup CSS in `css/ui.css` (`.vn-storemg*`): dark panel, amber/red accents, timer/crowd/intimidation/register bars, action buttons, result overlay, responsive layout.
- Popup is pointer-events enabled (UI root is pointer-events none).

## Audio
- Added missing SFX cases in `src/audio.js`: `threaten`, `door`.
- Added throttle entries for `threaten` and `door`.
- Existing used SFX already present: `alarm`, `loot`, `coin`, `click`, `empty`.

## Small integration fix (requested)
- Updated dead/busted overlay text in `src/ui.js` to reflect full-coin loss:
  - Busted: `All coins seized by VCPD`
  - Wasted: `You lost all your coins`

## Notes / constraints
- Did not edit `src/interactions.js` (outside ownership). UI is defensive and supports both an external minigame API and a local fallback.
- JS brace balance check passed for `src/ui.js` and `src/audio.js`; `node` not available in shell for `--check`.
