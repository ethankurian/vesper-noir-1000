/* VESPER NOIR: 1000 — NC.Audio. 100% procedural Web Audio: no files, no network, no libs.
 * Classic script, hangs off window.NC. Safe before init/unlock and without AudioContext.
 * No own RAF/timers: main calls update(dt) each frame; music uses lookahead scheduling. */
(function () {
  'use strict';
  var NC = window.NC = window.NC || {};

  var MASTER = 0.35;
  var MUSIC_MODES = { title: 1, explore: 1, chase: 1, cutscene: 1, finale: 1, ending: 1, none: 1 };
  var SFX_THROTTLE = { // seconds, per name
    shot: 0.055, shot_enemy: 0.07, police_shot: 0.07, distant_shot: 0.09, hurt: 0.12, hit: 0.045,
    explosion: 0.3, sale: 0.15, coin: 0.06, vault: 0.2, alarm: 0.35, jack: 0.15, click: 0.03, ui: 0.03,
    thunder: 0.5, horn: 0.18, pickup: 0.07, pickup_weapon: 0.12, pickup_ammo: 0.08, pickup_armor: 0.12, loot: 0.1,
    empty: 0.08, bust: 0.3, death: 0.4, whoosh: 0.08, siren_blip: 0.12,
    threaten: 0.12, door: 0.15,
    engine_start: 0.25, mission: 0.3
  };

  function clamp(v, a, b) { v = Number(v); if (!isFinite(v)) v = a; return v < a ? a : (v > b ? b : v); }
  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  var A = NC.Audio = {
    _ctx: null, _available: false, _inited: false, _unlocked: false,
    _muted: false, _testMode: false, _gestureBound: false,
    _master: null, _musicBus: null, _sfxBus: null, _ambBus: null, _engineBus: null, _sirenBus: null,
    _musicGain: null, _dying: [], _noiseBuf: null,
    _musicMode: 'none', _nextStepTime: 0, _step: 0, _musicGen: 0,
    _engine: null, _engineSpeed: 0, _engineActive: false,
    _siren: null, _sirenLevel: 0, _sirenPhase: 0,
    _amb: null, _ambState: { rain: 0, intensity: 0, wind: 0, fog: 0, type: '' },
    _lastSfx: {}, _sfxCounts: {}, _throttleAt: {}, _now: 0, _voices: 0,

    // ------------------------------------------------------------- lifecycle
    init: function () {
      try {
        if (this._inited) return this;
        this._bindGesture();
        this._ensureCtx();
        this._inited = true;
        if (NC.Events && NC.Events.on && !this._eventsBound) {
          this._eventsBound = true;
          var self = this;
          NC.Events.on('weather:thunder', function () { self.sfx('thunder'); });
        }
        if (this._unlocked) this._applyPending(0.1);
      } catch (e) { /* headless: stay inert */ }
      return this;
    },
    unlock: function () {
      try {
        this._bindGesture();
        if (!this._ensureCtx()) { this._unlocked = true; return this; }
        var c = this._ctx;
        if (c.state === 'suspended' && c.resume) { var p = c.resume(); if (p && p.catch) p.catch(function () {}); }
        var wasUnlocked = this._unlocked;
        this._unlocked = (c.state === 'running') || true; // resume() is async; treat gesture as unlocked
        this._inited = true;
        this._applyPending(wasUnlocked ? 0.05 : 0.15);
      } catch (e) { /* no-op */ }
      return this;
    },
    _bindGesture: function () {
      if (this._gestureBound || typeof window === 'undefined' || !window.addEventListener) return;
      this._gestureBound = true;
      var self = this;
      var onGesture = function () { self.unlock(); };
      window.addEventListener('pointerdown', onGesture, { once: true });
      window.addEventListener('keydown', onGesture, { once: true });
    },
    _ensureCtx: function () {
      if (this._ctx) return true;
      try {
        var AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AC) { this._available = false; return false; }
        var c = this._ctx = new AC();
        this._available = true;
        this._master = c.createGain(); this._master.gain.value = this._muted ? 0 : MASTER;
        this._master.connect(c.destination);
        var mk = function () { var g = c.createGain(); g.gain.value = 1; return g; };
        this._musicBus = mk(); this._sfxBus = mk(); this._ambBus = mk(); this._engineBus = mk(); this._sirenBus = mk();
        this._musicBus.connect(this._master); this._sfxBus.connect(this._master); this._ambBus.connect(this._master);
        this._engineBus.connect(this._master); this._sirenBus.connect(this._master);
        this._ambBus.gain.value = 0.9; this._engineBus.gain.value = 1; this._sirenBus.gain.value = 1;
        // Shared 2s white-noise buffer (generated, reused by every noise voice).
        var len = Math.floor(c.sampleRate * 2), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this._noiseBuf = buf;
        return true;
      } catch (e) { this._available = false; this._ctx = null; return false; }
    },
    _ready: function () { return !!(this._ctx && this._ctx.state === 'running' && this._unlocked); },
    _applyPending: function (fade) {
      if (!this._ctx) return;
      try {
        if (this._master) this._master.gain.setTargetAtTime(this._muted ? 0 : MASTER, this._ctx.currentTime, 0.05);
        if (this._musicMode !== 'none' && !this._musicGain) this._startMusic(this._musicMode, fade || 0.2);
        this._syncEngine(0.1); this._syncSiren(0.1); this._syncAmbience(0.1);
      } catch (e) {}
    },

    // ------------------------------------------------------------- mute
    toggleMuted: function () { this.setMuted(!this._muted); return this._muted; },
    setMuted: function (b) {
      this._muted = !!b;
      try {
        if (this._ctx && this._master) this._master.gain.setTargetAtTime(this._muted ? 0 : MASTER, this._ctx.currentTime, 0.04);
      } catch (e) {}
      return this._muted;
    },
    isMuted: function () { return !!this._muted; },
    setTestMode: function (b) { this._testMode = !!b; return this._testMode; },

    // ------------------------------------------------------------- primitives
    _tone: function (o) { // {type,freq,freqEnd,dur,vol,when,dest,attack,release,detune,filterFreq}
      if (!this._ready()) return null;
      var c = this._ctx, t = o.when != null ? o.when : c.currentTime;
      try {
        var osc = c.createOscillator(), g = c.createGain();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(Math.max(20, o.freq || 440), t);
        if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + (o.dur || 0.2));
        if (o.detune) osc.detune.value = o.detune;
        var dest = o.dest || this._sfxBus;
        if (o.filterFreq) {
          var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.filterFreq; f.Q.value = 0.7;
          osc.connect(f); f.connect(g);
        } else osc.connect(g);
        g.connect(dest);
        var dur = o.dur || 0.2, atk = o.attack != null ? o.attack : 0.005, rel = o.release != null ? o.release : Math.min(0.06, dur * 0.4);
        var peak = o.vol != null ? o.vol : 0.3;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + atk);
        g.gain.setValueAtTime(Math.max(0.0002, peak), Math.max(t + atk, t + dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        this._voices++;
        osc.onended = (function (self, o2, gn) { return function () { self._voices = Math.max(0, self._voices - 1); try { o2.disconnect(); gn.disconnect(); } catch (e) {} }; })(this, osc, g);
        osc.start(t); osc.stop(t + dur + 0.05);
        return osc;
      } catch (e) { return null; }
    },
    _noise: function (o) { // {dur,vol,when,dest,attack,type,freq,freqEnd,q}
      if (!this._ready() || !this._noiseBuf) return null;
      var c = this._ctx, t = o.when != null ? o.when : c.currentTime;
      try {
        var src = c.createBufferSource(); src.buffer = this._noiseBuf; src.loop = true;
        src.playbackRate.value = o.rate || 1;
        var f = c.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q || 0.8;
        f.frequency.setValueAtTime(clamp(o.freq || 1000, 20, 12000), t);
        if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(clamp(o.freqEnd, 20, 12000), t + (o.dur || 0.3));
        var g = c.createGain(); src.connect(f); f.connect(g); g.connect(o.dest || this._sfxBus);
        var dur = o.dur || 0.3, atk = o.attack != null ? o.attack : 0.005, rel = o.release != null ? o.release : Math.min(0.08, dur * 0.4);
        var peak = o.vol != null ? o.vol : 0.3;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + atk);
        g.gain.setValueAtTime(Math.max(0.0002, peak), Math.max(t + atk, t + dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        this._voices++;
        src.onended = (function (self, s2, f2, gn) { return function () { self._voices = Math.max(0, self._voices - 1); try { s2.disconnect(); f2.disconnect(); gn.disconnect(); } catch (e) {} }; })(this, src, f, g);
        src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
        return src;
      } catch (e) { return null; }
    },
    _kick: function (t, vol) { this._tone({ type: 'sine', freq: 130, freqEnd: 42, dur: 0.16, vol: vol || 0.35, when: t, dest: this._musicGain, attack: 0.002 }); },
    _hat: function (t, vol) { this._noise({ dur: 0.05, vol: vol || 0.08, when: t, type: 'highpass', freq: 6500, dest: this._musicGain, attack: 0.001 }); },
    _pad: function (freqs, t, dur, vol, type) {
      var self = this;
      freqs.forEach(function (fr) {
        self._tone({ type: type || 'triangle', freq: fr, dur: dur, vol: vol, when: t, dest: self._musicGain, attack: Math.min(0.6, dur * 0.3), release: Math.min(0.8, dur * 0.35), filterFreq: 900, detune: 4 });
      });
    },

    // ------------------------------------------------------------- music
    setMusic: function (mode) {
      try {
        mode = MUSIC_MODES[mode] ? mode : 'none';
        if (mode === this._musicMode && (mode === 'none' || this._musicGain)) return this;
        this._musicMode = mode; this._musicGen++;
        this._step = 0;
        if (this._musicGain && this._ctx) {
          var old = this._musicGain, now = this._ctx.currentTime;
          try { old.gain.cancelScheduledValues(now); old.gain.setValueAtTime(old.gain.value, now); old.gain.linearRampToValueAtTime(0.0001, now + 0.3); } catch (e) {}
          this._dying.push({ gain: old, at: now + 0.35 });
        }
        this._musicGain = null;
        if (mode !== 'none' && this._ready()) this._startMusic(mode, 0.3);
      } catch (e) {}
      return this;
    },
    _startMusic: function (mode, fade) {
      if (!this._ctx || !this._musicBus) return;
      try {
        var g = this._ctx.createGain(), now = this._ctx.currentTime;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(1, now + (fade || 0.3));
        g.connect(this._musicBus);
        this._musicGain = g;
        this._step = 0;
        this._nextStepTime = now + 0.06;
      } catch (e) { this._musicGain = null; }
    },
    _stepDur: function (mode) {
      switch (mode) {
        case 'title': return 60 / 62 / 2;       // 8ths @62
        case 'explore': return 60 / 72 / 2;     // 8ths @72
        case 'chase': return 60 / 120 / 4;      // 16ths @120
        case 'cutscene': return 60 / 50 / 2;
        case 'finale': return 60 / 132 / 4;
        case 'ending': return 60 / 60 / 2;
        default: return 0.25;
      }
    },
    _scheduleStep: function (mode, step, t) {
      var D = this._stepDur(mode), dest = this._musicGain;
      if (!dest) return;
      var tone = this._tone.bind(this), noise = this._noise.bind(this);
      function pluck(m, dur, vol, type, filt) { tone({ type: type || 'triangle', freq: midi(m), dur: dur, vol: vol, when: t, dest: dest, attack: 0.01, filterFreq: filt || 1400 }); }
      function bass(m, dur, vol, type) { tone({ type: type || 'sine', freq: midi(m), dur: dur, vol: vol, when: t, dest: dest, attack: 0.008, filterFreq: 500 }); }
      var s16 = step % 16, s32 = step % 32, bar = Math.floor(step / 16);
      // Chord roots: Dm, Dm, Bb, A (title/explore/cutscene/ending); Am-flavoured tension for chase/finale handled in bass lines.
      var roots = [38, 38, 34, 33]; // D2 D2 Bb1 A1
      var root = roots[Math.floor(step / 16) % 4];
      var minorChord = [root + 12, root + 15, root + 19]; // octaves on root

      if (mode === 'title') {
        if (s32 === 0) this._pad(minorChord.map(midi), t, D * 32, 0.055, 'triangle');
        if (s32 === 16) this._pad([midi(root + 12), midi(root + 17)], t, D * 16, 0.04, 'sine');
        var motif = [62, null, 65, null, 69, null, 65, 64, null, 62, null, 60, null, null, 62, null]; // D minor sax-ish line
        var mn = motif[s16]; if (mn && (bar % 2 === 0)) pluck(mn, D * 1.8, 0.07, 'sawtooth', 900);
        if (s16 === 0 || s16 === 8) bass(root, D * 6, 0.09);
      } else if (mode === 'explore') {
        if (s32 === 0) this._pad(minorChord.map(midi), t, D * 30, 0.04, 'sine');
        if (s16 % 4 === 0) bass(root + (s16 === 8 ? 7 : 0), D * 2.5, 0.11, 'sine'); // low pulse
        var sparse = { 3: 74, 10: 69, 19: 72, 27: 67 };
        if (sparse[s32] != null) pluck(sparse[s32], D * 4, 0.045, 'triangle', 800);
        if (step % 64 === 40) this._noise({ dur: 1.2, vol: 0.012, when: t, type: 'bandpass', freq: 300, q: 1.5, dest: dest, attack: 0.4 });
      } else if (mode === 'chase') {
        var ost = [38, null, 38, 50, 38, null, 38, 53, 38, null, 38, 50, 41, null, 43, 45];
        var bn = ost[s16]; if (bn != null) bass(bn, D * 1.4, 0.22, 'sawtooth');
        if (s16 % 4 === 0) this._kick(t, 0.4);
        if (s16 % 4 === 2) noise({ dur: 0.09, vol: 0.16, when: t, type: 'bandpass', freq: 1800, q: 1, dest: dest, attack: 0.002 });
        if (s16 % 2 === 1) this._hat(t, 0.06);
        if (s32 === 0) this._pad([midi(38), midi(53), midi(57)], t, D * 16, 0.035, 'sawtooth');
      } else if (mode === 'cutscene') {
        if (s32 === 0) { this._pad([midi(38), midi(50), midi(57)], t, D * 32, 0.05, 'sine'); bass(26, D * 30, 0.06, 'sine'); }
        if (s32 === 24) pluck(62, D * 6, 0.05, 'triangle', 700);
        if (s32 === 8) this._noise({ dur: D * 8, vol: 0.014, when: t, type: 'lowpass', freq: 220, dest: dest, attack: 0.8 });
      } else if (mode === 'finale') {
        var ost2 = [45, 45, 45, 56, 45, 45, 45, 57, 41, 41, 41, 52, 43, 43, 44, 45];
        var bn2 = ost2[s16]; if (bn2 != null) bass(bn2, D * 1.2, 0.24, 'sawtooth');
        if (s16 % 4 === 0) this._kick(t, 0.45);
        if (s16 % 2 === 0) noise({ dur: 0.07, vol: 0.13, when: t, type: 'bandpass', freq: 2200, q: 1, dest: dest, attack: 0.002 });
        if (s16 % 2 === 1) this._hat(t, 0.07);
        if (s16 % 8 === 6) pluck(69 + (bar % 3), D * 2, 0.05, 'square', 1600);
      } else if (mode === 'ending') {
        // Resolved: Dmaj-ish warmth — pads move D -> G -> D -> A majors/minor resolve.
        var chords = [[50, 57, 66], [43, 50, 59], [50, 57, 66], [45, 52, 61]];
        if (s32 === 0) this._pad(chords[Math.floor(step / 32) % 4].map(midi), t, D * 32, 0.06, 'triangle');
        var mel = [69, null, 66, null, 62, null, null, 64, 66, null, null, null, 62, null, null, null];
        var en = mel[s16]; if (en && (bar % 2 === 1)) pluck(en, D * 3, 0.055, 'triangle', 1000);
        if (s16 === 0) bass(chords[Math.floor(step / 32) % 4][0] - 12, D * 10, 0.07);
      }
    },

    // ------------------------------------------------------------- engine
    setEngine: function (speed, active) {
      this._engineSpeed = Number(speed) || 0;
      this._engineActive = active === undefined ? Math.abs(this._engineSpeed) > 1 : !!active;
      try { this._syncEngine(0.12); } catch (e) {}
      return this;
    },
    _ensureEngine: function () {
      if (this._engine || !this._ctx || !this._engineBus) return;
      try {
        var c = this._ctx;
        var g = c.createGain(); g.gain.value = 0.0001;
        var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 1.2;
        var o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 60;
        var o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = 30;
        var ng = c.createGain(); ng.gain.value = 0.12;
        var ns = c.createBufferSource(); ns.buffer = this._noiseBuf; ns.loop = true;
        var nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 500; nf.Q.value = 0.8;
        o1.connect(f); o2.connect(f); ns.connect(nf); nf.connect(ng); ng.connect(f); f.connect(g); g.connect(this._engineBus);
        o1.start(); o2.start(); ns.start();
        this._engine = { osc1: o1, osc2: o2, noise: ns, gain: g, filter: f, noiseFilter: nf };
      } catch (e) { this._engine = null; }
    },
    _syncEngine: function (tc) {
      if (!this._ready()) return;
      this._ensureEngine(); if (!this._engine) return;
      try {
        var c = this._ctx, now = c.currentTime, e = this._engine;
        var a = Math.abs(this._engineSpeed || 0);
        var n = a > 1.5 ? clamp(a / 350, 0, 1) : clamp(a, 0, 1);
        var freq = 52 + 185 * n;
        e.osc1.frequency.setTargetAtTime(freq, now, tc || 0.1);
        e.osc2.frequency.setTargetAtTime(freq * 0.5, now, tc || 0.1);
        e.filter.frequency.setTargetAtTime(320 + 900 * n, now, tc || 0.1);
        e.noiseFilter.frequency.setTargetAtTime(350 + 1400 * n, now, tc || 0.1);
        var vol = this._engineActive ? 0.05 + 0.13 * n : 0.0001;
        e.gain.gain.setTargetAtTime(vol, now, tc || 0.1);
      } catch (err) {}
    },

    // ------------------------------------------------------------- siren
    setSiren: function (level) {
      this._sirenLevel = clamp(Math.round(Number(level) || 0), 0, 6);
      try { this._syncSiren(0.12); } catch (e) {}
      return this;
    },
    _ensureSiren: function () {
      if (this._siren || !this._ctx || !this._sirenBus) return;
      try {
        var c = this._ctx;
        var g = c.createGain(); g.gain.value = 0.0001;
        var o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 800;
        var f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 850; f.Q.value = 0.6;
        o.connect(f); f.connect(g); g.connect(this._sirenBus); o.start();
        this._siren = { osc: o, gain: g, filter: f };
      } catch (e) { this._siren = null; }
    },
    _syncSiren: function (tc) {
      if (!this._ready()) return;
      this._ensureSiren(); if (!this._siren) return;
      try {
        var lvl = this._sirenLevel, now = this._ctx.currentTime;
        this._siren.baseFreq = lvl ? 720 + lvl * 28 : 800;
        this._siren.rate = lvl ? 0.55 + lvl * 0.11 : 0.7; // Hz
        var vol = lvl ? Math.min(0.11, 0.035 + lvl * 0.013) : 0.0001;
        this._siren.gain.gain.setTargetAtTime(vol, now, tc || 0.1);
      } catch (e) {}
    },

    // ------------------------------------------------------------- ambience
    setAmbience: function (ws) {
      try {
        ws = ws || {};
        var type = (typeof ws.type === 'string') ? ws.type : '';
        var rain = ws.rain != null ? clamp(ws.rain, 0, 1)
          : (ws.intensity != null ? clamp(ws.intensity, 0, 1)
          : (type === 'storm' ? 1 : type === 'rain' ? 0.75 : type === 'drizzle' ? 0.3 : type === 'fog' ? 0.08 : 0));
        if (ws.intensity != null && ws.rain == null) rain = clamp(Number(ws.intensity) || 0, 0, 1);
        var windRaw = Number(ws.wind);
        var wind = isFinite(windRaw) ? (Math.abs(windRaw) > 1.6 ? clamp(Math.abs(windRaw) / 10, 0, 1) : clamp(Math.abs(windRaw), 0, 1)) : 0;
        if (type === 'storm') wind = Math.max(wind, 0.7);
        var fog = ws.fog != null ? clamp(ws.fog, 0, 1) : (type === 'fog' ? 0.8 : 0);
        this._ambState = { rain: rain, intensity: clamp(Number(ws.intensity) || rain, 0, 1), wind: wind, fog: fog, type: type, label: ws.label || '' };
        this._syncAmbience(0.25);
      } catch (e) {}
      return this;
    },
    _ensureAmbience: function () {
      if (this._amb || !this._ctx || !this._ambBus) return;
      try {
        var c = this._ctx;
        var src = c.createBufferSource(); src.buffer = this._noiseBuf; src.loop = true;
        var rainF = c.createBiquadFilter(); rainF.type = 'lowpass'; rainF.frequency.value = 700; rainF.Q.value = 0.4;
        var rainG = c.createGain(); rainG.gain.value = 0.0001;
        var windF = c.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 260; windF.Q.value = 0.7;
        var windG = c.createGain(); windG.gain.value = 0.0001;
        var fogF = c.createBiquadFilter(); fogF.type = 'lowpass'; fogF.frequency.value = 140;
        var fogG = c.createGain(); fogG.gain.value = 0.0001;
        src.connect(rainF); rainF.connect(rainG); rainG.connect(this._ambBus);
        src.connect(windF); windF.connect(windG); windG.connect(this._ambBus);
        src.connect(fogF); fogF.connect(fogG); fogG.connect(this._ambBus);
        src.start();
        this._amb = { src: src, rainF: rainF, rainG: rainG, windF: windF, windG: windG, fogG: fogG };
      } catch (e) { this._amb = null; }
    },
    _syncAmbience: function (tc) {
      if (!this._ready()) return;
      this._ensureAmbience(); if (!this._amb) return;
      try {
        var s = this._ambState, now = this._ctx.currentTime, a = this._amb, tau = tc || 0.3;
        a.rainG.gain.setTargetAtTime(0.015 + 0.24 * s.rain, now, tau);
        a.rainF.frequency.setTargetAtTime(450 + 1100 * s.rain + 250 * s.wind, now, tau);
        a.windG.gain.setTargetAtTime(0.01 + 0.10 * s.wind + 0.05 * s.fog, now, tau);
        a.windF.frequency.setTargetAtTime(200 + 350 * s.wind, now, tau);
        a.fogG.gain.setTargetAtTime(0.05 * s.fog, now, tau);
      } catch (e) {}
    },

    // ------------------------------------------------------------- SFX
    sfx: function (name, opts) {
      try {
        if (!name || typeof name !== 'string') return this;
        opts = opts || {};
        var now = this._now;
        var th = SFX_THROTTLE[name];
        if (th === undefined) return this; // unknown name: ignore gracefully
        if (this._throttleAt[name] != null && now - this._throttleAt[name] < th && !this._testMode) return this;
        if (!(this._throttleAt[name] != null && now - this._throttleAt[name] < th)) this._throttleAt[name] = now;
        this._lastSfx[name] = now;
        this._sfxCounts[name] = (this._sfxCounts[name] || 0) + 1;
        if (!this._ready()) return this; // locked / headless: counted, no nodes, no throw
        var volMul = 1;
        if (opts.vol != null) volMul *= clamp(Number(opts.vol) || 0, 0, 2);
        if (opts.volume != null) volMul *= clamp(Number(opts.volume) || 0, 0, 2);
        if (opts.distance != null) volMul *= 1 / (1 + Math.max(0, Number(opts.distance) || 0) / 350);
        if (opts.dist != null) volMul *= 1 / (1 + Math.max(0, Number(opts.dist) || 0) / 350);
        var pitch = opts.pitch != null ? clamp(Number(opts.pitch) || 1, 0.4, 2.5) : 1;
        var c = this._ctx, t = c.currentTime + 0.001;
        var T = function (o) { o.vol = (o.vol || 0.3) * volMul; if (o.freq) o.freq *= pitch; if (o.freqEnd && o.type !== 'x') o.freqEnd *= pitch; return A._tone(o); };
        var N = function (o) { o.vol = (o.vol || 0.3) * volMul; return A._noise(o); };
        switch (name) {
          case 'shot':
            N({ dur: 0.13, vol: 0.5, type: 'lowpass', freq: 3200, freqEnd: 500, when: t });
            T({ type: 'square', freq: 190, freqEnd: 55, dur: 0.09, vol: 0.45, when: t }); break;
          case 'shot_enemy': case 'police_shot':
            N({ dur: 0.11, vol: 0.34, type: 'lowpass', freq: 2200, freqEnd: 400, when: t });
            T({ type: 'square', freq: 150, freqEnd: 48, dur: 0.08, vol: 0.3, when: t }); break;
          case 'distant_shot':
            N({ dur: 0.12, vol: 0.16, type: 'lowpass', freq: 1400, freqEnd: 350, when: t });
            T({ type: 'square', freq: 130, freqEnd: 50, dur: 0.07, vol: 0.12, when: t });
            N({ dur: 0.1, vol: 0.07, type: 'lowpass', freq: 1100, freqEnd: 300, when: t + 0.19 });
            N({ dur: 0.09, vol: 0.035, type: 'lowpass', freq: 900, freqEnd: 250, when: t + 0.38 }); break;
          case 'hurt':
            T({ type: 'sine', freq: 170, freqEnd: 65, dur: 0.2, vol: 0.55, when: t });
            N({ dur: 0.12, vol: 0.2, type: 'lowpass', freq: 700, when: t }); break;
          case 'hit':
            T({ type: 'square', freq: 820, freqEnd: 500, dur: 0.04, vol: 0.2, when: t });
            N({ dur: 0.03, vol: 0.12, type: 'highpass', freq: 2000, when: t }); break;
          case 'explosion':
            N({ dur: 1.3, vol: 0.9, type: 'lowpass', freq: 900, freqEnd: 80, when: t, attack: 0.003 });
            T({ type: 'sine', freq: 95, freqEnd: 28, dur: 1.0, vol: 0.8, when: t });
            N({ dur: 0.5, vol: 0.3, type: 'bandpass', freq: 300, freqEnd: 120, when: t + 0.35 }); break;
          case 'sale':
            [880, 1174, 1568, 2093].forEach(function (f, i) { T({ type: 'triangle', freq: f, dur: 0.14, vol: 0.28, when: t + i * 0.07 }); }); break;
          case 'coin':
            T({ type: 'square', freq: 1318, freqEnd: 1760, dur: 0.13, vol: 0.22, when: t }); break;
          case 'vault':
            N({ dur: 0.1, vol: 0.4, type: 'lowpass', freq: 900, when: t });
            T({ type: 'square', freq: 210, freqEnd: 70, dur: 0.14, vol: 0.35, when: t });
            T({ type: 'sine', freq: 310, freqEnd: 620, dur: 0.35, vol: 0.2, when: t + 0.14, attack: 0.03 });
            N({ dur: 0.08, vol: 0.25, type: 'bandpass', freq: 1200, q: 2, when: t + 0.48 }); break;
          case 'alarm':
            for (var ai = 0; ai < 4; ai++) T({ type: 'square', freq: ai % 2 ? 880 : 659, dur: 0.1, vol: 0.2, when: t + ai * 0.11 }); break;
          case 'jack':
            T({ type: 'sawtooth', freq: 180, freqEnd: 920, dur: 0.16, vol: 0.22, when: t, filterFreq: 1800 });
            N({ dur: 0.14, vol: 0.15, type: 'bandpass', freq: 900, freqEnd: 2400, q: 1.5, when: t }); break;
          case 'click':
            T({ type: 'square', freq: 1150, freqEnd: 800, dur: 0.035, vol: 0.16, when: t }); break;
          case 'ui':
            T({ type: 'sine', freq: 900, freqEnd: 700, dur: 0.05, vol: 0.12, when: t }); break;
          case 'thunder':
            N({ dur: 2.4, vol: 0.7, type: 'lowpass', freq: 500, freqEnd: 70, when: t, attack: 0.07 });
            T({ type: 'sine', freq: 58, freqEnd: 34, dur: 1.6, vol: 0.35, when: t, attack: 0.05 });
            N({ dur: 0.25, vol: 0.25, type: 'lowpass', freq: 2500, freqEnd: 600, when: t }); break;
          case 'horn':
            T({ type: 'square', freq: 370, dur: 0.38, vol: 0.22, when: t, attack: 0.01 });
            T({ type: 'square', freq: 440, dur: 0.38, vol: 0.22, when: t, attack: 0.01 }); break;
          case 'pickup':
            T({ type: 'triangle', freq: 659, freqEnd: 988, dur: 0.13, vol: 0.28, when: t }); break;
          case 'pickup_weapon':
            T({ type: 'square', freq: 220, freqEnd: 440, dur: 0.08, vol: 0.18, when: t, filterFreq: 1600 });
            T({ type: 'triangle', freq: 660, freqEnd: 990, dur: 0.14, vol: 0.24, when: t + 0.05 }); break;
          case 'pickup_ammo':
            N({ dur: 0.05, vol: 0.12, type: 'highpass', freq: 2200, when: t });
            T({ type: 'square', freq: 880, freqEnd: 1320, dur: 0.07, vol: 0.18, when: t }); break;
          case 'pickup_armor':
            T({ type: 'sine', freq: 330, freqEnd: 660, dur: 0.18, vol: 0.22, when: t, attack: 0.01 });
            T({ type: 'triangle', freq: 660, dur: 0.12, vol: 0.14, when: t + 0.08, attack: 0.01 }); break;
          case 'loot':
            T({ type: 'triangle', freq: 523, freqEnd: 784, dur: 0.1, vol: 0.22, when: t });
            T({ type: 'triangle', freq: 784, freqEnd: 1046, dur: 0.12, vol: 0.18, when: t + 0.07 }); break;
          case 'empty':
            N({ dur: 0.04, vol: 0.2, type: 'bandpass', freq: 1800, q: 1.2, when: t, attack: 0.001 });
            T({ type: 'square', freq: 180, freqEnd: 120, dur: 0.03, vol: 0.12, when: t }); break;
          case 'bust':
            [440, 349, 293, 220].forEach(function (f, i) { T({ type: 'sawtooth', freq: f, dur: 0.16, vol: 0.2, when: t + i * 0.13, filterFreq: 1100 }); }); break;
          case 'death':
            T({ type: 'sawtooth', freq: 220, freqEnd: 52, dur: 1.0, vol: 0.35, when: t, attack: 0.02, filterFreq: 800 });
            T({ type: 'sine', freq: 110, freqEnd: 36, dur: 1.1, vol: 0.35, when: t }); break;
          case 'whoosh':
            N({ dur: 0.32, vol: 0.3, type: 'bandpass', freq: 420, freqEnd: 1900, q: 1.2, when: t, attack: 0.06 }); break;
          case 'siren_blip':
            T({ type: 'triangle', freq: 700, dur: 0.08, vol: 0.2, when: t });
            T({ type: 'triangle', freq: 950, dur: 0.09, vol: 0.2, when: t + 0.09 }); break;
          case 'engine_start':
            T({ type: 'sawtooth', freq: 55, freqEnd: 150, dur: 0.45, vol: 0.3, when: t, filterFreq: 700 });
            N({ dur: 0.3, vol: 0.12, type: 'bandpass', freq: 400, freqEnd: 800, when: t, attack: 0.02 }); break;
          case 'threaten':
            T({ type: 'sawtooth', freq: 140, freqEnd: 90, dur: 0.18, vol: 0.22, when: t, filterFreq: 900 });
            N({ dur: 0.12, vol: 0.18, type: 'lowpass', freq: 900, freqEnd: 260, when: t, attack: 0.005 });
            T({ type: 'square', freq: 220, freqEnd: 150, dur: 0.08, vol: 0.1, when: t + 0.02 }); break;
          case 'door':
            N({ dur: 0.08, vol: 0.18, type: 'bandpass', freq: 1200, freqEnd: 480, q: 1.0, when: t });
            T({ type: 'triangle', freq: 220, freqEnd: 140, dur: 0.09, vol: 0.12, when: t }); break;
          case 'mission':
            [220, 261.6, 329.6, 440].forEach(function (f) { T({ type: 'triangle', freq: f, dur: 0.7, vol: 0.16, when: t, attack: 0.03, filterFreq: 1200 }); });
            T({ type: 'sine', freq: 110, freqEnd: 110, dur: 0.7, vol: 0.22, when: t, attack: 0.02 }); break;
        }
      } catch (e) {}
      return this;
    },

    // ------------------------------------------------------------- per-frame
    update: function (dt) {
      try {
        dt = clamp(Number(dt) || 0, 0, 0.1);
        this._now += dt;
        if (!this._ctx) return this;
        var c = this._ctx, now = c.currentTime;
        // Reap faded music buses.
        for (var i = this._dying.length - 1; i >= 0; i--) {
          if (now >= this._dying[i].at) { try { this._dying[i].gain.disconnect(); } catch (e) {} this._dying.splice(i, 1); }
        }
        if (!this._ready()) return this;
        // Siren wail (manual two-tone-ish sweep: cheap, no extra LFO nodes).
        if (this._siren && this._sirenLevel > 0) {
          this._sirenPhase += dt * (this._siren.rate || 0.7) * Math.PI * 2;
          var sw = Math.sin(this._sirenPhase);
          var fr = (this._siren.baseFreq || 800) + sw * 150;
          this._siren.osc.frequency.setTargetAtTime(fr, now, 0.03);
          this._siren.filter.frequency.setTargetAtTime(fr, now, 0.03);
        }
        // If music is wanted but not started (e.g. resumed), start it.
        if (this._musicMode !== 'none' && !this._musicGain) this._startMusic(this._musicMode, 0.25);
        // Lookahead scheduling: schedule up to ~0.25s ahead, capped notes/step budget.
        if (this._musicGain && this._musicMode !== 'none') {
          if (this._nextStepTime < now) this._nextStepTime = now + 0.05; // tab-switch / stall clamp
          var budget = 24, guard = 0;
          while (this._nextStepTime < now + 0.25 && guard++ < budget) {
            this._scheduleStep(this._musicMode, this._step, this._nextStepTime);
            this._nextStepTime += this._stepDur(this._musicMode);
            this._step++;
          }
          if (guard >= budget) this._nextStepTime = now + 0.06; // shed backlog, never spiral
        }
      } catch (e) {}
      return this;
    },

    reset: function () { // extra (not in contract): quiet loops, keep ctx/mute
      try {
        this.setMusic('none'); this.setEngine(0, false); this.setSiren(0);
        this._step = 0; this._sirenPhase = 0;
      } catch (e) {}
      return this;
    },

    getState: function () {
      var st = { ctxState: this._ctx ? this._ctx.state : 'unavailable' };
      try {
        st.available = !!this._available;
        st.initialized = !!this._inited; st.inited = st.initialized;
        st.unlocked = !!this._unlocked;
        st.muted = !!this._muted;
        st.masterGain = this._muted ? 0 : MASTER;
        st.musicMode = this._musicMode; st.music = this._musicMode;
        st.engine = { speed: this._engineSpeed, active: !!this._engineActive, running: !!this._engine };
        st.sirenLevel = this._sirenLevel; st.siren = this._sirenLevel;
        st.ambience = { rain: this._ambState.rain, intensity: this._ambState.intensity, wind: this._ambState.wind, fog: this._ambState.fog, type: this._ambState.type };
        st.voices = this._voices;
        if (this._testMode) {
          st.testMode = true;
          st.sfxCounts = {}; for (var k in this._sfxCounts) st.sfxCounts[k] = this._sfxCounts[k];
          st.lastSfx = {}; for (var k2 in this._lastSfx) st.lastSfx[k2] = this._lastSfx[k2];
          st.musicStep = this._step; st.ready = this._ready();
        }
      } catch (e) {}
      return st;
    }
  };

  // Gesture unlock even if main forgets init()/unlock() before Start click.
  try { A._bindGesture(); } catch (e) {}
  if (typeof module !== 'undefined' && module.exports) module.exports = A; // harmless in browser
})();
