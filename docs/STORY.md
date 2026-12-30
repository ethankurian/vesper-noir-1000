# VESPER NOIR: 1000 — Story Bible & Cutscene Scripts

Gritty noir, PG-13 violence, no comedy. All triggers/rewards **exactly** per `docs/CONTRACTS.md` §Story & `src/core/config.js/world.js`. Story agent implements in `src/story.js` + `css/story.css` only; cutscenes are DOM in `#story-layer` over `NC.Sky.drawScene` (variants `cutscene`/`ending`), letterbox + typewriter, Enter/Space/click advance, ESC skip, final panel always closes to `playing` (or `won` at ending). 8–10 lines per script below — implement verbatim-capable.

## Premise
Vesper City rains. Commissioner Silas Crane runs VCPD *and* the pension-fund racket. Ex-getaway driver **Mara Voss** was framed/deserted after her brother **Theo** — her partner — vanished with Crane's black ledger (names, bribes, laundering through First Meridian). Crane offers Mara a poisoned deal: bring him **1,000 coins** — proof she can still be bought — by dawn, or Theo's name stays on every unsolved murder. Mara works for chop-shop fence **Sal** at Sal's Scrapyard, steals, robs and bleeds her way to 1,000, exposes the ledger at St. Jude Lighthouse, and buries Crane's empire instead of paying him. **The 1,000 is never deducted.**

## Characters
- **Mara Voss** — player. Ex-getaway driver, dry, controlled fury. Wants Theo cleared, not rich.
- **Commissioner Silas Crane** — boss/antagonist. Calm, paternal menace; “everything in this city is rented from me.” Final boss (~140hp) at Lighthouse Point.
- **Theo Voss** — Mara's younger brother/partner. Took the ledger, disappeared; Crane pinned murders on him. (Voice in memory/intro only.)
- **Sal** — Sal's Scrapyard fence/old handler. Sells-for-cash, cools heat (M3), gives Mara the work. Loyal to money, then to Mara.
- **Crane's Collectors / enforcers** — armed team-`enemy` muscle (Pier 9 ×6, lighthouse ×5 + Crane).

## Rewards & trigger table (authoritative)
| Ch. | Objective (exact) | Trigger → reward |
|---|---|---|
| M1 Rain on Asphalt | Steal tagged Sabre (720,1004, ang π, `muscle`, tags:`m1`, value 45) → sell at Sal's | `car:sold{m1}` → sale 45 + `Wallet.add(80,'mission_m1')` |
| M2 The Mark's Oracle | Steal Oracle (1410,848, ang π/2, hotel forecourt) → deliver to Sal's | 1st enter: `addHeat(2)`; `car:sold{m2}` → 160 sale only |
| M3 Withdrawal | Rob First Meridian vault (1410,1392, hold E 3.5s, foot) → return Sal's (165,690) | `bank:robbed` → 260 via Interactions + story `addHeat(1)`; reach Sal's any mode → `Police.clear()`, 0 extra |
| M4 Black Maria | Steal evidence van (2030,840, ang 0, VCPD forecourt) → sell at Sal's | 1st enter: `addHeat(2)`; `car:sold{m4}` → 160 sale only |
| M5 Pier 9 | Enter yard (2070,2038 r130) → eliminate 6 Collectors | all dead → `Wallet.add(160,'mission_m5')` |
| M6 The Last Payment | ≥1000 **and** M5 done → lighthouse plaza (2740,2012 r96) → survive ambush → win | no deduction; boss+5 dead → ending cutscene → `finishGame()` |

Side banks (not chapters): Harbor Savings 140 always; Vesper Trust 200 after M1. Story baseline 125+160+260+160+160=**865**; +Trust = **1,065** (recommended path); +both banks = **1,205**.

---

