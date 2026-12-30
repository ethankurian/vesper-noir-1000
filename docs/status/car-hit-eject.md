# Car hit eject (vehicles.js)

## What changed
- `src/vehicles.js` only.
- When a moving car hits the player on foot (`hitPlayerWithCar` contact damage case), the car now stops immediately (`speed=0`, brakes/controls cleared).
- If the car had a `civilian` driver, the driver is ejected (not fleeing):
  - Driver/AI are detached from the car and a temporary standing ped is spawned beside the car (defensive `NC.Civilians._makePed` usage).
  - The ped is held in an idle/wait state near the car each frame (no runaway panic behavior).
  - After a short wait (~1.4-2.2s) and once the player is no longer blocking the car's path/too close, the ped despawns and the driver re-enters.
  - Car restores its saved driver (`civilian`) and saved traffic AI, then continues driving normally.
- Defensive cleanup added for ejected-driver peds on car removal/death.
- Emits `car:driverEjected` and `car:driverReentered` (guarded). No `car:jacked` emit for this case (avoids civilians flee handler).

## Notes / safety
- Guarded all Civilians/Events/Player access with try/catch/shape checks.
- Does not modify civilians.js; uses defensive direct ped spawn/manage fallback pattern.
- Traffic reset safety: ejected temp ped is cleaned on car removal; Vehicles.reset still clears cars/particles/timers as before. Re-entry re-adds car to `NC.Civilians.cars` if it was dropped.

## Manual checks
- Get hit by a moving civilian traffic car on foot: car stops, driver gets out and stands nearby (does not run away).
- Stand in front of/near the car: driver waits.
- Move out of the way/path: after brief wait, driver gets back in and car drives off.
- Confirm no crash when Civilians APIs are missing/changed (defensive guards).

## Clarification applied
- Behavior limited to normal civilian-driven cars only (`driver === 'civilian'`, not police). Police cars are excluded.
- On hit: applies once (speed gated / cooldown) and car stops.
- Driver gets out and waits beside the car (idle), does not run away.
- Driver gets back in and continues driving when player moves out of the car's way/path (distance/path check).
- Cars behind stop naturally because traffic AI already brakes for stopped/slow vehicles ahead in the same lane; ejected car remains in vehicle list as a blocking obstacle.
