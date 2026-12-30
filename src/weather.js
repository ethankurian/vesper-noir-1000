/* VESPER NOIR: 1000 — NC.Weather
 * Auto-cycling noir weather: heavy rain by default, drizzle / storm (lightning +
 * thunder) / fog / clear on a 35–60s cycle. Deterministic internal RNG, capped
 * particles, dt-based updates only (no own RAF loop), no external assets.
 *
 * API (CONTRACTS §4):
 *   init()  update(dt)  set(type, opts)  getState()  isRaining()
 *   drawGround(ctx, cam, t)  world-space puddles / ripples / splashes / glints
 *   drawScreen(ctx, w, h, t) screen-space rain streaks / fog / droplets / flash
 * Events: 'weather:changed' {type,label}, 'weather:thunder' {x,y,intensity}
 * Guarded audio: NC.Audio.sfx('thunder') via try/catch, only if present.
 */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const TAU = Math.PI * 2;
  const VIEW_W = 1280, VIEW_H = 720;
  const MAX_DROPS = 340, MAX_RIPPLES = 90, MAX_SPLASHES = 120, MAX_WINDOW = 56, PUDDLES = 150;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* Deterministic xorshift RNG (never Math.random for weather state). */
  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    const fn = function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
    fn.range = function (a, b) { return a + fn() * (b - a); };
    fn.int = function (a, b) { return Math.floor(a + fn() * (b - a + 1)); };
    fn.pick = function (arr) { return arr[Math.floor(fn() * arr.length)]; };
    return fn;
  }

  /* Presets: rain/fog in 0..1, intensity 0..1, wind = wind-speed px/s,
   * windAngle = direction the wind blows toward (0 = east, PI/2 = south). */
  const PRESETS = {
    rain:    { label: 'HEAVY RAIN', intensity: 0.78, rain: 0.78, fog: 0.16, wind: 55,  windAngle: 1.05 },
    drizzle: { label: 'DRIZZLE',    intensity: 0.32, rain: 0.32, fog: 0.30, wind: 28,  windAngle: 1.15 },
    storm:   { label: 'STORM',      intensity: 1.00, rain: 1.00, fog: 0.34, wind: 135, windAngle: 0.95 },
    fog:     { label: 'FOG',        intensity: 0.08, rain: 0.03, fog: 0.92, wind: 9,   windAngle: 0.60 },
    clear:   { label: 'CLEAR',      intensity: 0.00, rain: 0.00, fog: 0.07, wind: 14,  windAngle: 0.80 }
  };
  const TYPES = Object.keys(PRESETS);
  /* Weighted auto-cycle pool (storm is occasional; rain is the home weather). */
  const CYCLE_WEIGHTS = { rain: 24, drizzle: 22, storm: 16, fog: 22, clear: 16 };
  const TINTS = ['#6ee7ef', '#f2b24b', '#ffb347', '#9fc6dc', '#c77fb0', '#7fd4c1'];

  // ---- module state (single object, lazily built so calls before init() work)
  let S = null;

  function rngFactory() { return makeRng(0x9E3779B9 ^ 0x56455350); } // "VESPER"-ish seed

  function emit(type, detail) {
    try { if (NC.Events && NC.Events.emit) NC.Events.emit(type, detail); } catch (e) { /* never break frame */ }
  }
  function thunderSfx() {
    try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('thunder'); } catch (e) { /* guarded */ }
  }

  function buildPools() {
    const rng = S.rng;
    // Screen-space rain streaks, stored in 1280x720 reference space.
    S.drops = [];
    for (let i = 0; i < MAX_DROPS; i++) {
      const layer = rng.int(0, 2);
      S.drops.push({
        x: rng.range(-30, VIEW_W + 30), y: rng.range(-VIEW_H, VIEW_H),
        len: rng.range(11, 24) * (0.75 + layer * 0.22),
        speed: rng.range(680, 980) * (0.72 + layer * 0.28),
        layer: layer, wob: rng.range(0, TAU)
      });
    }
    // "Window" droplets clinging to the lens (screen space, normalized coords).
    S.windowDrops = [];
    for (let i = 0; i < MAX_WINDOW; i++) {
      S.windowDrops.push({
        x: rng(), y: rng(), r: rng.range(0.9, 3.4),
        vy: rng.range(2, 14), a: rng.range(0.35, 1)
      });
    }
    // World-space splash particles near the camera (capped ring pool).
    S.splashes = [];
    for (let i = 0; i < MAX_SPLASHES; i++) S.splashes.push({ x: 0, y: 0, age: 9, life: 1, vx: 0, vy: 0, on: false });
    S.splashHead = 0;
    // World-space expanding ripple rings near the camera.
    S.ripples = [];
    for (let i = 0; i < MAX_RIPPLES; i++) S.ripples.push({ x: 0, y: 0, age: 9, life: 1, maxR: 10, on: false });
    S.rippleHead = 0;
  }

  function buildPuddles() {
    // Separate fixed seed: puddle layout is stable regardless of call order.
    const rng = makeRng(0x51D9E5);
    const W = (NC.World) || {};
    const landR = (NC.CFG && NC.CFG.LAND_RIGHT) || 3480;
    const landB = (NC.CFG && NC.CFG.LAND_BOTTOM) || 2480;
    S.puddles = [];
    for (let i = 0; i < PUDDLES; i++) {
      let x, y;
      if (rng() < 0.72 && W.randomRoadPoint) {
        try { const p = W.randomRoadPoint(rng); x = p.x + rng.range(-46, 46); y = p.y + rng.range(-46, 46); }
        catch (e) { x = rng.range(40, landR - 40); y = rng.range(40, landB - 40); }
      } else {
        x = rng.range(40, landR - 40); y = rng.range(40, landB - 40);
      }
      x = clamp(x, 24, landR - 24); y = clamp(y, 24, landB - 24);
      const rx = rng.range(18, 72);
      S.puddles.push({
        x: x, y: y, rx: rx, ry: rx * rng.range(0.32, 0.58),
        rot: rng.range(-0.35, 0.35), phase: rng(), tint: TINTS[rng.int(0, TINTS.length - 1)],
        gx: rng.range(-0.55, 0.55), gy: rng.range(-0.4, 0.4), gs: rng.range(0.5, 1.4)
      });
    }
  }

  function ensureInit(fromInit) {
    if (S && S.ready) return;
    const prev = S;
    S = {
      ready: true, type: 'rain', label: PRESETS.rain.label,
      intensity: PRESETS.rain.intensity, rain: PRESETS.rain.rain, fog: PRESETS.rain.fog,
      wind: PRESETS.rain.wind, windAngle: PRESETS.rain.windAngle,
      flash: 0, wetness: 0.85, gust: 1, t: 0, elapsed: 0,
      duration: 48, hold: false,
      nextStrike: 0, thunderIn: -1, secondFlashIn: -1, thunderPower: 0,
      spawnAcc: 0, rippleAcc: 0,
      rng: prev && prev.rng ? prev.rng : rngFactory(),
      drops: [], windowDrops: [], splashes: [], ripples: [], puddles: []
    };
    buildPools(); buildPuddles();
    scheduleCycleFromRng();
    if (fromInit) emit('weather:changed', { type: S.type, label: S.label });
  }

  function scheduleCycleFromRng() {
    S.duration = S.rng.range(35, 60);
    if (S.type === 'storm') S.nextStrike = S.rng.range(0.8, 3.2); // first flash shortly after entering a storm
  }

  function pickNextType() {
    let total = 0, k;
    for (k in CYCLE_WEIGHTS) if (k !== S.type) total += CYCLE_WEIGHTS[k];
    let roll = S.rng() * total;
    for (k in CYCLE_WEIGHTS) {
      if (k === S.type) continue;
      roll -= CYCLE_WEIGHTS[k];
      if (roll <= 0) return k;
    }
    return 'rain';
  }

  function applyPreset(type, opts) {
    const p = PRESETS[type];
    S.type = type; S.label = p.label;
    S.intensity = clamp(opts && opts.intensity != null ? +opts.intensity : p.intensity, 0, 1);
    S.rain = clamp(opts && opts.rain != null ? +opts.rain : p.rain, 0, 1);
    S.fog = clamp(opts && opts.fog != null ? +opts.fog : p.fog, 0, 1);
    S.wind = Math.max(0, opts && opts.wind != null ? +opts.wind : p.wind);
    S.windAngle = opts && opts.windAngle != null ? +opts.windAngle : p.windAngle;
    S.elapsed = 0;
    S.hold = !!(opts && opts.hold);
    S.duration = opts && opts.duration != null ? Math.max(1, +opts.duration) : S.rng.range(35, 60);
    if (S.rain > 0.05) S.wetness = Math.max(S.wetness, clamp(S.rain + 0.15, 0, 1));
    if (type === 'storm') S.nextStrike = Math.min(S.nextStrike > 0 ? S.nextStrike : 9, S.rng.range(0.6, 2.4));
    else { S.nextStrike = 0; S.thunderIn = -1; }
    if (type !== 'storm') S.flash = 0; // stale flash should not linger into clear/fog
  }

  function camRect(cam) {
    const c = cam || NC.Camera || { x: 0, y: 0 };
    return { x: +(c.x || 0), y: +(c.y || 0), w: +(c.w || VIEW_W) || VIEW_W, h: +(c.h || VIEW_H) || VIEW_H, ox: c.ox || 0, oy: c.oy || 0 };
  }

  // Enter world space exactly once: if the caller already translated by -cam
  // (detected via current transform), do not translate again.
  function enterWorld(ctx, c) {
    let already = false;
    try {
      if (ctx.getTransform) {
        const tr = ctx.getTransform();
        if (tr && ((Math.abs(tr.e) > 0.5 || Math.abs(tr.f) > 0.5))) already = true;
      }
    } catch (e) { /* ignore */ }
    if (!already) ctx.translate(-(c.x + c.ox), -(c.y + c.oy));
  }
  // Enter screen space: drop any world translation, keep caller's scale.
  function enterScreen(ctx) {
    try {
      if (ctx.getTransform && ctx.setTransform) {
        const tr = ctx.getTransform();
        if (tr && (Math.abs(tr.e) > 0.5 || Math.abs(tr.f) > 0.5)) ctx.setTransform(tr.a, 0, 0, tr.d, 0, 0);
      }
    } catch (e) { /* ignore */ }
  }

  function spawnSplash(cam) {
    const s = S.splashes[S.splashHead]; S.splashHead = (S.splashHead + 1) % MAX_SPLASHES;
    s.on = true; s.age = 0; s.life = S.rng.range(0.22, 0.45);
    s.x = cam.x + S.rng.range(-30, cam.w + 30); s.y = cam.y + S.rng.range(-30, cam.h + 30);
    s.vx = S.rng.range(-26, 26); s.vy = S.rng.range(-72, -28);
  }
  function spawnRipple(cam) {
    const r = S.ripples[S.rippleHead]; S.rippleHead = (S.rippleHead + 1) % MAX_RIPPLES;
    r.on = true; r.age = 0; r.life = S.rng.range(0.55, 1.05); r.maxR = S.rng.range(7, 20);
    r.x = cam.x + S.rng.range(-20, cam.w + 20); r.y = cam.y + S.rng.range(-20, cam.h + 20);
  }

  function fireStrike(power) {
    S.flash = clamp(power, 0, 1);
    S.thunderPower = S.flash;
    S.thunderIn = S.rng.range(0.25, 1.15); // sound arrives after the flash
    if (S.rng() < 0.38) S.secondFlashIn = S.rng.range(0.1, 0.3); // double-strike flicker
  }

  const Weather = NC.Weather = {
    /* Idempotent. Starts in heavy rain. Safe to call repeatedly. */
    init() { ensureInit(true); },

    /* Force weather now and reset the auto-cycle timer.
     * opts: {duration, hold, intensity, rain, fog, wind, windAngle, silent} */
    set(type, opts) {
      ensureInit(false);
      if (!PRESETS[type]) type = 'rain';
      const changed = type !== S.type;
      applyPreset(type, opts || {});
      if (!opts || !opts.silent) emit('weather:changed', { type: S.type, label: S.label });
      return S.type;
    },

    isRaining() { ensureInit(false); return S.rain > 0.04; },

    getState() {
      ensureInit(false);
      const wx = Math.cos(S.windAngle) * S.wind * S.gust;
      const wy = Math.sin(S.windAngle) * S.wind * S.gust;
      return {
        type: S.type, label: S.label,
        intensity: S.intensity, rain: S.rain, fog: S.fog,
        wind: S.wind, windAngle: S.windAngle, windSpeed: S.wind, windX: wx, windY: wy,
        flash: clamp(S.flash, 0, 1), wetness: S.wetness, gust: S.gust,
        elapsed: S.elapsed, duration: S.duration, nextIn: S.hold ? Infinity : Math.max(0, S.duration - S.elapsed),
        hold: S.hold, raining: S.rain > 0.04, time: S.t,
        counts: {
          drops: Math.floor(S.rain * MAX_DROPS), splashes: countOn(S.splashes),
          ripples: countOn(S.ripples), puddles: S.puddles.length, window: Math.floor(MAX_WINDOW * clamp(S.rain * 1.2, 0, 1))
        }
      };
    },

    /* Full weather reset (contract §2): back to heavy rain, fresh deterministic cycle. */
    reset() {
      const rng = S && S.rng ? S.rng : rngFactory();
      S = null; ensureInit(false); S.rng = rng;
      applyPreset('rain', {});
      S.flash = 0; S.wetness = 0.85; S.t = 0;
      buildPools(); buildPuddles();
      emit('weather:changed', { type: S.type, label: S.label });
    },

    update(dt) {
      ensureInit(false);
      dt = +dt;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.1) dt = 0.1; // tab-switch / hitch guard: weather stays dt-based, no jumps
      S.t += dt; S.elapsed += dt;

      // Auto-cycle every 35–60s unless a manual set() asked to hold.
      if (!S.hold && S.elapsed >= S.duration) {
        const next = pickNextType();
        applyPreset(next, {});
        emit('weather:changed', { type: S.type, label: S.label });
      }

      // Wetness: ground soaks up while raining, dries slowly under clear skies.
      const wetTarget = S.rain > 0.04 ? clamp(S.rain + 0.22, 0, 1) : (S.fog > 0.5 ? 0.32 : 0.10);
      S.wetness = lerp(S.wetness, wetTarget, 1 - Math.exp(-0.55 * dt));

      // Gust envelope (storms gust hard; calm weather barely moves).
      const gustAmp = S.type === 'storm' ? 0.5 : (S.rain > 0.3 ? 0.22 : 0.08);
      S.gust = 1 + gustAmp * Math.sin(S.t * 0.9) + gustAmp * 0.6 * Math.sin(S.t * 2.37 + 1.7);

      // Lightning: decaying flash, occasional double-strike, delayed thunder.
      S.flash *= Math.exp(-5.2 * dt);
      if (S.flash < 0.004) S.flash = 0;
      if (S.secondFlashIn > 0) {
        S.secondFlashIn -= dt;
        if (S.secondFlashIn <= 0) { S.secondFlashIn = -1; S.flash = Math.max(S.flash, S.thunderPower * S.rng.range(0.45, 0.75)); }
      }
      if (S.type === 'storm' && S.rain > 0.5) {
        S.nextStrike -= dt;
        if (S.nextStrike <= 0) {
          fireStrike(S.rng.range(0.65, 1));
          S.nextStrike = S.rng.range(3.5, 9.5);
        }
      }
      if (S.thunderIn > 0) {
        S.thunderIn -= dt;
        if (S.thunderIn <= 0) {
          S.thunderIn = -1;
          emit('weather:thunder', { x: 0, y: 0, intensity: S.thunderPower });
          thunderSfx();
        }
      }
      if (S.type === 'storm') S.flash = Math.min(1, S.flash); // keep in 0..1 after double-strike

      // Rain streaks (screen reference space). Active count scales with rain.
      const active = Math.floor(S.rain * MAX_DROPS);
      const wvx = Math.cos(S.windAngle) * S.wind * S.gust;
      const wvy = Math.sin(S.windAngle) * S.wind * S.gust * 0.35;
      for (let i = 0; i < MAX_DROPS; i++) {
        const d = S.drops[i];
        if (i >= active) continue;
        d.x += (wvx * (1.15 + d.layer * 0.4) + Math.sin(S.t * 3 + d.wob) * 4) * dt;
        d.y += (d.speed + wvy) * dt;
        if (d.y > VIEW_H + 30) { d.y = S.rng.range(-60, -5); d.x = S.rng.range(-30, VIEW_W + 30) - (wvx > 0 ? 40 : 0); }
        if (d.x > VIEW_W + 50) d.x = -40; else if (d.x < -60) d.x = VIEW_W + 40;
      }

      // Window droplets creep downward while it rains.
      const wActive = Math.floor(MAX_WINDOW * clamp(S.rain * 1.25, 0, 1));
      for (let i = 0; i < wActive; i++) {
        const d = S.windowDrops[i];
        d.y += d.vy * dt / VIEW_H;
        if (d.y > 1.02) { d.y = S.rng.range(-0.05, 0.02); d.x = S.rng(); }
      }

      // Splashes + ripples spawned near the (current) camera, rate ∝ rain.
      const cam = camRect(NC.Camera);
      if (S.rain > 0.04) {
        S.spawnAcc += dt * (14 + S.rain * 55);
        while (S.spawnAcc >= 1) { S.spawnAcc -= 1; spawnSplash(cam); }
        S.rippleAcc += dt * (5 + S.rain * 16);
        while (S.rippleAcc >= 1) { S.rippleAcc -= 1; spawnRipple(cam); }
      }
      for (let i = 0; i < MAX_SPLASHES; i++) {
        const s = S.splashes[i]; if (!s.on) continue;
        s.age += dt; if (s.age >= s.life) { s.on = false; continue; }
        s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt;
      }
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = S.ripples[i]; if (!r.on) continue;
        r.age += dt; if (r.age >= r.life) r.on = false;
      }
    },

    /* World space (caller may already have translated by -cam; handled).
     * Puddles with wet-glint streaks + phase-cycled ripple rings, plus the
     * live splash/ripple pools. Everything culled to the view. */
    drawGround(ctx, cam, t) {
      if (!ctx) return;
      ensureInit(false);
      const c = camRect(cam);
      const tt = t == null ? S.t : +t;
      if (!(S.wetness > 0.02)) return;
      const pad = 90;
      const vx0 = c.x - pad, vy0 = c.y - pad, vx1 = c.x + c.w + pad, vy1 = c.y + c.h + pad;
      ctx.save();
      enterWorld(ctx, c);
      ctx.lineWidth = 1;

      // --- puddles ---
      for (let i = 0; i < S.puddles.length; i++) {
        const p = S.puddles[i];
        if (p.x + p.rx < vx0 || p.x - p.rx > vx1 || p.y + p.ry < vy0 || p.y - p.ry > vy1) continue;
        const a = clamp(S.wetness, 0, 1);
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        // dark slick body
        ctx.fillStyle = 'rgba(16,26,38,' + (0.42 * a + 0.10) + ')';
        ctx.beginPath(); ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, TAU); ctx.fill();
        // sky sheen
        ctx.fillStyle = hexA(p.tint, 0.07 * a);
        ctx.beginPath(); ctx.ellipse(-p.rx * 0.12, -p.ry * 0.18, p.rx * 0.72, p.ry * 0.62, 0, 0, TAU); ctx.fill();
        // wet reflection glints: two short streaks, pulsing deterministically
        const gp = 0.5 + 0.5 * Math.sin(tt * (1.1 + p.gs) + p.phase * TAU * 3);
        ctx.strokeStyle = hexA(p.tint, (0.10 + 0.26 * gp) * a);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p.gx * p.rx - p.rx * 0.34, p.gy * p.ry); ctx.lineTo(p.gx * p.rx + p.rx * 0.22, p.gy * p.ry);
        ctx.moveTo(p.gx * p.rx - p.rx * 0.14, p.gy * p.ry + p.ry * 0.45); ctx.lineTo(p.gx * p.rx + p.rx * 0.3, p.gy * p.ry + p.ry * 0.45);
        ctx.stroke();
        // ripple rings: two phase-offset expanding ellipses while raining
        if (S.rain > 0.05) {
          for (let k = 0; k < 2; k++) {
            const cyc = (tt * 0.55 + p.phase + k * 0.5) % 1;
            if (cyc < 0) continue;
            ctx.strokeStyle = 'rgba(190,220,240,' + ((1 - cyc) * 0.38 * S.rain * a).toFixed(3) + ')';
            ctx.beginPath(); ctx.ellipse(0, 0, p.rx * 0.75 * cyc + 1, p.ry * 0.75 * cyc + 1, 0, 0, TAU); ctx.stroke();
          }
        }
        ctx.restore();
      }

      // --- live ripples (expanding rings from update spawns) ---
      if (S.rain > 0.04) {
        for (let i = 0; i < MAX_RIPPLES; i++) {
          const r = S.ripples[i]; if (!r.on) continue;
          if (r.x < vx0 || r.x > vx1 || r.y < vy0 || r.y > vy1) continue;
          const k = r.age / r.life;
          ctx.strokeStyle = 'rgba(200,228,245,' + ((1 - k) * 0.45 * S.rain).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(r.x, r.y, 1 + r.maxR * k, (1 + r.maxR * k) * 0.45, 0, 0, TAU); ctx.stroke();
        }
        // --- splashes: tiny crown ticks with a fading ground ring ---
        ctx.lineWidth = 1.1;
        for (let i = 0; i < MAX_SPLASHES; i++) {
          const s = S.splashes[i]; if (!s.on) continue;
          if (s.x < vx0 || s.x > vx1 || s.y < vy0 || s.y > vy1) continue;
          const k = s.age / s.life;
          const al = (1 - k) * 0.6 * S.rain;
          ctx.strokeStyle = 'rgba(205,232,248,' + al.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(s.x - 3, s.y); ctx.lineTo(s.x - 1, s.y - 3.5);
          ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + 0.5, s.y - 4.5);
          ctx.moveTo(s.x + 3, s.y); ctx.lineTo(s.x + 2, s.y - 3);
          ctx.stroke();
        }
      }
      ctx.restore();
    },

    /* Screen space: atmospheric dim + fog gradient/bands, rain streaks,
     * window droplets, lightning flash. Deliberately subtle so the game
     * underneath stays readable. */
    drawScreen(ctx, w, h, t) {
      if (!ctx) return;
      ensureInit(false);
      const W = w > 0 ? +w : VIEW_W, H = h > 0 ? +h : VIEW_H;
      const tt = t == null ? S.t : +t;
      const sx = W / VIEW_W, sy = H / VIEW_H;
      ctx.save();
      enterScreen(ctx);

      // 1) atmospheric dimming (storm/fog/rain all mute the scene a touch)
      const dim = clamp(S.fog * 0.16 + S.rain * 0.10 + (S.type === 'storm' ? 0.05 : 0) - S.flash * 0.12, 0, 0.34);
      if (dim > 0.005) { ctx.fillStyle = 'rgba(8,14,24,' + dim.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }

      // 2) fog gradient + drifting fog bands
      if (S.fog > 0.02) {
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(150,175,200,' + (S.fog * 0.30).toFixed(3) + ')');
        g.addColorStop(0.45, 'rgba(140,165,190,' + (S.fog * 0.10).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(155,180,205,' + (S.fog * 0.20).toFixed(3) + ')');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        // soft drifting fog strata: full-width bands with faded top/bottom edges
        for (let i = 0; i < 4; i++) {
          const by = (H * (0.14 + i * 0.24) + Math.sin(tt * (0.11 + i * 0.05) + i * 1.7) * H * 0.035);
          const bh = H * 0.15;
          const pulse = 0.75 + 0.25 * Math.sin(tt * 0.23 + i * 2.1 + S.wind * 0.01);
          const bg = ctx.createLinearGradient(0, by - bh, 0, by + bh);
          bg.addColorStop(0, 'rgba(165,190,215,0)');
          bg.addColorStop(0.5, 'rgba(165,190,215,' + (S.fog * 0.13 * pulse).toFixed(3) + ')');
          bg.addColorStop(1, 'rgba(165,190,215,0)');
          ctx.fillStyle = bg; ctx.fillRect(0, by - bh, W, bh * 2);
        }
      }

      // 3) rain streaks, batched into three alpha layers
      const active = Math.floor(S.rain * MAX_DROPS);
      if (active > 0) {
        const wvx = Math.cos(S.windAngle) * S.wind * S.gust;
        for (let layer = 0; layer < 3; layer++) {
          ctx.strokeStyle = layer === 0 ? 'rgba(170,205,232,0.28)' : (layer === 1 ? 'rgba(185,218,240,0.42)' : 'rgba(205,232,250,0.58)');
          ctx.lineWidth = layer === 2 ? 1.6 : 1.1;
          ctx.beginPath();
          for (let i = 0; i < active; i++) {
            const d = S.drops[i];
            if (d.layer !== layer) continue;
            const vx = (wvx * (1.15 + d.layer * 0.4)) * dtScale(sx), vy = d.speed;
            const inv = 1 / Math.max(1, Math.hypot(vx, vy));
            const bx = vx * inv * d.len * sx, by = vy * inv * d.len * sy;
            const x = d.x * sx, y = d.y * sy;
            ctx.moveTo(x - bx, y - by); ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // 4) window droplets (lens condensation), kept faint
      const wActive = Math.floor(MAX_WINDOW * clamp(S.rain * 1.25, 0, 1));
      if (wActive > 0) {
        for (let i = 0; i < wActive; i++) {
          const d = S.windowDrops[i];
          const x = d.x * W, y = d.y * H, r = Math.max(0.7, d.r * sx);
          ctx.fillStyle = 'rgba(175,215,240,' + (0.13 * d.a * S.rain + 0.02).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(230,245,255,' + (0.22 * d.a * S.rain).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.35, Math.max(0.4, r * 0.35), 0, TAU); ctx.fill();
        }
      }

      // 5) lightning flash whitening (decays in update)
      if (S.flash > 0.003) {
        ctx.fillStyle = 'rgba(215,232,255,' + (S.flash * 0.42).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(240,248,255,' + (S.flash * 0.20).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H * 0.55);
      }
      ctx.restore();
    }
  };

  function countOn(arr) { let n = 0; for (let i = 0; i < arr.length; i++) if (arr[i] && arr[i].on) n++; return n; }
  function dtScale(s) { return s; } // velocity x already in reference px; sx applied to length only
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + clamp(a, 0, 1).toFixed(3) + ')';
  }

  // Test/debug introspection (read-only snapshot; not part of the contract surface).
  Weather._debug = function () {
    ensureInit(false);
    return { type: S.type, t: S.t, flash: S.flash, nextStrike: S.nextStrike, thunderIn: S.thunderIn, rngState: null, drops: S.drops.length, puddles: S.puddles.length };
  };

  // Defined before init() is ever called: every method lazy-inits, so
  // getState()/drawScreen() on the title screen are safe either way.
  if (typeof window !== 'undefined') window.NC = NC;
})();
