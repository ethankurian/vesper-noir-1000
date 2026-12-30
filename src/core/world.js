/* Shared world geometry, landmarks, collision/solids registry.
 * Land is x:[0,3480] y:[0,2480]; Vesper Bay is east (x>3480) and south (y>2480).
 * Road grid centers: NS_X=[420,1080,1740,2400,3060], EW_Y=[360,980,1600,2220].
 * Road half-width 64, sidewalk 22 => building blocks start 86px from road centers. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const C = NC.CFG, U = NC.Util;

  // Interior city blocks (4 cols x 3 rows), 488 x 448 each.
  const BLOCKS = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const x = C.NS_X[c] + C.SIDEWALK_EDGE, y = C.EW_Y[r] + C.SIDEWALK_EDGE;
    BLOCKS.push({ c, r, x, y, w: C.NS_X[c + 1] - C.NS_X[c] - 2 * C.SIDEWALK_EDGE, h: C.EW_Y[r + 1] - C.EW_Y[r] - 2 * C.SIDEWALK_EDGE });
  }
  const blockAt = (c, r) => BLOCKS.find(b => b.c === c && b.r === r);

  // ---------------------------------------------------------------------------
  // Landmarks. Plot = whole reserved block/area where generic buildings must NOT spawn.
  // Buildings.js builds dedicated art + solids for each. Markers/spawn points are exact.
  // ---------------------------------------------------------------------------
  const LANDMARKS = {
    salYard: {
      id: 'salYard', name: "Sal's Scrapyard", short: 'SAL', kind: 'scrapyard',
      x: 165, y: 690, r: 95,
      plot: { x: 34, y: 492, w: 276, h: 366 },
      footprint: { x: 40, y: 500, w: 260, h: 350 },
      gate: { x: 300, y: 618, w: 34, h: 144 },
      saleRadius: 95,
      blurb: 'Chop shop. Sell stolen cars here.'
    },
    vesperGrand: {
      id: 'vesperGrand', name: 'Vesper Grand Hotel', short: 'HOTEL', kind: 'hotel',
      x: 1410, y: 640, r: 200,
      plot: blockAt(1, 0),
      footprint: { x: 1200, y: 470, w: 420, h: 290 },
      forecourt: { x: 1276, y: 786, w: 268, h: 108 },
      carSpawn: { x: 1410, y: 848, angle: Math.PI / 2 },
      blurb: 'Where Crane\'s money sleeps.'
    },
    firstMeridian: {
      id: 'firstMeridian', name: 'First Meridian Bank', short: 'BANK', kind: 'bank',
      x: 1410, y: 1280, r: 190,
      plot: blockAt(1, 1),
      footprint: { x: 1210, y: 1100, w: 400, h: 240 },
      marker: { x: 1410, y: 1392, r: 52 },
      blurb: 'Crane launders the pension fund here.'
    },
    harborSavings: {
      id: 'harborSavings', name: 'Harbor Savings', short: 'BANK', kind: 'bank',
      x: 750, y: 1890, r: 190,
      plot: blockAt(0, 2),
      footprint: { x: 570, y: 1720, w: 360, h: 230 },
      marker: { x: 750, y: 1996, r: 52 },
      blurb: 'Small bank, quiet vault, easy money.'
    },
    vesperTrust: {
      id: 'vesperTrust', name: 'Vesper Trust', short: 'BANK', kind: 'bank',
      x: 2730, y: 610, r: 190,
      plot: blockAt(3, 0),
      footprint: { x: 2550, y: 470, w: 360, h: 220 },
      marker: { x: 2730, y: 740, r: 52 },
      blurb: 'Old money. Older locks.'
    },
    vesperPD: {
      id: 'vesperPD', name: 'Vesper City PD', short: 'VCPD', kind: 'police',
      x: 2070, y: 650, r: 190,
      plot: blockAt(2, 0),
      footprint: { x: 1900, y: 470, w: 340, h: 260 },
      forecourt: { x: 1860, y: 772, w: 420, h: 120 },
      vanSpawn: { x: 2030, y: 840, angle: 0 },
      marker: { x: 2070, y: 762, r: 46 },
      blurb: 'Commissioner Crane\'s house of justice.'
    },
    pier9: {
      id: 'pier9', name: 'Pier 9 Warehouse', short: 'PIER 9', kind: 'warehouse',
      x: 2070, y: 1930, r: 190,
      plot: blockAt(2, 2),
      footprint: { x: 1900, y: 1700, w: 340, h: 230 },
      yard: { x: 1840, y: 1950, w: 460, h: 178 },
      marker: { x: 2070, y: 2038, r: 130 },
      blurb: 'Crane\'s collectors count his money here.'
    },
    lighthouse: {
      id: 'lighthouse', name: 'St. Jude Lighthouse', short: 'LIGHTHOUSE', kind: 'lighthouse',
      x: 2820, y: 1900, r: 240,
      plot: blockAt(3, 2),
      tower: { x: 2890, y: 1800, r: 58 },
      marker: { x: 2740, y: 2012, r: 96 },
      blurb: 'The last light before the bay. Crane picks the meeting spot.'
    },
    garage: {
      id: 'garage', name: "Mara's Garage", short: 'GARAGE', kind: 'garage',
      x: 175, y: 1190, r: 120,
      plot: { x: 60, y: 1120, w: 240, h: 170 },
      footprint: { x: 70, y: 1130, w: 210, h: 140 },
      door: { x: 280, y: 1208, w: 10, h: 56 }, // east wall opening/gate span (y 1208-1264)
      park: { x: 170, y: 1200, angle: 0 },
      entry: { x: 332, y: 1236, r: 42 },
      marker: { x: 170, y: 1200, r: 42 }, // park/interior point (map icon)
      blurb: 'A quiet lock-up. Park a hot car, keep it yours.'
    },
    bodyShop: {
      id: 'bodyShop', name: "Dockside Fix & Paint", short: 'FIX', kind: 'bodyShop',
      // Moved to west/mid block c0r1 (free) to avoid overlap with Vesper Trust (c3r0).
      x: 636, y: 1151, r: 130,
      plot: { x: 506, y: 1066, w: 260, h: 210 },
      footprint: { x: 516, y: 1076, w: 240, h: 150 },
      // Drive-in service bay: south wall opening around x 674-734 lets a car drive in.
      bay: { x: 664, y: 1136, w: 80, h: 88 },
      door: { x: 674, y: 1218, w: 60, h: 8 }, // south wall door/gap (closable)
      park: { x: 704, y: 1174, angle: -Math.PI / 2 },
      entry: { x: 704, y: 1264, r: 52 },
      marker: { x: 704, y: 1174, r: 52 }, // park/bay interior point (map icon)
      blurb: 'Cash paint, no questions. Lose the heat.'
    },
    militaryTank: {
      id: 'militaryTank', name: 'Fort Vesper Motor Pool', short: 'ARMY', kind: 'militaryTank',
      x: 2730, y: 140, r: 220,
      plot: { x: 2500, y: 18, w: 460, h: 248 },
      footprint: { x: 2520, y: 32, w: 420, h: 214 },
      gate: { x: 2520, y: 120, w: 6, h: 72 }, // west wall gap y 120-192 (matches fence line)
      gateEntry: { x: 2488, y: 156, r: 46 },
      marker: { x: 2488, y: 156, r: 46 },
      interior: { x: 2740, y: 140 },
      blurb: 'Restricted motor pool. Break in, steal a tank.'
    },
    militaryHeli: {
      id: 'militaryHeli', name: 'Vesper Helipad', short: 'HELIPAD', kind: 'militaryHeli',
      x: 3260, y: 1880, r: 200,
      plot: { x: 3148, y: 1692, w: 232, h: 430 },
      footprint: { x: 3160, y: 1704, w: 200, h: 360 },
      gate: { x: 3220, y: 2058, w: 72, h: 6 }, // south wall gap x 3220-3292 (matches fence line)
      gateEntry: { x: 3256, y: 2098, r: 40 },
      marker: { x: 3256, y: 2098, r: 40 },
      interior: { x: 3260, y: 1880 },
      blurb: 'Restricted helipad. Cut the fence, take the bird.'
    }
  };
  // Whole-block / edge reservations for generic buildings. Generic plots must not overlap these.
  const RESERVED = Object.values(LANDMARKS).map(l => l.plot).concat([
    { x: 0, y: 0, w: 3920, h: 0 } // no-op placeholder
  ]);

  // Side/story banks (Interactions.js owns vault state). First Meridian unlocks only in M3.
  const BANKS = [
    { id: 'firstMeridian', name: 'First Meridian Bank', reward: 260, story: true, requiresMission: 'm3', marker: LANDMARKS.firstMeridian.marker },
    { id: 'harborSavings', name: 'Harbor Savings', reward: 140, story: false, requiresMission: null, marker: LANDMARKS.harborSavings.marker },
    { id: 'vesperTrust', name: 'Vesper Trust', reward: 200, story: false, requiresMission: null, requiresAfter: 'm1', marker: LANDMARKS.vesperTrust.marker }
  ];

  // Generic buildable interior blocks (non-landmark): c0r0, c0r1, c1r2, c2r1, c3r1.
  const GENERIC_BLOCKS = [blockAt(0, 0), blockAt(0, 1), blockAt(1, 2), blockAt(2, 1), blockAt(3, 1)];

  const World = NC.World = {
    W: C.WORLD_W, H: C.WORLD_H,
    LAND_RIGHT: C.LAND_RIGHT, LAND_BOTTOM: C.LAND_BOTTOM,
    BLOCKS, GENERIC_BLOCKS, LANDMARKS, RESERVED, BANKS,
    solids: [],
    debugSolids: false,

    get landmarkList() { return Object.values(LANDMARKS); },
    getLandmark(id) { return LANDMARKS[id] || null; },
    landmarkAt(x, y) {
      for (const k in LANDMARKS) { const l = LANDMARKS[k]; const p = l.plot; if (U.pointInRect(x, y, p)) return l; }
      return null;
    },
    inReserved(x, y, w, h) {
      if (w == null) { for (const r of RESERVED) if (U.pointInRect(x, y, r)) return true; return false; }
      const r0 = { x, y, w, h };
      for (const r of RESERVED) if (U.rectsOverlap(r0, r, 2)) return true;
      return false;
    },

    // ---- Solids (buildings + solid landmark props). Registered by Buildings.init(). ----
    addSolid(rect, meta) {
      if (!rect) return null;
      const r = { x: +rect.x, y: +rect.y, w: +rect.w, h: +rect.h, meta: meta || {} };
      if (!(r.w > 0 && r.h > 0)) return null;
      World.solids.push(r);
      return r;
    },
    clearSolids() { World.solids.length = 0; },

    // ---- Geometry queries. ----
    // Walkable dock/pier surfaces that extend into the bay (visuals in Water.js).
    DOCKS: [
      { dir: 'E', at: 520, len: 260, w: 48 }, { dir: 'E', at: 1080, len: 330, w: 52 },
      { dir: 'E', at: 1640, len: 235, w: 46 }, { dir: 'E', at: 2160, len: 300, w: 50 },
      { dir: 'S', at: 700, len: 280, w: 48 }, { dir: 'S', at: 1650, len: 220, w: 46 },
      { dir: 'S', at: 2550, len: 315, w: 52 }, { dir: 'S', at: 3250, len: 190, w: 44 }
    ],
    isOnDock(x, y, pad) {
      pad = pad || 0;
      const LR = C.LAND_RIGHT, LB = C.LAND_BOTTOM;
      for (const p of World.DOCKS) {
        if (p.dir === 'E') {
          if (x >= LR - 8 - pad && x <= LR + p.len - 6 + pad && Math.abs(y - p.at) <= p.w / 2 + 6 + pad) return true;
        } else {
          if (y >= LB - 8 - pad && y <= LB + p.len - 6 + pad && Math.abs(x - p.at) <= p.w / 2 + 6 + pad) return true;
        }
      }
      return false;
    },
    // True when a point lies in the bay (east or south of the seawall). Docks are walkable exceptions.
    isWater(x, y) {
      if (!(x > C.LAND_RIGHT || y > C.LAND_BOTTOM)) return false;
      return !World.isOnDock(x, y, 0);
    },
    isLand(x, y) { return (x >= 0 && y >= 0 && x <= C.LAND_RIGHT && y <= C.LAND_BOTTOM) || World.isOnDock(x, y, 0); },
    // Keeps a circle center inside land bounds (docks allowed).
    clampToLand(x, y, r) {
      r = r || 0;
      const cx = U.clamp(x, r, C.WORLD_W - r);
      const cy = U.clamp(y, r, C.WORLD_H - r);
      if (World.isOnDock(cx, cy, -r)) return { x: cx, y: cy };
      return { x: U.clamp(cx, r, C.LAND_RIGHT - r), y: U.clamp(cy, r, C.LAND_BOTTOM - r) };
    },
    onPromenade(x, y) { return (x > C.ROAD_END_X || y > C.ROAD_END_Y) && x >= 0 && y >= 0 && x <= C.LAND_RIGHT && y <= C.LAND_BOTTOM; },

    // Resolve a circle (x,y,r) out of all solids and land bounds. Returns {x,y,hit}.
    resolveCircle(x, y, r) {
      r = r == null ? 10 : r;
      const solids = World.solids;
      let hit = false;
      const onDock = World.isOnDock(x, y, r + 2);
      // Clamp to land first (allow docks/promenade edges).
      if (x < r) { x = r; hit = true; }
      if (y < r) { y = r; hit = true; }
      if (!onDock) {
        if (x > C.LAND_RIGHT - r) { x = C.LAND_RIGHT - r; hit = true; }
        if (y > C.LAND_BOTTOM - r) { y = C.LAND_BOTTOM - r; hit = true; }
      } else {
        const maxX = C.WORLD_W - r, maxY = C.WORLD_H - r;
        if (x > maxX) { x = maxX; hit = true; }
        if (y > maxY) { y = maxY; hit = true; }
      }
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < solids.length; i++) {
          const s = solids[i];
          if (x + r < s.x || x - r > s.x + s.w || y + r < s.y || y - r > s.y + s.h) continue;
          const nx = U.clamp(x, s.x, s.x + s.w), ny = U.clamp(y, s.y, s.y + s.h);
          let dx = x - nx, dy = y - ny, d2 = dx * dx + dy * dy;
          if (d2 >= r * r) continue;
          hit = true;
          if (d2 > 1e-7) {
            const d = Math.sqrt(d2), push = r - d;
            x += (dx / d) * push; y += (dy / d) * push;
          } else {
            // Center is inside the rect: push out through nearest edge.
            const left = x - s.x, right = s.x + s.w - x, top = y - s.y, bottom = s.y + s.h - y;
            const m = Math.min(left, right, top, bottom);
            if (m === left) x = s.x - r; else if (m === right) x = s.x + s.w + r;
            else if (m === top) y = s.y - r; else y = s.y + s.h + r;
          }
        }
      }
      if (World.isOnDock(x, y, r + 2)) {
        x = U.clamp(x, r, C.WORLD_W - r); y = U.clamp(y, r, C.WORLD_H - r);
      } else {
        x = U.clamp(x, r, C.LAND_RIGHT - r); y = U.clamp(y, r, C.LAND_BOTTOM - r);
      }
      return { x, y, hit };
    },
    // Fast overlap test (no resolution) for a circle.
    circleHits(x, y, r) {
      if (x < r || y < r) return true;
      if ((x > C.LAND_RIGHT - r || y > C.LAND_BOTTOM - r) && !World.isOnDock(x, y, r + 2)) return true;
      for (let i = 0; i < World.solids.length; i++) {
        const s = World.solids[i];
        if (x + r < s.x || x - r > s.x + s.w || y + r < s.y || y - r > s.y + s.h) continue;
        const nx = U.clamp(x, s.x, s.x + s.w), ny = U.clamp(y, s.y, s.y + s.h);
        const dx = x - nx, dy = y - ny;
        if (dx * dx + dy * dy < r * r) return true;
      }
      return false;
    },
    pointInSolid(x, y) {
      for (let i = 0; i < World.solids.length; i++) { const s = World.solids[i]; if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s; }
      return null;
    },
    // Branchless-ish segment vs AABB (slab method). Used for bullets, LOS, chase AI.
    segmentHitsRect(x1, y1, x2, y2, r) {
      let tmin = 0, tmax = 1; const dx = x2 - x1, dy = y2 - y1;
      for (let axis = 0; axis < 2; axis++) {
        const p = axis === 0 ? x1 : y1, d = axis === 0 ? dx : dy;
        const lo = axis === 0 ? r.x : r.y, hi = axis === 0 ? r.x + r.w : r.y + r.h;
        if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; }
        else {
          let t1 = (lo - p) / d, t2 = (hi - p) / d;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
          if (tmin > tmax) return false;
        }
      }
      return true;
    },
    lineBlocked(x1, y1, x2, y2) {
      for (let i = 0; i < World.solids.length; i++) if (World.segmentHitsRect(x1, y1, x2, y2, World.solids[i])) return true;
      return false;
    },
    lineOfSight(x1, y1, x2, y2) { return !World.lineBlocked(x1, y1, x2, y2); },

    // ---- Road helpers (Roads.js refines isRoad / roadAt; these are geometry fallbacks). ----
    isRoad(x, y) { return !!World.roadGridAt(x, y); },
    roadGridAt(x, y) {
      const onH = x >= 0 && x <= C.ROAD_END_X && C.EW_Y.some(cy => Math.abs(y - cy) <= C.ROAD_HALF);
      const onV = y >= 0 && y <= C.ROAD_END_Y && C.NS_X.some(cx => Math.abs(x - cx) <= C.ROAD_HALF);
      return onH || onV;
    },
    isSidewalk(x, y) {
      if (World.isWater(x, y)) return false;
      const e = C.ROAD_HALF + C.SIDEWALK;
      const nearH = x >= 0 && x <= C.ROAD_END_X && C.EW_Y.some(cy => Math.abs(y - cy) <= e) && C.EW_Y.every(cy => Math.abs(y - cy) > C.ROAD_HALF);
      const nearV = y >= 0 && y <= C.ROAD_END_Y && C.NS_X.some(cx => Math.abs(x - cx) <= e) && C.NS_X.every(cx => Math.abs(x - cx) > C.ROAD_HALF);
      return (nearH || nearV) && !World.roadGridAt(x, y);
    },
    // Random navigable point on a road; used by police / civilians. Returns {x,y,angle,roadKind,roadIndex,dir}.
    randomRoadPoint(rng) {
      rng = rng || Math.random;
      const horiz = rng() < 0.5;
      if (horiz) {
        const yi = Math.floor(rng() * C.EW_Y.length), dir = rng() < 0.5 ? 1 : -1;
        const x = 140 + rng() * (C.ROAD_END_X - 280), y = C.EW_Y[yi] + dir * 28;
        return { x, y, angle: dir > 0 ? 0 : Math.PI, roadKind: 'h', roadIndex: yi, dir };
      }
      const xi = Math.floor(rng() * C.NS_X.length), dir = rng() < 0.5 ? 1 : -1;
      const y = 140 + rng() * (C.ROAD_END_Y - 280), x = C.NS_X[xi] - dir * 28;
      return { x, y, angle: dir > 0 ? Math.PI / 2 : -Math.PI / 2, roadKind: 'v', roadIndex: xi, dir };
    },
    // A road point roughly `minD..maxD` from (fromX,fromY), avoiding solids.
    randomRoadPointNear(fromX, fromY, minD, maxD, rng, avoidCameraPad) {
      rng = rng || Math.random;
      for (let i = 0; i < 60; i++) {
        const p = World.randomRoadPoint(rng);
        const d = U.dist(fromX, fromY, p.x, p.y);
        if (d < minD || d > maxD) continue;
        if (World.pointInSolid(p.x, p.y)) continue;
        if (avoidCameraPad && World.inCamera(p.x, p.y, avoidCameraPad)) continue;
        return p;
      }
      return null;
    },
    inCamera(x, y, pad) {
      pad = pad == null ? 60 : pad; const c = NC.Camera;
      return x >= c.x - pad && x <= c.x + C.VIEW_W + pad && y >= c.y - pad && y <= c.y + C.VIEW_H + pad;
    },
    // Nearest point on a road centerline/lane, used by AI.
    nearestRoadPoint(x, y) {
      let best = null, bd = Infinity;
      C.EW_Y.forEach((cy, i) => { const px = U.clamp(x, 20, C.ROAD_END_X - 20); const d = Math.abs(y - cy); if (d < bd) { bd = d; best = { x: px, y: cy, roadKind: 'h', roadIndex: i }; } });
      C.NS_X.forEach((cx, i) => { const py = U.clamp(y, 20, C.ROAD_END_Y - 20); const d = Math.abs(x - cx); if (d < bd) { bd = d; best = { x: cx, y: py, roadKind: 'v', roadIndex: i }; } });
      return best;
    }
  };
})();
