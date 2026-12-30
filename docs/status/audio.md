# Audio status — NC.Audio

## Files
- `src/audio.js` (only implementation; classic script, `window.NC.Audio`, no deps/files/network)
- `tests/modules/audio_test.html` (headless harness; exposes `window.__audioTestResults`)

## API implemented (exact contract + extras)
`init()`, `unlock()`, `update(dt)`, `sfx(name, opts)`, `setMusic(mode)`, `setEngine(speed, active)`,
`setSiren(level)`, `setAmbience(weatherState)`, `toggleMuted()`, `isMuted()`, `setMuted(b)`, `getState()`.
Extras (harmless): `setTestMode(bool)`, `reset()` (music→none, engine/siren off).

- **Safety first:** every public call is try/catch-guarded and no-ops gracefully before
  `init()`/`unlock()`, with bad args, unknown sfx/music names, or no `AudioContext`
  (headless). Desired music/engine/siren/ambience state is remembered and applied on unlock.
  `init()` lazily creates the context + buses; one-time `pointerdown`/`keydown` listeners
  (bound at load and in `init`) call `unlock()` → `resume()`.
- **Graph:** master (0.35) ← music / sfx / ambience / engine / siren buses. Mute ramps master
  smoothly (`setTargetAtTime`) and persists in-memory. Shared generated 2s noise buffer.
- **SFX (23 names, per-name throttled, `opts.vol/volume/pitch/distance|dist` honored):**
  shot, shot_enemy, police_shot, distant_shot (echoes), hurt, hit, explosion, sale (arpeggio),
  coin, vault (clunk+rise), alarm (two-tone), jack (zip), click, ui, thunder, horn (dual-tone),
  pickup, bust (descending), death, whoosh, siren_blip, engine_start, mission (noir stab).
  Voices disconnect on `onended`; envelope attack/release avoids clicks.
- **Music** (`title` 62bpm pads+motif, `explore` 72bpm pulse+sparse notes, `chase` 120bpm
  16th ostinato+kick/snare/hats, `cutscene` drone, `finale` 132bpm tense pulse, `ending`
  resolved pads, `none`): lookahead scheduled in `update(dt)` only (0.25s horizon, capped
  24 steps/update + backlog shed — no `setInterval`/RAF). Mode switch fades the old per-mode
  gain over 0.3s and disconnects it once faded; scheduled-ahead notes die with that gain.
- **Engine:** lazily-started saw+square+filtered-noise loop; `setEngine` smooths pitch/gain
  from `|speed|` (px/s ÷350 or 0..1), silent when inactive.
- **Siren:** persistent triangle+biquad, gain/pitch/rate scale with level 0..6 (wail swept
  per-frame in `update`), silent at 0.
- **Ambience:** looping generated noise split to rain (lowpass), wind (bandpass) and fog
  (low rumble) gains following `weatherState.rain ?? intensity`, `wind`, `fog`, `type`
  (storm forces wind). Also listens for `NC.Events 'weather:thunder'` → `sfx('thunder')`.
- `getState()`: `{available, initialized/inited, unlocked, muted, masterGain, musicMode/music,
  engine{speed,active,running}, sirenLevel/siren, ambience{rain,intensity,wind,fog,type},
  voices, ctxState}` (+ `sfxCounts/lastSfx/musicStep/ready` in test mode).

## Test evidence
Headless Chrome (`--headless=new --dump-dom`, file URL, `config.js`+`audio.js`):
- `--autoplay-policy=no-user-gesture-required`: **all 16 checks pass, 0 errors**;
  `ctxState:"running"`, all 23 sfx counted, mute/setMuted, all 7 music modes, siren clamp.
- Default policy (context `suspended`): **PASS, no JS errors** (calls safely no-op).
- Transient voice count high right after firing all 23 overlapping sfx at once (93 in test
  snapshot) — voices self-disconnect on end; normal throttled play is far lower.
- (No `node` on this machine, so syntax was verified by Chrome parsing/executing the file.)

## Deviations / assumptions for lead
- None from contract. `opts` for sfx is my own extension (vol/pitch/distance); unknown opts ignored.
- Main wiring expected: `Audio.init()` at boot, `Audio.unlock()` from Start click (gesture
  listener is a backstop), `Audio.update(dt)` every frame, `setMusic('title'|'explore'|…)`
  on state change, `setEngine(car.speed, inCar)` per frame, `setSiren(Police.getStars())`,
  `setAmbience(Weather.getState())`. All guarded calls in other modules already match.
- Chrome may log one benign “AudioContext was not allowed to start” *warning* if `init()`
  runs before a gesture; context stays `suspended` and silent until `unlock()` — no errors.

## UI/audio integration check (this pass)
- Re-verified `src/audio.js` against contract: all required SFX names present (including `shot,shot_enemy,police_shot,hurt,hit,explosion,sale,coin,vault,alarm,jack,click,ui,thunder,horn,pickup,bust,death,whoosh,siren_blip,engine_start,mission,distant_shot`), music modes `title/explore/chase/cutscene/finale/ending/none`, engine/siren/ambience controls, mute/toggle/getState/unlock/init/update all present.
- No code changes needed; JS bracket sanity check passed.
