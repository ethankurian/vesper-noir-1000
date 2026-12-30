# Police blockade (on-foot) status

## Scope
- Edited: `src/police.js` only.

## Changes
- `makeCarAI`: added player-state branch.
  - **Player in car:** unchanged pursue/ram behavior (lead steering, throttle/ram pressure).
  - **Player on foot:** blockade mode (no ramming). Cars steer toward player position (no lead), slow on approach, and brake/stop when close (~<=110px) to hold position near player.
- `makeTankAI`: same split.
  - **Player in car:** unchanged pursuit/ram pressure.
  - **Player on foot:** approach then stop/blockade near player (no ram). Tank cannon behavior remains handled by update loop.
- Cop-car deployment: when player is on foot, deploy distance widened (`260` vs `190`) so cars can blockade while occupants exit and hunt on foot. Deployment still one-time per car and disabled in final assault.
- Tank ram damage guard: ram damage now applies only when player is in a car (`pp.inCar` required), preventing police-vehicle ram damage against on-foot player.

## Notes / behavior intent
- On foot: police cars position/blockade and stop/slow, then deployed cops hunt on foot.
- In car: police cars/tank retain ramming/pursuit pressure.
- Civilian car behavior untouched (separate system).

## Validation
- No automated tests run (logic-only defensive change in `src/police.js`).
