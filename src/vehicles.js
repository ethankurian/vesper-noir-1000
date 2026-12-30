/* VESPER NOIR: 1000 — Vehicles (NC.Vehicles). Contract §4.
 * Arcade top-down driving, combat targets, damage/explosions, per-kind art.
 * Classic script; everything on window.NC. No own RAF loop — main calls update/draw. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const CFG = NC.CFG || {};
  const U = NC.Util || { clamp: (v, a, b) => Math.max(a, Math.min(b, v)), dist: (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay) };

  const list = [];              // live array, also exposed as NC.Vehicles.list
  const particles = [];         // smoke / fire / sparks / skid puffs (bounded)
  const smokeTimers = new Map();   // car.id -> seconds until next smoke puff
  const collisionTimers = new Map(); // car.id -> seconds since last collision damage
  const playerHitTimers = new Map(); // car.id -> seconds since last on-foot player contact hit
  let nextId = 1;
  let initialized = false;

  const MAX_PARTICLES = 260;
  const clamp = U.clamp;

  const MILITARY_TYPES = {
    tank: { name: 'Vesper Tank', value: 0, w: 68, h: 40, maxSpeed: 190, accel: 170, hp: 1200, color: '#556b2f' },
    heli: { name: 'Blackhawk (Grounded)', value: 0, w: 62, h: 30, maxSpeed: 560, accel: 420, hp: 500, color: '#2f3a45' }
  };
  const MILITARY_SPAWNS = {
    tank: { x: 3200, y: 320, angle: Math.PI * 0.85 },
    heli: { x: 3050, y: 2250, angle: -Math.PI * 0.35 }
  };

  function carType(car) {
    const k = car && car.kind;
    return (CFG.CAR_TYPES && CFG.CAR_TYPES[k]) || MILITARY_TYPES[k] || (CFG.CAR_TYPES && CFG.CAR_TYPES.sedan) || { name: 'Car', value: 0, w: 44, h: 22, maxSpeed: 280, accel: 270, hp: 100, color: '#888888' };
  }
  function teamFor(car) {
    if (car.driver === 'player' || car.owner === 'player') return 'player';
    if (car.owner === 'police' || car.driver === 'police') return 'police';
    if (car.owner === 'enemy' || car.owner === 'story-enemy' || car.driver === 'enemy') return 'enemy';
    return 'civ';
  }

  function isPoliceVehicle(car) {
    if (!car) return false;
    if (car.owner === 'police' || car.driver === 'police') return true;
    if (car.isTank) return true;
    if (Array.isArray(car.tags) && car.tags.indexOf('police') >= 0) return true;
    return false;
  }

  function isPlayerDrivenCar(car) {
    const P = NC.Player;
    return !!(P && P.inCar === car);
  }

  function bodyShopBayRectForVehicles() {
    const I = NC.Interactions;
    if (I && typeof I._getBodyShopBayRect === 'function') {
      try { const r = I._getBodyShopBayRect(); if (r) return r; } catch (e) {}
    }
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

  function pushPoliceCarOutOfBodyShop(car) {
    if (!car || car.dead || car.removed) return false;
    if (!isPoliceVehicle(car)) return false;
    if (isPlayerDrivenCar(car)) return false; // player must be able to drive in
    const rect = bodyShopBayRectForVehicles();
    if (!rect) return false;
    const pad = 10;
    // Use car half-size to keep the whole vehicle out of the bay.
    const hw = ((+car.w) || 40) * 0.35;
    const hh = ((+car.h) || 20) * 0.35;
    const r = Math.max(hw, hh);
    const left = rect.x - r - pad, right = rect.x + rect.w + r + pad;
    const top = rect.y - r - pad, bottom = rect.y + rect.h + r + pad;
    const x = +car.x || 0, y = +car.y || 0;
    if (x < left || x > right || y < top || y > bottom) return false;
    const dLeft = x - left, dRight = right - x, dTop = y - top, dBottom = bottom - y;
    let min = dBottom, ox = x, oy = bottom;
    if (dLeft < min) { min = dLeft; ox = left; oy = y; }
    if (dRight < min) { min = dRight; ox = right; oy = y; }
    if (dTop < min) { min = dTop; ox = x; oy = top; }
    car.x = ox; car.y = oy;
    if (typeof car.speed === 'number') car.speed *= -0.25;
    return true;
  }
  function sfx(name) { try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx(name); } catch (e) { /* guarded */ } }
  function emit(type, detail) { try { if (NC.Events && NC.Events.emit) NC.Events.emit(type, detail); } catch (e) { /* guarded */ } }
  function shake(n) { try { if (NC.Camera && NC.Camera.addShake) NC.Camera.addShake(n); } catch (e) { /* guarded */ } }

  // ---- color helpers (cached) ----
  const shadeCache = new Map();
  function shade(hex, amt) {
    const key = hex + '|' + amt;
    if (shadeCache.has(key)) return shadeCache.get(key);
    let r = 128, g = 128, b = 128;
    if (typeof hex === 'string' && hex.charAt(0) === '#') {
      let h = hex.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (h.length === 6) { r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
    }
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
    const out = 'rgb(' + r + ',' + g + ',' + b + ')';
    if (shadeCache.size < 300) shadeCache.set(key, out);
    return out;
  }
  function hash01(n) { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); }

  // ---- particles ----
  function addParticle(p) {
    if (particles.length >= MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES + 1);
    particles.push(p);
  }
  function burst(x, y, n, opt) {
    opt = opt || {};
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (opt.speed || 90) * (0.25 + Math.random() * 0.9);
      addParticle({
        x, y, vx: Math.cos(a) * sp + (opt.vx || 0), vy: Math.sin(a) * sp + (opt.vy || 0),
        life: 0, maxLife: (opt.life || 0.6) * (0.6 + Math.random() * 0.8),
        size: (opt.size || 4) * (0.6 + Math.random() * 0.9),
        color: opt.colors ? opt.colors[Math.floor(Math.random() * opt.colors.length)] : '#ffffff',
        type: opt.type || 'spark', grow: opt.grow || 0
      });
    }
  }
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-1.6 * dt); p.vy *= Math.exp(-1.6 * dt);
      if (p.grow) p.size += p.grow * dt;
    }
  }

  // ---- combat target ----
  function makeTarget(car) {
    return {
      x: car.x, y: car.y, r: car.w * 0.45, team: teamFor(car), alive: true, car,
      onHit(dmg, bullet) { car.damage(dmg); }
    };
  }
  function registerTarget(car) {
    if (car._targetRegistered) return;
    if (NC.Combat && NC.Combat.addTarget) {
      try { NC.Combat.addTarget(car.combatTarget); car._targetRegistered = true; } catch (e) { /* ignore */ }
    }
  }
  function unregisterTarget(car) {
    if (car.combatTarget) car.combatTarget.alive = false;
    if (car._targetRegistered && NC.Combat && NC.Combat.removeTarget) {
      try { NC.Combat.removeTarget(car.combatTarget); } catch (e) { /* ignore */ }
    }
    car._targetRegistered = false;
  }

  // ---- damage / explosion ----
  function explode(car) {
    if (car.dead) return;
    car.dead = true; car.hp = 0; car.speed = 0;
    const team = teamFor(car);
    const isMilitary = car.kind === 'tank' || car.kind === 'heli' || (car.tags && car.tags.indexOf('military') >= 0);
    const scale = car.kind === 'tank' ? 1.8 : (car.kind === 'heli' ? 1.5 : 1);
    burst(car.x, car.y, Math.round(20 * scale), { type: 'fire', speed: 130 * scale, life: 0.55, size: 7 * scale, colors: ['#ffd166', '#f4842b', '#ef4444', '#fff3c4'] });
    burst(car.x, car.y, Math.round(14 * scale), { type: 'smoke', speed: 70, life: 1.4, size: 8 * scale, grow: 14, colors: ['#3a3f48', '#23262d', '#555b66'] });
    burst(car.x, car.y, Math.round(16 * scale), { type: 'spark', speed: 260, life: 0.5, size: 2.5, colors: ['#ffe9a8', '#ffb347'] });
    sfx('explosion');
    emit('car:exploded', { car, x: car.x, y: car.y, team });

    const P = NC.Player;
    const wasInside = !!(P && P.inCar === car);
    if (wasInside) {
      try { if (P.forceExit) P.forceExit(true); } catch (e) { /* guarded */ }
      if (P.inCar === car) P.inCar = null;
    }

    const blastR = isMilitary ? 200 : 140;
    const blastDmg = (d, max) => Math.max(6, Math.round(max * (1 - d / blastR)));

    // Splash to player (occupant takes the worst of it).
    if (P && P.takeDamage && P.alive !== false) {
      const d = wasInside ? 0 : U.dist(car.x, car.y, P.x || 0, P.y || 0);
      if (d <= blastR) {
        const dmg = wasInside ? (isMilitary ? 80 : 55) : blastDmg(d, isMilitary ? 65 : 40);
        try { P.takeDamage(dmg, 'explosion'); } catch (e) { /* guarded */ }
        shake(wasInside ? (isMilitary ? 20 : 16) : (isMilitary ? 12 : 8));
      }
    } else if (wasInside) { shake(isMilitary ? 18 : 14); }

    // Splash to nearby cops/peds (defensive; APIs vary).
    try {
      const cops = NC.Police && Array.isArray(NC.Police.cops) ? NC.Police.cops : null;
      if (cops) {
        for (const cop of cops) {
          if (!cop || cop.alive === false) continue;
          const d = U.dist(car.x, car.y, cop.x || 0, cop.y || 0);
          if (d > blastR) continue;
          const dmg = blastDmg(d, isMilitary ? 140 : 90);
          if (typeof cop.onHit === 'function') cop.onHit(dmg, null);
          else if (typeof cop.takeDamage === 'function') cop.takeDamage(dmg, 'explosion');
          else { cop.hp = (Number(cop.hp) || 0) - dmg; if (cop.hp <= 0) { cop.alive = false; cop.hp = 0; } }
        }
      }
    } catch (e) { /* guarded */ }
    try {
      const peds = NC.Civilians && Array.isArray(NC.Civilians.peds) ? NC.Civilians.peds : null;
      if (peds) {
        for (const ped of peds) {
          if (!ped || ped.alive === false || ped.state === 'down') continue;
          const d = U.dist(car.x, car.y, ped.x || 0, ped.y || 0);
          if (d > blastR) continue;
          const dmg = blastDmg(d, isMilitary ? 130 : 80);
          if (ped.target && typeof ped.target.onHit === 'function') ped.target.onHit(dmg, null);
          else if (NC.Civilians && typeof NC.Civilians._hitPed === 'function') NC.Civilians._hitPed(ped, dmg, null);
          else { ped.hp = (Number(ped.hp) || 0) - dmg; if (ped.hp <= 0) { ped.alive = false; ped.hp = 0; ped.state = 'down'; } }
        }
      }
    } catch (e) { /* guarded */ }

    removeCar(car);
  }

  function damageCar(car, n) {
    n = Number(n) || 0;
    if (car.dead || n <= 0) return car.hp;
    car.hp -= n;
    emit('car:damaged', { car, amount: n, hp: car.hp, maxHp: car.maxHp });
    if (car.hp <= 0) { explode(car); return 0; }
    if (n >= 4) burst(car.x, car.y, 3, { type: 'spark', speed: 120, life: 0.3, size: 2, colors: ['#ffe9a8', '#ffb347'] });
    return car.hp;
  }

  // ---- removal ----
  function findCar(ref) {
    if (ref == null) return null;
    if (typeof ref === 'object') return list.indexOf(ref) >= 0 ? ref : (list.find(c => c.id === ref.id) || null);
    return list.find(c => c.id === ref) || null;
  }
  function removeCar(ref) {
    const car = findCar(ref);
    if (!car) return false;
    // If a civilian driver was waiting outside, clean up the temp ped.
    try {
      const ed = car._ejectedDriver;
      if (ed && ed.ped) {
        const ped = ed.ped;
        if (ped.alive !== false && NC.Civilians && typeof NC.Civilians._despawnPed === 'function') NC.Civilians._despawnPed(ped);
        else { ped.alive = false; if (ped.target) ped.target.alive = false; }
      }
      car._ejectedDriver = null;
    } catch (e) { /* guarded */ }
    const idx = list.indexOf(car);
    if (idx >= 0) list.splice(idx, 1);
    car.removed = true; // keep stale references from being considered enterable/active
    unregisterTarget(car);
    smokeTimers.delete(car.id); collisionTimers.delete(car.id); playerHitTimers.delete(car.id);
    const P = NC.Player;
    if (P && P.inCar === car) P.inCar = null;
    return true;
  }

  function syncTarget(car) {
    const t = car.combatTarget;
    if (!t) { car.combatTarget = makeTarget(car); return; }
    t.x = car.x; t.y = car.y; t.r = car.w * 0.45; t.team = teamFor(car); t.alive = !car.dead; t.car = car;
  }

  // ---- controls ----
  function freshControls() { return { throttle: 0, steer: 0, brake: 0, handbrake: false }; }
  function normalizeControls(car) {
    if (!car.controls || typeof car.controls !== 'object') car.controls = freshControls();
    const c = car.controls;
    c.throttle = clamp(Number(c.throttle) || 0, -1, 1);
    c.steer = clamp(Number(c.steer) || 0, -1, 1);
    c.brake = c.brake === true ? 1 : clamp(Number(c.brake) || 0, 0, 1);
    c.handbrake = c.handbrake === true || (Number(c.handbrake) || 0) > 0;
  }
  function readPlayerControls(car) {
    const I = NC.Input;
    const c = car.controls;
    if (!I || !I.isDown) { c.throttle = 0; c.steer = 0; c.brake = 0; c.handbrake = false; return; }
    const up = I.isDown('KeyW') || I.isDown('ArrowUp');
    const down = I.isDown('KeyS') || I.isDown('ArrowDown');
    const left = I.isDown('KeyA') || I.isDown('ArrowLeft');
    const right = I.isDown('KeyD') || I.isDown('ArrowRight');
    c.steer = (right ? 1 : 0) - (left ? 1 : 0);
    c.handbrake = !!I.isDown('Space');
    if (up) { c.throttle = 1; c.brake = 0; }
    else if (down && car.speed > 10) { c.throttle = 0; c.brake = 1; }       // brake while moving forward
    else if (down) { c.throttle = -1; c.brake = 0; }                          // reverse from slow/stopped
    else { c.throttle = 0; c.brake = 0; }
  }

  // Resolve proposed center through 3 sample circles along the body. Returns hit flag.
  function resolveBody(x, y, angle, w, h) {
    if (!NC.World || !NC.World.resolveCircle) {
      const r = h * 0.4;
      return { x: clamp(x, r, (CFG.LAND_RIGHT || 3480) - r), y: clamp(y, r, (CFG.LAND_BOTTOM || 2480) - r), hit: false };
    }
    const r = Math.max(7, h * 0.42);
    const ca = Math.cos(angle), sa = Math.sin(angle);
    let px = x, py = y, hit = false;
    const offs = [w * 0.32, 0, -w * 0.32];
    for (let i = 0; i < offs.length; i++) {
      const sx = px + ca * offs[i], sy = py + sa * offs[i];
      const res = NC.World.resolveCircle(sx, sy, r);
      if (res.hit) hit = true;
      px += res.x - sx; py += res.y - sy;
    }
    return { x: px, y: py, hit };
  }

  function isAirborneHeli(car) {
    return !!(car && car.kind === 'heli' && (car.driver === 'player' || car._airborne));
  }

  function stepCar(car, dt) {
    const type = carType(car);
    const maxSpeed = type.maxSpeed || 280;
    const accel = type.accel || 270;
    const revMax = maxSpeed * 0.38;
    const c = car.controls;
    const airborne = isAirborneHeli(car);

    // Steering: speed-sensitive, reversed when reversing, stronger with handbrake.
    const sp = car.speed, asp = Math.abs(sp);
    if (asp > 1 && c.steer !== 0) {
      let eff = clamp(asp / 95, 0, 1) * (1 - clamp(asp / maxSpeed, 0, 1) * 0.28);
      if (c.handbrake && !airborne) eff *= 1.65;
      car.angle += c.steer * 2.45 * eff * (sp < 0 ? -1 : 1) * dt;
      car.angle = U.normAngle ? U.normAngle(car.angle) : car.angle;
    }

    // Longitudinal forces.
    if (c.throttle > 0) {
      const taper = sp > 0 ? clamp(1 - sp / maxSpeed, 0.08, 1) : 1;
      car.speed += accel * c.throttle * taper * dt;
    } else if (c.throttle < 0) {
      if (car.speed <= 10) {
        car.speed += accel * 0.55 * c.throttle * dt; // reverse / keep reversing
      } else {
        // Defensive: brake to a stop before reversing if still rolling forward.
        const dec = accel * 1.2 * dt;
        car.speed = Math.max(0, car.speed - dec);
      }
    }
    if (c.brake > 0) {
      const dec = accel * 1.7 * c.brake * dt;
      if (car.speed > 0) car.speed = Math.max(0, car.speed - dec);
      else if (car.speed < 0) car.speed = Math.min(0, car.speed + dec);
    }
    // Drag + rolling friction (coast to a stop); handbrake drags harder.
    car.speed *= Math.exp(-(c.handbrake && !airborne ? 0.9 : 0.32) * dt);
    if (c.throttle === 0 && c.brake === 0) {
      const roll = ((c.handbrake && !airborne) ? 90 : 34) * dt;
      if (Math.abs(car.speed) <= roll) car.speed = 0; else car.speed -= Math.sign(car.speed) * roll;
    }
    car.speed = clamp(car.speed, -revMax, maxSpeed);

    // Move with substeps so fast cars don't tunnel through walls.
    const dist = Math.abs(car.speed) * dt;
    const steps = clamp(Math.ceil(dist / 7) || 1, 1, 5);
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      if (car.dead || car.speed === 0) break;
      const nx = car.x + Math.cos(car.angle) * car.speed * sdt;
      const ny = car.y + Math.sin(car.angle) * car.speed * sdt;
      if (airborne) {
        // Stolen heli flies over buildings/solids (player request). Clamp to land bounds only.
        const r = Math.max(7, car.h * 0.42);
        car.x = clamp(nx, r, (CFG.LAND_RIGHT || 3480) - r);
        car.y = clamp(ny, r, (CFG.LAND_BOTTOM || 2480) - r);
      } else {
        const res = resolveBody(nx, ny, car.angle, car.w, car.h);
        let hit = res.hit;
        car.x = res.x; car.y = res.y;
        // Hard block: police vehicles/tanks must never enter the Pay 'n' Spray bay (player cars may).
        if (pushPoliceCarOutOfBodyShop(car)) {
          hit = true;
          if (Math.abs(car.speed) > 8) car.speed = -car.speed * 0.2;
          else car.speed = 0;
        }
        if (hit) {
          const impact = Math.abs(car.speed);
          // Bounce/rebound off solids so cars don't stick like honey.
          // Reflect along travel direction (arcade) with mild restitution.
          if (impact > 20) {
            car.speed = -car.speed * 0.3;
          } else if (impact > 6) {
            car.speed = -car.speed * 0.15;
          } else {
            car.speed = 0;
          }
          if (impact > 130) {
            const cd = collisionTimers.get(car.id) || 99;
            if (cd > 0.35) {
              collisionTimers.set(car.id, 0);
              car.damage(clamp((impact - 130) * 0.07, 2, 22));
              if (car.dead) break;
              // Sparks at nose.
              burst(car.x + Math.cos(car.angle) * car.w * 0.5, car.y + Math.sin(car.angle) * car.w * 0.5, 5,
                { type: 'spark', speed: 140, life: 0.35, size: 2, colors: ['#ffe9a8', '#ffb347', '#ffffff'] });
              emit('car:collision', { car, x: car.x, y: car.y, impact });
              if (car.driver === 'player') shake(clamp(impact * 0.03, 2, 9));
              sfx('hit');
            }
          }
        }
      }
    }

    // Handbrake slide skid puffs.
    if (!airborne && c.handbrake && Math.abs(car.speed) > 90 && (c.steer !== 0)) {
      const bx = car.x - Math.cos(car.angle) * car.w * 0.34, by = car.y - Math.sin(car.angle) * car.w * 0.34;
      const px = -Math.sin(car.angle), py = Math.cos(car.angle);
      addParticle({ x: bx + px * car.h * 0.4, y: by + py * car.h * 0.4, vx: -Math.cos(car.angle) * car.speed * 0.12, vy: -Math.sin(car.angle) * car.speed * 0.12, life: 0, maxLife: 0.5, size: 3.5, color: '#9aa3ad', type: 'smoke', grow: 5 });
      addParticle({ x: bx - px * car.h * 0.4, y: by - py * car.h * 0.4, vx: -Math.cos(car.angle) * car.speed * 0.12, vy: -Math.sin(car.angle) * car.speed * 0.12, life: 0, maxLife: 0.5, size: 3.5, color: '#9aa3ad', type: 'smoke', grow: 5 });
    }
  }

  // ---- OBB (oriented rectangle) collision helpers for car-vs-car ----
  // Cars are rectangles centered at (x,y) with size (w,h) rotated by angle (radians, 0 = +X).
  function _obbProject(cx, cy, hw, hh, cosA, sinA, ax, ay) {
    // Project an OBB onto axis (ax,ay). Axis does not need to be normalized (we use consistent axes).
    const c = cx * ax + cy * ay;
    const r = hw * Math.abs(cosA * ax + sinA * ay) + hh * Math.abs((-sinA) * ax + cosA * ay);
    return { min: c - r, max: c + r };
  }
  function _obbMTV(a, b) {
    // SAT over 4 axes (A forward/right, B forward/right). Returns minimum translation vector
    // as { nx, ny, overlap } where (nx,ny) points from A toward B (push B along +n, A along -n).
    const aCos = Math.cos(a.angle || 0), aSin = Math.sin(a.angle || 0);
    const bCos = Math.cos(b.angle || 0), bSin = Math.sin(b.angle || 0);
    const axes = [
      { x: aCos, y: aSin }, { x: -aSin, y: aCos },
      { x: bCos, y: bSin }, { x: -bSin, y: bCos }
    ];
    let bestOverlap = Infinity, bestAx = 0, bestAy = 0;
    const aHw = a.w * 0.5, aHh = a.h * 0.5;
    const bHw = b.w * 0.5, bHh = b.h * 0.5;
    for (let i = 0; i < 4; i++) {
      const ax = axes[i].x, ay = axes[i].y;
      const pa = _obbProject(a.x, a.y, aHw, aHh, aCos, aSin, ax, ay);
      const pb = _obbProject(b.x, b.y, bHw, bHh, bCos, bSin, ax, ay);
      const o = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
      if (o <= 0) return null; // separating axis found => no overlap
      if (o < bestOverlap) { bestOverlap = o; bestAx = ax; bestAy = ay; }
    }
    // Orient normal from A -> B.
    const dx = b.x - a.x, dy = b.y - a.y;
    if (dx * bestAx + dy * bestAy < 0) { bestAx = -bestAx; bestAy = -bestAy; }
    // Degenerate center overlap: fall back to A forward axis.
    if (bestAx === 0 && bestAy === 0) { bestAx = aCos; bestAy = aSin; }
    return { nx: bestAx, ny: bestAy, overlap: bestOverlap };
  }

  // Car-vs-car collision: arcade impulse bounce + firm positional separation (no overlap).
  // Uses OBB-vs-OBB SAT (rectangle-aware) so cars don't overlap/stick on corners/sides.
  // Special case: tanks roll over and blow up non-tank cars.
  function carCarCollisions() {
    // Multiple passes so piles/stacks and wall-pushback resolve without visible overlap.
    for (let pass = 0; pass < 5; pass++) {
      let moved = false;
      const snap = list.slice();
      for (let i = 0; i < snap.length; i++) {
        const a = snap[i]; if (!a || a.dead || list.indexOf(a) < 0) continue;
        for (let j = i + 1; j < snap.length; j++) {
          const b = snap[j]; if (!b || b.dead || list.indexOf(b) < 0) continue;
          if (isAirborneHeli(a) || isAirborneHeli(b)) continue; // stolen heli flies over traffic/buildings

          const mtv = _obbMTV(a, b);
          if (!mtv || mtv.overlap <= 0.01) continue;
          const ux = mtv.nx, uy = mtv.ny; // normal from a -> b (MTV axis)
          const overlap = mtv.overlap;

          const aTank = a.kind === 'tank' || a.isTank === true;
          const bTank = b.kind === 'tank' || b.isTank === true;

          // Tank vs non-tank: tank rolls over the car and blows it up. Tank barely slows.
          if (aTank !== bTank) {
            const tank = aTank ? a : b;
            const other = aTank ? b : a;
            const tankSpeed = Math.abs(+tank.speed || 0);
            // Destroy the other car on contact (even at low speed, tank crushes).
            if (pass === 0 && !other.dead && list.indexOf(other) >= 0) {
              try { other.damage(9999); } catch (e) { /* guarded */ }
            }
            // Keep tank moving; separate fully so no visible overlap (wreck is being destroyed).
            if (!tank.dead && list.indexOf(tank) >= 0) {
              const push = overlap + 0.4;
              const tSign = aTank ? 1 : -1; // direction from tank -> other along ux,uy
              tank.x -= ux * push * 0.08 * tSign;
              tank.y -= uy * push * 0.08 * tSign;
              if (other && list.indexOf(other) >= 0) {
                other.x += ux * push * 0.92 * tSign;
                other.y += uy * push * 0.92 * tSign;
                if (!isAirborneHeli(other)) { const ro = resolveBody(other.x, other.y, other.angle, other.w, other.h); other.x = ro.x; other.y = ro.y; }
              }
              if (!isAirborneHeli(tank)) { const rt = resolveBody(tank.x, tank.y, tank.angle, tank.w, tank.h); tank.x = rt.x; tank.y = rt.y; }
              if (pass === 0) {
                // Slight speed loss only at very low speed impacts; otherwise keep rolling.
                if (tankSpeed < 20) tank.speed *= 0.92; else tank.speed *= 0.985;
                if (tank.driver === 'player' || (other && other.driver === 'player')) shake(4);
              }
            }
            moved = true;
            continue;
          }

          // Mass proxy: tanks are heavy; others roughly by footprint.
          const ma = aTank ? 4.5 : Math.max(0.7, (a.w * a.h) / 900);
          const mb = bTank ? 4.5 : Math.max(0.7, (b.w * b.h) / 900);
          const invMa = 1 / ma, invMb = 1 / mb;
          const invSum = invMa + invMb;

          // Positional correction along MTV: separate fully (small epsilon) so cars don't overlap.
          const corr = (overlap + 0.25) / (invSum || 1);
          a.x -= ux * corr * invMa; a.y -= uy * corr * invMa;
          b.x += ux * corr * invMb; b.y += uy * corr * invMb;
          // Keep separation from pushing cars into world solids/walls.
          if (!isAirborneHeli(a)) { const ra = resolveBody(a.x, a.y, a.angle, a.w, a.h); a.x = ra.x; a.y = ra.y; }
          if (!isAirborneHeli(b)) { const rb = resolveBody(b.x, b.y, b.angle, b.w, b.h); b.x = rb.x; b.y = rb.y; }
          moved = true;

          // Velocity response: project scalar speed along facing into 2D, apply normal impulse,
          // then project back onto each car's facing (keeps arcade handling, no lateral drift).
          const axf = Math.cos(a.angle || 0), ayf = Math.sin(a.angle || 0);
          const bxf = Math.cos(b.angle || 0), byf = Math.sin(b.angle || 0);
          const avx = axf * (a.speed || 0), avy = ayf * (a.speed || 0);
          const bvx = bxf * (b.speed || 0), bvy = byf * (b.speed || 0);
          const avn = avx * ux + avy * uy;
          const bvn = bvx * ux + bvy * uy;
          const closing = avn - bvn; // > 0 means approaching along MTV normal
          const aDot = axf * ux + ayf * uy; // how aligned car A is with collision normal
          const bDot = bxf * ux + byf * uy;

          // Apply bounce/impulse when approaching, or when still overlapping (prevents sticky stacking).
          // A small minimum closing is used for resting overlaps so cars pop apart instead of sinking.
          const minSepClosing = overlap > 1 ? clamp(overlap * 6, 10, 90) : 0;
          const effectiveClosing = Math.max(closing, minSepClosing);
          if (effectiveClosing > 2) {
            const restitution = closing > 20 ? 0.45 : 0.2; // real hits bounce, resting pops apart gently
            const jImp = -(1 + restitution) * effectiveClosing / (invSum || 1);
            const navx = avx + jImp * invMa * ux;
            const navy = avy + jImp * invMa * uy;
            const nbvx = bvx - jImp * invMb * ux;
            const nbvy = bvy - jImp * invMb * uy;

            // Project back to facing direction; preserve a bit of tangential roll-off by
            // keeping a small portion of the original speed when hit mostly side-on.
            const aKeep = 0.12 * (1 - Math.min(1, Math.abs(aDot)));
            const bKeep = 0.12 * (1 - Math.min(1, Math.abs(bDot)));
            let newASpeed = (navx * axf + navy * ayf) + (a.speed || 0) * aKeep;
            let newBSpeed = (nbvx * bxf + nbvy * byf) + (b.speed || 0) * bKeep;

            const aMax = (carType(a).maxSpeed || 280);
            const bMax = (carType(b).maxSpeed || 280);
            newASpeed = clamp(newASpeed, -aMax * 0.45, aMax);
            newBSpeed = clamp(newBSpeed, -bMax * 0.45, bMax);

            // Avoid micro-jitter when nearly stopped and barely touching.
            if (Math.abs(newASpeed) < 5 && Math.abs(a.speed || 0) < 5 && overlap < 1.0) newASpeed = a.speed * 0.5;
            if (Math.abs(newBSpeed) < 5 && Math.abs(b.speed || 0) < 5 && overlap < 1.0) newBSpeed = b.speed * 0.5;

            a.speed = newASpeed;
            b.speed = newBSpeed;

            // Damage only on real impacts (not parking nudges). Use actual closing speed.
            if (pass === 0 && closing > 170) {
              const dmg = clamp((closing - 170) * 0.04, 2, 10);
              const aWasPlayer = a.driver === 'player';
              const bWasPlayer = b.driver === 'player';
              a.damage(dmg);
              if (!a.dead && list.indexOf(a) >= 0 && !b.dead && list.indexOf(b) >= 0) b.damage(dmg);
              if ((aWasPlayer || bWasPlayer) && closing > 220) shake(clamp((closing - 200) * 0.015, 2, 6));
            }
          } else {
            // Moving apart but still overlapping (e.g. just bounced): remove any remaining inward normal
            // component without killing overall momentum (no sticky damping).
            const closingV = avn - bvn;
            if (closingV > 0) {
              const damp = closingV / (invSum || 1);
              if (Math.abs(aDot) > 0.001) a.speed -= damp * invMa * aDot;
              if (Math.abs(bDot) > 0.001) b.speed += damp * invMb * bDot;
            }
          }

          // After velocity change, re-resolve against world so bounce doesn't embed cars into walls.
          if (!isAirborneHeli(a)) { const ra2 = resolveBody(a.x, a.y, a.angle, a.w, a.h); a.x = ra2.x; a.y = ra2.y; }
          if (!isAirborneHeli(b)) { const rb2 = resolveBody(b.x, b.y, b.angle, b.w, b.h); b.x = rb2.x; b.y = rb2.y; }
        }
      }
      if (!moved) break;
    }

    // Final safety pass: ensure no car ended up inside world solids after car-car pushes.
    for (const car of list) {
      if (!car || car.dead || isAirborneHeli(car)) continue;
      const r = resolveBody(car.x, car.y, car.angle, car.w, car.h);
      if (r.hit) { car.x = r.x; car.y = r.y; car.speed *= 0.85; }
    }

    // One more separation-only pass in case world resolve pushed cars back into each other.
    // Uses OBB MTV (rectangle-aware) to avoid visible corner overlap.
    for (let pass = 0; pass < 3; pass++) {
      let moved2 = false;
      const snap2 = list.slice();
      for (let i = 0; i < snap2.length; i++) {
        const a = snap2[i]; if (!a || a.dead || list.indexOf(a) < 0) continue;
        for (let j = i + 1; j < snap2.length; j++) {
          const b = snap2[j]; if (!b || b.dead || list.indexOf(b) < 0) continue;
          if (isAirborneHeli(a) || isAirborneHeli(b)) continue;
          const mtv = _obbMTV(a, b);
          if (!mtv || mtv.overlap <= 0.01) continue;
          const ux = mtv.nx, uy = mtv.ny;
          const overlap = mtv.overlap;
          const aTank = a.kind === 'tank' || a.isTank === true;
          const bTank = b.kind === 'tank' || b.isTank === true;
          if (aTank !== bTank) {
            // Tank crush fallback: push non-tank out hard (damage handled in main passes).
            const tank = aTank ? a : b;
            const other = aTank ? b : a;
            const tSign = aTank ? 1 : -1;
            const push = overlap + 0.4;
            if (tank && list.indexOf(tank) >= 0) { tank.x -= ux * push * 0.08 * tSign; tank.y -= uy * push * 0.08 * tSign; }
            if (other && list.indexOf(other) >= 0) { other.x += ux * push * 0.92 * tSign; other.y += uy * push * 0.92 * tSign; }
            if (tank && !isAirborneHeli(tank)) { const rt = resolveBody(tank.x, tank.y, tank.angle, tank.w, tank.h); tank.x = rt.x; tank.y = rt.y; }
            if (other && !isAirborneHeli(other)) { const ro = resolveBody(other.x, other.y, other.angle, other.w, other.h); other.x = ro.x; other.y = ro.y; }
            moved2 = true;
            continue;
          }
          const ma = Math.max(0.7, (a.w * a.h) / 900);
          const mb = Math.max(0.7, (b.w * b.h) / 900);
          const invMa = 1 / ma, invMb = 1 / mb, invSum = invMa + invMb;
          const corr = (overlap + 0.25) / (invSum || 1);
          a.x -= ux * corr * invMa; a.y -= uy * corr * invMa;
          b.x += ux * corr * invMb; b.y += uy * corr * invMb;
          if (!isAirborneHeli(a)) { const ra = resolveBody(a.x, a.y, a.angle, a.w, a.h); a.x = ra.x; a.y = ra.y; }
          if (!isAirborneHeli(b)) { const rb = resolveBody(b.x, b.y, b.angle, b.w, b.h); b.x = rb.x; b.y = rb.y; }
          // Nudge velocities apart gently if still overlapping so they don't re-stick next frame.
          const avn = Math.cos(a.angle || 0) * (a.speed || 0) * ux + Math.sin(a.angle || 0) * (a.speed || 0) * uy;
          const bvn = Math.cos(b.angle || 0) * (b.speed || 0) * ux + Math.sin(b.angle || 0) * (b.speed || 0) * uy;
          const closingV = avn - bvn;
          if (closingV > -10) {
            const sep = Math.min(60, 12 + overlap * 4);
            const aDot = Math.cos(a.angle || 0) * ux + Math.sin(a.angle || 0) * uy;
            const bDot = Math.cos(b.angle || 0) * ux + Math.sin(b.angle || 0) * uy;
            if (Math.abs(aDot) > 0.001) a.speed -= sep * invMa / (invSum || 1) * aDot;
            if (Math.abs(bDot) > 0.001) b.speed += sep * invMb / (invSum || 1) * bDot;
          }
          moved2 = true;
        }
      }
      if (!moved2) break;
    }
  }

    function playerBlockingCarPath(car) {
    const P = NC.Player;
    if (!P || P.alive === false || P.inCar) return false;
    const px = P.x || 0, py = P.y || 0;
    const dx = px - car.x, dy = py - car.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 90) return false;
    // Consider blocked if player is near/around the car or in its forward path.
    const ca = Math.cos(car.angle || 0), sa = Math.sin(car.angle || 0);
    const fwd = dx * ca + dy * sa;      // positive = in front
    const lat = Math.abs(-dx * sa + dy * ca);
    if (fwd > -10 && fwd < 90 && lat < 34) return true; // in front/path
    return dist < 48; // still too close to the car body
  }

  function ejectCivilianDriver(car) {
    if (!car || car.dead || car._ejectedDriver || car.driver !== 'civilian') return;
    const savedAi = car.ai || null;
    const savedDriver = car.driver;
    car.driver = null;
    car.ai = null;
    car.speed = 0;
    if (car.controls) { car.controls.throttle = 0; car.controls.steer = 0; car.controls.brake = 1; car.controls.handbrake = true; }

    // Spawn a standing ped beside the car (not fleeing). Defensive API usage.
    let ped = null;
    try {
      const Civ = NC.Civilians;
      if (Civ && typeof Civ._makePed === 'function') {
        const side = Math.random() < 0.5 ? 1 : -1;
        const sx = car.x + Math.cos((car.angle || 0) + Math.PI / 2) * 26 * side;
        const sy = car.y + Math.sin((car.angle || 0) + Math.PI / 2) * 26 * side;
        const res = (typeof Civ._resolve === 'function') ? Civ._resolve(sx, sy, 10) : { x: sx, y: sy };
        const face = Math.atan2(car.y - (res.y || sy), car.x - (res.x || sx));
        ped = Civ._makePed(res.x || sx, res.y || sy, { temp: true, state: 'idle', stateT: 99, angle: face, loop: null });
        if (ped) {
          ped.temp = true;
          ped.state = 'idle';
          ped.stateT = 99;
          ped._ejectedFromCarId = car.id;
          ped._waitByCar = true;
          // Keep it from immediately being treated as a normal walker.
          if (ped.target) { ped.target.x = ped.x; ped.target.y = ped.y; }
        }
      }
    } catch (e) { /* guarded */ }

    car._ejectedDriver = {
      ped: ped || null,
      timer: 1.4 + Math.random() * 0.8, // wait a bit before considering re-entry
      savedAi: savedAi,
      savedDriver: savedDriver,
      side: Math.random() < 0.5 ? 1 : -1
    };
    emit('car:driverEjected', { car, hadDriver: true });
  }

  function getPlayerAimWorld() {
    try {
      if (NC.Input && NC.Input.worldMouse && NC.Camera) return NC.Input.worldMouse(NC.Camera);
    } catch (e) { /* guarded */ }
    const p = NC.Player;
    return { x: (p && p.x) || 0, y: (p && p.y) || 0 };
  }

  function canPlayerFireFromCar(car) {
    const P = NC.Player;
    if (!car || car.dead || car.driver !== 'player') return false;
    if (!P || P.alive === false || P.inCar !== car) return false;
    return !!(NC.Input && NC.Input.mouse && NC.Input.mouse.down);
  }

  function fireBulletFromCar(car, aim, opts) {
    if (!NC.Combat || !NC.Combat.addBullet) return;
    opts = opts || {};
    const ax = (aim && +aim.x) || (car.x + Math.cos(car.angle) * 100);
    const ay = (aim && +aim.y) || (car.y + Math.sin(car.angle) * 100);
    let a = Math.atan2(ay - car.y, ax - car.x);
    const spread = (+opts.spread || 0) * (Math.random() * 2 - 1);
    a += spread;
    const muzzle = (+opts.muzzle || car.w * 0.55);
    const speed = +opts.speed || 700;
    const bx = car.x + Math.cos(a) * muzzle;
    const by = car.y + Math.sin(a) * muzzle;
    try {
      NC.Combat.addBullet({
        x: bx, y: by,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        damage: opts.damage != null ? +opts.damage : 8,
        team: 'player', owner: opts.owner || 'player_vehicle',
        color: opts.color || '#ffd166', glow: true,
        life: opts.life != null ? +opts.life : 1.2,
        radius: opts.radius != null ? +opts.radius : 2.8,
        aoeRadius: opts.aoeRadius != null ? +opts.aoeRadius : 0,
        aoeDamage: opts.aoeDamage != null ? +opts.aoeDamage : null,
        aoeColor: opts.aoeColor || null
      });
    } catch (e) { /* guarded */ }
    if (opts.sfx !== false) sfx(opts.sfx || 'shot');
    if (opts.shake) shake(opts.shake);
    if (opts.muzzleFx) {
      burst(bx, by, opts.muzzleFx.n || 6, {
        type: opts.muzzleFx.type || 'spark', speed: opts.muzzleFx.speed || 120, life: opts.muzzleFx.life || 0.2,
        size: opts.muzzleFx.size || 2.5, colors: opts.muzzleFx.colors || ['#fff3c4', '#ffcf7a']
      });
    }
  }

  function updatePlayerVehicleWeapon(car, dt) {
    if (!car || car.dead || car.driver !== 'player') return;
    if (car.kind !== 'heli' && car.kind !== 'tank') return;
    car._fireT = Math.max(0, (+car._fireT || 0) - dt);
    car._burstT = Math.max(0, (+car._burstT || 0) - dt);
    car._burst = Math.max(0, Math.floor(+car._burst || 0));

    if (car.kind === 'heli') {
      // Mark as airborne once the player steals it (can fly over buildings).
      car._airborne = true;
      if (!canPlayerFireFromCar(car)) { car._burst = 0; return; }
      const aim = getPlayerAimWorld();
      // Machine gun like cops helicopter: short bursts.
      if (car._burst > 0) {
        if (car._burstT <= 0) {
          fireBulletFromCar(car, aim, {
            damage: 8, speed: 760, spread: 0.06, life: 1.1, radius: 2.8,
            owner: 'player_heli', color: '#ffe08a', muzzle: car.w * 0.45,
            muzzleFx: { n: 3, type: 'spark', speed: 90, life: 0.12, size: 2, colors: ['#fff3c4', '#ffd166'] }
          });
          car._burst -= 1;
          car._burstT = 0.085;
          if (car._burst <= 0) car._fireT = 0.16;
        }
      } else if (car._fireT <= 0) {
        car._burst = 3;
        car._burstT = 0;
      }
      return;
    }

    if (car.kind === 'tank') {
      if (!canPlayerFireFromCar(car)) return;
      if (car._fireT > 0) return;
      const aim = getPlayerAimWorld();
      // Cannon: powerful shot, slower fire rate, big damage/explosion feel.
      // AOE explodes on impact: multiple cops/peds, but only one vehicle/car.
      fireBulletFromCar(car, aim, {
        damage: 140, speed: 460, spread: 0.01, life: 1.8, radius: 7,
        owner: 'player_tank', color: '#ffcf7a', muzzle: car.w * 0.62, sfx: 'explosion', shake: 5,
        aoeRadius: 110, aoeDamage: 120, aoeColor: '#ffb36a',
        muzzleFx: { n: 10, type: 'fire', speed: 110, life: 0.28, size: 5, colors: ['#fff3c4', '#ffb347', '#f4842b'] }
      });
      // Extra explosion feel at muzzle.
      const ma = Math.atan2(((aim && aim.y) || car.y) - car.y, ((aim && aim.x) || (car.x + 1)) - car.x);
      const mx = car.x + Math.cos(ma) * car.w * 0.62;
      const my = car.y + Math.sin(ma) * car.w * 0.62;
      burst(mx, my, 8, { type: 'smoke', speed: 55, life: 0.7, size: 6, grow: 10, colors: ['#6b7280', '#3a3f48', '#9aa3ad'] });
      car._fireT = 1.25;
    }
  }

  function updateEjectedDrivers(dt) {
    for (const car of list) {
      const ed = car && car._ejectedDriver;
      if (!ed) continue;
      if (car.dead) {
        // Clean up ped if car died.
        try {
          const ped = ed.ped;
          if (ped && ped.alive !== false && NC.Civilians && typeof NC.Civilians._despawnPed === 'function') {
            NC.Civilians._despawnPed(ped);
          } else if (ped) { ped.alive = false; if (ped.target) ped.target.alive = false; }
        } catch (e) { /* guarded */ }
        car._ejectedDriver = null;
        continue;
      }

      // If player (or anyone else) took this car, release the waiting civilian ped.
      const takenByPlayer = !!(NC.Player && NC.Player.inCar === car) || car.driver === 'player';
      const takenByOther = !!(car.driver && car.driver !== 'player' && car.driver !== 'civilian');
      if (takenByPlayer || takenByOther) {
        try {
          const ped = ed.ped;
          if (ped && ped.alive !== false && NC.Civilians && typeof NC.Civilians._despawnPed === 'function') {
            NC.Civilians._despawnPed(ped);
          } else if (ped) { ped.alive = false; if (ped.target) ped.target.alive = false; }
        } catch (e) { /* guarded */ }
        car._ejectedDriver = null;
        continue;
      }

      // Keep car stopped while driver is out (only while still unclaimed).
      if (!car.driver) {
        car.speed = 0;
        if (car.controls) { car.controls.throttle = 0; car.controls.steer = 0; car.controls.brake = 1; car.controls.handbrake = false; }
      }

      const ped = ed.ped;
      if (ped && ped.alive !== false && ped.state !== 'down') {
        // Keep ped standing beside the car, waiting (no fleeing/walking off).
        try {
          const side = ed.side || 1;
          const sx = car.x + Math.cos((car.angle || 0) + Math.PI / 2) * 26 * side;
          const sy = car.y + Math.sin((car.angle || 0) + Math.PI / 2) * 26 * side;
          // Gently keep near the car side; don't fight hard if resolve pushes.
          ped.x += (sx - ped.x) * Math.min(1, dt * 2);
          ped.y += (sy - ped.y) * Math.min(1, dt * 2);
          ped.state = 'idle';
          ped.stateT = 99;
          ped.angle = Math.atan2(car.y - ped.y, car.x - ped.x);
          if (ped.target) { ped.target.x = ped.x; ped.target.y = ped.y; ped.target.alive = true; }
        } catch (e) { /* guarded */ }
      } else if (ped && (ped.alive === false || ped.state === 'down')) {
        // Ped was killed/removed; don't re-enter.
        car._ejectedDriver = null;
        continue;
      }

      ed.timer -= dt;
      if (ed.timer > 0) continue;
      if (playerBlockingCarPath(car)) continue;
      // Never overwrite a player-driven/taken car.
      if ((NC.Player && NC.Player.inCar === car) || (car.driver && car.driver !== 'civilian')) { car._ejectedDriver = null; continue; }

      // Player is out of the way: get back in and continue driving.
      try {
        if (ped) {
          if (NC.Civilians && typeof NC.Civilians._despawnPed === 'function') NC.Civilians._despawnPed(ped);
          else { ped.alive = false; if (ped.target) ped.target.alive = false; }
        }
      } catch (e) { /* guarded */ }

      car.driver = ed.savedDriver || 'civilian';
      car.ai = ed.savedAi || car.ai || null;
      if (car.controls) { car.controls.brake = 0; car.controls.handbrake = false; car.controls.throttle = 0; car.controls.steer = 0; }
      car.speed = 0;
      // If Civilians dropped this car from its traffic tracking, re-add it defensively.
      try {
        const Civ = NC.Civilians;
        if (Civ && Array.isArray(Civ.cars) && Civ.cars.indexOf(car) < 0 && car.driver === 'civilian' && car.data && car.data.traffic) {
          Civ.cars.push(car);
        }
      } catch (e) { /* guarded */ }
      car._ejectedDriver = null;
      emit('car:driverReentered', { car });
    }
  }

  // Moving car contact damage when player is on foot. Scaled by speed, cooldown-gated.
  function hitPlayerWithCar(car) {
    const P = NC.Player;
    if (!P || P.alive === false || P.inCar) return;
    if (!car || car.dead) return;
    if (isAirborneHeli(car)) return; // flying over pedestrians/buildings
    const spd = Math.abs(car.speed);
    if (spd < 50) return;
    const cd = playerHitTimers.get(car.id) || 99;
    if (cd < 0.55) return;

    // Rect-ish contact test in car-local space (car length=w along angle, width=h).
    const pr = 10;
    const dx = (P.x || 0) - car.x;
    const dy = (P.y || 0) - car.y;
    const ca = Math.cos(car.angle || 0), sa = Math.sin(car.angle || 0);
    const lx = dx * ca + dy * sa;
    const ly = -dx * sa + dy * ca;
    const hw = car.w * 0.5 + pr;
    const hh = car.h * 0.5 + pr;
    if (Math.abs(lx) > hw || Math.abs(ly) > hh) return;

    playerHitTimers.set(car.id, 0);
    let dmg = clamp(Math.round((spd - 30) * 0.12), 2, 38);
    if (car.kind === 'tank') dmg = Math.max(dmg, clamp(Math.round(spd * 0.22), 18, 70));
    if (car.kind === 'heli') dmg = Math.max(dmg, clamp(Math.round(spd * 0.10), 8, 45));
    try { if (P.takeDamage) P.takeDamage(dmg, 'car'); } catch (e) { /* guarded */ }
    sfx('hit');
    shake(clamp(spd * 0.015 * (car.kind === 'tank' ? 1.8 : 1), 2, car.kind === 'tank' ? 10 : 6));

    // Normal civilian cars: stop on hit, driver gets out and waits, then re-enters when clear.
    // (Police are handled separately; do not apply this behavior to them.)
    try {
      const isPolice = car.owner === 'police' || car.driver === 'police';
      const isCivilian = !isPolice && car.driver === 'civilian';
      if (isCivilian) {
        car.speed = 0;
        if (car.controls) { car.controls.throttle = 0; car.controls.steer = 0; car.controls.brake = 1; car.controls.handbrake = true; }
        if (!car._ejectedDriver) ejectCivilianDriver(car);
      }
    } catch (e) { /* guarded */ }
  }

  // Low-hp smoke from the hood.
  function updateSmoke(car, dt) {
    if (car.dead || car.hp >= car.maxHp * 0.38) { smokeTimers.delete(car.id); return; }
    let t = (smokeTimers.get(car.id) || 0) + dt;
    const rate = car.hp < car.maxHp * 0.18 ? 0.05 : 0.13;
    if (t >= rate) {
      t = 0;
      const fx = car.x + Math.cos(car.angle) * car.w * 0.3, fy = car.y + Math.sin(car.angle) * car.w * 0.3;
      addParticle({ x: fx + (Math.random() - 0.5) * 6, y: fy + (Math.random() - 0.5) * 6, vx: -Math.cos(car.angle) * car.speed * 0.15 + (Math.random() - 0.5) * 16, vy: -Math.sin(car.angle) * car.speed * 0.15 - 22, life: 0, maxLife: 0.9 + Math.random() * 0.5, size: 4, color: car.hp < car.maxHp * 0.18 ? '#2b2f36' : '#6b7280', type: 'smoke', grow: 9 });
    }
    smokeTimers.set(car.id, t);
  }

  // ---------------------------------------------------------------------------
  function spawnMilitaryProps() {
    // Fixed far-away steals (player spawns near 320,716). Resolve will nudge out of solids.
    const lm = (NC.World && (NC.World.landmarks || NC.World.LANDMARKS)) || {};
    const tankLm = lm.militaryTank && lm.militaryTank.interior;
    const heliLm = lm.militaryHeli && lm.militaryHeli.interior;
    const tankPos = (tankLm && isFinite(tankLm.x) && isFinite(tankLm.y)) ? { x: tankLm.x, y: tankLm.y, angle: isFinite(tankLm.angle) ? tankLm.angle : MILITARY_SPAWNS.tank.angle } : MILITARY_SPAWNS.tank;
    const heliPos = (heliLm && isFinite(heliLm.x) && isFinite(heliLm.y)) ? { x: heliLm.x, y: heliLm.y, angle: isFinite(heliLm.angle) ? heliLm.angle : MILITARY_SPAWNS.heli.angle } : MILITARY_SPAWNS.heli;

    const hasTank = list.some(c => c && !c.dead && c.kind === 'tank' && Array.isArray(c.tags) && c.tags.indexOf('military_tank') >= 0);
    const hasHeli = list.some(c => c && !c.dead && c.kind === 'heli' && Array.isArray(c.tags) && c.tags.indexOf('military_heli') >= 0);

    if (!hasTank) {
      Vehicles.spawn({
        kind: 'tank', x: tankPos.x, y: tankPos.y, angle: tankPos.angle || 0,
        owner: 'military', driver: null, tags: ['military', 'military_tank', 'steal_4star']
      });
    }
    if (!hasHeli) {
      Vehicles.spawn({
        kind: 'heli', x: heliPos.x, y: heliPos.y, angle: heliPos.angle || 0,
        owner: 'military', driver: null, tags: ['military', 'military_heli', 'steal_4star']
      });
    }
  }

  const Vehicles = NC.Vehicles = {
    list,
    cars: list,

    init() {
      // Idempotent: called once by main before other modules. Safe to re-call.
      for (const car of list.slice()) unregisterTarget(car);
      list.length = 0; particles.length = 0;
      smokeTimers.clear(); collisionTimers.clear(); playerHitTimers.clear();
      initialized = true;
      spawnMilitaryProps();
    },

    reset() {
      for (const car of list.slice()) unregisterTarget(car);
      list.length = 0; particles.length = 0;
      smokeTimers.clear(); collisionTimers.clear(); playerHitTimers.clear();
      spawnMilitaryProps();
    },

    spawn(opts) {
      opts = opts || {};
      const rawKind = opts.kind || 'sedan';
      const known = (CFG.CAR_TYPES && CFG.CAR_TYPES[rawKind]) || MILITARY_TYPES[rawKind];
      const type = known || (CFG.CAR_TYPES && CFG.CAR_TYPES.sedan) || { name: 'Vesper Sedan', value: 45, w: 44, h: 22, maxSpeed: 280, accel: 270, hp: 100, color: '#2f6f83' };
      const kind = known ? rawKind : 'sedan';
      const hp = opts.hp != null ? Number(opts.hp) : type.hp;
      let maxHp = opts.maxHp != null ? Number(opts.maxHp) : type.hp;
      if (hp > maxHp) maxHp = hp;

      const car = {
        id: nextId++,
        x: Number(opts.x) || 0, y: Number(opts.y) || 0,
        angle: Number(opts.angle) || 0,
        speed: Number(opts.speed) || 0,
        w: Number(opts.w) || type.w, h: Number(opts.h) || type.h,
        kind,
        name: opts.name || type.name,
        value: opts.value != null ? Number(opts.value) : type.value,
        color: opts.color || type.color,
        hp, maxHp,
        driver: opts.driver != null ? opts.driver : null,
        owner: opts.owner || 'world',
        controls: freshControls(),
        ai: opts.ai || null,
        tags: opts.tags ? opts.tags.slice() : [],
        data: opts.data ? Object.assign({}, opts.data) : {},
        dead: false,
        combatTarget: null,
        _targetRegistered: false,
        damage(n) { return damageCar(car, n); }
      };
      if (opts.controls) Object.assign(car.controls, opts.controls);
      car.combatTarget = makeTarget(car);
      // Gentle de-penetration if placed inside a solid / bay edge.
      const res = resolveBody(car.x, car.y, car.angle, car.w, car.h);
      car.x = res.x; car.y = res.y;
      syncTarget(car);
      list.push(car);
      registerTarget(car);
      return car;
    },

    remove(car) { return removeCar(car); },

    removeByTag(tag) {
      let n = 0;
      for (const car of list.slice()) if (car.tags && car.tags.indexOf(tag) >= 0) { if (removeCar(car)) n++; }
      return n;
    },

    findByTag(tag) {
      for (const car of list) if (!car.dead && car.tags && car.tags.indexOf(tag) >= 0) return car;
      return null;
    },

    getAll() { return list; },

    getNearest(x, y, maxDist, filter) {
      let lim = Infinity;
      let pred = null;
      // Flexible args: (x,y,maxDist,filter) or (x,y,filter) or (x,y,maxDist)
      if (typeof maxDist === 'function') { pred = maxDist; lim = Infinity; }
      else if (typeof maxDist === 'object' && maxDist !== null) { pred = null; filter = maxDist; lim = Infinity; }
      else if (maxDist == null) { lim = Infinity; }
      else { const n = Number(maxDist); lim = isFinite(n) ? n : Infinity; }

      if (!pred) {
        if (typeof filter === 'function') pred = filter;
        else if (typeof filter === 'string') pred = (c) => c.tags && c.tags.indexOf(filter) >= 0;
        else if (filter && typeof filter === 'object') {
          pred = (c) => {
            for (const k in filter) {
              if (k === 'tag') { if (!c.tags || c.tags.indexOf(filter.tag) < 0) return false; }
              else if (c[k] !== filter[k]) return false;
            }
            return true;
          };
        }
      }
      let best = null, bd = lim;
      for (const car of list) {
        if (!car || car.dead || car.removed) continue;
        if (pred && !pred(car)) continue;
        const d = Math.hypot((car.x || 0) - x, (car.y || 0) - y);
        if (d <= bd) { bd = d; best = car; }
      }
      return best;
    },

    update(dt) {
      dt = Number(dt) || 0;
      if (dt <= 0) return;
      if (dt > 0.05) dt = 0.05;
      const snapshot = list.slice();
      for (const car of snapshot) {
        if (car.dead || list.indexOf(car) < 0) continue;
        collisionTimers.set(car.id, (collisionTimers.get(car.id) || 99) + dt);
        playerHitTimers.set(car.id, (playerHitTimers.get(car.id) || 99) + dt);

        if (car.driver === 'player') {
          if (!car.controls) car.controls = freshControls();
          readPlayerControls(car);
        } else if (car.ai && typeof car.ai.update === 'function') {
          if (!car.controls) car.controls = freshControls();
          try { car.ai.update(dt, car); } catch (e) { car.controls = freshControls(); }
        } else {
          car.controls = freshControls(); // coasts on friction
        }
        normalizeControls(car);

        stepCar(car, dt);
        if (car.dead) continue; // exploded inside step (collision damage)
        updateSmoke(car, dt);
        hitPlayerWithCar(car);
        updatePlayerVehicleWeapon(car, dt);
        syncTarget(car);
        registerTarget(car);
      }
      carCarCollisions();
      updateEjectedDrivers(dt);
      for (const car of list) syncTarget(car);
      updateParticles(dt);
    },

    draw(ctx, cam, t) {
      if (!ctx) return;
      cam = cam || NC.Camera || { x: 0, y: 0, ox: 0, oy: 0 };
      t = Number(t) || 0;
      ctx.save();

      const visible = [];
      for (const car of list) {
        if (car.dead) continue;
        if (U.inView && !U.inView(car.x, car.y, cam, 110)) continue;
        visible.push(car);
      }
      visible.sort((a, b) => a.y - b.y);
      for (const car of visible) drawCar(ctx, car, t);

      // Particles (explosion fire/smoke/sparks, skid puffs) above cars.
      for (const p of particles) {
        if (U.inView && !U.inView(p.x, p.y, cam, 60)) continue;
        const k = 1 - p.life / p.maxLife;
        ctx.globalAlpha = clamp(k * (p.type === 'smoke' ? 0.55 : 0.9), 0, 1);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, Math.PI * 2); ctx.fill();
        if (p.type === 'fire') {
          ctx.globalAlpha = k * 0.5; ctx.fillStyle = '#fff3c4';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.45, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  };

  // ---------------------------------------------------------------------------
  // Drawing — top-down, local space: +x is front, length along x (w), width y (h).
  // ---------------------------------------------------------------------------
  function rr(ctx, x, y, w, h, r) {
    if (U.roundRect) { U.roundRect(ctx, x, y, w, h, r); return; }
    ctx.beginPath(); ctx.rect(x, y, w, h);
  }

  function drawCar(ctx, car, t) {
    const w = car.w, h = car.h, kind = car.kind;
    const braking = car.controls && (car.controls.brake > 0 || car.controls.throttle < 0 || car.controls.handbrake);
    const steerVis = car.controls ? clamp(car.controls.steer || 0, -1, 1) * 0.42 : 0;
    const airborne = isAirborneHeli(car);

    ctx.save();
    ctx.translate(car.x, car.y);

    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    if (airborne) ctx.ellipse(Math.cos(car.angle) * 8 + 12, Math.sin(car.angle) * 8 + 18, w * 0.60, h * 0.68, car.angle, 0, Math.PI * 2);
    else ctx.ellipse(Math.cos(car.angle) * 2, Math.sin(car.angle) * 3 + 2.5, w * 0.55, h * 0.62, car.angle, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(car.angle);
    if (airborne) ctx.translate(0, -10);

    // Headlight cone (soft, layered translucent — no shadowBlur).
    const coneLen = w * 2.1;
    ctx.fillStyle = 'rgba(255,236,170,0.055)';
    ctx.beginPath();
    ctx.moveTo(w * 0.48, -h * 0.30); ctx.lineTo(w * 0.5 + coneLen, -h * 0.62); ctx.lineTo(w * 0.5 + coneLen, h * 0.62); ctx.lineTo(w * 0.48, h * 0.30);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,236,170,0.05)';
    ctx.beginPath();
    ctx.moveTo(w * 0.48, -h * 0.22); ctx.lineTo(w * 0.5 + coneLen * 0.6, -h * 0.36); ctx.lineTo(w * 0.5 + coneLen * 0.6, h * 0.36); ctx.lineTo(w * 0.48, h * 0.22);
    ctx.closePath(); ctx.fill();

    // Wheels (front pair steers visually). Tank/heli use custom undercarriage art.
    if (kind !== 'tank' && kind !== 'heli') {
      const ww = Math.max(6, w * 0.17), wh = Math.max(3.5, h * 0.17);
      const wheelPos = [
        { x: w * 0.31, y: -h * 0.52, front: true }, { x: w * 0.31, y: h * 0.52 - wh, front: true },
        { x: -w * 0.31 - ww, y: -h * 0.52, front: false }, { x: -w * 0.31 - ww, y: h * 0.52 - wh, front: false }
      ];
      ctx.fillStyle = '#0b0d10';
      for (const wp of wheelPos) {
        ctx.save(); ctx.translate(wp.x + ww / 2, wp.y + wh / 2); if (wp.front) ctx.rotate(steerVis);
        rr(ctx, -ww / 2, -wh / 2, ww, wh, 1.5); ctx.fill();
        ctx.fillStyle = '#3d434c'; rr(ctx, -ww * 0.22, -wh * 0.22, ww * 0.44, wh * 0.44, 1); ctx.fill();
        ctx.fillStyle = '#0b0d10'; ctx.restore();
      }
    }

    // Body with vertical gradient.
    const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    grad.addColorStop(0, shade(car.color, 0.22));
    grad.addColorStop(0.5, shade(car.color, 0.02));
    grad.addColorStop(1, shade(car.color, -0.26));
    ctx.fillStyle = grad;
    const bodyR = Math.min(h * 0.34, w * 0.16);
    rr(ctx, -w / 2, -h / 2, w, h, bodyR); ctx.fill();
    ctx.strokeStyle = 'rgba(4,6,10,0.85)'; ctx.lineWidth = 1.4; ctx.stroke();
    // Upper highlight sheen.
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    rr(ctx, -w * 0.46, -h * 0.42, w * 0.92, h * 0.22, bodyR * 0.7); ctx.fill();

    drawKindDetails(ctx, car, t, w, h);

    // Glass cabin (shape depends on kind).
    const isVan = (kind === 'van' || kind === 'swat' || kind === 'evidence');
    const gGrad = ctx.createLinearGradient(0, -h * 0.36, 0, h * 0.36);
    gGrad.addColorStop(0, '#5d7d8f'); gGrad.addColorStop(0.45, '#22313e'); gGrad.addColorStop(1, '#101a24');
    ctx.fillStyle = gGrad;
    ctx.strokeStyle = 'rgba(3,5,8,0.8)'; ctx.lineWidth = 1;
    let gx, gw2;
    if (kind === 'sports') { gx = -w * 0.16; gw2 = w * 0.34; }
    else if (kind === 'heli') { gx = -w * 0.05; gw2 = w * 0.34; }
    else if (kind === 'coupe') { gx = -w * 0.22; gw2 = w * 0.40; }
    else if (kind === 'oracle') { gx = -w * 0.20; gw2 = w * 0.44; }
    else if (kind === 'muscle') { gx = -w * 0.18; gw2 = w * 0.38; }
    else if (kind === 'tank') { gx = -w * 0.10; gw2 = w * 0.22; }
    else if (isVan) { gx = w * 0.22; gw2 = w * 0.20; }
    else if (kind === 'suv') { gx = -w * 0.26; gw2 = w * 0.55; }
    else { gx = -w * 0.20; gw2 = w * 0.44; } // sedan/taxi/police/junk
    const gh = (kind === 'sports' || kind === 'oracle' || kind === 'heli') ? h * 0.62 : h * 0.68;
    rr(ctx, gx, -gh / 2, gw2, gh, Math.min(4, h * 0.18)); ctx.fill(); ctx.stroke();
    // Glass streak.
    ctx.fillStyle = 'rgba(190,230,245,0.20)';
    ctx.beginPath(); ctx.moveTo(gx + gw2 * 0.18, gh / 2); ctx.lineTo(gx + gw2 * 0.42, -gh / 2); ctx.lineTo(gx + gw2 * 0.58, -gh / 2); ctx.lineTo(gx + gw2 * 0.34, gh / 2); ctx.closePath(); ctx.fill();
    // Roof panel over glass middle (except sleek sports/oracle/heli canopy).
    if (kind !== 'sports' && kind !== 'oracle' && kind !== 'coupe' && kind !== 'heli') {
      ctx.fillStyle = shade(car.color, 0.10);
      rr(ctx, gx + gw2 * 0.24, -gh * 0.34, gw2 * 0.52, gh * 0.68, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(4,6,10,0.5)'; ctx.stroke();
    }
    if (isVan) drawVanGlass(ctx, car, w, h);

    // Hood / trunk seams.
    ctx.strokeStyle = 'rgba(4,6,10,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.30, -h * 0.34); ctx.lineTo(w * 0.30, h * 0.34);
    ctx.moveTo(-w * 0.36, -h * 0.34); ctx.lineTo(-w * 0.36, h * 0.34);
    ctx.stroke();

    // Lights: headlights + taillights.
    ctx.fillStyle = '#ffeeb0';
    rr(ctx, w * 0.46, -h * 0.38, w * 0.045, h * 0.16, 1.5); ctx.fill();
    rr(ctx, w * 0.46, h * 0.22, w * 0.045, h * 0.16, 1.5); ctx.fill();
    ctx.fillStyle = braking ? '#ff2d2d' : '#a31621';
    const tlH = braking ? h * 0.22 : h * 0.15;
    rr(ctx, -w * 0.505, -h * 0.38, w * 0.04, tlH, 1.5); ctx.fill();
    rr(ctx, -w * 0.505, h * 0.38 - tlH, w * 0.04, tlH, 1.5); ctx.fill();
    if (braking) {
      ctx.fillStyle = 'rgba(255,45,45,0.28)';
      ctx.beginPath(); ctx.arc(-w * 0.52, -h * 0.28, h * 0.22, 0, Math.PI * 2); ctx.arc(-w * 0.52, h * 0.28, h * 0.22, 0, Math.PI * 2); ctx.fill();
    }

    // Damage: dents/scorch when hurt, hood flame flicker when critical.
    if (car.hp < car.maxHp * 0.6) {
      ctx.fillStyle = 'rgba(10,10,12,0.4)';
      for (let i = 0; i < 3; i++) {
        const dx = (hash01(car.id * 3 + i) - 0.5) * w * 0.7, dy = (hash01(car.id * 7 + i) - 0.5) * h * 0.55;
        ctx.beginPath(); ctx.ellipse(dx, dy, w * 0.07 * (0.6 + hash01(car.id + i)), h * 0.13, car.angle, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (car.hp < car.maxHp * 0.22 && car.hp > 0) {
      const fl = 0.6 + 0.4 * Math.sin(t * 31 + car.id);
      ctx.fillStyle = 'rgba(242,132,43,0.85)';
      ctx.beginPath();
      ctx.moveTo(w * 0.30, -h * 0.12);
      ctx.lineTo(w * (0.42 + 0.07 * fl), 0);
      ctx.lineTo(w * 0.30, h * 0.12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,209,102,0.9)';
      ctx.beginPath();
      ctx.moveTo(w * 0.30, -h * 0.06);
      ctx.lineTo(w * (0.37 + 0.04 * fl), 0);
      ctx.lineTo(w * 0.30, h * 0.06);
      ctx.closePath(); ctx.fill();
    }

    ctx.restore();
  }

  function drawVanGlass(ctx, car, w, h) {
    // Windshield + side windows along cargo cab.
    ctx.fillStyle = '#22313e';
    rr(ctx, w * 0.36, -h * 0.34, w * 0.07, h * 0.68, 2); ctx.fill();
    ctx.fillStyle = 'rgba(190,230,245,0.16)';
    rr(ctx, w * 0.36, -h * 0.34, w * 0.07, h * 0.2, 1); ctx.fill();
  }

  function drawKindDetails(ctx, car, t, w, h) {
    const kind = car.kind;
    ctx.save();
    if (kind === 'police' || kind === 'swat') {
      // Door band / livery stripe.
      ctx.fillStyle = kind === 'police' ? '#141a26' : '#0e1119';
      rr(ctx, -w * 0.30, -h * 0.5, w * 0.46, h, 2); ctx.fill();
      ctx.fillStyle = kind === 'police' ? '#e8e8e8' : '#39415a';
      rr(ctx, -w * 0.30, -h * 0.5, w * 0.46, h * 0.16, 1); ctx.fill();
      rr(ctx, -w * 0.30, h * 0.34, w * 0.46, h * 0.16, 1); ctx.fill();
      if (kind === 'police') {
        // Push bar.
        ctx.strokeStyle = '#0b0d10'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(w * 0.50, -h * 0.26); ctx.lineTo(w * 0.56, -h * 0.26); ctx.moveTo(w * 0.56, -h * 0.26); ctx.lineTo(w * 0.56, h * 0.26); ctx.lineTo(w * 0.50, h * 0.26); ctx.stroke();
      } else {
        // SWAT roof gear boxes.
        ctx.fillStyle = '#232a3d';
        rr(ctx, -w * 0.34, -h * 0.2, w * 0.2, h * 0.4, 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
      }
      drawLightbar(ctx, car, t, w, h);
    } else if (kind === 'taxi') {
      // Checker strip + roof sign.
      const n = 9, cw = w * 0.72 / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 ? '#14161a' : '#f2ead2';
        ctx.fillRect(-w * 0.36 + i * cw, -h / 2, cw, Math.max(2, h * 0.12));
        ctx.fillRect(-w * 0.36 + i * cw, h / 2 - Math.max(2, h * 0.12), cw, Math.max(2, h * 0.12));
      }
      ctx.fillStyle = '#fff6d8';
      rr(ctx, -w * 0.09, -h * 0.14, w * 0.18, h * 0.28, 2); ctx.fill();
      ctx.strokeStyle = '#14161a'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#14161a'; ctx.font = 'bold ' + Math.max(5, h * 0.2) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('TAXI', 0, 0.5);
    } else if (kind === 'evidence') {
      // Cargo box panel lines, rear doors, roof AC, amber beacon.
      ctx.strokeStyle = 'rgba(210,220,235,0.28)'; ctx.lineWidth = 1.2;
      ctx.strokeRect(-w * 0.44, -h * 0.4, w * 0.58, h * 0.8);
      ctx.beginPath(); ctx.moveTo(-w * 0.15, -h * 0.4); ctx.lineTo(-w * 0.15, h * 0.4); ctx.stroke();
      ctx.fillStyle = '#454f5c';
      rr(ctx, -w * 0.28, -h * 0.16, w * 0.2, h * 0.32, 2); ctx.fill();
      ctx.fillStyle = '#c8cfd8';
      rr(ctx, -w * 0.44, -h * 0.1, w * 0.1, h * 0.2, 1); ctx.fill(); // rear door plate
      const blink = Math.sin(t * 9 + car.id) > 0;
      ctx.fillStyle = blink ? '#ffb347' : '#7a5210';
      rr(ctx, w * 0.08, -h * 0.12, w * 0.09, h * 0.24, 2); ctx.fill();
      if (blink) { ctx.fillStyle = 'rgba(255,179,71,0.3)'; ctx.beginPath(); ctx.arc(w * 0.125, 0, h * 0.34, 0, Math.PI * 2); ctx.fill(); }
    } else if (kind === 'van') {
      ctx.strokeStyle = 'rgba(4,6,10,0.3)'; ctx.lineWidth = 1.2;
      ctx.strokeRect(-w * 0.44, -h * 0.38, w * 0.56, h * 0.76);
      ctx.beginPath(); ctx.moveTo(-w * 0.16, -h * 0.38); ctx.lineTo(-w * 0.16, h * 0.38); ctx.stroke();
    } else if (kind === 'oracle') {
      // Sleek black: cyan pinstripe + chrome trim, subtle underglow.
      ctx.fillStyle = 'rgba(110,231,239,0.10)';
      rr(ctx, -w * 0.52, -h * 0.56, w * 1.04, h * 1.12, h * 0.4); ctx.fill();
      ctx.strokeStyle = 'rgba(110,231,239,0.65)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-w * 0.44, -h * 0.33); ctx.lineTo(w * 0.46, -h * 0.33); ctx.moveTo(-w * 0.44, h * 0.33); ctx.lineTo(w * 0.46, h * 0.33); ctx.stroke();
      ctx.strokeStyle = 'rgba(210,220,230,0.55)';
      ctx.beginPath(); ctx.moveTo(w * 0.1, -h * 0.44); ctx.lineTo(w * 0.44, -h * 0.2); ctx.lineTo(w * 0.44, h * 0.2); ctx.lineTo(w * 0.1, h * 0.44); ctx.stroke();
    } else if (kind === 'muscle') {
      // Racing stripes + hood scoop.
      ctx.fillStyle = 'rgba(236,229,213,0.85)';
      ctx.fillRect(-w * 0.44, -h * 0.11, w * 0.88, h * 0.07);
      ctx.fillRect(-w * 0.44, h * 0.04, w * 0.88, h * 0.07);
      ctx.fillStyle = 'rgba(4,6,10,0.55)';
      rr(ctx, w * 0.22, -h * 0.13, w * 0.13, h * 0.26, 2); ctx.fill();
    } else if (kind === 'sports') {
      // Rear spoiler + side skirts.
      ctx.fillStyle = '#14171c';
      rr(ctx, -w * 0.54, -h * 0.46, w * 0.07, h * 0.92, 2); ctx.fill();
      ctx.fillStyle = 'rgba(4,6,10,0.5)';
      ctx.fillRect(-w * 0.2, -h * 0.5, w * 0.5, h * 0.07);
      ctx.fillRect(-w * 0.2, h * 0.43, w * 0.5, h * 0.07);
    } else if (kind === 'suv') {
      // Roof rails + spare hint at rear.
      ctx.strokeStyle = 'rgba(210,220,230,0.4)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-w * 0.34, -h * 0.3); ctx.lineTo(w * 0.12, -h * 0.3); ctx.moveTo(-w * 0.34, h * 0.3); ctx.lineTo(w * 0.12, h * 0.3); ctx.stroke();
      ctx.fillStyle = 'rgba(4,6,10,0.45)';
      ctx.beginPath(); ctx.ellipse(-w * 0.47, 0, w * 0.05, h * 0.26, 0, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'junk') {
      // Rust patches + mismatched hood (deterministic per car).
      ctx.fillStyle = '#4a3524';
      for (let i = 0; i < 4; i++) {
        const dx = (hash01(car.id * 5 + i) - 0.5) * w * 0.75, dy = (hash01(car.id * 11 + i) - 0.5) * h * 0.6;
        ctx.beginPath(); ctx.ellipse(dx, dy, w * 0.06 + hash01(car.id + i) * w * 0.05, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(120,96,72,0.7)';
      rr(ctx, w * 0.28, -h * 0.38, w * 0.2, h * 0.76, 3); ctx.fill();
    } else if (kind === 'coupe') {
      ctx.fillStyle = 'rgba(4,6,10,0.35)';
      ctx.fillRect(-w * 0.34, -h * 0.5, w * 0.06, h);
      ctx.fillRect(-w * 0.34, 0, w * 0.06, h * 0); // no-op keep symmetry simple
    } else if (kind === 'tank') {
      // Treads
      ctx.fillStyle = '#1a1f18';
      rr(ctx, -w * 0.52, -h * 0.62, w * 1.04, h * 0.22, 4); ctx.fill();
      rr(ctx, -w * 0.52, h * 0.40, w * 1.04, h * 0.22, 4); ctx.fill();
      ctx.fillStyle = '#3b4635';
      for (let i = 0; i < 6; i++) {
        const tx = -w * 0.42 + i * w * 0.17;
        rr(ctx, tx, -h * 0.58, w * 0.1, h * 0.14, 2); ctx.fill();
        rr(ctx, tx, h * 0.44, w * 0.1, h * 0.14, 2); ctx.fill();
      }
      // Turret + barrel
      ctx.fillStyle = shade(car.color, -0.08);
      ctx.beginPath(); ctx.ellipse(-w * 0.02, 0, w * 0.22, h * 0.28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#2a3328';
      rr(ctx, w * 0.05, -h * 0.08, w * 0.62, h * 0.16, 2); ctx.fill();
      ctx.fillStyle = '#1c231a';
      rr(ctx, w * 0.60, -h * 0.11, w * 0.10, h * 0.22, 2); ctx.fill();
      ctx.fillStyle = 'rgba(230,236,214,0.22)';
      ctx.beginPath(); ctx.arc(-w * 0.05, -h * 0.02, h * 0.09, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'heli') {
      // Grounded heli: tail boom, skids, spinning rotor (visual only; drives on ground).
      ctx.fillStyle = shade(car.color, -0.12);
      rr(ctx, -w * 0.78, -h * 0.11, w * 0.36, h * 0.22, 3); ctx.fill();
      rr(ctx, -w * 0.86, -h * 0.20, w * 0.10, h * 0.40, 2); ctx.fill();
      ctx.strokeStyle = '#8a949f'; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-w * 0.28, -h * 0.62); ctx.lineTo(w * 0.28, -h * 0.62);
      ctx.moveTo(-w * 0.28, h * 0.62); ctx.lineTo(w * 0.28, h * 0.62);
      ctx.moveTo(-w * 0.10, -h * 0.35); ctx.lineTo(-w * 0.14, -h * 0.62);
      ctx.moveTo(w * 0.14, -h * 0.35); ctx.lineTo(w * 0.18, -h * 0.62);
      ctx.moveTo(-w * 0.10, h * 0.35); ctx.lineTo(-w * 0.14, h * 0.62);
      ctx.moveTo(w * 0.14, h * 0.35); ctx.lineTo(w * 0.18, h * 0.62);
      ctx.stroke();
      const spin = t * 18 + (car.id || 0);
      ctx.save();
      ctx.translate(w * 0.02, 0);
      ctx.rotate(spin);
      ctx.fillStyle = 'rgba(20,24,30,0.55)';
      rr(ctx, -w * 0.78, -h * 0.07, w * 1.56, h * 0.14, 3); ctx.fill();
      rr(ctx, -h * 0.07, -w * 0.78, h * 0.14, w * 1.56, 3); ctx.fill();
      ctx.fillStyle = '#9aa6b2';
      ctx.beginPath(); ctx.arc(0, 0, h * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(-w * 0.78, 0);
      ctx.rotate(spin * 1.6);
      ctx.fillStyle = 'rgba(30,36,44,0.6)';
      rr(ctx, -h * 0.28, -h * 0.04, h * 0.56, h * 0.08, 2); ctx.fill();
      rr(ctx, -h * 0.04, -h * 0.28, h * 0.08, h * 0.56, 2); ctx.fill();
      ctx.restore();
    }
    // sedan: clean body + seams already suffice.
    ctx.restore();
  }

  function drawLightbar(ctx, car, t, w, h) {
    const lw = w * 0.30, lh = h * 0.30, lx = -w * 0.06, ly = -lh / 2;
    const phase = Math.floor(t * 2.4 + car.id) % 2 === 0; // red phase vs blue phase
    ctx.fillStyle = '#0b0d10';
    rr(ctx, lx - 1.5, ly - 1.5, lw + 3, lh + 3, 3); ctx.fill();
    ctx.fillStyle = phase ? '#ff2d2d' : '#5c1114';
    rr(ctx, lx, ly, lw * 0.48, lh, 2); ctx.fill();
    ctx.fillStyle = phase ? '#12244d' : '#2f7bff';
    rr(ctx, lx + lw * 0.52, ly, lw * 0.48, lh, 2); ctx.fill();
    // Glow of the lit side.
    ctx.fillStyle = phase ? 'rgba(255,45,45,0.30)' : 'rgba(47,123,255,0.30)';
    ctx.beginPath();
    ctx.arc(lx + (phase ? lw * 0.24 : lw * 0.76), ly + lh / 2, h * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  function serializeCar(car) {
    if (!car) return null;
    return {
      kind: car.kind,
      name: car.name,
      color: car.color,
      hp: isFinite(car.hp) ? car.hp : undefined,
      maxHp: isFinite(car.maxHp) ? car.maxHp : undefined,
      angle: isFinite(car.angle) ? car.angle : 0,
      x: isFinite(car.x) ? car.x : 0,
      y: isFinite(car.y) ? car.y : 0,
      owner: car.owner || 'player',
      tags: Array.isArray(car.tags) ? car.tags.slice() : [],
      _ownedByPlayer: !!car._ownedByPlayer,
      _nosell: !!car._nosell,
      value: isFinite(car.value) ? car.value : undefined
    };
  }

  function spawnStoredCar(record, pos) {
    if (!record || !record.kind) return null;
    const x = (pos && isFinite(pos.x)) ? pos.x : (isFinite(record.x) ? record.x : 0);
    const y = (pos && isFinite(pos.y)) ? pos.y : (isFinite(record.y) ? record.y : 0);
    const angle = (pos && isFinite(pos.angle)) ? pos.angle : (isFinite(record.angle) ? record.angle : 0);
    const tags = Array.isArray(record.tags) ? record.tags.slice() : ['owned','dealer','nosell'];
    if (tags.indexOf('owned') < 0) tags.push('owned');
    if (tags.indexOf('nosell') < 0 && record._nosell !== false) tags.push('nosell');
    const car = Vehicles.spawn({
      kind: record.kind,
      x, y, angle,
      owner: 'player',
      driver: null,
      name: record.name,
      color: record.color,
      tags
    });
    if (!car) return null;
    if (isFinite(record.maxHp)) car.maxHp = Math.max(1, record.maxHp);
    if (isFinite(record.hp)) car.hp = clamp(record.hp, 1, car.maxHp || record.maxHp || 100);
    if (record.color) car.color = record.color;
    if (isFinite(record.value)) car.value = record.value;
    car._ownedByPlayer = true;
    car._nosell = record._nosell !== false;
    car.owner = 'player';
    car.driver = null;
    // Re-resolve in case spawn point is tight.
    const res = resolveBody(car.x, car.y, car.angle, car.w, car.h);
    car.x = res.x; car.y = res.y;
    syncTarget(car);
    return car;
  }

  Vehicles.serializeCar = serializeCar;
  Vehicles.spawnStoredCar = spawnStoredCar;
  Vehicles.findNearestCar = function (x, y, predicate, maxDist) {
    let pred = predicate;
    let lim = maxDist;
    if (typeof predicate === 'number') { lim = predicate; pred = null; }
    if (lim == null) lim = Infinity;
    return Vehicles.getNearest(x, y, lim, pred || undefined);
  };
})();
