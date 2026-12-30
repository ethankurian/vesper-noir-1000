# VESPER NOIR: 1000 — Game Director Plan

Lead-owned core (`src/core/*`, `src/main.js`, `index.html`) is **excluded from agent ownership**. Director owns this plan only; no code edits by director.

## 1. Vision / pillars
Top-down 2D noir crime game, 1280×720 Canvas, offline classic scripts on `window.NC`, no network/external assets. Mara Voss, ex-getaway driver, must reach **1,000 coins** in Vesper City and confront Commissioner Silas Crane. Pillars: rain-slick readable city; drive/steal/sell loop; bank risk vs stealth; escalating 0–6★ heat; short punchy cutscenes. Tone: gritty, PG-13 violence, no comedy.

## 2. Feature plan (must-ship)
- **World:** land 0..3480 × 0..2480, bay east/south, NS roads `[420,1080,1740,2400,3060]`, EW `[360,980,1600,2220]`, road half 64 + sidewalk 22, 8 landmarks, 3 banks (260/140/200).
- **Loop:** on-foot move/aim/shoot (175 walk, 245 sprint, pistol mag 12, ~0.16s cadence, R reload, 6s→6hp/s regen); drive/jack/exit (E, Space handbrake); sell any car at Sal's (165,690 r95) for `car.value`; hold-E 3.5s foot-only bank vaults.
- **Systems:** weather cycle rain/drizzle/storm/fog/clear (~35–60s, starts rain); water; police heat 0..6 with tiers, cop cars, SWAT ≥4★, helicopter 6★, hidden-decay, busted rule; civilians ~28–36 peds + 10–14 traffic cars, flee on gunshot/jack/sirens; combat targets/bullets teams player/police/civ/enemy.
- **Story:** 6 chapters M1–M6 (see `docs/STORY.md`), cutscenes via `#story-layer`, final boss at lighthouse, ending, `finishGame()` win. **1000 coins are never deducted.**
- **UI/audio:** title/HUD 6 stars+health+car HP+coins/1000+objective+weather chip+prompt+minimap 210×150+Tab/M full map/pause/wasted/busted/won; procedural WebAudio music modes, engine, siren, rain ambience, listed SFX.

## 3. Module map & ownership (exclusive — `docs/CONTRACTS.md` §1)
| Agent | Owns (only) | Depends on | Must expose |
|---|---|---|---|
| lead | `src/core/config.js,input.js,world.js`, `src/main.js`, `index.html`, `css/base.css` | — | `NC.CFG/Util/Events/Wallet/Camera/Input/World`, boot/loop/state/reset glue |
| weather | `src/weather.js` | config, events | `init/update,set,getState,isRaining,drawGround,drawScreen`; emits `weather:changed/thunder` |
| water | `src/water.js` | config, Solids none, weather state | `init/update,draw,isWater,drawMinimap?` first in draw, full-bay cover |
| roads | `src/roads.js` | config/world geometry | `init/update,drawGround,isRoad/isSidewalk/roadAt/getStreetName,randomRoadPoint`; paints entire land base first |
| sky | `src/sky.js` | weather `getState()` | `init/update,drawScene(title/cutscene/ending),drawVignette` |
| buildings | `src/buildings.js` | config/world landmarks | `init` (clearSolids+addSolid), `update,draw,drawForeground?`, `list`; no solids on roads/markers/forecourts/yards/gate/plaza |
| gameplay-core (player+combat) | `src/combat.js`, `src/vehicles.js`, `src/player.js` | input, world collision, police `addHeat` (guarded), audio (guarded) | Combat `addTarget/addBullet`; Vehicles `spawn/remove/findByTag/getNearest/list`, car physics/AI hook/`damage`; Player `reset(x,y),respawn,takeDamage,heal,getPos/isOnFoot` |
| civilians | `src/civilians.js` | vehicles, combat, police, weather, events | `init/reset/update/draw,peds/cars,getCounts`; peds flee, traffic lane AI |
| police | `src/police.js` | world, vehicles, combat, player, audio (guarded) | `heat/getHeat/getStars/addHeat/setWanted/clear/isWanted/getUnits/getBlips/getState`, tiers/decay/busted |
| interactions | `src/interactions.js` | player, vehicles, wallet, story, police, audio | `init/reset/update/draw,getPrompt,getBanks/banks`; car sale + 3 vaults; consumes E when action used |
| audio | `src/audio.js` | weather/events | `init/unlock/update,sfx,setMusic,setEngine,setSiren,setAmbience,toggleMuted…` all contract SFX names |
| story | `src/story.js`, `css/story.css` | vehicles, combat, wallet, police, weather, UI, audio (all guarded) | `startNewGame/onRespawn,getObjective/getMarker,getChapter/isMissionActive/hasCompleted/skipCutscene/getMood`, cutscenes, M5/boss enemies |
| ui | `src/ui.js`, `css/ui.css` | DOM `#ui-layer`, all poll APIs guarded | `init/update,toast,banner,showWin,showTitle,hideAll`; title/HUD/minimap+fullmap/pause/wasted/busted/won |
| tester | `tests/**`, `tests/artifacts/**` only (per §1 extra tests/screenshots) | all APIs | QA runs, defect reports in `docs/status/tester.md`; edits no product code |
| director | `docs/PLAN.md,STORY.md,AGENT_PROMPTS.md,QA_CHECKLIST.md`, `docs/status/game-director.md` | `CONTRACTS.md`, core | plans/bible/briefs/QA; no code |

