# VESPER NOIR: 1000 — QA Checklist (tester-owned execution; no product-code edits by tester)

Derived from `docs/CONTRACTS.md` §§2–6, `docs/PLAN.md`, `docs/STORY.md`. Run headless/unit where possible (`skipCutscene()`, debug), plus manual browser pass. Record: build/file, steps, expected, actual, coins/stars/state. **Pass = every P0 below.**

## P0 — Boot, states, lifecycle
- [ ] Offline `index.html` loads, zero console errors; script order = contract §1; no network requests.
- [ ] Title shows Sky scene + logo/buttons; Start → `playing`, How-to panel, mute toggles audio.
- [ ] Reset APIs all exist & safe-called twice (no throw): Wallet/Vehicles/Civilians/Police/Combat/Interactions/Player/Story.
- [ ] Pause Esc/P (not in cutscene/title/won) freezes gameplay; Resume works. Death/busted: no gameplay updates, countdown ~2.6s → single `respawn()`.
- [ ] **R1 regression:** after wasted death coins = before −25 (floor 0), after busted −50; robbed banks stay robbed; completed missions stay complete; only current step resets.

## P0 — Economy: exact coin math (Wallet ledger reasons)
Assert `Wallet.coins`/`totalEarned` after each step; no double-pay on re-sell/re-rob/retry.
- [ ] **Story baseline = 865:** M1 Sabre sale 45 (`car_sale`) + 80 (`mission_m1`) =125 → M2 Oracle 160 (`car_sale`) → M3 First Meridian 260 (`bank_heist`) → M4 van 160 → M5 160 (`mission_m5`). Sum: 125+160+260+160+160=**865**.
- [ ] **Path A (recommended) = 1,065:** baseline + Vesper Trust 200; ≥1000 & M5 done → M6 unlocks.
- [ ] **Path B (all banks) = 1,205:** +Harbor 140 +Trust 200.
- [ ] **Path C (Harbor-only) = 1,005** gross — verify math; note 1 fine breaks it (not required to win this way).
- [ ] **Path D (ambient):** story 865 + ≥135 car sales (e.g. 90+45, or 45×3) = ≥1,000; destroyed car pays 0 and cannot be sold.
- [ ] **Early-1000 deferral:** reach ≥1000 before M5 → toast “1,000 coins — finish Crane's loose ends” once, **no** final; after M5 → final unlocks.
- [ ] **No deduction:** at lighthouse & win, coins unchanged (≥1000); win screen shows 1,000 target met.

## P0 — Story & cutscenes (×6 chapters)
- [ ] CS-0 intro → M1; each transition (M1→M2, M2→M3, Crane phone, M3→M4, M4→M5, M5→M6, boss betrayal, ending) advances Enter/Space/click, ESC skips, final panel closes to `playing`/`won`; `skipCutscene()` works headless; no stuck state/listeners.
- [ ] M1: Sabre spawns once (720,1004, π, `muscle`,`m1`,45); destroyed → respawns on step reset; wrong-tag sale doesn't complete M1.
- [ ] M2: Oracle (1410,848, π/2,`m2`,160); first enter +2★ alarm once; sale completes, no extra bonus.
- [ ] M3: First Meridian locked outside M3-active; hold-E 3.5s foot-only in marker (1410,1392 r52); alarm +1★ at start, +1★ on rob (+story +1★ per contract flow — assert ≤cap, robbed once, 260 once); arrive Sal's (165,690) on foot or car → heat cleared, M4 starts.
- [ ] M4: van (2030,840,0,`m4`,160); first enter +2★ once; sale completes.
- [ ] M5: yard entry (2070,2038 r130) spawns exactly 6 Collectors hp55 once; kills counted; all-dead → +160 once; marker/objective/HUD update; respawn mid-M5 restarts step without duplicates/double bonus.
- [ ] M6: after M5+≥1000 marker lighthouse (2740,2012 r96); enter → betrayal CS → weather `storm` → Crane (~140hp)+5 enforcers spawn once; all dead incl. Crane → ending CS → weather `rain` → `finishGame()` → CASE CLOSED. Death in boss → step restart, no duplicates.
- [ ] Events fired: `story:missionStart/step/missionComplete/finalUnlocked/finalBossDown/finished`; `getObjective/getMarker/getChapter/isMissionActive/hasCompleted` consistent; null-safe marker.

