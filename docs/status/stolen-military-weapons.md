# Stolen Military Weapons / Heli Flight

## Status
Implemented (minimal, playable).

## Changes
- `src/vehicles.js`
  - Added `isAirborneHeli()` for stolen/player-used heli (`kind==='heli'` + player driver or `_airborne` flag).
  - Airborne heli movement now ignores building/solid collisions (clamped to land bounds only), so it can fly over buildings.
  - Airborne heli skips car-car collision and on-foot car-hit contact.
  - Added player-vehicle weapon handling:
    - Stolen heli: mouse-hold machine gun bursts (cop-heli style burst fire), player-team bullets.
    - Stolen tank: mouse-hold/press cannon with slow fire rate, high-damage shell, muzzle explosion/smoke/shake for impact feel.
  - Airborne heli gets a lifted draw offset + larger shadow for flight readability.
- `src/player.js`
  - Marks heli as `_airborne` on enter (defensive; keeps stolen-heli flight state).
  - Preserved existing 4-star wanted penalty when entering military tank/heli (`steal_4star` / military kinds).

## Notes / manual checks
- Steal heli: should fly over buildings/solids and fire machine-gun bursts toward mouse while held.
- Steal tank: should fire powerful cannon shots with cooldown and explosion feel.
- Stealing either military vehicle still grants 4 wanted stars.
- Syntax check: no JS runtime (`node`) available in environment; changes sanity-checked via patch/grep.
