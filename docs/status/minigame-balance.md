# Minigame / Heist Balance Status

## Files changed
- `src/interactions.js` (only)

## What was fixed/added
- **Store robbery minigame (end-to-end):** Press `E` at a store to start. Actions work: `1/T` Threaten, `2/C` Scare, `3/G` Grab register, `4/E` Exit. Timer ticks down; success pays out; failure triggers heat and no payout; exit returns to street. No stuck state (aborts on dead/busted/invalid player, clears on finish/reset).
- **Bank heists now use real minigames (no hold-circle-only):** Press `E` (or hold E) at an available bank marker to start a bank heist minigame. Same action system (control room -> grab vault cash -> exit) with bank-themed outcomes/messages.
- **UI compatibility:** exposed `getStoreMinigame/getStoreMinigameState` plus aliases (`getStoreRobbery/getRobberyMinigame/...`), action aliases (`storeAction/robberyAction/...`), and `startStoreRobbery/startBankRobbery`/minigame aliases. Minigame object includes UI-expected fields (`timer/timerMax`, `intimidation/threat`, `civilians/crowd`, `cash/cashGrabbed/cashMax`, `phase/state`, `name/storeName`).

## Difficulty scaling (by heist size)
### Stores (small)
- Easier/small jobs: **24s** timer (21s for slightly higher-value stores), low control needed (**20-28%** intimidation), bigger grab chunks, lower heat.
- Payout: existing store rewards (50-80) remain small.

### Banks
- **Harbor Savings (small bank):** 24s, control needed 25%, 55% grab chunks, lower heat (start 0.75 / success 0.8 / fail 1.6), reward 140.
- **Vesper Trust (medium):** 18s, control needed 42%, 45% grab chunks, medium heat (start 1.0 / success 1.1 / fail 2.2), reward 200.
- **First Meridian (big/story):** 14s, control needed 60%, 34% grab chunks, highest heat (start 1.25 / success 1.5 / fail 2.8), reward 260. Story availability/robbed behavior preserved.

## Notes / assumptions
- Kept E interaction contract (press E starts robbery/heist; bank also accepts hold-to-start for compatibility) but actual robbery is now a minigame, not a passive hold meter.
- Bank success emits `bank:robbed` with same core payload (`bankId`, `reward`, `story`) plus `tier` (safe extra field) so story flow remains intact.
- Failed/left bank heists can be retried after short cooldown (bank not permanently lost unless successful).
- No other files modified; changes are defensive (null/availability guards).
