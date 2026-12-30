# UI weapons/armor/ammo/loot status

## Ownership touched
- `src/ui.js`
- `css/ui.css`
- `src/audio.js`

## Implemented
- HUD weapon row (top-left): shows current weapon name + tier badge (non-common) with tier color coding:
  - common: gray, uncommon: green, rare: blue, legendary: gold, mythic: red/orange.
  - Shows `Unarmed` when no weapon.
- HUD ammo: shows `mag / reserve` (or mag only) next to weapon; low/empty mag tinted red. Hidden/blank when unarmed.
- HUD armor row: shows armor bar + numeric value when armor > 0; hidden at 0 (minimal indicator by absence).
- Toast support: added `pickup`, `loot`, `ammo`, `armor` toast types/icons/styles (in addition to existing coin/danger/story/info).
- Prompts: existing prompt rendering unchanged and already displays interaction/loot pickup messages cleanly (keycap + text + optional hold bar).

## Player/API compatibility (defensive)
- Weapon read: `Player.getWeapon()` / `Player.weapon` / `Player.currentWeapon` / `Player.equippedWeapon`; falls back to legacy `Player.ammo` as "Pistol".
- Weapon fields supported: `name/label/id`, `tier/rarity`, `ammoInMag/magAmmo/mag/ammo`, `reserve/reserveAmmo/ammoReserve`, `magSize/clipSize`, `unarmed`.
- Armor read: `Player.getArmor()` / `Player.armor` / `Player.armorHp`; max via `maxArmor/armorMax` (default 100).

## Audio SFX added (procedural)
- `pickup_weapon`, `pickup_ammo`, `pickup_armor`, `loot`, `empty` (dry fire) added to throttle + synth cases.

## Notes / risks
- No JS runtime in shell for `node --check`; bracket-balance sanity check passed for edited JS files.
- Did not modify gameplay modules; UI adapts to whichever weapon/armor API shape lands.
