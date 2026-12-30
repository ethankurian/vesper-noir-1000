# Police behavior by wanted stars

## Change
- Updated `src/police.js` foot-cop AI to enforce star-based behavior:
  - **1 star:** cops chase and close in to arrest (bust-focused). They do **not** shoot.
  - **2+ stars:** cops shoot to damage/kill as before (existing shoot cadence/damage), while retaining chase behavior.

## Notes
- Shooting gate remains explicit: `canShootTier = stars >= 2` (foot cops only shoot at 2★+).
- 1★ movement now presses in for bust range instead of strafing/orbiting when near an on-foot player.
- Bust mechanics unchanged (requires close range + LOS + player on foot + no recent player shot).
- Wanted escalation/decay/spawn caps unchanged.
- Helicopter unchanged (spawns at 6★ only; keeps existing shoot behavior, which is sensible at high wanted level).
- No other modules modified.
