# Interactions status (interactions agent)

## Files owned/edited
- `src/interactions.js` (reviewed; no logic changes required)
- `docs/status/interactions.md`

## API / behavior (matches contract)
- `init()`, `reset()`, `update(dt)`, `draw(ctx,cam,t)`, `getPrompt()`, `getBanks()`, `banks` map.
- Car sale (Sal's): active only when `Player.inCar` is inside `SAL_ZONE` (default 165,690,r95), car not dead, not `nosell`. On `E` (consumed): pays `car.value` (or CFG type fallback), `Wallet.add(price,'car_sale')`, `stats.carsSold++`, removes car via `Vehicles.remove`, places player at safe resolved spot near yard, emits `car:sold {car:{id,kind,name,value:price,tags,data}, price, atSal:true}` snapshot (tags preserved for Story M1/M2/M4), plays `sale`/`coin`, toasts. Cooldown 0.4s.
- Bank vaults (on foot, in marker r52, hold `E` 3.5s): progress resets when leaving marker/not holding; on first alarm start emits `bank:alarmStarted {bankId}` and adds +1 heat once per bank (`alarmed` flag). Completion: marks robbed, pays reward once via `Wallet.add(reward,'bank_heist')`, `stats.banksRobbed++`, +1 heat "Vault cracked" (total +2 from bank), emits `bank:robbed {bankId,reward,story}`, sfx `vault`/`coin`.
- Availability: `harborSavings` always; `vesperTrust` after `Story.hasCompleted('m1')` (or allowed if no Story.hasCompleted); `firstMeridian` only while `Story.isMissionActive('m3')`. Robbed stays robbed.
- Input priority: runs before Player (main order). Consumes `KeyE` on sale and while holding/starting bank crack so Player does not exit/jack on same press.

## Reset/respawn note
- `reset()` clears robbed/progress/alarm state (new-game reset). `main.js` calls `Interactions.reset()` only on `startGame()`, not on respawn — correct (robbed banks/progress must persist across death/busted per R1).

## Deps/assumptions
- Uses guarded calls to `NC.World`, `NC.Player`, `NC.Input`, `NC.Wallet`, `NC.Vehicles`, `NC.Police`, `NC.Audio`, `NC.Events`, `NC.UI`, `NC.Story`, `NC.Util`.
- `World.resolveCircle`/`circleHits` used for safe eject; falls back to fixed yard spots.

## Test evidence
- `node --check` unavailable in shell; structural brace/string/comment check passed (`OK`).
- Manual code review against CONTRACTS/STORY/QA checklist (sale snapshot tags, E consume, hold timing, heat +2 bank, availability gates, robbed sticky). No runtime browser run from this agent.