## CS-0 Intro (before M1; sets M1 objective)
1. **MARA (V.O.):** “Vesper doesn't sleep. It just gets wetter.”
2. **MARA:** “They call it Commissioner Crane's city. He calls it his pension.”
3. **THEO (memory):** “Mara — the ledger. First Meridian. If anything happens—”
4. **MARA:** “Theo took Crane's black ledger. Names. Bribes. Every stolen pension in Vesper.”
5. **MARA:** “Then Theo vanished. And every murder in this city got his name on it.”
6. **CRANE (phone, filtered):** “Mara. Bring me one thousand coins. Proof you're still… employable.”
7. **CRANE:** “Or your brother stays guilty. Forever. Dead men don't appeal.”
8. **MARA:** “So I went to Sal. The only honest thief left in Vesper.”
9. **SAL:** “Steal me cars, kid. Cash walks. Questions don't.”
10. **MARA:** “Rain on asphalt. One thousand coins. Let's drive.”

*Trigger: Start Story → CS-0 → M1. Music `title→explore` (main).*

## M1 → M2 transition (after Sabre sold +80 bonus)
1. **SAL:** “Sabre's stripped. Eighty for phones-and-papers. You drive clean, Mara.”
2. **MARA:** “Clean costs. I'm not doing this for sentiment.”
3. **SAL:** “Hotel Vesper Grand. A mark named Crane sleeps there — on your brother's pension.”
4. **MARA:** “His Oracle's in the forecourt. Black. New. Trouble.”
5. **SAL:** “One car. No alarms kissed. Deliver it here, we talk money.”
6. **MARA:** “And if the alarm sings?”
7. **SAL:** “Then drive like Theo taught you. Fast and forgettable.”
8. **MARA:** “He taught me better than that.”

## M2 → M3 transition (Oracle sold, 160)
1. **SAL:** “The Oracle paid. Silent money, loud alarm. Crane felt that.”
2. **MARA:** “Good. Let him feel the weather change.”
3. **SAL:** “First Meridian moves his dirty pension at night. Vault's downstairs, front's gold-plated.”
4. **MARA:** “You want me inside Crane's own bank.”
5. **SAL:** “I want you paid. Two-sixty in that vault, Mara. Then come straight back here.”
6. **MARA:** “And you'll cool the heat?”
7. **SAL:** “Sal cools heat. Sal buries bad luck. Bring the money home.”
8. **MARA:** “Hold E, crack, run. Like old times.”

## CS Crane phone call (M3 start / after Oracle sold; also reused as early-1000 deferral toast variant)
1. **CRANE:** “Mara. The bank. How very… nostalgic.”
2. **MARA:** “You ringing to wish me luck, Commissioner?”
3. **CRANE:** “To remind you: a thousand coins. Not nine-hundred. Not promises.”
4. **MARA:** “I'm counting yours better than you counted Theo's.”
5. **CRANE:** “Theo counted nothing but his own grave. Don't join him.”
6. **MARA:** “You don't scare me with a dead man's file.”
7. **CRANE:** “Then hurry. Dawn burns ledgers — and loose ends.”
8. **MARA:** “Keep the line open, Silas. You'll hear from me at the lighthouse.”

*Trigger: M3 start banner/cutscene; if coins ≥1000 before M5: toast “1,000 coins — finish Crane's loose ends” once, no final yet.*

## M3 → M4 transition (vault robbed, returned to Sal's, heat cleared)
1. **SAL:** “Heat's off you. For an hour. Spend it wisely — leave.”
2. **MARA:** “First Meridian paid two-sixty. Crane's pension, my retirement.”
3. **SAL:** “Evidence van's at VCPD. Theo's case file rides in back. I know it.”
4. **MARA:** “You knew and you're only now—?”
5. **SAL:** “Kid. I knew the van. Not what you'd do to get it.”
6. **MARA:** “Boost it. Sell it. Read the file. That's the job.”
7. **SAL:** “Crane keeps that van cleaner than his conscience. Steal it anyway.”
8. **MARA:** “Black Maria, here I come.”

## M4 → M5 transition (evidence van sold, 160)
1. **SAL:** “Van's evidence is ash now. So's Crane's alibi.”
2. **MARA:** “Theo's file said Pier 9. Collectors. Night drops. Cash counts.”
3. **SAL:** “Six of Crane's boys count money and break fingers there.”
4. **MARA:** “Then they can count to six.”
5. **SAL:** “Mara — that's their yard. Their guns. Not a drive-by.”
6. **MARA:** “Everything's their yard in this city. I'm done asking.”
7. **SAL:** “Come back alive. Dead drivers pay nothing.”
8. **MARA:** “Pier 9. Rain. Let's collect.”

