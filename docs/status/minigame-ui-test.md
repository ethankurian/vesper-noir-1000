# Minigame UI test/status (store + heist-ready)

## Ownership
- Edited only: `src/ui.js`, `css/ui.css`
- Status file: `docs/status/minigame-ui-test.md`

## What was verified (static)
- `src/ui.js` brace/paren balance check: OK (no unclosed blocks).
- Reviewed minigame UI code paths for: popup build, per-frame sync, key handling, button actions, result display, local fallback, and external Interactions API dispatch.

## Changes made
- **Store/bank robbery popup clarity (`src/ui.js`, `css/ui.css`):**
  - Added explicit difficulty badge + meta line: `SMALL/MEDIUM/BIG HEIST` (derived from payout/reward; bank/vault kinds treated as big heist).
  - Shows payout and cops ETA in meta (`Payout $...`, `Cops ~Xs`) so harder/richer targets are obvious.
  - Timer made clearer: `COPS ARRIVE IN` label, larger timer text, stronger low-time warning color.
  - Action feedback improved: status line color-codes success/warn/fail cues and gives clearer "grab now / need intimidation/control" guidance.
  - Result panel made explicit: `GETAWAY SUCCESS` / `BUSTED — COPS ARRIVED` / `BAILED OUT` with cash outcome summary.
- **Keyboard/button reliability (`src/ui.js`):**
  - Number keys supported: `1-4` and numpad `1-4` for actions (threaten/crack, scare/control, grab, exit).
  - `Esc`/close works; `Enter/Space` dismiss result; `E` exits during local minigame and is swallowed while popup active to prevent conflicts.
  - Buttons wired to same action dispatcher as keys.
  - External Interactions minigame support: dispatches `chooseStoreAction`/`handleStoreInput` (plus existing action names). For the real Interactions minigame (which polls input itself) keydown avoids double-fire while still preventing default; for local fallback UI dispatches actions directly.
  - Added result-hold snapshot so if an external minigame clears immediately on finish, the UI still shows a brief success/fail result.
- **Bigger heist/minigame-ready UI (`src/ui.js`):**
  - Popup is generic/defensive for store or bank/vault/heist minigames (kind detection, adapted labels: crack/control/vault cash vs threaten/scare/register).
  - Added defensive getters for bank/heist minigame (`getBankMinigame/getHeistMinigame`, flags/objects).
  - Bank hold prompt (vault crack) now labels heist size and payout when bank data is available.

## Notes / limits
- No browser runtime executed in this environment (no GUI run). Verification is static/code-path review + JS brace balance check.
- Did not edit `src/interactions.js` / `src/input.js`; UI remains defensive to existing/future minigame APIs.
- Existing behavior preserved (local store fallback still works; external minigame API paths kept).