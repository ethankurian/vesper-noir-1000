# Death loses all coins

## Status
Done (main.js only).

## Change
- `src/main.js` `Game.playerDown(kind)`:
  - On wasted/busted, computes `allCoins = NC.Wallet.coins` and calls `Wallet.fine(allCoins, isBust ? 'bail' : 'medical_bill')`.
  - This removes **all** coins (not fixed 25/50). Uses `Wallet.fine` so wallet emits `coins:changed` as usual.
  - `game:fined` event still emitted with `{ kind: 'busted'|'wasted', amount: fine }` (amount is actual coins lost).
  - Respawn flow unchanged (`Player.respawn`, `Police.clear('respawn')`, `Story.onRespawn`, state -> `playing`).
  - Finish/stats logic unchanged.

## Notes / follow-up (out of ownership)
- `src/ui.js` `_renderDead()` hardcodes overlay copy as "VCPD bail — 50 coins" / "St. Jude’s cut — 25 coins". Functional coin loss is correct (all coins deducted), but the overlay text is now misleading. UI should be updated to reflect "all coins" / show the fined amount (it does not currently listen to `game:fined`).

## Verification
- Static code inspection of `playerDown` and `NC.Wallet.fine` (caps at current coins, emits coins:changed). No tests run.
