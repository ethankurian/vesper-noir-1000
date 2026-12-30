/* VESPER NOIR: 1000 — Combat: bullets + hittable targets.
 * Contract: docs/CONTRACTS.md §4 Combat. Classic script, window.NC. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};

  const MAX_BULLETS = 300;
  const MAX_SPARKS = 90;

  function worldRefs() {
    const cfg = NC.CFG || {};
    return {
      w: cfg.WORLD_W || 3920,
      h: cfg.WORLD_H || 2960
    };
  }

  const Combat = NC.Combat = {
    bullets: [],
    targets: [],
    sparks: [],
    _inited: false,

    init() {
      this._inited = true;
      if (!this.bullets) this.bullets = [];
      if (!this.targets) this.targets = [];
      if (!this.sparks) this.sparks = [];
    },

    reset() {
      // Main calls Combat.reset before Player/Civilians/etc re-register targets.
      this.bullets.length = 0;
      this.targets.length = 0;
      this.sparks.length = 0;
    },

    addTarget(t) {
      if (!t || typeof t !== 'object') return null;
      if (this.targets.indexOf(t) < 0) {
        if (t.alive === undefined) t.alive = true;
        if (t.team === undefined) t.team = 'civ';
        if (!(t.r > 0)) t.r = 12;
        this.targets.push(t);
      }
      return t;
    },

    removeTarget(t) {
      if (!t) return;
      const i = this.targets.indexOf(t);
      if (i >= 0) this.targets.splice(i, 1);
    },

    addBullet(opts) {
      opts = opts || {};
      if (this.bullets.length >= MAX_BULLETS) this.bullets.shift();
      const b = {
        x: +opts.x || 0, y: +opts.y || 0,
        vx: +opts.vx || 0, vy: +opts.vy || 0,
        damage: opts.damage != null ? +opts.damage : (opts.dmg != null ? +opts.dmg : 10),
        team: opts.team || 'player',
        owner: opts.owner !== undefined ? opts.owner : (opts.team || 'player'),
        color: opts.color || '#f2b24b',
        life: opts.life != null ? +opts.life : (opts.ttl != null ? +opts.ttl : 1.4),
        maxLife: opts.life != null ? +opts.life : (opts.ttl != null ? +opts.ttl : 1.4),
        radius: opts.radius != null ? +opts.radius : 3,
        glow: opts.glow !== undefined ? !!opts.glow : true,
        quiet: !!opts.quiet,
        aoeRadius: Math.max(0, +opts.aoeRadius || 0),
        aoeDamage: (opts.aoeDamage != null) ? +opts.aoeDamage : null,
        aoeColor: opts.aoeColor || null,
        dead: false
      };
      if (!(b.life > 0)) b.life = 1.4;
      // Cap at ~1.4s max life per contract.
      if (b.life > 1.4) { b.life = 1.4; b.maxLife = 1.4; }
      this.bullets.push(b);
      if (NC.Events && NC.Events.emit) {
        NC.Events.emit('gunshot', { x: b.x, y: b.y, team: b.team, owner: b.owner, quiet: b.quiet });
      }
      return b;
    },

    _pruneTargets() {
      for (let i = this.targets.length - 1; i >= 0; i--) {
        if (this.targets[i].alive === false) this.targets.splice(i, 1);
      }
    },

    _spawnSparks(x, y, color, n) {
      for (let i = 0; i < (n || 4); i++) {
        if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
        const a = Math.random() * Math.PI * 2;
        const sp = 30 + Math.random() * 110;
        this.sparks.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.18 + Math.random() * 0.2, maxLife: 0.38, color: color || '#ffd166', r: 1.5 + Math.random() * 1.5
        });
      }
    },

    // Splash damage helper (useful for heli/tank explosions). Hits targets within radius.
    explode(x, y, radius, damage, team, opts) {
      x = +x || 0; y = +y || 0;
      radius = Math.max(0, +radius || 0);
      damage = +damage || 0;
      opts = opts || {};
      const hits = [];
      this._spawnSparks(x, y, opts.color || '#ffb36a', opts.sparks != null ? (+opts.sparks | 0) : 10);
      const list = this.targets.slice();
      for (let i = 0; i < list.length; i++) {
        const tg = list[i];
        if (!tg || tg.alive === false || tg.enabled === false) continue;
        if (team !== undefined && team !== null && tg.team !== undefined && tg.team === team) continue;
        const dx = (tg.x || 0) - x;
        const dy = (tg.y || 0) - y;
        const rr = radius + ((+tg.r > 0) ? +tg.r : 12);
        if (dx * dx + dy * dy <= rr * rr) {
          hits.push(tg);
          if (typeof tg.onHit === 'function') {
            try { tg.onHit(damage, { x: x, y: y, damage: damage, team: team || 'neutral', radius: radius, splash: true }); } catch (e) { /* target fault must not break loop */ }
          }
        }
      }
      if (NC.Events && NC.Events.emit) {
        NC.Events.emit('explosion', { x: x, y: y, radius: radius, damage: damage, team: team || 'neutral', hits: hits.length });
      }
      this._pruneTargets();
      return hits.length;
    },

    update(dt) {
      dt = Math.min(Math.max(+dt || 0, 0), 0.05);
      this._pruneTargets();
      const bounds = worldRefs();
      const World = NC.World || null;

      // Sparks decay (bounded, no leaks).
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
        s.vx *= 0.9; s.vy *= 0.9;
        if (s.life <= 0) this.sparks.splice(i, 1);
      }

      for (let bi = this.bullets.length - 1; bi >= 0; bi--) {
        const b = this.bullets[bi];
        b.life -= dt;
        if (b.life <= 0 || b.dead) { this.bullets.splice(bi, 1); continue; }

        const px = b.x, py = b.y;
        const nx = px + b.vx * dt, ny = py + b.vy * dt;
        let stopT = 1; // fraction along segment where bullet stops
        let hitTarget = null;

        // Earliest solid hit along the segment (sampled ~every 4px).
        let solidT = Infinity;
        if (World && World.pointInSolid) {
          const dist = Math.hypot(nx - px, ny - py);
          const steps = Math.min(64, Math.max(1, Math.ceil(dist / 4)));
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            if (World.pointInSolid(px + (nx - px) * t, py + (ny - py) * t)) { solidT = t; break; }
          }
        }

        // Earliest hittable target along the segment (segment-circle test).
        let bestT = Infinity;
        const dx = nx - px, dy = ny - py;
        const len2 = dx * dx + dy * dy;
        for (let ti = 0; ti < this.targets.length; ti++) {
          const tg = this.targets[ti];
          if (!tg || tg.alive === false || tg.enabled === false) continue;
          if (tg.team !== undefined && tg.team === b.team) continue; // same-team ignore
          const tx = (tg.x || 0) - px, ty = (tg.y || 0) - py;
          let t = len2 > 1e-9 ? (tx * dx + ty * dy) / len2 : 0;
          t = t < 0 ? 0 : (t > 1 ? 1 : t);
          const cx = px + dx * t, cy = py + dy * t;
          const rr = (tg.r || 12) + (b.radius || 3);
          const ddx = cx - tg.x, ddy = cy - tg.y;
          if (ddx * ddx + ddy * ddy <= rr * rr && t < bestT) { bestT = t; hitTarget = tg; }
        }

        if (hitTarget && bestT <= solidT) stopT = bestT;
        else if (solidT !== Infinity) { hitTarget = null; stopT = solidT; }

        b.x = px + dx * stopT;
        b.y = py + dy * stopT;

        // World bounds stop.
        if (b.x < 0 || b.y < 0 || b.x > bounds.w || b.y > bounds.h) {
          this.bullets.splice(bi, 1);
          continue;
        }
        if (stopT < 1) {
          if (hitTarget) b.target = hitTarget;

          const aoeRadius = Math.max(0, +b.aoeRadius || 0);
          if (aoeRadius > 0) {
            // Explosive shell: AOE damages multiple cops/peds, but only ONE vehicle/car.
            this._spawnSparks(b.x, b.y, b.aoeColor || b.color || '#ffb36a', 12);
            try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('explosion'); } catch (e) { /* guarded */ }
            const directVehicle = (hitTarget && hitTarget.car) ? hitTarget : null;
            let vehicleHitDone = false;
            let closestVehicle = null;
            let closestVehicleD2 = Infinity;
            const aoeDmg = (b.aoeDamage != null) ? +b.aoeDamage : (+b.damage || 0);
            const list = this.targets.slice();
            for (let ti = 0; ti < list.length; ti++) {
              const tg = list[ti];
              if (!tg || tg.alive === false || tg.enabled === false) continue;
              if (tg.team !== undefined && tg.team === b.team) continue;
              const dx2 = (tg.x || 0) - b.x;
              const dy2 = (tg.y || 0) - b.y;
              const rr = aoeRadius + ((+tg.r > 0) ? +tg.r : 12);
              if (dx2 * dx2 + dy2 * dy2 > rr * rr) continue;

              if (tg.car) {
                // Only one vehicle total. Prefer the directly hit vehicle.
                if (directVehicle) {
                  if (tg !== directVehicle) continue;
                  if (vehicleHitDone) continue;
                  vehicleHitDone = true;
                } else {
                  const d2v = dx2 * dx2 + dy2 * dy2;
                  if (d2v < closestVehicleD2) { closestVehicleD2 = d2v; closestVehicle = tg; }
                  continue;
                }
              }

              const dmg = (tg === hitTarget) ? (+b.damage || aoeDmg) : aoeDmg;
              if (typeof tg.onHit === 'function') {
                try { tg.onHit(dmg, { x: b.x, y: b.y, damage: dmg, team: b.team || 'neutral', radius: aoeRadius, splash: tg !== hitTarget, aoe: true }); } catch (e) { /* target fault must not break loop */ }
              }
            }
            // If no direct vehicle was hit (e.g. exploded on ground/wall), damage closest vehicle only.
            if (!directVehicle && closestVehicle && !vehicleHitDone) {
              const dmg = (closestVehicle === hitTarget) ? (+b.damage || aoeDmg) : aoeDmg;
              if (typeof closestVehicle.onHit === 'function') {
                try { closestVehicle.onHit(dmg, { x: b.x, y: b.y, damage: dmg, team: b.team || 'neutral', radius: aoeRadius, splash: closestVehicle !== hitTarget, aoe: true }); } catch (e) { /* target fault must not break loop */ }
              }
            } else if (directVehicle && !vehicleHitDone) {
              // Direct vehicle was in radius but loop logic skipped in a weird case; ensure it takes damage.
              const dmg = (+b.damage || aoeDmg);
              if (typeof directVehicle.onHit === 'function') {
                try { directVehicle.onHit(dmg, { x: b.x, y: b.y, damage: dmg, team: b.team || 'neutral', radius: aoeRadius, splash: false, aoe: true }); } catch (e) { /* target fault must not break loop */ }
              }
            }

            if (NC.Events && NC.Events.emit) {
              NC.Events.emit('explosion', { x: b.x, y: b.y, radius: aoeRadius, damage: aoeDmg, team: b.team || 'neutral', hits: 1 });
            }
            this._pruneTargets();
          } else if (hitTarget) {
            this._spawnSparks(b.x, b.y, b.color, 4);
            if (typeof hitTarget.onHit === 'function') {
              try { hitTarget.onHit(b.damage, b); } catch (e) { /* target fault must not break loop */ }
            }
          } else {
            this._spawnSparks(b.x, b.y, '#cfd6df', 3);
          }
          this.bullets.splice(bi, 1);
          continue;
        }
      }
      this._pruneTargets();
    },

    draw(ctx, cam, t) {
      if (!ctx) return;
      const camRef = cam || NC.Camera || null;
      ctx.save();
      // Tracers
      for (let i = 0; i < this.bullets.length; i++) {
        const b = this.bullets[i];
        if (camRef && NC.Util && NC.Util.inView && !NC.Util.inView(b.x, b.y, camRef, 60)) continue;
        const tail = 0.035;
        ctx.strokeStyle = b.color || '#f2b24b';
        ctx.globalAlpha = b.glow ? 0.95 : 0.8;
        ctx.lineWidth = Math.max(1.5, (b.radius || 3) * 0.8);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x - b.vx * tail, b.y - b.vy * tail);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (b.glow) {
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = b.color || '#f2b24b';
          ctx.beginPath();
          ctx.arc(b.x, b.y, (b.radius || 3) * 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(b.x, b.y, Math.max(1, (b.radius || 3) * 0.55), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // Impact sparks
      for (let i = 0; i < this.sparks.length; i++) {
        const s = this.sparks[i];
        ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  };
})();
