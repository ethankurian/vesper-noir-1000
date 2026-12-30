# Minigame / Interaction Test Report

Date: 2026-03-28
Tester: subagent (CDP/headless Chrome via `tests/cdp.py`)

## Scope
- Boot game, start story, skip cutscene.
- Teleport to a store, trigger store robbery minigame, exercise actions (threaten/scare/grab/exit), confirm payout + state reset.
- Sanity-check bank hold-E robbery still works at Harbor Savings.

## Environment / Method
- Used existing CDP harness (`tests/cdp.py`, `Harness`) against `index.html` on local static server.
- Headless Chrome rAF was throttled in this session (confirmed: `requestAnimationFrame` did not advance naturally during probe), so deterministic validation used manual frame pumping (`NC.Game._frame(...)`) after real DOM key events. One earlier natural-run pass also showed the same store-minigame behavior.
- Artifacts:
  - `tests/artifacts/minigame_test.json` (automated run log)
  - `tests/artifacts/mg_01_title.png` ... `mg_09_final.png` (natural-run screenshots)
  - `tests/artifacts/mg_bank_harbor_pass.png`
  - `tests/artifacts/mg_store_exit_pass.png`

## Results

### Store robbery minigame — PASS
Tested at `Motel Office — Northgate` (`store_motel_24_22`, 96.5,171, reward 70) (store defs: `src/interactions.js:44-52`).

| Step | Result | Evidence |
|---|---|---|
| Teleport to store, prompt shown | PASS | prompt: `E / Rob Motel Office — Northgate (+70)` |
| E opens minigame | PASS | `activeRobbery.active=true`, timer/cashTotal initialized (`startStoreRobbery` `src/interactions.js:833+`, trigger `src/interactions.js:1374-1383`) |
| Threaten (`Digit1`) | PASS | intimidation 0→28, `registerOpen=true`, message/log updated (`chooseStoreAction('threaten')` `src/interactions.js:1116-1137`) |
| Threaten again (`KeyT`) | PASS | intimidation 28→56 |
| Scare (`Digit2`) | PASS | civilians 3→2, timer gained (`chooseStoreAction('scare')` `src/interactions.js:1138-1155`) |
| Grab (`Digit3`) | PASS | cashGrabbed 0→32/70 (`chooseStoreAction('rob/grab')` `src/interactions.js:1156+`) |
| Grab again (`KeyG`) | PASS | cashGrabbed 32→64/70 |
| Exit (`Digit4`) | PASS | `activeRobbery=null`, `isBusy()=false` (`chooseStoreAction('exit')` -> `_finishStoreRobbery` `src/interactions.js:1188-1245`) |
| Payout credited | PASS | coins 0→64 (== grabbed) via `NC.Wallet.add(grabbed,'store_loot')` (`src/interactions.js:1218-1228`) |
| Store state reset/locked out | PASS | store `looted=true`, `cooldown~9999`, `alarmed=false`, progress 0 (`src/interactions.js:1201-1217`) |
| Player can move after exit | PASS | dx ~120px on manual-pumped D-hold; `isBusy()` false; player lock is `NC.Interactions.isBusy()` (`src/player.js:530-535`, `src/interactions.js:390-392`) |

### Bank hold-E (Harbor Savings) — PASS
- Harbor Savings marker: (750,1996), reward 140 (`src/interactions.js` fallback/world bank data; runtime marker confirmed).
- Held `E` at marker with frame pumping: progress/alarm triggered, payout 0→140, bank status `robbed`, alarm true.
- Confirms bank hold-E path still works (`src/interactions.js:1328-1373`, `_robBank`/`_buildBanks`).

## Bugs / Notes
- **No gameplay bug found in store minigame or Harbor bank hold-E.** Core flow works.
- **Test-harness note (not game bug):** In this headless session, natural `requestAnimationFrame` ticking was throttled/suspended; tests that relied on real-time rAF saw no movement/progress. Manual `NC.Game._frame` pumping confirmed the real logic passes. The earlier natural-run minigame steps also passed before throttling became apparent.
- **UI wiring note (checked, not broken):** `UI._storeAction` (`src/ui.js:646-665`) looks for `storeAction/minigameAction/...`; `Interactions` exposes these aliases (`src/interactions.js:1084-1093`) in addition to `chooseStoreAction/handleStoreInput` (`src/interactions.js:1076-1083`). Interactions also handles minigame input internally during update (`src/interactions.js:1299-1339`). No mismatch observed at runtime.
- **Minor test artifact:** an intermediate manual-pump script sent taps without frame-stepping between keydown/keyup and missed actions; a corrected pump-per-action script passed fully. Not a product issue.
- **Console:** only favicon 404 noise observed (no gameplay exceptions).

## Files inspected (pointers)
- `src/interactions.js:44-52` store defs
- `src/interactions.js:390-392` `isBusy()`
- `src/interactions.js:833-889` store robbery start/state/input
- `src/interactions.js:1084-1155` action aliases + threaten/scare logic
- `src/interactions.js:1156-1245` grab/exit/payout/reset
- `src/interactions.js:1299-1390` minigame update, E prompt, bank hold-E
- `src/player.js:530-535` minigame movement lock (`Interactions.isBusy()`)
- `src/ui.js:560-760` store minigame UI wiring/render
- `tests/cdp.py` CDP harness
