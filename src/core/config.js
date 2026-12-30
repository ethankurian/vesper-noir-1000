/* VESPER NOIR: 1000 — shared config, utilities, events, wallet, camera.
 * Classic script (no modules/build step). Everything hangs off window.NC. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  NC.VERSION = '1.0.0';

  const CFG = NC.CFG = {
    TITLE: 'VESPER NOIR: 1000',
    VIEW_W: 1280, VIEW_H: 720,
    WORLD_W: 3920, WORLD_H: 2960,
    // Land: x in [0, LAND_RIGHT], y in [0, LAND_BOTTOM]. Everything east/south is Vesper Bay.
    LAND_RIGHT: 3480, LAND_BOTTOM: 2480, WATER_MARGIN: 18,
    ROAD_HALF: 64, SIDEWALK: 22, SIDEWALK_EDGE: 86,
    NS_X: [420, 1080, 1740, 2400, 3060],
    EW_Y: [360, 980, 1600, 2220],
    NS_NAMES: ["Sal's Lane", 'Meridian Ave', 'Cathedral Ave', 'Harbor Ave', 'Eastpoint Rd'],
    EW_NAMES: ['Northgate Ave', 'Merchant Row', 'Ledger Avenue', 'Dockside Drive'],
    ROAD_END_X: 3400, ROAD_END_Y: 2400,
    TARGET_COINS: 1000,
    PLAYER_START: { x: 320, y: 716 },
    SAL_ZONE: { x: 165, y: 690, r: 95 },
    COLORS: {
      ink: '#070b12', night: '#0d1622', asphalt: '#1b2029', asphaltHi: '#242b36',
      sidewalk: '#3a3f48', teal: '#2a7c86', cyan: '#6ee7ef', amber: '#f2b24b',
      sodium: '#ffb347', blood: '#b3323c', red: '#ef4444', blue: '#3b82f6',
      paper: '#ece5d5', muted: '#8b95a3', gold: '#ffd166', rain: '#9fc6dc'
    },
    CAR_TYPES: {
      junk:     { name: 'Rustbucket',        value: 30,  w: 40, h: 21, maxSpeed: 220, accel: 230, hp: 70,  color: '#6b5847' },
      sedan:    { name: 'Vesper Sedan',      value: 45,  w: 44, h: 22, maxSpeed: 280, accel: 270, hp: 100, color: '#2f6f83' },
      taxi:     { name: 'Checker Cab',       value: 50,  w: 44, h: 22, maxSpeed: 280, accel: 270, hp: 95,  color: '#d9a520' },
      coupe:    { name: 'Night Coupe',       value: 60,  w: 44, h: 22, maxSpeed: 310, accel: 300, hp: 95,  color: '#8c2f39' },
      van:      { name: 'Cargo Van',         value: 55,  w: 52, h: 25, maxSpeed: 235, accel: 225, hp: 140, color: '#b9b4a5' },
      suv:      { name: 'Family Wagon',      value: 65,  w: 48, h: 24, maxSpeed: 255, accel: 255, hp: 130, color: '#394b3d' },
      muscle:   { name: 'Sabre',             value: 45,  w: 46, h: 22, maxSpeed: 335, accel: 345, hp: 110, color: '#20262e' },
      sports:   { name: 'Vesper GT',         value: 90,  w: 46, h: 21, maxSpeed: 365, accel: 365, hp: 90,  color: '#c5c9cc' },
      oracle:   { name: "The Mark's Oracle", value: 160, w: 48, h: 23, maxSpeed: 335, accel: 335, hp: 130, color: '#0d0f14' },
      police:   { name: 'VCPD Interceptor',  value: 80,  w: 46, h: 23, maxSpeed: 345, accel: 335, hp: 145, color: '#e8e8e8' },
      swat:     { name: 'VCPD Tactical Van', value: 95,  w: 54, h: 26, maxSpeed: 250, accel: 240, hp: 220, color: '#1b1f2b' },
      evidence: { name: 'Evidence Van',      value: 160, w: 54, h: 26, maxSpeed: 265, accel: 245, hp: 175, color: '#2b3138' }
    },
    // Story payouts: car sales/M1 bonus (45+80) + M2 160 + M3 bank 260 + M4 160 + M5 160 = 865 baseline (+ up to 45 extra M1 car value if different car is sold).
    // The player must earn the remaining ~135 from side banks (Harbor Savings 140, Vesper Trust 200) or car sales.
    M1_BONUS: 80, M5_BONUS: 160
  };

  // ---------------------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------------------
  const TAU = Math.PI * 2;
  const Util = NC.Util = {
    TAU,
    clamp(v, a, b) { return v < a ? a : (v > b ? b : v); },
    lerp(a, b, t) { return a + (b - a) * t; },
    damp(a, b, lambda, dt) { return NC.Util.lerp(a, b, 1 - Math.exp(-lambda * dt)); },
    dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); },
    dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },
    norm(x, y) { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; },
    normAngle(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; },
    angleTo(ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); },
    angleDiff(a, b) { return NC.Util.normAngle(b - a); },
    approachAngle(a, b, step) { const d = NC.Util.angleDiff(a, b); return a + NC.Util.clamp(d, -step, step); },
    angleLerp(a, b, t) { return a + NC.Util.angleDiff(a, b) * t; },
    inView(x, y, cam, pad) {
      pad = pad == null ? 80 : pad; const c = cam || NC.Camera;
      return x >= c.x - pad && x <= c.x + CFG.VIEW_W + pad && y >= c.y - pad && y <= c.y + CFG.VIEW_H + pad;
    },
    inRect(x, y, r, pad) { pad = pad || 0; return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad; },
    rectsOverlap(a, b, gap) { gap = gap || 0; return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y; },
    pointInRect(x, y, r) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; },
    roundRect(ctx, x, y, w, h, r) {
      r = Math.min(r == null ? 6 : r, Math.abs(w) / 2, Math.abs(h) / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    },
    seeded(seed) {
      let s = (seed >>> 0) || 1;
      const fn = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
      fn.range = (a, b) => a + fn() * (b - a);
      fn.int = (a, b) => Math.floor(a + fn() * (b - a + 1));
      fn.pick = (arr) => arr[Math.floor(fn() * arr.length)];
      fn.chance = (p) => fn() < p;
      return fn;
    },
    // deterministic hash noise for procedural art
    hash(x, y, seed) {
      let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 11, 362437)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    },
    formatNumber(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); },
    formatTime(sec) {
      sec = Math.max(0, Math.floor(sec));
      const m = Math.floor(sec / 60), s = sec % 60;
      return m + ':' + (s < 10 ? '0' : '') + s;
    }
  };

  // ---------------------------------------------------------------------------
  // Event bus — all inter-module notifications go through here.
  // ---------------------------------------------------------------------------
  const listeners = {};
  NC.Events = {
    on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return fn; },
    off(type, fn) { const a = listeners[type]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    once(type, fn) { const w = (d) => { NC.Events.off(type, w); fn(d); }; NC.Events.on(type, w); },
    emit(type, detail) {
      const a = listeners[type];
      if (a) for (const fn of a.slice()) { try { fn(detail); } catch (e) { console.error('[Events] ' + type, e); } }
      const any = listeners['*'];
      if (any) for (const fn of any.slice()) { try { fn(type, detail); } catch (e) { console.error(e); } }
    },
    clear() { for (const k in listeners) delete listeners[k]; }
  };

  // ---------------------------------------------------------------------------
  // Wallet — single source of truth for coins (0..∞). Win target is 1000.
  // ---------------------------------------------------------------------------
  NC.Wallet = {
    coins: 0,
    totalEarned: 0,
    ledger: [],
    reset() { this.coins = 0; this.totalEarned = 0; this.ledger = []; NC.Events.emit('coins:changed', { coins: 0, delta: 0, reason: 'reset' }); },
    add(amount, reason) {
      amount = Math.max(0, Math.round(Number(amount) || 0));
      if (!amount) return 0;
      this.coins += amount; this.totalEarned += amount;
      this.ledger.push({ amount, reason: reason || 'unknown', t: Date.now() });
      NC.Events.emit('coins:added', { amount, reason: reason || 'unknown', coins: this.coins });
      NC.Events.emit('coins:changed', { coins: this.coins, delta: amount, reason: reason || 'unknown' });
      return amount;
    },
    fine(amount, reason) {
      amount = Math.min(this.coins, Math.max(0, Math.round(amount)));
      if (!amount) return 0;
      this.coins -= amount;
      this.ledger.push({ amount: -amount, reason: reason || 'fine', t: Date.now() });
      NC.Events.emit('coins:changed', { coins: this.coins, delta: -amount, reason: reason || 'fine' });
      return amount;
    },
    spend(amount, reason) {
      amount = Math.max(0, Math.round(Number(amount) || 0));
      if (!amount) return 0;
      if (this.coins < amount) return 0;
      this.coins -= amount;
      this.ledger.push({ amount: -amount, reason: reason || 'spend', t: Date.now() });
      NC.Events.emit('coins:changed', { coins: this.coins, delta: -amount, reason: reason || 'spend' });
      return amount;
    },
    canAfford(n) { return this.coins >= (Math.max(0, Math.round(Number(n) || 0))); }
  };

  // ---------------------------------------------------------------------------
  // Camera — top-left (x,y) plus shake offset (ox,oy). Updated by main.js.
  // ---------------------------------------------------------------------------
  NC.Camera = {
    x: 0, y: 0, w: CFG.VIEW_W, h: CFG.VIEW_H,
    shake: 0, ox: 0, oy: 0, _t: 0,
    snap(tx, ty) {
      this.x = Util.clamp(tx - CFG.VIEW_W / 2, 0, CFG.WORLD_W - CFG.VIEW_W);
      this.y = Util.clamp(ty - CFG.VIEW_H / 2, 0, CFG.WORLD_H - CFG.VIEW_H);
    },
    follow(tx, ty, dt) {
      const gx = tx - CFG.VIEW_W / 2, gy = ty - CFG.VIEW_H / 2;
      const k = 1 - Math.exp(-6.5 * Math.min(dt || 0.016, 0.05));
      this.x = Util.clamp(Util.lerp(this.x, gx, k), 0, CFG.WORLD_W - CFG.VIEW_W);
      this.y = Util.clamp(Util.lerp(this.y, gy, k), 0, CFG.WORLD_H - CFG.VIEW_H);
    },
    addShake(amount) { this.shake = Math.min(28, this.shake + amount); },
    update(dt) {
      this._t += dt;
      if (this.shake > 0.05) {
        this.ox = Math.sin(this._t * 71) * this.shake;
        this.oy = Math.cos(this._t * 57) * this.shake;
        this.shake *= Math.exp(-7 * dt);
      } else { this.shake = 0; this.ox = 0; this.oy = 0; }
    },
    visibleRect() { return { x: this.x, y: this.y, w: CFG.VIEW_W, h: CFG.VIEW_H }; }
  };
})();
