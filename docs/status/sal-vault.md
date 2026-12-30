# Sal's Vault (safe coin storage)

## What was added
- Added a **Sal's Vault** interaction point in Sal's Scrapyard (offset from the sell-car zone) in `src/interactions.js`.
- Player can **deposit 50 / deposit ALL** and **withdraw 50 / withdraw ALL** while standing on the vault marker.
  - `E`: deposit 50 (or less if wallet has less)
  - `Shift+E`: deposit ALL wallet coins
  - `Q`: withdraw 50
  - `Shift+Q`: withdraw ALL vault coins
- Prompt/UI text shows vault balance + wallet balance and controls.
- Vault balance is stored in `Interactions.vaultBalance` (runtime state), reset on new game (`init`/`reset`).
- Vault coins are **not** lost on death/busted because death only fines wallet coins (`main.js`); vault balance is separate and untouched.
- Added a small in-world vault marker/icon (safe box + ring + "SAFE/SURVIVES DEATH" label) near Sal's yard.
- Defensively registers a `salVault` landmark (if world landmarks exist) for map/minimap visibility.

## Files changed
- `src/interactions.js` — vault state, deposit/withdraw logic, prompt handling, world marker drawing.
- `src/main.js` — clarified death fine only affects wallet (vault safe) + debug snapshot/overlay includes vault balance.

## Notes / quick manual check
- Start game, earn coins, go to Sal's yard vault marker (near sell zone).
- Deposit coins, confirm wallet drops and vault rises.
- Get busted/wasted: wallet is fined to 0, vault balance remains.
- Return to vault and withdraw. New game resets vault to 0.
