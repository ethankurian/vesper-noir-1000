# Test Pass 2 (fresh, test-only)

Date: 2026-12-28  
Scope: focused runtime/static checks via `tests/cdp.py` harness (headless Chrome, `/index.html`). **No `src/` files changed.**  
Artifacts: `tests/artifacts/test-pass-2.json`, `tests/artifacts/test-pass-2-followup.json`, screenshots `tests/artifacts/p2_*.png`.

## Focus results

### 1) Bank minigames (Harbor/Vesper/First Meridian) — PASS (with gating notes)
All three banks started, accepted number-key actions, paid out, and marked robbed when availability conditions were satisfied.

| Bank | Availability gate (code) | Tier/timer | Intimidate needed/gain | Grab chunk | Start/Fail/Success heat | Result |
|---|---|---:|---:|---:|---:|---|
| Harbor Savings (`harborSavings`, 140) | unrestricted (`_isAvailable` default true) `src/interactions.js:660-683` | small / 24s | 25 / +34 | 55% | 0.75 / 1.6 / 0.8 | PASS |
| Vesper Trust (`vesperTrust`, 200) | requires `Story.hasCompleted('m1')` `src/interactions.js:679-683` | medium / 18s | 42 / +28 | 45% | 1.0 / 2.2 / 1.1 | PASS |
| First Meridian (`firstMeridian`, 260) | requires `Story.isMissionActive('m3')` `src/interactions.js:664-671` | big / 14s | 60 / +22 | 34% | 1.25 / 2.8 / 1.5 | PASS |

- Number keys worked in harness: `Digit1` threaten, `Digit2` scare, `Digit3` grab, `Digit4` exit (also Numpad/aliases supported in code). Handler: `src/interactions.js:1338-1353` (`_updateStoreRobbery`).
- Difficulty scaling confirmed (harbor easier → vesper → meridian): timer 24>18>14, intimidateNeeded 25<42<60, gain 34>28>22, grabChunkRatio 55%>45%>34%. Profiles: `src/interactions.js:172-238`.
- Full heist flow observed (start → threaten/scare/grab → exit): Harbor paid 140/140; Vesper paid 200/200; Meridian paid 260/260; bank status became `robbed`.
- E-key exit also closed active minigame in follow-up run (`activeRobbery=null`). (Pass 1 had noted E exit flaky in harness for store minigame; not reproduced here.)

### 2) Damaged car sells for less than pristine — PASS
`Interactions._saleContext()` / sale formula uses condition multiplier: `price = round(basePrice * (0.25 + 0.75 * cond))` (`src/interactions.js:900-906`). Runtime check (sedan, base 45):
- pristine (cond 1.0): 45 coins
- damaged (cond 0.4): 25 coins
- wrecked (cond 0.1): 15 coins
Actual sale applied reduced price: cond 0.5 => 28 coins paid (base 45). `src/interactions.js:1488-1545` (`_sellCar` uses `sale.price`).

### 3) Death/busted causes all coins lost — PASS
`NC.Game.playerDown(kind)` computes fine as all wallet coins and applies `Wallet.fine(...)`, then sets state `dead`/`busted` (`src/main.js:113-126`). Runtime:
- dead: 777 -> 0, state `dead`
- busted: 555 -> 0, state `busted`
Respawn resets player/police but does not restore coins (`src/main.js:128-136`, `src/player.js:151+ respawn`).

### 4) Police behavior: 1-star bust, 2+ shoot; can lose cops — PASS
- 1★ (`heat=1`): `canShootTier = stars >= 2` is false (`src/police.js:775`). No police bullets fired while held at range; player remained alive/playing. (`police_1star_does_not_shoot` follow-up)
- 1★ bust: close cop (<42px, LOS, not in car, not recently shot) accumulated bust timer to 1.4s and triggered `Game.playerDown('busted')` (`src/police.js:985-1001`). Observed `state=busted`, `bustedAt=27` ticks.
- 2★+: cop fired police bullets (4 bullets observed) with `stars>=2` (`src/police.js:775,858-875`).
- Can lose cops by evasion: after hiding/LOS break long enough, heat decayed to 0 and units cleared (`src/police.js:718-760,581-590`). Observed before heat=2/cops=1 -> after heat=0/cops=0.
- Cops can be killed/removed: damage path removes cop target (`src/police.js:282-305`), and car-vs-cop collision applies `damageCop` (`src/police.js:789-811`). Runtime: cop hp 60 -> 0, removed.

### 5) Car hits hurt player / cops can be hit by car — PASS
- Moving civilian car into on-foot player: HP 100 -> 74 in one vehicle update (`src/vehicles.js:484-520` `hitPlayerWithCar`, called during vehicle update `src/vehicles.js:669`).
- Moving police car into on-foot player: HP 100 -> 74 (damage applied; no civilian stop/eject branch). `src/vehicles.js:484-520`.
- Player-driven car into cop: cop HP 60 -> 0 / removed by police car-vs-cop collision check (`src/police.js:789-811`).

## Bugs / issues found (file/line pointers)

1. **Minor API/invariant gap: `startBankRobbery()` bypasses retry cooldown (direct-call path).** Prompt path blocks start when `bank._retryCooldown > 0` (`src/interactions.js:1415-1436`), but `startBankRobbery()` only checks robbed/availability/position and does not check `_retryCooldown` (`src/interactions.js:968-1013`). A direct call can restart a failed bank heist early while cooldown is active. Low severity (normal UI path guarded).

2. **Dead/legacy helper still present (`bankProfile`) alongside active `bankRobberyProfile`.** `bankProfile()` (`src/interactions.js:131-145`) is used only for prompt label/hold fields (`src/interactions.js:1572-1583`), while actual minigame difficulty comes from `bankRobberyProfile()` (`src/interactions.js:172-238`, used at 1001). Naming/dual-profile split is confusing and could drift (not observed to break current flow).

3. **No product-blocking bug found for requested focus areas.** Bank minigames, difficulty scaling, number keys, damaged-car sale pricing, coin loss on death/busted, 1★ bust / 2★ shoot / losing cops, car-hit player damage, and car-hit cop damage all behaved as expected in tested scenarios.

## Notes
- First automated follow-up had two false negatives due to test setup (used non-existent `Player.enterCar`; wrong Story flags for bank gating). Re-tested with correct internal state (`_activeId='m3'`, `hasCompleted('m1')`, direct in-car sale context). Final evidence is in follow-up JSON/screenshots.
- Console errors observed were favicon 404 only (`/favicon.ico`).
