# Pay 'n' Spray (Dockside Fix & Paint) pricing — status

## Change
- Repair and paint are now **separate purchases** (no bundled "repair + repaint" charge).
- **Repair:** `BODY_SHOP_REPAIR_COST = 67` coins (was 100). Fixes the car to full HP.
- **Paint colors:** each costs only its own price, 5–50 coins (was 100 + color = 105–150 when unrepaired):
  Red 5, Blue 10, Green 15, Yellow 20, Grey 30, Black 40, White 50.
- Painting does **not** repair the car. It still changes color, clears cops/heat, and opens the bay door to drive out.
- Repair state remains per bay session (repair button becomes disabled/"Repair Complete (67c paid)" after purchase; colors stay available at 5–50c).
- Updated shop labels, descriptions, badges, subtitle, bay prompt/marker prompt, refusal messages, and `car:painted` payload (`cost`/`totalCost` are the paint price only; `car:repaired` is emitted only by the repair action).

## Files
- `src/interactions.js` — pricing constants/colors, `_bodyShopItems()`, `_buildShopState('bodyshop')`, `shopAction` (`repairCar` / `paintCar`), prompts.

## Verification
- Headless Chrome probe against `index.html` (Car at 704,1174, HP 40/100, 500 coins):
  - Shop lists Repair Car (67c) and colors 5/10/15/20/30/40/50c with matching prices/badges/descriptions.
  - Paint-only first: Red charged 5c (500→495), car HP stayed 40/100, color changed, heat 3→0, shop closed.
  - Repair: 67c charged (500→433), HP 40→100, repair item disabled at 67c, colors still 5–50c.
  - Paint after repair: Blue charged 10c only (433→423), HP stayed 100.
  - Insufficient funds: 66c blocks repair with "Not enough coins (67c needed for repair)."; 49c blocks White with "Not enough coins for White (50c)." No coins or HP change.
- Screenshot: `tests/artifacts/bodyshop_pricing.png`.
