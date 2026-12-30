# Military map icons (UI)

**File:** `src/ui.js` (only)

## What changed
- Added map/minimap markers for stealable military spawns (tank + heli), drawn on both minimap and full map.
- Tank marker: lime diamond/hull icon + "STEAL TANK" label (big map).
- Heli marker: cyan rotor/circle icon + "STEAL HELI" label (big map).
- Small labels shown on minimap too.

## Detection (defensive)
1. Scans `NC.Vehicles.getAll()/list` for non-dead vehicles that look like stealable/military tank/heli (tags/name/kind/id include tank/heli; accepts `steal*`/`military`/`stealable`, or any non-police tank/heli).
2. Scans explicit spawn-marker sources if exposed: `NC.Game/NC.Vehicles/NC.World` (`militarySpawns|stealSpawns|specialSpawns|stealables`) and `NC.militarySpawns/NC.stealSpawns` (array or object forms).
3. Falls back to `NC.CFG.MILITARY_SPAWNS/STEALE_SPAWNS`.
4. Final fallback coords (far from player spawn 320,716) only when a type is missing: tank `(3200,2050)`, heli `(3000,420)`.

## Notes
- No other files changed. Node not available for `--check` in shell; edit is minimal/contained.
- If the vehicles agent uses different coords/tags, live-vehicle/explicit-spawn detection should pick them up (fallback only fills missing type).