Everyone also writes only `docs/status/<agent-name>.md`. No agent edits `index.html/main.js/core/*` or another's file; contract changes via handoff to lead.

## 4. Integration lifecycle
1. **Freeze:** contract v1 + this plan + story bible; lead owns core (present: config/world/input).
2. **Parallel build** per roster below, each vs contract stubs/guards (`if (NC.X && NC.X.fn)`).
3. **Module acceptance:** agent runs own tests/`node --check`, writes status (files, deviations, evidence).
4. **Lead integration (main.js only):** load order §1; `Buildings.init()` once before others (solids); title → `startGame()` resets: Wallet, Vehicles, Civilians, Police, Combat, Interactions, `Player.reset`, `Story.startNewGame()`.
5. **Per-frame (lead/main):** always Weather/Sky/UI/audio; when `playing`: Civilians→Vehicles→Player→Police→Combat→Interactions→Story→Buildings→Roads; camera follow; `Input.endFrame()`. Cutscene: Story timers + Sky fullscreen. Paused/dead/busted: no gameplay updates.
6. **Respawn:** `Story.onRespawn()` restarts current mission step only (no duplicate cars/enemies); misc resets must not wipe progression (see Risk R1).
7. **QA gate:** tester executes `docs/QA_CHECKLIST.md`; director adjudicates story/economy deviations; lead merges/wires only.
8. **Release:** offline open `index.html`, title→won verified, 60fps target on 2020 MacBook-class, no console errors.

Frame/state notes: states `boot|title|playing|paused|dead|busted|cutscene|won`; `game:state` emitted; pause Esc/P owned by UI; cutscene advance Space/Enter/click, Esc skip — final panel/won must never trap.

## 5. Economy math — 1,000 is provably reachable
Fixed sources (contract §Story, `CFG.M1_BONUS=80`, `M5_BONUS=160`, `CAR_TYPES`):

| Source | Coins | Condition |
|---|---:|---|
| M1 Sabre sale (`muscle` 45) + `mission_m1` bonus | 45+80 = **125** | sell tagged `m1` at Sal's |
| M2 Oracle sale | **160** | sell tagged `m2` at Sal's |
| M3 First Meridian vault | **260** | `bank:robbed firstMeridian` during M3 |
| M4 Evidence van sale | **160** | sell tagged `m4` at Sal's |
| M5 bonus | **160** | clear Pier 9 (6 enemies) |
| **Story baseline** | **865** | |
| Side: Harbor Savings | **140** | any time, foot hold-E |
| Side: Vesper Trust | **200** | after M1 (`requiresAfter:'m1'`) |
| **All fixed (story+side banks)** | **1,205** | margin over target: **+205** |
| Ambient car sales (repeatable) | junk30/sedan45/taxi50/van55/coupe60/suv65/police80/sports90/swat95… | jack→Sal's; destroyed car = 0 |

