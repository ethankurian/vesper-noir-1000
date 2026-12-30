# Store minigame / placement / damaged-car pricing (status)

## Ownership
- Edited only: `src/interactions.js`

## Implemented
- **Damaged car = less coins (Sal's sale):** `Interactions._saleContext()` now scales sale price by condition (`hp / maxHp`). Pristine = 100%, damaged scales down to 25% floor (dead cars still unsellable). Prompt shows adjusted price + damaged %; sale toast notes damaged price.
- **Real store entrance placement:** stores are built from actual storefront buildings in `NC.Buildings.list` (kinds: store/diner/pawn/motel). Robbery point is placed at south facade entrance (`x + w/2, y + h + 18`) then nudged to a safe on-foot spot (sidewalk allowed, roads/solids/water avoided). Fallback fixed store defs retained (plausible block/landmark-adjacent coords).
- **Sensible pickup placement:** weapon/ammo/armor spawn points moved to alley/back-lot/landmark-service style coords (behind Vesper Grand, PD block, dockside alley, Pier 9 edge, etc.) with existing safe-spot validation.
- **Store robbery minigame (E at store entrance):** pressing `E` on foot at a non-looted store opens an in-world robbery minigame (internal active state, no game-state change). Player movement is blocked via `NC.Interactions.isBusy()` (player already checks this). Minigame has:
  - Timer (cops arrival countdown; pressure increases with civilians/panic).
  - Actions: **Threaten clerk** (`1`/`T`), **Scare civilians** (`2`/`C`, buys time / reduces room pressure), **Grab register** (`3`/`G`/`R`, needs intimidation/open register; can grab in chunks), **Exit** (`4`/`E`/`Enter`/`X`; Esc avoided to reduce pause conflict).
  - Success: grab cash then exit before timer -> coins added (`store_loot`), heat bump, escape-bonus window armed, store marked looted.
  - Fail: timer hits zero -> cops arrival/fail, heat spike, no payout.
  - Leave with no cash -> exits safely.
- **APIs exposed for UI/main:** `isBusy()`, `getStoreMinigame()` / `getStoreMinigameState()`, `startStoreRobbery(store)`, `chooseStoreAction(action)`, `handleStoreInput(key)`.
- **Popup rendering:** minigame popup is drawn in screen-space overlay by `Interactions.draw()` when active (dim backdrop, timer bar, stats, message, clickable/keyboard-labeled buttons).
- **Events/SFX:** emits `store:robberyStarted`, `store:threaten`, `store:scare`, `store:cashGrabbed`, `store:robbed`, `store:robberyFailed`, `store:robberyExited`; uses existing sfx/toast/heat/wallet hooks (guarded).

## Notes / integration
- No other files changed (per ownership). Main/UI/player already compatible patterns: player checks `isBusy()`; main draws interactions.
- Syntax check: `jsc` parsed `src/interactions.js` fully (runtime-only `window` reference after parse), indicating no JS syntax errors.
- Not browser playtested in this run (no GUI run). Visual/layout of popup uses fixed 1280x720 view coords.
