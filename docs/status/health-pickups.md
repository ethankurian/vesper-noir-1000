# Health pickups

## Done
- Added ground health pickups in `src/interactions.js` (spawn/collect/prompt/draw), same pickup flow as weapon/ammo/armor (walkover auto-pickup + `E` prompt).
- Health values: small = `+25 HP`, big = `+50 HP` (`Player.heal()` caps at max HP).
- Spawn rules:
  - Up to **3 small heals** on the map at a time (random safe map spots).
  - Only **1 big heal** on the map at a time (random safe map spot).
  - When a health pickup is collected, a replacement of the same size spawns randomly.
- Visuals: green plus-sign pickups. Big heal is a green plus with an outer circle ring + "BIG HEAL +50 HP" label.
- Added `pickup:health` event handling in `src/player.js` for completeness.

## Files
- `src/interactions.js`
- `src/player.js`

## Quick verify
- Start game, find green `+` pickups on map.
- Walk over / press `E`: HP increases by 25/50 (capped at max).
- Confirm only 1 big heal exists at once; max 3 small heals exist.
