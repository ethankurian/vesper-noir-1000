/* VESPER NOIR: 1000 — Buildings & landmarks (contract §4).
 * Owns all collision solids (via NC.World.addSolid in init) and all
 * building/landmark art. Static art is pre-rendered to offscreen sprite
 * canvases at init; neon flicker, lit-window flicker and the lighthouse
 * beam are drawn live. draw() is world-space (translates by -cam), called
 * after Roads and before entities. drawForeground() draws the beam above. */
(function () {
  'use strict';
  var NC = window.NC = window.NC || {};
  var C = NC.CFG, U = NC.Util;
  var TAU = Math.PI * 2;

  var B = NC.Buildings = {
    list: [],          // {x,y,w,h,kind,name} building records (minimap)
    warnings: [],      // validation problems found in init()
    _t: 0,
    _items: [],        // sprite render items (internal)
    _neons: [],        // dynamic neon signs (internal)
    update: function (dt) { B._t += (dt || 0); },
    reset: function () { B.init(); },
    init: init,
    draw: draw,
    drawForeground: drawForeground
  };

  // ---------------------------------------------------------------- palettes
  var ROOFS = ['#33333d', '#3d3230', '#2c3540', '#443a33', '#31383a', '#3a3040', '#2e3a3a', '#463b32'];
  var ROOF_HI = ['#454552', '#524240', '#3d4a58', '#5a4c40', '#424d4f', '#4d4055', '#3f4f4f', '#5d4e40'];
  var STONE = '#6e6659', STONE_HI = '#8a8172', STONE_DK = '#4c463e';
  var NEON_TEXTS = ['PAWN', 'DINER', 'LIQUOR', '24H', 'NOIR', 'VESPER', 'MOTEL', 'LOANS', 'HOTEL', 'CAFE', 'BAR', 'BOOKS'];
  var NEON_COLORS = ['#ff5da2', '#ffb347', '#6ee7ef', '#ffd166', '#ef4444', '#7CFC9A', '#c792ff', '#5df2ff'];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rr(g, x, y, w, h, r) {
    r = Math.min(r == null ? 5 : r, Math.abs(w) / 2, Math.abs(h) / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w - r, y + h);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function rect(g, x, y, w, h, fill) { g.fillStyle = fill; g.fillRect(x, y, w, h); }
  function circ(g, x, y, r, fill) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function hash01(a, b) { return U.hash(a | 0, b | 0, 777); }

  // ------------------------------------------------------------- sprite cache
  function makeSprite(x, y, w, h, pad, drawFn) {
    var cv = null;
    try { cv = document.createElement('canvas'); } catch (e) { cv = null; }
    if (!cv) return null;
    cv.width = Math.ceil(w + pad * 2); cv.height = Math.ceil(h + pad * 2);
    var g = cv.getContext('2d');
    g.translate(pad - x, pad - y); // draw in world coords
    drawFn(g);
    return { cv: cv, pad: pad, x: x, y: y, w: w, h: h };
  }

  function addItem(x, y, w, h, pad, drawFn) {
    var it = { x: x, y: y, w: w, h: h, pad: pad, drawFn: drawFn, sprite: makeSprite(x, y, w, h, pad, function (g) { drawFn(g); }) };
    B._items.push(it);
    return it;
  }

  function addRecord(rec, solid, meta) {
    rec.kind = rec.kind || 'building'; rec.name = rec.name || '';
    B.list.push(rec);
    if (solid !== false) NC.World.addSolid({ x: rec.x, y: rec.y, w: rec.w, h: rec.h }, meta || { kind: rec.kind, name: rec.name });
    return rec;
  }
  function addSolidRect(x, y, w, h, meta) { return NC.World.addSolid({ x: x, y: y, w: w, h: h }, meta || {}); }
  function addNeon(text, x, y, color, size, seed) {
    B._neons.push({ text: text, x: x, y: y, color: color, size: size || 13, seed: seed || 1 });
  }

  // ------------------------------------------------------- shared roof detail
  function roofSheen(g, x, y, w, h) { // wet diagonal sheen
    var gr = g.createLinearGradient(x, y, x + w * 0.7, y + h);
    gr.addColorStop(0, 'rgba(180,220,235,0.13)'); gr.addColorStop(0.45, 'rgba(180,220,235,0.02)');
    gr.addColorStop(1, 'rgba(0,0,0,0.14)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
  function roofDetail(g, x, y, w, h, rng, opts) {
    opts = opts || {};
    // skylights (some lit warm/cool)
    var ns = rng.int(1, 3);
    for (var i = 0; i < ns; i++) {
      var sw = rng.range(16, 34), sh = rng.range(12, 22);
      var sx = x + 12 + rng.range(0, Math.max(4, w - sw - 24)), sy = y + 12 + rng.range(0, Math.max(4, h - sh - 24));
      var lit = rng.chance(0.55);
      rect(g, sx - 2, sy - 2, sw + 4, sh + 4, '#1c2129');
      rect(g, sx, sy, sw, sh, lit ? (rng.chance(0.7) ? '#c98f3d' : '#7fb6bd') : '#2b4652');
      g.strokeStyle = 'rgba(10,14,20,0.7)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(sx + sw / 2, sy); g.lineTo(sx + sw / 2, sy + sh); g.stroke();
    }
    // AC units with fan circles
    var na = rng.int(1, 3);
    for (var a = 0; a < na; a++) {
      var aw = rng.range(18, 30), ah = rng.range(14, 22);
      var ax = x + 10 + rng.range(0, Math.max(4, w - aw - 20)), ay = y + 10 + rng.range(0, Math.max(4, h - ah - 52));
      rect(g, ax - 2, ay - 2, aw + 4, ah + 4, 'rgba(0,0,0,0.35)');
      rect(g, ax, ay, aw, ah, '#5b6672');
      circ(g, ax + aw / 2, ay + ah / 2, Math.min(aw, ah) * 0.3, '#333c46');
      g.strokeStyle = '#232a33'; g.lineWidth = 1;
      g.beginPath(); g.arc(ax + aw / 2, ay + ah / 2, Math.min(aw, ah) * 0.3, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(ax, ay + ah / 2); g.lineTo(ax + aw, ay + ah / 2); g.stroke();
    }
    // vents / pipes
    var nv = rng.int(2, 4);
    for (var v = 0; v < nv; v++) {
      var vx = x + 14 + rng.range(0, Math.max(4, w - 28)), vy = y + 14 + rng.range(0, Math.max(4, h - 60));
      circ(g, vx, vy, rng.range(3, 5.5), '#6b7684'); circ(g, vx, vy, 2, '#2c333d');
    }
    // roof hatch
    rect(g, x + w - 44, y + 12, 30, 22, 'rgba(0,0,0,0.28)');
    rect(g, x + w - 42, y + 14, 26, 18, '#39424e');
    // water tank (chunky silhouette)
    if (rng.chance(opts.tank == null ? 0.32 : opts.tank)) {
      var tx = x + 24 + rng.range(0, Math.max(4, w - 70)), ty = y + 24 + rng.range(0, Math.max(4, h - 90));
      circ(g, tx + 3, ty + 4, 15, 'rgba(0,0,0,0.4)');
      circ(g, tx, ty, 15, '#5d4a38'); circ(g, tx, ty, 12, '#6f5942'); circ(g, tx, ty, 6, '#4c3b2c');
      g.strokeStyle = '#3a2d20'; g.lineWidth = 1.5; g.beginPath(); g.arc(tx, ty, 12, 0, TAU); g.stroke();
    }
  }
  function windowBand(g, x, y, w, h, rng, flickers, seedBase) {
    // lit windows along a facade band; a few are registered to flicker live
    var cols = Math.max(2, Math.floor(w / 20));
    for (var i = 0; i < cols; i++) {
      var wx = x + 4 + i * (w - 12) / cols, ww = Math.min(12, (w - 12) / cols - 5);
      if (rng.chance(0.28)) { rect(g, wx, y + 2, ww, h - 4, '#141a22'); continue; }
      var warm = rng.chance(0.72);
      var col = warm ? (rng.chance(0.5) ? '#e8a94e' : '#f5c56b') : '#9fd4dd';
      rect(g, wx, y + 2, ww, h - 4, col);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(wx, y + 2, ww, 2);
      if (flickers && rng.chance(0.16)) flickers.push({ x: wx, y: y + 2, w: ww, h: h - 4, seed: (seedBase || 0) + i * 7.3 });
    }
  }
  function shadow(g, x, y, w, h) { // southeast drop shadow, drawn before body
    g.fillStyle = 'rgba(2,4,8,0.5)'; rr(g, x + 11, y + 13, w, h, 6); g.fill();
  }

  // ---------------------------------------------------------- generic building
  var KIND_POOL = ['store', 'apartment', 'warehouse', 'store', 'apartment', 'motel', 'diner', 'church', 'store', 'apartment', 'warehouse', 'pawn'];
  var KIND_NEON = { diner: 'DINER', church: 'VESPER', motel: 'MOTEL', pawn: 'PAWN', store: 'NOIR' };

  function drawGeneric(g, rec) {
    var x = rec.x, y = rec.y, w = rec.w, h = rec.h, rng = U.seeded(rec.seed);
    shadow(g, x, y, w, h);
    var base = ROOFS[rec.seed % ROOFS.length], hi = ROOF_HI[rec.seed % ROOF_HI.length];
    rr(g, x, y, w, h, 5); g.fillStyle = base; g.fill();
    // parapet + inner roof
    rr(g, x, y, w, h, 5); g.strokeStyle = hi; g.lineWidth = 5; g.stroke();
    rect(g, x + 6, y + 6, w - 12, h - 12, hi);
    rect(g, x + 9, y + 9, w - 18, h - 18, base);
    // brick course lines on parapet band
    g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1;
    for (var by = y + 8; by < y + h - 6; by += 13) { g.beginPath(); g.moveTo(x + 3, by); g.lineTo(x + w - 3, by); g.stroke(); }
    roofSheen(g, x + 9, y + 9, w - 18, h - 18);
    roofDetail(g, x, y, w, h, rng, {});
    // lit window bands: south (main facade) + east edge
    windowBand(g, x + 10, y + h - 22, w - 20, 13, rng, rec.flickers, rec.seed * 3);
    // storefront glass + door on south edge
    if (rec.kind === 'diner' || rec.kind === 'store' || rec.kind === 'pawn') {
      var gy = y + h - 36;
      rect(g, x + 14, gy, w - 28, 12, rng.chance(0.6) ? '#d99a44' : '#6fb6c4');
      g.fillStyle = 'rgba(8,12,18,0.85)';
      for (var mx = x + 26; mx < x + w - 20; mx += 22) g.fillRect(mx, gy, 2, 12);
      rect(g, x + w / 2 - 9, gy - 2, 18, 15, '#20262f');
      // striped awning, protrudes south (visual only, inside sprite pad)
      for (var aw = 0, ax = x + 12; ax < x + w - 12; ax += 16, aw++) {
        rect(g, ax, y + h, 16, 9, aw % 2 ? '#7c2d3a' : '#c9b896');
      }
      rect(g, x + 10, y + h + 8, w - 20, 2, 'rgba(0,0,0,0.35)');
    } else if (rec.kind === 'warehouse') {
      for (var dx = x + 18; dx < x + w - 50; dx += 56) { // loading doors
        rect(g, dx, y + h - 30, 42, 20, '#54606e'); g.strokeStyle = '#2c333d'; g.lineWidth = 1.5; g.strokeRect(dx, y + h - 30, 42, 20);
        g.beginPath(); for (var ly = y + h - 25; ly < y + h - 11; ly += 5) { g.moveTo(dx + 2, ly); g.lineTo(dx + 40, ly); } g.stroke();
      }
      // roof ridge lines
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 12, y + h / 2); g.lineTo(x + w - 12, y + h / 2); g.stroke();
    } else if (rec.kind === 'church') {
      // steep nave ridge + cross skylight + small steeple block at SE corner
      g.strokeStyle = '#17120e'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x + 14, y + h / 2); g.lineTo(x + w - 14, y + h / 2); g.stroke();
      g.strokeStyle = '#1d1f26'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 14, y + 14); g.lineTo(x + w - 14, y + h - 14); g.stroke();
      rect(g, x + w - 46, y + h - 44, 30, 30, STONE_DK);
      g.fillStyle = '#d8c690'; g.fillRect(x + w - 33, y + h - 40, 3, 14); g.fillRect(x + w - 37, y + h - 36, 11, 3);
      windowBand(g, x + 10, y + 10, w - 20, 12, rng, rec.flickers, rec.seed * 5 + 1);
    } else if (rec.kind === 'motel') {
      // balcony walkway along south + teal pool court in the middle
      rect(g, x + 16, y + h - 40, w - 32, 22, '#3c4654');
      g.strokeStyle = 'rgba(160,190,205,0.6)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x + 16, y + h - 20); g.lineTo(x + w - 16, y + h - 20); g.stroke();
      var pw = Math.min(90, w * 0.4), ph = Math.min(44, h * 0.32);
      rect(g, x + w / 2 - pw / 2 - 3, y + h / 2 - ph / 2 - 3, pw + 6, ph + 6, '#8b95a3');
      rect(g, x + w / 2 - pw / 2, y + h / 2 - ph / 2, pw, ph, '#2a7c86');
      g.fillStyle = 'rgba(190,240,245,0.5)'; g.fillRect(x + w / 2 - pw / 2 + 4, y + h / 2 - ph / 2 + 4, pw - 8, 4);
    } else { // apartment: extra window rows north/east + roof garden patch
      windowBand(g, x + 10, y + 11, w - 20, 12, rng, rec.flickers, rec.seed * 7 + 2);
      if (rng.chance(0.6)) {
        rect(g, x + 16, y + 16, rng.range(24, 44), rng.range(16, 28), '#2e4438');
        rect(g, x + 20, y + 20, 12, 10, '#3c5a48');
      }
    }
    // fire escape along south parapet band
    if (rec.kind !== 'church' && w > 90) {
      g.strokeStyle = '#14181f'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 14, y + h - 26); g.lineTo(x + w - 14, y + h - 26); g.stroke();
      for (var fx = x + 20; fx < x + w - 14; fx += 18) { g.beginPath(); g.moveTo(fx, y + h - 26); g.lineTo(fx + 8, y + h - 15); g.stroke(); }
    }
  }

  function drawDecoCar(g, x, y, w, h, color, angle) {
    g.save(); g.translate(x, y); g.rotate(angle || 0);
    rr(g, -w / 2, -h / 2, w, h, 6); g.fillStyle = color; g.fill();
    rr(g, -w / 2 + 7, -h / 2 + 3, w - 16, h - 6, 4); g.fillStyle = 'rgba(16,22,30,0.9)'; g.fill();
    rr(g, -w / 2 + 3, -h / 2 + 2, 6, h - 4, 2); g.fillStyle = 'rgba(160,210,220,0.55)'; g.fill();
    g.restore();
  }

  // -------------------------------------------------------- shop buildings
  // Dedicated, placed across the map (not clumped). Entrances are on the south
  // face; interaction dashed circles sit on the walkable pavement just outside.
  var SHOP_SITES = [
    {
      id: 'gunStore', kind: 'gunStore', name: 'Iron Sights Armory',
      short: 'GUN', color: '#ffd166',
      footprint: { x: 1200, y: 1740, w: 180, h: 120 },
      entrance: { x: 1290, y: 1886, r: 52 },
      label: 'GUN STORE', neon: '#ffb347', seed: 9101
    },
    {
      id: 'medicShop', kind: 'medic', name: 'Mercy Medical Clinic',
      short: 'MED', color: '#7dff9a',
      footprint: { x: 2680, y: 1120, w: 180, h: 130 },
      entrance: { x: 2770, y: 1276, r: 52 },
      label: 'MEDICAL', neon: '#7dff9a', seed: 9202
    },
    {
      id: 'carDealer', kind: 'dealer', name: 'Vesper Auto Sales',
      short: 'CAR', color: '#6ee7ef',
      footprint: { x: 530, y: 500, w: 190, h: 130 },
      entrance: { x: 625, y: 656, r: 58 },
      label: 'AUTO SALES', neon: '#6ee7ef', seed: 9303
    }
  ];
  B.shopSites = SHOP_SITES;

  function shopReservedRects() {
    // Reserve building + a front courtyard so the entrance stays walkable.
    return SHOP_SITES.map(function (s) {
      var f = s.footprint;
      return { x: f.x - 8, y: f.y - 8, w: f.w + 16, h: f.h + 56 }; // extra south clearance for entrance
    });
  }
  function overlapsAnyRect(x, y, w, h, rects, pad) {
    pad = pad || 0;
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (x < r.x + r.w + pad && x + w > r.x - pad && y < r.y + r.h + pad && y + h > r.y - pad) return true;
    }
    return false;
  }

  function drawShopBuilding(g, site) {
    var f = site.footprint, x = f.x, y = f.y, w = f.w, h = f.h;
    var rng = U.seeded(site.seed);
    var isMedic = site.kind === 'medic';
    var isGun = site.kind === 'gunStore';
    var isDealer = site.kind === 'dealer';
    var accent = isMedic ? '#4fbf74' : isGun ? '#b07a2a' : '#3a8fa0';
    var accent2 = isMedic ? '#2f7a52' : isGun ? '#6a4a1a' : '#255f73';
    var wall = isMedic ? '#d7d8d2' : isGun ? '#5a5550' : '#59636d';
    var wall2 = isMedic ? '#c2c5be' : isGun ? '#4a4541' : '#4a5560';

    // Front walk / entrance pad (outside the solid footprint, drawn as part of sprite)
    var ex = site.entrance.x, ey = site.entrance.y;
    rect(g, ex - 46, y + h, 92, 52, '#4b525a');
    g.strokeStyle = 'rgba(220,225,230,0.35)'; g.lineWidth = 1.5;
    g.strokeRect(ex - 46, y + h, 92, 52);
    // painted entry markers
    g.strokeStyle = isMedic ? 'rgba(125,255,154,0.55)' : isGun ? 'rgba(255,209,102,0.5)' : 'rgba(110,231,239,0.5)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(ex - 28, y + h + 6); g.lineTo(ex + 28, y + h + 6); g.stroke();
    g.beginPath(); g.moveTo(ex - 22, y + h + 14); g.lineTo(ex + 22, y + h + 14); g.stroke();
    // door mat / threshold
    rect(g, ex - 18, y + h - 2, 36, 8, '#2a2f36');

    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 6); g.fillStyle = wall; g.fill();
    rr(g, x + 6, y + 6, w - 12, h - 12, 4); g.fillStyle = wall2; g.fill();
    // roof
    rect(g, x + 10, y + 10, w - 20, h - 20, isMedic ? '#8a8f8a' : isGun ? '#3f3c39' : '#3f4a55');
    roofSheen(g, x + 10, y + 10, w - 20, h - 20);
    roofDetail(g, x, y, w, h, rng, { tank: isDealer ? 0.1 : 0 });

    // Facade sign band (south edge)
    signBand(g, x + 12, y + h - 34, w - 24, 22, isMedic ? '#173a2a' : isGun ? '#2a1a10' : '#122a36');
    // Accent stripe
    rect(g, x + 8, y + h - 40, w - 16, 4, accent);
    rect(g, x + 8, y + h - 10, w - 16, 3, accent2);

    // Entrance door on south facade
    rect(g, ex - 16, y + h - 16, 32, 16, '#1a2028');
    rect(g, ex - 13, y + h - 14, 11, 12, isMedic ? '#b9efe0' : isGun ? '#cfa86a' : '#9fd8e6');
    rect(g, ex + 2, y + h - 14, 11, 12, isMedic ? '#b9efe0' : isGun ? '#cfa86a' : '#9fd8e6');
    g.strokeStyle = '#11161d'; g.lineWidth = 1; g.strokeRect(ex - 16, y + h - 16, 32, 16);

    // Side windows
    windowBand(g, x + 14, y + h - 58, Math.max(20, ex - x - 44), 12, rng, null, 0);
    windowBand(g, ex + 30, y + h - 58, Math.max(20, x + w - (ex + 30) - 14), 12, rng, null, 0);

    if (isMedic) {
      // Medical cross on roof (big, readable)
      rect(g, x + w / 2 - 18, y + 34, 36, 36, '#edf3ee');
      rect(g, x + w / 2 - 5, y + 40, 10, 24, '#d64545');
      rect(g, x + w / 2 - 12, y + 47, 24, 10, '#d64545');
      // Red cross near entrance sign
      rect(g, x + 20, y + h - 30, 4, 14, '#ff6b6b');
      rect(g, x + 15, y + h - 25, 14, 4, '#ff6b6b');
      // Awning
      for (var aw = 0, ax = x + 18; ax < x + w - 18; ax += 14, aw++) rect(g, ax, y + h, 14, 7, aw % 2 ? '#d8efe3' : '#4ea876');
    } else if (isGun) {
      // Gun silhouette on roof/sign area
      rect(g, x + w / 2 - 34, y + 42, 70, 18, '#1f2329');
      rect(g, x + w / 2 - 30, y + 46, 46, 6, '#d0a45a'); // barrel/slide
      rect(g, x + w / 2 - 24, y + 52, 12, 16, '#8a6a42'); // grip
      rect(g, x + w / 2 + 8, y + 48, 12, 3, '#d0a45a');
      // Ammo crate props visual on roof edge
      rect(g, x + 18, y + 20, 28, 18, '#556b3a'); g.strokeStyle = '#2f3a20'; g.strokeRect(x + 18, y + 20, 28, 18);
      g.beginPath(); g.moveTo(x + 18, y + 29); g.lineTo(x + 46, y + 29); g.stroke();
      // Caution stripe awning
      for (var aw2 = 0, ax2 = x + 18; ax2 < x + w - 18; ax2 += 14, aw2++) rect(g, ax2, y + h, 14, 7, aw2 % 2 ? '#2b2b2b' : '#d3a43a');
    } else if (isDealer) {
      // Car dealership: big glass showroom look + car silhouette on roof
      rect(g, x + 18, y + 28, w - 36, 44, '#8fb6c4');
      g.strokeStyle = 'rgba(20,30,40,0.6)'; g.lineWidth = 2; g.strokeRect(x + 18, y + 28, w - 36, 44);
      g.beginPath(); g.moveTo(x + w / 2, y + 28); g.lineTo(x + w / 2, y + 72); g.stroke();
      // display car on roof/showroom marker
      drawDecoCar(g, x + w / 2, y + 50, 44, 20, '#4aa3c7', 0);
      // flags
      g.strokeStyle = '#8b98a4'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 20, y + 20); g.lineTo(x + 20, y + 6); g.stroke();
      g.beginPath(); g.moveTo(x + w - 20, y + 20); g.lineTo(x + w - 20, y + 6); g.stroke();
      rect(g, x + 20, y + 6, 14, 8, '#6ee7ef');
      rect(g, x + w - 20, y + 6, -14, 8, '#ffd166');
      // blue awning
      for (var aw3 = 0, ax3 = x + 18; ax3 < x + w - 18; ax3 += 14, aw3++) rect(g, ax3, y + h, 14, 7, aw3 % 2 ? '#d7eef2' : '#3f90a8');
    }
  }

  function addShopBuildings() {
    var reserved = shopReservedRects();
    B._shopReserved = reserved; // used by fillRegion
    for (var i = 0; i < SHOP_SITES.length; i++) {
      var s = SHOP_SITES[i];
      var f = s.footprint;
      // sprite includes front walk area
      var pad = 24;
      var sy = f.y;
      var sh = f.h + 70; // include entrance walk
      addItem(f.x, sy, f.w, sh, pad, (function (site) { return function (g) { drawShopBuilding(g, site); }; })(s));
      addRecord({ x: f.x, y: f.y, w: f.w, h: f.h, kind: s.kind, name: s.name, shopId: s.id, entrance: s.entrance }, true, { kind: s.kind, name: s.name, shop: s.id });
      addNeon(s.label, f.x + f.w / 2, f.y + f.h - 20, s.neon, 13, s.seed * 0.7);
      // A small sidewalk sign near entrance (solid prop, but keep entrance clear)
      var signX = s.entrance.x + (i === 0 ? 44 : -58);
      var signY = s.entrance.y - 6;
      // keep sign out of the entrance circle
      if (Math.hypot(signX - s.entrance.x, signY - s.entrance.y) > 38) {
        addSolidRect(signX, signY, 12, 12, { kind: 'shopSign', name: s.name + ' sign' });
        // draw sign as separate tiny item
        addItem(signX - 2, signY - 18, 16, 32, 4, (function (sx, sy2, col, label) {
          return function (g) {
            rect(g, sx + 4, sy2 + 10, 4, 18, '#6b7280');
            rect(g, sx - 2, sy2 - 2, 16, 14, '#1a1f28');
            g.strokeStyle = col; g.lineWidth = 1.5; g.strokeRect(sx - 2, sy2 - 2, 16, 14);
            g.fillStyle = col; g.font = 'bold 7px monospace'; g.textAlign = 'center'; g.fillText(label, sx + 6, sy2 + 8);
          };
        })(signX, signY, s.color, isMedicShort(s)));
      }
    }
  }
  function isMedicShort(s) { return s.kind === 'medic' ? '+' : (s.kind === 'gunStore' ? 'GUN' : 'CAR'); }

  function addGenericBuilding(x, y, w, h, kind, name, seed) {
    var rec = { x: x, y: y, w: w, h: h, kind: kind, name: name, seed: seed, flickers: [] };
    addRecord(rec, true, { kind: kind, name: name });
    addItem(x, y, w, h, 20, function (g) { drawGeneric(g, rec); });
    // neon sign on south band for commercial kinds
    if (KIND_NEON[kind] || kind === 'store') {
      var text = KIND_NEON[kind] || NEON_TEXTS[seed % NEON_TEXTS.length];
      addNeon(text, x + w / 2, y + h - 30, NEON_COLORS[seed % NEON_COLORS.length], kind === 'diner' ? 15 : 12, seed * 1.7);
    } else if (kind === 'apartment' && seed % 3 === 0) {
      addNeon('VESPER', x + w / 2, y + h - 30, '#6ee7ef', 11, seed * 2.3);
    }
    B._neonRecs = B._neonRecs || []; B._neonRecs.push(rec);
    return rec;
  }

  function addParkingLot(x, y, w, h, seed) {
    var rec = { x: x, y: y, w: w, h: h, kind: 'parking', name: 'Parking Lot', seed: seed, flickers: [] };
    B.list.push(rec);
    var carSpots = [];
    addItem(x, y, w, h, 8, function (g) {
      var rng = U.seeded(seed);
      rect(g, x, y, w, h, '#242a33'); // asphalt slab
      g.strokeStyle = '#4a545f'; g.lineWidth = 3; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
      roofSheen(g, x, y, w, h);
      // stall lines north + south edges
      g.strokeStyle = 'rgba(220,225,230,0.55)'; g.lineWidth = 1.5;
      for (var sx = x + 10; sx < x + w - 10; sx += 26) {
        g.beginPath(); g.moveTo(sx, y + 3); g.lineTo(sx, y + 26); g.stroke();
        g.beginPath(); g.moveTo(sx, y + h - 3); g.lineTo(sx, y + h - 26); g.stroke();
      }
      // oil stains + puddles
      for (var i = 0; i < 4; i++) {
        g.fillStyle = 'rgba(8,10,14,0.5)';
        g.beginPath(); g.ellipse(x + rng.range(16, w - 16), y + rng.range(14, h - 14), rng.range(8, 20), rng.range(4, 9), rng.range(0, 3), 0, TAU); g.fill();
      }
      g.fillStyle = 'rgba(110,180,195,0.28)';
      g.beginPath(); g.ellipse(x + w * 0.7, y + h * 0.55, 22, 8, 0.4, 0, TAU); g.fill();
      // parked deco cars (solid, registered by caller via carSpots)
      var n = rng.int(2, 4);
      for (var c = 0; c < n; c++) {
        var cols = ['#7a3b46', '#33566b', '#8a7f5c', '#3d4a3f', '#5c5c66'];
        var along = rng.chance(0.6); // horizontal stalls mostly
        var cw = along ? 44 : 22, ch = along ? 21 : 44;
        var cx = x + rng.range(30, Math.max(34, w - 30)), cy = (c % 2 ? y + 16 : y + h - 16) + rng.range(-3, 3);
        if (!along) cy = y + rng.range(28, Math.max(32, h - 28));
        carSpots.push({ x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch });
        drawDecoCar(g, cx, cy, cw, ch, cols[Math.floor(rng.range(0, cols.length))], 0);
      }
    });
    for (var i = 0; i < carSpots.length; i++) addSolidRect(carSpots[i].x, carSpots[i].y, carSpots[i].w, carSpots[i].h, { kind: 'parkedCar' });
    return rec;
  }

  // Fill a buildable region with buildings/parking, 6-12px alley gaps.
  function fillRegion(rx, ry, rw, rh, seedBase, label) {
    var rng = U.seeded(seedBase);
    var inset = 14, x0 = rx + inset, y0 = ry + inset, x1 = rx + rw - inset, y1 = ry + rh - inset;
    var y = y0, ki = Math.floor(rng.range(0, KIND_POOL.length));
    var reserved = B._shopReserved || [];
    while (y < y1 - 44) {
      var remainH = y1 - y;
      var rowH = remainH < 190 ? remainH : Math.floor(rng.range(104, 168));
      rowH = Math.min(rowH, remainH);
      var x = x0;
      while (x < x1 - 44) {
        var remainW = x1 - x;
        var bw = remainW < 200 ? remainW : Math.floor(rng.range(112, 196));
        bw = Math.min(bw, remainW);
        var seed = seedBase + Math.floor(x * 0.37 + y * 0.91) % 100003;
        if (overlapsAnyRect(x, y, bw, rowH, reserved, 4) || (NC.World && NC.World.inReserved && NC.World.inReserved(x, y, bw, rowH))) {
          // Skip this slot (leave as open lot/pavement near shop/reserved landmarks).
          x += bw + rng.int(6, 12);
          continue;
        }
        if (bw >= 150 && rowH >= 84 && rng.chance(0.11)) {
          addParkingLot(x, y, bw, rowH, seed);
        } else {
          var kind = KIND_POOL[ki++ % KIND_POOL.length];
          if (rng.chance(0.2)) kind = KIND_POOL[Math.floor(rng.range(0, KIND_POOL.length))];
          var names = { store: 'Storefront', apartment: 'Apartment Block', warehouse: 'Warehouse', motel: 'Motel', diner: 'Diner', church: 'Chapel', pawn: 'Pawn Shop' };
          addGenericBuilding(x, y, bw, rowH, kind, (names[kind] || 'Building') + ' — ' + label, seed);
        }
        x += bw + rng.int(6, 12);
      }
      y += rowH + rng.int(6, 12);
    }
  }

  // --------------------------------------------------------------- landmark art
  function tileFloor(g, x, y, w, h, base, line, step) {
    rect(g, x, y, w, h, base);
    g.strokeStyle = line; g.lineWidth = 1;
    for (var tx = x + step; tx < x + w; tx += step) { g.beginPath(); g.moveTo(tx, y); g.lineTo(tx, y + h); g.stroke(); }
    for (var ty = y + step; ty < y + h; ty += step) { g.beginPath(); g.moveTo(x, ty); g.lineTo(x + w, ty); g.stroke(); }
  }
  function signBand(g, x, y, w, h, fill) { rr(g, x, y, w, h, 4); g.fillStyle = fill; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1; g.stroke(); }

  // ---- Sal's Scrapyard: plot 34,492,276,366; fence 40,500..300,850; gate east 618..762
  function drawSal(g) {
    var fx = 40, fy = 500, fw = 260, fh = 350, cx = 165, cy = 690;
    shadow(g, fx, fy, fw, fh);
    // dirt/concrete yard
    rect(g, fx, fy, fw, fh, '#4a4034');
    var rng = U.seeded(4242);
    for (var i = 0; i < 90; i++) {
      g.fillStyle = rng.chance(0.5) ? 'rgba(30,26,20,0.35)' : 'rgba(120,105,80,0.25)';
      g.beginPath(); g.ellipse(fx + rng.range(8, fw - 8), fy + rng.range(8, fh - 8), rng.range(5, 22), rng.range(3, 10), rng.range(0, 3), 0, TAU); g.fill();
    }
    rect(g, fx, fy, 92, 60, '#5c5c58'); rect(g, fx + fw - 84, fy + fh - 56, 84, 56, '#565650'); // concrete pads
    // tire tracks
    g.strokeStyle = 'rgba(18,16,12,0.55)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(300, 660); g.quadraticCurveTo(220, 672, 165, 690); g.stroke();
    g.beginPath(); g.moveTo(300, 712); g.quadraticCurveTo(225, 716, 168, 706); g.stroke();
    g.beginPath(); g.moveTo(150, 560); g.quadraticCurveTo(160, 630, 165, 690); g.stroke();
    // worn sale circle (visual guide only; kept clear of solids)
    g.strokeStyle = 'rgba(242,178,75,0.5)'; g.lineWidth = 3; g.setLineDash([14, 9]);
    g.beginPath(); g.arc(cx, cy, 105, 0, TAU); g.stroke(); g.setLineDash([]);
    circ(g, cx, cy, 5, 'rgba(242,178,75,0.6)');
    // shed (NW corner, solid) — corrugated roof + door
    shadow(g, 48, 508, 72, 44);
    rect(g, 48, 508, 72, 44, '#4d4438');
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1;
    for (var sx = 52; sx < 118; sx += 6) { g.beginPath(); g.moveTo(sx, 508); g.lineTo(sx, 552); g.stroke(); }
    rect(g, 74, 540, 20, 12, '#2c2620'); // door
    roofSheen(g, 48, 508, 72, 44);
    signBand(g, 50, 512, 68, 17, '#221a14');
    // scrap piles (edge solids drawn below with solids list)
    function pile(px, py, pw, ph, seed) {
      var r = U.seeded(seed);
      g.fillStyle = '#3c4048'; g.beginPath();
      g.moveTo(px, py + ph); g.lineTo(px + pw * 0.25, py + ph * 0.2); g.lineTo(px + pw * 0.55, py); g.lineTo(px + pw * 0.8, py + ph * 0.3); g.lineTo(px + pw, py + ph); g.closePath(); g.fill();
      for (var j = 0; j < 7; j++) rect(g, px + r.range(3, pw - 14), py + r.range(4, ph - 8), r.range(5, 12), r.range(3, 6), r.pick(['#6b7684', '#8a5a3b', '#4d5a66', '#7a4a4a']));
    }
    pile(48, 560, 44, 30, 11); pile(44, 795, 52, 40, 12); pile(150, 508, 60, 28, 13); pile(240, 510, 56, 36, 14);
    // tire stacks
    function tires(tx, ty, s) {
      for (var k = 0; k < s; k++) {
        circ(g, tx + 6, ty + 8, 10, '#14161a'); circ(g, tx + 6, ty + 8, 5, '#3a3f47');
        circ(g, tx + 22, ty + 8, 10, '#1a1c20'); circ(g, tx + 22, ty + 8, 5, '#454b54');
      }
    }
    tires(52, 606, 3); tires(238, 742, 3); tires(56, 748, 2);
    // crushed cars (SE + NE corners, solids)
    function crushed(px, py, pw, ph, col) {
      shadow(g, px, py, pw, ph);
      rr(g, px, py, pw, ph, 5); g.fillStyle = col; g.fill();
      g.fillStyle = 'rgba(10,14,18,0.75)';
      g.beginPath(); g.moveTo(px + pw * 0.2, py + 4); g.lineTo(px + pw * 0.62, py + ph * 0.3); g.lineTo(px + pw * 0.5, py + ph - 5); g.lineTo(px + pw * 0.16, py + ph * 0.6); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(200,220,230,0.6)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(px + pw * 0.66, py + 5); g.lineTo(px + pw - 6, py + ph * 0.45); g.stroke();
      g.beginPath(); g.moveTo(px + 5, py + ph * 0.25); g.lineTo(px + pw * 0.3, py + ph * 0.75); g.stroke();
    }
    crushed(230, 800, 64, 40, '#5d3b34'); crushed(222, 562, 62, 36, '#3d4c58');
    // chain-link fence: posts + mesh on solid segments; gate gap east 610..770 open
    var segs = [
      { x: fx, y: fy, w: fw, h: 6 }, { x: fx, y: fy + fh - 6, w: fw, h: 6 },
      { x: fx, y: fy, w: 6, h: fh },
      { x: fx + fw - 6, y: fy, w: 6, h: 110 },               // to gate top 610
      { x: fx + fw - 6, y: 770, w: 6, h: fy + fh - 770 }     // from gate bottom
    ];
    for (var si = 0; si < segs.length; si++) {
      var s = segs[si], horiz = s.w > s.h;
      rect(g, s.x, s.y, s.w, s.h, 'rgba(150,165,175,0.28)');
      g.strokeStyle = 'rgba(170,185,195,0.55)'; g.lineWidth = 1;
      if (horiz) {
        for (var mx = s.x; mx <= s.x + s.w; mx += 8) { g.beginPath(); g.moveTo(mx, s.y); g.lineTo(mx + (s.y < fy + 4 ? 5 : -5), s.y + s.h); g.stroke(); }
        for (var px2 = s.x; px2 <= s.x + s.w; px2 += 26) rect(g, px2 - 2, s.y - 2, 4, s.h + 4, '#8b98a4');
      } else {
        for (var my = s.y; my <= s.y + s.h; my += 8) { g.beginPath(); g.moveTo(s.x, my); g.lineTo(s.x + s.w, my + 5); g.stroke(); }
        for (var py2 = s.y; py2 <= s.y + s.h; py2 += 26) rect(g, s.x - 2, py2 - 2, s.w + 4, 4, '#8b98a4');
      }
      g.strokeStyle = '#9fb2bf'; g.lineWidth = 1.5; g.strokeRect(s.x, s.y, s.w, s.h);
    }
    // open gate leaf swung inward along north-east fence
    rect(g, 252, 602, 48, 5, 'rgba(150,165,175,0.4)');
    g.strokeStyle = '#9fb2bf'; g.lineWidth = 1.5; g.strokeRect(252, 602, 48, 5);
    for (var gx = 256; gx < 300; gx += 8) { g.beginPath(); g.moveTo(gx, 602); g.lineTo(gx + 4, 607); g.stroke(); }
    circ(g, 300, 610, 4, '#c7d3dd'); circ(g, 300, 770, 4, '#c7d3dd'); // gate posts (no solid in gap)
  }

  // ---- Vesper Grand Hotel: footprint 1200,470,420,290; forecourt 1276,786,268,108
  function drawHotel(g) {
    var x = 1200, y = 470, w = 420, h = 290;
    // forecourt paving + carpet (open, no solids)
    tileFloor(g, 1276, 786, 268, 108, '#57534c', 'rgba(0,0,0,0.3)', 22);
    rect(g, 1394, 756, 32, 138, '#6e2430'); // red carpet to entrance
    rect(g, 1284, 792, 30, 12, '#3f4a3a'); rect(g, 1506, 792, 30, 12, '#3f4a3a'); // planters at edges
    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 8); g.fillStyle = STONE; g.fill();
    // stepped art-deco tiers
    rr(g, x + 34, y + 30, w - 68, h - 52, 6); g.fillStyle = '#7d7465'; g.fill();
    rr(g, x + 78, y + 58, w - 156, h - 104, 5); g.fillStyle = '#655d50'; g.fill();
    rr(g, x + 128, y + 88, w - 256, h - 158, 4); g.fillStyle = '#574f43'; g.fill();
    rr(g, x + 178, y + 118, w - 356, 72, 4); g.fillStyle = '#4c463e'; g.fill();
    // gold deco trim lines
    g.strokeStyle = 'rgba(242,178,75,0.55)'; g.lineWidth = 2;
    rr(g, x + 34, y + 30, w - 68, h - 52, 6); g.stroke();
    rr(g, x + 128, y + 88, w - 256, h - 158, 4); g.stroke();
    rect(g, x + 196, y + 132, 28, 28, '#2b2f36'); // central cupola
    circ(g, x + 210, y + 146, 7, '#f2b24b');
    roofSheen(g, x, y, w, h);
    var rng = U.seeded(9001);
    roofDetail(g, x, y, w, h, rng, { tank: 0 });
    // window bands south + east/west edges
    windowBand(g, x + 18, y + h - 24, w - 36, 14, rng, null, 0);
    windowBand(g, x + 10, y + 18, 13, h - 70, rng, null, 0);
    windowBand(g, x + w - 23, y + 18, 13, h - 70, rng, null, 0);
    // entrance portico canopy south of facade, pillars OUTSIDE forecourt corners
    rect(g, 1262, 740, 296, 46, '#31565e'); // canopy slab (visual overhang, no solid)
    rect(g, 1262, 740, 296, 46, 'rgba(0,0,0,0.12)');
    roofSheen(g, 1262, 740, 296, 46);
    g.strokeStyle = '#f2b24b'; g.lineWidth = 2; g.strokeRect(1264, 742, 292, 42);
    // marquee sign hanging at canopy south edge
    signBand(g, 1350, 772, 120, 22, '#2a0f1e');
    for (var bx = 1356; bx < 1466; bx += 10) circ(g, bx, 776, 2, '#ffd166');
    // canopy pillars (solids registered outside forecourt) drawn here
    rect(g, 1262, 780, 12, 12, '#d8c690'); rect(g, 1546, 780, 12, 12, '#d8c690');
    circ(g, 1268, 786, 3, '#f2b24b'); circ(g, 1552, 786, 3, '#f2b24b');
    // painted roof lettering
    g.font = 'bold 15px monospace'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,209,102,0.75)';
    g.fillText('VESPER GRAND', x + w / 2, y + 44);
  }

  // ---- Banks: footprint + open south marker plaza
  function drawBank(g, fp, plaza, sign, accent, seed) {
    // plaza paving south of footprint (open)
    tileFloor(g, plaza.x, plaza.y, plaza.w, plaza.h, '#5b564d', 'rgba(0,0,0,0.3)', 24);
    // steps from facade to plaza
    var cx = fp.x + fp.w / 2;
    for (var si = 0; si < 3; si++) rect(g, cx - 90, fp.y + fp.h + si * 6, 180, 5, si % 2 ? '#7d7668' : '#8d8574');
    rect(g, plaza.x + 8, plaza.y + 6, 44, 14, '#3f4a3a'); rect(g, plaza.x + plaza.w - 52, plaza.y + 6, 44, 14, '#3f4a3a');
    shadow(g, fp.x, fp.y, fp.w, fp.h);
    rr(g, fp.x, fp.y, fp.w, fp.h, 6); g.fillStyle = '#8d8676'; g.fill(); // marble/stone
    rr(g, fp.x + 8, fp.y + 8, fp.w - 16, fp.h - 16, 4); g.fillStyle = '#797260'; g.fill();
    rr(g, fp.x + 22, fp.y + 22, fp.w - 44, fp.h - 44, 3); g.fillStyle = '#6b6557'; g.fill();
    roofSheen(g, fp.x + 22, fp.y + 22, fp.w - 44, fp.h - 44);
    var rng = U.seeded(seed);
    roofDetail(g, fp.x, fp.y, fp.w, fp.h, rng, { tank: 0.15 });
    // vault skylight centre
    rect(g, cx - 34, fp.y + fp.h / 2 - 26, 68, 52, '#2c333d');
    rect(g, cx - 28, fp.y + fp.h / 2 - 20, 56, 40, accent);
    g.strokeStyle = '#22262e'; g.lineWidth = 2; g.strokeRect(cx - 28, fp.y + fp.h / 2 - 20, 56, 40);
    g.beginPath(); g.moveTo(cx, fp.y + fp.h / 2 - 20); g.lineTo(cx, fp.y + fp.h / 2 + 20); g.stroke();
    // marble columns along south facade (within footprint solid)
    for (var colx = fp.x + 26; colx < fp.x + fp.w - 20; colx += 44) {
      circ(g, colx, fp.y + fp.h - 18, 9, '#cfc6b2'); circ(g, colx, fp.y + fp.h - 18, 5, '#a89d86');
    }
    // entrance recess + sign band (neon drawn live)
    rect(g, cx - 26, fp.y + fp.h - 14, 52, 14, '#191d24');
    signBand(g, cx - 130, fp.y + fp.h - 38, 260, 20, '#14181f');
    windowBand(g, fp.x + 16, fp.y + 14, fp.w - 32, 12, rng, null, 0);
    windowBand(g, fp.x + 16, fp.y + fp.h - 56, fp.w - 32, 12, rng, null, 0);
  }

  // ---- Vesper City PD: footprint 1900,470,340,260; forecourt 1860,772,420,120 (open)
  function drawPD(g) {
    var x = 1900, y = 470, w = 340, h = 260;
    tileFloor(g, 1860, 772, 420, 120, '#4d5258', 'rgba(0,0,0,0.3)', 26); // forecourt
    g.strokeStyle = 'rgba(220,225,230,0.5)'; g.lineWidth = 2;
    g.strokeRect(1880, 792, 110, 60); g.strokeRect(2060, 792, 180, 60); // marked bays
    // flag pole at forecourt west edge (deco, no solid)
    circ(g, 1878, 862, 4, '#c7d3dd'); rect(g, 1878, 838, 3, 24, '#8b98a4');
    rect(g, 1879, 838, 16, 9, '#3b5fae');
    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 6); g.fillStyle = '#3d4854'; g.fill();
    rr(g, x + 8, y + 8, w - 16, h - 16, 4); g.fillStyle = '#33404c'; g.fill();
    rr(g, x + 22, y + 22, w - 44, h - 44, 3); g.fillStyle = '#2b3641'; g.fill();
    roofSheen(g, x + 22, y + 22, w - 44, h - 44);
    var rng = U.seeded(31337);
    roofDetail(g, x, y, w, h, rng, { tank: 0 });
    // shield emblem painted on roof
    circ(g, x + w / 2, y + h / 2 - 6, 30, '#274067');
    circ(g, x + w / 2, y + h / 2 - 6, 25, '#3b5fae');
    g.fillStyle = '#dfe9f5'; g.font = 'bold 17px monospace'; g.textAlign = 'center';
    g.fillText('VCPD', x + w / 2, y + h / 2);
    // barred lit windows south band (cool)
    windowBand(g, x + 16, y + h - 52, w - 32, 13, rng, null, 0);
    g.strokeStyle = 'rgba(10,14,20,0.8)'; g.lineWidth = 1;
    for (var bx = x + 22; bx < x + w - 20; bx += 20) { g.beginPath(); g.moveTo(bx, y + h - 52); g.lineTo(bx, y + h - 39); g.stroke(); }
    signBand(g, x + w / 2 - 120, y + h - 30, 240, 20, '#10161f');
    rect(g, x + w / 2 - 22, y + h - 12, 44, 12, '#151a21'); // entrance
  }

  // ---- Pier 9: warehouse 1900,1700,340,230; yard 1840,1950,460,178 (open centre)
  function drawPier(g) {
    var x = 1900, y = 1700, w = 340, h = 230;
    // yard ground concrete/gravel
    rect(g, 1840, 1950, 460, 178, '#4c4a44');
    var rng = U.seeded(2718);
    for (var i = 0; i < 40; i++) {
      g.fillStyle = rng.chance(0.5) ? 'rgba(30,30,28,0.3)' : 'rgba(120,115,100,0.2)';
      g.beginPath(); g.ellipse(1840 + rng.range(10, 450), 1950 + rng.range(10, 168), rng.range(6, 20), rng.range(3, 8), rng.range(0, 3), 0, TAU); g.fill();
    }
    g.strokeStyle = 'rgba(242,178,75,0.45)'; g.lineWidth = 2; g.setLineDash([12, 8]);
    g.strokeRect(1968, 1974, 204, 118); g.setLineDash([]); // work-zone marking around fight area edge (visual)
    // warehouse
    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 5); g.fillStyle = '#47525a'; g.fill();
    rr(g, x + 7, y + 7, w - 14, h - 14, 3); g.fillStyle = '#3d474f'; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.5; // corrugation
    for (var cx2 = x + 14; cx2 < x + w - 10; cx2 += 12) { g.beginPath(); g.moveTo(cx2, y + 8); g.lineTo(cx2, y + h - 8); g.stroke(); }
    roofSheen(g, x + 7, y + 7, w - 14, h - 14);
    roofDetail(g, x, y, w, h, rng, { tank: 0.1 });
    // big loading doors on south face
    for (var dx = x + 26; dx < x + w - 70; dx += 84) {
      rect(g, dx, y + h - 42, 62, 34, '#5d6a72'); g.strokeStyle = '#232a30'; g.lineWidth = 2; g.strokeRect(dx, y + h - 42, 62, 34);
      g.beginPath(); for (var ly = y + h - 34; ly < y + h - 10; ly += 7) { g.moveTo(dx + 3, ly); g.lineTo(dx + 59, ly); } g.stroke();
    }
    g.font = 'bold 22px monospace'; g.textAlign = 'center'; g.fillStyle = 'rgba(240,230,200,0.8)';
    g.fillText('PIER 9', x + w / 2, y + 46);
    // containers ONLY along outer yard edges (solids registered in init)
    function container(px, py, pw, ph, col, label) {
      shadow(g, px, py, pw, ph);
      rect(g, px, py, pw, ph, col);
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1.5;
      var horiz = pw > ph;
      for (var lx = horiz ? px + 8 : px + 4; horiz ? lx < px + pw - 4 : lx < px + pw - 2; lx += horiz ? 9 : 1) {
        if (horiz) { g.beginPath(); g.moveTo(lx, py + 3); g.lineTo(lx, py + ph - 3); g.stroke(); } else break;
      }
      if (!horiz) for (var ly2 = py + 8; ly2 < py + ph - 4; ly2 += 9) { g.beginPath(); g.moveTo(px + 3, ly2); g.lineTo(px + pw - 3, ly2); g.stroke(); }
      g.strokeStyle = '#1e242b'; g.lineWidth = 2.5; g.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = 'bold 10px monospace'; g.textAlign = 'left';
      g.fillText(label, px + 6, py + 14);
    }
    container(1848, 1958, 52, 86, '#6e3b3b', '');
