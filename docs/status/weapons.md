# Weapons / Armor / Ammo (player+combat agent)

## Files changed (owned only)
- `src/player.js` — weapon tiers, ammo, armor, pickup handling, shooting/reload integration.
- `src/combat.js` — no functional contract change needed; verified compatible (bullets already carry damage/radius/color/glow/life/owner/team).

## What was implemented
- **Weapon tiers** (`NC.WeaponTiers` / `NC.Player.WEAPON_TIERS`): `common`, `uncommon`, `rare`, `legendary` (legendary is the highest tier).
  - Each defines: `name, damage, magSize, fireRate, reloadTime, bulletSpeed, range, ammoCapacity/reserveMax, color, glow`.
  - Higher tiers = more damage, larger mag, larger reserve cap, faster fire/reload, faster/longer-range bullets.
- **Player starts with NO gun** (empty hand). LMB does nothing without a weapon.
- **Player state added/kept**: `weapon` (null|def), `ammoInMag`, `ammoReserve`, `ammo` (compat mirror of mag), `armor` (0-100), `maxArmor` (100), `reloadT`, `hp/maxHp`.
- **APIs**:
  - `NC.Player.equipWeapon(weaponDefOrName, opts?)` — accepts tier string (`'rare'`), def object, or `{tier:'rare'}`. Fills mag by default and gives 50% reserve by default (opts can override `ammoInMag`, `ammoReserve`/`reserve`).
  - `NC.Player.giveWeapon(weaponDefOrName, ammoOrOpts?)` — convenience alias (pickup-friendly).
  - `NC.Player.addAmmo(amount)` — adds to reserve (clamped to weapon reserveMax). Auto-starts reload if mag empty. No-op if no gun.
  - `NC.Player.addArmor(amount)` — adds armor clamped 0-100.
  - `NC.Player.getWeapon()` / `NC.Player.hasGun()` / `NC.Player.getAmmo()`.
- **Pickup events (easy for interactions.js)**:
  - `pickup:weapon` / `pickup:gun` payload: tier string or `{ weapon|tier|id, ammoInMag?, ammoReserve?, ammo?, mag?, reserve? }`.
  - `pickup:ammo` payload: number or `{amount|ammo|count}`.
  - `pickup:armor` payload: number or `{amount|armor|value}`.
  - Also emits `player:weaponEquipped`, `player:ammoChanged`, `player:armorChanged`, `player:reloadStart/End`, `player:damaged`.
- **Shooting** uses current weapon stats (damage, fireRate, bulletSpeed, range/life, color). No gun => no shot. Reload uses weapon `reloadTime` and consumes `ammoReserve`.
- **Armor absorbs damage before HP** in `takeDamage`; remaining damage hits HP. HUD can read `NC.Player.armor/maxArmor`.
- **Combat compatibility** preserved: `Combat.addBullet` unchanged signature/behavior; still defaults damage/owner/color/life/radius/glow; player passes weapon damage.

## Defaults / assumptions
- New game (`reset`): no weapon, no ammo, no armor.
- Respawn (`respawn`): keeps current weapon/ammo/armor (fair default), restores HP to 100, keeps position reset to Sal's start.
- Weapon pickup defaults: full mag + 50% reserve (clamped). Duplicate same-tier pickup tops up reserve a bit if no explicit ammo given.
- `pickup` ammo field is treated as reserve ammo to grant (mag fills by default) for simple interaction use.
- Armor is a simple 0-100 pool (no tiers/types) as requested.

## Test evidence
- `osascript -l JavaScript` syntax check: `SYNTAX OK` for config/combat/player.
- Runtime smoke (JXA mock): confirmed no-gun start, equip tiers, armor absorbs before HP, reset clears loadout, respawn keeps loadout, pickup:weapon/ammo/armor events work.

## Notes for lead / interactions agent
- Call `NC.Player.giveWeapon('rare')` or emit `NC.Events.emit('pickup:weapon',{tier:'rare', ammo:40})`.
- For ground pickups, interactions can emit events when player is near + presses E, or call methods directly.
- UI can display weapon name/tier/ammo via `NC.Player.getWeapon()` and `NC.Player.getAmmo()` and armor via `NC.Player.armor/maxArmor`.
