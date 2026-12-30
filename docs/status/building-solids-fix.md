# Building solids fix

## Reported issue
- Player could walk/floating over some buildings.
- Specific case confirmed: **Harbor Savings Bank** (footprint `570,1720,360,230`, block `c0r2`).

## Root cause
- `Buildings.validate()` pruned any solid overlapping a "clear zone".
- Bank marker clear zones were defined as circles (`marker.r = 52`) centered on the bank plaza marker.
- Those circles bled upward into the bank building footprints (Harbor Savings overlapped by ~6px; Vesper Trust by ~2px), so `validate()` removed the entire bank footprint solid while leaving the visual.
- Result: Harbor Savings and Vesper Trust buildings were walkable; First Meridian was a near-miss.

## Fixes (minimal/surgical)
- `src/buildings.js`
  - Replaced bank marker clear zones from circles to plaza rects (`bankPlazaRect`) that start at `fp.y + fp.h` (below the building footprint) and cover the marker/plaza approach. This keeps the bank marker/entrance reachable but prevents marker zones from overlapping/pruning the bank footprint solid.
  - Tightened road safety check in `validate()` from center-point-only to road-surface rect overlap (`roadOverlapRect`) so solids cannot partially block roads; avoids false positives on legit building placement (buildings remain inset from road bands).
- `src/core/world.js`
  - Added missing generic interior block `c1r2` (`1166,1686,488,448`) to `GENERIC_BLOCKS`. This block was non-reserved but never filled, leaving a full empty walkable block where buildings should exist.

## Coverage/intent checks
- Bank footprints remain solid: First Meridian, Harbor Savings, Vesper Trust (`addRecord` footprint solids).
- Bank marker/plaza areas remain walkable (clear zone now below footprint only).
- Existing landmark protections kept: Sal gate/sale circle, hotel/PD forecourts, Pier 9 fight area, lighthouse plaza, promenade/dock walkable zones.
- Landmark building solids unchanged: hotel, PD, Pier 9, lighthouse tower/cottage, Sal fence/shed/clutter, pier containers/crates.
- Generic buildings continue to register full-footprint solids via `addRecord`; parking lots keep walkable asphalt with solid parked cars.
- `World.resolveCircle`/`circleHits` unchanged (already used by player/NPCs/vehicles); validation now only prunes true conflicts.

## Files changed
- `src/buildings.js`
- `src/core/world.js`
- `docs/status/building-solids-fix.md`