Paths (gross, before fines; final gate = M5 done **and** coins ≥1000, then lighthouse — no deduction):
- **A Recommended:** story 865 + Vesper Trust 200 = **1,065** (margin 65: absorbs 1×busted fine 50, or 2×wasted 25, still ≥1000).
- **B Full banks:** 865+140+200 = **1,205** (margin 205: absorbs 4×busted or 8×wasted, or mixed).
- **C Harbor-only (fragile):** 865+140 = **1,005** (margin 5 — any single fine breaks it; not a guaranteed path).
- **D Story + ambient:** need ≥135 → e.g. 3×sedan (135) = 1,000 exactly; sports90+sedan45=135; 2×suv65+43-n/a — use exact combos from table; unlimited jack/sell makes this always completable if banks missed.
- **Early-1000 rule:** hitting 1,000 before M5 done shows once “finish Crane's loose ends”, final unlocks only after M5.

Fines (UI/lead): wasted −25, busted −50 (informational in UI; main applies via `Wallet.fine`, floored at 0). No coin drops from enemies/civilians. Cars destroyed pay 0 — M1/M2/M4 cars respawn on respawn/step reset.

## 6. Risk register
| # | Risk / contract gap | Impact | Mitigation (owner) |
|---|---|---|---|
| R1 | §2 says respawn calls `Wallet.reset()` + `Interactions.reset()` — if literal, death wipes coins/robbed banks and breaks 1000 | **Critical** | Lead: death = fine only (−25/−50); reset banks/wallet only on new game; respawn-specific resets preserve progress (lead+interactions) |
| R2 | §2 order list puts Interactions **after** Player, but text (×3) says Interactions runs **before** Player & consumes E (else E exits car instead of selling/holding) | **Critical** | Lead resolves in main.js order; tester QA E-priority cases (§QA) |
| R3 | No pathfinding (only `resolveCircle`+LOS): cops/enemies/traffic can stick on buildings | High | Lane AI, LOS-gated shooting, spawn offscreen on roads, yard/plaza confinement; accept arcade stuck-behaviour, no instant-kill spawns (civilians/police/story) |
| R4 | Weather auto-cycle (35–60s) may override finale `set('storm')`/ending `rain` | Med | Weather: manual `set` resets cycle timer; story re-asserts storm at boss start (weather/story) |
| R5 | Tag loss on car sale breaks M1/M2/M4 completion | High | Interactions must emit snapshot incl. `tags` (contract §Interactions.1); tester verifies each tagged sale |
| R6 | Heat stacking (jack .5, alarm 1, vault 1, M2/M4 steal 2, gunshot .5) silently caps at 6 | Med | Intended cap; UI shows 6★; balance spawn caps per tier (police) |
| R7 | Duplicate mission cars/enemies on death/step reset; destroyed M-car softlock | High | `findByTag` guard, respawn car if destroyed, clear prior enemies (story/vehicles) |
| R8 | Cutscene trap (state stuck, listeners/timers leak, Esc during title/won) | High | Story owns `#story-layer`, always-close final panel, `skipCutscene()` for tests; UI pause ignores cutscene/title/won |
| R9 | Solids on markers/forecourts/gate/yards/plaza → unreachable objectives (esp. lighthouse r58 tower vs plaza marker, Sal gate) | High | Buildings QA overlap checks vs §3 exact rects; O(visible) culling |
| R10 | Performance: unbounded arrays, per-frame gradients/DOM churn | Med | Bounded particles/bullets/peds, cull off-camera, UI updates only on change |
| R11 | Tab/M full-map input conflict / pause semantics unspecified | Low | UI: non-pausing overlay, close Tab/M/Esc/button; Player doesn't use Tab/M |
| R12 | `main.js`/`index.html` not yet present — integration APIs (`setState`, fines, siren by stars) are assumptions | Med | Lead confirms at integration; modules guard all optional calls |

## 7. Acceptance criteria (ship gate)
1. Title→Start→M1…M5→M6→ending→CASE CLOSED win screen, zero console errors, offline.
2. At least path A proven by tester ledger (`Wallet.ledger` reasons sum ≥1000 pre-boss); M5 gate + early-1000 deferral verified.
3. All §QA per-module checks pass; 6★ cap, busted/wasted+fine+respawn (progress preserved), car-sale & both side-bank & M3-bank flows proven.
4. Minimap/full-map show banks/Sal's/marker/player/police correctly; cutscenes advance & skip cleanly.
5. 60fps-ish in dense areas (peds/traffic/police), no unbounded growth over 5-min soak.
