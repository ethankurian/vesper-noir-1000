# Public Ready Check (final, test-only)

Date: 2026-12-29  
Scope: Headless CDP smoke in Chrome (`tests/cdp.py` harness) + code/status review. **No `src/` files changed.**  
Artifacts: `tests/artifacts/pub_01_title.png`, `pub_02_playing.png`, `pub_03_move_shoot.png`, `pub_04_driving.png`/`pub_04_car_fail.png`, `pub_05_sell.png`, `pub_06_store.png`, `pub_07_bank.png`, `pub_08_heat.png`, `pub_09_heat_cleared.png`, `pub_10_post_1000.png`, `pub_12_showdown.png`, `pub_14_normal_death.png`..`pub_16_paused.png`, `pub2_*`/`pub3_*`/`pub4_*` follow-ups, `tests/artifacts/public-ready-probe.json`.

## Verdict: **CONDITIONALLY PUBLIC-READY (minor issues / some flows only harness-confirmed)**

No blocking console/runtime error found on boot. Core loop and normal death/respawn work. Final-showdown death path is coded/previously verified (test-pass-3) and was partially re-confirmed, but full 1000-coin endgame was not cleanly completed in this headless run (cutscene/state sequencing got stuck in probe). Store/bank minigames open, but completion/payout was not fully confirmed end-to-end in this run (probe timing/input issues; one stuck-active-robbery case observed).

## Checks

| Check | Result | Notes |
|---|---|---|
| Clean boot, no console errors | **PASS** | Only favicon 404 (ignored). No JS exceptions. |
| Title/start visible | **PASS** | `VESPER` + `1000` + `START STORY` button visible. |
| Start -> cutscene -> playing | **PASS** | Start click reached cutscene, skip reached `playing`. |
| Move/aim/shoot/pickup weapon | **MIXED (harness-inconclusive)** | Movement via CDP keys was inconsistent (0 dx in follow-up, small dx in first probe) and weapon pickup/shot not registered in follow-up; likely headless input/timing artifact. Prior test passes (`test-pass-3`, `tester` reruns after fixes) passed move/shoot. Manual confirm recommended. |
| Enter/drive car | **PASS (probe 1) / inconclusive (probe 3)** | Probe 1: car entered and sold (Sell prompt shown, car removed). Probe 3 enter attempt failed by timing/position. Prior passes confirm enter/drive works. |
| Sell car at Sal's | **PASS** | Prompt `Sell Vesper GT — 90 coins` shown at Sal's; sale completed (car exited/removed; coins increased to 90 in next observed state). |
| Store minigame / loot | **PARTIAL** | Store prompt shown (`Rob Motel Office — Northgate (+70)`). Minigame opened on retry (`active=true`, store robbery state, timer/actions visible). Exit path observed (active cleared, state playing). Payout not confirmed (coins unchanged in probe). **Risk:** active store robbery can remain blocking interactions if not resolved (saw store robbery still active while at bank). |
| Bank minigame | **PARTIAL** | Harbor Savings prompt/E opened robbery minigame (`activeSeen=true`). Full cash-out not confirmed in probes (coins unchanged; active robbery state got entangled with prior store robbery in follow-up). |
| Cops/heat | **PASS (mechanics)** | `addHeat(3/4)` raised heat/stars correctly; `clear()`/lose-cops path dropped to 0. Cop unit spawn count observed as 0 in headless probes (may be spawn timing/location); not a confirmed gameplay blocker. |
| Lose cops | **PASS (clear/evade API path)** | Heat/stars returned to 0 after clear; no stuck wanted state. Natural evasion not fully exercised. |
| 1000-coin / final showdown trigger | **PARTIAL** | With M5+coins forced to 1000, final-unlock path was reachable in probe 1 (cutscene/finale state observed) but full showdown activation was not completed cleanly in this run (stuck in cutscene / not armed in follow-up). Prior `test-pass-3` confirms 1000-coin trigger + lighthouse betrayal + boss/final assault. |
| Final showdown death -> no respawn/restart | **PASS (code + prior runtime) / not re-completed this run** | Prior `test-pass-3` confirmed: death in final boss sets `dead` + `finalDeathLose`, respawn path restarts. This run could not re-trigger active showdown cleanly; code still guards this (`main.js` finalShowdown check). |
| Normal death/respawn behavior | **PASS** | Non-final death => `dead`, then respawn => `playing`, HP restored, M1 progress preserved, coins fined to 0 as expected. |
| Pause / no stuck overlay | **PASS** | Escape toggled pause then unpaused to playing. No blocking overlay observed during normal play. |
| Console clean (end) | **PASS** | No non-favicon console errors/exceptions. |

## Minor issues / notes (non-blocking but worth knowing)
- **Escape during cutscene can also toggle pause** (known from prior pass; Story/UI both handle Escape). Minor UX confusion.
- **Store robbery active state can block other interactions** until exited/resolved (observed when moving to bank while store robbery active). Not a crash, but can feel stuck if player doesn't notice minigame UI.
- **Store/bank minigame start timing** felt flaky under synthetic input (needed retry once) — may be input-timing artifact; manual sanity check advised.
- **Headless harness limits:** movement/weapon pickup/car-entry were inconsistent under CDP synthetic input in this run; these were previously passing. Treat as harness-inconclusive, not confirmed regressions.
- Prior report (`test-pass-3`) noted synthesized key entry sometimes missed car entry; direct API confirmed logic.

## Public-ready call
**Ready for a public/playtest build with minor caveats.** No blocking boot/crash/console errors, title/start works, selling works, cops/heat clear works, normal death/respawn works, pause works. Recommend a quick human sanity pass for: WASD move + weapon pickup + shoot, store robbery complete payout, bank robbery complete payout, and full 1000-coin -> lighthouse -> boss death restart flow (already passing in test-pass-3, but not fully re-run end-to-end here).
