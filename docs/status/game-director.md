# Game Director — status

## Done (docs only, no code touched)
- Read `docs/CONTRACTS.md`, `src/core/config.js`, `src/core/world.js` in full.
- Wrote `docs/PLAN.md` (features, ownership map, lifecycle, economy proof, risks R1–R12, acceptance), `docs/STORY.md` (bible, M1–M6, 9 cutscene scripts 8–10 lines each, exact triggers/rewards), `docs/AGENT_PROMPTS.md` (15-role roster briefs incl. lead/tester/director), `docs/QA_CHECKLIST.md` (P0/P1 per-module + E2E).
- Economy verified: story 865 (125+160+260+160+160) + Harbor 140 + Trust 200 = 1,205 max; recommended Path A = 1,065; finale never deducts 1,000.

## Contract gaps / risks for lead (priority order)
1. **R1 BLOCKER — respawn resets:** CONTRACTS §2 lists `Wallet.reset()`/`Interactions.reset()` on respawn. Literal reading wipes coins + robbed-bank state on every death, contradicting UI fines (−25 wasted/−50 busted) and making 1,000 unfair/unreachable after death. Lead must make death = fine only; full resets only on new game.
2. **R2 BLOCKER — E-key ordering:** §2 frame order lists Interactions *after* Player, but three other passages require Interactions *before* Player consuming E (sell/hold vs exit-car priority). Lead to fix main.js order + contract text.
3. **R4 — weather override:** auto-cycle may override finale `storm`/ending `rain`; Weather.set should reset cycle timer (noted for weather/story agents).
4. **R3 — no pathfinding:** only `resolveCircle`+LOS; cops/enemies may stick on buildings. Accepted arcade risk; lane-AI/yard confinement mitigations assigned.
5. **R12 — main.js/index.html absent yet:** `setState/finishGame/fines/setSiren(stars)` are contract assumptions; lead confirms at integration. All agents guard optional calls.
6. Minor: §2 says Interactions “runs before Player” while §Interactions repeats it — consistent intent, inconsistent list (same fix as R2).

## Assumptions
Fines 25/50 from UI spec (main applies). M6 = contract “Final/The Last Payment” after M5. Structure silent on whether First Meridian's story +1★ stacks on Interactions +2★ total — QA asserts robbed-once/260-once/heat≤6 rather than exact stack.

## Next
Agents build in parallel vs contract; tester executes QA_CHECKLIST (esp. coin paths, 6★ cap, E-priority, cutscene/won); lead integrates and adjudicates R1/R2.
