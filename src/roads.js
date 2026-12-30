/* VESPER NOIR: 1000 — roads & ground (NC.Roads).
 * Classic script, no imports. Paints the entire land base, then sidewalks,
 * asphalt, markings and seeded street detail. Caller draws in world space;
 * if no world transform is present, drawGround applies -(cam) itself.
 * Contract: docs/CONTRACTS.md §4 Roads. */
(function () {
  'use strict';
  var NC = window.NC = window.NC || {};
  var C = NC.CFG || {};
  var U = NC.Util || {};
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  if (!U.clamp) U.clamp = clamp;

  var NS_X = (C.NS_X || [420, 1080, 1740, 2400, 3060]).slice();
  var EW_Y = (C.EW_Y || [360, 980, 1600, 2220]).slice();
  var NS_NAMES = (C.NS_NAMES || ["Sal's Lane", 'Meridian Ave', 'Cathedral Ave', 'Harbor Ave', 'Eastpoint Rd']).slice();
  var EW_NAMES = (C.EW_NAMES || ['Northgate Ave', 'Merchant Row', 'Ledger Avenue', 'Dockside Drive']).slice();
  var LAND_R = C.LAND_RIGHT || 3480, LAND_B = C.LAND_BOTTOM || 2480;
  var WORLD_W = C.WORLD_W || 3920, WORLD_H = C.WORLD_H || 2960;
  var HALF = C.ROAD_HALF || 64, SW = C.SIDEWALK || 22, EDGE = HALF + SW; // 86
  var ROAD_END_X = C.ROAD_END_X || 3400, ROAD_END_Y = C.ROAD_END_Y || 2400;
  var VIEW_W = C.VIEW_W || 1280, VIEW_H = C.VIEW_H || 720;
  var TAU = Math.PI * 2;

  // Intervals along an axis between crossing-road influence bands (±EDGE).
  function midIntervals(centers, end) {
    var out = [], start = 0;
    for (var i = 0; i < centers.length; i++) {
      out.push([start, centers[i] - EDGE]);
      start = centers[i] + EDGE;
    }
    out.push([start, end]);
    return out.filter(function (iv) { return iv[1] > iv[0] + 8; });
  }
  var NS_INTERVALS = midIntervals(EW_Y, ROAD_END_Y);   // along NS roads
  var EW_INTERVALS = midIntervals(NS_X, ROAD_END_X);   // along EW roads

  function rngFn(rng) {
    if (!rng) return Math.random;
    if (typeof rng === 'function') return rng;
    if (typeof rng.random === 'function') return rng.random.bind(rng);
    if (typeof rng.next === 'function') return rng.next.bind(rng);
    return Math.random;
  }
  function seeded(seed) {
    if (U.seeded) return U.seeded(seed);
    var s = (seed >>> 0) || 1;
    var fn = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    fn.range = function (a, b) { return a + fn() * (b - a); };
    return fn;
  }
  function hash2(x, y, s) {
    if (U.hash) return U.hash(x, y, s);
    var h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((s | 0) + 11, 362437)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // ---- analytics helpers -------------------------------------------------
  function nsIndexAt(x) { for (var i = 0; i < NS_X.length; i++) if (Math.abs(x - NS_X[i]) <= HALF) return i; return -1; }
  function ewIndexAt(y) { for (var i = 0; i < EW_Y.length; i++) if (Math.abs(y - EW_Y[i]) <= HALF) return i; return -1; }
  function nsSidewalkAt(x) { for (var i = 0; i < NS_X.length; i++) { var d = Math.abs(x - NS_X[i]); if (d > HALF && d <= EDGE) return i; } return -1; }
  function ewSidewalkAt(y) { for (var i = 0; i < EW_Y.length; i++) { var d = Math.abs(y - EW_Y[i]); if (d > HALF && d <= EDGE) return i; } return -1; }

  var Roads = NC.Roads = {
    NS_X: NS_X, EW_Y: EW_Y, NS_NAMES: NS_NAMES, EW_NAMES: EW_NAMES,
    ROAD_HALF: HALF, SIDEWALK: SW, SIDEWALK_EDGE: EDGE,
    t: 0, _sheen: 0.7, _segments: null, _details: null, _inited: false,

    init: function () {
      this.t = 0;
      this._buildSegments();
      this._buildDetails();
      this._inited = true;
    },
    reset: function () { this.init(); },
    update: function (dt) {
      this.t += (dt > 0 ? dt : 0);
      var rain = 0.6;
      try {
        if (NC.Weather && NC.Weather.getState) { var s = NC.Weather.getState(); if (s && typeof s.rain === 'number') rain = s.rain; }
      } catch (e) { /* weather optional */ }
      this._sheen = clamp(0.35 + rain * 0.6, 0.35, 1);
    },

    _buildSegments: function () {
      var segs = [], i, j, iv;
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) {
        iv = NS_INTERVALS[j];
        segs.push({
          id: 'v' + i + '-' + j, kind: 'v', roadKind: 'v', index: i, nsIndex: i, ewIndex: null,
          name: NS_NAMES[i], center: NS_X[i],
          x: NS_X[i] - HALF, y: iv[0], w: HALF * 2, h: iv[1] - iv[0],
          from: iv[0], to: iv[1], length: iv[1] - iv[0], mid: (iv[0] + iv[1]) / 2
        });
      }
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) {
        iv = EW_INTERVALS[j];
        segs.push({
          id: 'h' + i + '-' + j, kind: 'h', roadKind: 'h', index: i, nsIndex: null, ewIndex: i,
          name: EW_NAMES[i], center: EW_Y[i],
          x: iv[0], y: EW_Y[i] - HALF, w: iv[1] - iv[0], h: HALF * 2,
          from: iv[0], to: iv[1], length: iv[1] - iv[0], mid: (iv[0] + iv[1]) / 2
        });
      }
      this._segments = segs;
    },

    _buildDetails: function () {
      var rng = seeded(20260928);
      var rnd = rng.range ? function (a, b) { return rng.range(a, b); } : function (a, b) { return a + rng() * (b - a); };
      var D = this._details = {
        stains: [], oil: [], cracks: [], sheens: [], manholes: [], drains: [],
        parking: [], arrows: [], labels: []
      };
      var i, j, iv, a, b, x, y;

      // Damp land stains (drawn on base/blocks, under roads).
      for (i = 0; i < 110; i++) {
        D.stains.push({ x: rnd(30, LAND_R - 30), y: rnd(30, LAND_B - 30), rx: rnd(50, 190), ry: rnd(30, 120), rot: rnd(0, TAU), a: rnd(0.03, 0.08), light: rng() < 0.3 });
      }
      // On-road detail: place on a random road, random lane offset, mid-block.
      function roadPoint(lane) {
        if (rng() < 0.5) {
          var yi = Math.floor(rng() * EW_Y.length), s = NS_INTERVALS[Math.floor(rng() * NS_INTERVALS.length)];
          return { x: rnd(s[0] + 20, s[1] - 20), y: EW_Y[yi] + lane * rnd(12, 30), horiz: true };
        }
        var xi = Math.floor(rng() * NS_X.length), t = EW_INTERVALS[Math.floor(rng() * EW_INTERVALS.length)];
        return { x: NS_X[xi] + lane * rnd(12, 30), y: rnd(t[0] + 20, t[1] - 20), horiz: false };
      }
      for (i = 0; i < 70; i++) { var p = roadPoint(rng() < 0.5 ? -1 : 1); D.oil.push({ x: p.x, y: p.y, rx: rnd(14, 42), ry: rnd(8, 22), rot: rnd(0, TAU), a: rnd(0.14, 0.3) }); }
      for (i = 0; i < 80; i++) {
        var q = roadPoint(rng() < 0.5 ? -1 : 1), pts = [[q.x, q.y]];
        var ang = q.horiz ? (rng() < 0.5 ? 0 : Math.PI) + rnd(-0.4, 0.4) : (rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + rnd(-0.4, 0.4);
        var n = 3 + Math.floor(rng() * 3), cx2 = q.x, cy2 = q.y;
        for (j = 1; j < n; j++) { ang += rnd(-0.7, 0.7); cx2 += Math.cos(ang) * rnd(10, 26); cy2 += Math.sin(ang) * rnd(10, 26); pts.push([cx2, cy2]); }
        D.cracks.push({ pts: pts, a: rnd(0.2, 0.4) });
      }
      for (i = 0; i < 90; i++) {
        var s2 = roadPoint(rng() < 0.5 ? -1 : 1);
        D.sheens.push({ x: s2.x, y: s2.y, horiz: s2.horiz, len: rnd(70, 210), w: rnd(8, 20), ph: rnd(0, TAU), a: rnd(0.04, 0.1) });
      }
      for (i = 0; i < 46; i++) { var m = roadPoint(rng() < 0.5 ? -1 : 1); D.manholes.push({ x: m.x, y: m.y }); }
      // Storm drains hugging the curb (just inside the road edge).
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) {
        iv = NS_INTERVALS[j]; if (iv[1] - iv[0] < 160) continue;
        if (rng() < 0.75) D.drains.push({ x: NS_X[i] + (rng() < 0.5 ? -1 : 1) * (HALF - 5), y: rnd(iv[0] + 40, iv[1] - 40), horiz: false });
      }
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) {
        iv = EW_INTERVALS[j]; if (iv[1] - iv[0] < 160) continue;
        if (rng() < 0.75) D.drains.push({ x: rnd(iv[0] + 40, iv[1] - 40), y: EW_Y[i] + (rng() < 0.5 ? -1 : 1) * (HALF - 5), horiz: true });
      }
      // Parking bays next to curbs (driving lane ends at ±43, bays ±44..±63).
      function baysAlong(horizontal, center, iv) {
        var start = iv[0] + 18 + Math.floor(rng() * 40);
        for (var pos = start; pos + 56 < iv[1] - 10; pos += 72) {
          if (rng() < 0.42) {
            if (horizontal) D.parking.push({ x: pos, y: center - 63, w: 56, h: 19 });
            else D.parking.push({ x: center - 63, y: pos, w: 19, h: 56 });
          }
          if (rng() < 0.42) {
            if (horizontal) D.parking.push({ x: pos, y: center + 44, w: 56, h: 19 });
            else D.parking.push({ x: center + 44, y: pos, w: 19, h: 56 });
          }
        }
      }
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) baysAlong(false, NS_X[i], NS_INTERVALS[j]);
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) baysAlong(true, EW_Y[i], EW_INTERVALS[j]);

      // Turn/straight arrows on right-hand approaches (~130px before a crossing).
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < EW_Y.length; j++) {
        var cx3 = NS_X[i], cy3 = EW_Y[j];
        if (rng() < 0.55) D.arrows.push({ x: cx3 - 28, y: cy3 - EDGE - 52, angle: Math.PI / 2 });   // southbound
        if (rng() < 0.55) D.arrows.push({ x: cx3 + 28, y: cy3 + EDGE + 52, angle: -Math.PI / 2 });  // northbound
        if (rng() < 0.55) D.arrows.push({ x: cx3 - EDGE - 52, y: cy3 + 28, angle: 0 });              // eastbound
        if (rng() < 0.55) D.arrows.push({ x: cx3 + EDGE + 52, y: cy3 - 28, angle: Math.PI });        // westbound
      }
      // Stencilled street-name labels, one per mid-block segment.
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) {
        a = NS_INTERVALS[j][0]; b = NS_INTERVALS[j][1];
        D.labels.push({ x: NS_X[i] - 28, y: (a + b) / 2, angle: -Math.PI / 2, text: NS_NAMES[i] });
      }
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) {
        a = EW_INTERVALS[j][0]; b = EW_INTERVALS[j][1];
        D.labels.push({ x: (a + b) / 2, y: EW_Y[i] + 30, angle: 0, text: EW_NAMES[i] });
      }
      x = y = 0; // (void)
    },

    // ---- query API ---------------------------------------------------------
    isRoad: function (x, y) {
      if (x >= 0 && x <= ROAD_END_X && ewIndexAt(y) >= 0) return true;
      if (y >= 0 && y <= ROAD_END_Y && nsIndexAt(x) >= 0) return true;
      return false;
    },
    isSidewalk: function (x, y) {
      if (x < 0 || y < 0 || x > LAND_R || y > LAND_B) return false;
      if (this.isRoad(x, y)) return false;
      if (y <= ROAD_END_Y && nsSidewalkAt(x) >= 0) return true;
      if (x <= ROAD_END_X && ewSidewalkAt(y) >= 0) return true;
      return false;
    },
    roadAt: function (x, y) {
      var ni = (y >= 0 && y <= ROAD_END_Y) ? nsIndexAt(x) : -1;
      var ei = (x >= 0 && x <= ROAD_END_X) ? ewIndexAt(y) : -1;
      if (ni >= 0 && ei >= 0) return {
        kind: 'intersection', index: null, nsIndex: ni, ewIndex: ei,
        center: { x: NS_X[ni], y: EW_Y[ei] }, x: NS_X[ni], y: EW_Y[ei],
        name: NS_NAMES[ni] + ' & ' + EW_NAMES[ei]
      };
      if (ei >= 0) return { kind: 'h', index: ei, nsIndex: null, ewIndex: ei, center: EW_Y[ei], name: EW_NAMES[ei] };
      if (ni >= 0) return { kind: 'v', index: ni, nsIndex: ni, ewIndex: null, center: NS_X[ni], name: NS_NAMES[ni] };
      var sw = null, si = -1;
      if (y <= ROAD_END_Y && (si = nsSidewalkAt(x)) >= 0) sw = { kind: 'sidewalk', index: si, roadKind: 'v', nsIndex: si, ewIndex: null, center: NS_X[si], name: NS_NAMES[si] };
      else if (x <= ROAD_END_X && (si = ewSidewalkAt(y)) >= 0) sw = { kind: 'sidewalk', index: si, roadKind: 'h', nsIndex: null, ewIndex: si, center: EW_Y[si], name: EW_NAMES[si] };
      return sw;
    },
    getStreetName: function (x, y) {
      var r = this.roadAt(x, y);
      return r ? r.name : null;
    },
    getRoadSegments: function () {
      if (!this._segments) this._buildSegments();
      return this._segments;
    },
    randomRoadPoint: function (rng) {
      var rand = rngFn(rng);
      for (var attempt = 0; attempt < 10; attempt++) {
        var horiz = rand() < 0.5, p = null;
        if (horiz) {
          var yi = clamp(Math.floor(rand() * EW_Y.length), 0, EW_Y.length - 1);
          var dirH = rand() < 0.5 ? 1 : -1; // +1 eastbound (right-hand: y = EW+28)
          p = {
            x: 140 + rand() * (ROAD_END_X - 280), y: EW_Y[yi] + dirH * 28,
            angle: dirH > 0 ? 0 : Math.PI, roadKind: 'h', roadIndex: yi, dir: dirH,
            name: EW_NAMES[yi]
          };
        } else {
          var xi = clamp(Math.floor(rand() * NS_X.length), 0, NS_X.length - 1);
          var dirV = rand() < 0.5 ? 1 : -1; // +1 southbound (right-hand: x = NS-28)
          p = {
            x: NS_X[xi] - dirV * 28, y: 140 + rand() * (ROAD_END_Y - 280),
            angle: dirV > 0 ? Math.PI / 2 : -Math.PI / 2, roadKind: 'v', roadIndex: xi, dir: dirV,
            name: NS_NAMES[xi]
          };
        }
        // Keep spawns out of intersection boxes where possible.
        var bad = false;
        for (var i = 0; i < NS_X.length && !bad; i++) for (var j = 0; j < EW_Y.length; j++) {
          if (Math.abs(p.x - NS_X[i]) < EDGE + 14 && Math.abs(p.y - EW_Y[j]) < EDGE + 14) { bad = true; break; }
        }
        if (!bad || attempt === 9) return p;
      }
      return null;
    },

    // ---- drawing -------------------------------------------------------------
    drawGround: function (ctx, cam, t) {
      if (!this._inited) this.init();
      if (typeof t === 'number') this.t = t;
      cam = cam || NC.Camera || { x: 0, y: 0, ox: 0, oy: 0 };
      var vx0 = (cam.x || 0) - 140, vy0 = (cam.y || 0) - 140;
      var vx1 = (cam.x || 0) + VIEW_W + 140, vy1 = (cam.y || 0) + VIEW_H + 140;
      function inView(x, y, pad) { pad = pad || 0; return x >= vx0 - pad && x <= vx1 + pad && y >= vy0 - pad && y <= vy1 + pad; }
      function hits(x, y, w, h) { return x < vx1 && x + w > vx0 && y < vy1 && y + h > vy0; }

      ctx.save();
      // Apply world transform only when the caller has not already done so.
      try {
        var tr = ctx.getTransform ? ctx.getTransform() : null;
        if (tr && Math.abs(tr.e) < 0.5 && Math.abs(tr.f) < 0.5 && ((cam.x || 0) !== 0 || (cam.y || 0) !== 0)) {
          ctx.translate(-(cam.x + (cam.ox || 0)), -(cam.y + (cam.oy || 0)));
        }
      } catch (e) { /* getTransform unsupported: assume caller translated */ }

      var D = this._details, i, j, k, rect;

      // 1) Land base (clipped to land ∩ view so bay water east/south is untouched).
      var lx0 = Math.max(0, vx0), ly0 = Math.max(0, vy0);
      var lx1 = Math.min(LAND_R, vx1), ly1 = Math.min(LAND_B, vy1);
      if (lx1 > lx0 && ly1 > ly0) {
        ctx.fillStyle = '#141a22';
        ctx.fillRect(lx0, ly0, lx1 - lx0, ly1 - ly0);
        // Block interiors + edge strips, hashed damp tones.
        var blocks = (NC.World && NC.World.BLOCKS) || null;
        if (!blocks) {
          blocks = [];
          for (var r = 0; r < 3; r++) for (var c = 0; c < 4; c++) blocks.push({
            c: c, r: r, x: NS_X[c] + EDGE, y: EW_Y[r] + EDGE,
            w: NS_X[c + 1] - NS_X[c] - 2 * EDGE, h: EW_Y[r + 1] - EW_Y[r] - 2 * EDGE
          });
        }
        for (i = 0; i < blocks.length; i++) {
          var b = blocks[i];
          if (!hits(b.x, b.y, b.w, b.h)) continue;
          var hsh = hash2(b.c != null ? b.c : i, b.r != null ? b.r : 0, 77);
          ctx.fillStyle = hsh < 0.33 ? '#171e27' : (hsh < 0.66 ? '#19212c' : '#161d25');
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }
        var strips = [
          { x: 0, y: 0, w: NS_X[0] - EDGE, h: LAND_B },                    // west edge
          { x: NS_X[NS_X.length - 1] + EDGE, y: 0, w: LAND_R - NS_X[NS_X.length - 1] - EDGE, h: LAND_B }, // east (promenade base)
          { x: 0, y: 0, w: LAND_R, h: EW_Y[0] - EDGE },                    // north edge
          { x: 0, y: EW_Y[EW_Y.length - 1] + EDGE, w: LAND_R, h: LAND_B - EW_Y[EW_Y.length - 1] - EDGE }  // south
        ];
        for (i = 0; i < strips.length; i++) {
          if (!hits(strips[i].x, strips[i].y, strips[i].w, strips[i].h)) continue;
          ctx.fillStyle = hash2(i, 9, 31) < 0.5 ? '#171e27' : '#18202a';
          ctx.fillRect(Math.max(strips[i].x, lx0), Math.max(strips[i].y, ly0),
            Math.min(strips[i].x + strips[i].w, lx1) - Math.max(strips[i].x, lx0),
            Math.min(strips[i].y + strips[i].h, ly1) - Math.max(strips[i].y, ly0));
        }
        // Damp stains.
        for (i = 0; i < D.stains.length; i++) {
          var st = D.stains[i];
          if (!inView(st.x, st.y, st.rx)) continue;
          ctx.save(); ctx.translate(st.x, st.y); ctx.rotate(st.rot);
          ctx.globalAlpha = st.a; ctx.fillStyle = st.light ? '#8fa3b8' : '#05080c';
          ctx.beginPath(); ctx.ellipse(0, 0, st.rx, st.ry, 0, 0, TAU); ctx.fill();
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }

      // 2) Promenade along the east & south waterfronts.
      this._drawPromenade(ctx, vx0, vy0, vx1, vy1);

      // 3) Sidewalks (full bands; asphalt + rounded corners paint over joins).
      ctx.fillStyle = '#333a44';
      for (i = 0; i < NS_X.length; i++) {
        rect = { x: NS_X[i] - EDGE, y: 0, w: EDGE * 2, h: ROAD_END_Y };
        if (hits(rect.x, rect.y, rect.w, rect.h)) ctx.fillRect(Math.max(rect.x, lx0), Math.max(rect.y, ly0),
          Math.min(rect.x + rect.w, lx1) - Math.max(rect.x, lx0), Math.min(rect.y + rect.h, ly1) - Math.max(rect.y, ly0));
      }
      for (i = 0; i < EW_Y.length; i++) {
        rect = { x: 0, y: EW_Y[i] - EDGE, w: ROAD_END_X, h: EDGE * 2 };
        if (hits(rect.x, rect.y, rect.w, rect.h)) ctx.fillRect(Math.max(rect.x, lx0), Math.max(rect.y, ly0),
          Math.min(rect.x + rect.w, lx1) - Math.max(rect.x, lx0), Math.min(rect.y + rect.h, ly1) - Math.max(rect.y, ly0));
      }
      // Sidewalk slab joints (per mid-block interval, culled range).
      ctx.fillStyle = 'rgba(220,228,238,0.07)';
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) {
        var ivv = NS_INTERVALS[j], off = (i * 17 + j * 29) % 44;
        for (var yy = ivv[0] + off; yy < ivv[1]; yy += 44) {
          if (yy < vy0 - 20 || yy > vy1 + 20) continue;
          ctx.fillRect(NS_X[i] - EDGE, yy, SW, 1); ctx.fillRect(NS_X[i] + HALF, yy, SW, 1);
        }
      }
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) {
        var ivh = EW_INTERVALS[j], off2 = (i * 23 + j * 31) % 44;
        for (var xx = ivh[0] + off2; xx < ivh[1]; xx += 44) {
          if (xx < vx0 - 20 || xx > vx1 + 20) continue;
          ctx.fillRect(xx, EW_Y[i] - EDGE, 1, SW); ctx.fillRect(xx, EW_Y[i] + HALF, 1, SW);
        }
      }

      // 4) Asphalt.
      for (i = 0; i < NS_X.length; i++) {
        if (!hits(NS_X[i] - HALF, 0, HALF * 2, ROAD_END_Y)) continue;
        for (j = 0; j < NS_INTERVALS.length; j++) {
          var ivA = NS_INTERVALS[j];
          ctx.fillStyle = hash2(i, j, 5) < 0.5 ? '#1c2129' : '#1a2028';
          ctx.fillRect(NS_X[i] - HALF, Math.max(0, ivA[0] - EDGE), HALF * 2,
            Math.min(ROAD_END_Y, ivA[1] + EDGE) - Math.max(0, ivA[0] - EDGE));
        }
        // segment through intersections (fills joins under cross streets cleanly)
        ctx.fillStyle = '#1b212a';
        ctx.fillRect(NS_X[i] - HALF, Math.max(0, vy0), HALF * 2, Math.min(ROAD_END_Y, vy1) - Math.max(0, vy0));
      }
      for (i = 0; i < EW_Y.length; i++) {
        if (!hits(0, EW_Y[i] - HALF, ROAD_END_X, HALF * 2)) continue;
        ctx.fillStyle = '#1b212a';
        ctx.fillRect(Math.max(0, vx0), EW_Y[i] - HALF, Math.min(ROAD_END_X, vx1) - Math.max(0, vx0), HALF * 2);
      }
      // Re-assert intersection squares (crisp joins, no sidewalk seams).
      ctx.fillStyle = '#1c222b';
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < EW_Y.length; j++) {
        if (!inView(NS_X[i], EW_Y[j], EDGE + 40)) continue;
        ctx.fillRect(NS_X[i] - HALF, EW_Y[j] - HALF, HALF * 2, HALF * 2);
      }

      // Wet sheen (animated, subtle) + oil.
      var sheenBase = this._sheen;
      for (i = 0; i < D.sheens.length; i++) {
        var sh = D.sheens[i];
        if (!inView(sh.x, sh.y, sh.len)) continue;
        var wa = sh.a * sheenBase * (0.75 + 0.25 * Math.sin(this.t * 0.6 + sh.ph));
        ctx.save(); ctx.translate(sh.x, sh.y); if (!sh.horiz) ctx.rotate(Math.PI / 2);
        ctx.globalAlpha = Math.max(0, wa); ctx.fillStyle = '#a8c4d8';
        ctx.beginPath(); ctx.ellipse(0, 0, sh.len / 2, sh.w, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      for (i = 0; i < D.oil.length; i++) {
        var ol = D.oil[i]; if (!inView(ol.x, ol.y, 60)) continue;
        ctx.save(); ctx.translate(ol.x, ol.y); ctx.rotate(ol.rot);
        ctx.globalAlpha = ol.a; ctx.fillStyle = '#070a0e';
        ctx.beginPath(); ctx.ellipse(0, 0, ol.rx, ol.ry, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = ol.a * 0.5; ctx.fillStyle = '#3d4c5e';
        ctx.beginPath(); ctx.ellipse(-ol.rx * 0.25, -ol.ry * 0.3, ol.rx * 0.4, ol.ry * 0.4, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Cracks.
      ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      for (i = 0; i < D.cracks.length; i++) {
        var cr = D.cracks[i];
        if (!inView(cr.pts[0][0], cr.pts[0][1], 90)) continue;
        ctx.strokeStyle = 'rgba(5,7,10,' + cr.a + ')';
        ctx.beginPath(); ctx.moveTo(cr.pts[0][0], cr.pts[0][1]);
        for (k = 1; k < cr.pts.length; k++) ctx.lineTo(cr.pts[k][0], cr.pts[k][1]);
        ctx.stroke();
      }

      // 5) Curbs along mid-block road edges.
      ctx.fillStyle = 'rgba(150,162,178,0.55)';
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < NS_INTERVALS.length; j++) {
        var ci = NS_INTERVALS[j];
        if (ci[1] < vy0 || ci[0] > vy1) continue;
        ctx.fillRect(NS_X[i] - HALF, Math.max(ci[0], vy0), 2, Math.min(ci[1], vy1) - Math.max(ci[0], vy0));
        ctx.fillRect(NS_X[i] + HALF - 2, Math.max(ci[0], vy0), 2, Math.min(ci[1], vy1) - Math.max(ci[0], vy0));
      }
      for (i = 0; i < EW_Y.length; i++) for (j = 0; j < EW_INTERVALS.length; j++) {
        var cj = EW_INTERVALS[j];
        if (cj[1] < vx0 || cj[0] > vx1) continue;
        ctx.fillRect(Math.max(cj[0], vx0), EW_Y[i] - HALF, Math.min(cj[1], vx1) - Math.max(cj[0], vx0), 2);
        ctx.fillRect(Math.max(cj[0], vx0), EW_Y[i] + HALF - 2, Math.min(cj[1], vx1) - Math.max(cj[0], vx0), 2);
      }

      // 6) Lane markings: double amber centre + dashed white at ±43.
      this._drawLaneLines(ctx, vx0, vy0, vx1, vy1);

      // Parking bays.
      ctx.strokeStyle = 'rgba(226,232,240,0.30)'; ctx.lineWidth = 1.5;
      for (i = 0; i < D.parking.length; i++) {
        var pb = D.parking[i];
        if (!hits(pb.x, pb.y, pb.w, pb.h)) continue;
        ctx.strokeRect(pb.x, pb.y, pb.w, pb.h);
      }

      // Manholes & storm drains.
      for (i = 0; i < D.manholes.length; i++) {
        var mh = D.manholes[i]; if (!inView(mh.x, mh.y, 24)) continue;
        ctx.fillStyle = '#12161d'; ctx.beginPath(); ctx.arc(mh.x, mh.y, 9, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(180,194,210,0.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(mh.x, mh.y, 9, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#232a34'; ctx.beginPath(); ctx.arc(mh.x, mh.y, 4.5, 0, TAU); ctx.fill();
      }
      for (i = 0; i < D.drains.length; i++) {
        var dr = D.drains[i]; if (!inView(dr.x, dr.y, 30)) continue;
        ctx.save(); ctx.translate(dr.x, dr.y); if (dr.horiz) ctx.rotate(Math.PI / 2);
        ctx.fillStyle = '#0b0f14'; ctx.fillRect(-2, -11, 4, 22);
        ctx.strokeStyle = 'rgba(160,175,192,0.5)'; ctx.lineWidth = 1;
        for (k = -8; k <= 8; k += 5) { ctx.beginPath(); ctx.moveTo(-2, k); ctx.lineTo(2, k); ctx.stroke(); }
        ctx.restore();
      }

      // 7) Intersections: rounded corners, crosswalks, stop bars.
      for (i = 0; i < NS_X.length; i++) for (j = 0; j < EW_Y.length; j++) {
        if (!inView(NS_X[i], EW_Y[j], EDGE + 90)) continue;
        this._drawIntersection(ctx, NS_X[i], EW_Y[j]);
      }

      // Turn arrows.
      for (i = 0; i < D.arrows.length; i++) {
        var ar = D.arrows[i]; if (!inView(ar.x, ar.y, 40)) continue;
        this._drawArrow(ctx, ar.x, ar.y, ar.angle);
      }

      // 8) Stencilled street-name labels.
      ctx.font = '600 11px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (i = 0; i < D.labels.length; i++) {
        var lb = D.labels[i]; if (!inView(lb.x, lb.y, 130)) continue;
        ctx.save(); ctx.translate(lb.x, lb.y); ctx.rotate(lb.angle);
        ctx.fillStyle = 'rgba(236,229,213,0.34)';
        ctx.fillText(lb.text.toUpperCase(), 0, 0);
        ctx.restore();
      }

      paths_land_edge: { // seawall / city-boundary edge line (land perimeter)
        ctx.strokeStyle = 'rgba(6,9,13,0.85)'; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(Math.max(0, vx0), clamp(0, vy0, vy1));
        ctx.lineTo(Math.min(LAND_R, vx1), clamp(0, vy0, vy1));
        ctx.moveTo(Math.max(0, vx0), clamp(LAND_B, vy0, vy1));
        ctx.lineTo(Math.min(LAND_R, vx1), clamp(LAND_B, vy0, vy1));
        ctx.moveTo(clamp(0, vx0, vx1), Math.max(0, vy0));
        ctx.lineTo(clamp(0, vx0, vx1), Math.min(LAND_B, vy1));
        ctx.moveTo(clamp(LAND_R, vx0, vx1), Math.max(0, vy0));
        ctx.lineTo(clamp(LAND_R, vx0, vx1), Math.min(LAND_B, vy1));
        ctx.stroke();
      }

      ctx.restore();
    },

    _drawPromenade: function (ctx, vx0, vy0, vx1, vy1) {
      var ex = ROAD_END_X; // east strip x: ex..LAND_R ; south strip y: ROAD_END_Y..LAND_B
      function clipFill(x0, y0, x1, y1) {
        var a = Math.max(x0, vx0, 0), b = Math.max(y0, vy0, 0);
        var c = Math.min(x1, vx1, LAND_R), d = Math.min(y1, vy1, LAND_B);
        if (c > a && d > b) ctx.fillRect(a, b, c - a, d - b);
        return { x0: a, y0: b, x1: c, y1: d };
      }
      ctx.fillStyle = '#273039';
      var pe = clipFill(ex, 0, LAND_R, LAND_B);          // east strip (clipped to view/land)
      var ps = clipFill(0, ROAD_END_Y, LAND_R, LAND_B);  // south strip
      // Paver joints.
      ctx.fillStyle = 'rgba(210,222,236,0.08)';
      var y;
      if (pe.x1 > pe.x0) for (y = 0; y <= LAND_B; y += 36) { if (y < vy0 - 10 || y > vy1 + 10) continue; ctx.fillRect(pe.x0, y, pe.x1 - pe.x0, 1); }
      if (ps.y1 > ps.y0) for (var x = 0; x <= LAND_R; x += 36) { if (x < vx0 - 10 || x > vx1 + 10) continue; ctx.fillRect(x, ps.y0, 1, ps.y1 - ps.y0); }
      // Seawall face + railing posts + lamp dots.
      ctx.fillStyle = '#0d1319';
      clipFill(LAND_R - 5, 0, LAND_R, LAND_B);
      clipFill(0, LAND_B - 5, LAND_R, LAND_B);
      ctx.strokeStyle = 'rgba(190,204,220,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(LAND_R - 14, Math.max(0, vy0)); ctx.lineTo(LAND_R - 14, Math.min(LAND_B, vy1));
      ctx.moveTo(Math.max(0, vx0), LAND_B - 14); ctx.lineTo(Math.min(LAND_R, vx1), LAND_B - 14);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200,214,228,0.4)';
      for (y = 24; y <= LAND_B; y += 52) { if (y < vy0 || y > vy1) continue; ctx.fillRect(LAND_R - 15.5, y, 3, 3); }
      for (x = 24; x <= LAND_R; x += 52) { if (x < vx0 || x > vx1) continue; ctx.fillRect(x, LAND_B - 15.5, 3, 3); }
      ctx.fillStyle = 'rgba(242,178,75,0.5)';
      for (y = 120; y <= LAND_B; y += 220) { if (y < vy0 || y > vy1) continue; ctx.beginPath(); ctx.arc(LAND_R - 24, y, 3, 0, TAU); ctx.fill(); }
      for (x = 120; x <= LAND_R; x += 220) { if (x < vx0 || x > vx1) continue; ctx.beginPath(); ctx.arc(x, LAND_B - 24, 3, 0, TAU); ctx.fill(); }
    },

    _drawLaneLines: function (ctx, vx0, vy0, vx1, vy1) {
      var i, j, iv, s, e, p;
      ctx.fillStyle = 'rgba(242,178,75,0.55)';
      // NS double amber.
      for (i = 0; i < NS_X.length; i++) {
        if (NS_X[i] < vx0 - 10 || NS_X[i] > vx1 + 10) continue;
        for (j = 0; j < NS_INTERVALS.length; j++) {
          iv = NS_INTERVALS[j]; s = Math.max(iv[0], vy0); e = Math.min(iv[1], vy1); if (e <= s) continue;
          ctx.fillRect(NS_X[i] - 4, s, 2.5, e - s); ctx.fillRect(NS_X[i] + 1.5, s, 2.5, e - s);
        }
      }
      for (i = 0; i < EW_Y.length; i++) {
        if (EW_Y[i] < vy0 - 10 || EW_Y[i] > vy1 + 10) continue;
        for (j = 0; j < EW_INTERVALS.length; j++) {
          iv = EW_INTERVALS[j]; s = Math.max(iv[0], vx0); e = Math.min(iv[1], vx1); if (e <= s) continue;
          ctx.fillRect(s, EW_Y[i] - 4, e - s, 2.5); ctx.fillRect(s, EW_Y[i] + 1.5, e - s, 2.5);
        }
      }
      // Dashed white at ±43 (lane/parking divider).
      ctx.fillStyle = 'rgba(232,238,244,0.42)';
      function dashVertical(x, a, b) {
        var start = a + (((Math.floor(a / 50) * 50) - a + 100) % 50);
        for (p = start; p < b; p += 50) ctx.fillRect(x - 1.5, p, 3, Math.min(28, b - p));
      }
      function dashHorizontal(y, a, b) {
        var start = a + (((Math.floor(a / 50) * 50) - a + 100) % 50);
        for (p = start; p < b; p += 50) ctx.fillRect(p, y - 1.5, Math.min(28, b - p), 3);
      }
      for (i = 0; i < NS_X.length; i++) {
        if (NS_X[i] < vx0 - 60 || NS_X[i] > vx1 + 60) continue;
        for (j = 0; j < NS_INTERVALS.length; j++) {
          iv = NS_INTERVALS[j]; s = Math.max(iv[0], vy0); e = Math.min(iv[1], vy1); if (e <= s) continue;
          dashVertical(NS_X[i] - 43, s, e); dashVertical(NS_X[i] + 43, s, e);
        }
      }
      for (i = 0; i < EW_Y.length; i++) {
        if (EW_Y[i] < vy0 - 60 || EW_Y[i] > vy1 + 60) continue;
        for (j = 0; j < EW_INTERVALS.length; j++) {
          iv = EW_INTERVALS[j]; s = Math.max(iv[0], vx0); e = Math.min(iv[1], vx1); if (e <= s) continue;
          dashHorizontal(EW_Y[i] - 43, s, e); dashHorizontal(EW_Y[i] + 43, s, e);
        }
      }
    },

    _drawIntersection: function (ctx, cx, cy) {
      var i, qx, qy;
      // Rounded sidewalk corners: asphalt-coloured curvilinear cut + curb arc.
      ctx.fillStyle = '#1c222b';
      ctx.strokeStyle = 'rgba(160,172,188,0.55)'; ctx.lineWidth = 2;
      for (qx = -1; qx <= 1; qx += 2) for (qy = -1; qy <= 1; qy += 2) {
        var ix = cx + qx * HALF, iy = cy + qy * HALF;
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ix + qx * 13, iy);
        ctx.quadraticCurveTo(ix, iy, ix, iy + qy * 13);
        ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(ix + qx * 13, iy);
        ctx.quadraticCurveTo(ix, iy, ix, iy + qy * 13);
        ctx.stroke();
      }
      // Crosswalks (zebra stripes, 4 approaches).
      ctx.fillStyle = 'rgba(232,238,244,0.62)';
      // North & south: cross the NS road (stripes run N–S, spaced along x).
      for (i = -HALF + 8; i < HALF - 8; i += 22) {
        ctx.fillRect(cx + i, cy - EDGE, 12, SW);       // north band
        ctx.fillRect(cx + i, cy + HALF, 12, SW);       // south band
      }
      // West & east: cross the EW road (stripes run E–W, spaced along y).
      for (i = -HALF + 8; i < HALF - 8; i += 22) {
        ctx.fillRect(cx - EDGE, cy + i, SW, 12);
        ctx.fillRect(cx + HALF, cy + i, SW, 12);
      }
      // Stop bars on right-hand entry lanes.
      ctx.fillStyle = 'rgba(240,244,248,0.75)';
      ctx.fillRect(cx - EDGE - 9, cy + 5, 6, 42);        // west approach (eastbound lane)
      ctx.fillRect(cx + EDGE + 3, cy - 47, 6, 42);       // east approach (westbound lane)
      ctx.fillRect(cx - 47, cy - EDGE - 9, 42, 6);       // north approach (southbound lane)
      ctx.fillRect(cx + 5, cy + EDGE + 3, 42, 6);        // south approach (northbound lane)
    },

    _drawArrow: function (ctx, x, y, angle) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.fillStyle = 'rgba(232,238,244,0.48)';
      ctx.fillRect(-16, -2.5, 17, 5);
      ctx.beginPath();
      ctx.moveTo(1, -8); ctx.lineTo(17, 0); ctx.lineTo(1, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    },

    drawMinimap: function (ctx, w, h, opts) {
      opts = opts || {};
      var dx = opts.x || 0, dy = opts.y || 0;
      var dw = opts.w || w || 210, dh = opts.h || h || 150;
      var sx = dw / WORLD_W, sy = dh / WORLD_H;
      ctx.save();
      ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip();
      ctx.fillStyle = '#0d2733'; ctx.fillRect(dx, dy, dw, dh); // bay
      // Land + blocks.
      ctx.fillStyle = '#1a212b';
      ctx.fillRect(dx, dy, LAND_R * sx, LAND_B * sy);
      ctx.fillStyle = '#212936';
      var blocks = (NC.World && NC.World.BLOCKS) || null;
      if (blocks) for (var i = 0; i < blocks.length; i++) {
        var b = blocks[i]; ctx.fillRect(dx + b.x * sx, dy + b.y * sy, b.w * sx, b.h * sy);
      }
      // Roads (asphalt strips with sidewalk halo on large maps).
      var halo = dw > 260 ? 2 : 0;
      ctx.fillStyle = dw > 260 ? '#39424f' : '#454f5e';
      for (i = 0; i < NS_X.length; i++) ctx.fillRect(dx + (NS_X[i] - HALF) * sx - halo * (dw > 260 ? 0 : 0), dy, HALF * 2 * sx, ROAD_END_Y * sy);
      for (i = 0; i < EW_Y.length; i++) ctx.fillRect(dx, dy + (EW_Y[i] - HALF) * sy, ROAD_END_X * sx, HALF * 2 * sy);
      if (dw > 260) {
        ctx.fillStyle = '#5a6575';
        for (i = 0; i < NS_X.length; i++) for (var j = 0; j < EW_Y.length; j++) ctx.fillRect(dx + (NS_X[i] - 10) * sx, dy + (EW_Y[j] - 10) * sy, 20 * sx, 20 * sy);
        ctx.font = '8px ui-monospace, Menlo, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillStyle = 'rgba(214,224,236,0.55)';
        for (i = 0; i < NS_X.length; i++) ctx.fillText(NS_NAMES[i], dx + (NS_X[i] + 70) * sx, dy + 12 * sy + i * 9);
        for (i = 0; i < EW_Y.length; i++) ctx.fillText(EW_NAMES[i], dx + 10 * sx, dy + (EW_Y[i] + 70) * sy);
      }
      // Promenade / seawall edge.
      ctx.fillStyle = 'rgba(242,178,75,0.7)';
      ctx.fillRect(dx + LAND_R * sx - 2, dy, 2, LAND_B * sy);
      ctx.fillRect(dx, dy + LAND_B * sy - 2, LAND_R * sx, 2);
      ctx.restore();
    }
  };

  // Common aliases some callers may probe for.
  Roads.draw = Roads.drawGround;
  Roads.getSegments = Roads.getRoadSegments;
})();
