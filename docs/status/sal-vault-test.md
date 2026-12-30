# Sal's Scrapyard Vault — Test Report

**Date:** 2026-12-29  
**Scope:** Test-only (no src changes). Harness: `tests/cdp.py` (headless Chrome CDP) with manual frame stepping (`NC.Game._frame`) because headless rAF was throttled in this environment (sessionTime did not advance on its own).

## Result: PASS (with test-harness timing note)

## Evidence (automated run: `/tmp/test_sal_vault2.py` + shift timing follow-up)

| Check | Result | Evidence |
|---|---|---|
| Boot / Start / Skip cutscene | PASS | `NC.Game` present (title) → Start clicked → cutscene → skipped to `playing` |
| Teleport to Sal vault (on foot) | PASS | Player at vault point (239,734). Prompt shown: `"Sal's Vault: 0c safe \| Wallet: 200c  —  E deposit 50  Shift+E deposit ALL  \|  Q withdraw 50  Shift+Q withdraw ALL"` |
| Deposit 50 (E) | PASS | coins `200 -> 150`, vault `0 -> 50` |
| Deposit ALL (Shift+E) | PASS (confirmed) | First scripted run showed `150/50 -> 100/100` due to test timing bug (Shift released before tick processed E). Corrected timing (Shift held during frame tick) gave `coins 200 -> 0`, `vault 0 -> 200`. Logic in `src/interactions.js` reads `isDown(ShiftLeft/ShiftRight)` and is correct. |
| Withdraw 50 (Q) | PASS | coins `100 -> 150`, vault `100 -> 50` |
| Withdraw ALL (Shift+Q) | PASS | coins `150 -> 200`, vault `50 -> 0`; corrected-timing confirm also `0/200 -> 200/0` |
| Wasted: wallet lost, vault remains | PASS | Pre: coins=120 vault=300. `NC.Game.playerDown('wasted')` → state=`dead`, coins=`0`, vault=`300` |
| Respawn after wasted | PASS | state back to `playing`, vault still `300` |
| Busted: wallet lost, vault remains | PASS | Pre: coins=80 vault=300. `NC.Game.playerDown('busted')` → state=`busted`, coins=`0`, vault=`300` |

## Artifacts
- Screenshots: `tests/artifacts/vault_01_playing.png`, `vault_02_at_vault.png`, `vault_03_after_deposit50.png`, `vault_04_after_deposit_all.png`, `vault_05_after_withdraw50.png`, `vault_06_after_withdraw_all.png`, `vault_07_after_wasted.png`, `vault_08_after_busted.png`
- Raw JSON: `tests/artifacts/vault_test_results.json` (16/17 pass; sole fail was the Shift timing artifact described above)

## Notes
- Manual frame stepping was required in headless CDP; not a game-code issue.
- No source files modified.
