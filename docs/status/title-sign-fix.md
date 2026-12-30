# Title Sign Fix

## What changed
- `src/sky.js`: moved `BANK` sign anchor right (`fx: 0.73`, was `0.68`) so it lands on a building mass to the right.
- Centered sign horizontally on the selected building (`sx = b.x + b.w / 2`) instead of clamped offset.
- Kept BANK sign height unchanged by anchoring vertical position to original building reference (`yfx: 0.68`, `sy = by + 26`).
- Added nearest-qualifying-building fallback for sign placement (prevents signs landing in gaps).

## Files touched
- `src/sky.js`
- `docs/status/title-sign-fix.md`

## Notes / verification
- Only sign placement logic in near skyline layer changed; `HOTEL`/`PIER 9` configs unchanged.
- No other source files modified.
- Syntax/runtime check not available in this environment (`node` not installed); change is localized.