// east containers
    container(1848, 2052, 52, 62, '#33566b', '');
    container(2224, 1958, 68, 86, '#4a5d3a', '');
    container(2224, 2052, 68, 62, '#71603a', '');
    // crate stacks at SW/SE corners (outside fight circle)
    function crates(px, py, pw, ph, seed) {
      var r = U.seeded(seed);
      rect(g, px, py, pw, ph, '#5a4c38'); g.strokeStyle = '#33291c'; g.lineWidth = 1.5; g.strokeRect(px, py, pw, ph);
      for (var j = 0; j < 8; j++) { var cw2 = r.range(14, 26), ch2 = r.range(10, 16); rect(g, px + r.range(2, Math.max(3, pw - cw2 - 2)), py + r.range(2, Math.max(3, ph - ch2 - 2)), cw2, ch2, r.pick(['#6e5c42', '#7a4a3a', '#4d5a66'])); }
    }
    crates(1852, 2096, 84, 30, 21); crates(2200, 2096, 92, 30, 22);
    // barrels along west/east container faces (deco, inside container shadow margin)
    for (var bi = 0; bi < 4; bi++) { circ(g, 1912, 1976 + bi * 22, 6, '#31556e'); circ(g, 1912, 1976 + bi * 22, 3, '#1d2c38'); }
    // small yard crane arm over NW corner (visual only)
    g.strokeStyle = '#c9a227'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(1896, 1954); g.lineTo(1896, 1910); g.lineTo(2010, 1914); g.stroke();
    circ(g, 1896, 1954, 6, '#8a6d1d');
  }

  // ---- St. Jude Lighthouse block c3r2 park: tower 2890,1800 r58; plaza 2740,2012 r96
  function drawLighthouse(g) {
    var bx = 2486, by = 1686, bw = 488, bh = 448;
    // park ground
    rect(g, bx, by, bw, bh, '#2c3a30');
    var rng = U.seeded(1618);
    for (var i = 0; i < 120; i++) {
      g.fillStyle = rng.chance(0.5) ? 'rgba(20,30,22,0.4)' : 'rgba(70,95,70,0.22)';
      g.beginPath(); g.ellipse(bx + rng.range(8, bw - 8), by + rng.range(8, bh - 8), rng.range(6, 24), rng.range(3, 10), rng.range(0, 3), 0, TAU); g.fill();
    }
    // gravel paths: west entrance -> plaza; plaza -> tower; south exit
    g.fillStyle = '#6e675a';
    g.fillRect(bx, 1980, 254, 64);                       // west path to plaza west edge
    g.beginPath(); // plaza east path up to tower base
    g.moveTo(2808, 1992); g.lineTo(2856, 1878); g.lineTo(2912, 1882); g.lineTo(2872, 2000); g.closePath(); g.fill();
    g.fillRect(2712, 2040, 56, 94);                      // south path
    g.fillRect(2846, 2092, 64, 42);                      // path spur SE
    // plaza paving circle (open, marker 2740,2012 r96)
    circ(g, 2740, 2012, 96, '#5d5850');
    circ(g, 2740, 2012, 88, '#6a655b');
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
    for (var pr = 16; pr < 96; pr += 16) { g.beginPath(); g.arc(2740, 2012, pr, 0, TAU); g.stroke(); }
    for (var pa = 0; pa < TAU; pa += Math.PI / 8) { g.beginPath(); g.moveTo(2740, 2012); g.lineTo(2740 + Math.cos(pa) * 96, 2012 + Math.sin(pa) * 96); g.stroke(); }
    circ(g, 2740, 2012, 10, '#8d8574');
    // hedge border (visual, gaps at west + south paths; no solid)
    g.strokeStyle = '#22382a'; g.lineWidth = 7; g.setLineDash([16, 7]);
    g.strokeRect(bx + 5, by + 5, bw - 10, bh - 10); g.setLineDash([]);
    // keeper cottage NW corner (solid)
    shadow(g, 2512, 1706, 96, 64);
    rect(g, 2512, 1706, 96, 64, '#5d4f42');
    g.strokeStyle = '#33291f'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(2516, 1738); g.lineTo(2604, 1738); g.stroke();
    rect(g, 2578, 1712, 12, 12, '#7a6a5a'); // chimney
    rect(g, 2530, 1748, 22, 12, '#d99a44'); // lit window
    rect(g, 2558, 1752, 14, 18, '#241c14'); // door
    roofSheen(g, 2512, 1706, 96, 64);
    // trees: canopy clusters at park corners (deco; kept clear of plaza/paths)
    function tree(tx, ty, r, seed) {
      var tr = U.seeded(seed);
      circ(g, tx + 3, ty + 4, r, 'rgba(0,0,0,0.4)');
      for (var k = 0; k < 6; k++) circ(g, tx + tr.range(-r * 0.4, r * 0.4), ty + tr.range(-r * 0.4, r * 0.4), r * tr.range(0.45, 0.7), tr.pick(['#2e4a34', '#38573c', '#243c2c']));
      circ(g, tx - r * 0.2, ty - r * 0.25, r * 0.28, 'rgba(140,180,140,0.35)');
    }
    tree(2552, 1892, 30, 31); tree(2556, 2062, 27, 32); tree(2936, 2064, 30, 33);
    tree(2934, 1748, 26, 34); tree(2680, 1742, 24, 35); tree(2550, 1760, 22, 36);
    // benches around plaza edge (deco, outside r96)
    function bench(bx2, by2, ang) {
      g.save(); g.translate(bx2, by2); g.rotate(ang);
      rect(g, -16, -5, 32, 10, '#5d4a38'); rect(g, -16, -9, 32, 3, '#4c3b2c'); g.restore();
    }
    bench(2740, 1904, 0); bench(2652, 1962, 0.7); bench(2830, 2076, -0.6); bench(2740, 2122, 0);
    // lamp posts along west path (glowing dots)
    for (var li = 0; li < 3; li++) { var lx2 = 2560 + li * 80; circ(g, lx2, 1972, 7, 'rgba(255,209,102,0.25)'); circ(g, lx2, 1972, 3, '#ffd166'); }
    // tower: rock base, tapered stone rings, gallery, lantern (solid 2832,1742,116,116)
    circ(g, 2896, 1808, 58, 'rgba(0,0,0,0.45)');           // shadow SE
    circ(g, 2890, 1800, 58, '#5c564c');                     // rock base
    circ(g, 2890, 1800, 48, '#cfc6b2');                     // white tower top-down
    circ(g, 2890, 1800, 40, '#b3323c');                     // red band ring
    circ(g, 2890, 1800, 32, '#e8e0cc');
    g.strokeStyle = '#8d8574'; g.lineWidth = 2; g.beginPath(); g.arc(2890, 1800, 44, 0, TAU); g.stroke();
    for (var ra = 0; ra < TAU; ra += Math.PI / 10) circ(g, 2890 + Math.cos(ra) * 36, 1800 + Math.sin(ra) * 36, 2.5, '#3a3a3a'); // gallery rail dots
    circ(g, 2890, 1800, 24, '#26313c');                     // lantern room
    circ(g, 2890, 1800, 17, '#3d6a75');
    circ(g, 2890, 1800, 9, '#ffd166');                      // lamp
    g.font = 'bold 11px monospace'; g.textAlign = 'center'; g.fillStyle = 'rgba(232,224,204,0.85)';
    g.fillText('ST. JUDE', 2890, 1878);
  }

  // ---- Mara's Garage (drive-in player garage; east door opening)
  function drawGarage(g) {
    var lm = NC.World.LANDMARKS.garage, fp = lm.footprint, plot = lm.plot;
    var x = fp.x, y = fp.y, w = fp.w, h = fp.h;
    // yard apron outside east door
    rect(g, x + w, lm.door.y - 10, 44, lm.door.h + 20, '#4b525a');
    g.strokeStyle = 'rgba(220,225,230,0.35)'; g.lineWidth = 1.5;
    g.strokeRect(x + w, lm.door.y - 10, 44, lm.door.h + 20);
    // oil stains / tread marks
    g.strokeStyle = 'rgba(20,20,24,0.35)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x + w + 8, lm.park.y - 10); g.lineTo(x + 30, lm.park.y - 10); g.stroke();
    g.beginPath(); g.moveTo(x + w + 8, lm.park.y + 10); g.lineTo(x + 30, lm.park.y + 10); g.stroke();

    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 6); g.fillStyle = '#5a5552'; g.fill();
    rr(g, x + 6, y + 6, w - 12, h - 12, 4); g.fillStyle = '#4a4644'; g.fill();
    rect(g, x + 10, y + 10, w - 20, h - 20, '#3f3c3a');
    roofSheen(g, x + 10, y + 10, w - 20, h - 20);
    roofDetail(g, x, y, w, h, U.seeded(4411), { tank: 0.2 });
    // interior parking bay markings
    g.strokeStyle = 'rgba(242,178,75,0.55)'; g.lineWidth = 2;
    g.strokeRect(x + 26, lm.park.y - 26, 118, 52);
    g.fillStyle = 'rgba(242,178,75,0.7)'; g.font = 'bold 10px monospace'; g.textAlign = 'center';
    g.fillText('PARK', x + 86, lm.park.y + 4);
    // tool bench / cabinet (visual)
    rect(g, x + 16, y + 16, 34, 22, '#6a4a32');
    rect(g, x + 18, y + 18, 30, 6, '#8a6242');
    // south sign band
    signBand(g, x + 18, y + h - 30, w - 44, 20, '#221a14');
    // door frame on east wall
    rect(g, x + w - 10, lm.door.y - 4, 12, lm.door.h + 8, '#2a2f36');
    // open/closed door state
    var closed = !!(B._garageDoorClosed);
    if (closed) {
      rect(g, x + w - 8, lm.door.y, 8, lm.door.h, '#7a8088');
      g.strokeStyle = '#3a4048'; g.lineWidth = 1;
      for (var dy = lm.door.y + 6; dy < lm.door.y + lm.door.h - 2; dy += 8) { g.beginPath(); g.moveTo(x + w - 8, dy); g.lineTo(x + w, dy); g.stroke(); }
      g.strokeStyle = '#cfd6de'; g.lineWidth = 1.5; g.strokeRect(x + w - 8, lm.door.y, 8, lm.door.h);
    } else {
      // rolled-up door leaves
      rect(g, x + w - 2, lm.door.y - 2, 4, lm.door.h + 4, '#8a9098');
      g.fillStyle = 'rgba(110,231,239,0.10)'; g.fillRect(x + w - 18, lm.door.y, 18, lm.door.h);
    }
    // small side window
    rect(g, x + 24, y + h - 56, 36, 14, '#8fb6c4');
    g.strokeStyle = '#2a3038'; g.lineWidth = 1; g.strokeRect(x + 24, y + h - 56, 36, 14);
  }

  // ---- Dockside Fix & Paint (drive-in body shop)
  function drawBodyShop(g) {
    var lm = NC.World.LANDMARKS.bodyShop, fp = lm.footprint;
    var x = fp.x, y = fp.y, w = fp.w, h = fp.h;
    var rng = U.seeded(7717);
    // driveway apron south of bay
    rect(g, lm.door.x - 10, y + h, lm.door.w + 20, 44, '#4b525a');
    g.strokeStyle = 'rgba(255,209,102,0.45)'; g.lineWidth = 2;
    g.strokeRect(lm.door.x - 10, y + h, lm.door.w + 20, 44);
    g.setLineDash([8, 6]);
    g.beginPath(); g.moveTo(lm.entry.x, y + h + 40); g.lineTo(lm.entry.x, y + h - 10); g.stroke();
    g.setLineDash([]);

    shadow(g, x, y, w, h);
    rr(g, x, y, w, h, 6); g.fillStyle = '#70757d'; g.fill();
    rr(g, x + 6, y + 6, w - 12, h - 12, 4); g.fillStyle = '#5e656d'; g.fill();
    rect(g, x + 10, y + 10, w - 20, h - 20, '#4d555f');
    roofSheen(g, x + 10, y + 10, w - 20, h - 20);
    roofDetail(g, x, y, w, h, rng, { tank: 0.1 });

    // service bay floor (drive-in area)
    var bay = lm.bay;
    rect(g, bay.x, bay.y, bay.w, bay.h, '#3f4650');
    g.strokeStyle = 'rgba(120,220,255,0.35)'; g.lineWidth = 2; g.strokeRect(bay.x + 4, bay.y + 4, bay.w - 8, bay.h - 8);
    // paint booth markings
    g.strokeStyle = 'rgba(255,120,120,0.5)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(bay.x + 10, bay.y + bay.h - 14); g.lineTo(bay.x + bay.w - 10, bay.y + bay.h - 14); g.stroke();
    g.fillStyle = 'rgba(255,209,102,0.75)'; g.font = 'bold 10px monospace'; g.textAlign = 'center';
    g.fillText('BAY', bay.x + bay.w / 2, bay.y + 18);

    // office/front area on left
    rect(g, x + 16, y + 20, 96, 72, '#7f98a8');
    g.strokeStyle = 'rgba(20,30,40,0.55)'; g.lineWidth = 2; g.strokeRect(x + 16, y + 20, 96, 72);
    g.beginPath(); g.moveTo(x + 64, y + 20); g.lineTo(x + 64, y + 92); g.stroke();
    rect(g, x + 26, y + h - 58, 34, 14, '#9fd8e6'); // office window
    g.strokeStyle = '#2a3038'; g.strokeRect(x + 26, y + h - 58, 34, 14);

    // bay door frame + door state
    rect(g, lm.door.x - 4, y + h - 10, 4, 12, '#2a2f36');
    rect(g, lm.door.x + lm.door.w, y + h - 10, 4, 12, '#2a2f36');
    var closed = !!B._bodyShopDoorClosed;
    if (closed) {
      rect(g, lm.door.x, y + h - 8, lm.door.w, 8, '#7a8088');
      g.strokeStyle = '#3a4048'; g.lineWidth = 1;
      for (var sl = lm.door.x + 6; sl < lm.door.x + lm.door.w - 2; sl += 8) { g.beginPath(); g.moveTo(sl, y + h - 8); g.lineTo(sl, y + h); g.stroke(); }
      g.strokeStyle = '#cfd6de'; g.lineWidth = 1.2; g.strokeRect(lm.door.x, y + h - 8, lm.door.w, 8);
    } else {
      rect(g, lm.door.x, y + h - 2, lm.door.w, 4, '#252b33');
      g.fillStyle = 'rgba(110,231,239,0.08)'; g.fillRect(lm.door.x, y + h - 20, lm.door.w, 20);
    }

    // wrench/paint sign
    signBand(g, x + 18, y + h - 30, 118, 20, '#1a2430');
    // wrench icon
    g.strokeStyle = '#ffd166'; g.lineWidth = 2.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + 170, y + 38); g.lineTo(x + 196, y + 64); g.stroke();
    g.beginPath(); g.arc(x + 166, y + 34, 6, 0.3, Math.PI + 0.8); g.stroke();
    // paint drip
    g.fillStyle = '#6ee7ef'; g.beginPath(); g.arc(x + 206, y + 46, 5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x + 201, y + 46); g.lineTo(x + 206, y + 58); g.lineTo(x + 211, y + 46); g.closePath(); g.fill();

    // awning over office only (not blocking bay)
    for (var aw = 0, ax = x + 14; ax < x + 136; ax += 14, aw++) rect(g, ax, y + h, 14, 7, aw % 2 ? '#d7eef2' : '#3f90a8');
  }

  // ---- Military compounds (fenced, gated, break-in)
  function drawMilitaryCompound(g, id) {
    var lm = NC.World.LANDMARKS[id], fp = lm.footprint;
    var x = fp.x, y = fp.y, w = fp.w, h = fp.h;
    var isTank = id === 'militaryTank';
    var rng = U.seeded(isTank ? 8801 : 8802);

    // ground
    rect(g, x, y, w, h, isTank ? '#4a4d42' : '#50554a');
    // concrete/asphalt pad
    var pad = isTank ? { x: x + 28, y: y + 40, w: w - 56, h: h - 70 } : { x: x + 30, y: y + 34, w: w - 60, h: h - 70 };
    rect(g, pad.x, pad.y, pad.w, pad.h, isTank ? '#5a5d58' : '#646a66');
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 2; g.strokeRect(pad.x, pad.y, pad.w, pad.h);

    if (isTank) {
      // tank parking markings
      g.strokeStyle = 'rgba(242,178,75,0.45)'; g.lineWidth = 2;
      g.strokeRect(x + 60, y + 58, 150, 86);
      g.strokeRect(x + 230, y + 58, 120, 86);
      g.fillStyle = 'rgba(242,178,75,0.6)'; g.font = 'bold 12px monospace'; g.textAlign = 'center';
      g.fillText('MOTOR POOL', x + w / 2, y + 26);
      // warning stripes near gate
      for (var s = 0; s < 6; s++) { rect(g, x - 2, lm.gate.y + s * 12, 10, 6, s % 2 ? '#d3a43a' : '#2b2b2b'); }
      // crates/barriers
      rect(g, x + w - 70, y + h - 64, 44, 34, '#556b3a'); g.strokeStyle = '#2f3a20'; g.strokeRect(x + w - 70, y + h - 64, 44, 34);
    } else {
      // helipad H
      var cx = x + w / 2, cy = y + h / 2 - 10;
      circ(g, cx, cy, 78, 'rgba(40,45,42,0.0)');
      g.strokeStyle = 'rgba(245,245,240,0.75)'; g.lineWidth = 4;
      g.beginPath(); g.arc(cx, cy, 74, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(cx, cy, 68, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 8;
      g.beginPath(); g.moveTo(cx - 28, cy - 34); g.lineTo(cx - 28, cy + 34); g.stroke();
      g.beginPath(); g.moveTo(cx + 28, cy - 34); g.lineTo(cx + 28, cy + 34); g.stroke();
      g.beginPath(); g.moveTo(cx - 28, cy); g.lineTo(cx + 28, cy); g.stroke();
      g.fillStyle = 'rgba(245,245,240,0.8)'; g.font = 'bold 16px monospace'; g.textAlign = 'center'; g.fillText('H', cx, cy + 58);
      g.fillStyle = 'rgba(242,178,75,0.6)'; g.font = 'bold 12px monospace'; g.fillText('RESTRICTED HELIPAD', x + w / 2, y + 26);
      // warning stripes near gate
      for (var s2 = 0; s2 < 6; s2++) { rect(g, lm.gate.x + s2 * 12, y + h - 10, 6, 10, s2 % 2 ? '#d3a43a' : '#2b2b2b'); }
      // windsock pole
      g.strokeStyle = '#c7d3dd'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + w - 44, y + 42); g.lineTo(x + w - 44, y + 96); g.stroke();
      rect(g, x + w - 44, y + 42, 22, 8, '#ff6b4a');
      rect(g, x + w - 22, y + 44, 10, 4, '#ffd166');
    }

    // perimeter fence
    var gate = lm.gate;
    var gateOpen = !!(B._militaryGates && B._militaryGates[id]);
    var gateVertical = gate.h >= gate.w;
    function fenceSeg(sx, sy, sw, sh) {
      rect(g, sx, sy, sw, sh, 'rgba(150,165,175,0.22)');
      g.strokeStyle = 'rgba(180,195,205,0.65)'; g.lineWidth = 1;
      if (sw > sh) {
        for (var mx = sx; mx <= sx + sw; mx += 10) { g.beginPath(); g.moveTo(mx, sy); g.lineTo(mx + 6, sy + sh); g.stroke(); }
      } else {
        for (var my = sy; my <= sy + sh; my += 10) { g.beginPath(); g.moveTo(sx, my); g.lineTo(sx + sw, my + 6); g.stroke(); }
      }
      g.strokeStyle = '#9fb2bf'; g.lineWidth = 1.5; g.strokeRect(sx, sy, sw, sh);
    }
    if (gateVertical) {
      fenceSeg(x, y, w, 6);
      fenceSeg(x, y + h - 6, w, 6);
      fenceSeg(x + w - 6, y, 6, h);
      fenceSeg(x, y, 6, gate.y - y);
      fenceSeg(x, gate.y + gate.h, 6, (y + h) - (gate.y + gate.h));
      if (gateOpen) {
        g.strokeStyle = 'rgba(140,220,150,0.7)'; g.lineWidth = 2;
        g.strokeRect(x - 2, gate.y - 2, 10, gate.h + 4);
        g.fillStyle = 'rgba(120,255,150,0.12)'; g.fillRect(x + 2, gate.y, 10, gate.h);
      } else {
        fenceSeg(x, gate.y, 6, gate.h);
        g.strokeStyle = '#ffd166'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x - 2, gate.y + gate.h / 2 - 8); g.lineTo(x + 8, gate.y + gate.h / 2 + 8); g.stroke();
        g.beginPath(); g.moveTo(x + 8, gate.y + gate.h / 2 - 8); g.lineTo(x - 2, gate.y + gate.h / 2 + 8); g.stroke();
      }
    } else {
      // south-wall gate
      fenceSeg(x, y, w, 6);
      fenceSeg(x, y, 6, h);
      fenceSeg(x + w - 6, y, 6, h);
      fenceSeg(x, y + h - 6, gate.x - x, 6);
      fenceSeg(gate.x + gate.w, y + h - 6, (x + w) - (gate.x + gate.w), 6);
      if (gateOpen) {
        g.strokeStyle = 'rgba(140,220,150,0.7)'; g.lineWidth = 2;
        g.strokeRect(gate.x - 2, y + h - 10, gate.w + 4, 12);
        g.fillStyle = 'rgba(120,255,150,0.12)'; g.fillRect(gate.x, y + h - 10, gate.w, 10);
      } else {
        fenceSeg(gate.x, y + h - 6, gate.w, 6);
        g.strokeStyle = '#ffd166'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(gate.x + gate.w / 2 - 8, y + h - 10); g.lineTo(gate.x + gate.w / 2 + 8, y + h + 2); g.stroke();
        g.beginPath(); g.moveTo(gate.x + gate.w / 2 + 8, y + h - 10); g.lineTo(gate.x + gate.w / 2 - 8, y + h + 2); g.stroke();
      }
    }

    // hazard sign near gate
    var sx2 = gateVertical ? (x - 18) : (gate.x - 24);
    var sy2 = gateVertical ? (gate.y - 26) : (y + h + 8);
    rect(g, sx2, sy2, 22, 18, '#1a1f28');
    g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(sx2 + 11, sy2 + 2); g.lineTo(sx2 + 20, sy2 + 16); g.lineTo(sx2 + 2, sy2 + 16); g.closePath(); g.fill();
    g.fillStyle = '#1a1f28'; g.font = 'bold 10px monospace'; g.textAlign = 'center'; g.fillText('!', sx2 + 11, sy2 + 14);
  }

  function setGarageDoorClosed(closed) {
    B._garageDoorClosed = !!closed;
    var lm = NC.World && NC.World.LANDMARKS && NC.World.LANDMARKS.garage;
    if (!lm) return;
    // remove existing garage door solid
    if (B._garageDoorSolid && NC.World && NC.World.solids) {
      var idx = NC.World.solids.indexOf(B._garageDoorSolid);
      if (idx !== -1) NC.World.solids.splice(idx, 1);
      B._garageDoorSolid = null;
    }
    if (B._garageDoorClosed) {
      B._garageDoorSolid = addSolidRect(lm.footprint.x + lm.footprint.w - 8, lm.door.y, 8, lm.door.h, { kind: 'garageDoor', name: "Mara's Garage door" });
    }
  }

  function setBodyShopDoorClosed(closed) {
    B._bodyShopDoorClosed = !!closed;
    var lm = NC.World && NC.World.LANDMARKS && NC.World.LANDMARKS.bodyShop;
    if (!lm) return;
    if (B._bodyShopDoorSolid && NC.World && NC.World.solids) {
      var idx = NC.World.solids.indexOf(B._bodyShopDoorSolid);
      if (idx !== -1) NC.World.solids.splice(idx, 1);
      B._bodyShopDoorSolid = null;
    }
    if (B._bodyShopDoorClosed) {
      // South wall door: thin solid across the bay opening.
      B._bodyShopDoorSolid = addSolidRect(lm.door.x, lm.footprint.y + lm.footprint.h - 8, lm.door.w, 8, { kind: 'bodyShopDoor', name: 'Dockside Fix & Paint door' });
    }
  }

  function setMilitaryGateOpen(zoneId, open) {
    B._militaryGates = B._militaryGates || {};
    B._militaryGates[zoneId] = !!open;
    B._militaryGateSolids = B._militaryGateSolids || {};
    var lm = NC.World && NC.World.LANDMARKS && NC.World.LANDMARKS[zoneId];
    if (!lm || !lm.gate) return;
    var old = B._militaryGateSolids[zoneId];
    if (old && NC.World && NC.World.solids) {
      var idx = NC.World.solids.indexOf(old);
      if (idx !== -1) NC.World.solids.splice(idx, 1);
      B._militaryGateSolids[zoneId] = null;
    }
    if (!B._militaryGates[zoneId]) {
      // Closed gate blocks the gap.
      B._militaryGateSolids[zoneId] = addSolidRect(lm.gate.x, lm.gate.y, lm.gate.w, lm.gate.h, { kind: 'militaryGate', name: lm.name + ' gate', zoneId: zoneId });
    }
  }
  B.setGarageDoorClosed = setGarageDoorClosed;
  B.setBodyShopDoorClosed = setBodyShopDoorClosed;
  B.setMilitaryGateOpen = setMilitaryGateOpen;

  // --------------------------------------------------------------------- init
  function init() {
    B.list.length = 0; B._items.length = 0; B._neons.length = 0; B._neonRecs = []; B.warnings = [];
    B._garageDoorSolid = null; B._bodyShopDoorSolid = null;
    B._militaryGateSolids = {};
    // Keep existing open/closed state across init unless never set.
    // Body shop door defaults OPEN so drive-in entry always works; it closes only during an active Pay 'n' Spray session.
    if (B._garageDoorClosed === undefined) B._garageDoorClosed = false;
    if (B._bodyShopDoorClosed === undefined) B._bodyShopDoorClosed = false;
    B._militaryGates = B._militaryGates || {};
    NC.World.clearSolids();
    var W = NC.World, LM = W.LANDMARKS;

    // ---------------- Sal's Scrapyard
    var sal = LM.salYard;
    addItem(sal.plot.x, sal.plot.y, sal.plot.w, sal.plot.h, 16, drawSal);
    B.list.push({ x: sal.footprint.x, y: sal.footprint.y, w: sal.footprint.w, h: sal.footprint.h, kind: 'scrapyard', name: "Sal's Scrapyard" });
    // fence solids (gate east y610..770 left OPEN; wide enough for car access)
    addSolidRect(40, 500, 260, 6, { kind: 'fence', name: "Sal's north fence" });
    addSolidRect(40, 844, 260, 6, { kind: 'fence', name: "Sal's south fence" });
    addSolidRect(40, 500, 6, 350, { kind: 'fence', name: "Sal's west fence" });
    addSolidRect(294, 500, 6, 110, { kind: 'fence', name: "Sal's east fence N" }); // ends at 610
    addSolidRect(294, 770, 6, 80, { kind: 'fence', name: "Sal's east fence S" });  // starts at 770
    // shed + edge clutter solids (all outside r105 sale circle around 165,690)
    addSolidRect(48, 508, 72, 44, { kind: 'shed', name: "Sal's shed" });
    addSolidRect(48, 560, 44, 30, { kind: 'scrapPile' });
    addSolidRect(44, 795, 52, 40, { kind: 'scrapPile' });
    addSolidRect(150, 508, 60, 28, { kind: 'scrapPile' });
    addSolidRect(240, 510, 56, 36, { kind: 'scrapPile' });
    addSolidRect(230, 800, 64, 40, { kind: 'crushedCar' });
    addSolidRect(222, 562, 62, 36, { kind: 'crushedCar' });
    addNeon("SAL'S", 84, 525, '#ff5da2', 14, 5.1);

    // ---------------- Vesper Grand Hotel (sprite incl. forecourt)
    var hg = LM.vesperGrand, hf = hg.footprint;
    addItem(hf.x, hf.y, hf.w, (hg.forecourt.y + hg.forecourt.h) - hf.y, 18, drawHotel);
    addRecord({ x: hf.x, y: hf.y, w: hf.w, h: hf.h, kind: 'hotel', name: 'Vesper Grand Hotel' }, true, { kind: 'hotel', name: 'Vesper Grand Hotel' });
    addSolidRect(1262, 780, 12, 12, { kind: 'pillar' }); // canopy pillars OUTSIDE forecourt
    addSolidRect(1546, 780, 12, 12, { kind: 'pillar' });
    addNeon('HOTEL', 1410, 788, '#ffd166', 16, 9.3);

    // ---------------- Banks (footprint solid; marker plaza south open)
    function bank(id, sign, accent, neonCol, seed) {
      var lm = LM[id], fp = lm.footprint, mk = lm.marker;
      var spriteH = (mk.y + mk.r + 12) - fp.y;
      addItem(fp.x, fp.y, fp.w, spriteH, 16, function (g) {
        var plaza = { x: fp.x + 30, y: fp.y + fp.h, w: fp.w - 60, h: spriteH - fp.h };
        drawBank(g, fp, plaza, sign, accent, seed);
      });
      addRecord({ x: fp.x, y: fp.y, w: fp.w, h: fp.h, kind: 'bank', name: lm.name }, true, { kind: 'bank', name: lm.name });
      addNeon(sign, fp.x + fp.w / 2, fp.y + fp.h - 24, neonCol, 13, seed * 0.31);
    }
    bank('firstMeridian', 'FIRST MERIDIAN', '#3d7ea6', '#6ee7ef', 5101);
    bank('harborSavings', 'HARBOR SAVINGS', '#2a7c86', '#7cfc9a', 5201);
    bank('vesperTrust', 'VESPER TRUST', '#8a6d2f', '#ffd166', 5301);

    // ---------------- Vesper City PD (sprite incl. open forecourt)
    var pd = LM.vesperPD, pf = pd.footprint;
    addItem(pd.forecourt.x, pf.y, pd.forecourt.w, (pd.forecourt.y + pd.forecourt.h) - pf.y, 16, drawPD);
    addRecord({ x: pf.x, y: pf.y, w: pf.w, h: pf.h, kind: 'police', name: 'Vesper City PD' }, true, { kind: 'police', name: 'Vesper City PD' });
    addNeon('POLICE', pf.x + pf.w / 2, pf.y + pf.h - 16, '#5aa0ff', 14, 7.7);

    // ---------------- Pier 9 (sprite incl. open yard)
    var p9 = LM.pier9, wf = p9.footprint;
    addItem(p9.yard.x, wf.y, p9.yard.w, (p9.yard.y + p9.yard.h) - wf.y, 16, drawPier);
    addRecord({ x: wf.x, y: wf.y, w: wf.w, h: wf.h, kind: 'warehouse', name: 'Pier 9 Warehouse' }, true, { kind: 'warehouse', name: 'Pier 9 Warehouse' });
    // containers/crates ONLY along outer yard edges (fight centre 2070,2038 clear)
    addSolidRect(1848, 1958, 52, 86, { kind: 'container' });
    addSolidRect(1848, 2052, 52, 62, { kind: 'container' });
    addSolidRect(2224, 1958, 68, 86, { kind: 'container' });
    addSolidRect(2224, 2052, 68, 62, { kind: 'container' });
    // crate stacks (visuals drawn in drawPier9) — solid so player can't walk over them
    addSolidRect(1852, 2096, 84, 30, { kind: 'crates', name: 'Pier 9 crates' });
    addSolidRect(2200, 2096, 92, 30, { kind: 'crates', name: 'Pier 9 crates' });
    addSolidRect(1852, 2096, 84, 30, { kind: 'crates' });
    addSolidRect(2200, 2096, 92, 30, { kind: 'crates' });

    // ---------------- St. Jude Lighthouse (whole-block park sprite)
    var lh = LM.lighthouse, lhBlk = null;
    for (var bi = 0; bi < W.BLOCKS.length; bi++) if (W.BLOCKS[bi].c === 3 && W.BLOCKS[bi].r === 2) lhBlk = W.BLOCKS[bi];
    addItem(lhBlk.x, lhBlk.y, lhBlk.w, lhBlk.h, 12, drawLighthouse);
    B.list.push({ x: lh.tower.x - lh.tower.r, y: lh.tower.y - lh.tower.r, w: lh.tower.r * 2, h: lh.tower.r * 2, kind: 'lighthouse', name: 'St. Jude Lighthouse' });
    addSolidRect(2832, 1742, 116, 116, { kind: 'lighthouse', name: 'St. Jude Lighthouse' }); // tower r58 as square approx
    addSolidRect(2512, 1706, 96, 64, { kind: 'cottage', name: 'Keeper Cottage' });

    // ---------------- Dedicated shop buildings (placed across the map; entrances kept clear)
    addShopBuildings();

    // ---------------- Mara's Garage (player car storage)
    var gar = LM.garage, gf = gar.footprint;
    B._garageDoorSolid = null;
    addItem(gar.plot.x, gar.plot.y, gar.plot.w + 60, gar.plot.h + 20, 18, drawGarage);
    addRecord({ x: gf.x, y: gf.y, w: gf.w, h: gf.h, kind: 'garage', name: gar.name, entry: gar.entry, marker: gar.marker }, false, { kind: 'garage', name: gar.name });
    // Walls: north, south, west, east split around door gap (door y 1208-1264)
    addSolidRect(gf.x, gf.y, gf.w, 8, { kind: 'garageWall', name: "Mara's Garage north wall" });
    addSolidRect(gf.x, gf.y + gf.h - 8, gf.w, 8, { kind: 'garageWall', name: "Mara's Garage south wall" });
    addSolidRect(gf.x, gf.y, 8, gf.h, { kind: 'garageWall', name: "Mara's Garage west wall" });
    addSolidRect(gf.x + gf.w - 8, gf.y, 8, (gar.door.y - gf.y), { kind: 'garageWall', name: "Mara's Garage east wall N" });
    addSolidRect(gf.x + gf.w - 8, gar.door.y + gar.door.h, 8, (gf.y + gf.h) - (gar.door.y + gar.door.h), { kind: 'garageWall', name: "Mara's Garage east wall S" });
    addNeon("MARA'S GARAGE", gf.x + gf.w / 2 - 10, gf.y + gf.h - 16, '#ffd166', 12, 44.1);
    // Default door open (player can drive in). Interactions can close it.
    setGarageDoorClosed(!!B._garageDoorClosed);

    // ---------------- Dockside Fix & Paint (drive-in body shop)
    var bs = LM.bodyShop, bf = bs.footprint;
    B._bodyShopDoorSolid = null;
    addItem(bs.plot.x, bs.plot.y, bs.plot.w + 20, bs.plot.h + 60, 20, drawBodyShop);
    addRecord({ x: bf.x, y: bf.y, w: bf.w, h: bf.h, kind: 'bodyShop', name: bs.name, entry: bs.entry, marker: bs.marker, bay: bs.bay }, false, { kind: 'bodyShop', name: bs.name });
    // Walls with south drive-in bay opening (door x 1368-1428)
    addSolidRect(bf.x, bf.y, bf.w, 8, { kind: 'bodyShopWall', name: 'Fix & Paint north wall' });
    addSolidRect(bf.x, bf.y, 8, bf.h, { kind: 'bodyShopWall', name: 'Fix & Paint west wall' });
    addSolidRect(bf.x + bf.w - 8, bf.y, 8, bf.h, { kind: 'bodyShopWall', name: 'Fix & Paint east wall' });
    addSolidRect(bf.x, bf.y + bf.h - 8, (bs.door.x - bf.x), 8, { kind: 'bodyShopWall', name: 'Fix & Paint south wall W' });
    addSolidRect(bs.door.x + bs.door.w, bf.y + bf.h - 8, (bf.x + bf.w) - (bs.door.x + bs.door.w), 8, { kind: 'bodyShopWall', name: 'Fix & Paint south wall E' });
    addNeon('FIX & PAINT', bf.x + 78, bf.y + bf.h - 16, '#6ee7ef', 12, 77.2);
    setBodyShopDoorClosed(!!B._bodyShopDoorClosed);

    // ---------------- Military compounds (restricted, gated)
    B._militaryGates = B._militaryGates || {};
    B._militaryGateSolids = B._militaryGateSolids || {};
    function addMilitaryCompound(id) {
      var lm = LM[id], fp = lm.footprint, gate = lm.gate;
      addItem(lm.plot.x - 24, lm.plot.y - 10, lm.plot.w + 50, lm.plot.h + 40, 20, function (g) { drawMilitaryCompound(g, id); });
      addRecord({ x: fp.x, y: fp.y, w: fp.w, h: fp.h, kind: id, name: lm.name, entry: lm.gateEntry, marker: lm.marker, gate: gate }, false, { kind: id, name: lm.name });
      // Perimeter fence solids with gate gap.
      var gateVertical = gate.h >= gate.w;
      if (gateVertical) {
        // Gate on west wall.
        addSolidRect(fp.x, fp.y, fp.w, 6, { kind: 'fence', name: lm.name + ' north fence' });
        addSolidRect(fp.x, fp.y + fp.h - 6, fp.w, 6, { kind: 'fence', name: lm.name + ' south fence' });
        addSolidRect(fp.x + fp.w - 6, fp.y, 6, fp.h, { kind: 'fence', name: lm.name + ' east fence' });
        addSolidRect(fp.x, fp.y, 6, gate.y - fp.y, { kind: 'fence', name: lm.name + ' west fence N' });
        addSolidRect(fp.x, gate.y + gate.h, 6, (fp.y + fp.h) - (gate.y + gate.h), { kind: 'fence', name: lm.name + ' west fence S' });
      } else {
        // Gate on south wall.
        addSolidRect(fp.x, fp.y, fp.w, 6, { kind: 'fence', name: lm.name + ' north fence' });
        addSolidRect(fp.x, fp.y, 6, fp.h, { kind: 'fence', name: lm.name + ' west fence' });
        addSolidRect(fp.x + fp.w - 6, fp.y, 6, fp.h, { kind: 'fence', name: lm.name + ' east fence' });
        addSolidRect(fp.x, fp.y + fp.h - 6, gate.x - fp.x, 6, { kind: 'fence', name: lm.name + ' south fence W' });
        addSolidRect(gate.x + gate.w, fp.y + fp.h - 6, (fp.x + fp.w) - (gate.x + gate.w), 6, { kind: 'fence', name: lm.name + ' south fence E' });
      }
      // Default gate closed (locked until minigame/unlock).
      B._militaryGates[id] = false;
      B._militaryGateSolids[id] = null;
      setMilitaryGateOpen(id, false);
      addNeon(id === 'militaryTank' ? 'MOTOR POOL' : 'HELIPAD', fp.x + fp.w / 2, fp.y + 20, '#ff6b4a', 12, id === 'militaryTank' ? 88.1 : 88.2);
    }
    addMilitaryCompound('militaryTank');
    addMilitaryCompound('militaryHeli');

    // ---------------- Generic blocks c0r0, c0r1, c2r1, c3r1
    var gb = W.GENERIC_BLOCKS;
    for (var gi = 0; gi < gb.length; gi++) fillRegion(gb[gi].x, gb[gi].y, gb[gi].w, gb[gi].h, 7000 + gi * 131, 'Block c' + gb[gi].c + 'r' + gb[gi].r);

    // ---------------- Non-reserved edge strips
    // Keep strips off roads/sidewalks and OFF the east/south promenade so docks stay walkable.
    var xSegs = [[10, 330], [514, 990], [1174, 1650], [1834, 2310], [2494, 2970], [3154, 3390]];
    var si;
    for (si = 0; si < xSegs.length; si++) // top strip y0..274
      fillRegion(xSegs[si][0], 8, xSegs[si][1] - xSegs[si][0], 258, 8100 + si * 17, 'Northgate');
    var leftY = [[1066, 1514], [1686, 2134]]; // left strip, Sal plot segment excluded
    for (si = 0; si < leftY.length; si++)
      fillRegion(8, leftY[si][0], 318, leftY[si][1] - leftY[si][0], 8300 + si * 19, 'Sal Lane');
    var rightY = [[446, 894], [1066, 1514], [1686, 2134]];
    for (si = 0; si < rightY.length; si++)
      fillRegion(3154, rightY[si][0], 236, rightY[si][1] - rightY[si][0], 8500 + si * 23, 'Bayfront'); // ends at 3390, before promenade
    for (si = 0; si < xSegs.length; si++) // bottom strip above south promenade (promenade starts at y=2400)
      fillRegion(xSegs[si][0], 2312, xSegs[si][1] - xSegs[si][0], 80, 8700 + si * 29, 'Dockside'); // ends at 2392

    validate();
  }

  // Clear zones that must stay solid-free: rects and circles.
  function bankPlazaRect(lm) {
    var fp = lm.footprint, mk = lm.marker;
    // Plaza/marker approach below the bank footprint. Keep marker reachable but never overlap the building solid.
    return { x: fp.x + 20, y: fp.y + fp.h, w: fp.w - 40, h: (mk.y + mk.r + 14) - (fp.y + fp.h) };
  }
  function clearZones() {
    var LM = NC.World.LANDMARKS;
    var z = [
      { rect: LM.vesperGrand.forecourt, label: 'hotel forecourt' },
      { rect: LM.vesperPD.forecourt, label: 'PD forecourt' },
      { rect: LM.salYard.gate, label: "Sal's gate" },
      { rect: { x: 300, y: 610, w: 44, h: 160 }, label: "Sal's gate approach" },
      { circle: { x: 165, y: 690, r: 105 }, label: "Sal's sale circle" },
      { circle: { x: 2070, y: 2038, r: 130 }, label: 'Pier 9 fight area' },
      { circle: { x: 2740, y: 2012, r: 96 }, label: 'lighthouse plaza' },
      { rect: bankPlazaRect(LM.firstMeridian), label: 'First Meridian marker plaza' },
      { rect: bankPlazaRect(LM.harborSavings), label: 'Harbor Savings marker plaza' },
      { rect: bankPlazaRect(LM.vesperTrust), label: 'Vesper Trust marker plaza' },
      // Docks/promenade are walkable land (visuals by Roads). No building solids.
      { rect: { x: C.ROAD_END_X, y: 0, w: C.LAND_RIGHT - C.ROAD_END_X, h: C.LAND_BOTTOM }, label: 'east promenade' },
      { rect: { x: 0, y: C.ROAD_END_Y, w: C.LAND_RIGHT, h: C.LAND_BOTTOM - C.ROAD_END_Y }, label: 'south promenade' }
    ];
    return z;
  }
  function rectCircleDist(r, c) {
    var nx = clamp(c.x, r.x, r.x + r.w), ny = clamp(c.y, r.y, r.y + r.h);
    return Math.hypot(c.x - nx, c.y - ny);
  }
  function roadOverlapRect(r) {
    // Road surface bands only (not sidewalks). Any overlap means the solid blocks traffic.
    for (var i = 0; i < C.EW_Y.length; i++) {
      var cy = C.EW_Y[i], top = cy - C.ROAD_HALF, bot = cy + C.ROAD_HALF;
      if (r.y < bot && r.y + r.h > top && r.x < C.ROAD_END_X && r.x + r.w > 0) return true;
    }
    for (var j = 0; j < C.NS_X.length; j++) {
      var cx = C.NS_X[j], left = cx - C.ROAD_HALF, right = cx + C.ROAD_HALF;
      if (r.x < right && r.x + r.w > left && r.y < C.ROAD_END_Y && r.y + r.h > 0) return true;
    }
    return false;
  }
  function validate() {
    var solids = NC.World.solids, zones = clearZones(), warns = [];
    for (var i = solids.length - 1; i >= 0; i--) {
      var s = solids[i];
      var bad = false, reason = '';
      if (s.x < 0 || s.y < 0 || s.x + s.w > C.LAND_RIGHT || s.y + s.h > C.LAND_BOTTOM) {
        bad = true; reason = 'solid outside land';
      }
      for (var zi = 0; zi < zones.length && !bad; zi++) {
        var zn = zones[zi];
        if (zn.rect) {
          if (U.rectsOverlap(s, zn.rect, -1)) { bad = true; reason = 'solid in ' + zn.label; }
        } else if (rectCircleDist(s, zn.circle) < zn.circle.r - 1) {
          bad = true; reason = 'solid in ' + zn.label;
        }
      }
      // Solids must not sit on road surfaces (fence/gate corridor exempt: x<=340 near Sal handled by zone checks;
      // generic buildings are inset from block edges, landmark footprints are inside blocks).
      if (!bad && roadOverlapRect(s)) {
        bad = true; reason = 'solid on road';
      }
      if (bad) {
        warns.push(reason + ': ' + JSON.stringify(s.meta || s));
        solids.splice(i, 1); // prune so gameplay never gets blocked by a bad solid
      }
    }
    B.warnings = warns;
    if (warns.length) { for (var wi = 0; wi < warns.length; wi++) console.warn('[Buildings] pruned ' + warns[wi]); }
  }

  // --------------------------------------------------------------------- draw
  function visible(x, y, w, h, cam, pad) {
    pad = pad == null ? 60 : pad;
    return x + w > cam.x - pad && x < cam.x + C.VIEW_W + pad && y + h > cam.y - pad && y < cam.y + C.VIEW_H + pad;
  }
  function neonAlpha(seed, t) {
    var ph = (t * 0.9 + seed) % 11;
    if (ph < 0.07) return 0.25;                    // occasional dropout
    if (Math.sin(t * 23 + seed * 9) > 0.985) return 0.4; // buzz flicker
    return 0.92;
  }
  function drawNeon(g, n, t) {
    var a = neonAlpha(n.seed, t);
    g.save();
    g.font = 'bold ' + n.size + 'px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = n.color; g.shadowBlur = 12;
    g.globalAlpha = a * 0.55; g.fillStyle = n.color;
    g.fillText(n.text, n.x, n.y);
    g.globalAlpha = a; g.fillStyle = '#ffffff';
    g.fillText(n.text, n.x, n.y);
    g.restore();
  }

  function draw(ctx, cam, t) {
    cam = cam || NC.Camera; if (t == null) t = B._t;
    ctx.save();
    // Apply world transform only when caller has not already done so.
    try {
      var tr = ctx.getTransform ? ctx.getTransform() : null;
      if (tr && Math.abs(tr.e) < 0.5 && Math.abs(tr.f) < 0.5 && ((cam.x || 0) !== 0 || (cam.y || 0) !== 0 || (cam.ox || 0) !== 0 || (cam.oy || 0) !== 0)) {
        ctx.translate(-(cam.x + (cam.ox || 0)), -(cam.y + (cam.oy || 0)));
      }
    } catch (e) { /* assume caller already translated */ }
    var i, it;
    for (i = 0; i < B._items.length; i++) {
      it = B._items[i];
      if (!visible(it.x, it.y, it.w, it.h, cam, 70)) continue;
      if (it.sprite) ctx.drawImage(it.sprite.cv, it.x - it.sprite.pad, it.y - it.sprite.pad);
      else { ctx.save(); ctx.translate(-it.x, -it.y); it.drawFn(ctx); ctx.restore(); }
    }
    // flickering lit windows (live overlay on generic buildings)
    var recs = B._neonRecs || [];
    for (i = 0; i < recs.length; i++) {
      var rec = recs[i];
      if (!rec.flickers || !rec.flickers.length) continue;
      if (!visible(rec.x, rec.y, rec.w, rec.h, cam, 40)) continue;
      for (var fi = 0; fi < rec.flickers.length; fi++) {
        var f = rec.flickers[fi];
        var on = Math.sin(t * 1.7 + f.seed) > -0.55;
        rect(ctx, f.x, f.y, f.w, f.h, on ? '#f5c56b' : '#141a22');
      }
    }
    // live neon signs
    for (i = 0; i < B._neons.length; i++) {
      var n = B._neons[i];
      if (!visible(n.x - 90, n.y - 20, 180, 40, cam, 30)) continue;
      drawNeon(ctx, n, t);
    }
    ctx.restore();
  }

  function drawForeground(ctx, cam, t) {
    cam = cam || NC.Camera; if (t == null) t = B._t;
    var tx = 2890, ty = 1800;
    if (!visible(tx - 1000, ty - 1000, 2000, 2000, cam, 0)) return;
    ctx.save();
    try {
      var tr = ctx.getTransform ? ctx.getTransform() : null;
      if (tr && Math.abs(tr.e) < 0.5 && Math.abs(tr.f) < 0.5 && ((cam.x || 0) !== 0 || (cam.y || 0) !== 0 || (cam.ox || 0) !== 0 || (cam.oy || 0) !== 0)) {
        ctx.translate(-(cam.x + (cam.ox || 0)), -(cam.y + (cam.oy || 0)));
      }
    } catch (e) { /* assume caller already translated */ }
    var ang = -0.5 + t * 0.32, len = 980, half = 0.085;
    ctx.globalCompositeOperation = 'lighter';
    for (var k = 0; k < 2; k++) {
      var a = ang + k * Math.PI;
      var ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len;
      var px = Math.cos(a + Math.PI / 2) * Math.sin(half) * len, py = Math.sin(a + Math.PI / 2) * Math.sin(half) * len;
      var nx = tx + Math.cos(a - half) * len, ny = ty + Math.sin(a - half) * len;
      var fx2 = tx + Math.cos(a + half) * len, fy2 = ty + Math.sin(a + half) * len;
      var gr = ctx.createLinearGradient(tx, ty, ex, ey);
      gr.addColorStop(0, 'rgba(255,240,190,0.34)');
      gr.addColorStop(0.55, 'rgba(255,240,190,0.12)');
      gr.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(nx, ny);
      ctx.quadraticCurveTo(ex + px * 0.2, ey + py * 0.2, fx2, fy2); ctx.closePath(); ctx.fill();
    }
    var pulse = 0.75 + 0.25 * Math.sin(t * 2.4);
    var rg = ctx.createRadialGradient(tx, ty, 2, tx, ty, 64);
    rg.addColorStop(0, 'rgba(255,230,160,' + (0.5 * pulse) + ')');
    rg.addColorStop(1, 'rgba(255,230,160,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(tx, ty, 64, 0, TAU); ctx.fill();
    ctx.restore();
  }
})();
