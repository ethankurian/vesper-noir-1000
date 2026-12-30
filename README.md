# VESPER NOIR: 1000

A top-down 2D noir crime game that runs entirely in the browser. Built with vanilla JavaScript and the Canvas 2D API — no build step, no dependencies, no external assets. Every sound and every pixel is generated procedurally at runtime.

> Vesper City rains. Commissioner Silas Crane runs the VCPD *and* the pension-fund racket. Ex-getaway driver **Mara Voss** has one night to reach **1,000 coins**, expose the black ledger, and settle the score at St. Jude Lighthouse.

## Play

**macOS one-click:** double-click `play.command` (serves the folder at `http://127.0.0.1:8137` and opens your browser).

**Any platform** — from this folder, run:

```bash
python3 -m http.server 8137
```

Then open <http://127.0.0.1:8137/index.html>.

You can also open `index.html` directly in a modern browser.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` / arrows | Move on foot · drive |
| Mouse | Aim |
| Left click | Shoot |
| `Shift` | Sprint |
| `E` | Interact · enter/exit/jack a car · hold to crack a vault · sell a car at Sal's |
| `R` | Reload |
| `Space` | Handbrake (in a car) |
| `Tab` / `M` | City map |
| `Esc` / `P` | Pause |
| `Space` / `Enter` / click | Advance cutscenes (`Esc` skips) |

## What's in the game

- **A living city** — weather cycle (drizzle, storms, fog, clear), water, roads, sky, eight landmarks, and three robbable banks.
- **The loop** — steal cars, sell them at Sal's scrapyard, rob vaults with stealth or force, and dodge an escalating 0–6★ police response (patrol cars, SWAT, helicopter).
- **Six story chapters** — a full noir script with cutscenes, side banks, and a final showdown at the lighthouse.
- **Procedural audio** — WebAudio music modes, engine, siren, rain ambience, and all sound effects synthesized in code.

## Project layout

```
index.html          entry point (classic scripts, offline-friendly)
play.command        macOS launcher
css/                base, HUD/UI, and cutscene styles
src/
  core/             config, input, world (lead-owned core)
  weather.js water.js roads.js sky.js buildings.js   environment
  combat.js vehicles.js player.js civilians.js police.js interactions.js   gameplay
  audio.js story.js ui.js main.js   systems & glue
docs/               design docs, story bible, contracts, QA checklist, dev notes
tests/              headless-Chrome CDP test runner, module test pages, artifacts
```

## Tests

The test harness drives headless Chrome over the DevTools protocol and needs only Python 3 and Chrome:

```bash
python3 tests/smoke.py
```

Module-level test pages live in `tests/modules/` and can be opened in a browser. Generated screenshots and reports are written to `tests/artifacts/` (ignored by git).

## Docs

- [`docs/STORY.md`](docs/STORY.md) — story bible and cutscene scripts
- [`docs/PLAN.md`](docs/PLAN.md) — design plan and economy math
- [`docs/CONTRACTS.md`](docs/CONTRACTS.md) — module contracts
- [`docs/QA_CHECKLIST.md`](docs/QA_CHECKLIST.md) — test checklist
- [`docs/status/`](docs/status) — development and QA notes
