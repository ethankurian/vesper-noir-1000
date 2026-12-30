/* VESPER NOIR: 1000 — NC.Sky: cinematic procedural backdrop (title / cutscene / ending).
 * Classic script, no external assets. Deterministic seeded layout; skyline layers are
 * baked to offscreen canvases per (size, variant) and reused every frame. Per-frame
 * work is a handful of gradients + cached blits + bounded rain/glint strokes.
 * Robust with no NC.Weather and before init() (lazy init, weather fallback). */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function mulberry(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 15), z | 1);
      z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash1(n, seed) {
    let h = Math.imul((n | 0) + 0x9E3779B9, 374761393) + Math.imul((seed | 0) + 11, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  const FALLBACK_WEATHER = { type: 'rain', intensity: 0.55, rain: 0.55, wind: 0.35, windAngle: 0.25, fog: 0.28, flash: 0, label: 'RAIN' };
  function weatherState(override) {
    let ws = null;
    if (override && typeof override === 'object') ws = override;
    else if (NC.Weather && typeof NC.Weather.getState === 'function') {
      try { ws = NC.Weather.getState(); } catch (e) { ws = null; }
    }
    if (!ws || typeof ws !== 'object') ws = FALLBACK_WEATHER;
    // Normalise: accept intensity<->rain aliases, clamp everything.
    const rain = clamp(pickNum(ws.rain, pickNum(ws.intensity, FALLBACK_WEATHER.rain)), 0, 1);
    const fog = clamp(pickNum(ws.fog, ws.type === 'fog' ? 0.8 : FALLBACK_WEATHER.fog), 0, 1);
    return {
      type: ws.type || 'rain', label: ws.label || 'RAIN',
      rain, fog,
      intensity: clamp(pickNum(ws.intensity, rain), 0, 1),
      wind: clamp(pickNum(ws.wind, FALLBACK_WEATHER.wind), -1, 1),
      windAngle: pickNum(ws.windAngle, 0.2),
      flash: clamp(pickNum(ws.flash, 0), 0, 1),
      raw: ws
    };
  }
  function pickNum(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

  const WINDOW_COLORS = ['#ffd9a0', '#ffb347', '#ffe9bf', '#9fd8e8', '#f6c97b', '#e8f2ff'];
  const Sky = NC.Sky = {
    time: 0,
    variant: 'title',
    ready: false,
    _cache: {},          // "WxH:variant" -> {far,mid,near, grain}
    _key: null,
    _drops: null, _glints: null, _clouds: null, _stars: null, _splashes: null,
    _boltT: 0,

    init() {
      this._ensureIndex();
      const w = (NC.CFG && NC.CFG.VIEW_W) || 1280, h = (NC.CFG && NC.CFG.VIEW_H) || 720;
      this._layers(w, h, 'title');
      this.ready = true;
      return this;
    },

    reset() { this.time = 0; this._boltT = 0; },

    getState() {
      return { time: this.time, variant: this.variant, ready: this.ready,
        weather: weatherState(), cacheKey: this._key };
    },

    update(dt) {
      dt = clamp(pickNum(dt, 0), 0, 0.1);
      this.time += dt;
      this._boltT += dt;
      this._ensureIndex();
    },

    /* ---------------- deterministic indices (built once) ---------------- */
    _ensureIndex() {
      if (this._drops) return;
      const rnd = mulberry(20240);
      this._drops = [];
      for (let i = 0; i < 240; i++) this._drops.push({ x: rnd(), y: rnd(), sp: 0.55 + rnd() * 0.85, len: 0.6 + rnd() * 0.9, a: 0.25 + rnd() * 0.75 });
      this._glints = [];
      for (let i = 0; i < 150; i++) this._glints.push({ x: rnd(), y: rnd(), len: 4 + rnd() * 22, ph: rnd() * TAU, sp: 0.6 + rnd() * 2.4, c: rnd() < 0.72 ? 0 : (rnd() < 0.6 ? 1 : 2) });
      this._clouds = [];
      for (let i = 0; i < 16; i++) this._clouds.push({ x: rnd(), y: 0.01 + rnd() * 0.26, s: 0.5 + rnd() * 0.9, sp: 0.004 + rnd() * 0.012, drift: rnd() * TAU, puffs: 5 + (rnd() * 4 | 0) });
      this._stars = [];
      for (let i = 0; i < 90; i++) this._stars.push({ x: rnd(), y: rnd() * 0.5, r: 0.5 + rnd() * 1.1, ph: rnd() * TAU });
      this._splashes = [];
      for (let i = 0; i < 46; i++) this._splashes.push({ x: rnd(), y: rnd(), ph: rnd(), sp: 0.5 + rnd() });
      this._grain = this._makeGrain(128);
    },

    _makeGrain(size) {
      if (typeof document === 'undefined') return null;
      try {
        const c = document.createElement('canvas'); c.width = c.height = size;
        const g = c.getContext('2d'); const img = g.createImageData(size, size);
        const rnd = mulberry(777);
        for (let i = 0; i < img.data.length; i += 4) {
          const v = (rnd() * 255) | 0;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        return c;
      } catch (e) { return null; }
    },

    /* ---------------- baked skyline layers ---------------- */
    _layers(w, h, variant) {
      const key = Math.round(w) + 'x' + Math.round(h) + ':' + variant;
      if (this._cache[key]) { this._key = key; return this._cache[key]; }
      const out = { far: null, mid: null, near: null };
      if (typeof document !== 'undefined') {
        try {
          out.far = this._bakeLayer(w, h, variant, 0);
          out.mid = this._bakeLayer(w, h, variant, 1);
          out.near = this._bakeLayer(w, h, variant, 2);
        } catch (e) { out.far = out.mid = out.near = null; }
      }
      this._cache[key] = out; this._key = key;
      return out;
    },

    _bakeLayer(w, h, variant, n) {
      const dawn = variant === 'ending';
      const horizon = h * 0.815;
      const over = 160;
      const c = document.createElement('canvas');
      c.width = Math.ceil(w + over); c.height = Math.ceil(h);
      const g = c.getContext('2d');
      const cfg = [
        { base: horizon + 4,  hMin: 0.10, hMax: 0.34, color: dawn ? '#2a3d55' : '#1d3247', winA: 0.35, winP: 0.13, seed: 1101 },
        { base: horizon + 14, hMin: 0.16, hMax: 0.46, color: dawn ? '#1c2c40' : '#122636', winA: 0.65, winP: 0.10, seed: 2202 },
        { base: horizon + 28, hMin: 0.24, hMax: 0.58, color: dawn ? '#101c2b' : '#08131f', winA: 0.95, winP: 0.085, seed: 3303 }
      ][n];
      const rnd = mulberry(cfg.seed + (variant === 'ending' ? 9 : variant === 'cutscene' ? 5 : 0));
      const W = w + over;
      // Far suspension bridge (right, over the bay) baked into the far layer.
      if (n === 0) this._bridge(g, w * 0.52, cfg.base - h * 0.05, W, h);
      let x = -20;
      const placed = [];
      while (x < W + 40) {
        const bw = 34 + rnd() * (n === 2 ? 95 : 70);
        const fx = x / Math.max(1, w);
        let hh = h * lerp(cfg.hMin, cfg.hMax, rnd() * rnd());
        // Title: keep left/centre low & calm for the DOM overlay; hero mass on the right.
        if (variant === 'title' && fx < 0.55) hh *= lerp(0.45, 0.95, fx / 0.55);
        if (n === 2 && fx < 0.5) hh *= 0.8;
        const by = cfg.base, ty = by - hh;
        g.fillStyle = cfg.color;
        g.fillRect(x, ty, bw, hh + 4);
        // setbacks / crown
        if (rnd() < 0.5) g.fillRect(x + bw * 0.18, ty - 6 - rnd() * 12, bw * 0.6, 14);
        if (n === 2 && rnd() < 0.3) { // water tower
          g.fillRect(x + bw * 0.62, ty - 18, 3, 18);
          g.fillRect(x + bw * 0.55, ty - 26, bw * 0.2, 9);
        }
        if (rnd() < 0.35) { // antenna + beacon
          const ax = x + bw * (0.3 + rnd() * 0.4);
          g.fillRect(ax, ty - 16 - rnd() * 18, 2, 20);
          g.fillStyle = 'rgba(255,70,80,0.85)';
          g.fillRect(ax - 1, ty - 18 - rnd() * 0, 3, 3);
          g.fillStyle = cfg.color;
        }
        // lit windows (sparser on the left in title view)
        const cols = Math.max(2, (bw / 11) | 0), rows = Math.max(2, (hh / 13) | 0);
        const density = cfg.winP * (variant === 'title' && n === 2 && fx < 0.5 ? 0.35 : 1);
        for (let cx = 0; cx < cols; cx++) for (let cy = 0; cy < rows; cy++) {
          if (rnd() > density * (0.6 + rnd() * 0.8)) continue;
          const warm = WINDOW_COLORS[(rnd() * WINDOW_COLORS.length) | 0];
          g.globalAlpha = cfg.winA * (0.4 + rnd() * 0.6);
          g.fillStyle = warm;
          g.fillRect(x + 4 + cx * 11, ty + 6 + cy * 13, 4, 6);
        }
        g.globalAlpha = 1;
        placed.push({ x, y: ty, w: bw, h: hh });
        x += bw + 2 + rnd() * 14;
      }
      // Neon signs on the near layer, mounted on real building faces (right-hand hero mass).
      if (n === 2) {
        const signs = [
          { fx: 0.73, txt: 'BANK', col: '#8fe3a1', yfx: 0.68 },
          { fx: 0.80, txt: 'HOTEL', col: '#35e0e6' },
          { fx: 0.93, txt: 'PIER 9', col: '#ffb347' }
        ];
        for (const s of signs) {
          const txp = s.fx * w;
          let b = null;
          for (const p of placed) if (txp >= p.x && txp <= p.x + p.w && p.h > h * 0.22 && (!b || p.h > b.h)) b = p;
          if (!b) {
            // Fallback: nearest qualifying building by center distance.
            let bestD = Infinity;
            for (const p of placed) {
              if (p.h <= h * 0.22) continue;
              const d = Math.abs((p.x + p.w / 2) - txp);
              if (d < bestD) { bestD = d; b = p; }
            }
          }
          if (!b) continue;
          // Optional yfx keeps sign height anchored to the originally intended building.
          let by = b.y;
          if (s.yfx != null) {
            const ytxp = s.yfx * w;
            let yb = null;
            for (const p of placed) if (ytxp >= p.x && ytxp <= p.x + p.w && p.h > h * 0.22 && (!yb || p.h > yb.h)) yb = p;
            if (yb) by = yb.y;
          }
          const sx = b.x + b.w / 2, sy = by + 26;
          g.save();
          g.font = 'bold 13px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.shadowColor = s.col; g.shadowBlur = 10;
          g.fillStyle = s.col; g.globalAlpha = 0.85;
          g.fillText(s.txt, sx, sy);
          g.restore();
        }
        g.globalAlpha = 1;
        // Harbour cranes silhouetted at the waterline.
        this._crane(g, w * 0.10, cfg.base, h * 0.20, cfg.color);
        this._crane(g, w * 0.60, cfg.base, h * 0.16, cfg.color);
      }
      return c;
    },

    _bridge(g, x0, deckY, W, h) {
      const x1 = W - 10, deck = deckY + h * 0.03;
      g.strokeStyle = '#223d55'; g.fillStyle = '#223d55'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x0, deck); g.lineTo(x1, deck); g.stroke();
      const tx = [x0 + (x1 - x0) * 0.33, x0 + (x1 - x0) * 0.66];
      for (const px of tx) {
        g.fillRect(px - 4, deck - h * 0.11, 8, h * 0.11 + 4);
        g.beginPath();
        g.moveTo(x0, deck); g.quadraticCurveTo((x0 + px) / 2, deck - h * 0.13, px, deck - h * 0.11);
        g.moveTo(x1, deck); g.quadraticCurveTo((x1 + px) / 2, deck - h * 0.13, px, deck - h * 0.11);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,190,110,0.55)';
      for (let x = x0 + 14; x < x1; x += 34) g.fillRect(x, deck - 2, 3, 3);
    },

    _crane(g, x, baseY, height, col) {
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x, baseY); g.lineTo(x, baseY - height);
      g.lineTo(x + height * 0.9, baseY - height * 0.82);
      g.moveTo(x + height * 0.9, baseY - height * 0.82); g.lineTo(x + height * 0.9, baseY - height * 0.45);
      g.moveTo(x, baseY - height); g.lineTo(x - height * 0.35, baseY - height * 0.72);
      g.moveTo(x - height * 0.35, baseY - height * 0.72); g.lineTo(x - height * 0.35, baseY - height * 0.3);
      g.stroke();
      g.beginPath(); g.arc(x + height * 0.9, baseY - height * 0.42, 3, 0, TAU); g.fill();
    },

    /* ---------------- lightning (internal, t-driven) ---------------- */
    _bolt(t) {
      // Deterministic strike roughly every 11s; returns {flash, pts|null}
      const cycle = Math.floor(t / 11);
      const r0 = hash1(cycle, 41);
      if (r0 > 0.5) return { flash: 0, pts: null };
      const local = t - cycle * 11 - r0 * 7;
      if (local < 0 || local > 0.55) return { flash: 0, pts: null };
      const env = 1 - local / 0.55;
      const flicker = 0.65 + 0.35 * Math.sin(local * 95);
      const rnd = mulberry(9000 + cycle * 131);
      const pts = []; let x = 0.45 + rnd() * 0.45, y = 0.02;
      pts.push([x, y]);
      const steps = 9 + (rnd() * 4 | 0);
      for (let i = 1; i <= steps; i++) { x += (rnd() - 0.62) * 0.05; y = 0.02 + i * (0.42 / steps); pts.push([x, y]); }
      return { flash: clamp(env * flicker, 0, 1) * (0.75 + r0 * 0.5), pts };
    },

    /* ---------------- main scene ---------------- */
    drawScene(ctx, w, h, t, opts) {
      if (!ctx) return;
      opts = opts || {};
      this._ensureIndex();
      if (!this.ready) this.ready = true;
      w = pickNum(w, (ctx.canvas && ctx.canvas.width) || ((NC.CFG && NC.CFG.VIEW_W) || 1280));
      h = pickNum(h, (ctx.canvas && ctx.canvas.height) || ((NC.CFG && NC.CFG.VIEW_H) || 720));
      if (!(w > 0 && h > 0)) return;
      if (typeof t !== 'number' || !isFinite(t)) t = this.time;
      const variant = opts.variant || this.variant || 'title';
      this.variant = variant;
      const ws = weatherState(opts.weather);
      const dawn = variant === 'ending' ? 1 : variant === 'cutscene' ? 0.12 : 0.25;
      const rain = clamp(ws.rain * (variant === 'ending' ? 0.38 : 1), 0, 1);
      const fog = clamp(ws.fog * (variant === 'ending' ? 0.75 : 1), 0, 1);
      const windX = ws.wind;
      const horizon = h * 0.815;
      const layers = this._layers(w, h, variant);
      const focus = opts.focus && typeof opts.focus === 'object' ? opts.focus : null;
      const fx = focus ? clamp(pickNum(focus.x, 0.5), 0, 1) - 0.5 : 0;

      ctx.save();

      /* sky gradient */
      const sky = ctx.createLinearGradient(0, 0, 0, horizon * 1.15);
      if (variant === 'ending') {
        sky.addColorStop(0, '#0d1c31'); sky.addColorStop(0.42, '#27425c');
        sky.addColorStop(0.72, '#5c5a63'); sky.addColorStop(0.92, '#c97e52'); sky.addColorStop(1, '#8a4a3c');
      } else {
        sky.addColorStop(0, '#040814'); sky.addColorStop(0.38, '#0a1e30');
        sky.addColorStop(0.68, '#12333d'); sky.addColorStop(0.88, '#6b4a34'); sky.addColorStop(1, '#93323a');
      }
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

      /* sodium/blood horizon glow, biased right; dawn glow for ending */
      const glowX = w * (variant === 'ending' ? 0.62 : 0.78);
      let rg = ctx.createRadialGradient(glowX, horizon, 10, glowX, horizon, w * 0.62);
      rg.addColorStop(0, variant === 'ending' ? 'rgba(255,178,110,0.42)' : 'rgba(255,159,74,0.30)');
      rg.addColorStop(0.35, variant === 'ending' ? 'rgba(214,110,92,0.20)' : 'rgba(179,50,60,0.16)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg; ctx.fillRect(0, 0, w, horizon + 30);

      /* faint stars through breaks in cloud */
      ctx.fillStyle = '#cfe6f5';
      const starA = clamp(0.55 - rain * 0.45 - fog * 0.3, 0, 0.55);
      if (starA > 0.02) {
        for (const s of this._stars) {
          ctx.globalAlpha = starA * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.7 + s.ph)));
          ctx.fillRect(s.x * w, s.y * h, s.r, s.r);
        }
        ctx.globalAlpha = 1;
      }

      /* moon + haze (right side; fades low at dawn) */
      const moonX = w * 0.805, moonY = h * lerp(0.20, 0.34, dawn * 0.8), moonR = Math.min(w, h) * 0.052;
      const moonA = 1 - dawn * 0.45 - fog * 0.35;
      if (moonA > 0.05) {
        const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 5.2);
        halo.addColorStop(0, 'rgba(206,232,240,' + (0.34 * moonA) + ')');
        halo.addColorStop(1, 'rgba(206,232,240,0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(moonX, moonY, moonR * 5.2, 0, TAU); ctx.fill();
        ctx.save();
        ctx.globalAlpha = clamp(moonA, 0, 1);
        ctx.fillStyle = variant === 'ending' ? '#e8d9c4' : '#dcecf2';
        ctx.beginPath(); ctx.arc(moonX, moonY, moonR, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = 'rgba(10,24,38,0.38)';
        ctx.beginPath(); ctx.arc(moonX + moonR * 0.38, moonY - moonR * 0.12, moonR * 0.86, 0, TAU); ctx.fill();
        ctx.restore();
      }

      /* drifting storm clouds */
      this._cloudsDraw(ctx, w, h, t, windX, rain, fog);

      /* parallax skyline layers */
      const drift = variant === 'title' ? Math.sin(t * 0.045) * 14 : Math.sin(t * 0.03) * 8;
      const offs = [
        { img: layers.far, f: 3,  o: drift * 0.25 - fx * 8 },
        { img: layers.mid, f: 9,  o: drift * 0.55 - fx * 22 },
        { img: layers.near, f: 20, o: drift - fx * 46 }
      ];
      for (const L of offs) {
        if (L.img) ctx.drawImage(L.img, L.o, 0);
      }
      if (!layers.far) { /* headless/no-DOM fallback: simple silhouettes */ this._fallbackSkyline(ctx, w, h, horizon, variant); }

      /* harbour fog bank along the skyline foot */
      if (fog > 0.03) {
        const fg = ctx.createLinearGradient(0, horizon - h * 0.16, 0, horizon + 26);
        fg.addColorStop(0, 'rgba(150,180,196,0)');
        fg.addColorStop(0.65, 'rgba(150,180,196,' + (0.30 * fog) + ')');
        fg.addColorStop(1, 'rgba(150,180,196,' + (0.12 * fog) + ')');
        ctx.fillStyle = fg; ctx.fillRect(0, horizon - h * 0.16, w, h * 0.16 + 28);
      }

      /* water / harbour */
      this._water(ctx, w, h, t, horizon, moonX, rain, dawn, variant);
      /* lighthouse + beam (foreground, far right — keeps title centre calm) */
      this._lighthouse(ctx, w, h, t, horizon);

      /* drifting fog sheets */
      if (fog > 0.03) {
        for (let i = 0; i < 3; i++) {
          const fy = horizon - h * (0.02 + i * 0.055) + Math.sin(t * 0.11 + i * 2.1) * 5;
          const fxOff = ((t * (6 + i * 5) * (0.4 + windX * 0.6)) % (w * 1.4)) - w * 0.2;
          const band = ctx.createLinearGradient(0, fy - 16, 0, fy + 18);
          band.addColorStop(0, 'rgba(160,190,205,0)');
          band.addColorStop(0.5, 'rgba(160,190,205,' + (0.13 * fog) + ')');
          band.addColorStop(1, 'rgba(160,190,205,0)');
          ctx.fillStyle = band; ctx.fillRect(-w * 0.1 + fxOff * 0.15, fy - 16, w * 1.2, 34);
        }
      }

      /* rain streaks (deterministic from t) */
      if (rain > 0.02) this._rain(ctx, w, h, t, rain, windX, ws);

      /* lightning: weather flash + internal occasional bolt silhouette */
      const bolt = this._bolt(t);
      const flash = clamp(Math.max(ws.flash, bolt.flash), 0, 1);
      if (bolt.pts && bolt.flash > 0.04) {
        ctx.save();
        ctx.strokeStyle = 'rgba(220,238,255,' + clamp(bolt.flash * 0.9, 0, 0.9) + ')';
        ctx.lineWidth = 2; ctx.shadowColor = 'rgba(170,210,255,0.9)'; ctx.shadowBlur = 12;
        ctx.beginPath();
        bolt.pts.forEach((p, i) => i ? ctx.lineTo(p[0] * w, p[1] * h) : ctx.moveTo(p[0] * w, p[1] * h));
        ctx.stroke(); ctx.restore();
      }
      if (flash > 0.02) { ctx.fillStyle = 'rgba(190,215,245,' + (flash * 0.22) + ')'; ctx.fillRect(0, 0, w, h); }

      /* variant veils */
      if (variant === 'title') {
        const veil = ctx.createLinearGradient(0, 0, w * 0.62, 0);
        veil.addColorStop(0, 'rgba(3,6,12,0.52)'); veil.addColorStop(0.7, 'rgba(3,6,12,0.20)'); veil.addColorStop(1, 'rgba(3,6,12,0)');
        ctx.fillStyle = veil; ctx.fillRect(0, 0, w * 0.62, h);
      } else if (variant === 'cutscene') {
        ctx.fillStyle = 'rgba(2,4,9,0.16)'; ctx.fillRect(0, 0, w, h);
        const band = ctx.createLinearGradient(0, 0, 0, h);
        band.addColorStop(0, 'rgba(2,4,9,0.35)'); band.addColorStop(0.18, 'rgba(2,4,9,0)');
        band.addColorStop(0.82, 'rgba(2,4,9,0)'); band.addColorStop(1, 'rgba(2,4,9,0.35)');
        ctx.fillStyle = band; ctx.fillRect(0, 0, w, h);
      } else { /* ending: faint hopeful lift */
        const lift = ctx.createLinearGradient(0, horizon - h * 0.3, 0, h);
        lift.addColorStop(0, 'rgba(255,170,110,0)'); lift.addColorStop(1, 'rgba(255,170,110,0.10)');
        ctx.fillStyle = lift; ctx.fillRect(0, 0, w, h);
      }

      const dim = clamp(pickNum(opts.dim, 0), 0, 1);
      if (dim > 0) { ctx.fillStyle = 'rgba(0,0,0,' + (dim * 0.65) + ')'; ctx.fillRect(0, 0, w, h); }

      this._grainDraw(ctx, w, h, t, variant === 'cutscene' ? 0.07 : 0.045);
      this.drawVignette(ctx, w, h, { strength: variant === 'cutscene' ? 0.42 : 0.34 });
      ctx.restore();
    },

    _cloudsDraw(ctx, w, h, t, windX, rain, fog) {
      const speedBase = 0.006 + Math.abs(windX) * 0.012 + rain * 0.006;
      ctx.save();
      for (const c of this._clouds) {
        const span = w * 1.5;
        let x = ((c.x * w + t * speedBase * c.sp * 900 * (c.sp)) % span) - w * 0.25;
        if (windX < -0.05) x = w * 1.25 - (((c.x * w + t * speedBase * 800) % span));
        const y = c.y * h + Math.sin(t * 0.07 + c.drift) * 4;
        const s = c.s * Math.min(w, h) * 0.055;
        ctx.fillStyle = 'rgba(8,16,28,' + (0.34 + rain * 0.22) + ')';
        for (let i = 0; i < c.puffs; i++) {
          const px = x + (i - c.puffs / 2) * s * 1.15, py = y + Math.sin(c.drift + i * 1.7) * s * 0.10;
          ctx.beginPath();
          ctx.ellipse(px, py, s * (0.85 + 0.25 * Math.sin(i * 2.3 + c.drift)), s * 0.20, 0, 0, TAU);
          ctx.fill();
        }
        // teal-lit underside
        ctx.fillStyle = 'rgba(63,110,124,' + (0.08 + fog * 0.05) + ')';
        ctx.beginPath(); ctx.ellipse(x, y + s * 0.16, s * c.puffs * 0.52, s * 0.08, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    },

    _fallbackSkyline(ctx, w, h, horizon, variant) {
      const rnd = mulberry(42);
      const layers = [[0.30, '#1d3247'], [0.42, '#122636'], [0.55, '#08131f']];
      for (const [mh, col] of layers) {
        ctx.fillStyle = col;
        let x = 0;
        while (x < w) { const bw = 40 + rnd() * 70, bh = h * mh * (0.4 + rnd() * 0.6); ctx.fillRect(x, horizon - bh, bw, bh + 30); x += bw + 4; }
      }
    },

    _water(ctx, w, h, t, horizon, moonX, rain, dawn, variant) {
      const wg = ctx.createLinearGradient(0, horizon, 0, h);
      wg.addColorStop(0, variant === 'ending' ? '#1d3242' : '#0c2231');
      wg.addColorStop(0.25, '#081826'); wg.addColorStop(1, '#030910');
      ctx.fillStyle = wg; ctx.fillRect(0, horizon, w, h - horizon);

      // horizon sheen
      ctx.fillStyle = variant === 'ending' ? 'rgba(232,150,96,0.20)' : 'rgba(255,170,90,0.13)';
      ctx.fillRect(0, horizon, w, 2);

      // reflection glints: moon column + amber/cyan/red city shimmer
      const cols = ['rgba(205,232,240,', 'rgba(255,179,71,', 'rgba(53,224,230,'];
      const wh = Math.max(1, h - horizon);
      for (const gl of this._glints) {
        const yy = horizon + 3 + gl.y * (wh - 8);
        let xx = gl.x * w;
        let a = 0.10 + 0.22 * (0.5 + 0.5 * Math.sin(t * gl.sp + gl.ph));
        if (gl.c === 0) { // moon column pull
          const d = Math.abs(gl.x * w - moonX);
          if (d < w * 0.10) { xx = moonX + (gl.x * w - moonX) * 0.35; a *= 1.8; }
          else a *= 0.45;
        } else if (gl.x < 0.45) a *= 0.45; // keep left calmer on title
        ctx.fillStyle = cols[gl.c] + clamp(a, 0, 0.5).toFixed(3) + ')';
        const len = gl.len * (0.7 + 0.3 * Math.sin(t * 1.7 + gl.ph * 2));
        ctx.fillRect(xx - len / 2, yy, len, 1.6);
      }

      // rain rings on the water
      if (rain > 0.05) {
        ctx.strokeStyle = 'rgba(170,205,225,1)';
        for (const s of this._splashes) {
          if (s.x > 0.95) continue;
          const ph = (t * s.sp * 0.9 + s.ph) % 1;
          ctx.globalAlpha = (1 - ph) * 0.35 * rain;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(s.x * w, horizon + 4 + s.y * (wh - 10), 2 + ph * 9, (2 + ph * 9) * 0.32, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      /* foreground pier + moored boats */
      const pierY = h * 0.905;
      ctx.fillStyle = '#05090f';
      ctx.beginPath();
      ctx.moveTo(0, pierY + 10); ctx.lineTo(w * 0.62, pierY + 4); ctx.lineTo(w, pierY - 4);
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0a121d';
      for (let i = 0; i < 9; i++) { const px = (i / 9) * w * 0.62; ctx.fillRect(px, pierY + 6 - px * 0.008, 5, 18); }
      // bollard lamps
      for (const fx of [0.18, 0.42, 0.66]) {
        const lx = fx * w, ly = pierY - 4;
        ctx.fillStyle = 'rgba(255,180,90,0.85)'; ctx.beginPath(); ctx.arc(lx, ly - 14, 2.4, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,180,90,0.20)'; ctx.beginPath(); ctx.arc(lx, ly - 14, 9, 0, TAU); ctx.fill();
        ctx.fillStyle = '#05090f'; ctx.fillRect(lx - 1, ly - 12, 2, 12);
      }
      // boats bobbing
      this._boat(ctx, w * 0.30, horizon + wh * 0.35, t, 1);
      this._boat(ctx, w * 0.56, horizon + wh * 0.55, t + 2.2, 0.7);
    },

    _boat(ctx, x, y, t, s) {
      const bob = Math.sin(t * 0.9 + x * 0.01) * 2;
      ctx.save(); ctx.translate(x, y + bob); ctx.scale(s, s);
      ctx.fillStyle = '#04080e';
      ctx.beginPath();
      ctx.moveTo(-34, 0); ctx.lineTo(38, 0); ctx.lineTo(28, 12); ctx.lineTo(-24, 12); ctx.closePath(); ctx.fill();
      ctx.fillRect(-4, -22, 3, 22);
      ctx.strokeStyle = 'rgba(4,8,14,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(-4, -20); ctx.lineTo(30, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(255,190,110,0.9)'; ctx.beginPath(); ctx.arc(-4, -24, 2, 0, TAU); ctx.fill();
      ctx.restore();
    },

    _lighthouse(ctx, w, h, t, horizon) {
      const bx = w * 0.895, baseY = h * 0.905, topY = h * 0.50;
      const lampY = topY + 14;
      // rotating beam (drawn first, behind tower top glow) — sweeps sky + water
      const ang = t * 0.32;
      ctx.save();
      for (const dir of [0, Math.PI]) {
        const a = ang + dir;
        const len = w * 0.55;
        const grad = ctx.createLinearGradient(bx, lampY, bx + Math.cos(a) * len, lampY + Math.sin(a) * len * 0.35);
        grad.addColorStop(0, 'rgba(255,230,170,0.20)'); grad.addColorStop(1, 'rgba(255,230,170,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx, lampY);
        ctx.lineTo(bx + Math.cos(a - 0.055) * len, lampY + Math.sin(a - 0.055) * len * 0.35 + 14);
        ctx.lineTo(bx + Math.cos(a + 0.055) * len, lampY + Math.sin(a + 0.055) * len * 0.35 + 14);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      // tower: tapered, banded, weathered dark with blood-red band
      const tw = 20;
      ctx.fillStyle = '#0b141f';
      ctx.beginPath();
      ctx.moveTo(bx - tw, baseY); ctx.lineTo(bx - tw * 0.55, lampY + 8);
      ctx.lineTo(bx + tw * 0.55, lampY + 8); ctx.lineTo(bx + tw, baseY); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(179,50,60,0.55)';
      ctx.fillRect(bx - tw * 0.78, lampY + (baseY - lampY) * 0.42, tw * 1.56, 9);
      ctx.fillStyle = 'rgba(236,229,213,0.16)';
      ctx.fillRect(bx - tw * 0.66, lampY + (baseY - lampY) * 0.18, tw * 1.32, 7);
      // gallery + lamp room
      ctx.fillStyle = '#060b12'; ctx.fillRect(bx - tw * 0.85, lampY - 2, tw * 1.7, 7);
      ctx.fillStyle = 'rgba(255,214,140,0.95)';
      ctx.fillRect(bx - 7, lampY - 13, 14, 11);
      ctx.fillStyle = '#060b12';
      ctx.beginPath(); ctx.moveTo(bx - 10, lampY - 13); ctx.lineTo(bx, lampY - 24); ctx.lineTo(bx + 10, lampY - 13); ctx.closePath(); ctx.fill();
      // lamp glow + reflection column handled by glints; small halo
      const halo = ctx.createRadialGradient(bx, lampY - 8, 2, bx, lampY - 8, 44);
      halo.addColorStop(0, 'rgba(255,220,150,0.45)'); halo.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(bx, lampY - 8, 44, 0, TAU); ctx.fill();
      // rock point
      ctx.fillStyle = '#05090f';
      ctx.beginPath(); ctx.moveTo(bx - 70, baseY + 16); ctx.lineTo(bx - 18, baseY - 6); ctx.lineTo(bx + 54, baseY + 2); ctx.lineTo(bx + 80, baseY + 18); ctx.closePath(); ctx.fill();
    },

    _rain(ctx, w, h, t, rain, windX, ws) {
      const count = Math.floor(20 + rain * 220);
      const slant = clamp(windX * 0.35 + pickNum(ws.windAngle, 0.2) * 0.25, -0.45, 0.45);
      ctx.save();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(168,200,222,' + (0.18 + rain * 0.35) + ')';
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const d = this._drops[i % this._drops.length];
        const speed = h * (0.55 + rain * 0.5) * d.sp;
        let y = (d.y * h + t * speed) % (h + 40) - 20;
        let x = (d.x * (w + 120) + t * slant * speed * 0.6 - windX * 30) % (w + 120);
        if (x < 0) x += w + 120;
        x -= 60;
        const len = 13 * d.len * (0.7 + rain * 0.5);
        ctx.moveTo(x, y); ctx.lineTo(x + slant * len, y + len);
      }
      ctx.stroke();
      ctx.restore();
    },

    _grainDraw(ctx, w, h, t, alpha) {
      const tile = this._grain;
      if (!tile) return;
      const step = 12; // quantised: grain jumps ~12fps like film
      const q = Math.floor(t * step);
      const ox = (hash1(q, 5) * 128) | 0, oy = (hash1(q, 9) * 128) | 0;
      ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
      for (let y = -oy; y < h; y += 128) for (let x = -ox; x < w; x += 128) ctx.drawImage(tile, x, y);
      ctx.restore();
    },

    /* Subtle shared film vignette/grain — safe over gameplay. */
    drawVignette(ctx, w, h, opts) {
      if (!ctx) return;
      opts = opts || {};
      w = pickNum(w, (ctx.canvas && ctx.canvas.width) || 1280);
      h = pickNum(h, (ctx.canvas && ctx.canvas.height) || 720);
      if (!(w > 0 && h > 0)) return;
      const strength = clamp(pickNum(opts.strength, pickNum(opts.intensity, pickNum(opts.dim, 0.26))), 0, 1);
      ctx.save();
      const cx = w * 0.5, cy = h * 0.52, r = Math.max(w, h) * 0.72;
      const g = ctx.createRadialGradient(cx, cy, r * 0.42, cx, cy, r);
      g.addColorStop(0, 'rgba(2,4,8,0)');
      g.addColorStop(0.72, 'rgba(2,4,8,' + (strength * 0.45).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(2,4,8,' + strength.toFixed(3) + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      if (opts.grain) {
        this._ensureIndex();
        this._grainDraw(ctx, w, h, pickNum(opts.t, this.time), 0.035);
      }
      ctx.restore();
    },

    /* Optional helpers for main/story/debug. */
    drawHorizon(ctx, w, h, t, opts) { return this.drawScene(ctx, w, h, t, opts); },
    invalidateCache() { this._cache = {}; this._key = null; },
    setVariant(v) { if (v === 'title' || v === 'cutscene' || v === 'ending') this.variant = v; return this.variant; }
  };
})();
