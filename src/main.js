/* VESPER NOIR: 1000 — main glue, state machine, loop, render order, audio bridge, debug API.
 * Lead-owned. Each subsystem lives in its own classic script and hangs off window.NC. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const C = NC.CFG, U = NC.Util, Ev = NC.Events;

  function call(path, args) {
    args = args || [];
    try {
      const parts = path.split('.'); let obj = window.NC, fn = null;
      for (let i = 0; i < parts.length - 1; i++) { obj = obj && obj[parts[i]]; }
      fn = obj && obj[parts[parts.length - 1]];
      if (typeof fn === 'function') return fn.apply(obj, args);
    } catch (e) { console.error('[main] ' + path, e); Game.lastError = String(e && e.stack || e); }
    return undefined;
  }
  function has(path) {
    const parts = path.split('.'); let obj = window.NC;
    for (const p of parts) { if (obj == null) return false; obj = obj[p]; }
    return typeof obj === 'function';
  }

  const Game = NC.Game = {
    state: 'boot', prevState: 'boot',
    time: 0, sessionTime: 0, started: false,
    freeRoam: false,
    _finalDeathLose: false,
    stats: { carsSold: 0, banksRobbed: 0, kills: 0, deaths: 0, busted: 0, shotsFired: 0 },
    lastError: null,
    fps: 0,
    _last: 0, _fpsAcc: 0, _fpsFrames: 0,
    _music: null, _ambSig: '',
    canvas: null, ctx: null,
    debug: false,

    // ------------------------------------------------------------------ boot
    init() {
      this.canvas = document.getElementById('game-canvas');
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      if (this.ctx) { this.ctx.imageSmoothingEnabled = true; }
      this.canvas.width = C.VIEW_W; this.canvas.height = C.VIEW_H;

      window.addEventListener('error', (e) => { this.lastError = String(e.message || e.error || 'error'); });
      window.addEventListener('unhandledrejection', (e) => { this.lastError = String(e.reason || 'rejection'); });

      // Input + environment first, then buildings register collision solids, then actors.
      call('Input.init', [this.canvas]);
      call('Weather.init');
      call('Water.init');
      call('Roads.init');
      call('Sky.init');
      call('Buildings.init');
      call('Combat.init');
      call('Vehicles.init');
      call('Player.init');
      call('Civilians.init');
      call('Police.init');
      call('Interactions.init');
      call('Audio.init');
      call('Story.init');
      call('UI.init');
      call('Interactions.syncWorldState');

      // Sensible initial positions before any session starts.
      if (NC.Camera) NC.Camera.snap(1200, 1000);
      if (NC.Player) { NC.Player.x = C.PLAYER_START.x; NC.Player.y = C.PLAYER_START.y; if (NC.Camera) NC.Camera.snap(C.PLAYER_START.x, C.PLAYER_START.y); }

      Ev.emit('game:ready', {});
      this.setState('title');
      this._last = performance.now();
      requestAnimationFrame((ts) => this._frame(ts));
    },

    // ------------------------------------------------------------------ state
    setState(next) {
      if (!next || next === this.state) return;
      const prev = this.state;
      this.prevState = prev; this.state = next;
      if (prev === 'title' && next !== 'title' && this.debug) console.log('[state]', prev, '->', next);
      Ev.emit('game:state', { state: next, prev: prev });
    },

    resetStats() {
      const s = this.stats;
      s.carsSold = 0; s.banksRobbed = 0; s.kills = 0; s.deaths = 0; s.busted = 0; s.shotsFired = 0;
    },

    startGame() {
      this.started = true;
      this.sessionTime = 0;
      this.freeRoam = false;
      this._finalDeathLose = false;
      this.resetStats();
      call('Audio.unlock');
      call('Wallet.reset');
      call('Combat.reset');
      call('Vehicles.reset');
      call('Civilians.reset');
      call('Player.reset', [C.PLAYER_START.x, C.PLAYER_START.y]);
      call('Police.reset');
      call('Interactions.reset');
      call('Weather.set', ['rain']);
      if (NC.Camera) NC.Camera.snap(C.PLAYER_START.x, C.PLAYER_START.y);
      this.setState('playing');
      call('Story.startNewGame');
      // Story.startNewGame opens the intro cutscene; if it was skipped/absent we remain in playing.
      call('Interactions.syncWorldState');
      call('UI.hideAll'); // UI state sync will immediately re-show HUD or hide for cutscene
      call('UI.update', [0]);
      this._music = null;
    },

    togglePause() {
      if (this.state === 'playing') { this.setState('paused'); call('Audio.sfx', ['click']); }
      else if (this.state === 'paused') { this.setState('playing'); call('Audio.sfx', ['click']); }
    },

    playerDown(kind) {
      if (this.state !== 'playing') return;
      const isBust = kind === 'busted';
      const finalShowdown = !!(NC.Story && NC.Story.isFinalShowdownActive && NC.Story.isFinalShowdownActive());
      if (isBust) this.stats.busted++; else this.stats.deaths++;
      if (NC.Player && NC.Player.inCar && NC.Vehicles && NC.Vehicles.remove) {
        // leave the wreck/driver state clean; vehicle remains if player bailed out
        NC.Player.inCar = null;
      }
      // Close shop/robbery UI so death/bust doesn't leave overlays active.
      // Finish any active robbery through Interactions so the minigame fully
      // resolves instead of lingering as a frozen, unclosable overlay.
      try {
        if (NC.Interactions) {
          if (NC.Interactions.closeShop) NC.Interactions.closeShop();
          else NC.Interactions.activeShop = null;
          if (NC.Interactions.activeRobbery) {
            if (typeof NC.Interactions.endRobbery === 'function') NC.Interactions.endRobbery('failed');
            else { NC.Interactions.activeRobbery = null; NC.Interactions.storeMinigame = null; }
          }
        }
      } catch (e) { /* guarded */ }
      if (NC.Audio) { call('Audio.setEngine', [0, false]); call('Audio.setSiren', [0]); call('Audio.sfx', [isBust ? 'bust' : 'death']); }

      // Final showdown/boss fight: no normal respawn. Lose the run and force restart.
      if (finalShowdown) {
        this._finalDeathLose = true;
        if (NC.Story && NC.Story.onFinalShowdownFailed) {
          try { NC.Story.onFinalShowdownFailed(kind); } catch (e) {}
        }
        Ev.emit('game:fined', { kind: isBust ? 'busted' : 'wasted', amount: 0, finalShowdown: true });
        Ev.emit('game:over', { reason: isBust ? 'busted' : 'wasted', finalShowdown: true });
        this.setState(isBust ? 'busted' : 'dead');
        return;
      }

      const allCoins = (NC.Wallet && NC.Wallet.coins) ? NC.Wallet.coins : 0;
      // Fine wallet coins only; Sal's Vault balance (Interactions.vaultBalance) stays safe.
      const fine = call('Wallet.fine', [allCoins, isBust ? 'bail' : 'medical_bill']) || 0;
      // Death/bust penalty: lose gun and carried ammo/gear along with wallet coins.
      if (NC.Player) {
        NC.Player.weapon = null;
        NC.Player.ammoInMag = 0;
        NC.Player.ammoReserve = 0;
        NC.Player.ammo = 0;
        NC.Player.reserveAmmo = 0;
        NC.Player.reserve = 0;
        NC.Player.magAmmo = 0;
        NC.Player.maxAmmo = 0;
        NC.Player.ammoReserveMax = 0;
        NC.Player._lastAmmoInMag = 0;
        NC.Player._lastAmmoReserve = 0;
        NC.Player.reloadT = 0;
        NC.Player.armor = 0;
        NC.Player.smallHeals = 0;
        NC.Player.bigHeals = 0;
        NC.Player.weaponName = '';
        NC.Player.weaponTier = '';
        if (typeof NC.Player._syncAmmoFields === 'function') NC.Player._syncAmmoFields();
      }
      Ev.emit('game:fined', { kind: isBust ? 'busted' : 'wasted', amount: fine });
      this.setState(isBust ? 'busted' : 'dead');
    },

    respawn() {
      if (this.state !== 'dead' && this.state !== 'busted') return;
      // Final showdown failure: do not respawn into the boss fight; force a clean restart.
      if (this._finalDeathLose || (NC.Story && NC.Story.isFinalShowdownActive && NC.Story.isFinalShowdownActive())) {
        this.restart();
        return;
      }
      call('Player.respawn');
      call('Police.clear', ['respawn']);
      call('Story.onRespawn');
      if (NC.Camera && NC.Player) NC.Camera.snap(NC.Player.x, NC.Player.y);
      this.setState('playing');
      call('Audio.sfx', ['ui']);
    },

    finishGame() {
      if (this.state === 'won') return;
      Ev.emit('story:finished', { coins: NC.Wallet ? NC.Wallet.coins : 0 });
      this.setState('won');
      call('Audio.setEngine', [0, false]);
      call('Audio.setSiren', [0]);
    },

    enterFreeRoam() {
      // Only meaningful after finishing the story (won). Be defensive.
      const storyDone = !!(NC.Story && (NC.Story._finished || NC.Story._endingPending));
      if (this.state !== 'won' && !storyDone) return;

      this.freeRoam = true;
      this._finalDeathLose = false;
      this._music = null; // force music bridge to re-evaluate

      // Hide story end card if present.
      try {
        document.querySelectorAll('.vn-endcard').forEach((el) => {
          el.classList.remove('vn-endcard-show');
          el.style.display = 'none';
        });
      } catch (e) { /* guarded */ }

      // Ensure final-showdown assault/police pressure is cleared.
      try { if (NC.Story && NC.Story._endFinalAssault) NC.Story._endFinalAssault('freeroam'); } catch (e) { /* guarded */ }
      try { call('Police.clear', ['freeroam']); } catch (e) { /* guarded */ }
      try { if (NC.Interactions) { if (NC.Interactions.closeShop) NC.Interactions.closeShop(); NC.Interactions.activeShop = null; if (NC.Interactions.activeRobbery) NC.Interactions.activeRobbery = null; NC.Interactions.storeMinigame = null; } } catch (e) { /* guarded */ }
      if (NC.Audio) { call('Audio.setEngine', [0, false]); call('Audio.setSiren', [0]); }

      // Return to normal play without resetting progress/stats/position/loadout.
      this.setState('playing');
      call('UI.hideAll');
      call('UI.update', [0]);
      call('Audio.sfx', ['click']);
      Ev.emit('game:freeroam', { freeRoam: true });
    },

    restart() { call('Audio.sfx', ['click']); location.reload(); },

    // ------------------------------------------------------------------ frame
    _frame(now) {
      requestAnimationFrame((ts) => this._frame(ts));
      let dt = (now - this._last) / 1000; this._last = now;
      if (!(dt > 0)) dt = 1 / 60;
      if (dt > 0.1) dt = 0.1;
      this.time += dt;
      this._fpsAcc += dt; this._fpsFrames++;
      if (this._fpsAcc >= 0.5) { this.fps = Math.round(this._fpsFrames / this._fpsAcc); this._fpsAcc = 0; this._fpsFrames = 0; }
      this.update(dt);
      this.draw();
      if (NC.Input) NC.Input.endFrame();
    },

    update(rawDt) {
      const dt = Math.min(rawDt, 0.05);
      const state = this.state;

      // Always-on atmosphere + UI + audio.
      call('Weather.update', [dt]);
      call('Sky.update', [dt]);

      if (state === 'playing') {
        this.sessionTime += dt;
        // Interactions BEFORE Player so it can consume KeyE (bank hold / car sale).
        call('Civilians.update', [dt]);
        call('Vehicles.update', [dt]);
        call('Interactions.update', [dt]);
        call('Player.update', [dt]);
        call('Police.update', [dt]);
        call('Story.update', [dt]);
        call('Combat.update', [dt]);
        call('Buildings.update', [dt]);
        call('Roads.update', [dt]);
        this._updateCamera(dt);
      } else if (state === 'cutscene') {
        call('Story.update', [dt]);
        if (NC.Camera) NC.Camera.update(dt);
      } else if (state === 'paused' || state === 'dead' || state === 'busted') {
        if (NC.Camera) NC.Camera.update(dt);
      }

      call('UI.update', [dt]);
      this._audioBridge(dt);
    },

    _updateCamera(dt) {
      const P = NC.Player, cam = NC.Camera;
      if (!cam) return;
      cam.update(dt);
      let tx, ty;
      if (P && P.inCar) {
        const car = P.inCar;
        tx = car.x; ty = car.y;
        // gentle look-ahead in direction of travel
        if (car.speed) {
          const k = U.clamp(car.speed / 320, -0.5, 1) * 95;
          tx += Math.cos(car.angle) * k; ty += Math.sin(car.angle) * k;
        }
      } else if (P) {
        tx = P.x; ty = P.y;
        const k = 28; tx += Math.cos(P.angle || 0) * k; ty += Math.sin(P.angle || 0) * k;
      } else { tx = cam.x + C.VIEW_W / 2; ty = cam.y + C.VIEW_H / 2; }
      cam.follow(tx, ty, dt);
    },

    _audioBridge(dt) {
      const A = NC.Audio; if (!A) return;
      call('Audio.update', [dt]);
      const state = this.state;
      // Engine + siren only while actually playing.
      if (state === 'playing') {
        const P = NC.Player;
        if (P && P.inCar) call('Audio.setEngine', [P.inCar.speed || 0, true]);
        else call('Audio.setEngine', [0, false]);
        const stars = NC.Police && NC.Police.getStars ? NC.Police.getStars() : 0;
        call('Audio.setSiren', [stars > 0 ? stars : 0]);
      } else {
        call('Audio.setEngine', [0, false]);
        call('Audio.setSiren', [0]);
      }
      // Music mood selection.
      let mode = 'none';
      if (state === 'title') mode = 'title';
      else if (state === 'won') mode = 'ending';
      else if (state === 'cutscene') mode = (NC.Story && NC.Story.getCutsceneVariant && NC.Story.getCutsceneVariant() === 'ending') ? 'ending' : 'cutscene';
      else if (state === 'playing' || state === 'paused' || state === 'dead' || state === 'busted') {
        const mood = NC.Story && NC.Story.getMood ? NC.Story.getMood() : 'normal';
        const stars = NC.Police && NC.Police.getStars ? NC.Police.getStars() : 0;
        if (mood === 'finale') mode = 'finale';
        else if (stars >= 2) mode = 'chase';
        else mode = 'explore';
      }
      if (mode !== this._music) { this._music = mode; call('Audio.setMusic', [mode]); }
      // Weather ambience signature.
      const ws = NC.Weather && NC.Weather.getState ? NC.Weather.getState() : null;
      if (ws) {
        const sig = ws.type + ':' + Math.round((ws.rain || 0) * 10);
        if (sig !== this._ambSig) { this._ambSig = sig; call('Audio.setAmbience', [ws]); }
      }
    },

    // ------------------------------------------------------------------ draw
    draw() {
      const ctx = this.ctx; if (!ctx) return;
      const W = C.VIEW_W, H = C.VIEW_H, t = this.time;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      const state = this.state;
      if (state === 'title') {
        ctx.fillStyle = '#05080d'; ctx.fillRect(0, 0, W, H);
        call('Sky.drawScene', [ctx, W, H, t, { variant: 'title', dim: 0 }]);
        return;
      }
      if (state === 'cutscene') {
        ctx.fillStyle = '#05080d'; ctx.fillRect(0, 0, W, H);
        const variant = (NC.Story && NC.Story.getCutsceneVariant && NC.Story.getCutsceneVariant() === 'ending') ? 'ending' : 'cutscene';
        call('Sky.drawScene', [ctx, W, H, t, { variant: variant, dim: 0.12 }]);
        return;
      }
      if (state === 'won') {
        ctx.fillStyle = '#05080d'; ctx.fillRect(0, 0, W, H);
        call('Sky.drawScene', [ctx, W, H, t, { variant: 'ending', dim: 0.35 }]);
        return;
      }
      this.drawWorld(ctx, W, H, t);
    },

    drawWorld(ctx, W, H, t) {
      const cam = NC.Camera, camL = cam ? cam.x + (cam.ox || 0) : 0, camT = cam ? cam.y + (cam.oy || 0) : 0;
      ctx.save();
      ctx.translate(-camL, -camT);
      call('Water.draw', [ctx, cam, t]);
      call('Roads.drawGround', [ctx, cam, t]);
      call('Buildings.draw', [ctx, cam, t]);
      call('Weather.drawGround', [ctx, cam, t]);
      call('Interactions.draw', [ctx, cam, t]);
      call('Story.drawGround', [ctx, cam, t]);
      call('Civilians.draw', [ctx, cam, t]);
      call('Vehicles.draw', [ctx, cam, t]);
      call('Player.draw', [ctx, cam, t]);
      call('Police.draw', [ctx, cam, t]);
      call('Story.draw', [ctx, cam, t]);
      call('Combat.draw', [ctx, cam, t]);
      call('Buildings.drawForeground', [ctx, cam, t]);
      ctx.restore();

      // Screen-space atmosphere.
      ctx.save();
      call('Sky.drawVignette', [ctx, W, H, { state: this.state }]);
      call('Weather.drawScreen', [ctx, W, H, t]);
      ctx.restore();

      // Debug overlay (toggle with backtick).
      if (this.debug) this._drawDebug(ctx);
    },

    _drawDebug(ctx) {
      const P = NC.Player || {}, w = NC.Wallet || {}, pol = NC.Police || {};
      const vault = (NC.Interactions && NC.Interactions.getVaultBalance) ? NC.Interactions.getVaultBalance() : 0;
      const lines = [
        'state=' + this.state + ' fps=' + this.fps + ' t=' + this.time.toFixed(1),
        'coins=' + (w.coins || 0) + ' vault=' + vault + ' heat=' + (pol.heat || 0) + ' stars=' + (pol.getStars ? pol.getStars() : 0),
        'pos=' + Math.round(P.x || 0) + ',' + Math.round(P.y || 0) + (P.inCar ? ' [car ' + P.inCar.kind + ' ' + Math.round(P.inCar.speed || 0) + ']' : ''),
        'mission=' + (NC.Story && NC.Story.getActiveMission ? NC.Story.getActiveMission() : '-') + ' | weather=' + (NC.Weather && NC.Weather.getState ? NC.Weather.getState().type : '-')
      ];
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(8, 548, 420, 82);
      ctx.fillStyle = '#7ef9ff'; ctx.font = '12px Menlo, monospace';
      lines.forEach((l, i) => ctx.fillText(l, 16, 566 + i * 16));
      ctx.restore();
    }
  };

  // Toggle debug overlay with backtick.
  window.addEventListener('keydown', (e) => { if (e.code === 'Backquote') Game.debug = !Game.debug; });

  // ---------------------------------------------------------------------------
  // Test/debug API — only for automated QA and tinkering from the console.
  // ---------------------------------------------------------------------------
  function snapshot() {
    const P = NC.Player || {}, W = NC.Wallet || {}, Pol = NC.Police || {}, St = NC.Story || {};
    return {
      state: Game.state, time: +Game.time.toFixed(2), sessionTime: +Game.sessionTime.toFixed(2), fps: Game.fps,
      coins: W.coins || 0, heat: Pol.heat || 0, stars: Pol.getStars ? Pol.getStars() : 0,
      vault: (NC.Interactions && NC.Interactions.getVaultBalance) ? NC.Interactions.getVaultBalance() : 0,
      player: { x: Math.round(P.x || 0), y: Math.round(P.y || 0), hp: P.hp, inCar: P.inCar ? P.inCar.kind : null, alive: P.alive },
      objective: St.getObjective ? St.getObjective() : null,
      activeMission: St.getActiveMission ? St.getActiveMission() : null,
      completed: St.completed ? Object.keys(St.completed).filter(k => St.completed[k]) : [],
      enemies: (St.enemies || []).filter(e => e.alive).length,
      cars: NC.Vehicles && NC.Vehicles.list ? NC.Vehicles.list.length : 0,
      peds: NC.Civilians && NC.Civilians.peds ? NC.Civilians.peds.length : 0,
      weather: NC.Weather && NC.Weather.getState ? NC.Weather.getState().type : null,
      lastError: Game.lastError,
      stats: Object.assign({}, Game.stats)
    };
  }

  const DEBUG = NC.DEBUG = window.NC_DEBUG = {
    get state() { return Game.state; },
    snapshot,
    start() { Game.startGame(); return Game.state; },
    skipCutscene() { if (NC.Story && NC.Story.skipCutscene) NC.Story.skipCutscene(); return Game.state; },
    teleport(x, y) {
      const P = NC.Player; if (!P) return false;
      if (P.inCar) { P.inCar.x = x; P.inCar.y = y; P.x = x; P.y = y; if (NC.Camera) NC.Camera.snap(x, y); return true; }
      const r = NC.World.resolveCircle(x, y, 11); P.x = r.x; P.y = r.y; if (NC.Camera) NC.Camera.snap(r.x, r.y); return true;
    },
    warp(target) {
      const L = NC.World.landmarks || NC.World.LANDMARKS; let x, y;
      if (typeof target === 'string') {
        const l = L[target]; if (!l) return false;
        if (l.marker && l.kind === 'bank') { x = l.marker.x; y = l.marker.y; }
        else if (target === 'salYard') { x = 235; y = 690; }
        else if (target === 'vesperGrand') { x = 1410; y = 852; }
        else if (target === 'vesperPD') { x = 2030; y = 842; }
        else if (target === 'pier9') { x = 2070; y = 2038; }
        else if (target === 'lighthouse') { x = 2740; y = 2012; }
        else { x = l.x; y = l.y; }
      } else { x = target.x; y = target.y; }
      return DEBUG.teleport(x, y);
    },
    spawnCar(kind, x, y, angle, opts) {
      if (!NC.Vehicles) return null;
      const c = NC.Vehicles.spawn(Object.assign({ x, y, angle: angle || 0, kind: kind || 'sedan', owner: 'world' }, opts || {}));
      return c;
    },
    enterCar(car) {
      if (!NC.Player || !car) return false;
      const c = typeof car === 'string' ? NC.Vehicles.findByTag(car) || NC.Vehicles.list.find(v => v.tags && v.tags.includes(car)) : car;
      const target = c && c.x != null ? c : null; if (!target) return false;
      if (target.driver && target.driver !== 'player' && NC.Events) NC.Events.emit('car:jacked', { car: target, hadDriver: true });
      target.driver = 'player'; target.ai = null;
      NC.Player.inCar = target; NC.Player.x = target.x; NC.Player.y = target.y;
      return true;
    },
    exitCar() { const P = NC.Player; if (P && P.exitCar) P.exitCar(false); else if (P && P.inCar) { P.inCar.driver = null; P.inCar.ai = null; P.inCar = null; } return true; },
    addCoins(n, reason) { return NC.Wallet.add(n, reason || 'debug'); },
    setHeat(n, reason) { if (NC.Police) { NC.Police.setWanted(n); if (n > 0) NC.Police.addHeat(0, reason || 'debug'); } return NC.Police ? NC.Police.getStars() : 0; },
    clearHeat() { if (NC.Police) NC.Police.clear('debug'); return true; },
    setWeather(type) { if (NC.Weather) NC.Weather.set(type); return NC.Weather && NC.Weather.getState ? NC.Weather.getState().type : null; },
    setState(s) { Game.setState(s); return Game.state; },
    completeMission() { return NC.Story && NC.Story.debugComplete ? NC.Story.debugComplete() : false; }
  };

  // Boot once DOM is ready.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => Game.init());
  else Game.init();
})();
