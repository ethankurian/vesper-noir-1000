# Police car-hit damage (status)

## Change
- `src/police.js` (`Police.update`): added player-driven vehicle collection (current `pp.car` + any `Vehicles.list` entry with `driver === 'player'`).
- Added foot-cop vs player-car collision check during the foot-cop update loop.
- On overlap at sufficient speed (`abs(speed) >= 70`), applies damage via existing `damageCop(cop, dmg)` (`dmg = clamp(speed * 0.28, 10, 120)`); `damageCop` kills via existing `killCop` when HP <= 0.
- Applies small knockback + hit SFX; skips further cop processing if killed.

## Notes
- Foot cops (only cops spawned by police system) are now hittable by player-driven cars.
- Cop cars remain damageable via existing vehicle-vs-vehicle collision damage in `src/vehicles.js` (no change needed).
- API/behavior otherwise unchanged; only `src/police.js` edited.
- Sanity check: `python3` brace/paren/bracket balance OK.
