/* VESPER NOIR: 1000 — Civilians: pedestrians + ambient traffic.
 * Owns sidewalk pedestrians (Combat 'civ' targets, flee/cower, knock-down,
 * blood decals, one-time heat) and ambient civilian traffic cars driven via
 * Vehicles.spawn ai.update. Main calls Civilians.update before Vehicles.update,
 * so AI is set up/maintained here and invoked by Vehicles during its update. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};

  const TARGET_PEDS = 32;            // contract: 28-36 active
  const TARGET_CARS = 12;            // contract: ~10-14
  const SIDE_OFF = 75;               // ROAD_HALF(64) + SIDEWALK(22)*0.5
  const CIVIL_KINDS = ['sedan', 'taxi', 'coupe', 'van', 'suv', 'junk', 'sports'];
  const COATS = ['#232a35', '#2e2a33', '#3a2f28', '#1f2c2c', '#33222a', '#262626',
    '#402e20', '#243447', '#3d3d34', '#4a2430', '#20301e', '#30363f'];
  const PANTS = ['#171a20', '#22242c', '#2c2620', '#1c222b', '#2a2118', '#191d24'];
  const SKINS = ['#d8bfa5', '#c8a586', '#a97c5f', '#8a5f46', '#e3cbb2', '#6f4a35'];
  const HATS = ['#14161a', '#241a12', '#1d2733', '#33241a', '#101216', '#3a2c1c'];

  let rng = (NC.Util && NC.Util.seeded) ? NC.Util.seeded(987654321) : Math.random;
  function reseed() { if (NC.Util && NC.Util.seeded) rng = NC.Util.seeded(987654321); }
  function rr(a, b) { return a + rng() * (b - a); }
  function pick(arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  const Civ = NC.Civilians = {
    peds: [],
    cars: [],        // traffic car refs we spawned and still own
    blood: [],       // decals {x,y,t,r,seed}
    loops: [],
    _time: 0,
    _nextId: 1,
    _eventsBound: false,
    _loopsSolidCount: -1,
    _panicAnnounceT: 0,

    // ------------------------------------------------------------- loops --
    // Rectangular sidewalk loops around interior blocks (offset 75px from road
    // centres) plus edge strips / waterfront promenade. Validity is sampled
    // against World solids, so loops blocked by buildings are rejected.
    buildLoops() {
      const C = NC.CFG;
      const rects = [];
      function blockRect(x1, y1, x2, y2, kind) {
        if (x2 - x1 < 120 || y2 - y1 < 120) return;
        rects.push({ kind, x1, y1, x2, y2,
          corners: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }] });
      }
      // Interior blocks between consecutive roads.
      for (let c = 0; c < C.NS_X.length - 1; c++)
        for (let r = 0; r < C.EW_Y.length - 1; r++)
          blockRect(C.NS_X[c] + SIDE_OFF, C.EW_Y[r] + SIDE_OFF,
            C.NS_X[c + 1] - SIDE_OFF, C.EW_Y[r + 1] - SIDE_OFF, 'block');
      // West & east edge strips (promenade on the east / bay side).
      for (let r = 0; r < C.EW_Y.length - 1; r++) {
        blockRect(55, C.EW_Y[r] + SIDE_OFF, C.NS_X[0] - SIDE_OFF, C.EW_Y[r + 1] - SIDE_OFF, 'west');
        blockRect(C.NS_X[C.NS_X.length - 1] + SIDE_OFF, C.EW_Y[r] + SIDE_OFF,
          Math.min(C.LAND_RIGHT - 50, C.ROAD_END_X + 30), C.EW_Y[r + 1] - SIDE_OFF, 'waterfront');
      }
      // Top & bottom edge strips.
      for (let c = 0; c < C.NS_X.length - 1; c++) {
        blockRect(C.NS_X[c] + SIDE_OFF, 55, C.NS_X[c + 1] - SIDE_OFF,
          C.EW_Y[0] - SIDE_OFF, 'north');
        blockRect(C.NS_X[c] + SIDE_OFF, C.EW_Y[C.EW_Y.length - 1] + SIDE_OFF,
          C.NS_X[c + 1] - SIDE_OFF, C.LAND_BOTTOM - 55, 'south');
      }
      this.loops = rects.filter((lp) => this._loopFree(lp));
      return this.loops;
    },

    _loopFree(lp) {
      const W = NC.World;
      if (!W || !W.circleHits) return true;
      let total = 0, hits = 0;
      const sample = (x, y) => { total++; if (W.circleHits(x, y, 9)) hits++; };
      for (let x = lp.x1; x <= lp.x2; x += 45) { sample(x, lp.y1); sample(x, lp.y2); }
      for (let y = lp.y1; y <= lp.y2; y += 45) { sample(lp.x1, y); sample(lp.x2, y); }
      for (const c of lp.corners) sample(c.x, c.y);
      // Interior block sidewalks should be fully clear; edge strips may lose a
      // little to buildings, so allow a small tolerance there.
      return total > 0 && hits / total <= (lp.kind === 'block' ? 0.04 : 0.12);
    },

    _refreshLoops() {
      const n = (NC.World && NC.World.solids) ? NC.World.solids.length : 0;
      if (!this.loops.length || n !== this._loopsSolidCount) {
        this.buildLoops();
        this._loopsSolidCount = n;
      }
    },

    // Point at perimeter fraction t (0..1) of a loop; returns {x,y,segment}.
    _loopPoint(lp, t) {
      const cs = lp.corners;
      const segs = [];
      let per = 0;
      for (let i = 0; i < 4; i++) {
        const a = cs[i], b = cs[(i + 1) % 4];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        segs.push({ a, b, len, start: per }); per += len;
      }
      let d = ((t % 1) + 1) % 1 * per;
      for (let i = 0; i < 4; i++) {
        const s = segs[i];
        if (d <= s.len || i === 3) {
          const f = s.len > 0 ? clamp(d / s.len, 0, 1) : 0;
          return { x: s.a.x + (s.b.x - s.a.x) * f, y: s.a.y + (s.b.y - s.a.y) * f, seg: i };
        }
        d -= s.len;
      }
      return { x: cs[0].x, y: cs[0].y, seg: 0 };
    },

    _nearestLoop(x, y) {
      let best = null, bd = Infinity;
      for (const lp of this.loops) {
        const cx = clamp(x, lp.x1, lp.x2), cy = clamp(y, lp.y1, lp.y2);
        const d = Math.hypot(cx - x, cy - y);
        if (d < bd) { bd = d; best = lp; }
      }
      return best;
    },

    // ----------------------------------------------------------- helpers --
    _camCentre() {
      const cam = NC.Camera || { x: 0, y: 0 };
      return { x: cam.x + NC.CFG.VIEW_W / 2, y: cam.y + NC.CFG.VIEW_H / 2 };
    },
    _playerPos() {
      const p = NC.Player;
      if (p && (p.x != null)) return { x: p.x, y: p.y };
      return this._camCentre();
    },
    _vehicleList() {
      const V = NC.Vehicles;
      if (!V) return [];
      if (Array.isArray(V.list)) return V.list;
      if (typeof V.getAll === 'function') { try { return V.getAll() || []; } catch (e) { return []; } }
      return [];
    },
    _playerCars() {
      const out = [];
      const pc = NC.Player && NC.Player.inCar;
      if (pc) out.push(pc);
      for (const car of this._vehicleList()) {
        if (car && car.driver === 'player' && out.indexOf(car) < 0) out.push(car);
      }
      return out;
    },
    _rain() {
      try {
        if (NC.Weather && NC.Weather.getState) {
          const s = NC.Weather.getState();
          if (s && s.rain != null) return +s.rain || 0;
        }
      } catch (e) { /* ignore */ }
      return 0;
    },
    _heat() {
      try {
        if (NC.Police) {
          if (typeof NC.Police.getHeat === 'function') return +NC.Police.getHeat() || 0;
          if (typeof NC.Police.getStars === 'function') return +NC.Police.getStars() || 0;
          if (NC.Police.heat != null) return +NC.Police.heat || 0;
        }
      } catch (e) { /* ignore */ }
      return 0;
    },
    _copPositions() {
      const out = [];
      try {
        const P = NC.Police;
        if (!P) return out;
        const src = (typeof P.getUnits === 'function' && P.getUnits()) ||
          (typeof P.getBlips === 'function' && P.getBlips()) || P.units || [];
        for (const u of src) if (u && u.x != null) out.push(u);
      } catch (e) { /* ignore */ }
      return out;
    },
    _free(x, y, r) {
      const W = NC.World;
      if (!W) return true;
      if (W.circleHits) return !W.circleHits(x, y, r || 10);
      return true;
    },
    _resolve(x, y, r) {
      const W = NC.World;
      if (W && W.resolveCircle) { const p = W.resolveCircle(x, y, r || 10); return { x: p.x, y: p.y, hit: p.hit }; }
      return { x, y, hit: false };
    },

    // -------------------------------------------------------------- init --
    init() {
      this._refreshLoops();
      if (!this._eventsBound && NC.Events && NC.Events.on) {
        this._eventsBound = true;
        const self = this;
        NC.Events.on('gunshot', (d) => { if (d) self._panicAt(d.x, d.y, 320); });
        NC.Events.on('car:exploded', (d) => {
          if (!d) return;
          const x = d.x != null ? d.x : (d.car && d.car.x);
          const y = d.y != null ? d.y : (d.car && d.car.y);
          if (x != null) self._panicAt(x, y, 400);
        });
        NC.Events.on('car:jacked', (d) => { if (d) self._onJacked(d); });
      }
    },

    reset() {
      reseed();
      this._time = 0;
      // Remove own traffic cars (never cars whose driver changed hands).
      const V = NC.Vehicles;
      if (V) {
        for (const car of this.cars.slice()) {
          if (car && car.driver === 'civilian' && typeof V.remove === 'function') {
            try { V.remove(car); } catch (e) { /* ignore */ }
          }
        }
      }
      this.cars.length = 0;
      for (const ped of this.peds.slice()) this._despawnPed(ped);
      this.peds.length = 0;
      this.blood.length = 0;
      this._loopsSolidCount = -1;   // force rebuild against current solids
      this._refreshLoops();
      this.ensurePopulated();
    },

    // ------------------------------------------------------------- peds --
    _makePed(x, y, opts) {
      const lp = (opts && opts.loop) || this._nearestLoop(x, y) || this.loops[0];
      const dir = rng() < 0.5 ? 1 : -1;           // 1 = clockwise, -1 = ccw
      // Target corner: the corner ahead of (x,y) along the loop in walk dir.
      let corner = 0, bd = Infinity;
      if (lp) {
        for (let i = 0; i < 4; i++) {
          const d = Math.hypot(lp.corners[i].x - x, lp.corners[i].y - y);
          if (d < bd) { bd = d; corner = i; }
        }
      }
      const ped = {
        id: this._nextId++,
        x, y, angle: 0, r: 10,
        hp: 20, alive: true,
        state: 'walk',          // walk | idle | flee | cower | down
        stateT: 0,
        speed: rr(45, 70),
        fleeSpeed: rr(135, 180),
        loop: lp || null,
        corner,                 // index of corner being walked toward
        dir,
        walkPhase: rr(0, Math.PI * 2),
        coat: pick(COATS), pants: pick(PANTS), skin: pick(SKINS),
        hat: pick([0, 1, 1, 2, 2, 3]), hatColor: pick(HATS),
        umbrella: rng() < 0.45,
        idleT: 0, stuckT: 0, downT: 0, _lx: x, _ly: y,
        fleeAngle: 0, fleeJitter: rr(-0.5, 0.5),
        temp: !!(opts && opts.temp),
      };
      ped.angle = lp ? Math.atan2(lp.corners[corner].y - y, lp.corners[corner].x - x) : (opts && opts.angle) || 0;
      if (opts && opts.angle != null) ped.angle = opts.angle;
      if (opts && opts.state) { ped.state = opts.state; ped.stateT = opts.stateT || rr(5, 8); }
      ped.target = {
        x: ped.x, y: ped.y, r: 10, team: 'civ', alive: true, car: null, ped,
        onHit: (dmg, bullet) => { this._hitPed(ped, dmg, bullet); },
      };
      if (NC.Combat && typeof NC.Combat.addTarget === 'function') {
        try { NC.Combat.addTarget(ped.target); } catch (e) { /* ignore */ }
      }
      this.peds.push(ped);
      return ped;
    },

    _spawnPedOffscreen() {
      if (!this.loops.length) this._refreshLoops();
      if (!this.loops.length) return null;
      const ctr = this._camCentre();
      const pp = this._playerPos();
      // Prefer loops near the camera so the population stays local.
      const near = this.loops.slice().sort((a, b) => {
        const da = Math.hypot((a.x1 + a.x2) / 2 - ctr.x, (a.y1 + a.y2) / 2 - ctr.y);
        const db = Math.hypot((b.x1 + b.x2) / 2 - ctr.x, (b.y1 + b.y2) / 2 - ctr.y);
        return da - db;
      }).slice(0, 8);
      for (let attempt = 0; attempt < 40; attempt++) {
        const lp = pick(near.length && rng() < 0.75 ? near : this.loops);
        const pt = this._loopPoint(lp, rng());
        if (NC.Util && NC.Util.inView && NC.Util.inView(pt.x, pt.y, NC.Camera, 30)) continue;
        const dCtr = Math.hypot(pt.x - ctr.x, pt.y - ctr.y);
        if (dCtr > 880) continue;
        if (Math.hypot(pt.x - pp.x, pt.y - pp.y) < 130) continue;
        if (!this._free(pt.x, pt.y, 10)) continue;
        const res = this._resolve(pt.x, pt.y, 10);
        return this._makePed(res.x, res.y, { loop: lp });
      }
      return null;
    },

    _despawnPed(ped) {
      ped.alive = false;
      if (ped.target) {
        ped.target.alive = false;
        if (NC.Combat && typeof NC.Combat.removeTarget === 'function') {
          try { NC.Combat.removeTarget(ped.target); } catch (e) { /* ignore */ }
        }
      }
      const i = this.peds.indexOf(ped);
      if (i >= 0) this.peds.splice(i, 1);
    },

    _hitPed(ped, dmg, bullet) {
      if (!ped || !ped.alive || ped.state === 'down') return;
      ped.hp -= (dmg || 0);
      this._knockDown(ped, 'shot');
    },

    _knockDown(ped, cause, opts) {
      if (!ped || ped.state === 'down') return;      // one-time heat / event
      const wasAlive = ped.alive;
      const blamePlayer = !opts || opts.blamePlayer !== false;
      ped.state = 'down';
      ped.downT = 0;
      ped.alive = false;
      if (ped.target) ped.target.alive = false;
      ped.hp = 0;
      // Blood decal (capped).
      this.blood.push({ x: ped.x, y: ped.y, t: 0, r: rr(10, 16), seed: rng() * 1000 });
      if (this.blood.length > 40) this.blood.splice(0, this.blood.length - 40);
      if (wasAlive) {
        if (NC.Events && NC.Events.emit) {
          try { NC.Events.emit('crime:civilianKilled', { x: ped.x, y: ped.y, cause: cause || 'unknown', blamePlayer: !!blamePlayer }); } catch (e) { /* ignore */ }
        }
        if (blamePlayer) {
          try {
            if (NC.Police && typeof NC.Police.addHeat === 'function')
              NC.Police.addHeat(0.6, 'Civilian harmed');
            else if (NC.Police && typeof NC.Police.raise === 'function')
              NC.Police.raise(0.6, 'Civilian harmed');
          } catch (e) { /* ignore */ }
        }
      }
    },

    _panicAt(x, y, radius) {
      if (x == null || y == null) return;
      for (const ped of this.peds) {
        if (!ped.alive || ped.state === 'down') continue;
        const d = Math.hypot(ped.x - x, ped.y - y);
        if (d > radius) continue;
        this._startPanic(ped, x, y);
      }
    },

    _startPanic(ped, fromX, fromY) {
      if (!ped.alive || ped.state === 'down') return;
      if (rng() < 0.35) {
        ped.state = 'cower';
        ped.stateT = rr(3, 6);
      } else {
        ped.state = 'flee';
        ped.stateT = rr(5, 8);
        ped.fleeAngle = Math.atan2(ped.y - fromY, ped.x - fromX) + ped.fleeJitter;
        ped.fleeJitter = rr(-0.5, 0.5);
      }
      ped.stuckT = 0;
    },

    _resumeWalk(ped) {
      ped.state = 'walk';
      ped.stateT = 0;
      ped.stuckT = 0;
      ped._lx = ped.x; ped._ly = ped.y;
      const res = this._resolve(ped.x, ped.y, 10);
      ped.x = res.x; ped.y = res.y;
      const lp = this._nearestLoop(ped.x, ped.y);
      if (lp) {
        ped.loop = lp;
        // Walk toward nearest corner in current direction.
        let bd = Infinity, ci = 0;
        for (let i = 0; i < 4; i++) {
          const d = Math.hypot(lp.corners[i].x - ped.x, lp.corners[i].y - ped.y);
          if (d < bd) { bd = d; ci = i; }
        }
        ped.corner = ped.dir > 0 ? ci : ci;
      }
    },

    _onJacked(d) {
      if (!d || !d.hadDriver) return;
      const car = d.car;
      let cx = car && car.x, cy = car && car.y, ang = (car && car.angle) || 0;
      if (cx == null) { const p = this._playerPos(); cx = p.x; cy = p.y; }
      // Spawn the ejected driver on a side of the car, fleeing away from it.
      const side = rng() < 0.5 ? 1 : -1;
      const sx = cx + Math.cos(ang + Math.PI / 2) * 26 * side;
      const sy = cy + Math.sin(ang + Math.PI / 2) * 26 * side;
      const res = this._resolve(sx, sy, 10);
      const fleeA = Math.atan2(res.y - cy, res.x - cx) + rr(-0.4, 0.4);
      const ped = this._makePed(res.x, res.y, { temp: true, state: 'flee', stateT: rr(6, 8), angle: fleeA });
      ped.fleeAngle = fleeA;
    },

    _isOnRoad(x, y) {
      const C = NC.CFG;
      if (!C || !C.EW_Y || !C.NS_X) return false;
      const hw = (C.ROAD_HALF || 64) + 2;
      const ex = (C.ROAD_END_X || 3480) + 20;
      const ey = (C.ROAD_END_Y || 2480) + 20;
      for (let i = 0; i < C.EW_Y.length; i++) {
        const ry = C.EW_Y[i];
        if (Math.abs(y - ry) <= hw && x >= 20 && x <= ex) return true;
      }
      for (let i = 0; i < C.NS_X.length; i++) {
        const rx = C.NS_X[i];
        if (Math.abs(x - rx) <= hw && y >= 20 && y <= ey) return true;
      }
      return false;
    },

    // ---------------------------------------------------------- traffic --
    _lanePoint(horiz, idx, dir, along) {
      const C = NC.CFG;
      if (horiz) return { x: clamp(along, 60, C.ROAD_END_X - 20), y: C.EW_Y[idx] + dir * 28, angle: dir > 0 ? 0 : Math.PI };
      return { x: C.NS_X[idx] + (dir > 0 ? -28 : 28), y: clamp(along, 60, C.ROAD_END_Y - 20), angle: dir > 0 ? Math.PI / 2 : -Math.PI / 2 };
    },

    _spawnTrafficCar() {
      const V = NC.Vehicles;
      if (!V || typeof V.spawn !== 'function') return null;
      const C = NC.CFG;
      const ctr = this._camCentre();
      const pp = this._playerPos();
      const cam = NC.Camera || { x: ctr.x - C.VIEW_W / 2, y: ctr.y - C.VIEW_H / 2 };
      const makeTraffic = (pt) => {
        if (NC.Util && NC.Util.inView && NC.Util.inView(pt.x, pt.y, NC.Camera, 60)) return null;
        if (Math.hypot(pt.x - pp.x, pt.y - pp.y) < 220) return null;
        let inInter = false;
        if (pt.horiz) {
          for (const nx of C.NS_X) { if (Math.abs(pt.x - nx) < 96) { inInter = true; break; } }
        } else {
          for (const ey of C.EW_Y) { if (Math.abs(pt.y - ey) < 96) { inInter = true; break; } }
        }
        if (inInter) return null;
        if (!this._free(pt.x, pt.y, 22)) return null;
        for (const o of this._vehicleList()) {
          if (o && o.x != null && Math.hypot(o.x - pt.x, o.y - pt.y) < 70) return null;
        }
        const kind = pick(CIVIL_KINDS);
        const self = this;
        const data = { traffic: { horiz: pt.horiz, idx: pt.idx, dir: pt.dir, desiredSpeed: rr(95, 135), born: this._time, life: rr(25, 40), stuckT: 0, lx: pt.x, ly: pt.y, recycle: false } };
        const ai = { update(dt, car) { self._trafficAI(dt, car); } };
        let car = null;
        try { car = V.spawn({ kind, x: pt.x, y: pt.y, angle: pt.angle, owner: 'traffic', driver: 'civilian', ai, data }); } catch (e) { car = null; }
        if (!car) return null;
        if (!car.data) car.data = data;
        if (!car.data.traffic) car.data.traffic = data.traffic;
        car.data.traffic.lx = car.x; car.data.traffic.ly = car.y;
        this.cars.push(car);
        return car;
      };

      for (let attempt = 0; attempt < 70; attempt++) {
        const horiz = rng() < 0.5;
        const dir = rng() < 0.5 ? 1 : -1;
        let pt;
        if (horiz) {
          const idx = Math.floor(rng() * C.EW_Y.length);
          const y = C.EW_Y[idx] + dir * 28;
          const viewL = cam.x - 40, viewR = cam.x + C.VIEW_W + 40;
          const minX = Math.max(80, ctr.x - 950), maxX = Math.min(C.ROAD_END_X - 80, ctr.x + 950);
          const ranges = [];
          if (minX < viewL) ranges.push([minX, Math.min(viewL, maxX)]);
          if (viewR < maxX) ranges.push([Math.max(viewR, minX), maxX]);
          if (!ranges.length) continue;
          const seg = pick(ranges);
          if (seg[1] - seg[0] < 20) continue;
          const along = rr(seg[0], seg[1]);
          pt = { x: clamp(along, 80, C.ROAD_END_X - 80), y, angle: dir > 0 ? 0 : Math.PI, horiz: true, idx, dir };
        } else {
          const idx = Math.floor(rng() * C.NS_X.length);
          const x = C.NS_X[idx] + (dir > 0 ? -28 : 28);
          const viewT = cam.y - 40, viewB = cam.y + C.VIEW_H + 40;
          const minY = Math.max(80, ctr.y - 950), maxY = Math.min(C.ROAD_END_Y - 80, ctr.y + 950);
          const ranges = [];
          if (minY < viewT) ranges.push([minY, Math.min(viewT, maxY)]);
          if (viewB < maxY) ranges.push([Math.max(viewB, minY), maxY]);
          if (!ranges.length) continue;
          const seg = pick(ranges);
          if (seg[1] - seg[0] < 20) continue;
          const along = rr(seg[0], seg[1]);
          pt = { x, y: clamp(along, 80, C.ROAD_END_Y - 80), angle: dir > 0 ? Math.PI / 2 : -Math.PI / 2, horiz: false, idx, dir };
        }
        const car = makeTraffic(pt);
        if (car) return car;
      }

      // Fallback: any valid lane point offscreen-ish and reasonably near.
      for (let attempt = 0; attempt < 40; attempt++) {
        const horiz = rng() < 0.5;
        const dir = rng() < 0.5 ? 1 : -1;
        const idx = Math.floor(rng() * (horiz ? C.EW_Y.length : C.NS_X.length));
        const along = horiz ? rr(100, C.ROAD_END_X - 100) : rr(100, C.ROAD_END_Y - 100);
        const pt = horiz
          ? { x: along, y: C.EW_Y[idx] + dir * 28, angle: dir > 0 ? 0 : Math.PI, horiz: true, idx, dir }
          : { x: C.NS_X[idx] + (dir > 0 ? -28 : 28), y: along, angle: dir > 0 ? Math.PI / 2 : -Math.PI / 2, horiz: false, idx, dir };
        if (Math.hypot(pt.x - ctr.x, pt.y - ctr.y) > 1100) continue;
        const car = makeTraffic(pt);
        if (car) return car;
      }
      return null;
    },

    _trafficAI(dt, car) {
      if (!car || car.dead || car.driver !== 'civilian') return;
      const tr = car.data && car.data.traffic;
      if (!tr) return;
      const C = NC.CFG, U = NC.Util;
      const idx = tr.idx | 0;
      if (tr.horiz && (idx < 0 || idx >= C.EW_Y.length)) { tr.recycle = true; return; }
      if (!tr.horiz && (idx < 0 || idx >= C.NS_X.length)) { tr.recycle = true; return; }
      // Target lane point ahead (steers gently back to lane after collisions).
      let laneX, laneY;
      const ahead = 150;
      if (tr.horiz) {
        laneY = C.EW_Y[idx] + tr.dir * 28;
        laneX = car.x + tr.dir * ahead;
      } else {
        laneX = C.NS_X[idx] + (tr.dir > 0 ? -28 : 28);
        laneY = car.y + tr.dir * ahead;
      }
      let desiredAng = Math.atan2(laneY - car.y, laneX - car.x);
      let desired = tr.desiredSpeed;

      // Road end: mark recycle (handled next Civilians.update, outside Vehicles loop).
      if ((tr.horiz && ((tr.dir > 0 && car.x > C.ROAD_END_X - 90) || (tr.dir < 0 && car.x < 90))) ||
          (!tr.horiz && ((tr.dir > 0 && car.y > C.ROAD_END_Y - 90) || (tr.dir < 0 && car.y < 90))))
        tr.recycle = true;

      const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
      const cspeed = car.speed || 0;

      // Slow for a vehicle ahead in the same lane/direction.
      for (const o of this._vehicleList()) {
        if (!o || o === car || o.dead || o.x == null) continue;
        const rx = o.x - car.x, ry = o.y - car.y;
        const fwd = rx * fx + ry * fy;
        if (fwd < 0 || fwd > 96) continue;
        const lat = Math.abs(rx * -fy + ry * fx);
        if (lat > 28) continue;
        const odir = (o.angle != null) ? (Math.cos(o.angle) * fx + Math.sin(o.angle) * fy) : 1;
        if (odir < 0.5) continue;              // oncoming: ignore for following
        const os = o.speed || 0;
        if (fwd < 44) desired = 0;
        else desired = Math.min(desired, Math.max(0, os * 0.85));
      }
      // Yield for pedestrians ahead / crossing in front (civilian AI only).
      // Use a speed-based lookahead and a generous lateral margin so cars
      // stop for people in-lane or stepping across the road, not just a
      // narrow centerline. Peds safely on the sidewalk are outside this box.
      const lookAhead = clamp(60 + Math.abs(cspeed) * 0.65 + (desired > 0 ? 20 : 0), 70, 170);
      const latLimit = (car.h || 22) * 0.5 + 20;
      for (const ped of this.peds) {
        if (!ped.alive || ped.state === 'down') continue;
        const rx = ped.x - car.x, ry = ped.y - car.y;
        const fwd = rx * fx + ry * fy;
        const lat = Math.abs(rx * -fy + ry * fx);

        // Ped in the lane / crossing path ahead.
        if (fwd >= -8 && fwd < lookAhead && lat < latLimit) { desired = 0; break; }

        // Ped close to the front bumper/corner (stepping into path).
        if (fwd >= -6 && fwd < 42 && lat < latLimit + 10) { desired = 0; break; }

        // Ped on the road surface ahead (crosswalk/street crossing case).
        // This catches fleeing or crossing peds that are not perfectly centered.
        if (fwd >= -10 && fwd < lookAhead + 10 && lat < (car.w || 44) * 0.5 + 26) {
          if (this._isOnRoad(ped.x, ped.y)) { desired = 0; break; }
        }
      }

      // Stuck detection -> recycle next Civilians.update.
      const moved = U && U.dist ? U.dist(car.x, car.y, tr.lx, tr.ly) : Math.hypot(car.x - tr.lx, car.y - tr.ly);
      if (desired > 30 && Math.abs(cspeed) < 10 && moved < 1.5) tr.stuckT += dt;
      else tr.stuckT = Math.max(0, tr.stuckT - dt * 2);
      tr.lx = car.x; tr.ly = car.y;
      if (tr.stuckT > 2.5) tr.recycle = true;

      const diff = U && U.angleDiff ? U.angleDiff(car.angle, desiredAng) : Math.atan2(Math.sin(desiredAng - car.angle), Math.cos(desiredAng - car.angle));
      const ctrl = car.controls || (car.controls = { throttle: 0, steer: 0, brake: 0, handbrake: false });
      ctrl.steer = clamp(diff / 0.55, -1, 1);
      ctrl.handbrake = false;
      if (desired <= 1) { ctrl.throttle = 0; ctrl.brake = cspeed > 4 ? 1 : 0; }
      else if (cspeed < desired) { ctrl.throttle = clamp((desired - cspeed) / 90, 0.15, 1); ctrl.brake = 0; }
      else { ctrl.throttle = 0; ctrl.brake = cspeed > desired + 18 ? 0.8 : 0; }
    },

    _maintainTraffic() {
      const V = NC.Vehicles;
      const ctr = this._camCentre();
      const list = this._vehicleList();
      for (let i = this.cars.length - 1; i >= 0; i--) {
        const car = this.cars[i];
        // Driver changed (jacked/sold/etc.): stop tracking, never reclaim.
        if (!car || car.dead || car.driver !== 'civilian') { this.cars.splice(i, 1); continue; }
        if (list.length && list.indexOf(car) < 0) { this.cars.splice(i, 1); continue; }
        const tr = car.data && car.data.traffic;
        const dCtr = Math.hypot(car.x - ctr.x, car.y - ctr.y);
        const age = tr ? (this._time - tr.born) : 0;
        const offscreen = !(NC.Util && NC.Util.inView && NC.Util.inView(car.x, car.y, NC.Camera, 40));
        const recycle = (tr && tr.recycle) || dCtr > 1000 || (offscreen && tr && age > tr.life) || (offscreen && dCtr > 820);
        if (recycle) {
          this.cars.splice(i, 1);
          if (V && typeof V.remove === 'function') { try { V.remove(car); } catch (e) { /* ignore */ } }
        }
      }
      if (V && typeof V.spawn === 'function') {
        const deficit = TARGET_CARS - this.cars.length;
        const budget = deficit > 4 ? 2 : 1; // fill faster when depleted
        for (let n = 0; n < budget && this.cars.length < TARGET_CARS; n++) {
          if (!this._spawnTrafficCar()) break;
        }
      }
    },

    // ------------------------------------------------------------- misc --
    ensurePopulated() {
      this._refreshLoops();
      let alive = 0;
      for (const p of this.peds) if (p.alive) alive++;
      // Spawn up to 2 peds/frame; initial reset fills over subsequent frames.
      let toSpawn = Math.min(2, TARGET_PEDS - alive);
      while (toSpawn-- > 0) { if (!this._spawnPedOffscreen()) break; }
      this._maintainTraffic();
    },

    getCounts() {
      let alivePeds = 0, downPeds = 0;
      for (const p of this.peds) { if (p.state === 'down') downPeds++; else if (p.alive) alivePeds++; }
      return {
        peds: this.peds.length,
        alivePeds, downPeds,
        cars: this.cars.length,
        trafficCars: this.cars.length,
        blood: this.blood.length,
        targetPeds: TARGET_PEDS,
        targetCars: TARGET_CARS,
      };
    },

    // ------------------------------------------------------------ update --
    update(dt) {
      if (!(dt > 0)) dt = 0;
      dt = Math.min(dt, 0.05);
      this._time += dt;
      this.ensurePopulated();

      const ctr = this._camCentre();
      const playerCars = this._playerCars();
      const heat = this._heat();
      const cops = heat >= 1 ? this._copPositions() : [];
      const pp = this._playerPos();

      for (const b of this.blood) b.t += dt;
      while (this.blood.length && this.blood[0].t > 30) this.blood.shift();
      if (this.blood.length > 40) this.blood.splice(0, this.blood.length - 40);

      for (let i = this.peds.length - 1; i >= 0; i--) {
        const ped = this.peds[i];
        const dCtr = Math.hypot(ped.x - ctr.x, ped.y - ctr.y);

        if (ped.state === 'down') {
          ped.downT += dt;
          if (ped.downT > 10) { this._despawnPed(ped); continue; }
          if (ped.target) { ped.target.x = ped.x; ped.target.y = ped.y; }
          continue;
        }
        if (!ped.alive) { this._despawnPed(ped); continue; }

        // Panic triggers: fast player car nearby, wanted + cop nearby.
        let panicked = false;
        for (const pc of playerCars) {
          if (!pc || pc.dead) continue;
          const spd = Math.abs(pc.speed || 0);
          if (spd > 70 && Math.hypot(ped.x - pc.x, ped.y - pc.y) < 115) { panicked = true; break; }
        }
        if (!panicked && heat >= 1 && cops.length) {
          for (const c of cops) if (Math.hypot(ped.x - c.x, ped.y - c.y) < 260) { panicked = true; break; }
        }
        if (panicked && ped.state !== 'flee' && ped.state !== 'cower') {
          this._startPanic(ped, pp.x, pp.y);
        } else if (panicked && ped.state === 'walk') {
          this._startPanic(ped, pp.x, pp.y);
        }

        const prevX = ped.x, prevY = ped.y;
        if (ped.state === 'idle') {
          ped.stateT -= dt;
          if (ped.stateT <= 0) ped.state = 'walk';
        } else if (ped.state === 'cower') {
          ped.stateT -= dt;
          ped.walkPhase += dt * 2;
          if (ped.stateT <= 0) this._resumeWalk(ped);
        } else if (ped.state === 'flee') {
          ped.stateT -= dt;
          const a = ped.fleeAngle + Math.sin(this._time * 3 + ped.id) * 0.25;
          const mx = Math.cos(a) * ped.fleeSpeed * dt, my = Math.sin(a) * ped.fleeSpeed * dt;
          const res = this._resolve(ped.x + mx, ped.y + my, 10);
          ped.x = res.x; ped.y = res.y;
          ped.angle = a;
          ped.walkPhase += dt * 13;
          if (res.hit) { ped.fleeAngle += (rng() < 0.5 ? 1 : -1) * rr(0.7, 1.4); }
          if (ped.stateT <= 0) this._resumeWalk(ped);
        } else { // walk along loop
          const lp = ped.loop;
          if (!lp) { this._resumeWalk(ped); }
          else {
            const tgt = lp.corners[ped.corner];
            const dx = tgt.x - ped.x, dy = tgt.y - ped.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 7) {
              ped.corner = (ped.corner + ped.dir + 4) % 4;
              if (rng() < 0.12) { ped.state = 'idle'; ped.stateT = rr(1, 3); ped.angle = Math.atan2(dy, dx); }
            } else {
              const step = Math.min(dist, ped.speed * dt);
              const res = this._resolve(ped.x + dx / dist * step, ped.y + dy / dist * step, 10);
              ped.x = res.x; ped.y = res.y;
              ped.angle = Math.atan2(dy, dx);
              ped.walkPhase += dt * (ped.speed / 9);
            }
          }
        }

        // Stuck detection while walking/fleeing (solid nudged the path).
        const moved = Math.hypot(ped.x - prevX, ped.y - prevY);
        if ((ped.state === 'walk' || ped.state === 'flee') && moved < 0.6) {
          ped.stuckT += dt;
          if (ped.stuckT > 1.2) {
            ped.stuckT = 0;
            if (ped.state === 'flee') ped.fleeAngle += Math.PI * rr(0.5, 1);
            else { ped.dir *= -1; ped.corner = (ped.corner + ped.dir + 4) % 4; }
          }
        } else ped.stuckT = 0;

        if (ped.target) { ped.target.x = ped.x; ped.target.y = ped.y; ped.target.alive = ped.alive; }

        // Despawn far offscreen non-temp peds (temp drivers despawn when far too).
        if (dCtr > 900 && !(NC.Util && NC.Util.inView && NC.Util.inView(ped.x, ped.y, NC.Camera, 20))) {
          this._despawnPed(ped);
          continue;
        }
      }

      // Car run-over: any fast car can hit peds (player-driven cars also add heat/crime).
      // Rect-distance to car body < ~14px and fast. (Centre-distance <20px also qualifies.)
      const hitCars = this._vehicleList();
      for (let ci = 0; ci < hitCars.length; ci++) {
        const car = hitCars[ci];
        if (!car || car.dead) continue;
        const spd = Math.abs(car.speed || 0);
        if (spd <= 55) continue;
        const ca = car.angle || 0;
        const cos = Math.cos(-ca), sin = Math.sin(-ca);
        const hw = ((car.w || 44)) / 2;
        const hh = ((car.h || 22)) / 2;
        // Quick reject radius based on car size.
        const rr2 = (hw + 16) * (hw + 16);
        const isPlayerCar = (car.driver === 'player') || !!(NC.Player && NC.Player.inCar === car);
        for (let pi = 0; pi < this.peds.length; pi++) {
          const ped = this.peds[pi];
          if (!ped || !ped.alive || ped.state === 'down') continue;
          const dx = ped.x - car.x, dy = ped.y - car.y;
          if (dx * dx + dy * dy > rr2) continue;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const qx = clamp(lx, -hw, hw), qy = clamp(ly, -hh, hh);
          const rd = Math.hypot(lx - qx, ly - qy);
          if (rd < 14 || Math.hypot(dx, dy) < 20) {
            this._knockDown(ped, 'car', { blamePlayer: isPlayerCar });
          }
        }
      }
    },

    // -------------------------------------------------------------- draw --
    draw(ctx, cam, t) {
      if (!ctx) return;
      const c = cam || NC.Camera;
      const U = NC.Util;
      const rain = this._rain();
      ctx.save();

      // Blood decals under everything.
      for (const b of this.blood) {
        if (U && !U.inView(b.x, b.y, c, 60)) continue;
        const a = clamp(1 - b.t / 30, 0, 0.85);
        ctx.globalAlpha = a;
        ctx.fillStyle = '#5e1620';
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.r * 1.5, b.r, 0.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#7c1d28';
        ctx.beginPath();
        ctx.ellipse(b.x - b.r * 0.5, b.y + b.r * 0.3, b.r * 0.6, b.r * 0.4, 1.1, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const ped of this.peds) {
        if (U && !U.inView(ped.x, ped.y, c, 70)) continue;
        this._drawPed(ctx, ped, t || 0, rain);
      }
      ctx.restore();
    },

    _drawPed(ctx, ped, t, rain) {
      const down = ped.state === 'down';
      const cower = ped.state === 'cower';
      const flee = ped.state === 'flee';
      let alpha = 1;
      if (down) alpha = clamp(1 - Math.max(0, ped.downT - 8) / 2, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ped.x, ped.y);

      // Shadow.
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(2, 4, down ? 15 : 10, down ? 7 : 6, 0, 0, Math.PI * 2); ctx.fill();

      ctx.rotate(ped.angle || 0);
      const bob = (ped.state === 'walk' || flee) ? Math.sin(ped.walkPhase) * 1.6 : 0;
      const swing = (ped.state === 'walk' || flee) ? Math.sin(ped.walkPhase) : 0;

      if (down) {
        // Fallen body: elongated coat along heading, head at front.
        ctx.fillStyle = ped.coat;
        ctx.beginPath(); ctx.ellipse(0, 2, 15, 6.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ped.pants;
        ctx.fillRect(-14, -1, 7, 3); ctx.fillRect(-14, 3, 7, 3);
        ctx.fillStyle = ped.skin;
        ctx.beginPath(); ctx.arc(15, 1, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5e1620';
        ctx.beginPath(); ctx.ellipse(10, 3, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        return;
      }

      const squash = cower ? 0.78 : 1;
      // Legs (swinging).
      ctx.strokeStyle = ped.pants; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-1, -3); ctx.lineTo(-3 + swing * 4, -6);
      ctx.moveTo(-1, 3); ctx.lineTo(-3 - swing * 4, 6);
      ctx.stroke();
      // Arms. Fleeing: raised; cowering: over head; walking: swing.
      ctx.strokeStyle = ped.coat; ctx.lineWidth = 3.2;
      ctx.beginPath();
      if (cower) {
        ctx.moveTo(1, -4); ctx.lineTo(5, -2); ctx.lineTo(3, 1);
        ctx.moveTo(1, 4); ctx.lineTo(5, 2); ctx.lineTo(3, -1);
      } else if (flee) {
        ctx.moveTo(1, -4); ctx.lineTo(4, -9);
        ctx.moveTo(1, 4); ctx.lineTo(4, 9);
      } else {
        ctx.moveTo(1, -4); ctx.lineTo(3 - swing * 3, -7);
        ctx.moveTo(1, 4); ctx.lineTo(3 + swing * 3, 7);
      }
      ctx.stroke();
      // Coat body (top-down oval, slight bob offset).
      ctx.fillStyle = ped.coat;
      ctx.beginPath(); ctx.ellipse(bob * 0.4, 0, 9 * squash + 1, 6.2 * squash + 1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath(); ctx.ellipse(2, 0, 5, 3, 0, 0, Math.PI * 2); ctx.fill();
      // Head.
      ctx.fillStyle = ped.skin;
      ctx.beginPath(); ctx.arc(cower ? 3 : 4, 0, 4.2, 0, Math.PI * 2); ctx.fill();
      // Hat / hair.
      if (ped.hat === 1) {          // fedora
        ctx.fillStyle = ped.hatColor;
        ctx.beginPath(); ctx.ellipse(4, 0, 6.4, 6.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(4, 0, 3.6, 3.6, 0, 0, Math.PI * 2); ctx.fill();
      } else if (ped.hat === 2) {   // flat cap
        ctx.fillStyle = ped.hatColor;
        ctx.beginPath(); ctx.ellipse(5, 0, 5, 4.4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (ped.hat === 3) {   // hair bun
        ctx.fillStyle = ped.hatColor;
        ctx.beginPath(); ctx.arc(3, 0, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(-1, 0, 2.2, 0, Math.PI * 2); ctx.fill();
      } else {                      // short hair
        ctx.fillStyle = ped.hatColor;
        ctx.beginPath(); ctx.arc(3.4, 0, 3.4, 0, Math.PI * 2); ctx.fill();
      }
      // Umbrella (ahead of head) when raining.
      if (rain > 0.2 && ped.umbrella && ped.state !== 'flee') {
        ctx.strokeStyle = '#111'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(11, 0); ctx.stroke();
        ctx.fillStyle = 'rgba(18,22,30,0.92)';
        ctx.beginPath(); ctx.arc(12, 0, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(160,190,210,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(12, 0, 11, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    },
  };

})();
