# Stealable Military Vehicles (tank + heli)

## Status
Implemented (minimal, functional).

## Changes (owned files only)
- `src/vehicles.js`
  - Added fixed far-away military spawns on both `init()` and `reset()`:
    - Tank: `kind='tank'` at `(3200, 320)` (far NE from player spawn ~`320,716`), tagged `military_tank`, `steal_4star`.
    - Helicopter: `kind='heli'` at `(3050, 2250)` (far SE), tagged `military_heli`, `steal_4star`.
  - Added custom vehicle type stats for `tank`/`heli` (so they no longer fall back to sedan).
    - Tank: high HP (1200), heavy/slow, big explosion scaling, extra contact damage.
    - Heli: grounded drivable/enterable fast vehicle (max speed 560), custom heli visuals (rotor/skids/tail), no flight system.
  - Added custom drawing details for tank (treads/turret/barrel) and heli (tail/rotor/skids); skipped normal wheels for both.
  - Increased explosion radius/damage for military vehicles.
- `src/player.js`
  - On entering a vehicle tagged `steal_4star` (or kind `tank`/`heli`), grants 4 wanted stars via `NC.Police.setWanted(4)` (guarded; fallback to `addHeat` if needed).

## Behavior / Notes
- Both vehicles are parked (no driver) and enterable via normal E/enter flow.
- Stealing/entering either triggers 4 stars.
- Helicopter is intentionally ground-only (drivable fast) due no flight system.
- No other files modified.