## P0 — Core gameplay modules
- [ ] **Player/combat:** WASD 175 / Shift 245 on foot, world collision, mouse aim, LMB pistol (mag12, ~0.16s, empty→1.1s reload, R manual), `shotsFired`++, regen after 6s; melee-none; HP≤0 → wasted. Bullets ≤1.4s, stop at solids/bounds/first hit, same-team ignore, cross-team hits; `gunshot` emitted.
- [ ] **Vehicles:** spawn fields/defaults from `CFG.CAR_TYPES`, drive W/S/A/D + Space handbrake, steering scales w/ speed, solid/water stop, car-car damage, `car:damage`/explosion `car:exploded` (player eject/damage), smoke low HP; `remove` clears combat target; Oracle/van/police/SWAT visuals + lightbars.
- [ ] **Jack/E priority (R2):** E near occupied car jacks (`car:jacked hadDriver:true`, +0.5★); unoccupied no heat; driver on foot; **at Sal's/bank marker, E sells/holds — does NOT exit car same press**; E exits otherwise, no shooting while driving.
- [ ] **Civilians:** 28–36 peds on sidewalks only (cross/flee excepted), umbrellas rain>0.2, flee 5–8s on gunshot/jack/siren/fast-car, fleeing driver spawns on jack, run-over rule (car ≤20px & speed>60), death decal + one-time +0.6★, respawn ~12s; 10–14 traffic cars right-hand lanes, follow-slow, despawn >900px, player cars never reclaimed.
- [ ] **Police / 6★ cap:** `getStars()=ceil(heat)` clamp 0..6 — spam `addHeat` never exceeds heat 6/stars 6; tiers 1★ foot → 6★ heli searchlight+shots; spawns offscreen 450–700px roads/sidewalks, caps respected; cop cars pursue/ram, deploy once; hidden-decay −1★ after ~4/6/8/10/12/14s (1–6★) only w/o LOS≤520px, resets on seen/crime; 0★ units despawn; busted only foot+≤42px+no-fire-1.8s+heat>0; player gunshot +0.5★ throttled 1.5s LOS≤480px.
- [ ] **Interactions — car sale:** in-car within r95 of (165,690) only, prompt `[E] Sell {name} — {value}`; sale pays `car.value`, `carsSold`++, car removed, player placed beside zone, `car:sold{tags}` correct for `m1/m2/m4` + ambient; `nosell`/dead car blocked; destroyed pays 0.
- [ ] **Interactions — banks:** Harbor always avail.; Trust locked until M1 complete (fallback 30s if no Story); FirstMeridian only M3-active; locked=dim/no prompt; foot-only in r52, hold 3.5s progress (leave marker decays/resets, alarm +1★ once at start); completion pays once (260/140/200), `banksRobbed`++, +1★ vault, `bank:robbed`+sfx, robbed stays dim/non-repeatable; markers/labels drawn under entities.
- [ ] **Buildings/world:** `World.solids` registered once, none on roads/sidewalks/markers/forecourts/yards/gate/plaza (overlap-test vs §3 rects: hotel fc 1276,786; PD fc 1860,772; Pier yard 1840,1950; lh plaza 2740,2012 vs tower solid 2890,1800 r58; Sal gate 300,618–762 open); generic buildings only c0r0/c0r1/c2r1/c3r1+edges; `lineOfSight/resolveCircle` correct.
- [ ] **Weather:** starts `rain`; `set()` each of rain/drizzle/storm/fog/clear → `getState()` numeric rain/fog/flash 0..1 + label; auto-cycle 35–60s; `weather:changed/thunder` emitted; ground ripples/puddles + screen streaks/fog/lightning readable on title/cutscene/gameplay; finale storm not immediately overridden (R4), ending returns rain.
- [ ] **Water/roads/sky:** bay animated east+south, shoreline foam, rain ripples ∝ weather; roads paint full land base, lanes/crosswalks/sidewalks, `roadAt/getStreetName` correct; sky title/cutscene/ending variants use live weather, lighthouse beam, vignette subtle.
- [ ] **Audio:** unlock on gesture; every contract SFX name plays/throttles without throw when locked; music modes title/explore/chase/cutscene/finale/ending/none crossfade click-free; engine ∝ speed/in-car, siren ≥1★ louder at 6★ silent 0★, rain ambience ∝ weather, mute persists in-session.

## P0 — UI, minimap, win
- [ ] HUD: stars filled/half/empty + `CLEAN` at 0; health + car name/HP in-car; coins `/1000` bar + bump/+N toast on `coins:added` (single toast); objective/chapter/progress; weather chip; prompt `[E]` + hold bar; hints foot vs car; HUD `pointer-events:none` (aim works).
- [ ] **Minimap (210×150):** bay/land/roads, Sal/bank icons (robbed dim), mission marker (pulse), player arrow, police blips; rounded clip, N marker; follows world→rect mapping 0..3920×0..2960.
- [ ] **Full map Tab/M:** toggles overlay w/ labels/Sal/banks/marker/player/police, closes Tab/M/Esc/button, doesn't break pause state or trap input.
- [ ] Pause overlay (Resume/Controls/Restart/Mute), Wasted (−25)/Busted (−50) overlays, single respawn call each.
- [ ] **Win screen:** CASE CLOSED + 1,000 COINS + stats (time, carsSold, banksRobbed, kills, deaths, busted) over ending Sky scene; HUD hidden; Play Again → `restart()` reloads to title/new game cleanly.

## P1 — Robustness & performance
- [ ] 5-min soak: peds/traffic/police counts bounded, bullets/particles bounded, no array growth, no memory leak; FPS ~60 at 1280×720 dense north (2020 MacBook-class) — record device/FPS.
- [ ] Missing-module grace: disable each optional module in turn → game still boots (guards), no throw.
- [ ] Death/busted during M2/M3/M4/M5/boss, car destroyed mid-mission, bank interrupted mid-hold, cutscene-ESC spam, map+pause overlap — all recover to current step.
- [ ] All landmarks reachable on foot & by car; no objective/marker inside solid/water; lighthouse plaza reachable around tower.
- [ ] Events audit: `coins:added/changed, car:jacked/sold/exploded, bank:alarmStarted/robbed, police:heat/heatCleared, gunshot, weather:changed/thunder, story:*, game:state` payloads match contract; no duplicates on retry.
