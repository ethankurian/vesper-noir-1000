# Start no-gun check

## Report
"Why do I start with a gun?"

## Investigation
- `src/player.js` `init()`/`reset()` -> `_applyFullReset(..., { keepLoadout: false })` clears weapon/ammo/armor (`weapon=null`, `ammoInMag=0`, `ammoReserve=0`, `armor=0`). `respawn()` keeps loadout (intentional).
- `src/interactions.js` `reset()` also explicitly clears player weapon/ammo/armor on fresh game and does not grant a weapon.
- `src/interactions.js` `_spawnInitialPickups()` places weapon pickups on the map (including a common pistol near start at ~+120,-40 from spawn), but does **not** auto-equip anything.
- Pickup collection only happens on proximity auto-pickup (`PICKUP_AUTO_RADIUS = 20`) or pressing E near a pickup; no spawn-time auto-collect.
- Searched codebase for startup weapon grants (`equipWeapon/giveWeapon/Street Pistol`) — no new-game weapon grant found outside pickup/loot handling.

## Outcome
No code bug found. Player starts unarmed by default. User clarified they spawned on/near a weapon pickup icon, which explains the perceived "start with gun."

## Changes
None (no code edits).
