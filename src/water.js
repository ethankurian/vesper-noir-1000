/* VESPER NOIR: 1000 — Vesper Bay water (NC.Water).
 * Contract §4: init(), update(dt), draw(ctx,cam,t) world-space (called FIRST;
 * Roads paints the land base over us afterwards), isWater(x,y), drawMinimap().
 *
 * Bay = east (x > LAND_RIGHT=3480) and south (y > LAND_BOTTOM=2480) only.
 * isWater() is the exact land boundary — no inlets inside land, ever.
 * Detailed visuals are clipped to the bay; piers / breakwaters / buoys /
 * boats live entirely at x>=LAND_RIGHT or y>=LAND_BOTTOM (pure decoration,
 * no solids, no gameplay effect), so land/roads can never look wrong.
 * Deterministic: all decor comes from one seeded RNG; animated waves /
 * foam / glints are hash-and-sine functions of world cell + t.
 * Performance: pre-rendered pattern tile + mist/glow sprites (no per-frame
 * gradient/sprite allocation beyond 1–2 base gradients), bounded ripple
 * pool, everything culled to the camera rect. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const C = NC.CFG || { LAND_RIGHT: 3480, LAND_BOTTOM: 2480, WORLD_W: 3920, WORLD_H: 2960, VIEW_W: 1280, VIEW_H: 720, EW_Y: [360, 980, 1600, 2220], NS_X: [420, 1080, 1740, 2400, 3060] };
  const U = NC.Util || {
    clamp: (v, a, b) => v < a ? a : (v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    seeded: (seed) => { let s = (seed >>> 0) || 1; const fn = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; fn.range = (a, b) => a + fn() * (b - a); return fn; },
    hash: (x, y, seed) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 11, 362437)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; },
    inView: (x, y, cam, pad) => { pad = pad == null ? 80 : pad; const c = cam || NC.Camera || { x: 0, y: 0 }; return x >= c.x - pad && x <= c.x + (C.VIEW_W || 1280) + pad && y >= c.y - pad && y <= c.y + (C.VIEW_H || 720) + pad; }
  };
  const LR = C.LAND_RIGHT, LB = C.LAND_BOTTOM, WW = C.WORLD_W, WH = C.WORLD_H;
  const TAU = Math.PI * 2, SEED = 1723; // Vesper Bay

  // ---- sprite helpers (created once in init, never per frame) ----
  function makeCanvas(w, h) { try { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; } catch (e) { return null; } }
  function glowSprite(rgb) {
    const c = makeCanvas(64, 64); if (!c) return null;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(' + rgb + ',0.9)'); gr.addColorStop(0.35, 'rgba(' + rgb + ',0.35)'); gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c;
  }
  function mistSprite() {
    const c = makeCanvas(256, 128); if (!c) return null;
    const g = c.getContext('2d'); g.clearRect(0, 0, 256, 128);
    for (let i = 0; i < 7; i++) {
      const x = 40 + (i * 37) % 180, y = 40 + (i * 23) % 48, r = 34 + (i * 17) % 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(190,214,222,0.16)'); gr.addColorStop(1, 'rgba(190,214,222,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    return c;
  }
  function waterTile(rng) {
    const c = makeCanvas(256, 256); if (!c) return null;
    const g = c.getContext('2d'); g.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { // faint wave streaks + speckle, tileable-ish
      const x = rng.range(0, 256), y = rng.range(0, 256), len = rng.range(8, 34), a = rng.range(0.03, 0.10);
      g.strokeStyle = 'rgba(150,220,228,' + a.toFixed(3) + ')'; g.lineWidth = rng.range(1, 2);
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len * 0.5, y + rng.range(-3, 3), x + len, y); g.stroke();
    }
    for (let i = 0; i < 70; i++) {
      g.fillStyle = 'rgba(10,26,36,' + rng.range(0.05, 0.16).toFixed(3) + ')';
      g.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(4, 18), rng.range(2, 5));
    }
    return c;
  }

  const Water = NC.Water = {
    ripples: [], _acc: 0, _time: 0, _rain: 0.45, _fog: 0.1, _pattern: null,
    _mist: null, _glow: {}, _piers: [], _breakwaters: [], _buoys: [], _boats: [],
    _refl: [], _lampGlow: null,

    isWater(x, y) { return x > LR || y > LB; },
    isBayPoint(x, y) { return this.isWater(x, y); },
    isLand(x, y) { return x >= 0 && y >= 0 && x <= LR && y <= LB; },

    _weather() {
      let s = null;
      try { if (NC.Weather && NC.Weather.getState) s = NC.Weather.getState(); } catch (e) { s = null; }
      if (!s) return { rain: 0.45, intensity: 0.5, fog: 0.12 };
      const rain = U.clamp(+s.rain != null ? +s.rain : (+s.intensity || 0), 0, 1);
      const fog = U.clamp(+s.fog != null ? +s.fog : 0, 0, 1);
      const inten = U.clamp(+s.intensity != null ? +s.intensity : rain, 0, 1);
      return { rain, intensity: inten, fog: Math.max(fog, rain * 0.25) };
    },

    init() {
      const rng = U.seeded(SEED);
      this._rng = rng;
      this._pattern = null; this._mist = mistSprite();
      this._glow = { amber: glowSprite('255,179,71'), red: glowSprite('255,80,80'), green: glowSprite('90,240,170'), cyan: glowSprite('110,231,239'), magenta: glowSprite('255,110,200'), white: glowSprite('210,235,240') };
      // Piers: rooted exactly at the seawall, extending ONLY into the bay.
      this._piers = [
        { dir: 'E', at: 520, len: 260, w: 48 }, { dir: 'E', at: 1080, len: 330, w: 52 },
        { dir: 'E', at: 1640, len: 235, w: 46 }, { dir: 'E', at: 2160, len: 300, w: 50 },
        { dir: 'S', at: 700, len: 280, w: 48 }, { dir: 'S', at: 1650, len: 220, w: 46 },
        { dir: 'S', at: 2550, len: 315, w: 52 }, { dir: 'S', at: 3250, len: 190, w: 44 }
      ];
      // Breakwaters: segmented rock lines parallel to shore, well off the seawall.
      this._breakwaters = [
        { x1: 3755, y1: 180, x2: 3755, y2: 760 }, { x1: 3755, y1: 940, x2: 3755, y2: 1480 },
        { x1: 3755, y1: 1720, x2: 3755, y2: 2240 },
        { x1: 160, y1: 2830, x2: 1150, y2: 2830 }, { x1: 1400, y1: 2830, x2: 2500, y2: 2830 },
        { x1: 3755, y1: 2240, x2: 3755, y2: 2700 }, { x1: 3200, y1: 2830, x2: 3755, y2: 2830 }
      ];
      // Rocks along each breakwater (seeded, deterministic).
      for (const b of this._breakwaters) {
        b.rocks = []; const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1), n = Math.floor(len / 26);
        for (let i = 0; i <= n; i++) {
          const f = n ? i / n : 0;
          b.rocks.push({ x: U.lerp(b.x1, b.x2, f) + rng.range(-7, 7), y: U.lerp(b.y1, b.y2, f) + rng.range(-7, 7), r: rng.range(9, 19), ph: rng.range(0, TAU) });
        }
      }
      const onPier = (x, y) => this._piers.some(p => p.dir === 'E'
        ? (x >= LR - 4 && x <= LR + p.len && Math.abs(y - p.at) <= p.w / 2 + 18)
        : (y >= LB - 4 && y <= LB + p.len && Math.abs(x - p.at) <= p.w / 2 + 18));
      // Buoys: blinking channel markers in the bay strips only.
      this._buoys = [];
      const cols = ['red', 'green', 'amber', 'cyan'];
      for (let i = 0; i < 26 && this._buoys.length < 22; i++) {
        let x, y;
        if (i % 2 === 0) { x = rng.range(LR + 70, WW - 45); y = rng.range(90, LB - 40); }
        else { x = rng.range(90, LR - 40); y = rng.range(LB + 70, WH - 45); }
        if (onPier(x, y)) continue;
        this._buoys.push({ x, y, color: cols[i % 4], ph: rng.range(0, 12), period: rng.range(2.4, 5.2) });
      }
      // Anchored top-down boats, bobbing at anchor in the bay.
      this._boats = [
        { x: LR + 135, y: 790, angle: Math.PI / 2, len: 92, wid: 26, ph: 0.4 },
        { x: LR + 210, y: 1400, angle: Math.PI / 2 + 0.12, len: 78, wid: 24, ph: 2.1 },
        { x: 1020, y: LB + 150, angle: 0.08, len: 88, wid: 25, ph: 4.0 },
        { x: 2860, y: LB + 215, angle: -0.05, len: 104, wid: 28, ph: 1.2 },
        { x: LR + 255, y: 2380, angle: Math.PI / 2 - 0.1, len: 72, wid: 22, ph: 3.3 }
      ];
      // Shoreline reflections: sodium pools where each EW road/promenade meets
      // the sea (and southbound NS roads), plus a few neon/cyan signs.
      this._refl = [];
      (C.EW_Y || [360, 980, 1600, 2220]).forEach((cy, i) => this._refl.push({ x: LR + 26, y: cy, dx: 1, dy: 0, color: 'amber', len: 150 + (i % 3) * 40, wid: 30, ph: i * 1.7 }));
      (C.NS_X || [420, 1080, 1740, 2400, 3060]).forEach((cx, i) => this._refl.push({ x: cx, y: LB + 26, dx: 0, dy: 1, color: 'amber', len: 135 + (i % 3) * 35, wid: 30, ph: i * 2.3 + 1 }));
      const neon = [{ y: 700, c: 'magenta' }, { y: 1260, c: 'cyan' }, { y: 1890, c: 'magenta' }, { y: 2330, c: 'cyan' }];
      neon.forEach((n, i) => this._refl.push({ x: LR + 22, y: n.y, dx: 1, dy: 0, color: n.c, len: 110, wid: 20, ph: i * 2.9 }));
      this._reflS = [{ x: 1230, c: 'cyan' }, { x: 2140, c: 'magenta' }];
      this._reflS.forEach((n, i) => this._refl.push({ x: n.x, y: LB + 22, dx: 0, dy: 1, color: n.c, len: 105, wid: 20, ph: i * 3.4 + 2 }));
      // Mist blobs drifting over the bay (world-anchored loops).
      this._mistBlobs = [];
      for (let i = 0; i < 10; i++) {
        const east = i % 2 === 0;
        this._mistBlobs.push({
          x: east ? rng.range(LR + 30, WW - 160) : rng.range(60, LR - 100),
          y: east ? rng.range(60, LB - 80) : rng.range(LB + 30, WH - 90),
          w: rng.range(320, 560), drift: rng.range(4, 11) * (i % 3 === 0 ? -1 : 1), ph: rng.range(0, TAU), span: rng.range(120, 260)
        });
      }
      // Bounded rain-ripple pool (recycled in place; never grows).
      this.ripples.length = 0;
      for (let i = 0; i < 130; i++) this.ripples.push({ x: 0, y: 0, r: 0, maxR: 1, life: 0, maxLife: 1, on: false });
      this._time = 0; this._acc = 0;
      const tile = waterTile(U.seeded(SEED + 7));
      this._tile = tile;
      this._initialized = true;
    },

    reset() {
      for (const r of this.ripples) r.on = false;
      this._acc = 0; this._time = 0;
      if (!this._initialized) this.init();
    },

    _spawnRipple(cam) {
      const slot = this.ripples.find(r => !r.on);
      if (!slot) return;
      const vw = C.VIEW_W || 1280, vh = C.VIEW_H || 720;
      const cx = cam ? cam.x : 0, cy = cam ? cam.y : 0;
      let x = 0, y = 0, ok = false;
      for (let tries = 0; tries < 6 && !ok; tries++) {
        x = cx + this._rng() * vw; y = cy + this._rng() * vh;
        ok = this.isWater(x, y);
      }
      if (!ok) { // camera inland: drop it in the bay strip nearest the view
        if (cx + vw > LR) { x = U.clamp(cx + vw * this._rng(), LR + 8, WW - 12); y = U.clamp(cy + this._rng() * vh, 12, LB - 12); }
        else if (cy + vh > LB) { x = U.clamp(cx + this._rng() * vw, 12, LR - 12); y = U.clamp(cy + vh * this._rng(), LB + 8, WH - 12); }
        else { x = LR + 30 + this._rng() * 200; y = U.clamp(cy + this._rng() * vh, 12, LB - 12); }
      }
      slot.x = x; slot.y = y; slot.r = 1; slot.maxR = 7 + this._rng() * 15;
      slot.life = 0; slot.maxLife = 0.55 + this._rng() * 0.5; slot.on = true;
    },

    update(dt) {
      dt = U.clamp(+dt || 0, 0, 0.1); this._time += dt;
      const w = this._weather(); this._rain = w.rain; this._fog = w.fog; this._intensity = w.intensity;
      const cam = NC.Camera || null;
      this._acc += dt * (w.rain * 46 + w.intensity * 4); // ripples/sec, bounded by pool
      while (this._acc >= 1) { this._acc -= 1; this._spawnRipple(cam); }
      if (this._acc > 8) this._acc = 8;
      for (const r of this.ripples) {
        if (!r.on) continue;
        r.life += dt; const f = r.life / r.maxLife;
        if (f >= 1) { r.on = false; continue; }
        r.r = 1 + (r.maxR - 1) * f;
      }
    },

    getState() { return { rain: this._rain, fog: this._fog, ripples: this.ripples.reduce((n, r) => n + (r.on ? 1 : 0), 0), time: this._time }; },

    // ctx: raw canvas ctx. cam: {x,y,ox,oy} top-left in world coords.
    draw(ctx, cam, t) {
      if (!ctx) return;
      if (!this._initialized) this.init();
      cam = cam || NC.Camera || { x: 0, y: 0, ox: 0, oy: 0 };
      const time = (t == null ? this._time : +t) || 0;
      const vw = C.VIEW_W || 1280, vh = C.VIEW_H || 720;
      const ox = cam.ox || 0, oy = cam.oy || 0;
      const vx = (cam.x || 0) + ox, vy = (cam.y || 0) + oy;
      const w = this._weather(); // read live so callers that skip update() still react
      const rain = Math.max(this._rain || 0, w.rain * 0.9);
      const fog = U.clamp(w.fog + (this._fog || 0) * 0.3, 0, 1);
      const vx1 = vx + vw, vy1 = vy + vh;
      const seesEast = vx1 > LR && vx < WW && vy < LB && vy1 > 0;
      const seesSouth = vy1 > LB && vy < WH && vx < LR && vx1 > 0;
      const seesBay = seesEast || seesSouth || (vx1 > LR && vy1 > LB);

      ctx.save();
      // Apply world transform only when caller has not already done so.
      try {
        var _tr = ctx.getTransform ? ctx.getTransform() : null;
        if (_tr && Math.abs(_tr.e) < 0.5 && Math.abs(_tr.f) < 0.5 && (vx !== 0 || vy !== 0)) {
          ctx.translate(-vx, -vy);
        }
      } catch (e) { /* assume caller translated */ }

      // --- base: whole viewport ocean-dark (Roads paints land base over it) ---
      let base = null;
      try { base = ctx.createLinearGradient(vx, vy, vx + vw * 0.6, vy + vh); } catch (e) { base = null; }
      if (base) { base.addColorStop(0, '#0d2733'); base.addColorStop(0.55, '#0a1e2b'); base.addColorStop(1, '#081826'); ctx.fillStyle = base; }
      else ctx.fillStyle = '#0a1e2b';
      ctx.fillRect(vx - 2, vy - 2, vw + 4, vh + 4);
      if (this._tile) {
        if (!this._pattern) { try { this._pattern = ctx.createPattern(this._tile, 'repeat'); } catch (e) { this._pattern = null; } }
        if (this._pattern) { ctx.fillStyle = this._pattern; ctx.fillRect(vx - 2, vy - 2, vw + 4, vh + 4); }
      }

      if (!seesBay) { ctx.restore(); return; }

      // --- clip all bay detail to east ∪ south water only ---
      ctx.beginPath();
      if (seesEast || (vx1 > LR && vy1 > LB)) ctx.rect(Math.max(vx, LR), Math.max(vy, 0), Math.min(vx1, WW) - Math.max(vx, LR), Math.min(vy1, LB) - Math.max(vy, 0));
      if (seesSouth) ctx.rect(Math.max(vx, 0), Math.max(vy, LB), Math.min(vx1, LR) - Math.max(vx, 0), Math.min(vy1, WH) - Math.max(vy, LB));
      if (vx1 > LR && vy1 > LB) ctx.rect(Math.max(vx, LR), Math.max(vy, LB), Math.min(vx1, WW) - Math.max(vx, LR), Math.min(vy1, WH) - Math.max(vy, LB));
      ctx.clip();

      this._drawDepthBands(ctx, vx, vy, vx1, vy1, time);
      this._drawWaveCells(ctx, vx, vy, vx1, vy1, time, rain);
      this._drawReflections(ctx, time);
      this._drawSeawall(ctx, vx, vy, vx1, vy1, time);
      this._drawFoam(ctx, vx, vy, vx1, vy1, time);
      this._drawBreakwaters(ctx, cam, time);
      this._drawPiers(ctx, cam, time);
      this._drawBoats(ctx, cam, time);
      this._drawBuoys(ctx, cam, time);
      this._drawRipples(ctx, cam);
      this._drawMist(ctx, cam, time, fog, rain);
      ctx.restore();
    },

    _drawDepthBands(ctx, vx, vy, vx1, vy1, t) {
      // Slow dark/teal depth swells: a few soft wide bands drifting with t.
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const ph = i * 1.37;
        const drift = Math.sin(t * 0.07 + ph) * 60;
        if (vx1 > LR) { // east bands, darker further from shore
          const bx = LR + 40 + i * 95 + drift * 0.4;
          if (bx < vx1 + 120 && bx + 130 > vx) {
            ctx.fillStyle = i % 2 ? 'rgba(6,18,28,0.20)' : 'rgba(24,74,86,0.13)';
            ctx.fillRect(bx, Math.max(vy, 0) - 10, 95, Math.min(vy1, LB) - Math.max(vy, 0) + 20);
          }
        }
        if (vy1 > LB) {
          const by = LB + 40 + i * 95 + Math.cos(t * 0.06 + ph) * 50;
          if (by < vy1 + 120 && by + 130 > vy) {
            ctx.fillStyle = i % 2 ? 'rgba(6,18,28,0.20)' : 'rgba(24,74,86,0.13)';
            ctx.fillRect(Math.max(vx, 0) - 10, by, Math.min(vx1, LR) - Math.max(vx, 0) + 20, 95);
          }
        }
      }
      ctx.fillStyle = 'rgba(3,10,17,0.28)'; // far-off falloff at world edge
      if (vx1 > WW - 260) ctx.fillRect(Math.max(vx, WW - 260), 0, WW - Math.max(vx, WW - 260), WH);
      if (vy1 > WH - 260) ctx.fillRect(0, Math.max(vy, WH - 260), WW, WH - Math.max(vy, WH - 260));
      ctx.restore();
    },

    _drawWaveCells(ctx, vx, vy, vx1, vy1, t, rain) {
      // Deterministic hash-grid wavelets: short strokes whose position/alpha
      // are pure functions of (cell, t) — no per-frame allocation, culled.
      const CW = 76, CH = 38;
      ctx.save(); ctx.lineCap = 'round';
      const calm = 1 - rain * 0.35;
      const drawRegion = (x0, y0, x1, y1) => {
        const cx0 = Math.floor(x0 / CW) - 1, cx1 = Math.floor(x1 / CW) + 1;
        const cy0 = Math.floor(y0 / CH) - 1, cy1 = Math.floor(y1 / CH) + 1;
        for (let cyi = cy0; cyi <= cy1; cyi++) for (let cxi = cx0; cxi <= cx1; cxi++) {
          const h1 = U.hash(cxi, cyi, SEED), h2 = U.hash(cyi, cxi, SEED + 31);
          if (h1 < 0.32) continue; // sparse
          const speed = (0.5 + h2) * (11 + rain * 22);
          const ph = (h1 * CW + t * speed) % CW;
          const x = cxi * CW + ph - CW * 0.5;
          const y = cyi * CH + h2 * CH * 0.6 + 6 + Math.sin(t * 1.3 + h1 * 20) * 2;
          if (x < x0 - 30 || x > x1 + 30 || y < y0 - 20 || y > y1 + 20) continue;
          const a = (0.10 + 0.22 * Math.abs(Math.sin(t * 0.9 + h1 * 9))) * calm;
          const len = 12 + h2 * 26;
          ctx.strokeStyle = h2 > 0.82 ? 'rgba(170,230,238,' + (a * 1.5).toFixed(3) + ')' : 'rgba(110,190,205,' + a.toFixed(3) + ')';
          ctx.lineWidth = h2 > 0.8 ? 2 : 1.4;
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + len * 0.5, y - 2.5 - h1 * 2, x + len, y); ctx.stroke();
        }
      };
      if (vx1 > LR) drawRegion(Math.max(vx, LR), Math.max(vy, 0), Math.min(vx1, WW), Math.min(vy1, LB));
      if (vy1 > LB) drawRegion(Math.max(vx, 0), Math.max(vy, LB), Math.min(vx1, LR), Math.min(vy1, WH));
      if (vx1 > LR && vy1 > LB) drawRegion(Math.max(vx, LR), Math.max(vy, LB), Math.min(vx1, WW), Math.min(vy1, WH));
      ctx.restore();
    },

    _drawReflections(ctx, t) {
      // Neon / sodium streaks bleeding off the seawall into the bay.
      // Additive passes, always restored.
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const rgb = { amber: '255,170,70', magenta: '255,95,180', cyan: '90,220,235' };
      for (const r of this._refl) {
        const shimmer = 0.55 + 0.45 * Math.sin(t * 1.7 + r.ph);
        const streaks = 5;
        for (let i = 0; i < streaks; i++) {
          const off = (i - (streaks - 1) / 2) * (r.wid / streaks);
          const drift = Math.sin(t * (1.1 + i * 0.23) + r.ph + i * 1.9) * 9;
          const lenF = (0.55 + 0.45 * Math.abs(Math.sin(t * 0.8 + r.ph * 2 + i))) * r.len;
          const a = (0.05 + 0.11 * shimmer) * (1 - i / (streaks + 2));
          ctx.fillStyle = 'rgba(' + rgb[r.color] + ',' + a.toFixed(3) + ')';
          if (r.dx) ctx.fillRect(r.x + drift * 0.3, r.y + off + drift * 0.4, lenF, 3.2);
          else ctx.fillRect(r.x + off + drift * 0.4, r.y + drift * 0.3, 3.2, lenF);
        }
      }
      ctx.restore();
    },

    _drawSeawall(ctx, vx, vy, vx1, vy1, t) {
      // Concrete edge just inside the water side of the boundary (Roads owns
      // everything at x<=LR / y<=LB), with bollard lamps every ~180px.
      ctx.save();
      const drawLamp = (x, y) => {
        if (!U.inView(x, y, { x: vx, y: vy }, 70)) return;
        const gl = this._glow.amber;
        if (gl) { ctx.globalAlpha = 0.5; ctx.drawImage(gl, x - 26, y - 26, 52, 52); ctx.globalAlpha = 1; }
        ctx.fillStyle = '#ffd9a0'; ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill();
        ctx.fillStyle = '#222a33'; ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
        ctx.fillStyle = '#ffd9a0'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill();
      };
      if (vx1 > LR && vx < WW) {
        const y0 = Math.max(vy, 0), y1 = Math.min(vy1, LB);
        ctx.fillStyle = '#28313b'; ctx.fillRect(LR, y0 - 4, 11, y1 - y0 + 8);
        ctx.fillStyle = '#3d4a57'; ctx.fillRect(LR + 9, y0 - 4, 2, y1 - y0 + 8);
        for (let y = Math.floor(y0 / 180) * 180 + 90; y < y1; y += 180) drawLamp(LR + 6, y);
      }
      if (vy1 > LB && vy < WH) {
        const x0 = Math.max(vx, 0), x1 = Math.min(vx1, LR);
        ctx.fillStyle = '#28313b'; ctx.fillRect(x0 - 4, LB, x1 - x0 + 8, 11);
        ctx.fillStyle = '#3d4a57'; ctx.fillRect(x0 - 4, LB + 9, x1 - x0 + 8, 2);
        for (let x = Math.floor(x0 / 180) * 180 + 90; x < x1; x += 180) drawLamp(x, LB + 6);
      }
      ctx.restore();
    },

    _drawFoam(ctx, vx, vy, vx1, vy1, t) {
      // Foam lapping the seawall: deterministic per-segment blobs.
      ctx.save();
      const blob = (x, y, w, h, a) => { ctx.fillStyle = 'rgba(215,240,242,' + a.toFixed(3) + ')'; ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0, TAU); ctx.fill(); };
      if (vx1 > LR) {
        const y0 = Math.max(vy, -30), y1 = Math.min(vy1, LB + 30);
        for (let y = Math.floor(y0 / 26) * 26; y < y1; y += 26) {
          const h = U.hash(3, Math.round(y / 26), SEED + 5);
          if (h < 0.25) continue;
          const surge = 14 + 10 * Math.sin(t * 1.4 + y * 0.045) + h * 8;
          blob(LR + 13 + surge * 0.45, y + h * 18, 5 + h * 9 + surge * 0.28, 3 + h * 3.5, 0.12 + h * 0.22);
          if (h > 0.62) blob(LR + 13 + surge, y + 8, 4 + h * 5, 2.2, 0.10);
        }
      }
      if (vy1 > LB) {
        const x0 = Math.max(vx, -30), x1 = Math.min(vx1, LR + 30);
        for (let x = Math.floor(x0 / 26) * 26; x < x1; x += 26) {
          const h = U.hash(Math.round(x / 26), 9, SEED + 5);
          if (h < 0.25) continue;
          const surge = 14 + 10 * Math.sin(t * 1.3 + x * 0.05) + h * 8;
          blob(x + h * 18, LB + 13 + surge * 0.45, 5 + h * 9 + surge * 0.28, 3 + h * 3.5, 0.12 + h * 0.22);
          if (h > 0.62) blob(x + 8, LB + 13 + surge, 4 + h * 5, 2.2, 0.10);
        }
      }
      // corner churn where east + south foam meet
      if (vx1 > LR && vy1 > LB) {
        for (let i = 0; i < 7; i++) {
          const h = U.hash(i, 77, SEED);
          const a = 0.10 + 0.12 * Math.abs(Math.sin(t * 1.5 + i));
          blob(LR + 16 + h * 46 + Math.sin(t + i * 2) * 5, LB + 16 + (1 - h) * 40, 6 + h * 9, 3.5, a);
        }
      }
      ctx.restore();
    },

    _drawBreakwaters(ctx, cam, t) {
      ctx.save();
      for (const b of this._breakwaters) {
        if (!this._breakwaters.some(() => true)) continue;
        // cull whole segment against view
        if (Math.max(b.x1, b.x2) < cam.x - 90 || Math.min(b.x1, b.x2) > cam.x + 1400 ||
            Math.max(b.y1, b.y2) < cam.y - 90 || Math.min(b.y1, b.y2) > cam.y + 820) continue;
        for (const rk of b.rocks) {
          if (!U.inView(rk.x, rk.y, cam, 60)) continue;
          const bob = Math.sin(t * 1.2 + rk.ph) * 1.2;
          ctx.fillStyle = 'rgba(4,12,18,0.35)';
          ctx.beginPath(); ctx.ellipse(rk.x + 3, rk.y + 4 + bob, rk.r, rk.r * 0.62, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#33404c';
          ctx.beginPath(); ctx.ellipse(rk.x, rk.y + bob, rk.r, rk.r * 0.66, rk.ph, 0, TAU); ctx.fill();
          ctx.fillStyle = '#475664';
          ctx.beginPath(); ctx.ellipse(rk.x - rk.r * 0.25, rk.y - rk.r * 0.22 + bob, rk.r * 0.5, rk.r * 0.3, rk.ph, 0, TAU); ctx.fill();
          const fa = 0.05 + 0.07 * Math.abs(Math.sin(t * 0.9 + rk.ph * 3));
          ctx.fillStyle = 'rgba(205,235,238,' + fa.toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(rk.x + rk.r * 0.7, rk.y + rk.r * 0.35 + bob, rk.r * 0.55, rk.r * 0.2, 0, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    },

    _drawPiers(ctx, cam, t) {
      // Timber piers: rooted at the seawall, 100% in the bay.
      ctx.save();
      for (const p of this._piers) {
        const east = p.dir === 'E';
        const x = east ? LR : p.at - p.w / 2, y = east ? p.at - p.w / 2 : LB;
        const w = east ? p.len : p.w, h = east ? p.w : p.len;
        if (!U.inView(x + w / 2, y + h / 2, cam, Math.max(w, h) * 0.75)) continue;
        const bob = Math.sin(t * 0.9 + p.at * 0.01) * 0.6;
        ctx.fillStyle = 'rgba(3,10,16,0.45)'; ctx.fillRect(x + 5, y + 6 + bob, w, h); // shadow/waterline
        ctx.fillStyle = '#3a2d20'; ctx.fillRect(x, y + bob, w, h);
        // planks
        ctx.fillStyle = '#4a3a28';
        if (east) { for (let px = x + 6; px < x + w - 4; px += 17) ctx.fillRect(px, y + 3 + bob, 11, h - 6); }
        else { for (let py = y + 6; py < y + h - 4; py += 17) ctx.fillRect(x + 3, py + bob, w - 6, 11); }
        ctx.fillStyle = 'rgba(20,14,8,0.85)';
        if (east) { for (let px = x + 6; px < x + w - 4; px += 17) ctx.fillRect(px + 11, y + 2 + bob, 2, h - 4); }
        else { for (let py = y + 6; py < y + h - 4; py += 17) ctx.fillRect(x + 2, py + 11 + bob, w - 4, 2); }
        // wet sheen along edges + end platform + bollards with amber lamps
        ctx.fillStyle = 'rgba(150,200,210,0.16)';
        if (east) { ctx.fillRect(x, y + bob, w, 3); ctx.fillRect(x, y + h - 3 + bob, w, 3); }
        else { ctx.fillRect(x + bob, y, 3, h); ctx.fillRect(x + w - 3 + bob, y, 3, h); }
        const ends = east ? [{ x: x + w - 16, y: y + 8 }, { x: x + w - 16, y: y + h - 8 }] : [{ x: x + 8, y: y + h - 16 }, { x: x + w - 8, y: y + h - 16 }];
        for (const e of ends) {
          const gl = this._glow.amber;
          if (gl) { ctx.globalAlpha = 0.45 + 0.15 * Math.sin(t * 2 + e.x); ctx.drawImage(gl, e.x - 22, e.y - 22 + bob, 44, 44); ctx.globalAlpha = 1; }
          ctx.fillStyle = '#141a20'; ctx.beginPath(); ctx.arc(e.x, e.y + bob, 5, 0, TAU); ctx.fill();
          ctx.fillStyle = '#ffd9a0'; ctx.beginPath(); ctx.arc(e.x, e.y + bob, 2.6, 0, TAU); ctx.fill();
        }
        // foam ticks at the pier head
        ctx.fillStyle = 'rgba(210,240,242,0.20)';
        ctx.beginPath(); ctx.ellipse(east ? x + w + 6 : x + w / 2, east ? y + h / 2 : y + h + 6, east ? 4 : 16, east ? 16 : 4, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    },

    _drawBoats(ctx, cam, t) {
      ctx.save();
      for (const b of this._boats) {
        if (!U.inView(b.x, b.y, cam, 160)) continue;
        const bobY = Math.sin(t * 0.8 + b.ph) * 1.6, bobA = Math.sin(t * 0.6 + b.ph) * 0.03;
        ctx.save(); ctx.translate(b.x, b.y + bobY); ctx.rotate(b.angle + bobA);
        const L = b.len, Wd = b.wid;
        ctx.fillStyle = 'rgba(3,10,16,0.4)';
        ctx.beginPath(); ctx.ellipse(3, 5, L / 2, Wd / 2, 0, 0, TAU); ctx.fill();
        // hull (top-down): tapered bow at +x
        ctx.fillStyle = '#232d36';
        ctx.beginPath(); ctx.moveTo(-L / 2, -Wd / 2); ctx.lineTo(L * 0.22, -Wd / 2); ctx.lineTo(L / 2, 0); ctx.lineTo(L * 0.22, Wd / 2); ctx.lineTo(-L / 2, Wd / 2); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(180,215,220,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#2e3b47'; ctx.fillRect(-L * 0.32, -Wd * 0.32, L * 0.42, Wd * 0.64);
        ctx.fillStyle = '#46586a'; ctx.fillRect(L * 0.12, -Wd * 0.2, L * 0.16, Wd * 0.4);
        ctx.fillStyle = 'rgba(255,185,90,0.85)';
        ctx.fillRect(-L * 0.38, -Wd * 0.18, 5, 5); ctx.fillRect(-L * 0.38, Wd * 0.18 - 5, 5, 5);
        ctx.restore();
        // anchor ripple ring
        const rp = 0.5 + 0.5 * Math.sin(t * 1.1 + b.ph);
        ctx.strokeStyle = 'rgba(170,220,228,' + (0.10 + rp * 0.08).toFixed(3) + ')'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(b.x, b.y + bobY, b.len * 0.62, b.wid * 0.95, b.angle, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    },

    _drawBuoys(ctx, cam, t) {
      ctx.save();
      for (const b of this._buoys) {
        if (!U.inView(b.x, b.y, cam, 70)) continue;
        const bob = Math.sin(t * 1.3 + b.ph * 3) * 1.6;
        const phase = ((t + b.ph) % b.period) / b.period;
        const on = phase < 0.22 ? (1 - phase / 0.22) : 0; // blink: bright pulse then dark
        const gl = this._glow[b.color];
        ctx.fillStyle = 'rgba(3,10,16,0.4)'; ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 3 + bob, 9, 6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = b.color === 'red' ? '#7a2b30' : b.color === 'green' ? '#1f5c40' : b.color === 'cyan' ? '#1f5c66' : '#6b5322';
        ctx.beginPath(); ctx.arc(b.x, b.y + bob, 7.5, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(220,240,242,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
        if (on > 0.03 && gl) {
          ctx.globalAlpha = on * 0.85; ctx.drawImage(gl, b.x - 30, b.y - 30 + bob, 60, 60); ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(255,255,255,' + (on * 0.9).toFixed(2) + ')';
          ctx.beginPath(); ctx.arc(b.x, b.y + bob, 3, 0, TAU); ctx.fill();
        }
        // wake tick
        ctx.strokeStyle = 'rgba(170,220,228,0.15)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(b.x, b.y + bob, 13, 8, 0, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    },

    _drawRipples(ctx, cam) {
      if (!this._rain) return;
      ctx.save(); ctx.lineWidth = 1.3;
      const a0 = 0.10 + this._rain * 0.30;
      for (const r of this.ripples) {
        if (!r.on || !U.inView(r.x, r.y, cam, 40)) continue;
        const f = r.life / r.maxLife;
        ctx.strokeStyle = 'rgba(190,230,238,' + (a0 * (1 - f)).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.55, 0, 0, TAU); ctx.stroke();
        if (r.r > 6) { ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r * 0.55, r.r * 0.3, 0, 0, TAU); ctx.stroke(); }
      }
      ctx.restore();
    },

    _drawMist(ctx, cam, t, fog, rain) {
      const m = this._mist; if (!m) return;
      const amt = U.clamp(fog * 0.85 + rain * 0.30, 0, 1);
      if (amt < 0.04) return;
      ctx.save();
      for (const b of this._mistBlobs) {
        const range = b.span * 2;
        let off = ((t * b.drift + b.ph * 40) % range + range) % range - b.span;
        const x = b.x + off - b.w / 2, y = b.y - 45 + Math.sin(t * 0.1 + b.ph) * 10;
        if (x > cam.x + 1400 || x + b.w < cam.x - 80 || y > cam.y + 820 || y + 128 < cam.y - 80) continue;
        ctx.globalAlpha = amt * (0.35 + 0.3 * Math.abs(Math.sin(t * 0.13 + b.ph)));
        ctx.drawImage(m, x, y, b.w, 128);
      }
      ctx.restore(); ctx.globalAlpha = 1;
    },

    drawMinimap(ctx, w, h, opts) {
      if (!ctx) return;
      w = w || 210; h = h || 150; opts = opts || {};
      const ox = opts.x || 0, oy = opts.y || 0;
      const sx = v => ox + (v / WW) * w, sy = v => oy + (v / WH) * h;
      ctx.save();
      ctx.fillStyle = '#0b2432'; ctx.fillRect(ox, oy, w, h); // bay base
      ctx.fillStyle = '#12384a';
      ctx.fillRect(sx(LR), oy, w - (sx(LR) - ox), h); // east bay
      ctx.fillRect(ox, sy(LB), sx(LR) - ox, h - (sy(LB) - oy)); // south bay
      // subtle wave ticks in the bay
      ctx.strokeStyle = 'rgba(140,210,220,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const y = oy + h * (0.15 + i * 0.14); ctx.moveTo(sx(LR) + 4, y); ctx.lineTo(Math.min(ox + w - 4, sx(LR) + 18), y); }
      for (let i = 0; i < 8; i++) { const x = ox + w * (0.08 + i * 0.11); ctx.moveTo(x, sy(LB) + 4); ctx.lineTo(x, Math.min(oy + h - 4, sy(LB) + 14)); }
      ctx.stroke();
      // foam line exactly on the seawall boundary
      ctx.strokeStyle = 'rgba(200,238,240,0.8)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sx(LR), oy); ctx.lineTo(sx(LR), sy(LB)); ctx.lineTo(ox, sy(LB)); ctx.stroke();
      ctx.restore();
    }
  };
  NC.Water = Water;
})();
