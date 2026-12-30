/* VESPER NOIR: 1000 — Police / wanted system (heat 0..6, foot cops, cop cars, helicopter).
 * Classic script, window.NC.Police. All cross-module calls guarded (Vehicles/Combat/Player/Audio optional).
 * Turn-based update only: main calls NC.Police.update(dt) while playing. No own RAF loop. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const U = NC.Util;
  const clamp = (v, a, b) => (U ? U.clamp(v, a, b) : Math.max(a, Math.min(b, v)));
  const TAU = Math.PI * 2;

  // Per-star caps (forgiving curve) and hidden-evasion seconds.
  // Tuned so breaking LOS and driving away is a real escape route on a small map.
  // Hidden timer is "seconds unseen per star" before heat drops by 1.
  const CAPS = [ // index by stars 0..6 : {foot, cars, hidden}
    { foot: 0, cars: 0, hidden: 0 },
    { foot: 2, cars: 0, hidden: 6 },
    { foot: 2, cars: 1, hidden: 6 },
    { foot: 4, cars: 2, hidden: 7 },
    { foot: 5, cars: 3, hidden: 8 },
    { foot: 6, cars: 4, hidden: 9 },
    { foot: 7, cars: 4, hidden: 10 }
  ];

  const Police = NC.Police = {
    heat: 0,
    cops: [],        // foot officers (internal records, also combat targets)
    carUnits: [],    // {car, deployed, reverseT, stuckT, lx, ly, isTank}
    heli: null,
    heliDownT: 0,    // cooldown after heli destroyed (prevents instant respawn feeling "unkillable")
    hidden: false,
    hiddenT: 0,
    decay: 0,        // seconds hidden remaining toward next heat drop (getState)
    spawnT: 0,
    bustT: 0,
    bustedCalled: false,
    finalAssault: false,
    _finalSpawned: false,
    _t: 0,
    _lastPlayerShotT: -99,
    _lastShotHeatT: -99,
    _initDone: false,
    _now: 0
  };

  // ---------------------------------------------------------- small helpers
  function now() { return Police._now; }
  function starsOf(heat) { return clamp(Math.ceil(heat || 0), 0, 6); }
  function emitHeat(reason) {
    if (NC.Events) NC.Events.emit('police:heat', { heat: Police.heat, stars: Police.getStars(), reason: reason || '' });
  }
  function emitCleared() {
    if (NC.Events) NC.Events.emit('police:heatCleared', { heat: 0, stars: 0 });
  }
  function sfx(name) { try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx(name); } catch (e) { /* guarded */ } }
  function los(x1, y1, x2, y2) {
    if (!NC.World || !NC.World.lineOfSight) return true;
    try { return NC.World.lineOfSight(x1, y1, x2, y2); } catch (e) { return true; }
  }
  function resolve(x, y, r) {
    if (NC.World && NC.World.resolveCircle) {
      try { const p = NC.World.resolveCircle(x, y, r); return { x: p.x, y: p.y, hit: p.hit }; } catch (e) { /* fall through */ }
    }
    const C = NC.CFG;
    if (C) return { x: clamp(x, r, C.LAND_RIGHT - r), y: clamp(y, r, C.LAND_BOTTOM - r), hit: false };
    return { x, y, hit: false };
  }

  // Push a foot-cop circle out of nearby vehicle bodies (rotated rects).
  // Prevents cops from phasing through cars while keeping cost low.
  function resolveCopVsCars(x, y, r) {
    const V = NC.Vehicles;
    const list = V && (V.list || V.cars);
    if (!list || !list.length) return { x: x, y: y };
    const rr = (r != null) ? r : 11;
    for (let i = 0; i < list.length; i++) {
      const car = list[i];
      if (!car || car.dead || car.removed) continue;
      const hw = ((+car.w) || 40) * 0.5;
      const hh = ((+car.h) || 20) * 0.5;
      const dx = x - (+car.x || 0);
      const dy = y - (+car.y || 0);
      // Quick distance reject (bounding radius).
      const maxR = hw + rr + 4;
      if ((dx * dx + dy * dy) > maxR * maxR) continue;
      // Circle vs rotated rect in car-local space.
      const ang = -(+car.angle || 0);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const lx = dx * ca - dy * sa;
      const ly = dx * sa + dy * ca;
      // Skip if clearly outside expanded AABB.
      if (Math.abs(lx) > hw + rr || Math.abs(ly) > hh + rr) continue;
      const cx = clamp(lx, -hw, hw);
      const cy = clamp(ly, -hh, hh);
      let ox = lx - cx;
      let oy = ly - cy;
      const dist2 = ox * ox + oy * oy;
      let pushLX = 0, pushLY = 0;
      if (dist2 < rr * rr) {
        if (dist2 > 0.0001) {
          const d = Math.sqrt(dist2);
          const overlap = rr - d;
          pushLX = (ox / d) * overlap;
          pushLY = (oy / d) * overlap;
        } else {
          // Circle center is inside the rect: push out along nearest axis.
          const penX = hw - Math.abs(lx);
          const penY = hh - Math.abs(ly);
          if (penX < penY) {
            const sx = lx < 0 ? -1 : 1;
            pushLX = sx * (penX + rr + 0.5);
            pushLY = 0;
          } else {
            const sy = ly < 0 ? -1 : 1;
            pushLX = 0;
            pushLY = sy * (penY + rr + 0.5);
          }
        }
        // Rotate push back to world space.
        const ica = Math.cos(-ang), isa = Math.sin(-ang);
        x += pushLX * ica - pushLY * isa;
        y += pushLX * isa + pushLY * ica;
      }
    }
    return { x: x, y: y };
  }
  function playerPos() {
    const P = NC.Player;
    if (!P) return null;
    try {
      if (P.inCar && typeof P.inCar.x === 'number') return { x: P.inCar.x, y: P.inCar.y, inCar: true, car: P.inCar };
      if (typeof P.getPos === 'function') { const g = P.getPos(); if (g && typeof g.x === 'number') return { x: g.x, y: g.y, inCar: !!P.inCar, car: P.inCar || null }; }
      if (typeof P.x === 'number' && typeof P.y === 'number') return { x: P.x, y: P.y, inCar: !!P.inCar, car: P.inCar || null };
    } catch (e) { /* guarded */ }
    return null;
  }
  function playerAlive() {
    const P = NC.Player;
    if (!P) return false;
    if (P.alive === false) return false;
    return true;
  }
  function playerVel(pp) {
    if (!pp || !pp.car) return { x: 0, y: 0 };
    const c = pp.car, sp = +c.speed || 0, a = +c.angle || 0;
    return { x: Math.cos(a) * sp, y: Math.sin(a) * sp };
  }
  function playerInBodyShop(pp) {
    const I = NC.Interactions;
    if (!I) return false;
    try {
      // Active bodyshop UI/flow means player is using Pay 'n' Spray.
      const shop = I.activeShop;
      if (shop && shop.kind === 'bodyshop') return true;
      // Defensive fallback: door closed and player/car is actually inside the bodyshop bay.
      const bs = I.bodyShop;
      if (bs && bs.doorClosed) {
        if (pp && pp.car && typeof I._isCarInsideBodyShop === 'function' && I._isCarInsideBodyShop(pp.car)) return true;
        if (pp && typeof I._isPointInRect === 'function' && typeof I._getBodyShopBayRect === 'function') {
          const rect = I._getBodyShopBayRect();
          if (rect && I._isPointInRect(+pp.x || 0, +pp.y || 0, rect, 24)) return true;
        }
      }
    } catch (e) { /* guarded */ }
    return false;
  }

  function bodyShopNoEntryActive() {
    // When Pay 'n' Spray is protected/active, cops must not enter the bay (and should not shoot into it).
    const I = NC.Interactions;
    if (!I) return false;
    try {
      const bs = I.bodyShop;
      if (bs && (bs.doorClosed || bs.exitOpen)) return true;
      const shop = I.activeShop;
      if (shop && shop.kind === 'bodyshop') return true;
      // Defensive: if the player/car is currently inside the bay (even before/after popup), keep cops out.
      const pp = playerPos();
      if (pp) {
        const car = pp.car || (pp.inCar ? pp.car : null);
        if (car && typeof I._isCarInsideBodyShop === 'function' && I._isCarInsideBodyShop(car)) return true;
        if (typeof I._isPointInRect === 'function' && typeof I._getBodyShopBayRect === 'function') {
          const rect = I._getBodyShopBayRect();
          if (rect && I._isPointInRect(+pp.x || 0, +pp.y || 0, rect, 20)) return true;
        }
      }
    } catch (e) { /* guarded */ }
    return false;
  }

  function bodyShopBayRect() {
    const I = NC.Interactions;
    if (!I) return null;
    try { if (typeof I._getBodyShopBayRect === 'function') return I._getBodyShopBayRect(); } catch (e) {}
    // Fallback to world landmark if interactions helper is unavailable.
    try {
      const lm = NC.World && (NC.World.landmarks && (NC.World.landmarks.bodyShop || NC.World.landmarks.bodyshop));
      if (lm) {
        const interior = lm.interior || lm.bay || null;
        if (interior && isFinite(interior.x) && isFinite(interior.y)) return { x: +interior.x, y: +interior.y, w: +interior.w || 180, h: +interior.h || 140 };
        const fp = lm.footprint || null;
        if (fp && isFinite(fp.x) && isFinite(fp.y)) return { x: (+fp.x || 0) + 10, y: (+fp.y || 0) + 10, w: (+fp.w || 0) - 20, h: (+fp.h || 0) - 20 };
      }
    } catch (e) {}
    return null;
  }

  function isPointInBodyShopBay(x, y, pad) {
    const rect = bodyShopBayRect();
    if (!rect) return false;
    const p = (+pad || 0);
    return x >= rect.x - p && x <= rect.x + rect.w + p && y >= rect.y - p && y <= rect.y + rect.h + p;
  }

  function clampPointOutOfBodyShopBay(x, y, pad) {
    const rect = bodyShopBayRect();
    if (!rect) return { x: x, y: y, clamped: false };
    const p = (+pad || 0);
    const left = rect.x - p, right = rect.x + rect.w + p, top = rect.y - p, bottom = rect.y + rect.h + p;
    if (x < left || x > right || y < top || y > bottom) return { x: x, y: y, clamped: false };
    const dLeft = x - left, dRight = right - x, dTop = y - top, dBottom = bottom - y;
    let min = dBottom, ox = x, oy = bottom;
    if (dLeft < min) { min = dLeft; ox = left; oy = y; }
    if (dRight < min) { min = dRight; ox = right; oy = y; }
    if (dTop < min) { min = dTop; ox = x; oy = top; }
    return { x: ox, y: oy, clamped: true };
  }

  function pushOutOfBodyShopBay(x, y, r) {
    // Pay 'n' Spray bay is ALWAYS a no-cop zone (foot + vehicles), regardless of session state.
    const rect = bodyShopBayRect();
    if (!rect) return { x, y, pushed: false };
    try {
      const rr = (+r || 0) + 6;
      const left = rect.x - rr, right = rect.x + rect.w + rr;
      const top = rect.y - rr, bottom = rect.y + rect.h + rr;
      if (x < left || x > right || y < top || y > bottom) return { x, y, pushed: false };
      // Push to nearest edge (prefer south/entry side so they don't get shoved deeper inside).
      const dLeft = x - left, dRight = right - x, dTop = y - top, dBottom = bottom - y;
      let min = dBottom; let ox = x; let oy = bottom;
      if (dLeft < min) { min = dLeft; ox = left; oy = y; }
      if (dRight < min) { min = dRight; ox = right; oy = y; }
      if (dTop < min) { min = dTop; ox = x; oy = top; }
      if (dBottom < min) { min = dBottom; ox = x; oy = bottom; }
      return { x: ox, y: oy, pushed: true };
    } catch (e) { /* guarded */ }
    return { x, y, pushed: false };
  }
  function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
  function inCamera(x, y, margin) {
    const m = (margin == null) ? 10 : margin;
    if (NC.World && NC.World.inCamera) { try { return NC.World.inCamera(x, y, m); } catch (e) { /* fall through */ } }
    const cam = NC.Camera, C = NC.CFG;
    if (!cam || !C) return false;
    return x >= cam.x - m && x <= cam.x + C.VIEW_W + m && y >= cam.y - m && y <= cam.y + C.VIEW_H + m;
  }

  // Spawn visibility: prefer points the player cannot currently see.
  // Score 0 = offscreen (with margin) and no LOS (best).
  // Score 1 = offscreen but LOS (not visible now, but avoid if possible).
  // Score 2 = no LOS but inside camera margin.
  // Score 3 = visible on-screen.
  function spawnVisScore(x, y, px, py) {
    const off = !inCamera(x, y, 160);
    const seen = los(x, y, px, py);
    if (off && !seen) return 0;
    if (off) return 1;
    if (!seen) return 2;
    return 3;
  }
  function betterSpawnCandidate(best, cand) {
    if (!cand) return best;
    if (!best) return cand;
    if (cand.score < best.score) return cand;
    // tie-break: prefer farther from player (less likely to pop into view)
    if (cand.score === best.score && cand.d > best.d) return cand;
    return best;
  }

  // ---------------------------------------------------------- wanted API
  Police.getHeat = function () { return Police.heat; };
  Police.getStars = function () { return starsOf(Police.heat); };
  Police.isWanted = function () { return Police.heat > 0; };

  Police.addHeat = function (n, reason) {
    n = +n || 0;
    if (!(n > 0)) return Police.heat;
    const prev = Police.heat;
    Police.heat = clamp(prev + n, 0, 6);
    Police.hiddenT = 0; Police.hidden = false;
    Police.spawnT = Math.min(Police.spawnT || 0, 0.05); // prompt response
    if (Police.heat > prev) emitHeat(reason || 'Crime');
    return Police.heat;
  };
  Police.raise = Police.addHeat; // alias (same function)

  Police.setWanted = function (stars) {
    if (Police.finalAssault) return Police.heat;
    const prev = Police.heat;
    const s = clamp(Math.round(+stars || 0), 0, 6);
    Police.heat = s;
    Police.hiddenT = 0; Police.hidden = false;
    if (s === 0 && prev > 0) { clearUnits('setWanted'); emitCleared(); }
    else if (Police.heat !== prev) { emitHeat('Wanted level set'); pruneSurplus(playerPos()); }
    return Police.heat;
  };

  Police.clear = function (reason) {
    const prev = Police.heat;
    Police.heat = 0;
    Police.hiddenT = 0; Police.hidden = false; Police.decay = 0; Police.bustT = 0; Police.bustedCalled = false; Police.spawnT = 0;
    Police.finalAssault = false; Police._finalSpawned = false; Police.heliDownT = 0;
    clearUnits(reason);
    if (prev > 0) emitCleared();
    return 0;
  };

  Police.getBlips = function () {
    const out = [];
    for (const c of Police.cops) if (c.alive !== false) out.push({ x: c.x, y: c.y, type: 'cop' });
    for (const u of Police.carUnits) if (u.car && u.car.dead !== true) out.push({ x: u.car.x, y: u.car.y, type: 'car' });
    if (Police.heli) out.push({ x: Police.heli.x, y: Police.heli.y, type: 'heli' });
    return out;
  };
  Police.getUnits = function () { return Police.getBlips(); };
  Police.getState = function () {
    const st = Police.getStars();
    const req = CAPS[st] ? CAPS[st].hidden : 0;
    return {
      heat: Police.heat, stars: st,
      hidden: !!Police.hidden,
      decay: req ? Math.max(0, req - (Police.hidden ? Police.hiddenT : 0)) : 0,
      units: Police.cops.filter(c => c.alive !== false).length + Police.carUnits.length + (Police.heli ? 1 : 0),
      finalAssault: !!Police.finalAssault,
      remainingForce: Police.getRemainingForce()
    };
  };

  Police.getRemainingForce = function () {
    const cops = Police.cops.filter(c => c && c.alive !== false).length;
    let cars = 0;
    for (const u of Police.carUnits) if (u && u.car && !u.car.dead) cars++;
    const heli = (Police.heli && Police.heli.alive !== false) ? 1 : 0;
    return cops + cars + heli;
  };
  Police.isFinalAssaultDefeated = function () {
    return !!Police.finalAssault && !!Police._finalSpawned && Police.getRemainingForce() <= 0;
  };
  Police.setFinalAssault = function (on) {
    const next = !!on;
    if (next === !!Police.finalAssault) return Police.finalAssault;
    Police.finalAssault = next;
    Police._finalSpawned = false;
    Police.hidden = false; Police.hiddenT = 0; Police.decay = 0; Police.bustT = 0; Police.bustedCalled = false;
    Police.heliDownT = 0;
    if (next) {
      Police.heat = 6;
      // clear any existing units so the scripted wave is clean/deterministic
      clearUnits('finalAssault');
      Police.spawnT = 0;
      emitHeat('Final assault');
      const pp = playerPos();
      if (pp) spawnFinalAssaultWave(pp);
    } else {
      // leave heat/units as-is? safest to just stop forcing; caller can clear.
      Police.spawnT = 0;
    }
    return Police.finalAssault;
  };

  // ---------------------------------------------------------- spawning
  function footSpawnPoint(px, py) {
    const W = NC.World;
    // Preferred: road point 420–760px away, nudged to sidewalk. Never spawn where
    // player can see (offscreen + no LOS preferred). Keep best unseen fallback.
    let best = null;
    const consider = function (x, y) {
      const r = resolve(x, y, 11); x = r.x; y = r.y;
      const d = dist(px, py, x, y);
      if (d < 360 || d > 860) return false;
      if (W && W.circleHits && W.circleHits(x, y, 11)) return false;
      const cand = { x: x, y: y, d: d, score: spawnVisScore(x, y, px, py) };
      best = betterSpawnCandidate(best, cand);
      return best && best.score === 0;
    };

    for (let i = 0; i < 60; i++) {
      let p = null;
      if (W && W.randomRoadPointNear) { try { p = W.randomRoadPointNear(px, py, 420, 760); } catch (e) { p = null; } }
      if (!p && W && W.randomRoadPoint) {
        for (let j = 0; j < 30 && !p; j++) {
          const q = W.randomRoadPoint(); const d = dist(px, py, q.x, q.y);
          if (d >= 420 && d <= 780 && !(W.pointInSolid && W.pointInSolid(q.x, q.y))) p = q;
        }
      }
      if (!p) continue;
      const perp = (p.roadKind === 'h') ? { x: 0, y: 1 } : { x: 1, y: 0 };
      const side = Math.random() < 0.5 ? 1 : -1;
      const offs = [75 * side, -75 * side, 0, 120 * side, -120 * side];
      for (const off of offs) {
        if (consider(p.x + perp.x * off, p.y + perp.y * off)) return { x: best.x, y: best.y };
      }
    }

    // Fallback: ring around the player (random angles).
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * TAU, d = 480 + Math.random() * 260;
      if (consider(px + Math.cos(a) * d, py + Math.sin(a) * d)) return { x: best.x, y: best.y };
    }

    // Last resort: deterministic far directions, prefer offscreen/no-LOS.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      consider(px + Math.cos(a) * 700, py + Math.sin(a) * 700);
    }
    if (best) return { x: best.x, y: best.y };
    const r = resolve(px + 700, py, 11);
    return { x: r.x, y: r.y };
  }

  function carSpawnPoint(px, py) {
    const W = NC.World;
    let best = null;
    const consider = function (x, y) {
      const r = resolve(x, y, 16); x = r.x; y = r.y;
      const d = dist(px, py, x, y);
      if (d < 380 || d > 900) return false;
      if (W && W.circleHits && W.circleHits(x, y, 16)) return false;
      const cand = { x: x, y: y, d: d, score: spawnVisScore(x, y, px, py) };
      best = betterSpawnCandidate(best, cand);
      return best && best.score === 0;
    };

    for (let i = 0; i < 60; i++) {
      let p = null;
      if (W && W.randomRoadPointNear) { try { p = W.randomRoadPointNear(px, py, 420, 760); } catch (e) { p = null; } }
      if (!p && W && W.randomRoadPoint) {
        for (let j = 0; j < 30 && !p; j++) {
          const q = W.randomRoadPoint(); const d = dist(px, py, q.x, q.y);
          if (d >= 420 && d <= 780 && !(W.pointInSolid && W.pointInSolid(q.x, q.y))) p = q;
        }
      }
      if (!p) continue;
      if (consider(p.x, p.y)) return { x: best.x, y: best.y };
      // also try a small lateral offset to find offscreen/no-LOS road-adjacent spot
      const perp = (p.roadKind === 'h') ? { x: 0, y: 1 } : { x: 1, y: 0 };
      const side = Math.random() < 0.5 ? 1 : -1;
      if (consider(p.x + perp.x * 40 * side, p.y + perp.y * 40 * side)) return { x: best.x, y: best.y };
      if (consider(p.x - perp.x * 40 * side, p.y - perp.y * 40 * side)) return { x: best.x, y: best.y };
    }

    for (let i = 0; i < 36; i++) {
      const a = Math.random() * TAU, d = 500 + Math.random() * 260;
      if (consider(px + Math.cos(a) * d, py + Math.sin(a) * d)) return { x: best.x, y: best.y };
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      consider(px + Math.cos(a) * 760, py + Math.sin(a) * 760);
    }
    if (best) return { x: best.x, y: best.y };
    const a = Math.random() * TAU, d = 700;
    const r = resolve(px + Math.cos(a) * d, py + Math.sin(a) * d, 16);
    return { x: r.x, y: r.y };
  }

  function spawnFootAt(x, y, swat) {
    const r = resolve(x, y, 11);
    const cop = {
      x: r.x, y: r.y, r: 13, team: 'police', alive: true,
      hp: swat ? 85 : 50, maxHp: swat ? 85 : 50,
      swat: !!swat, isSwat: !!swat,
      angle: 0, aim: 0,
      // On-foot speeds (px/s). Kept below player sprint (245) and far below cars.
      walkSpeed: swat ? 120 : 112,
      sprintSpeed: swat ? 195 : 185,
      exhaustedSpeed: swat ? 95 : 88,
      speed: swat ? 120 : 112, // current movement speed (updated each tick)
      stamina: 100,
      maxStamina: 100,
      exhausted: false,
      sprinting: false,
      fireT: 0.5 + Math.random() * 0.8,
      flashT: 0, moving: false
    };
    cop.onHit = function (dmg) { damageCop(cop, dmg); };
    cop.target = cop; // self-ref convenience for Combat registries that keep the object
    Police.cops.push(cop);
    if (NC.Combat && NC.Combat.addTarget) { try { NC.Combat.addTarget(cop); } catch (e) { /* guarded */ } }
    return cop;
  }
  function spawnFoot(pp) {
    const stars = Police.getStars();
    const swatCount = Police.cops.filter(c => c.swat).length;
    let swat = false;
    if (stars >= 4) swat = (swatCount === 0) || Math.random() < 0.4;
    const p = footSpawnPoint(pp.x, pp.y);
    const cop = spawnFootAt(p.x, p.y, swat);
    cop.angle = Math.atan2(pp.y - cop.y, pp.x - cop.x); cop.aim = cop.angle;
    return cop;
  }

  function damageCop(cop, dmg) {
    if (!cop.alive) return;
    cop.hp -= (+dmg || 0);
    if (cop.hp <= 0) killCop(cop);
  }
  function killCop(cop) {
    if (!cop || cop.alive === false) return;
    cop.alive = false; cop.hp = 0;
    if (NC.Combat && NC.Combat.removeTarget) { try { NC.Combat.removeTarget(cop); } catch (e) { /* guarded */ } }
    const i = Police.cops.indexOf(cop);
    if (i >= 0) Police.cops.splice(i, 1);
    if (NC.Events) NC.Events.emit('police:copDown', { x: cop.x, y: cop.y, swat: !!cop.swat });
  }
  function removeCop(cop) { // silent despawn (no copDown event)
    if (!cop) return;
    cop.alive = false;
    if (NC.Combat && NC.Combat.removeTarget) { try { NC.Combat.removeTarget(cop); } catch (e) { /* guarded */ } }
    const i = Police.cops.indexOf(cop);
    if (i >= 0) Police.cops.splice(i, 1);
  }

  function explosionFX(x, y, big) {
    const n = big ? 2 : 1;
    for (let i = 0; i < n; i++) sfx('explosion');
    shake(big ? 18 : 8);
    if (NC.Events) NC.Events.emit(big ? 'explosion:big' : 'explosion', { x: x, y: y, big: !!big });
  }
  function explosionDamage(x, y, radius, dmg, source, excludeCar) {
    // damage player
    const P = NC.Player;
    if (P && P.alive !== false && P.takeDamage) {
      const pp = playerPos();
      const px = pp ? pp.x : (+P.x || 0), py = pp ? pp.y : (+P.y || 0);
      const d = dist(x, y, px, py);
      if (d <= radius) {
        const amt = Math.max(4, Math.round(dmg * (1 - d / radius)));
        try { P.takeDamage(amt, source || 'explosion'); } catch (e) { /* guarded */ }
      }
    }
    // damage cops defensively (explosions can hurt them too)
    for (const c of Police.cops.slice()) {
      if (!c || c.alive === false) continue;
      const d = dist(x, y, c.x, c.y);
      if (d <= radius) damageCop(c, Math.max(2, Math.round(dmg * (1 - d / radius) * 0.8)));
    }
    // damage cop cars/tanks defensively
    for (const u of Police.carUnits.slice()) {
      const car = u && u.car;
      if (!car || car.dead || car === excludeCar) continue;
      const d = dist(x, y, car.x, car.y);
      if (d <= radius && car.damage) {
        try { car.damage(Math.max(4, Math.round(dmg * (1 - d / radius) * 0.6))); } catch (e) { /* guarded */ }
      }
    }
    // damage helicopter if present
    if (Police.heli && Police.heli.alive !== false && Police.heli !== excludeCar) {
      const h = Police.heli;
      const d = dist(x, y, h.x, h.y);
      if (d <= radius) damageHeli(Math.max(4, Math.round(dmg * (1 - d / radius) * 0.5)));
    }
  }

  // ---- cop-car pursuit AI (passed to Vehicles.spawn as ai.update(dt,car)) ----
  function makeCarAI(unit) {
    return {
      update: function (dt, car) {
        if (!car) return;
        if (!car.controls || typeof car.controls !== 'object') car.controls = { throttle: 0, steer: 0, brake: 0, handbrake: false };
        const pp = playerPos();
        const ctl = car.controls;
        if (!pp || !playerAlive() || Police.heat <= 0 || playerInBodyShop(pp)) { ctl.throttle = 0; ctl.steer = 0; ctl.brake = 1; return; }

        const playerOnFoot = !pp.inCar;
        const vel = playerVel(pp);
        // On foot: blockade/position near player (no ramming). In car: pursue/ram as before.
        const lead = playerOnFoot ? 0 : 0.35;
        let tx = pp.x + vel.x * lead, ty = pp.y + vel.y * lead;
        // Never path into Pay 'n' Spray bay.
        const safeT = clampPointOutOfBodyShopBay(tx, ty, 18);
        tx = safeT.x; ty = safeT.y;
        const d = dist(car.x, car.y, tx, ty);
        const desired = Math.atan2(ty - car.y, tx - car.x);
        let diff = U ? U.angleDiff(car.angle || 0, desired) : desired - (car.angle || 0);
        while (diff > Math.PI) diff -= TAU; while (diff < -Math.PI) diff += TAU;
        // Hard safety: if driving forward would enter the bay, brake/steer away.
        const lookX = car.x + Math.cos(car.angle || 0) * 36;
        const lookY = car.y + Math.sin(car.angle || 0) * 36;
        const wouldEnterBay = isPointInBodyShopBay(lookX, lookY, 16) || isPointInBodyShopBay(car.x, car.y, 10);

        // stuck detection -> reverse briefly (less aggressive when blockading on foot)
        const sp = Math.abs(+car.speed || 0);
        if (unit.reverseT > 0) unit.reverseT -= dt;
        else if (d > (playerOnFoot ? 120 : 70) && sp < 18) { unit.stuckT += dt; if (unit.stuckT > 0.8) { unit.reverseT = 0.7; unit.stuckT = 0; } }
        else unit.stuckT = 0;

        if (wouldEnterBay) {
          // Do not drive into Pay 'n' Spray bay.
          ctl.throttle = -0.45;
          ctl.brake = 0;
          ctl.steer = clamp(-diff * 1.1, -1, 1);
          if (isPointInBodyShopBay(car.x, car.y, 10)) ctl.throttle = -0.85;
        } else if (unit.reverseT > 0) {
          ctl.throttle = -0.75; ctl.brake = 0;
          ctl.steer = clamp(-diff * 1.6, -1, 1);
        } else if (playerOnFoot) {
          // Blockade mode: approach, then stop/hold near player so cops can deploy and hunt on foot.
          ctl.steer = clamp(diff * 1.6, -1, 1);
          if (d > 170) {
            ctl.throttle = Math.abs(diff) > 2.0 ? 0.35 : 0.75;
            ctl.brake = 0;
          } else if (d > 110) {
            ctl.throttle = Math.abs(diff) > 2.2 ? 0.15 : 0.35;
            ctl.brake = sp > 120 ? 0.35 : 0;
          } else {
            // Close enough: stop and blockade (do not ram on-foot player).
            ctl.throttle = 0;
            ctl.brake = 1;
          }
        } else {
          ctl.throttle = Math.abs(diff) > 2.2 ? 0.45 : 1;
          ctl.brake = (Math.abs(diff) > 1.9 && d < 260) ? 0.6 : 0;
          ctl.steer = clamp(diff * 1.9, -1, 1);
          if (d < 110 && sp > 200) ctl.throttle = 0.65; // close-in ram, don't overshoot wildly
        }
        ctl.handbrake = false;
        unit.lx = car.x; unit.ly = car.y;
      }
    };
  }

  function makeTankAI(unit) {
    return {
      update: function (dt, car) {
        if (!car) return;
        if (!car.controls || typeof car.controls !== 'object') car.controls = { throttle: 0, steer: 0, brake: 0, handbrake: false };
        const pp = playerPos();
        const ctl = car.controls;
        if (!pp || !playerAlive() || Police.heat <= 0 || playerInBodyShop(pp)) { ctl.throttle = 0; ctl.steer = 0; ctl.brake = 1; return; }
        const playerOnFoot = !pp.inCar;
        const vel = playerVel(pp);
        const lead = playerOnFoot ? 0 : 0.25;
        let tx = pp.x + vel.x * lead, ty = pp.y + vel.y * lead;
        // Never path into Pay 'n' Spray bay.
        const safeT = clampPointOutOfBodyShopBay(tx, ty, 18);
        tx = safeT.x; ty = safeT.y;
        const d = dist(car.x, car.y, tx, ty);
        const desired = Math.atan2(ty - car.y, tx - car.x);
        let diff = U ? U.angleDiff(car.angle || 0, desired) : desired - (car.angle || 0);
        while (diff > Math.PI) diff -= TAU; while (diff < -Math.PI) diff += TAU;
        const lookX = car.x + Math.cos(car.angle || 0) * 40;
        const lookY = car.y + Math.sin(car.angle || 0) * 40;
        const wouldEnterBay = isPointInBodyShopBay(lookX, lookY, 18) || isPointInBodyShopBay(car.x, car.y, 12);
        const sp = Math.abs(+car.speed || 0);
        if (unit.reverseT > 0) unit.reverseT -= dt;
        else if (d > (playerOnFoot ? 140 : 80) && sp < 14) { unit.stuckT += dt; if (unit.stuckT > 0.9) { unit.reverseT = 0.8; unit.stuckT = 0; } }
        else unit.stuckT = 0;
        if (wouldEnterBay) {
          // Do not drive into Pay 'n' Spray bay.
          ctl.throttle = -0.45;
          ctl.brake = 0;
          ctl.steer = clamp(-diff * 1.0, -1, 1);
          if (isPointInBodyShopBay(car.x, car.y, 12)) ctl.throttle = -0.85;
        } else if (unit.reverseT > 0) {
          ctl.throttle = -0.6; ctl.brake = 0; ctl.steer = clamp(-diff * 1.2, -1, 1);
        } else if (playerOnFoot) {
          // On foot: hold position/blockade near player, do not ram. (Tank can still shoot from update loop.)
          ctl.steer = clamp(diff * 1.1, -1, 1);
          if (d > 200) {
            ctl.throttle = Math.abs(diff) > 1.8 ? 0.25 : 0.55;
            ctl.brake = 0;
          } else if (d > 140) {
            ctl.throttle = 0.2;
            ctl.brake = sp > 90 ? 0.35 : 0;
          } else {
            ctl.throttle = 0;
            ctl.brake = 1;
          }
        } else {
          ctl.throttle = Math.abs(diff) > 1.8 ? 0.35 : 0.72;
          ctl.brake = (Math.abs(diff) > 2.0 && d < 260) ? 0.5 : 0;
          ctl.steer = clamp(diff * 1.25, -1, 1);
          if (d < 120) ctl.throttle = 0.85;
          if (sp > 210) { ctl.throttle = 0; ctl.brake = 0.15; }
        }
        ctl.handbrake = false;
        unit.lx = car.x; unit.ly = car.y;
      }
    };
  }

  function spawnTank(pp) {
    if (!NC.Vehicles || !NC.Vehicles.spawn) return null;
    if (Police.carUnits.some(u => u.isTank && u.car && !u.car.dead)) return null;
    // Try a few candidate points; vehicle spawn can fail if placement is blocked.
    for (let attempt = 0; attempt < 4; attempt++) {
      const p = carSpawnPoint(pp.x, pp.y);
      const angle = Math.atan2(pp.y - p.y, pp.x - p.x);
      const unit = { car: null, deployed: true, reverseT: 0, stuckT: 0, lx: p.x, ly: p.y, isTank: true, fireT: 1.2 + Math.random() * 0.6 };
      let car = null;
      try {
        car = NC.Vehicles.spawn({
          x: p.x, y: p.y, angle, kind: 'swat',
          owner: 'police', driver: 'police',
          name: 'VCPD Tank', value: 140,
          hp: 420, maxHp: 420,
          color: '#2a3328',
          tags: ['police', 'tank'],
          ai: makeTankAI(unit)
        });
      } catch (e) { car = null; }
      if (!car) continue;
      car.name = 'VCPD Tank';
      car.hp = 420; car.maxHp = 420;
      car.color = '#2a3328';
      car.isTank = true;
      const _baseDamage = car.damage;
      car.damage = function (n) {
        const wasDead = car.dead;
        const hpNow = (typeof _baseDamage === 'function') ? _baseDamage.call(car, n) : (car.hp = Math.max(0, (+car.hp || 0) - (+n || 0)));
        if (!wasDead && car.dead && !car._bigBoomDone) {
          car._bigBoomDone = true;
          explosionFX(car.x, car.y, true);
          explosionDamage(car.x, car.y, 220, 85, 'explosion', car);
        }
        return hpNow;
      };
      unit.car = car;
      Police.carUnits.push(unit);
      return unit;
    }
    return null;
  }

  function spawnCopCar(pp) {
    if (!NC.Vehicles || !NC.Vehicles.spawn) return null;
    const stars = Police.getStars();
    const p = carSpawnPoint(pp.x, pp.y);
    const hasSwat = Police.carUnits.some(u => u.car && u.car.kind === 'swat' && !u.isTank);
    let kind = 'police';
    if (stars >= 4 && !hasSwat && Police.carUnits.length >= 1) kind = 'swat';
    else if (stars >= 6 && Police.carUnits.length >= 3 && Math.random() < 0.5) kind = 'swat';
    const angle = Math.atan2(pp.y - p.y, pp.x - p.x);
    const unit = { car: null, deployed: false, reverseT: 0, stuckT: 0, lx: p.x, ly: p.y, isTank: false };
    let car = null;
    try {
      car = NC.Vehicles.spawn({
        x: p.x, y: p.y, angle, kind,
        owner: 'police', driver: 'police',
        tags: ['police'],
        ai: makeCarAI(unit)
      });
    } catch (e) { car = null; }
    if (!car) return null;
    unit.car = car;
    Police.carUnits.push(unit);
    return unit;
  }
  function removeCarUnit(unit) {
    if (!unit) return;
    const i = Police.carUnits.indexOf(unit);
    if (i >= 0) Police.carUnits.splice(i, 1);
    if (unit.car && NC.Vehicles && NC.Vehicles.remove) {
      try { NC.Vehicles.remove(unit.car); } catch (e) { /* guarded */ }
    }
  }

  function spawnFinalAssaultWave(pp) {
    if (Police._finalSpawned) return;
    Police._finalSpawned = true;
    const p = pp || playerPos() || { x: (NC.CFG && NC.CFG.PLAYER_START && NC.CFG.PLAYER_START.x) || 320, y: (NC.CFG && NC.CFG.PLAYER_START && NC.CFG.PLAYER_START.y) || 716 };
    // Limited, no-respawn force: moderately hard, winnable with good weapons/armor.
    // Total: 4 foot cops + 2 cop cars + 1 tank + 1 heli = 8 targets.
    for (let i = 0; i < 4; i++) spawnFoot(p);
    spawnCopCar(p);
    spawnCopCar(p);
    // Ensure the tank actually appears (retry once with slight position jitter fallback).
    let tank = spawnTank(p);
    if (!tank) {
      const p2 = { x: p.x + 120, y: p.y - 80 };
      tank = spawnTank(p2);
    }
    Police.heliDownT = 0;
    ensureHeli(p);
  }

  function syncHeliTarget(heli) {
    if (!heli || !heli.target) return;
    heli.target.x = heli.x; heli.target.y = heli.y;
    heli.target.r = 30; heli.target.team = 'police'; heli.target.alive = heli.alive !== false;
  }
  function registerHeliTarget(heli) {
    if (!heli) return;
    if (!heli.target) {
      heli.target = {
        x: heli.x, y: heli.y, r: 30, team: 'police', alive: true, heli: heli,
        onHit: function (dmg) { damageHeli(dmg); }
      };
    }
    syncHeliTarget(heli);
    if (NC.Combat && NC.Combat.addTarget) { try { NC.Combat.addTarget(heli.target); } catch (e) { /* guarded */ } }
  }
  function unregisterHeliTarget(heli) {
    if (!heli || !heli.target) return;
    heli.target.alive = false;
    if (NC.Combat && NC.Combat.removeTarget) { try { NC.Combat.removeTarget(heli.target); } catch (e) { /* guarded */ } }
  }
  function damageHeli(dmg) {
    const heli = Police.heli;
    if (!heli || heli.alive === false) return;
    const n = +dmg || 0;
    if (!(n > 0)) return;
    heli.hp -= n;
    heli.flashT = 0.12;
    if (heli.hp <= 0) killHeli();
  }
  function killHeli() {
    const heli = Police.heli;
    if (!heli || heli.alive === false) return;
    heli.alive = false; heli.hp = 0;
    unregisterHeliTarget(heli);
    explosionFX(heli.x, heli.y, true);
    explosionDamage(heli.x, heli.y, 190, 70, 'explosion', null);
    if (NC.Events) NC.Events.emit('police:heliDown', { x: heli.x, y: heli.y });
    Police.heli = null;
    // In normal 6-star play, give a short breather before another heli can arrive.
    Police.heliDownT = Police.finalAssault ? 9999 : 12;
  }

  function ensureHeli(pp) {
    if (Police.heli) {
      if (!Police.heli.target) registerHeliTarget(Police.heli);
      else {
        syncHeliTarget(Police.heli);
        // Defensive: if target somehow got dropped from Combat (e.g. reset), re-register.
        if (NC.Combat && NC.Combat.targets && NC.Combat.targets.indexOf(Police.heli.target) < 0) {
          try { NC.Combat.addTarget(Police.heli.target); } catch (e) { /* guarded */ }
        }
      }
      return;
    }
    if ((Police.heliDownT || 0) > 0) return;
    const p = pp || playerPos();
    if (!p) return;
    // Spawn heli offscreen so it doesn't pop into view.
    let hx = p.x + 260, hy = p.y - 220, orbitA = 0;
    let best = null;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const x = p.x + Math.cos(a) * 260;
      const y = p.y + Math.sin(a) * 260;
      const off = !inCamera(x, y, 120);
      const cand = { x: x, y: y, a: a, score: off ? 0 : 1, d: 260 };
      best = betterSpawnCandidate(best, cand);
      if (best && best.score === 0) break;
    }
    if (best) { hx = best.x; hy = best.y; orbitA = best.a || 0; }
    Police.heli = {
      x: hx, y: hy, angle: orbitA + Math.PI / 2,
      orbitA: orbitA, orbitR: 220, fireT: 1.4, burst: 0, burstT: 0, flashT: 0, rot: 0,
      hp: 180, maxHp: 180, alive: true, target: null
    };
    registerHeliTarget(Police.heli);
  }

  function clearUnits(reason) {
    // foot cops silently despawn (no copDown spam), unregister combat targets
    for (const c of Police.cops.slice()) removeCop(c);
    Police.cops.length = 0;
    for (const u of Police.carUnits.slice()) removeCarUnit(u);
    Police.carUnits.length = 0;
    if (Police.heli) { unregisterHeliTarget(Police.heli); Police.heli = null; }
  }

  function pruneSurplus(pp) {
    const stars = Police.getStars();
    const cap = CAPS[stars] || CAPS[0];
    if (!pp) { if (stars === 0) clearUnits('prune'); return; }
    // heli only at 6 stars
    if (Police.heli && stars < 6) { unregisterHeliTarget(Police.heli); Police.heli = null; }
    // foot: keep nearest to player
    if (Police.cops.length > cap.foot) {
      const sorted = Police.cops.slice().sort((a, b) => dist(b.x, b.y, pp.x, pp.y) - dist(a.x, a.y, pp.x, pp.y));
      const excess = sorted.slice(0, Police.cops.length - cap.foot);
      for (const c of excess) removeCop(c);
    }
    // remove tanks if not 6 stars
    if (stars < 6) {
      for (const u of Police.carUnits.slice()) if (u.isTank) removeCarUnit(u);
    }
    // cars: remove farthest first (keep tank at 6 stars if possible)
    const maxCars = cap.cars + ((stars >= 6 && Police.carUnits.some(u => u.isTank && u.car && !u.car.dead)) ? 1 : 0);
    if (Police.carUnits.length > maxCars) {
      const sorted = Police.carUnits.slice().sort((a, b) => {
        if (a.isTank !== b.isTank) return a.isTank ? 1 : -1; // prefer removing non-tank
        const da = a.car ? dist(a.car.x, a.car.y, pp.x, pp.y) : 0;
        const db = b.car ? dist(b.car.x, b.car.y, pp.x, pp.y) : 0;
        return db - da;
      });
      const excess = sorted.slice(0, Police.carUnits.length - maxCars);
      for (const u of excess) removeCarUnit(u);
    }
  }

  // ---------------------------------------------------------- shooting
  function shoot(fromX, fromY, tx, ty, opts) {
    opts = opts || {};
    if (!NC.Combat || !NC.Combat.addBullet) return;
    // Never shoot into the Pay 'n' Spray bay (protected no-cop zone).
    if (isPointInBodyShopBay(tx, ty, 10)) return;
    const pp = playerPos();
    if (pp && playerInBodyShop(pp)) return; // extra safety: no shots while player is protected inside Pay 'n' Spray
    const speed = opts.speed || 540;
    let a = Math.atan2(ty - fromY, tx - fromX);
    // forgiving inaccuracy: grows with distance
    const d = dist(fromX, fromY, tx, ty);
    const spread = (opts.spread != null ? opts.spread : 0.045 + Math.min(0.11, d / 3600)) * (Math.random() * 2 - 1);
    a += spread;
    try {
      NC.Combat.addBullet({
        x: fromX + Math.cos(a) * 14, y: fromY + Math.sin(a) * 14,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        damage: opts.damage != null ? opts.damage : 6,
        team: 'police', owner: opts.owner || 'cop',
        color: opts.color || '#ffd166', life: opts.life != null ? +opts.life : 1.2, radius: opts.radius != null ? +opts.radius : 2.5,
        aoeRadius: opts.aoeRadius != null ? +opts.aoeRadius : 0,
        aoeDamage: opts.aoeDamage != null ? +opts.aoeDamage : null,
        aoeColor: opts.aoeColor || null
      });
    } catch (e) { /* guarded */ }
    sfx(opts.sfx || 'police_shot');
  }

  // ---------------------------------------------------------- lifecycle
  Police.init = function () {
    if (Police._initDone) return;
    Police._initDone = true;
    if (NC.Events && NC.Events.on) {
      NC.Events.on('gunshot', function (d) { onGunshot(d || {}); });
      NC.Events.on('car:exploded', function (d) { onCarExploded(d || {}); });
      // crime:civilianKilled intentionally NOT handled here: Civilians already addHeat directly.
    }
  };

  function onCarExploded(d) {
    const x = +d.x || (d.car && +d.car.x) || 0;
    const y = +d.y || (d.car && +d.car.y) || 0;
    // Defensive: cops caught in any explosion take damage (including chain reactions)
    for (const c of Police.cops.slice()) {
      if (!c || c.alive === false) continue;
      const dd = dist(x, y, c.x, c.y);
      if (dd <= 120) damageCop(c, Math.max(6, Math.round(42 * (1 - dd / 120))));
    }
    // Defensive: if a police tank exploded, ensure big feel
    if (d.car && d.car.isTank && !d.car._bigBoomDone) {
      d.car._bigBoomDone = true;
      explosionFX(x, y, true);
      explosionDamage(x, y, 200, 75, 'explosion', d.car);
    }
  }

  function onGunshot(d) {
    // track player's last shot for the bust rule
    if (d.team === 'player') Police._lastPlayerShotT = now();
    if (d.team !== 'player') return;
    if (now() - Police._lastShotHeatT < 1.5) return;
    const pp = playerPos();
    if (!pp) return;
    let heard = false;
    for (const c of Police.cops) {
      if (dist(c.x, c.y, d.x != null ? d.x : pp.x, d.y != null ? d.y : pp.y) <= 480 && los(c.x, c.y, pp.x, pp.y)) { heard = true; break; }
    }
    if (!heard) for (const u of Police.carUnits) {
      if (u.car && dist(u.car.x, u.car.y, pp.x, pp.y) <= 480 && los(u.car.x, u.car.y, pp.x, pp.y)) { heard = true; break; }
    }
    if (heard) { Police._lastShotHeatT = now(); Police.addHeat(0.5, 'Shots fired'); }
  }

  Police.reset = function () {
    const prev = Police.heat;
    Police.heat = 0;
    Police.hiddenT = 0; Police.hidden = false; Police.decay = 0;
    Police.spawnT = 0; Police.bustT = 0; Police.bustedCalled = false;
    Police.finalAssault = false; Police._finalSpawned = false; Police.heliDownT = 0;
    Police._lastPlayerShotT = -99; Police._lastShotHeatT = -99;
    clearUnits('reset');
    if (prev > 0) emitCleared();
  };

  // ---------------------------------------------------------- update
  Police.update = function (dt) {
    dt = Math.min(Math.max(+dt || 0, 0), 0.1);
    Police._now += dt;
    Police._t += dt;
    if (Police.heliDownT > 0 && !Police.finalAssault) Police.heliDownT = Math.max(0, Police.heliDownT - dt);
    const pp = playerPos();

    if (Police.finalAssault) {
      Police.heat = 6;
      Police.hidden = false; Police.hiddenT = 0; Police.decay = 0;
      if (!Police._finalSpawned && pp) spawnFinalAssaultWave(pp);
    }

    // Prune dead / exploded cop cars (Vehicles may have removed them itself).
    for (let i = Police.carUnits.length - 1; i >= 0; i--) {
      const u = Police.carUnits[i];
      if (!u.car || u.car.dead === true) Police.carUnits.splice(i, 1);
    }

    if (Police.heat <= 0 && !Police.finalAssault) {
      Police.hiddenT = 0; Police.hidden = false; Police.decay = 0; Police.bustT = 0;
      if (Police.cops.length || Police.carUnits.length || Police.heli) clearUnits('heat0');
      return;
    }
    if (!pp) return; // no player to chase; heat persists

    const stars = Police.getStars();
    const cap = CAPS[stars];
    const alive = playerAlive();
    const protectedByBodyShop = !!(pp && playerInBodyShop(pp));
    const targetable = alive && !protectedByBodyShop;
    const vel = playerVel(pp);
    const playerCars = [];
    if (pp.inCar && pp.car && !pp.car.dead) playerCars.push(pp.car);
    if (NC.Vehicles && NC.Vehicles.list) {
      for (let vi = 0; vi < NC.Vehicles.list.length; vi++) {
        const v = NC.Vehicles.list[vi];
        if (v && !v.dead && v.driver === 'player' && playerCars.indexOf(v) < 0) playerCars.push(v);
      }
    }

    // ---- spawning (one unit per cadence tick; cars before extra foot at >=2 when car slot open)
    if (!Police.finalAssault) {
      Police.spawnT -= dt;
      const spawnInterval = [0, 0.9, 1.1, 1.2, 1.3, 1.4, 1.5][stars] || 1.1;
      if (Police.spawnT <= 0 && alive) {
        // Allow initial response, but don't keep flooding the map while player is actively evading.
        const activelyEvading = Police.hidden && Police.hiddenT > 1.0;
        const canSpawn = !activelyEvading;
        if (canSpawn) {
          let spawned = false;
          const footAlive = Police.cops.filter(c => c.alive !== false).length;
          const hasTank = Police.carUnits.some(u => u.isTank && u.car && !u.car.dead);
          // At 6★ allow 1 tank + cap.cars cop cars (tank gets an extra slot, not a replacement).
          const maxCarSlots = cap.cars + ((stars >= 6 && hasTank) ? 1 : 0);
          if (stars >= 6 && !hasTank && Police.carUnits.length < cap.cars + 1) {
            spawned = !!spawnTank(pp);
          }
          if (!spawned && stars >= 2 && Police.carUnits.length < maxCarSlots && (footAlive >= Math.min(2, cap.foot) || Police.carUnits.length === 0 && footAlive >= 1)) {
            spawned = !!spawnCopCar(pp);
          }
          if (!spawned && footAlive < cap.foot) { spawnFoot(pp); spawned = true; }
          else if (!spawned && Police.carUnits.length < cap.cars) spawned = !!spawnCopCar(pp);
          if (spawned) Police.spawnT = spawnInterval;
          else Police.spawnT = 0.5; // Vehicles missing etc: retry soon, don't spin
        } else {
          Police.spawnT = 0.6; // check again soon, but don't flood while hidden
        }
      }
    }

    if (!Police.finalAssault) {
      pruneSurplus(pp);
      const activelyEvading = Police.hidden && Police.hiddenT > 1.0;
      if (stars >= 6) {
        if (!activelyEvading) ensureHeli(pp);
      } else if (Police.heli) {
        unregisterHeliTarget(Police.heli); Police.heli = null;
      }
    } else {
      // Final assault: no respawn/prune, but keep heli target synced if present
      if (Police.heli && Police.heli.alive !== false) syncHeliTarget(Police.heli);
    }

    // ---- foot cops
    let seen = false;
    const canShootTier = stars >= 2; // 1★: chase & bust only. 2★+: cops shoot to damage/kill.
    for (let i = Police.cops.length - 1; i >= 0; i--) {
      const c = Police.cops[i];
      if (c.alive === false) { Police.cops.splice(i, 1); continue; }
      const d = dist(c.x, c.y, pp.x, pp.y);
      if (c.flashT > 0) c.flashT -= dt;

      // car-vs-cop collision: player-driven cars damage/kill foot cops on impact
      if (playerCars.length) {
        for (let ci = 0; ci < playerCars.length; ci++) {
          const car = playerCars[ci];
          const spd = Math.abs(+car.speed || 0);
          if (spd < 70) continue;
          const cr = Math.max((+car.w || 40), (+car.h || 20)) * 0.32;
          const rr = (c.r || 13) + cr;
          const dx = c.x - car.x;
          const dy = c.y - car.y;
          if (dx * dx + dy * dy <= rr * rr) {
            damageCop(c, clamp(spd * 0.28, 10, 120));
            if (c.alive === false) break;
            const dd = Math.hypot(dx, dy) || 1;
            c.x += (dx / dd) * 18;
            c.y += (dy / dd) * 18;
            const rp = resolve(c.x, c.y, 11);
            c.x = rp.x; c.y = rp.y;
            sfx('hit');
            break;
          }
        }
        if (!c.alive) continue;
      }

      // despawn if hopelessly far (spawner will refill near player)
      if (!Police.finalAssault && d > 1000) { removeCop(c); continue; }

      // movement
      let mx = 0, my = 0;
      // 1★ cops close in tight to arrest; 2★+ keep some standoff while shooting.
      const desired = stars <= 1 ? 20 : 155;
      if (targetable) {
        if (d > desired + 24) {
          const tx = pp.x + vel.x * 0.22, ty = pp.y + vel.y * 0.22;
          const a = Math.atan2(ty - c.y, tx - c.x);
          mx = Math.cos(a); my = Math.sin(a);
        } else if (d < desired - 55 && stars > 1) {
          const a = Math.atan2(pp.y - c.y, pp.x - c.x);
          mx = -Math.cos(a) * 0.45; my = -Math.sin(a) * 0.45;
        } else {
          if (stars <= 1 && !pp.inCar) {
            // 1★: keep pressing in for a bust instead of orbiting/strafing.
            const a = Math.atan2(pp.y - c.y, pp.x - c.x);
            mx = Math.cos(a) * 0.9; my = Math.sin(a) * 0.9;
          } else {
            // strafe slightly to avoid stacking / look alive
            const a = Math.atan2(pp.y - c.y, pp.x - c.x) + Math.PI / 2;
            mx = Math.cos(a) * 0.22 * (c.swat ? 1 : (i % 2 ? 1 : -1));
            my = Math.sin(a) * 0.22 * (c.swat ? 1 : (i % 2 ? 1 : -1));
            if (pp.inCar) { mx = 0; my = 0; } // don't strafe-cycle while target is a car
          }
        }
        // separation from other cops
        for (const o of Police.cops) {
          if (o === c) continue;
          const sx = c.x - o.x, sy = c.y - o.y, sd = Math.hypot(sx, sy);
          if (sd > 0.1 && sd < 34) { mx += (sx / sd) * 0.7; my += (sy / sd) * 0.7; }
        }
      }
      const ml = Math.hypot(mx, my);
      c.moving = ml > 0.05 && targetable;

      // Stamina/fatigue: cops can sprint in short bursts, then must recover (like the player).
      // This prevents endless sprinting and keeps foot cops from feeling unrealistically relentless.
      const closing = c.moving && d > (desired + 10);
      const wantsSprint = closing && (!pp.inCar || d < 220); // don't waste stamina chasing a car they can't catch
      const maxStamina = (+c.maxStamina > 0) ? +c.maxStamina : 100;
      if (c.stamina == null) c.stamina = maxStamina;
      if (c.exhausted && c.stamina >= maxStamina * 0.35) c.exhausted = false;
      const canSprint = wantsSprint && !c.exhausted && c.stamina > 0;
      c.sprinting = !!canSprint;
      if (c.sprinting) {
        c.stamina = Math.max(0, c.stamina - dt * 24);
        if (c.stamina <= 0) { c.stamina = 0; c.exhausted = true; c.sprinting = false; }
      } else {
        // Recover faster when standing still, slower while jogging.
        const regen = c.moving ? 14 : 26;
        c.stamina = Math.min(maxStamina, c.stamina + dt * regen);
      }
      const walkSpeed = (+c.walkSpeed > 0) ? +c.walkSpeed : (c.swat ? 120 : 112);
      const sprintSpeed = (+c.sprintSpeed > 0) ? +c.sprintSpeed : (c.swat ? 195 : 185);
      const exhaustedSpeed = (+c.exhaustedSpeed > 0) ? +c.exhaustedSpeed : (c.swat ? 95 : 88);
      c.speed = c.exhausted ? exhaustedSpeed : (c.sprinting ? sprintSpeed : walkSpeed);
      // Hard cap: foot cops are NEVER as fast as cars (and should not keep up with a driving player).
      const footCap = (c.swat ? 200 : 190);
      if (c.speed > footCap) c.speed = footCap;

      if (c.moving) {
        const vx = (mx / (ml || 1)) * c.speed * Math.min(1, ml);
        const vy = (my / (ml || 1)) * c.speed * Math.min(1, ml);
        const r = resolve(c.x + vx * dt, c.y + vy * dt, 11);
        const cr = resolveCopVsCars(r.x, r.y, 11);
        // If car push moved the cop, re-apply world resolve so we don't end up inside solids.
        if (cr.x !== r.x || cr.y !== r.y) {
          const rr = resolve(cr.x, cr.y, 11);
          c.x = rr.x; c.y = rr.y;
        } else {
          c.x = r.x; c.y = r.y;
        }
      } else {
        // Even when stationary, keep cops from being overlapped by cars driving into them.
        const cr = resolveCopVsCars(c.x, c.y, 11);
        if (cr.x !== c.x || cr.y !== c.y) {
          const rr = resolve(cr.x, cr.y, 11);
          c.x = rr.x; c.y = rr.y;
        }
      }
      // Defensive: never let foot cops enter the Pay 'n' Spray bay (always a no-cop zone).
      const pb = pushOutOfBodyShopBay(c.x, c.y, 11);
      if (pb.pushed) {
        const rr = resolve(pb.x, pb.y, 11);
        const cr2 = resolveCopVsCars(rr.x, rr.y, 11);
        if (cr2.x !== rr.x || cr2.y !== rr.y) { const rr2 = resolve(cr2.x, cr2.y, 11); c.x = rr2.x; c.y = rr2.y; }
        else { c.x = rr.x; c.y = rr.y; }
      }
      // face player (aim) only when player is a valid target
      if (targetable) {
        const aimA = Math.atan2(pp.y - c.y, pp.x - c.x);
        c.aim = aimA;
        c.angle = U ? U.angleLerp(c.angle || 0, aimA, Math.min(1, dt * 10)) : aimA;
      }

      const hasLos = targetable && d <= 450 && los(c.x, c.y, pp.x, pp.y);
      if (hasLos) seen = true;

      // shooting (2★+ only; 1★ cops do not shoot, they arrest)
      c.fireT -= dt;
      if (canShootTier && targetable && c.fireT <= 0 && d <= 360 && los(c.x, c.y, pp.x, pp.y)) {
        const txp = pp.x + vel.x * 0.18, typ = pp.y + vel.y * 0.18;
        shoot(c.x, c.y, txp, typ, {
          damage: c.swat ? (6 + Math.random() * 2) : (5 + Math.random() * 2),
          speed: c.swat ? 580 : 540, owner: 'cop'
        });
        c.flashT = 0.07;
        c.fireT = (c.swat ? 0.75 : 0.9) + Math.random() * 0.5; // ~0.75–1.2s cadence band
      } else if (c.fireT <= 0) c.fireT = 0.25;

      // keep Combat target in sync (same object; x/y mutated above)
      c.x = c.x; c.y = c.y;
    }

    // ---- cop cars: deploy + far despawn (driving itself is via ai.update, called by Vehicles)
    for (let i = Police.carUnits.length - 1; i >= 0; i--) {
      const u = Police.carUnits[i];
      if (!u.car) { Police.carUnits.splice(i, 1); continue; }
      const car = u.car;
      // Defensive: cop cars/tanks must never enter/sit inside the Pay 'n' Spray bay (always a no-cop zone).
      const pbCar = pushOutOfBodyShopBay(car.x, car.y, 28);
      if (pbCar.pushed) {
        car.x = pbCar.x; car.y = pbCar.y;
        if (typeof car.speed === 'number') car.speed *= -0.25;
      }
      const d = dist(car.x, car.y, pp.x, pp.y);
      if (!Police.finalAssault && d > 1100) { removeCarUnit(u); continue; }
      if (targetable && d <= 460 && los(car.x, car.y, pp.x, pp.y)) seen = true;

      if (u.isTank) {
        // Tank: strong cannon + heavy ram pressure
        u.fireT = (u.fireT || 0) - dt;
        if (targetable && u.fireT <= 0 && d <= 520 && los(car.x, car.y, pp.x, pp.y)) {
          const txp = pp.x + vel.x * 0.22, typ = pp.y + vel.y * 0.22;
          // Explosive shell: AOE hits multiple peds/cops in radius but only one vehicle/car.
          shoot(car.x, car.y, txp, typ, {
            damage: 22, speed: 420, owner: 'tank', spread: 0.03, color: '#ffb347',
            life: 1.6, radius: 5,
            aoeRadius: 100, aoeDamage: 18, aoeColor: '#ff9a3a',
            sfx: 'explosion'
          });
          u.fireT = 1.6 + Math.random() * 0.8;
        } else if (u.fireT <= 0) u.fireT = 0.3;
        // Ram damage: only when player is in a car (police vehicles should not ram on-foot player).
        const spd = Math.abs(+car.speed || 0);
        if (targetable && pp.inCar && d < 58 && spd > 40) {
          if (pp.car && !pp.car.dead && pp.car.damage) {
            try { pp.car.damage(1.2); } catch (e) { /* guarded */ }
          } else {
            const P = NC.Player;
            if (P && P.takeDamage) { try { P.takeDamage(2, 'car'); } catch (e) { /* guarded */ } }
          }
        }
        continue;
      }

      // Deploy cops when close. When player is on foot, deploy a bit earlier so the car can blockade while cops hunt.
      const deployDist = (!pp.inCar) ? 260 : 190;
      if (!u.deployed && targetable && d < deployDist && !Police.finalAssault) {
        u.deployed = true;
        const n = car.kind === 'swat' ? 2 : (Math.random() < 0.5 ? 1 : 2);
        const ca = +car.angle || 0;
        for (let k = 0; k < n; k++) {
          const side = k === 0 ? 1 : -1;
          const sx = car.x + Math.cos(ca + side * Math.PI / 2) * 34;
          const sy = car.y + Math.sin(ca + side * Math.PI / 2) * 34;
          const cop = spawnFootAt(sx, sy, car.kind === 'swat');
          cop.angle = Math.atan2(pp.y - cop.y, pp.x - cop.x); cop.aim = cop.angle;
          cop.fireT = 0.8 + Math.random() * 0.5;
        }
      }
    }

    // ---- helicopter
    const heli = Police.heli;
    if (heli && heli.alive !== false) {
      heli.orbitA += dt * (175 / Math.max(120, heli.orbitR || 220));
      heli.orbitR = 220 + Math.sin(Police._t * 0.35) * 40; // 180..260
      const desiredX = pp.x + Math.cos(heli.orbitA) * heli.orbitR;
      const desiredY = pp.y + Math.sin(heli.orbitA) * heli.orbitR;
      // Smooth movement toward orbit point (prevents teleport/jitter on player jumps/collisions).
      const hdx = desiredX - heli.x;
      const hdy = desiredY - heli.y;
      const hDist = Math.hypot(hdx, hdy);
      if (!isFinite(hDist) || hDist > 2400) {
        // Spawn/recovery only: snap if wildly out of range.
        heli.x = desiredX; heli.y = desiredY;
      } else {
        const maxStep = 520 * dt; // glide, never teleport
        const step = hDist <= maxStep ? 1 : (maxStep / (hDist || 1));
        heli.x += hdx * step;
        heli.y += hdy * step;
        // Helicopter flies over buildings; no world-solid resolve (that caused jitter/snaps).
      }
      heli.angle = heli.orbitA + Math.PI / 2;
      heli.rot += dt * 22;
      if (heli.flashT > 0) heli.flashT -= dt;
      if (!heli.target) registerHeliTarget(heli);
      else {
        syncHeliTarget(heli);
        // Defensive: if Combat was reset, re-register so heli stays killable.
        if (NC.Combat && NC.Combat.targets && NC.Combat.targets.indexOf(heli.target) < 0) {
          try { NC.Combat.addTarget(heli.target); } catch (e) { /* guarded */ }
        }
      }
      const hd = dist(heli.x, heli.y, pp.x, pp.y);
      const hLos = targetable && hd <= 480 && los(heli.x, heli.y, pp.x, pp.y);
      if (hLos) seen = true;
      if (targetable && hLos) {
        if (heli.burst > 0) {
          heli.burstT -= dt;
          if (heli.burstT <= 0) {
            shoot(heli.x, heli.y, pp.x + vel.x * 0.15, pp.y + vel.y * 0.15, { damage: 5, speed: 620, owner: 'heli', spread: 0.07 });
            heli.flashT = 0.06; heli.burst--; heli.burstT = 0.13;
            if (heli.burst <= 0) heli.fireT = 1.4 + Math.random() * 0.8;
          }
        } else {
          heli.fireT -= dt;
          if (heli.fireT <= 0) { heli.burst = 3; heli.burstT = 0; }
        }
      } else { heli.burst = 0; }
    }

    // ---- evasion / decay
    if (Police.finalAssault) {
      Police.hidden = false; Police.hiddenT = 0; Police.decay = 0;
    } else {
      const unitsPresent = Police.cops.length > 0 || Police.carUnits.length > 0 || !!Police.heli;
      // While inside/protected by Pay 'n' Spray, stars must NOT cool down.
      // They remain until the car is repainted (interactions clears heat) or normal play resumes.
      if (seen || !alive || protectedByBodyShop) {
        Police.hidden = false; Police.hiddenT = 0;
        if (protectedByBodyShop) Police.decay = 0;
      } else {
        // Unseen by any cop/car/heli: cool down over time (even if responders haven't spawned yet,
        // spawn is triggered above on a short timer so initial response still happens).
        Police.hidden = true;
        Police.hiddenT += dt;

        // While evading, gradually despawn distant unseen units so the small map doesn't stay flooded.
        if (unitsPresent && Police.hiddenT > 1.5) {
          for (let i = Police.cops.length - 1; i >= 0; i--) {
            const c = Police.cops[i];
            if (!c || c.alive === false) continue;
            const d = dist(c.x, c.y, pp.x, pp.y);
            if (d > 520 && !los(c.x, c.y, pp.x, pp.y)) { removeCop(c); }
          }
          for (let i = Police.carUnits.length - 1; i >= 0; i--) {
            const u = Police.carUnits[i];
            const car = u && u.car;
            if (!car || car.dead) { Police.carUnits.splice(i, 1); continue; }
            const d = dist(car.x, car.y, pp.x, pp.y);
            // Keep one nearby car a bit longer, but cull far unseen ones.
            if (d > 620 && !los(car.x, car.y, pp.x, pp.y)) removeCarUnit(u);
          }
          if (Police.heli && Police.heli.alive !== false) {
            const hd = dist(Police.heli.x, Police.heli.y, pp.x, pp.y);
            if (hd > 900 && !los(Police.heli.x, Police.heli.y, pp.x, pp.y)) {
              unregisterHeliTarget(Police.heli); Police.heli = null;
            }
          }
        }

        const req = cap.hidden || 6;
        if (Police.hiddenT >= req) {
          Police.hiddenT = 0;
          const prevHeat = Police.heat;
          Police.heat = clamp(Police.heat - 1, 0, 6);
          if (Police.heat < prevHeat) {
            if (Police.heat <= 0) {
              Police.heat = 0;
              Police.decay = 0;
              emitCleared();
              clearUnits('evaded');
              Police.bustT = 0; Police.bustedCalled = false;
              return;
            }
            emitHeat('Heat cooling');
            pruneSurplus(pp);
          }
        }
      }
      Police.decay = Police.getState().decay;
    }

    // ---- busted (cop must be close AND have line of sight / awareness)
    // Foot bust: close range, short hold. In-car bust: only when the car is slowed/stopped
    // and a cop is right up on it, so driving away is a real escape (no bust while speeding past).
    let busting = false;
    const carSpeed = (pp.inCar && pp.car) ? Math.abs(+pp.car.speed || 0) : 0;
    const carSlowEnough = !pp.inCar || carSpeed < 70;
    const bustReq = pp.inCar ? 1.6 : 1.4;
    const bustDist = pp.inCar ? 52 : 42;
    if (!Police.finalAssault && targetable && Police.heat > 0 && (now() - Police._lastPlayerShotT) > 1.8 && carSlowEnough) {
      for (const c of Police.cops) {
        if (c.alive !== false && dist(c.x, c.y, pp.x, pp.y) < bustDist && los(c.x, c.y, pp.x, pp.y)) { busting = true; break; }
      }
    }
    if (busting) {
      Police.bustT += dt;
      if (Police.bustT >= bustReq && !Police.bustedCalled) {
        Police.bustedCalled = true;
        sfx('bust');
        if (NC.Game && NC.Game.playerDown) { try { NC.Game.playerDown('busted'); } catch (e) { /* guarded */ } }
      }
    } else {
      Police.bustT = 0; Police.bustedCalled = false;
    }
  };

  // ---------------------------------------------------------- draw
  Police.draw = function (ctx, cam, t) {
    if (!ctx) return;
    const C = NC.CFG;
    const pp = playerPos();
    ctx.save();

    // helicopter (under foot cops: shadow + searchlight on ground, then body)
    const heli = Police.heli;
    if (heli) {
      const hx = heli.x, hy = heli.y;
      // shadow offset opposite the "altitude" light
      ctx.save();
      ctx.translate(hx + 26, hy + 34);
      ctx.rotate(heli.angle || 0);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(0, 0, 30, 13, 0, 0, TAU); ctx.fill();
      ctx.restore();

      // searchlight cone toward player
      if (pp) {
        ctx.save();
        const grad = ctx.createRadialGradient(hx, hy, 10, pp.x, pp.y, 190);
        grad.addColorStop(0, 'rgba(255,240,190,0.34)');
        grad.addColorStop(1, 'rgba(255,240,190,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        const a = Math.atan2(pp.y - hy, pp.x - hx);
        ctx.lineTo(pp.x + Math.cos(a - 0.42) * 95, pp.y + Math.sin(a - 0.42) * 95);
        ctx.lineTo(pp.x + Math.cos(a + 0.42) * 95, pp.y + Math.sin(a + 0.42) * 95);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      // body
      ctx.save();
      ctx.translate(hx, hy); ctx.rotate(heli.angle || 0);
      ctx.fillStyle = '#11161f';
      ctx.strokeStyle = '#2b3b52'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, 30, 13, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1d2a3d';
      ctx.beginPath(); ctx.ellipse(-4, 0, 15, 8, 0, 0, TAU); ctx.fill(); // canopy
      ctx.fillStyle = '#0c1119';
      ctx.fillRect(-46, -3, 20, 6); // tail boom
      ctx.fillRect(-52, -9, 5, 18); // tail fin
      // POLICE stripe
      ctx.fillStyle = '#3b82f6'; ctx.fillRect(-14, -13, 28, 3); ctx.fillRect(-14, 10, 28, 3);
      // blinking beacon
      if (Math.sin((t || 0) * 9) > 0) { ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(6, 0, 3, 0, TAU); ctx.fill(); }
      ctx.restore();
      // rotor blur
      ctx.save();
      ctx.translate(hx, hy);
      ctx.strokeStyle = 'rgba(180,200,220,0.28)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, 0, 44, 12, heli.angle || 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(200,220,240,0.5)'; ctx.lineWidth = 2;
      const ra = heli.rot || 0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ra) * -42, Math.sin(ra) * -11); ctx.lineTo(Math.cos(ra) * 42, Math.sin(ra) * 11);
      ctx.stroke();
      ctx.restore();
      if (heli.flashT > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(255,209,102,0.9)';
        ctx.beginPath(); ctx.arc(hx + Math.cos(heli.angle || 0) * 26, hy + Math.sin(heli.angle || 0) * 26, 7, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    // foot cops
    for (const c of Police.cops) {
      if (c.alive === false) continue;
      if (NC.Util && NC.Util.inView && !NC.Util.inView(c.x, c.y, cam || NC.Camera, 90)) continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      // shadow
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(2, 4, 12, 8, 0, 0, TAU); ctx.fill();
      const bob = c.moving ? Math.sin((t || 0) * 14 + c.x * 0.15) * 1.2 : 0;
      ctx.translate(0, bob * 0.4);
      ctx.rotate(c.angle || 0);
      // body: navy uniform (swat darker w/ vest)
      ctx.fillStyle = c.swat ? '#141a26' : '#1b2c4d';
      ctx.strokeStyle = c.swat ? '#3a4a63' : '#34507e'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill(); ctx.stroke();
      if (c.swat) { ctx.fillStyle = '#26344a'; ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, TAU); ctx.fill(); }
      else { ctx.fillStyle = '#d9c9a8'; ctx.fillRect(-1, -8, 2, 16); } // shirt stripe hint
      // cap/helmet front
      ctx.fillStyle = c.swat ? '#0d1220' : '#0e1a30';
      ctx.beginPath(); ctx.arc(4.5, 0, 6, -Math.PI / 2.4, Math.PI / 2.4); ctx.lineTo(4.5, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c9a586';
      ctx.beginPath(); ctx.arc(5.5, 0, 3.2, 0, TAU); ctx.fill(); // face hint
      ctx.restore();

      // gun arm toward aim (world-angle, drawn unrotated)
      ctx.save();
      ctx.translate(c.x, c.y); ctx.rotate(c.aim || 0);
      ctx.strokeStyle = '#0a0d14'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(6, 5); ctx.lineTo(17, 6); ctx.stroke();
      ctx.strokeStyle = '#39415a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(14, 6); ctx.lineTo(20, 6); ctx.stroke();
      if (c.flashT > 0) {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.moveTo(22, 6); ctx.lineTo(30, 1.5); ctx.lineTo(28, 6); ctx.lineTo(30, 10.5); ctx.closePath(); ctx.fill();
      }
      ctx.restore();

      // HP bar when damaged
      if (c.maxHp && c.hp < c.maxHp) {
        const w = 26;
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(c.x - w / 2, c.y - 22, w, 4);
        ctx.fillStyle = c.swat ? '#93c5fd' : '#60a5fa';
        ctx.fillRect(c.x - w / 2 + 1, c.y - 21, (w - 2) * clamp(c.hp / c.maxHp, 0, 1), 2);
      }
    }

    // bust progress ring around player
    if (Police.bustT > 0.02 && pp) {
      const bustReqDraw = pp.inCar ? 2.8 : 1.4;
      const p = clamp(Police.bustT / bustReqDraw, 0, 1);
      ctx.save();
      ctx.strokeStyle = 'rgba(59,130,246,0.9)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(pp.x, pp.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * p); ctx.stroke();
      ctx.fillStyle = '#bfdbfe'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('BUSTING', pp.x, pp.y - 32);
      ctx.restore();
    }

    ctx.restore();
    void C;
  };

  // convenience for tests / debugging
  Police._caps = CAPS;
  Police._damageCop = damageCop;

  if (NC.Events && NC.Events.on) { /* listener registered in init(); also safe-register now if init never called */
    // Register once here as well would double-count gunshots; init() is the documented hook,
    // but main may not call init on every module. Guard: register here, and init() no-ops if done.
    Police.init();
  }
})();
