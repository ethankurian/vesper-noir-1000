# Explosion damage (vehicles)

## Changed
- `src/vehicles.js` only.

## What
- Car explosions now apply radial splash damage to the on-foot player (kept/fixed), with a slightly larger radius (`140px`) and balanced damage (55 if inside exploding car, otherwise up to 40 scaled by distance).
- Explosions also splash-damage nearby foot cops (`NC.Police.cops`) and civilians/peds (`NC.Civilians.peds`) when those APIs are present.
- Damage calls are defensive: prefers `cop.onHit(dmg)` / `ped.target.onHit(dmg)`, falls back to `takeDamage` or direct HP decrement; all wrapped in try/catch so missing APIs don't break explosions.

## Notes
- Existing explosion behavior (VFX/SFX, shake, force-exit occupant, car removal, events) preserved.
- No other modules modified.