## M5 → M6 transition / final unlock (Pier 9 cleared, +160; requires coins ≥1000)
1. **MARA:** “Pier 9's quiet. Six men who'll never count again.”
2. **SAL (radio):** “That's the sound of Crane doing arithmetic.”
3. **CRANE (phone):** “A thousand coins, Mara. Well stolen.”
4. **MARA:** “Come and collect them yourself.”
5. **CRANE:** “St. Jude Lighthouse. Point. Bring the money. Bring the ledger talk no further.”
6. **MARA:** “You picked the spot where sailors watch for wrecks.”
7. **CRANE:** “Dawn. Rain stops for no one. Neither will I.”
8. **MARA:** “Neither will I, Silas.”

*Trigger: M5 complete AND `Wallet.coins>=1000` → `story:finalUnlocked`, CS above (or banner if skipped), marker lighthouse (2740,2012,r96), objective “Bring 1,000 coins to St. Jude Lighthouse. Meet Crane at Lighthouse Point.” If coins <1000 after M5: free-roam (side banks/jack-sell) until threshold, then CS fires. Weather unchanged until boss.*

## CS Boss betrayal (at lighthouse marker; → storm, spawn Crane ~140hp + 5 enforcers)
1. **CRANE:** “You brought the thousand. Good daughter.”
2. **MARA:** “I brought the truth. Ledger's already moving, Silas.”
3. **CRANE:** “Theo should have stayed bought. Like you.”
4. **MARA:** “Theo died honest. You're dying bought.”
5. **CRANE:** “Vesper pays its Commissioner. Always has.”
6. **MARA:** “Not tonight. Tonight it pays its debt.”
7. **CRANE (to men):** “Now. Leave the rain to wash her.”
8. **MARA:** “Heaven's watching, Silas. So am I.”

*Trigger: enter plaza r96 with final active → CS → `Weather.set('storm')` guarded → spawn boss fight, objective “Survive the ambush at Lighthouse Point”. Death/busted → `onRespawn()` restarts boss step, no duplicates.*

## CS Ending (Crane + enforcers dead → variant `ending`, weather back to `rain` → `finishGame()`)
1. **MARA (V.O.):** “Crane fell where the light turns. The bay kept the rest.”
2. **MARA:** “His ledger hit every newsroom before the rain stopped.”
3. **SAL (radio):** “Arrests at dawn, kid. Half of VCPD. You did that.”
4. **MARA:** “Theo's name clears by noon. I put a thousand on the lighthouse steps.”
5. **MARA:** “Not his bribe. His pension money. Every coin home.”
6. **CRANE (dying tape/memory):** “Everything here is rented…”
7. **MARA:** “Not anymore. Vesper's its own again.”
8. **MARA:** “Rain on asphalt. Case closed.”

*Then: `NC.Game.finishGame()` → UI “CASE CLOSED / 1,000 COINS” + stats + Play Again. Do not deduct coins. Emit `story:finalBossDown` on boss death, `story:finished` at end.*

## Implementation notes for story agent
- Mission cars: spawn once (`findByTag` guard) at exact contract coords/angles/kinds/tags/values; respawn destroyed/missing car on `onRespawn()` step reset. M2/M4 heat `+2` once per attempt on first enter.
- M5: spawn 6 `enemy` hp55 **only** on first yard entry (2070,2038 r130); confined chase/shoot (LOS, ≤340px), register Combat targets, no drops, count kills → bonus.
- Boss: Crane hp~140 + 5 enforcers, same enemy system; all-dead (Crane incl.) → ending.
- Events: `story:missionStart/step/missionComplete/finalUnlocked/finalBossDown/finished`; sfx `mission` guarded; `getMarker()` null-safe for UI/minimap.
- Death during M2/M4/M5/boss: `onRespawn()` resets current step only; never re-grant completed bonuses (guard per-mission flags).
