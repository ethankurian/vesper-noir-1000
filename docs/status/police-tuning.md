# Police Tuning Status

## Files changed (ownership)
- `src/police.js` only (plus this status file).

## Goal
Make wanted/escape fair so the player can actually lose cops by breaking line of sight and driving away, while keeping the 6-star system and existing API.

## Changes made
- **Faster/clearer evasion decay (especially low stars):** Tuned `CAPS.hidden` to `0,3,4,6,8,10,12` for stars 0-6 (was `0,4,6,8,10,12,14`). Heat still drops 1 star per completed hidden window.
- **Slightly reduced pressure/caps:** Tuned caps to `1*:2/0, 2*:2/1, 3*:4/2, 4*:5/3, 5*:6/4, 6*:7/4` (foot/cars). Keeps 6-star escalation but gives more breathing room.
- **Slower spawn cadence:** Spawn interval increased to `0.9..1.5s` by star (was `0.55..1.1s`).
- **No reinforcement flood while hidden:** When `Police.hidden` is true (no unit currently has LOS in range), spawning pauses (`spawnT` rechecks shortly). This preserves the chase when seen but lets hidden decay actually complete.
- **LOS/range fairness:** "Seen" checks now use LOS within `450px` (foot), `460px` (cop cars), `480px` (heli) instead of `520px` for all. Existing LOS checks remain (`World.lineOfSight`); buildings blocking LOS now matter more for breaking contact.
- **Spawn placement prefers no immediate LOS:** Foot/car spawn point selection now prefers valid offscreen road points without direct LOS to the player (falls back to old behavior only if needed). Prevents instant re-spotting from fresh spawns.
- **Faster cleanup of distant units:** Foot despawn distance `1150 -> 1000`, car despawn `1300 -> 1100`.
- **Busted requires LOS awareness:** Bust trigger now requires close range (`<42px`) *and* LOS, so cops don't bust through walls/corners unfairly.
- **Clear/reset consistency:** `clear()` now resets `decay` to 0 (and still despawns units / emits `police:heatCleared` when appropriate). Heat-0/evaded paths also zero decay. `clearUnits()` continues to remove foot cops (unregisters combat targets) and remove cop cars via `NC.Vehicles.remove`, and clears heli.

## API / behavior notes (no breaking changes)
- Kept existing public API: `init/reset/update/draw/getHeat/getStars/isWanted/addHeat/raise/setWanted/clear/getBlips/getUnits/getState`.
- Kept events: `police:heat`, `police:heatCleared`, `police:copDown`; gunshot listener guarded/registered as before.
- `getState().decay` remains "seconds remaining until next heat drop" semantics.
- 6-star system retained (heli still at 6★, SWAT scaling intact).

## Assumptions / dependencies
- Relies on `NC.World.lineOfSight` for building occlusion (already used; falls back to visible if missing, per prior code).
- Spawning still depends on World road helpers / Vehicles.spawn when available; guarded as before.
- Main must continue calling `NC.Police.update(dt)` during play (per contract).

## Test evidence
- `node --check src/police.js` was attempted but `node` is not installed in this shell environment (`command not found`).
- Changes were kept minimal and localized; verified by code inspection for: hidden decay path, clear/reset paths, LOS-gated seen checks, spawn gating, and API surface.
- Suggested manual smoke test: gain 1-2 stars, break LOS behind buildings/drive away, confirm "wanted" stars decay to 0; confirm `clear()` removes units; confirm 6★ still spawns heli but can be evaded with cover.
