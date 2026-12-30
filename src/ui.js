/* VESPER NOIR: 1000 — NC.UI : title, HUD, minimap/full map, pause, wasted/busted, won, toasts, banners.
 * DOM/CSS only (plus two small map canvases). All cross-module reads guarded.
 * Builds inside #ui-layer (falls back to #game-shell / body). No external assets. */
(function () {
  'use strict';
  var NC = window.NC = window.NC || {};

  var TIPS = [
    'Sell every car at Sal\u2019s Scrapyard \u2014 even the ones Crane wants back.',
    'Break line of sight and stay hidden to cool your wanted stars.',
    'First Meridian only opens during M3. Harbor Savings is always fair game.',
    'The Oracle pays 160 \u2014 but its silent alarm pays out in police.',
    'Reach 1,000 coins, finish Crane\u2019s loose ends, then meet him at St. Jude Lighthouse.',
    'Hold [E] inside a vault marker to crack it. Alarms are loud. So are gunshots.'
  ];

  var UI = NC.UI = {
    _inited: false,
    _root: null,
    _els: {},
    _state: 'boot',
    _prevState: '',
    _time: 0,
    _mapOpen: false,
    _helpOpen: false,
    _helpFromTitle: false,
    _deadT: 0,
    _respawnCalled: false,
    _wonShown: false,
    _forceHidden: false,
    _bannerT: 0,
    _tipIdx: 0,
    _tipT: 0,
    _lastHeatToastT: -9,
    _lastHeatStars: 0,
    _lastHeatReason: '',
    _wantedReason: '',
    _coinPulseT: 0,
    _mapDrawT: 0,
    _miniDrawT: 0,
    _cache: {},
    _queueToasts: [],
    _queueBanner: null,
    _listenersBound: false,

    /* ------------------------------------------------------------- helpers */
    _safe: function (fn, dflt) { try { var v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt; } },
    _game: function () { return NC.Game || {}; },
    _stateNow: function () { return this._safe(function () { return NC.Game && NC.Game.state; }, this._state || 'boot') || 'boot'; },
    _el: function (tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    },
    _setText: function (el, txt, key) {
      if (!el) return;
      if (key) { if (this._cache[key] === txt) return; this._cache[key] = txt; }
      else if (el.textContent === txt) return;
      el.textContent = txt;
    },
    _setWidth: function (el, pct, key) {
      var v = Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10;
      if (key) { if (this._cache[key] === v) return; this._cache[key] = v; }
      el.style.width = v + '%';
    },
    _fmtNum: function (n) {
      n = Math.round(Number(n) || 0);
      if (NC.Util && NC.Util.formatNumber) { try { return NC.Util.formatNumber(n); } catch (e) {} }
      return ('' + n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    },
    _fmtTime: function (sec) {
      sec = Math.max(0, Math.floor(Number(sec) || 0));
      if (NC.Util && NC.Util.formatTime) { try { return NC.Util.formatTime(sec); } catch (e) {} }
      var m = Math.floor(sec / 60), s = sec % 60;
      return m + ':' + (s < 10 ? '0' : '') + s;
    },
    _clickSfx: function () { this._safe(function () { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('click'); }, null); },

    /* ------------------------------------------------------------- public API (safe before init) */
    toast: function (text, opts) {
      opts = opts || {};
      var item = { text: String(text == null ? '' : text), type: opts.type || 'info', duration: opts.duration != null ? opts.duration : 3400 };
      if (!item.text) return;
      if (!this._inited || !this._els.toastBox) { this._queueToasts.push(item); if (this._queueToasts.length > 6) this._queueToasts.shift(); return; }
      this._showToast(item);
    },
    banner: function (kicker, title, sub, duration) {
      var item = { kicker: String(kicker || ''), title: String(title || ''), sub: String(sub || ''), duration: duration != null ? duration : 2600 };
      if (!item.title && !item.kicker) return;
      if (!this._inited || !this._els.banner) { this._queueBanner = item; return; }
      this._showBanner(item);
    },
    showWin: function (stats) {
      if (!this._inited) { this._pendingWin = stats || null; return; }
      this._renderWin(stats || null);
      this._wonShown = true;
      this._wonRenderedFor = this._stateNow();
      this._syncVisibility(true);
    },
    showTitle: function () {
      if (!this._inited) return;
      this._forceHidden = false;
      this._syncVisibility(true);
    },
    hideAll: function () {
      this._forceHidden = true;
      this._mapOpen = false;
      if (this._root) this._root.classList.add('vn-hidden');
    },

    _showToast: function (item) {
      var box = this._els.toastBox; if (!box) return;
      while (box.children.length >= 4) box.removeChild(box.firstChild);
      var t = this._el('div', 'vn-toast vn-toast-' + item.type);
      var iconChar = '\u2014';
      if (item.type === 'coin') iconChar = '\u25CE';
      else if (item.type === 'danger') iconChar = '\u26A0';
      else if (item.type === 'story') iconChar = '\u2605';
      else if (item.type === 'pickup' || item.type === 'loot') iconChar = '\u25C6';
      else if (item.type === 'ammo') iconChar = '\u25A0';
      else if (item.type === 'armor') iconChar = '\u25C8';
      var icon = this._el('span', 'vn-toast-icon', iconChar);
      var body = this._el('span', 'vn-toast-text', item.text);
      t.appendChild(icon); t.appendChild(body); box.appendChild(t);
      var self = this;
      window.setTimeout(function () {
        t.classList.add('vn-toast-out');
        window.setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 320);
      }, Math.max(600, item.duration || 3400));
      /* cap handled above; keep ref */
      self._lastToast = t;
    },
    _showBanner: function (item) {
      var b = this._els.banner; if (!b) return;
      this._setText(this._els.bannerKicker, item.kicker, 'bk');
      this._setText(this._els.bannerTitle, item.title, 'bt');
      this._setText(this._els.bannerSub, item.sub, 'bs');
      this._els.bannerSub.style.display = item.sub ? '' : 'none';
      b.classList.remove('vn-banner-show');
      void b.offsetWidth; /* restart CSS animation */
      b.classList.add('vn-banner-show');
      this._bannerT = Math.max(0.5, (item.duration || 2600) / 1000);
    },

    /* ------------------------------------------------------------- init / DOM */
    init: function () {
      if (this._inited) return;
      var layer = document.getElementById('ui-layer') || document.getElementById('game-shell') || document.body;
      if (!layer) return;
      var root = this._el('div', 'vn-ui');
      root.setAttribute('aria-hidden', 'false');
      this._root = root;
      this._build(root);
      layer.appendChild(root);
      this._inited = true;
      this._bindKeys();
      this._bindEvents();
      this._state = this._stateNow();
      this._syncVisibility(true);
      this._updateMuteLabels();
      /* flush queued */
      var q = this._queueToasts.slice(); this._queueToasts.length = 0;
      for (var i = 0; i < q.length; i++) this._showToast(q[i]);
      if (this._queueBanner) { var b = this._queueBanner; this._queueBanner = null; this._showBanner(b); }
      if (this._pendingWin) { var w = this._pendingWin; this._pendingWin = null; this.showWin(w); }
    },

    _build: function (root) {
      var E = this._els, self = this;
      function star() {
        var s = self._el('span', 'vn-star vn-star-empty');
        var base = self._el('span', 'vn-star-base', '\u2605');
        var fill = self._el('span', 'vn-star-fill', '\u2605');
        s.appendChild(base); s.appendChild(fill);
        return s;
      }
      function btn(cls, label, fn) {
        var b = self._el('button', cls, label);
        b.type = 'button';
        b.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); fn(); });
        return b;
      }

      /* ---------------- HUD ---------------- */
      var hud = this._el('div', 'vn-hud');
      E.hud = hud; root.appendChild(hud);

      /* top-left */
      var tl = this._el('div', 'vn-panel vn-topleft');
      var heatRow = this._el('div', 'vn-heat-row');
      var stars = this._el('div', 'vn-stars'); E.stars = [];
      for (var i = 0; i < 6; i++) { var st = star(); E.stars.push(st); stars.appendChild(st); }
      E.heatLabel = this._el('span', 'vn-heat-label', 'CLEAN');
      heatRow.appendChild(stars); heatRow.appendChild(E.heatLabel);
      tl.appendChild(heatRow);
      E.wantedReason = this._el('div', 'vn-wanted-reason', ''); tl.appendChild(E.wantedReason);

      var hpRow = this._el('div', 'vn-hp-row');
      hpRow.appendChild(this._el('span', 'vn-hp-label', 'HP'));
      var hpBar = this._el('div', 'vn-bar vn-bar-hp'); E.hpFill = this._el('div', 'vn-bar-fill vn-hp-fill'); hpBar.appendChild(E.hpFill);
      E.hpText = this._el('span', 'vn-hp-text', '100');
      hpRow.appendChild(hpBar); hpRow.appendChild(E.hpText); tl.appendChild(hpRow);

      /* armor (shown when armor > 0) */
      E.armorRow = this._el('div', 'vn-armor-row');
      E.armorRow.appendChild(this._el('span', 'vn-armor-label', 'ARMOR'));
      var armorBar = this._el('div', 'vn-bar vn-bar-armor'); E.armorFill = this._el('div', 'vn-bar-fill vn-armor-fill'); armorBar.appendChild(E.armorFill);
      E.armorText = this._el('span', 'vn-armor-text', '0');
      E.armorRow.appendChild(armorBar); E.armorRow.appendChild(E.armorText); tl.appendChild(E.armorRow);

      /* stamina */
      E.staminaRow = this._el('div', 'vn-stamina-row');
      E.staminaRow.appendChild(this._el('span', 'vn-stamina-label', 'STA'));
      var stBar = this._el('div', 'vn-bar vn-bar-stamina'); E.staminaFill = this._el('div', 'vn-bar-fill vn-stamina-fill'); stBar.appendChild(E.staminaFill);
      E.staminaText = this._el('span', 'vn-stamina-text', '100');
      E.staminaRow.appendChild(stBar); E.staminaRow.appendChild(E.staminaText); tl.appendChild(E.staminaRow);

      /* weapon / ammo */
      E.weaponRow = this._el('div', 'vn-weapon-row');
      E.weaponName = this._el('span', 'vn-weapon-name vn-tier-common');
      E.weaponNameText = this._el('span', 'vn-weapon-name-text', 'Unarmed');
      E.weaponTierBadge = this._el('span', 'vn-weapon-tier-badge', '');
      E.weaponTierBadge.style.display = 'none';
      E.weaponName.appendChild(E.weaponNameText);
      E.weaponName.appendChild(E.weaponTierBadge);
      E.ammoText = this._el('span', 'vn-ammo', '');
      E.weaponRow.appendChild(E.weaponName); E.weaponRow.appendChild(E.ammoText); tl.appendChild(E.weaponRow);

      /* heal inventory (under ammo/weapon row) */
      E.healRow = this._el('div', 'vn-heal-row');
      var smallPill = this._el('div', 'vn-heal-pill vn-heal-pill-small');
      smallPill.appendChild(this._el('span', 'vn-heal-key', 'H'));
      smallPill.appendChild(this._el('span', 'vn-heal-label', 'SMALL'));
      E.smallHealCount = this._el('span', 'vn-heal-count', 'x0');
      smallPill.appendChild(E.smallHealCount);
      smallPill.appendChild(this._el('span', 'vn-heal-hp', '+25HP'));
      var bigPill = this._el('div', 'vn-heal-pill vn-heal-pill-big');
      bigPill.appendChild(this._el('span', 'vn-heal-key', 'J'));
      bigPill.appendChild(this._el('span', 'vn-heal-label', 'BIG'));
      E.bigHealCount = this._el('span', 'vn-heal-count', 'x0');
      bigPill.appendChild(E.bigHealCount);
      bigPill.appendChild(this._el('span', 'vn-heal-hp', '+50HP'));
      E.healRow.appendChild(smallPill);
      E.healRow.appendChild(bigPill);
      tl.appendChild(E.healRow);

      E.carPanel = this._el('div', 'vn-car-panel');
      var carTop = this._el('div', 'vn-car-top');
      E.carName = this._el('span', 'vn-car-name', ''); E.carSpeed = this._el('span', 'vn-car-speed', '');
      carTop.appendChild(E.carName); carTop.appendChild(E.carSpeed); E.carPanel.appendChild(carTop);
      var carBar = this._el('div', 'vn-bar vn-bar-car'); E.carFill = this._el('div', 'vn-bar-fill vn-car-fill'); carBar.appendChild(E.carFill);
      E.carPanel.appendChild(carBar); tl.appendChild(E.carPanel);

      /* coins block inside top-left */
      var coinBlock = this._el('div', 'vn-coin-block');
      E.coinWrap = this._el('div', 'vn-coin-wrap');
      E.coinWrap.appendChild(this._el('span', 'vn-coin-icon', '\u25CE'));
      E.coinText = this._el('span', 'vn-coin-text', '0');
      var coinTarget = this._el('span', 'vn-coin-target', '/ 1,000');
      E.coinWrap.appendChild(E.coinText); E.coinWrap.appendChild(coinTarget);
      E.coinFloat = this._el('span', 'vn-coin-float', '');
      E.coinWrap.appendChild(E.coinFloat);
      coinBlock.appendChild(E.coinWrap);
      var coinBar = this._el('div', 'vn-bar vn-bar-coin'); E.coinFill = this._el('div', 'vn-bar-fill vn-coin-fill'); coinBar.appendChild(E.coinFill);
      coinBlock.appendChild(coinBar);
      tl.appendChild(coinBlock);
      hud.appendChild(tl);

      /* top-center weather chip */
      var chip = this._el('div', 'vn-panel vn-chip');
      E.chipIcon = this._el('span', 'vn-chip-icon', '\u263E');
      E.chipText = this._el('span', 'vn-chip-text', '02:47 \u00B7 HEAVY RAIN');
      chip.appendChild(E.chipIcon); chip.appendChild(E.chipText); hud.appendChild(chip);

      /* top-right objective */
      var obj = this._el('div', 'vn-panel vn-objective');
      E.objChapter = this._el('div', 'vn-obj-chapter', 'VESPER CITY');
      E.objTitle = this._el('div', 'vn-obj-title', 'Make your fortune');
      E.objText = this._el('div', 'vn-obj-text', '');
      E.objProg = this._el('div', 'vn-obj-progress', '');
      obj.appendChild(E.objChapter); obj.appendChild(E.objTitle); obj.appendChild(E.objText); obj.appendChild(E.objProg);
      hud.appendChild(obj);

      /* bottom-center prompt / hint */
      var bottom = this._el('div', 'vn-bottom-center');
      E.prompt = this._el('div', 'vn-prompt');
      E.promptKey = this._el('span', 'vn-keycap', 'E');
      E.promptText = this._el('span', 'vn-prompt-text', '');
      E.prompt.appendChild(E.promptKey); E.prompt.appendChild(E.promptText);
      var pBar = this._el('div', 'vn-bar vn-bar-prompt'); E.promptFill = this._el('div', 'vn-bar-fill vn-prompt-fill'); pBar.appendChild(E.promptFill);
      E.promptBar = pBar; E.prompt.appendChild(pBar);
      bottom.appendChild(E.prompt);
      E.hint = this._el('div', 'vn-hint', '[E] Enter vehicle \u00B7 [Tab] Map \u00B7 [Esc] Pause');
      bottom.appendChild(E.hint);
      hud.appendChild(bottom);

      /* bottom-right minimap */
      var mmWrap = this._el('div', 'vn-minimap-wrap');
      var mmHead = this._el('div', 'vn-minimap-head');
      mmHead.appendChild(this._el('span', '', 'VESPER CITY'));
      mmHead.appendChild(this._el('span', 'vn-north', 'N \u25B2'));
      mmWrap.appendChild(mmHead);
      E.minimap = document.createElement('canvas'); E.minimap.width = 216; E.minimap.height = 156; E.minimap.className = 'vn-minimap';
      mmWrap.appendChild(E.minimap);
      hud.appendChild(mmWrap);

      /* toasts + banner (inside root, above HUD panels visually) */
      E.toastBox = this._el('div', 'vn-toasts'); root.appendChild(E.toastBox);
      var banner = this._el('div', 'vn-banner');
      E.bannerKicker = this._el('div', 'vn-banner-kicker', '');
      E.bannerTitle = this._el('div', 'vn-banner-title', '');
      E.bannerSub = this._el('div', 'vn-banner-sub', '');
      banner.appendChild(E.bannerKicker); banner.appendChild(E.bannerTitle); banner.appendChild(E.bannerSub);
      E.banner = banner; root.appendChild(banner);

      /* ---------------- Title ---------------- */
      var title = this._el('div', 'vn-title');
      var tInner = this._el('div', 'vn-title-inner');
      tInner.appendChild(this._el('div', 'vn-title-kicker', 'A PROCEDURAL NOIR IN THE CITY THAT NEVER DRIES'));
      var logo = this._el('div', 'vn-logo');
      logo.appendChild(this._el('span', 'vn-logo-name', 'VESPER NOIR'));
      logo.appendChild(this._el('span', 'vn-logo-1000', '1000'));
      tInner.appendChild(logo);
      tInner.appendChild(this._el('div', 'vn-tagline', 'Every coin has a body count.'));
      var btnRow = this._el('div', 'vn-title-buttons');
      E.startBtn = btn('vn-btn vn-btn-primary', 'Start Story', function () {
        self._safe(function () { if (NC.Audio && NC.Audio.unlock) NC.Audio.unlock(); }, null);
        self._safe(function () { if (NC.Game && NC.Game.startGame) NC.Game.startGame(); }, null);
      });
      E.titleHelpBtn = btn('vn-btn vn-btn-ghost', 'How to Play', function () { self._toggleHelp(true); });
      E.titleMuteBtn = btn('vn-btn vn-btn-icon vn-mute-btn', '\u266A', function () { self._toggleMute(); });
      E.titleMuteBtn.setAttribute('aria-label', 'Toggle sound');
      btnRow.appendChild(E.startBtn); btnRow.appendChild(E.titleHelpBtn); btnRow.appendChild(E.titleMuteBtn);
      tInner.appendChild(btnRow);
      E.tip = this._el('div', 'vn-tip', TIPS[0]); tInner.appendChild(E.tip);
      title.appendChild(tInner);
      var foot = this._el('div', 'vn-title-footer', 'An original procedural noir game \u00B7 Every asset drawn and synthesized in code');
      title.appendChild(foot);
      E.title = title; root.appendChild(title);

      /* ---------------- Help (shared modal) ---------------- */
      E.help = this._buildHelp(btn);
      root.appendChild(E.help);

      /* ---------------- Pause ---------------- */
      var pause = this._el('div', 'vn-overlay vn-pause');
      var pPanel = this._el('div', 'vn-modal vn-pause-panel');
      pPanel.appendChild(this._el('div', 'vn-modal-kicker', 'VESPER CITY \u00B7 NIGHT'));
      pPanel.appendChild(this._el('div', 'vn-modal-title', 'PAUSED'));
      E.pauseObjective = this._el('div', 'vn-pause-objective', '');
      pPanel.appendChild(E.pauseObjective);
      var pBtns = this._el('div', 'vn-modal-buttons');
      pBtns.appendChild(btn('vn-btn vn-btn-primary', 'Resume', function () { self._resume(); }));
      pBtns.appendChild(btn('vn-btn vn-btn-ghost', 'How to Play', function () { self._toggleHelp(false); }));
      pBtns.appendChild(btn('vn-btn vn-btn-ghost', 'Restart Story', function () {
        self._safe(function () { if (NC.Game && NC.Game.restart) NC.Game.restart(); }, null);
      }));
      E.pauseMuteBtn = btn('vn-btn vn-btn-ghost vn-mute-btn', 'Sound: On', function () { self._toggleMute(); });
      pBtns.appendChild(E.pauseMuteBtn);
      pPanel.appendChild(pBtns);
      pause.appendChild(pPanel);
      E.pause = pause; root.appendChild(pause);

      /* ---------------- Dead / Busted ---------------- */
      var dead = this._el('div', 'vn-overlay vn-dead');
      var dPanel = this._el('div', 'vn-dead-panel');
      E.deadTitle = this._el('div', 'vn-dead-title', 'WASTED');
      E.deadSub = this._el('div', 'vn-dead-sub', 'St. Jude\u2019s cut \u2014 25 coins');
      E.deadCount = this._el('div', 'vn-dead-count', '');
      E.respawnBtn = btn('vn-btn vn-btn-primary vn-respawn-btn', 'Get Up', function () { self._doRespawn(); });
      dPanel.appendChild(E.deadTitle); dPanel.appendChild(E.deadSub); dPanel.appendChild(E.deadCount); dPanel.appendChild(E.respawnBtn);
      dead.appendChild(dPanel);
      E.dead = dead; root.appendChild(dead);

      /* ---------------- Won / THE END ---------------- */
      var won = this._el('div', 'vn-overlay vn-won');
      var wPanel = this._el('div', 'vn-modal vn-won-panel vn-end-panel');
      wPanel.appendChild(this._el('div', 'vn-modal-kicker vn-end-kicker', 'STORY COMPLETE \u00B7 VESPER CITY'));
      E.winEyebrow = this._el('div', 'vn-end-eyebrow', 'THE LEDGER IS OPEN');
      wPanel.appendChild(E.winEyebrow);
      wPanel.appendChild(this._el('div', 'vn-won-title vn-end-title', 'THE END'));
      E.winCoins = this._el('div', 'vn-won-coins vn-end-coins', '1,000 COINS');
      wPanel.appendChild(E.winCoins);
      E.winSub = this._el('div', 'vn-won-sub vn-end-sub', 'Crane is gone. The city keeps your secrets. Vesper is awake.');
      wPanel.appendChild(E.winSub);
      E.winStats = this._el('div', 'vn-win-stats'); wPanel.appendChild(E.winStats);
      var wBtns = this._el('div', 'vn-modal-buttons vn-end-buttons');
      wBtns.appendChild(btn('vn-btn vn-btn-primary vn-end-replay', 'Replay Again', function () {
        self._safe(function () {
          if (NC.Game && typeof NC.Game.restart === 'function') { NC.Game.restart(); return; }
          window.location.reload();
        }, null);
      }));
      E.winFreeRoamBtn = btn('vn-btn vn-btn-ghost vn-end-freeroam', 'Free Roam', function () {
        self._safe(function () {
          if (NC.Game && typeof NC.Game.enterFreeRoam === 'function') NC.Game.enterFreeRoam();
          else if (NC.Game && typeof NC.Game.setState === 'function') NC.Game.setState('playing');
          if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('click');
          self.hideAll();
        }, null);
      });
      wBtns.appendChild(E.winFreeRoamBtn);
      E.winCloseBtn = btn('vn-btn vn-btn-ghost vn-end-close', 'Close Browser Tab', function () {
        self._safe(function () { window.close(); }, null);
        window.setTimeout(function () {
          if (E.winCloseMsg) {
            E.winCloseMsg.textContent = 'You can close this tab now.';
            E.winCloseMsg.classList.add('vn-end-close-msg-show');
          }
        }, 150);
      });
      wBtns.appendChild(E.winCloseBtn);
      wPanel.appendChild(wBtns);
      E.winCloseMsg = this._el('div', 'vn-end-close-msg', '');
      wPanel.appendChild(E.winCloseMsg);
      won.appendChild(wPanel);
      E.won = won; root.appendChild(won);

      /* ---------------- Full map ---------------- */
      var map = this._el('div', 'vn-overlay vn-fullmap');
      var mapPanel = this._el('div', 'vn-map-panel');
      var mapHead = this._el('div', 'vn-map-head');
      mapHead.appendChild(this._el('span', 'vn-map-title', 'VESPER CITY \u2014 NIGHT MAP'));
      var mapClose = btn('vn-btn vn-btn-icon', '\u2715', function () { self._setMap(false); });
      mapClose.setAttribute('aria-label', 'Close map');
      mapHead.appendChild(mapClose);
      mapPanel.appendChild(mapHead);
      E.bigmap = document.createElement('canvas'); E.bigmap.width = 920; E.bigmap.height = 560; E.bigmap.className = 'vn-bigmap';
      mapPanel.appendChild(E.bigmap);
      var legend = this._el('div', 'vn-map-legend');
      var items = [
        ['\u25CE', 'gold', 'Objective'],
        ['\u25B2', 'player', 'You'],
        ['\u2605', 'police', 'Police'],
        ['\u00A7', 'bank', 'Bank'],
        ['\u00A4', 'sal', "Sal\u2019s"],
        ['\u2302', 'garage', 'Garage (car)'],
        ['\u2692', 'fix', 'Fix & Paint (wrench)'],
        ['\u2316', 'gun', 'Gun Store'],
        ['+', 'medic', 'Medic (+)'],
        ['\u25EF', 'car', 'Dealer (tire)'],
        ['\u2726', 'mil', 'Military (locked 700c)']
      ];
      for (var li = 0; li < items.length; li++) {
        var it = this._el('span', 'vn-legend-item');
        var sw = this._el('span', 'vn-legend-sw vn-sw-' + items[li][1], items[li][0]);
        it.appendChild(sw); it.appendChild(document.createTextNode(items[li][2])); legend.appendChild(it);
      }
      legend.appendChild(this._el('span', 'vn-map-closehint', '[Tab] / [M] / [Esc] to close'));
      mapPanel.appendChild(legend);
      map.appendChild(mapPanel);
      map.addEventListener('click', function (ev) { if (ev.target === map) self._setMap(false); });
      E.fullmap = map; root.appendChild(map);

      /* ---------------- Store robbery minigame ---------------- */
      this._buildStoreMinigame(root);

      /* ---------------- Shops (gun / medic / car dealer) ---------------- */
      this._buildShop(root);
    },

    _buildHelp: function (btn) {
      var self = this;
      var help = this._el('div', 'vn-overlay vn-help');
      var panel = this._el('div', 'vn-modal vn-help-panel');
      panel.appendChild(this._el('div', 'vn-modal-kicker', 'FIELD MANUAL'));
      panel.appendChild(this._el('div', 'vn-modal-title vn-help-title', 'HOW TO PLAY'));
      var expl = this._el('p', 'vn-help-explainer', 'Steal cars and sell them at Sal\u2019s Scrapyard. Rob banks. Survive six chapters. Reach 1,000 coins and finish Crane.');
      panel.appendChild(expl);
      var rows = [
        ['W A S D / Arrows', 'Move / drive'],
        ['Mouse', 'Aim'],
        ['Left Mouse', 'Shoot'],
        ['Shift', 'Sprint'],
        ['E', 'Enter / exit vehicle \u00B7 interact \u00B7 hold to crack vault \u00B7 sell car at Sal\u2019s'],
        ['R', 'Reload'],
        ['H', 'Use small heal (+25 HP)'],
        ['J', 'Use big heal (+50 HP)'],
        ['Space', 'Handbrake (in car)'],
        ['Tab / M', 'City map'],
        ['Esc / P', 'Pause']
      ];
      var list = this._el('div', 'vn-help-list');
      for (var i = 0; i < rows.length; i++) {
        var r = this._el('div', 'vn-help-row');
        r.appendChild(self._el('span', 'vn-keycap vn-keycap-wide', rows[i][0]));
        r.appendChild(self._el('span', 'vn-help-desc', rows[i][1]));
        list.appendChild(r);
      }
      panel.appendChild(list);
      var btns = this._el('div', 'vn-modal-buttons');
      btns.appendChild(btn('vn-btn vn-btn-primary', 'Close', function () { self._toggleHelp(false); }));
      panel.appendChild(btns);
      help.appendChild(panel);
      help.addEventListener('click', function (ev) { if (ev.target === help) self._toggleHelp(false); });
      this._els.helpPanel = panel;
      return help;
    },

    _toggleHelp: function (fromTitle) {
      this._helpOpen = !this._helpOpen;
      if (this._helpOpen) this._helpFromTitle = !!fromTitle;
      if (this._els.help) this._els.help.classList.toggle('vn-open', this._helpOpen);
    },
    _toggleMute: function () {
      this._safe(function () { if (NC.Audio && NC.Audio.toggleMuted) NC.Audio.toggleMuted(); }, null);
      this._updateMuteLabels();
    },
    _updateMuteLabels: function () {
      var muted = this._safe(function () { return NC.Audio && NC.Audio.isMuted ? NC.Audio.isMuted() : false; }, false);
      var key = 'mute:' + (muted ? 1 : 0);
      if (this._cache.muteKey === key) return; this._cache.muteKey = key;
      if (this._els.titleMuteBtn) this._els.titleMuteBtn.textContent = muted ? '\u2715' : '\u266A';
      if (this._els.pauseMuteBtn) this._els.pauseMuteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
      if (this._els.titleMuteBtn) this._els.titleMuteBtn.classList.toggle('vn-muted', !!muted);
    },
    _resume: function () {
      this._safe(function () {
        if (NC.Game && NC.Game.setState) NC.Game.setState('playing');
        else if (NC.Game && NC.Game.togglePause) NC.Game.togglePause();
      }, null);
    },
    _doRespawn: function () {
      if (this._respawnCalled) return;
      var st = this._stateNow();
      if (st !== 'dead' && st !== 'busted') return;
      this._respawnCalled = true;
      this._safe(function () { if (NC.Game && NC.Game.respawn) NC.Game.respawn(); }, null);
      if (this._els.dead) this._els.dead.classList.remove('vn-open');
    },

    /* ------------------------------------------------------------- shops */
    _buildShop: function (root) {
      var E = this._els, self = this;
      var wrap = this._el('div', 'vn-shop');
      wrap.setAttribute('aria-hidden', 'true');

      var panel = this._el('div', 'vn-shop-panel');
      var head = this._el('div', 'vn-shop-head');
      E.shopKicker = this._el('div', 'vn-shop-kicker', 'SHOP');
      E.shopTitle = this._el('div', 'vn-shop-title', 'SHOP');
      E.shopClose = this._el('button', 'vn-shop-close', '\u2715');
      E.shopClose.type = 'button';
      E.shopClose.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); self._shopAction('close', null); });
      head.appendChild(E.shopKicker);
      head.appendChild(E.shopTitle);
      head.appendChild(E.shopClose);
      panel.appendChild(head);

      E.shopSub = this._el('div', 'vn-shop-sub', '');
      panel.appendChild(E.shopSub);

      var meta = this._el('div', 'vn-shop-meta');
      meta.appendChild(this._el('span', 'vn-shop-meta-label', 'YOUR COINS'));
      E.shopCoins = this._el('span', 'vn-shop-coins', '0');
      meta.appendChild(E.shopCoins);
      panel.appendChild(meta);

      E.shopList = this._el('div', 'vn-shop-list');
      panel.appendChild(E.shopList);

      E.shopMsg = this._el('div', 'vn-shop-msg', 'Choose an item to buy.');
      panel.appendChild(E.shopMsg);

      var foot = this._el('div', 'vn-shop-foot');
      foot.appendChild(this._el('span', 'vn-shop-hint', '[E] / [Esc] Close   \u00B7   Click an item to buy'));
      var closeBtn = this._el('button', 'vn-btn vn-btn-ghost vn-shop-close-btn', 'Close');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); self._shopAction('close', null); });
      foot.appendChild(closeBtn);
      panel.appendChild(foot);

      wrap.appendChild(panel);
      root.appendChild(wrap);
      E.shop = wrap;
      E.shopPanel = panel;
    },

    _getShop: function () {
      var self = this;
      try {
        var I = NC.Interactions;
        if (I) {
          if (typeof I.getShopState === 'function') return I.getShopState();
          if (I.activeShop) return I.activeShop;
        }
      } catch (e) {}
      return null;
    },

    _shopAction: function (action, payload) {
      var I = NC.Interactions;
      if (!I) return;
      try {
        if (typeof I.shopAction === 'function') I.shopAction(action, payload || {});
        else if (action === 'close' && typeof I.closeShop === 'function') I.closeShop();
      } catch (e) {}
      this._syncShop(0);
    },

    _syncShop: function (dt) {
      var E = this._els;
      if (!E.shop) return;
      var shop = this._getShop();
      var st = this._stateNow();
      var show = !!(shop && st === 'playing');
      E.shop.classList.toggle('vn-open', show);
      if (!show) {
        if (E.shopList) E.shopList.innerHTML = '';
        this._cache.shopKey = null;
        return;
      }

      // Title/sub/coins
      var shopKind = String(shop.kind || '').toLowerCase();
      var kicker = 'SHOP';
      if (shopKind === 'gun') kicker = 'WEAPONS • AMMO • ARMOR';
      else if (shopKind === 'medic') kicker = 'HEALS • ARMOR';
      else if (shopKind === 'dealer') kicker = 'VEHICLE SALES';
      else if (shopKind === 'bodyshop' || shopKind === 'fix' || shopKind === 'fixpaint') kicker = 'REPAIR • RESPRAY';
      this._setText(E.shopKicker, kicker, 'shopKicker');
      this._setText(E.shopTitle, shop.title || shop.name || 'SHOP', 'shopTitle');
      this._setText(E.shopSub, shop.subtitle || '', 'shopSub');
      var coins = this._safe(function () { return NC.Wallet ? NC.Wallet.coins : 0; }, 0) || 0;
      this._setText(E.shopCoins, this._fmtNum(coins) + ' COINS', 'shopCoins');

      var msg = shop.message || 'Choose an item to buy.';
      var msgKey = 'shopMsg:' + msg + ':' + (shop.messageType || 'info');
      if (this._cache.shopMsgKey !== msgKey) {
        this._cache.shopMsgKey = msgKey;
        E.shopMsg.textContent = msg;
        E.shopMsg.className = 'vn-shop-msg' + (shop.messageType === 'good' ? ' vn-shop-msg-good' : shop.messageType === 'bad' ? ' vn-shop-msg-bad' : '');
      }

      // Render items (simple rebuild when signature changes)
      var items = Array.isArray(shop.items) ? shop.items : [];
      var sig = (shop.kind||'') + '|' + coins + '|' + items.map(function(it){
        return [it.id, it.price, it.disabled ? 1:0, it.badge||'', it.label||'', it.tier||'', it.color||''].join('~');
      }).join('||');
      if (this._cache.shopKey === sig) return;
      this._cache.shopKey = sig;

      E.shopList.innerHTML = '';
      var self = this;
      for (var i = 0; i < items.length; i++) {
        (function(item){
          var row = self._el('button', 'vn-shop-item');
          row.type = 'button';
          if (item.tier) row.classList.add('vn-shop-item-tier-' + String(item.tier).toLowerCase());
          var affordable = coins >= (Number(item.price) || 0);
          var disabled = !!item.disabled || !affordable;
          if (item.disabled) disabled = true;
          if (disabled) row.classList.add('vn-shop-item-disabled');
          if (!affordable && !item.disabled) row.classList.add('vn-shop-item-poor');

          var left = self._el('div', 'vn-shop-item-left');
          var name = self._el('div', 'vn-shop-item-name');
          if (item.swatch) {
            var swatch = self._el('span', 'vn-shop-swatch');
            swatch.style.background = String(item.swatch);
            name.appendChild(swatch);
          }
          name.appendChild(document.createTextNode(item.label || item.id || 'Item'));
          left.appendChild(name);
          var desc = self._el('div', 'vn-shop-item-desc', item.desc || '');
          left.appendChild(desc);
          var metaLine = self._el('div', 'vn-shop-item-meta');
          if (item.badge) {
            var badge = self._el('span', 'vn-shop-badge', item.badge);
            if (item.color) badge.style.borderColor = item.color;
            if (item.color) badge.style.color = item.color;
            metaLine.appendChild(badge);
          }
          left.appendChild(metaLine);
          row.appendChild(left);

          var right = self._el('div', 'vn-shop-item-right');
          right.appendChild(self._el('div', 'vn-shop-price', '$' + self._fmtNum(item.price || 0)));
          var cta = self._el('div', 'vn-shop-cta', item.disabled ? 'OWNED' : (affordable ? 'BUY' : 'NEED COINS'));
          right.appendChild(cta);
          row.appendChild(right);

          row.addEventListener('click', function(ev){
            ev.preventDefault(); ev.stopPropagation();
            self._clickSfx();
            if (item.disabled) {
              // show feedback via action (will return message) or local
              self._shopAction(item.action, item.payload || {});
              return;
            }
            if (!affordable) {
              try {
                var I = NC.Interactions; if (I && I.activeShop) { I.activeShop.message = 'Not enough coins.'; I.activeShop.messageType = 'bad'; }
              } catch(e) {}
              self._syncShop(0);
              return;
            }
            self._shopAction(item.action, item.payload || {});
          });
          E.shopList.appendChild(row);
        })(items[i]);
      }
    },

    /* ------------------------------------------------------------- store robbery minigame */
    _storeMG: { active:false, phase:'idle', storeId:null, storeName:'Store', timer:0, timerMax:18,
      threat:0, crowd:0, cash:0, cashMax:0, grabbed:false, message:'', result:'', resultT:0, log:[], copsCalled:false, _local:true },

    _buildStoreMinigame: function (root) {
      var E = this._els, self = this;
      var wrap = this._el('div', 'vn-storemg');
      wrap.setAttribute('aria-hidden', 'true');
      var panel = this._el('div', 'vn-storemg-panel');
      var head = this._el('div', 'vn-storemg-head');
      E.storeMgKicker = this._el('div', 'vn-storemg-kicker', 'STICKUP IN PROGRESS');
      E.storeMgTitle = this._el('div', 'vn-storemg-title', 'Corner Mart');
      E.storeMgDiff = this._el('div', 'vn-storemg-diff vn-storemg-diff-medium', 'MEDIUM HEIST');
      E.storeMgClose = this._el('button', 'vn-storemg-close', '\u2715');
      E.storeMgClose.type = 'button';
      E.storeMgClose.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); self._storeAction('exit'); });
      head.appendChild(E.storeMgKicker); head.appendChild(E.storeMgTitle); head.appendChild(E.storeMgDiff); head.appendChild(E.storeMgClose);
      panel.appendChild(head);

      E.storeMgMeta = this._el('div', 'vn-storemg-meta', '');
      panel.appendChild(E.storeMgMeta);

      E.storeMgScene = this._el('div', 'vn-storemg-scene', 'The clerk freezes. Rain ticks on the awning. Make it quick.');
      panel.appendChild(E.storeMgScene);

      var timerRow = this._el('div', 'vn-storemg-timer-row');
      timerRow.appendChild(this._el('span', 'vn-storemg-timer-label', 'COPS ARRIVE IN'));
      var tBar = this._el('div', 'vn-bar vn-storemg-timer-bar');
      E.storeMgTimerFill = this._el('div', 'vn-bar-fill vn-storemg-timer-fill');
      tBar.appendChild(E.storeMgTimerFill); timerRow.appendChild(tBar);
      E.storeMgTimerText = this._el('span', 'vn-storemg-timer-text', '18.0s');
      timerRow.appendChild(E.storeMgTimerText);
      panel.appendChild(timerRow);

      var stats = this._el('div', 'vn-storemg-stats');
      function stat(label, idVal, idFill, cls) {
        var row = self._el('div', 'vn-storemg-stat');
        var lab = self._el('div', 'vn-storemg-stat-label', label);
        var bar = self._el('div', 'vn-bar vn-storemg-stat-bar');
        var fill = self._el('div', 'vn-bar-fill vn-storemg-stat-fill ' + (cls||''));
        bar.appendChild(fill);
        var val = self._el('div', 'vn-storemg-stat-val', '0%');
        row.appendChild(lab); row.appendChild(bar); row.appendChild(val);
        stats.appendChild(row);
        return { fill: fill, val: val, lab: lab };
      }
      var s1 = stat('INTIMIDATION', null, null, 'vn-storemg-fill-threat');
      E.storeMgThreatFill = s1.fill; E.storeMgThreatVal = s1.val; E.storeMgThreatLab = s1.lab;
      var s2 = stat('CROWD CONTROL', null, null, 'vn-storemg-fill-crowd');
      E.storeMgCrowdFill = s2.fill; E.storeMgCrowdVal = s2.val; E.storeMgCrowdLab = s2.lab;
      var s3 = stat('REGISTER', null, null, 'vn-storemg-fill-cash');
      E.storeMgCashFill = s3.fill; E.storeMgCashVal = s3.val; E.storeMgCashLab = s3.lab;
      panel.appendChild(stats);

      E.storeMgStatus = this._el('div', 'vn-storemg-status', 'Pick your move.');
      panel.appendChild(E.storeMgStatus);

      var actions = this._el('div', 'vn-storemg-actions');
      function actionBtn(key, label, action, cls) {
        var b = self._el('button', 'vn-btn vn-storemg-action ' + (cls||''), '');
        b.type = 'button';
        b.appendChild(self._el('span', 'vn-storemg-action-key', key));
        b.appendChild(self._el('span', 'vn-storemg-action-label', label));
        b.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); self._storeAction(action); });
        actions.appendChild(b);
        return b;
      }
      E.storeMgBtnThreaten = actionBtn('1', 'Threaten Clerk', 'threaten', '');
      E.storeMgBtnScare = actionBtn('2', 'Scare Civilians', 'scare', '');
      E.storeMgBtnGrab = actionBtn('3', 'Grab Register', 'grab', 'vn-btn-primary');
      E.storeMgBtnExit = actionBtn('4', 'Exit', 'exit', 'vn-btn-ghost');
      panel.appendChild(actions);

      E.storeMgHint = this._el('div', 'vn-storemg-hint', '[1] Threaten  [2] Scare  [3] Grab cash  [4/Esc] Bail out');
      panel.appendChild(E.storeMgHint);

      E.storeMgResult = this._el('div', 'vn-storemg-result');
      E.storeMgResultTitle = this._el('div', 'vn-storemg-result-title', '');
      E.storeMgResultBody = this._el('div', 'vn-storemg-result-body', '');
      E.storeMgResultBtn = this._el('button', 'vn-btn vn-btn-primary vn-storemg-result-btn', 'Back to the street');
      E.storeMgResultBtn.type = 'button';
      E.storeMgResultBtn.addEventListener('click', function (ev) { ev.stopPropagation(); self._clickSfx(); self._closeStoreMinigame(true); });
      E.storeMgResult.appendChild(E.storeMgResultTitle);
      E.storeMgResult.appendChild(E.storeMgResultBody);
      E.storeMgResult.appendChild(E.storeMgResultBtn);
      E.storeMgResult.style.display = 'none';
      panel.appendChild(E.storeMgResult);

      wrap.appendChild(panel);
      root.appendChild(wrap);
      E.storeMg = wrap;
      E.storeMgPanel = panel;
    },

    _getStoreMinigame: function () {
      var self = this;
      var I = NC.Interactions;
      // Prefer external API if present
      if (I) {
        var mg = null;
        try {
          if (typeof I.getStoreMinigame === 'function') mg = I.getStoreMinigame();
          else if (typeof I.getStoreRobbery === 'function') mg = I.getStoreRobbery();
          else if (typeof I.getRobberyMinigame === 'function') mg = I.getRobberyMinigame();
          else if (typeof I.getBankMinigame === 'function') mg = I.getBankMinigame();
          else if (typeof I.getHeistMinigame === 'function') mg = I.getHeistMinigame();
          else if (typeof I.getRobbery === 'function') mg = I.getRobbery();
          else if (typeof I.getMinigame === 'function') mg = I.getMinigame();
          else if (I.storeMinigame && typeof I.storeMinigame === 'object') mg = I.storeMinigame;
          else if (I.robberyMinigame && typeof I.robberyMinigame === 'object') mg = I.robberyMinigame;
          else if (I.bankMinigame && typeof I.bankMinigame === 'object') mg = I.bankMinigame;
          else if (I.heistMinigame && typeof I.heistMinigame === 'object') mg = I.heistMinigame;
          else if (I.minigame && typeof I.minigame === 'object') mg = I.minigame;
        } catch (e) { mg = null; }
        // Only treat the external minigame as live when it is not explicitly marked
        // inactive (active === false) — a dead-but-lingering object must not hold the UI open.
        if (mg && mg.active !== false && (mg.active || mg.phase === 'active' || mg.state === 'active' || mg.running)) {
          mg._local = false;
          return mg;
        }
        // isActive boolean helper
        try {
          var active = false;
          if (typeof I.isStoreMinigameActive === 'function') active = !!I.isStoreMinigameActive();
          else if (typeof I.isBankMinigameActive === 'function') active = !!I.isBankMinigameActive();
          else if (typeof I.isHeistMinigameActive === 'function') active = !!I.isHeistMinigameActive();
          else if (typeof I.isRobberyActive === 'function') active = !!I.isRobberyActive();
          if (active && mg) { mg.active = true; mg._local = false; return mg; }
        } catch (e2) {}
      }
      // Local fallback
      if (this._storeMG && this._storeMG.active) return this._storeMG;
      // Result-hold (external minigame cleared before UI could show outcome)
      if (this._storeMgResultHold && this._storeMgResultHold.mg) return this._storeMgResultHold.mg;
      return null;
    },

    _storeMinigameActive: function () {
      var mg = this._getStoreMinigame();
      return !!(mg && (mg.active || mg.phase === 'active' || mg.state === 'active' || mg.running) && !mg.closed);
    },

    _normStoreMg: function (mg) {
      if (!mg) return null;
      var timer = mg.timer != null ? mg.timer : (mg.timeLeft != null ? mg.timeLeft : (mg.copsTimer != null ? mg.copsTimer : (mg.remaining != null ? mg.remaining : 0)));
      var timerMax = mg.timerMax != null ? mg.timerMax : (mg.duration != null ? mg.duration : (mg.maxTime != null ? mg.maxTime : (mg.maxTimer != null ? mg.maxTimer : (mg.totalTime != null ? mg.totalTime : 18))));
      var threat = mg.threat != null ? mg.threat : (mg.intimidation != null ? mg.intimidation : (mg.intimidate != null ? mg.intimidate : (mg.progress != null ? mg.progress : 0)));
      var crowd = mg.crowd != null ? mg.crowd : (mg.control != null ? mg.control : (mg.civilians != null ? mg.civilians : (mg.scare != null ? mg.scare : (mg.panic != null ? mg.panic : 0))));
      var cash = mg.cash != null ? mg.cash : (mg.cashGrabbed != null ? mg.cashGrabbed : (mg.register != null ? mg.register : (mg.loot != null ? mg.loot : (mg.grab != null ? mg.grab : 0))));
      var cashMax = mg.cashMax != null ? mg.cashMax : (mg.cashTotal != null ? mg.cashTotal : (mg.reward != null ? mg.reward : (mg.registerMax != null ? mg.registerMax : (mg.maxCash != null ? mg.maxCash : (mg.lootMax != null ? mg.lootMax : 100)))));
      // normalize 0-1 vs 0-100
      if (threat > 0 && threat <= 1 && (mg.threatMax == null && mg.intimidationMax == null && mg.progressMax == null)) threat = threat * 100;
      if (crowd > 0 && crowd <= 1 && (mg.crowdMax == null && mg.scareMax == null && mg.controlMax == null)) crowd = crowd * 100;
      if (cash > 0 && cash <= 1 && cashMax <= 1) { cash = cash * 100; cashMax = 100; }
      if (cashMax <= 0) cashMax = 100;
      var phase = mg.phase || mg.state || (mg.active ? 'active' : 'idle');
      var done = !!(mg.done || mg.finished || mg.complete || mg.completed || phase === 'done' || phase === 'result' || phase === 'escaped' || phase === 'caught' || phase === 'failed' || phase === 'success' || phase === 'left');
      var outcome = mg.outcome || mg.result || phase;
      var msg = mg.message || mg.statusText || mg.status || mg.text || '';
      var name = mg.storeName || mg.name || (mg.store && (mg.store.name || mg.store.label)) || (mg.target && mg.target.name) || 'Target';
      var reward = mg.reward != null ? mg.reward : cashMax;
      var kind = String(mg.kind || mg.type || mg.category || (mg.isBank ? 'bank' : '') || '').toLowerCase();
      if (!kind) {
        if (/bank|vault|deposit|reserve|trust|meridian|heist/i.test(String(name + ' ' + (mg.id||'')))) kind = 'bank';
        else kind = 'store';
      }
      return {
        name: name, timer: Math.max(0, Number(timer) || 0), timerMax: Math.max(0.1, Number(timerMax) || 18),
        threat: Math.max(0, Math.min(100, Number(threat) || 0)),
        crowd: Math.max(0, Math.min(100, Number(crowd) || 0)),
        cash: Math.max(0, Math.min(cashMax, Number(cash) || 0)), cashMax: cashMax,
        grabbed: !!(mg.grabbed || mg.cashGrabbed > 0 || mg.registerGrabbed || mg.looted),
        phase: phase, done: done, outcome: outcome, message: msg,
        canGrab: mg.canGrab != null ? !!mg.canGrab : (threat >= 25 || crowd >= 20 || !!mg.registerOpen),
        reward: Math.max(0, Number(reward) || 0),
        kind: kind,
        raw: mg
      };
    },

    _storeAction: function (action) {
      var I = NC.Interactions;
      var mg = this._getStoreMinigame();
      // If showing result, any action closes
      if (mg && (mg._resultShown || mg.done || mg.finished)) {
        if (action === 'exit' || action === 'close' || action === 'ok') { this._closeStoreMinigame(true); return; }
      }
      // Try external API first
      var handled = false;
      if (I) {
        try {
          if (typeof I.storeAction === 'function') { I.storeAction(action); handled = true; }
          else if (typeof I.robberyAction === 'function') { I.robberyAction(action); handled = true; }
          else if (typeof I.doStoreAction === 'function') { I.doStoreAction(action); handled = true; }
          else if (typeof I.minigameAction === 'function') { I.minigameAction(action); handled = true; }
          else if (typeof I.handleStoreAction === 'function') { I.handleStoreAction(action); handled = true; }
          else if (typeof I.storeMinigameAction === 'function') { I.storeMinigameAction(action); handled = true; }
          else if (typeof I.chooseStoreAction === 'function') { I.chooseStoreAction(action); handled = true; }
          else if (typeof I.handleStoreInput === 'function') { I.handleStoreInput(action); handled = true; }
        } catch (e) { handled = false; }
      }
      if (handled) {
        // sync result display after action
        var self = this;
        window.setTimeout(function () { self._syncStoreMinigame(0); }, 0);
        return;
      }
      // Local fallback (only when no external handler took it)
      if (mg && mg._local === false) return;
      this._storeActionLocal(action);
    },

    _storeActionLocal: function (action) {
      var mg = this._storeMG;
      if (!mg || !mg.active) return;
      if (mg.phase === 'result') { this._closeStoreMinigame(true); return; }
      function pick(arr){ return arr[Math.floor(Math.random()*arr.length)]; }
      if (action === 'threaten') {
        var gain = 18 + Math.floor(Math.random() * 14);
        mg.threat = Math.min(100, mg.threat + gain);
        mg.crowd = Math.min(100, mg.crowd + 6);
        mg.timer = Math.max(0, mg.timer - 0.8);
        mg.message = pick([
          'You slam the counter and bark orders. The clerk\'s hands go up.',
          '"Register. Now." Your voice cuts through the rain.',
          'You flash steel. The clerk nods too fast.',
          'Cold and loud. The clerk complies.'
        ]);
        this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('threaten'); }, null);
        mg.copsCalled = mg.copsCalled || mg.threat >= 25;
      } else if (action === 'scare') {
        var gain2 = 20 + Math.floor(Math.random() * 16);
        mg.crowd = Math.min(100, mg.crowd + gain2);
        mg.threat = Math.min(100, mg.threat + 5);
        mg.timer = Math.max(0, mg.timer - 1.2);
        mg.message = pick([
          'You wave them back. Civilians hit the floor.',
          'A shout clears the aisle. Nobody plays hero.',
          'You kick a shelf. The room gets quiet fast.',
          'Panic spreads. Fewer eyes, less courage.'
        ]);
        this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('threaten'); }, null);
        mg.copsCalled = true;
      } else if (action === 'grab') {
        if (mg.grabbed) {
          mg.message = 'Register is already empty. Get out.';
          this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('empty'); }, null);
        } else if (mg.threat < 30 && mg.crowd < 20) {
          mg.message = 'The clerk hesitates. Scare them first.';
          mg.timer = Math.max(0, mg.timer - 1.0);
          this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('empty'); }, null);
        } else {
          var base = mg.cashMax || 60;
          var mult = 0.55 + (mg.threat / 200) + (mg.crowd / 250);
          var take = Math.max(20, Math.min(base, Math.round(base * Math.min(1, mult))));
          mg.cash = take;
          mg.grabbed = true;
          mg.message = 'You snatch $' + take + ' from the register. Move!';
          this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('loot'); }, null);
          this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('coin'); }, null);
          this._grantStoreCash(take, mg);
        }
      } else if (action === 'exit') {
        this._finishStoreMinigame(mg.grabbed ? 'escaped' : 'fled');
        return;
      }
      this._syncStoreMinigame(0);
    },

    _grantStoreCash: function (amount, mg) {
      var I = NC.Interactions;
      var gave = false;
      try {
        if (I && typeof I.grantStoreLoot === 'function') { I.grantStoreLoot(amount, mg && mg.storeId); gave = true; }
        else if (I && typeof I.payoutStoreRobbery === 'function') { I.payoutStoreRobbery(amount, mg && mg.storeId); gave = true; }
        else if (I && typeof I.completeStoreRobbery === 'function') { I.completeStoreRobbery(amount, mg && mg.storeId); gave = true; }
      } catch (e) {}
      if (!gave) {
        try { if (NC.Wallet && NC.Wallet.add) NC.Wallet.add(amount, 'store_robbery'); } catch (e2) {}
        try {
          if (I && I.stores && mg) {
            for (var i=0;i<I.stores.length;i++) {
              var s = I.stores[i];
              if (!s) continue;
              if ((mg.storeId && s.id === mg.storeId) || (mg.storeName && s.name === mg.storeName)) { s.looted = true; s.progress = 1; s.alarmed = true; break; }
            }
          }
        } catch (e3) {}
        try { if (NC.UI && NC.UI.toast) NC.UI.toast('Register +' + amount + ' coins', { type:'coin', duration:2200 }); } catch (e4) {}
      }
      try { if (NC.Events && NC.Events.emit) NC.Events.emit('store:robbed', { storeId: mg ? mg.storeId : null, reward: amount, name: mg ? mg.storeName : 'Store', minigame:true }); } catch (e5) {}
      try { if (NC.Game && NC.Game.stats) { if (!NC.Game.stats.storesLooted) NC.Game.stats.storesLooted = 0; NC.Game.stats.storesLooted++; } } catch (e6) {}
      try { if (NC.Police && NC.Police.addHeat) NC.Police.addHeat(0.5, 'Store robbery'); } catch (e7) {}
      try { if (I) { I.hotLoot = Math.max(I.hotLoot || 0, 30); I._escapeBonusArmed = true; } } catch (e8) {}
    },

    _finishStoreMinigame: function (outcome) {
      var mg = this._storeMG;
      if (!mg) return;
      mg.phase = 'result';
      mg.outcome = outcome;
      mg.active = true;
      mg.resultT = 2.2;
      if (outcome === 'escaped') {
        mg.message = mg.grabbed ? ('You bolt out with $' + Math.round(mg.cash || 0) + '. Lose the cops!') : 'You slip out into the rain.';
        this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('door'); }, null);
      } else if (outcome === 'caught') {
        mg.message = 'Sirens flood the block. Too slow — you had to run.';
        this._safe(function(){ if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('alarm'); }, null);
        try { if (NC.Police && NC.Police.addHeat) NC.Police.addHeat(1.0, 'Robbery witnessed'); } catch (e) {}
      } else if (outcome === 'fled') {
        mg.message = 'You bailed before it got worse. No cash, no cuffs.';
      } else {
        mg.message = 'The job is over.';
      }
      this._syncStoreMinigame(0);
    },

    _closeStoreMinigame: function (force) {
      var I = NC.Interactions;
      try {
        if (I && typeof I.closeStoreMinigame === 'function') I.closeStoreMinigame();
        else if (I && typeof I.exitStoreRobbery === 'function') I.exitStoreRobbery();
        else if (I && typeof I.endStoreRobbery === 'function') I.endStoreRobbery();
        else if (I && typeof I.closeRobbery === 'function') I.closeRobbery();
        else if (I && I.storeMinigame) { I.storeMinigame.active = false; I.storeMinigame.closed = true; }
      } catch (e) {}
      var mg = this._storeMG;
      if (mg) {
        mg.active = false; mg.phase = 'idle'; mg.resultT = 0; mg.message = '';
        mg.outcome = ''; mg.storeId = null; mg.threat = 0; mg.crowd = 0; mg.cash = 0;
        mg.grabbed = false; mg.copsCalled = false;
      }
      this._storeMgResultHold = null;
      this._storeMgLastExternal = null;
      this._storeMgLastExternalActiveT = 0;
      if (this._els.storeMg) { this._els.storeMg.classList.remove('vn-open'); this._els.storeMg.classList.remove('vn-storemg-result-mode'); }
      if (this._els.storeMgResult) this._els.storeMgResult.style.display = 'none';
    },

    _maybeStartLocalStoreMinigame: function () {
      var I = NC.Interactions;
      if (I) {
        var hasApi = false;
        try {
          hasApi = !!(typeof I.getStoreMinigame === 'function' || typeof I.getStoreRobbery === 'function' || typeof I.getRobbery === 'function' || typeof I.startStoreRobbery === 'function' || typeof I.startStoreMinigame === 'function' || typeof I.openStoreMinigame === 'function' || I.storeMinigame || I.robberyMinigame);
        } catch (e) {}
        if (hasApi) {
          try {
            if (typeof I.startStoreRobbery === 'function') { I.startStoreRobbery(); return true; }
            if (typeof I.startStoreMinigame === 'function') { I.startStoreMinigame(); return true; }
            if (typeof I.openStoreMinigame === 'function') { I.openStoreMinigame(); return true; }
            if (typeof I.beginStoreRobbery === 'function') { I.beginStoreRobbery(); return true; }
          } catch (e2) {}
          // if it exposes state but no start, don't fake it
          if (typeof I.getStoreMinigame === 'function' || typeof I.getStoreRobbery === 'function' || I.storeMinigame) return false;
        }
      }
      var prompt = null;
      try { prompt = I && I.getPrompt ? I.getPrompt() : null; } catch (e) {}
      var isStorePrompt = !!(prompt && prompt.text && /loot|rob/i.test(String(prompt.text)));
      if (!isStorePrompt) return false;
      var store = null;
      try {
        if (I && typeof I._storeAt === 'function' && NC.Player) {
          var p = NC.Player;
          var px = (p && typeof p.x === 'number') ? p.x : (p && typeof p.getPos === 'function' ? (p.getPos()||{}).x : 0);
          var py = (p && typeof p.y === 'number') ? p.y : (p && typeof p.getPos === 'function' ? (p.getPos()||{}).y : 0);
          store = I._storeAt(px, py);
        }
      } catch (e) {}
      if (!store) {
        try {
          if (I && I.stores) {
            for (var i=0;i<I.stores.length;i++) {
              var s = I.stores[i]; if (!s || s.looted) continue;
              if (prompt && prompt.text && String(prompt.text).indexOf(s.name) >= 0) { store = s; break; }
            }
          }
        } catch (e2) {}
      }
      if (!store) {
        try {
          if (I && I.stores && NC.Player) {
            var px2 = NC.Player.x || 0, py2 = NC.Player.y || 0, bd = Infinity;
            for (var j=0;j<I.stores.length;j++) {
              var ss = I.stores[j]; if (!ss || ss.looted) continue;
              var d = Math.hypot((ss.x||0)-px2,(ss.y||0)-py2);
              if (d < bd) { bd = d; store = ss; }
            }
            if (bd > 90) store = null;
          }
        } catch (e3) {}
      }
      if (!store || store.looted) return false;
      var mg = this._storeMG;
      mg.active = true; mg.phase = 'active'; mg.storeId = store.id || null; mg.storeName = store.name || 'Store';
      mg.timerMax = 18; mg.timer = 18; mg.threat = 0; mg.crowd = 0; mg.cash = 0; mg.cashMax = store.reward || 60;
      mg.grabbed = false; mg.message = 'The bell jingles. The clerk sees your intent. Move fast.'; mg.outcome = ''; mg.resultT = 0;
      mg.copsCalled = false; mg._local = true;
      try { store.alarmed = true; } catch (e4) {}
      try { if (NC.Police && NC.Police.addHeat) NC.Police.addHeat(0.25, 'Store holdup'); } catch (e5) {}
      try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx('alarm'); } catch (e6) {}
      this._syncStoreMinigame(0);
      return true;
    },

    _syncStoreMinigame: function (dt) {
      var E = this._els;
      if (!E.storeMg) return;
      var mg = this._getStoreMinigame();
      // Being busted/wasted always dismisses a lingering result overlay so the
      // respawn screen is immediately visible and usable.
      if ((this._stateNow() === 'dead' || this._stateNow() === 'busted') && this._storeMgResultHold) {
        this._closeStoreMinigame(true);
        return;
      }
      // If external minigame ended abruptly (interactions clears activeRobbery on finish),
      // keep a brief local result so the player sees success/fail feedback.
      if (!mg) {
        if (!this._storeMgResultHold && this._stateNow() === 'playing' && this._storeMgLastExternal && this._storeMgLastExternalActiveT && (this._time - this._storeMgLastExternalActiveT) < 0.5) {
          var s = this._storeMgLastExternal;
          var outcome = s.outcome;
          if (!outcome || outcome === 'active' || outcome === 'running' || outcome === 'idle') {
            // Snapshot was taken while the heist was still running — infer how it ended.
            // A near-zero timer means the cops-arrive timer ran out (failed heist).
            if (s.timer != null && s.timer <= 0.25) outcome = 'failed';
            else if (s.grabbed) outcome = 'escaped';
            else outcome = 'fled';
          }
          var msg = s.message || (s.grabbed ? ('Escaped with $' + Math.round(s.cash || 0) + '.') : 'You left the store.');
          if (outcome === 'failed') msg = 'COPS! The sirens hit the door. You bail out empty-handed.';
          this._storeMgResultHold = { t: 2.5, mg: { _local:false, active:true, phase:'result', done:true, outcome: outcome, message: msg, storeName:s.name, cash:s.cash, cashMax:s.cashMax, cashGrabbed:s.cash, reward:s.reward, timer:0, timerMax:s.timerMax||18, grabbed:s.grabbed, intimidation:s.intimidation||0, civilians:s.civilians||0 } };
          this._storeMgLastExternal = null;
          this._storeMgLastExternalActiveT = 0;
        }
        if (!this._storeMgResultHold) {
          if (E.storeMg.classList.contains('vn-open')) { E.storeMg.classList.remove('vn-open'); E.storeMg.classList.remove('vn-storemg-result-mode'); }
          this._storeMgLastExternal = null;
          return;
        }
        mg = this._storeMgResultHold.mg;
      }
      // The result hold always auto-dismisses after a short beat — never leave the
      // menu stuck on screen (even if the player is busted / respawns while it shows).
      if (this._storeMgResultHold && mg === this._storeMgResultHold.mg) {
        this._storeMgResultHold.t -= dt;
        if (this._storeMgResultHold.t <= 0) {
          this._closeStoreMinigame(true);
          return;
        }
      }
      var n = this._normStoreMg(mg);
      if (!n) { E.storeMg.classList.remove('vn-open'); return; }
      // Snapshot external state so we can show result if it disappears.
      if (mg && mg._local === false && !this._storeMgResultHold) {
        this._storeMgLastExternal = { name:n.name, cash:n.cash, cashMax:n.cashMax, reward:n.reward, outcome:n.outcome, phase:n.phase, message:n.message, timer:n.timer, timerMax:n.timerMax, grabbed:n.grabbed, done:n.done, intimidation:n.threat, civilians:n.crowd };
        this._storeMgLastExternalActiveT = this._time;
        // If it transitions to done, hold result briefly (in case external clears next frame)
        if (n.done) {
          this._storeMgResultHold = { t: 2.8, mg: { _local:false, active:true, phase:'result', done:true, outcome:n.outcome || (n.grabbed?'escaped':'failed'), message:n.message, storeName:n.name, cash:n.cash, cashMax:n.cashMax, cashGrabbed:n.cash, reward:n.reward, timer:0, timerMax:n.timerMax, grabbed:n.grabbed, intimidation:n.threat, civilians:n.crowd } };
        }
      } else if (mg && mg._local === false && this._storeMgResultHold) {
        // keep updating snapshot
        this._storeMgResultHold.mg.message = n.message || this._storeMgResultHold.mg.message;
        this._storeMgResultHold.mg.cash = n.cash;
        this._storeMgResultHold.mg.cashGrabbed = n.cash;
        this._storeMgResultHold.mg.outcome = n.outcome || this._storeMgResultHold.mg.outcome;
        this._storeMgResultHold.mg.grabbed = n.grabbed;
      }
      if (mg._local && (n.phase === 'result' || n.done) && mg.active) {
        mg.resultT = (mg.resultT || 0) - dt;
        if (mg.resultT <= 0) { this._closeStoreMinigame(true); return; }
      }
      if (mg._local && n.phase === 'active' && !n.done) {
        mg.timer = Math.max(0, (mg.timer || 0) - dt);
        try {
          var I = NC.Interactions;
          if (I && I.stores) {
            for (var si=0; si<I.stores.length; si++) {
              var ss = I.stores[si];
              if (ss && (ss.id === mg.storeId || ss.name === mg.storeName)) {
                ss.progress = 0; ss.alarmed = true;
                // auto-close if player walked far away
                if (NC.Player && typeof ss.x==='number') {
                  var px = NC.Player.x||0, py = NC.Player.y||0;
                  if (Math.hypot(px-ss.x, py-ss.y) > 120 && !mg.grabbed) { this._finishStoreMinigame('fled'); n = this._normStoreMg(mg); }
                }
              }
            }
          }
          if (I) I._prompt = null;
        } catch (e) {}
        if (mg.timer <= 0) {
          mg.timer = 0;
          if (mg.grabbed) this._finishStoreMinigame('escaped'); else this._finishStoreMinigame('caught');
        }
        n = this._normStoreMg(mg);
      }
      var show = !!(n.phase === 'active' || n.phase === 'result' || n.done || n.active || mg.active);
      E.storeMg.classList.toggle('vn-open', show);
      if (!show) return;
      this._setText(E.storeMgTitle, n.name, 'smgName');
      var isBankKind = (n.kind === 'bank' || n.kind === 'vault' || n.kind === 'heist' || n.kind === 'big_heist');
      var kicker = n.done ? ((n.outcome === 'escaped' || n.outcome === 'success') ? 'GOT AWAY' : ((n.outcome === 'caught' || n.outcome === 'failed') ? 'BUSTED' : 'JOB OVER')) : (isBankKind ? 'HEIST IN PROGRESS' : 'STICKUP IN PROGRESS');
      this._setText(E.storeMgKicker, kicker, 'smgKick');
      E.storeMgKicker.className = 'vn-storemg-kicker' + (n.done ? (' vn-storemg-kicker-' + (n.outcome || 'done')) : '');
      // Difficulty / payout label (makes store/bank tiers obvious)
      var reward = (n.reward || n.cashMax || 0);
      var isBank = (n.kind === 'bank' || n.kind === 'vault' || n.kind === 'heist' || n.kind === 'big_heist');
      var diff = (isBank || reward >= 140) ? { label:'BIG HEIST', cls:'hard', note:'High payout. Heavy police response.' }
        : reward >= 75 ? { label:'BIG HEIST', cls:'hard', note:'Higher payout, hotter heat.' }
        : reward >= 60 ? { label:'MEDIUM HEIST', cls:'medium', note:'Decent payout. Move fast.' }
        : { label:'SMALL HEIST', cls:'easy', note:'Quick score, low take.' };
      if (E.storeMgDiff) {
        this._setText(E.storeMgDiff, diff.label, 'smgDiff');
        E.storeMgDiff.className = 'vn-storemg-diff vn-storemg-diff-' + diff.cls;
      }
      if (E.storeMgMeta) {
        var kindLabel = isBank ? 'BANK / VAULT' : 'STORE ROBBERY';
        var meta = kindLabel + '  \u00B7  ' + diff.label + '  \u00B7  Payout $' + Math.round(reward) + '  \u00B7  ' + diff.note;
        if (!n.done && n.timerMax) meta += '  \u00B7  Cops ~' + Math.round(n.timerMax) + 's';
        this._setText(E.storeMgMeta, meta, 'smgMeta');
      }
      // Adapt action labels for bank/vault vs store
      var a1 = isBank ? 'Crack Lock' : 'Threaten Clerk';
      var a2 = isBank ? 'Control Room' : 'Scare Civilians';
      var a3 = isBank ? 'Grab Vault Cash' : 'Grab Register';
      var a4 = 'Escape / Exit';
      if (E.storeMgBtnThreaten && E.storeMgBtnThreaten.lastChild) E.storeMgBtnThreaten.lastChild.textContent = a1;
      if (E.storeMgBtnScare && E.storeMgBtnScare.lastChild) E.storeMgBtnScare.lastChild.textContent = a2;
      if (E.storeMgBtnGrab && E.storeMgBtnGrab.lastChild) E.storeMgBtnGrab.lastChild.textContent = a3;
      if (E.storeMgBtnExit && E.storeMgBtnExit.lastChild) E.storeMgBtnExit.lastChild.textContent = a4;
      if (E.storeMgThreatLab) this._setText(E.storeMgThreatLab, isBank ? 'LOCK / INTIMIDATION' : 'INTIMIDATION', 'smgLab1');
      if (E.storeMgCrowdLab) this._setText(E.storeMgCrowdLab, isBank ? 'ROOM CONTROL' : 'CROWD CONTROL', 'smgLab2');
      if (E.storeMgCashLab) this._setText(E.storeMgCashLab, isBank ? 'VAULT CASH' : 'REGISTER', 'smgLab3');
      if (E.storeMgHint) this._setText(E.storeMgHint, isBank ? '[1] Crack  [2] Control  [3] Grab cash  [4/Esc] Escape' : '[1] Threaten  [2] Scare  [3] Grab cash  [4/Esc] Bail out', 'smgHint');
      var timerPct = n.timerMax > 0 ? (n.timer / n.timerMax) * 100 : 0;
      this._setWidth(E.storeMgTimerFill, timerPct, 'smgTW');
      E.storeMgTimerFill.className = 'vn-bar-fill vn-storemg-timer-fill' + (n.timer <= 5 ? ' vn-storemg-timer-low' : (n.timer <= 10 ? ' vn-storemg-timer-mid' : ''));
      this._setText(E.storeMgTimerText, n.timer.toFixed(1) + 's', 'smgTT');
      if (E.storeMgTimerText) E.storeMgTimerText.className = 'vn-storemg-timer-text' + (n.timer <= 5 ? ' vn-storemg-timer-low' : '');
      var sceneDefault = isBankKind ? 'The vault is in reach. Control the room and move fast.' : 'The clerk freezes. Make it quick.';
      this._setText(E.storeMgScene, n.done ? (n.message || 'It\'s over.') : (n.message || sceneDefault), 'smgScene');
      this._setWidth(E.storeMgThreatFill, n.threat, 'smgThreat');
      this._setText(E.storeMgThreatVal, Math.round(n.threat) + '%', 'smgThreatV');
      this._setWidth(E.storeMgCrowdFill, n.crowd, 'smgCrowd');
      this._setText(E.storeMgCrowdVal, Math.round(n.crowd) + '%', 'smgCrowdV');
      var cashPct = n.cashMax > 0 ? (n.cash / n.cashMax) * 100 : 0;
      this._setWidth(E.storeMgCashFill, cashPct, 'smgCash');
      this._setText(E.storeMgCashVal, (n.grabbed || n.cash > 0) ? ('$' + Math.round(n.cash)) : 'LOCKED', 'smgCashV');
      var status = n.message || 'Pick your move.';
      var statusKind = '';
      if (!n.done) {
        if (!n.canGrab && !n.grabbed) status = (n.message ? n.message + ' ' : '') + '(Intimidate or scare before grabbing.)';
        else if (n.grabbed) { status = (n.message || 'Cash secured.') + ' Exit before cops arrive!'; statusKind = 'good'; }
        if (!n.canGrab && !n.grabbed) statusKind = 'bad';
        if (/snatch|grabbed|secured|opened|complies|clear|quiet/i.test(String(n.message || ''))) statusKind = 'good';
        if (/hesitates|resists|too slow|cops|bail|empty-handed|nothing/i.test(String(n.message || ''))) statusKind = statusKind || 'bad';
      } else {
        statusKind = (n.outcome === 'escaped' || n.outcome === 'success' || n.grabbed) ? 'good' : 'bad';
      }
      this._setText(E.storeMgStatus, status, 'smgStatus');
      if (E.storeMgStatus) E.storeMgStatus.className = 'vn-storemg-status' + (statusKind ? (' vn-storemg-status-' + statusKind) : '');
      var locked = !!n.done;
      if (E.storeMgBtnThreaten) E.storeMgBtnThreaten.disabled = locked;
      if (E.storeMgBtnScare) E.storeMgBtnScare.disabled = locked;
      if (E.storeMgBtnGrab) { E.storeMgBtnGrab.disabled = locked || n.grabbed; E.storeMgBtnGrab.classList.toggle('vn-storemg-action-ready', !locked && !n.grabbed && n.canGrab); }
      if (E.storeMgBtnExit) E.storeMgBtnExit.disabled = false;
      var showResult = !!n.done;
      E.storeMgResult.style.display = showResult ? '' : 'none';
      E.storeMg.classList.toggle('vn-storemg-result-mode', showResult);
      if (showResult) {
        var isWin = (n.outcome === 'escaped' || n.outcome === 'success' || (n.grabbed && n.outcome !== 'caught' && n.outcome !== 'failed'));
        var rTitle = (n.outcome === 'caught' || n.outcome === 'failed') ? 'BUSTED \u2014 COPS ARRIVED' : (isWin ? 'GETAWAY SUCCESS' : 'BAILED OUT');
        var cashAmt = Math.round(n.cash || 0);
        var rBody = n.message || '';
        if (isWin && n.grabbed) rBody = 'Success: you escaped with $' + cashAmt + ' from ' + n.name + '. (' + diff.label + ')';
        else if ((n.outcome === 'caught' || n.outcome === 'failed') && n.grabbed) rBody = 'Cops arrived. You grabbed $' + cashAmt + ' but had to run.';
        else if (n.outcome === 'caught' || n.outcome === 'failed') rBody = 'Failed: cops arrived before you grabbed the cash.';
        else if (!n.grabbed) rBody = 'You bailed out with no cash.';
        if (!rBody) rBody = n.grabbed ? ('Escaped with $' + cashAmt + '.') : 'You left empty-handed.';
        this._setText(E.storeMgResultTitle, rTitle, 'smgRTitle');
        this._setText(E.storeMgResultBody, rBody, 'smgRBody');
        if (E.storeMgResultTitle) E.storeMgResultTitle.style.color = isWin ? '#9ff0b5' : '#ffb0a8';
      }
    },

    _handleStoreMinigameKey: function (code, e) {
      if (!this._storeMinigameActive()) return false;
      var mg = this._getStoreMinigame();
      var n = this._normStoreMg(mg);
      var external = !!(mg && mg._local === false);
      var I = NC.Interactions;
      // Interactions.js polls input itself (has chooseStoreAction + _updateStoreRobbery).
      // Don't consume NC.Input or dispatch there to avoid double-fire. For other/unknown
      // external APIs, dispatch so number keys still work.
      var pollsOwnInput = !!(external && I && typeof I.chooseStoreAction === 'function');
      var consumeInput = function (c) { try { if (NC.Input && NC.Input.consume) NC.Input.consume(c); } catch (err) {} };
      var act = function (action) {
        if (!external) { consumeInput(code); self._storeAction(action); return; }
        if (pollsOwnInput) { /* let interactions poll handle it */ return; }
        consumeInput(code); self._storeAction(action);
      };
      var self = this;
      if (n && n.done) {
        if (code === 'Escape' || code === 'Enter' || code === 'Digit4' || code === 'Numpad4' || code === 'Space') {
          e.preventDefault(); consumeInput(code); this._closeStoreMinigame(true); return true;
        }
        if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Numpad1' || code === 'Numpad2' || code === 'Numpad3') { e.preventDefault(); if (!pollsOwnInput) consumeInput(code); return true; }
        return false;
      }
      if (code === 'Digit1' || code === 'Numpad1') { e.preventDefault(); act('threaten'); return true; }
      if (code === 'Digit2' || code === 'Numpad2') { e.preventDefault(); act('scare'); return true; }
      if (code === 'Digit3' || code === 'Numpad3') { e.preventDefault(); act('grab'); return true; }
      if (code === 'Digit4' || code === 'Numpad4' || code === 'Escape') { e.preventDefault(); act('exit'); return true; }
      if (code === 'KeyE') { e.preventDefault(); act('exit'); return true; }
      // Swallow other gameplay keys while popup is open so player doesn't shoot/move unexpectedly
      if (code === 'Space' || code === 'KeyR') { e.preventDefault(); if (!pollsOwnInput) consumeInput(code); return true; }
      return false;
    },

    _bindKeys: function () {
      if (this._listenersBound) return; this._listenersBound = true;
      var self = this;
      window.addEventListener('keydown', function (e) {
        if (!self._inited) return;
        var code = e.code || '';
        var st = self._stateNow();

        // Store robbery minigame takes priority while active
        if (self._storeMinigameActive()) {
          if (self._handleStoreMinigameKey(code, e)) return;
        }

        // Shop modal (buy/sell UI) blocks gameplay input
        var _shop = self._getShop ? self._getShop() : null;
        if (_shop) {
          if (code === 'Escape' || code === 'KeyE') {
            e.preventDefault();
            try { if (NC.Input && NC.Input.consume) NC.Input.consume(code); } catch (err) {}
            self._shopAction('close', null);
            return;
          }
          // swallow common gameplay/map keys while shopping
          if (code === 'Tab' || code === 'KeyM' || code === 'KeyP' || code === 'Space' || code === 'Enter') {
            e.preventDefault();
            try { if (NC.Input && NC.Input.consume) NC.Input.consume(code); } catch (err) {}
            return;
          }
          // let other keys pass harmlessly
        }

        // Start store robbery minigame when pressing E at a store prompt (fallback)
        if ((code === 'KeyE') && st === 'playing' && !self._storeMinigameActive()) {
          var prompt = null;
          try { prompt = NC.Interactions && NC.Interactions.getPrompt ? NC.Interactions.getPrompt() : null; } catch (err) {}
          if (prompt && prompt.text && /loot|rob/i.test(String(prompt.text)) && /store|mart|deli|pawn|bodega|liquor|shop/i.test(String(prompt.text))) {
            // If external API exists, let it decide; otherwise start local minigame.
            var started = self._maybeStartLocalStoreMinigame();
            if (started) {
              e.preventDefault();
              try { if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE'); } catch (err2) {}
              return;
            }
          }
        }

        /* Full map toggle/close */
        if (code === 'Tab' || code === 'KeyM') {
          if (self._mapOpen) { e.preventDefault(); self._setMap(false); return; }
          if (st === 'playing' && !self._storeMinigameActive() && !(self._getShop && self._getShop())) { e.preventDefault(); self._setMap(true); }
          return;
        }
        if (code === 'Escape' || code === 'KeyP') {
          if (self._helpOpen) { e.preventDefault(); self._toggleHelp(false); return; }
          if (self._mapOpen) {
            if (code === 'Escape') { e.preventDefault(); self._setMap(false); }
            return; /* don't pause behind the map */
          }
          if (st === 'playing') {
            e.preventDefault();
            self._safe(function () { if (NC.Game && NC.Game.setState) NC.Game.setState('paused'); else if (NC.Game && NC.Game.togglePause) NC.Game.togglePause(); }, null);
          } else if (st === 'paused') {
            e.preventDefault();
            /* avoid fighting a focused button's Space/Enter activation; Esc/P is deliberate */
            self._resume();
          }
          return;
        }
      });
    },
    _bindEvents: function () {
      var self = this;
      if (!NC.Events || !NC.Events.on) return;
      NC.Events.on('game:state', function (d) {
        var ns = (d && d.state) || self._stateNow();
        self._onStateChange(ns);
      });
      NC.Events.on('coins:added', function (d) {
        if (!d || d.reason === 'reset') return;
        var amt = Math.round(Number(d.amount) || 0);
        if (!amt) return;
        self._coinPulseT = 0.45;
        if (self._els.coinWrap) { self._els.coinWrap.classList.remove('vn-coin-bump'); void self._els.coinWrap.offsetWidth; self._els.coinWrap.classList.add('vn-coin-bump'); }
        if (self._els.coinFloat) {
          self._els.coinFloat.textContent = '+' + amt;
          self._els.coinFloat.classList.remove('vn-coin-float-anim'); void self._els.coinFloat.offsetWidth; self._els.coinFloat.classList.add('vn-coin-float-anim');
        }
        var reasonMap = { car_sale: 'car sold', bank_heist: 'vault cracked', mission_m1: 'Chapter 1 bonus', mission_m5: 'Chapter 5 bonus' };
        var label = reasonMap[d.reason] || (d.reason && d.reason !== 'unknown' ? String(d.reason).replace(/_/g, ' ') : 'coins');
        self.toast('+' + amt + ' coins \u00B7 ' + label, { type: 'coin', duration: 2600 });
      });
      NC.Events.on('police:heat', function (d) {
        if (!d) return;
        var stars = Math.round(Number(d.stars != null ? d.stars : Math.ceil(Number(d.heat) || 0)) || 0);
        var reason = d.reason ? String(d.reason) : '';
        if (reason) self._wantedReason = reason;
        var now = self._time;
        var increased = stars > self._lastHeatStars;
        var reasonChanged = reason && reason !== self._lastHeatReason;
        if (stars > 0 && (increased || reasonChanged) && (now - self._lastHeatToastT) >= 0.5) {
          self._lastHeatToastT = now; self._lastHeatStars = stars; self._lastHeatReason = reason;
          var starStr = ''; for (var i = 0; i < stars; i++) starStr += '\u2605';
          self.toast('WANTED ' + starStr + (reason ? ' \u2014 ' + reason : ''), { type: 'danger', duration: 3200 });
        } else if (stars === 0) { self._lastHeatStars = 0; self._lastHeatReason = ''; self._wantedReason = ''; }
      });
      NC.Events.on('police:heatCleared', function () { self._wantedReason = ''; self._lastHeatStars = 0; self._lastHeatReason = ''; });
      NC.Events.on('weather:changed', function () { self._cache.weatherKey = null; });
    },

    _onStateChange: function (ns) {
      var prev = this._state;
      this._state = ns;
      this._forceHidden = false;
      if (ns !== prev) {
        if (ns !== 'playing') this._setMap(false);
        if ((ns === 'dead' || ns === 'busted') && prev !== ns) {
          this._deadT = 2.6; this._respawnCalled = false;
          this._renderDead(ns);
        }
        if (ns === 'won' && !this._wonShown) { this._renderWin(null); this._wonShown = true; }
        if (ns !== 'won') this._wonShown = false;
        if (ns === 'title') { this._helpOpen = false; if (this._els.help) this._els.help.classList.remove('vn-open'); }
        this._syncVisibility(true);
      }
    },
    _setMap: function (open) {
      this._mapOpen = !!open;
      if (this._els.fullmap) this._els.fullmap.classList.toggle('vn-open', this._mapOpen);
      if (this._mapOpen) this._mapDrawT = 0;
    },
    _renderDead: function (st) {
      var E = this._els; if (!E.deadTitle) return;
      var isBusted = st === 'busted';
      this._setText(E.deadTitle, isBusted ? 'BUSTED' : 'WASTED', 'deadTitle');
      this._setText(E.deadSub, isBusted ? 'All coins seized by VCPD' : 'You lost all your coins', 'deadSub');
      this._setText(E.respawnBtn, isBusted ? 'Post Bail' : 'Get Up', 'respawnLabel');
      E.dead.classList.toggle('vn-dead-busted', isBusted);
      E.dead.classList.toggle('vn-dead-wasted', !isBusted);
    },
    _renderWin: function (statsArg) {
      var E = this._els; if (!E.winStats) return;
      var stats = statsArg || this._safe(function () { return NC.Game && NC.Game.stats; }, null) || {};
      var sess = this._safe(function () { return NC.Game && NC.Game.sessionTime; }, 0) || 0;
      var coins = this._safe(function () {
        if (typeof NC.coins === 'number') return NC.coins;
        if (NC.Player && typeof NC.Player.coins === 'number') return NC.Player.coins;
        return stats.coins;
      }, null);
      var target = this._safe(function () { return (NC.Game && NC.Game.WIN_COINS) || 1000; }, 1000) || 1000;
      var coinVal = (typeof coins === 'number' && isFinite(coins)) ? Math.max(0, Math.floor(coins)) : target;
      if (E.winCoins) this._setText(E.winCoins, this._fmtNum(coinVal) + ' / ' + this._fmtNum(target) + ' COINS', 'winCoins');
      if (E.winSub) this._setText(E.winSub, 'Crane is gone. The city keeps your secrets. Vesper is awake.', 'winSub');
      if (E.winCloseMsg) { E.winCloseMsg.textContent = ''; E.winCloseMsg.classList.remove('vn-end-close-msg-show'); }
      var rows = [
        ['Time on the street', this._fmtTime(sess)],
        ['Cars sold', this._fmtNum(stats.carsSold || 0)],
        ['Banks robbed', this._fmtNum(stats.banksRobbed || 0)],
        ['Kills', this._fmtNum(stats.kills || 0)],
        ['Deaths', this._fmtNum(stats.deaths || 0)],
        ['Times busted', this._fmtNum(stats.busted || 0)]
      ];
      while (E.winStats.firstChild) E.winStats.removeChild(E.winStats.firstChild);
      for (var i = 0; i < rows.length; i++) {
        var r = this._el('div', 'vn-stat-row');
        r.appendChild(this._el('span', 'vn-stat-label', rows[i][0]));
        r.appendChild(this._el('span', 'vn-stat-value', rows[i][1]));
        E.winStats.appendChild(r);
      }
    },

    _syncVisibility: function (force) {
      var E = this._els; if (!E.hud) return;
      var st = this._stateNow();
      if (st !== this._state) this._state = st;
      var showTitle = st === 'title';
      var showHud = st === 'playing' || st === 'paused' || st === 'dead' || st === 'busted';
      var dimHud = st === 'paused' || st === 'dead' || st === 'busted';
      var showPause = st === 'paused';
      var showDead = st === 'dead' || st === 'busted';
      var showWon = st === 'won';
      if (this._forceHidden) { showTitle = showHud = showPause = showDead = showWon = false; }
      if (showTitle && this._pendingTitle) showTitle = true;
      /* toggle with cache to avoid churn */
      var key = [showTitle, showHud, dimHud, showPause, showDead, showWon, this._mapOpen && st === 'playing'].join(',');
      if (!force && this._cache.visKey === key) return;
      this._cache.visKey = key;
      E.title.classList.toggle('vn-open', showTitle);
      E.hud.classList.toggle('vn-open', showHud);
      E.hud.classList.toggle('vn-dimmed', dimHud && showHud);
      E.pause.classList.toggle('vn-open', showPause);
      E.dead.classList.toggle('vn-open', showDead);
      E.won.classList.toggle('vn-open', showWon);
      if (E.fullmap) E.fullmap.classList.toggle('vn-open', this._mapOpen && st === 'playing');
      if (this._root) this._root.classList.remove('vn-hidden');
      if (showDead) this._renderDead(st);
      if (showWon && !this._wonRenderedFor) { this._renderWin(null); this._wonRenderedFor = st; }
      if (st !== 'won') this._wonRenderedFor = null;
    },

    /* ------------------------------------------------------------- per-frame update */
    update: function (dt) {
      if (!this._inited) return;
      dt = Math.min(0.1, Math.max(0, Number(dt) || 0));
      this._time += dt;
      /* hideAll() is transient: main.startGame() calls it then UI.update(0) expecting
       * the next state sync to re-show HUD / hide for cutscene. Clear it here. */
      var hadForceHidden = this._forceHidden;
      this._forceHidden = false;
      var st = this._stateNow();

      /* state change poll (in case game:state missed / stub Game without emit) */
      if (st !== this._state) this._onStateChange(st);
      else this._syncVisibility(hadForceHidden);

      /* banner timer */
      if (this._bannerT > 0) {
        this._bannerT -= dt;
        if (this._bannerT <= 0 && this._els.banner) this._els.banner.classList.remove('vn-banner-show');
      }
      if (this._coinPulseT > 0) this._coinPulseT -= dt;

      /* title tips rotate */
      if (st === 'title') {
        this._tipT += dt;
        if (this._tipT >= 4.5) {
          this._tipT = 0; this._tipIdx = (this._tipIdx + 1) % TIPS.length;
          if (this._els.tip) {
            var tip = this._els.tip;
            tip.classList.add('vn-tip-fade');
            var self = this;
            window.setTimeout(function () { tip.textContent = TIPS[self._tipIdx]; tip.classList.remove('vn-tip-fade'); }, 300);
          }
        }
      }

      /* dead / busted countdown */
      if (st === 'dead' || st === 'busted') {
        this._deadT -= dt;
        this._setText(this._els.deadCount, 'Get up in ' + Math.max(0, this._deadT).toFixed(1) + 's', 'deadCount:' + Math.round(Math.max(0, this._deadT) * 10));
        if (this._deadT <= 0 && !this._respawnCalled) this._doRespawn();
      } else {
        this._deadT = 2.6; this._respawnCalled = false;
      }

      /* map auto-close */
      if (this._mapOpen && st !== 'playing') this._setMap(false);

      var hudVisible = st === 'playing' || st === 'paused' || st === 'dead' || st === 'busted';
      if (hudVisible && !this._forceHidden) {
        this._updateHeat();
        this._updatePlayerCar();
        this._updateCombatHUD();
        this._updateHealHUD();
        this._updateCoins();
        this._updateObjective(st);
        this._updateWeatherChip();
        this._updatePrompt();
        this._updateMuteLabels();
        this._syncStoreMinigame(dt);
        this._syncShop(dt);
        this._miniDrawT -= dt;
        if (this._miniDrawT <= 0) { this._miniDrawT = 0.09; this._drawMinimap(); }
        if (this._mapOpen && st === 'playing') {
          this._mapDrawT -= dt;
          if (this._mapDrawT <= 0) { this._mapDrawT = 0.1; this._drawBigMap(); }
        }
      } else {
        // keep minigame hidden when not in gameplay states
        if (this._els.storeMg) this._els.storeMg.classList.remove('vn-open');
        if (this._els.shop) this._els.shop.classList.remove('vn-open');
      }
      if (st === 'paused') this._updatePauseObjective();
    },

    _updatePauseObjective: function () {
      var obj = this._safe(function () { return NC.Story && NC.Story.getObjective && NC.Story.getObjective(); }, null);
      var txt = obj ? ((obj.chapter ? obj.chapter + ' \u00B7 ' : '') + (obj.title || '') + (obj.text ? ' \u2014 ' + obj.text : '')) : 'Vesper City \u00B7 Make your fortune';
      this._setText(this._els.pauseObjective, txt, 'pauseObj');
    },

    _heatValue: function () {
      return this._safe(function () {
        if (NC.Police) {
          if (NC.Police.getHeat) return NC.Police.getHeat();
          if (typeof NC.Police.heat === 'number') return NC.Police.heat;
          if (NC.Police.getState) { var s = NC.Police.getState(); if (s && typeof s.heat === 'number') return s.heat; }
          if (NC.Police.getStars) return NC.Police.getStars();
        }
        return 0;
      }, 0) || 0;
    },
    _updateHeat: function () {
      var heat = Math.max(0, Math.min(6, Number(this._heatValue()) || 0));
      var rounded = Math.round(heat * 10) / 10;
      /* stars */
      for (var i = 0; i < 6; i++) {
        var el = this._els.stars[i]; if (!el) continue;
        var mode = heat >= i + 1 ? 'full' : heat > i + 0.25 ? 'half' : 'empty';
        var cls = 'vn-star vn-star-' + mode;
        if (el.className !== cls) el.className = cls;
      }
      var label = heat <= 0.01 ? 'CLEAN' : 'CRIME IN PROGRESS';
      this._setText(this._els.heatLabel, label, 'heatLabel:' + label);
      this._els.hud.classList.toggle('vn-wanted', heat > 0.01);
      var reason = this._wantedReason || '';
      this._setText(this._els.wantedReason, heat > 0.01 && reason ? reason : '', 'wantedReason');
      this._els.wantedReason.style.display = (heat > 0.01 && reason) ? '' : 'none';
    },

    _playerPos: function () {
      return this._safe(function () {
        var P = NC.Player; if (!P) return null;
        if (P.inCar) return { x: P.inCar.x, y: P.inCar.y, angle: P.inCar.angle != null ? P.inCar.angle : (P.angle || 0) };
        if (typeof P.getPos === 'function') { var g = P.getPos(); if (g) return { x: g.x, y: g.y, angle: P.angle || 0 }; }
        if (typeof P.x === 'number') return { x: P.x, y: P.y, angle: P.angle || 0 };
        return null;
      }, null);
    },
    _updatePlayerCar: function () {
      var E = this._els;
      var P = this._safe(function () { return NC.Player; }, null);
      var hp = P && typeof P.hp === 'number' ? P.hp : 100;
      var maxHp = P && P.maxHp ? P.maxHp : 100;
      var pct = maxHp > 0 ? (hp / maxHp) * 100 : 100;
      this._setWidth(E.hpFill, pct, 'hpW');
      var mood = pct <= 25 ? ' vn-hp-low' : pct <= 55 ? ' vn-hp-med' : '';
      var hpCls = 'vn-bar-fill vn-hp-fill' + mood;
      if (E.hpFill.className !== hpCls) E.hpFill.className = hpCls;
      this._setText(E.hpText, Math.max(0, Math.ceil(hp)) + ' / ' + Math.round(maxHp), 'hpT');
      /* stamina */
      var st = P && typeof P.stamina === 'number' ? P.stamina : (P && typeof P.maxStamina === 'number' ? P.maxStamina : 100);
      var maxSt = P && typeof P.maxStamina === 'number' ? P.maxStamina : 100;
      if (maxSt <= 0) maxSt = 100;
      st = Math.max(0, Math.min(maxSt, st));
      var stPct = (st / maxSt) * 100;
      this._setWidth(E.staminaFill, stPct, 'stW');
      var stMood = stPct <= 0 ? ' vn-stamina-empty' : stPct <= 25 ? ' vn-stamina-low' : '';
      var stCls = 'vn-bar-fill vn-stamina-fill' + stMood;
      if (E.staminaFill && E.staminaFill.className !== stCls) E.staminaFill.className = stCls;
      this._setText(E.staminaText, Math.max(0, Math.ceil(st)) + ' / ' + Math.round(maxSt), 'stT');
      /* car */
      var car = P && P.inCar ? P.inCar : null;
      var showCar = !!car;
      if (E.carPanel.className !== ('vn-car-panel' + (showCar ? ' vn-car-on' : ''))) E.carPanel.className = 'vn-car-panel' + (showCar ? ' vn-car-on' : '');
      E.carPanel.style.display = showCar ? '' : 'none';
      if (car) {
        var name = car.name || this._safe(function () { return NC.CFG && NC.CFG.CAR_TYPES && NC.CFG.CAR_TYPES[car.kind] && NC.CFG.CAR_TYPES[car.kind].name; }, null) || 'Vehicle';
        this._setText(E.carName, String(name), 'carName');
        var cmax = car.maxHp || 100, chp = typeof car.hp === 'number' ? car.hp : cmax;
        this._setWidth(E.carFill, cmax > 0 ? (chp / cmax) * 100 : 100, 'carW');
        var spd = Math.round(Math.abs(Number(car.speed) || 0) * 0.45);
        this._setText(E.carSpeed, spd + ' km/h', 'carSpd');
      }
    },

    _weaponInfo: function () {
      var P = this._safe(function () { return NC.Player; }, null);
      if (!P) return { name: 'Unarmed', tier: 'common', mag: null, reserve: null, unarmed: true };
      var w = null;
      try {
        if (typeof P.getWeapon === 'function') w = P.getWeapon();
        else if (P.weapon) w = P.weapon;
        else if (P.currentWeapon) w = P.currentWeapon;
        else if (P.equippedWeapon) w = P.equippedWeapon;
      } catch (e) { w = null; }
      if (w && typeof w === 'object') {
        var name = w.name || w.label || w.id || 'Weapon';
        var tier = String(w.tier || w.rarity || 'common').toLowerCase();
        if (tier === 'epic') tier = 'legendary';
        if (!/^(common|uncommon|rare|legendary)$/.test(tier)) tier = 'common';
        var mag = null, reserve = null;
        if (w.ammoInMag != null) mag = w.ammoInMag;
        else if (w.magAmmo != null) mag = w.magAmmo;
        else if (w.mag != null) mag = w.mag;
        else if (w.ammo != null && (w.reserve != null || w.reserveAmmo != null || w.ammoReserve != null)) mag = w.ammo;
        else if (typeof w.ammo === 'number' && w.magSize != null) mag = w.ammo;
        if (w.reserve != null) reserve = w.reserve;
        else if (w.reserveAmmo != null) reserve = w.reserveAmmo;
        else if (w.ammoReserve != null) reserve = w.ammoReserve;
        var magSize = (w.magSize != null ? w.magSize : (w.clipSize != null ? w.clipSize : null));
        // fallback to player-level ammo fields if weapon doesn't carry them
        if (mag == null) {
          if (typeof P.ammoInMag === 'number') mag = P.ammoInMag;
          else if (typeof P.magAmmo === 'number') mag = P.magAmmo;
          else if (typeof P.ammo === 'number') mag = P.ammo;
        }
        if (reserve == null) {
          if (typeof P.reserveAmmo === 'number') reserve = P.reserveAmmo;
          else if (typeof P.ammoReserve === 'number') reserve = P.ammoReserve;
          else if (typeof P.reserve === 'number') reserve = P.reserve;
        }
        var unarmed = !!(w.unarmed || name.toLowerCase() === 'unarmed' || w.id === 'fists' || w.id === 'unarmed');
        return { name: name, tier: tier, mag: mag, reserve: reserve, magSize: magSize, unarmed: unarmed };
      }
      // Legacy fallback: built-in pistol (pre-weapon-system player)
      if (typeof P.ammo === 'number') {
        var magLegacy = Math.max(0, Math.round(P.ammo));
        var reserveLegacy = null;
        if (typeof P.reserveAmmo === 'number') reserveLegacy = Math.max(0, Math.round(P.reserveAmmo));
        else if (typeof P.reserve === 'number') reserveLegacy = Math.max(0, Math.round(P.reserve));
        return { name: 'Pistol', tier: 'common', mag: magLegacy, reserve: reserveLegacy, magSize: 12, unarmed: false };
      }
      return { name: 'Unarmed', tier: 'common', mag: null, reserve: null, unarmed: true };
    },

    _updateCombatHUD: function () {
      var E = this._els;
      var P = this._safe(function () { return NC.Player; }, null);
      var inCar = !!(P && P.inCar);

      // Armor
      var armor = 0, maxArmor = 100;
      if (P) {
        if (typeof P.getArmor === 'function') { try { armor = Number(P.getArmor()) || 0; } catch (e) { armor = 0; } }
        else if (typeof P.armor === 'number') armor = P.armor;
        else if (typeof P.armorHp === 'number') armor = P.armorHp;
        if (typeof P.maxArmor === 'number') maxArmor = P.maxArmor;
        else if (typeof P.armorMax === 'number') maxArmor = P.armorMax;
      }
      armor = Math.max(0, armor);
      maxArmor = Math.max(1, maxArmor);
      var showArmor = armor > 0;
      if (E.armorRow) {
        E.armorRow.style.display = showArmor ? 'flex' : 'none';
        E.armorRow.classList.toggle('vn-armor-on', showArmor);
        if (showArmor) {
          this._setWidth(E.armorFill, (armor / maxArmor) * 100, 'armorW');
          this._setText(E.armorText, Math.ceil(armor) + ' / ' + Math.round(maxArmor), 'armorT');
        }
      }

      // Weapon / ammo
      var w = this._weaponInfo();
      var wName = w.unarmed ? 'Unarmed' : w.name;
      var tier = w.tier || 'common';
      if (E.weaponName) {
        var cls = 'vn-weapon-name vn-tier-' + tier;
        if (E.weaponName.className !== cls) E.weaponName.className = cls;
      }
      if (E.weaponNameText) this._setText(E.weaponNameText, wName, 'wName');
      if (E.weaponTierBadge) {
        var showBadge = !w.unarmed && tier !== 'common';
        E.weaponTierBadge.style.display = showBadge ? '' : 'none';
        if (showBadge) this._setText(E.weaponTierBadge, tier.toUpperCase(), 'wTier');
      }
      if (E.ammoText) {
        var ammoStr = '';
        if (w.unarmed || (w.mag == null && w.reserve == null)) {
          ammoStr = inCar ? '' : '--';
          // when unarmed, show no ammo count
          if (w.unarmed) ammoStr = '';
        } else {
          var magStr = (w.mag != null) ? String(Math.max(0, Math.round(w.mag))) : '--';
          if (w.reserve != null) ammoStr = magStr + ' / ' + Math.max(0, Math.round(w.reserve));
          else ammoStr = magStr;
        }
        this._setText(E.ammoText, ammoStr, 'wAmmo');
        // low ammo styling
        var low = (!w.unarmed && w.mag != null && Number(w.mag) <= 0);
        if (E.ammoText.classList) E.ammoText.classList.toggle('vn-ammo-low', low);
      }
      // hide weapon row when in car? keep visible but it's fine; the row is small.
      if (E.weaponRow) E.weaponRow.style.display = '';
    },

    _updateHealHUD: function () {
      var E = this._els;
      var P = this._safe(function () { return NC.Player; }, null);
      var small = (P && typeof P.smallHeals === 'number') ? P.smallHeals : 0;
      var big = (P && typeof P.bigHeals === 'number') ? P.bigHeals : 0;
      var maxSmall = (P && typeof P.maxSmallHeals === 'number') ? P.maxSmallHeals : 5;
      var maxBig = (P && typeof P.maxBigHeals === 'number') ? P.maxBigHeals : 3;
      small = Math.max(0, Math.round(small));
      big = Math.max(0, Math.round(big));
      if (E.smallHealCount) this._setText(E.smallHealCount, 'x' + small + '/' + maxSmall, 'healSmall');
      if (E.bigHealCount) this._setText(E.bigHealCount, 'x' + big + '/' + maxBig, 'healBig');
      if (E.healRow) {
        E.healRow.style.display = '';
        // visual dim when empty
        var pills = E.healRow.querySelectorAll ? E.healRow.querySelectorAll('.vn-heal-pill') : [];
        for (var i = 0; i < pills.length; i++) {
          var isSmall = pills[i].classList && pills[i].classList.contains('vn-heal-pill-small');
          var n = isSmall ? small : big;
          if (pills[i].classList) pills[i].classList.toggle('vn-heal-empty', n <= 0);
        }
      }
    },

    _updateCoins: function () {
      var coins = this._safe(function () { return NC.Wallet ? NC.Wallet.coins : 0; }, 0) || 0;
      coins = Math.round(Number(coins) || 0);
      this._setText(this._els.coinText, this._fmtNum(coins), 'coins');
      var target = this._safe(function () { return (NC.CFG && NC.CFG.TARGET_COINS) || 1000; }, 1000) || 1000;
      this._setWidth(this._els.coinFill, (coins / target) * 100, 'coinW');
    },

    _objective: function () {
      return this._safe(function () { return NC.Story && NC.Story.getObjective ? NC.Story.getObjective() : null; }, null);
    },
    _updateObjective: function (st) {
      var E = this._els;
      var obj = this._objective();
      var chapter = obj && obj.chapter ? String(obj.chapter) : 'VESPER CITY';
      var title = obj && obj.title ? String(obj.title) : 'Make your fortune';
      var text = obj && obj.text ? String(obj.text) : '';
      this._setText(E.objChapter, chapter.toUpperCase(), 'oChap');
      this._setText(E.objTitle, title, 'oTitle');
      this._setText(E.objText, text, 'oText');
      var progStr = '';
      if (obj && obj.progress != null) {
        var p = obj.progress;
        if (typeof p === 'number') progStr = Math.round(Math.max(0, Math.min(1, p)) * 100) + '% complete';
        else if (typeof p === 'string') progStr = p;
        else if (typeof p === 'object') {
          var cur = p.current != null ? p.current : (p.cur != null ? p.cur : p.value);
          var mx = p.max != null ? p.max : p.total;
          if (cur != null && mx != null) progStr = cur + ' / ' + mx;
          else if (typeof p.label === 'string') progStr = p.label;
        }
      }
      this._setText(E.objProg, progStr, 'oProg');
      E.objProg.style.display = progStr ? '' : 'none';
    },

    _updateWeatherChip: function () {
      var ws = this._safe(function () { return NC.Weather && NC.Weather.getState ? NC.Weather.getState() : null; }, null) || {};
      var label = ws.label ? String(ws.label) : 'HEAVY RAIN';
      var type = ws.type ? String(ws.type) : (label.toLowerCase().indexOf('storm') >= 0 ? 'storm' : label.toLowerCase().indexOf('fog') >= 0 ? 'fog' : label.toLowerCase().indexOf('clear') >= 0 ? 'clear' : label.toLowerCase().indexOf('drizzle') >= 0 ? 'drizzle' : 'rain');
      var glyph = { rain: '\u2602', drizzle: '\u00B7\u00B7\u00B7', storm: '\u26A1', fog: '\u2261', clear: '\u263E' }[type] || '\u2602';
      this._setText(this._els.chipIcon, glyph, 'chipIcon:' + type);
      var sess = this._safe(function () { return NC.Game && NC.Game.sessionTime; }, 0) || 0;
      var mins = Math.floor((2 * 60 + 47) + sess / 2) % (24 * 60);
      var hh = Math.floor(mins / 60), mm = mins % 60;
      var clock = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
      this._setText(this._els.chipText, clock + ' \u00B7 ' + label.toUpperCase(), 'chip');
    },

    _updatePrompt: function () {
      var E = this._els;
      if (this._storeMinigameActive()) {
        E.prompt.style.display = 'none';
        E.hint.style.display = 'none';
        return;
      }
      var prompt = this._safe(function () { return NC.Interactions && NC.Interactions.getPrompt ? NC.Interactions.getPrompt() : null; }, null);
      var inCar = this._safe(function () { return !!(NC.Player && NC.Player.inCar); }, false);
      if (prompt && prompt.text) {
        E.prompt.style.display = 'flex';
        E.hint.style.display = 'none';
        this._setText(E.promptKey, String(prompt.key || 'E'), 'pKey');
        var pText = String(prompt.text);
        // Make bank heist difficulty obvious on the hold prompt.
        if (/crack the vault/i.test(pText)) {
          var bankInfo = this._safe(function () {
            var I = NC.Interactions; if (!I) return null;
            var id = I.activeBankId;
            var b = id && I.banks ? I.banks[id] : null;
            if (!b && I.banks) { for (var k in I.banks) { var bb = I.banks[k]; if (bb && (bb.progress > 0 || bb.alarmed)) { b = bb; break; } } }
            return b ? { name: b.name, reward: b.reward } : null;
          }, null);
          if (bankInfo) {
            var tag = bankInfo.reward >= 240 ? 'BIG HEIST' : (bankInfo.reward >= 180 ? 'MEDIUM HEIST' : 'SMALL HEIST');
            pText = tag + ' \u00B7 ' + bankInfo.name + ' \u2014 Hold [E] to crack vault ($' + Math.round(bankInfo.reward) + ')';
          } else {
            pText = 'BANK HEIST \u2014 Hold [E] to crack the vault';
          }
        }
        this._setText(E.promptText, pText, 'pText');
        var hasProg = prompt.progress != null || prompt.hold;
        E.promptBar.style.display = hasProg ? 'block' : 'none';
        if (hasProg) {
          var pv = typeof prompt.progress === 'number' ? prompt.progress : 0;
          /* progress may be 0..1 or 0..100 */
          if (pv > 1) pv = pv / 100;
          this._setWidth(E.promptFill, pv * 100, 'pW:' + Math.round(pv * 100));
        }
      } else {
        E.prompt.style.display = 'none';
        E.hint.style.display = '';
        var hint = inCar ? '[E] Exit vehicle \u00B7 [Space] Handbrake \u00B7 [Tab] Map \u00B7 [Esc] Pause' : '[E] Enter vehicle \u00B7 [Tab] Map \u00B7 [Esc] Pause';
        this._setText(E.hint, hint, 'hint:' + (inCar ? 1 : 0));
      }
    },

    /* ------------------------------------------------------------- map drawing */
    _banks: function () {
      var raw = this._safe(function () { return NC.Interactions && (NC.Interactions.getBanks ? NC.Interactions.getBanks() : NC.Interactions.banks); }, null);
      var out = [];
      if (!raw) return out;
      var push = function (b) {
        if (!b) return;
        var m = b.marker || b;
        var x = m.x != null ? m.x : b.x, y = m.y != null ? m.y : b.y;
        if (x == null || y == null) {
          var lm = this._safe(function () { return NC.World && NC.World.getLandmark && NC.World.getLandmark(b.id); }, null);
          var mk = lm && (lm.marker || lm);
          if (mk) { x = mk.x; y = mk.y; }
        }
        out.push({ id: b.id || '', status: b.status || '', x: x, y: y, name: b.name || '' });
      };
      var self = this;
      if (Object.prototype.toString.call(raw) === '[object Array]') { for (var i = 0; i < raw.length; i++) push.call(self, raw[i]); }
      else if (typeof raw === 'object') { for (var k in raw) { var v = raw[k]; if (v && typeof v === 'object') { if (!v.id) v = Object.assign({}, v, { id: k }); push.call(self, v); } } }
      return out;
    },
    _landmarksForMap: function () {
      var list = this._safe(function () {
        if (NC.World && NC.World.landmarkList) return NC.World.landmarkList;
        if (NC.World && NC.World.LANDMARKS) return Object.keys(NC.World.LANDMARKS).map(function (k) { return NC.World.LANDMARKS[k]; });
        return null;
      }, null);
      if (list && list.length) return list;
      /* fallback hardcoded from contract */
      return [
        { id: 'salYard', short: 'SAL', x: 165, y: 690 },
        { id: 'vesperGrand', short: 'HOTEL', x: 1410, y: 640 },
        { id: 'firstMeridian', short: 'BANK', x: 1410, y: 1280 },
        { id: 'harborSavings', short: 'BANK', x: 750, y: 1890 },
        { id: 'vesperTrust', short: 'BANK', x: 2730, y: 610 },
        { id: 'vesperPD', short: 'VCPD', x: 2070, y: 650 },
        { id: 'pier9', short: 'PIER 9', x: 2070, y: 1930 },
        { id: 'lighthouse', short: 'LIGHTHOUSE', x: 2820, y: 1900 },
        { id: 'gunStore', short: 'GUN', kind:'shop', shopType:'gun', x: 1290, y: 1886, color:'#ffd166' },
        { id: 'medicShop', short: 'MED', kind:'shop', shopType:'medic', x: 2770, y: 1276, color:'#7dff9a' },
        { id: 'carDealer', short: 'CAR', kind:'shop', shopType:'dealer', x: 625, y: 656, color:'#6ee7ef' }
      ];
    },
    _blips: function () {
      var b = this._safe(function () {
        if (NC.Police && NC.Police.getBlips) return NC.Police.getBlips();
        if (NC.Police && NC.Police.getUnits) return NC.Police.getUnits();
        return null;
      }, null);
      return b && b.length ? b : [];
    },
    _marker: function () {
      var m = this._safe(function () { return NC.Story && NC.Story.getMarker ? NC.Story.getMarker() : null; }, null);
      return m && typeof m.x === 'number' ? m : null;
    },
    _garageState: function () {
      return this._safe(function () {
        var I = NC.Interactions;
        if (I && typeof I.getGarageState === 'function') return I.getGarageState();
        if (I && I.garage) return I.garage;
        return null;
      }, null);
    },
    _militaryState: function () {
      return this._safe(function () {
        var I = NC.Interactions;
        return (I && (I.military || I.militaryState)) || null;
      }, null);
    },
    _accessibleCoins: function () {
      return this._safe(function () {
        var I = NC.Interactions;
        if (I && typeof I.getAccessibleCoins === 'function') return I.getAccessibleCoins();
        var w = (NC.Wallet && typeof NC.Wallet.coins === 'number') ? NC.Wallet.coins : 0;
        var v = (NC.Wallet && typeof NC.Wallet.vaultCoins === 'number') ? NC.Wallet.vaultCoins : 0;
        return w + v;
      }, 0) || 0;
    },
    _militarySpawns: function () {
      var out = [];
      var seen = {};
      var self = this;
      function push(x, y, kind, label) {
        if (typeof x !== 'number' || typeof y !== 'number' || isNaN(x) || isNaN(y)) return;
        var k = kind + ':' + Math.round(x) + ':' + Math.round(y);
        if (seen[k]) return; seen[k] = true;
        out.push({ x: x, y: y, kind: kind, label: label || (kind === 'heli' ? 'HELI' : 'TANK') });
      }
      function kindFrom(v) {
        if (!v) return '';
        var tagStr = '';
        if (v.tags && v.tags.length) { for (var i = 0; i < v.tags.length; i++) tagStr += ' ' + String(v.tags[i]); }
        var hay = (String(v.kind || '') + ' ' + String(v.type || '') + ' ' + String(v.name || '') + ' ' + String(v.id || '') + ' ' + String(v.label || '') + ' ' + tagStr).toLowerCase();
        var hasSteal = hay.indexOf('steal') >= 0 || hay.indexOf('military') >= 0 || hay.indexOf('reward') >= 0 || v.stealable === true;
        var isHeli = hay.indexOf('heli') >= 0 || hay.indexOf('chopper') >= 0;
        var isTank = hay.indexOf('tank') >= 0;
        if (!isHeli && !isTank) return '';
        // Accept tagged/explicit military/steal vehicles, or any tank/heli kind not police-owned.
        var owner = String(v.owner || v.faction || '').toLowerCase();
        var policeOwned = owner === 'police' || owner === 'cop' || owner === 'vcpd';
        if (hasSteal) return isHeli ? 'heli' : 'tank';
        if (!policeOwned && (isHeli || isTank)) return isHeli ? 'heli' : 'tank';
        return '';
      }
      /* 1) Live vehicles (tagged/kind) */
      var cars = this._safe(function () {
        if (NC.Vehicles && NC.Vehicles.getAll) return NC.Vehicles.getAll();
        if (NC.Vehicles && NC.Vehicles.list) return NC.Vehicles.list;
        return null;
      }, null);
      if (cars && cars.length) {
        for (var i = 0; i < cars.length; i++) {
          var c = cars[i]; if (!c || c.dead) continue;
          var k = kindFrom(c);
          if (k) push(c.x, c.y, k, c.label || c.displayName || (k === 'heli' ? 'STEAL HELI' : 'STEAL TANK'));
        }
      }
      /* 2) Explicit spawn markers exposed by other modules (defensive) */
      var explicit = this._safe(function () {
        return (NC.Game && (NC.Game.militarySpawns || NC.Game.stealSpawns || NC.Game.specialSpawns))
          || (NC.Vehicles && (NC.Vehicles.militarySpawns || NC.Vehicles.stealSpawns || NC.Vehicles.specialSpawns || NC.Vehicles.stealables))
          || (NC.World && (NC.World.militarySpawns || NC.World.stealSpawns || NC.World.specialSpawns))
          || NC.militarySpawns || NC.stealSpawns || null;
      }, null);
      function absorb(src) {
        if (!src) return;
        if (Object.prototype.toString.call(src) === '[object Array]') {
          for (var j = 0; j < src.length; j++) absorb(src[j]);
          return;
        }
        if (typeof src === 'object') {
          // direct point {x,y,kind/type}
          if (typeof src.x === 'number' && typeof src.y === 'number') {
            var kk = kindFrom(src) || ((String(src.kind||src.type||'').toLowerCase().indexOf('heli') >= 0) ? 'heli' : (String(src.kind||src.type||'').toLowerCase().indexOf('tank') >= 0 ? 'tank' : ''));
            if (kk) push(src.x, src.y, kk, src.label || src.name || (kk === 'heli' ? 'STEAL HELI' : 'STEAL TANK'));
            return;
          }
          // map like {tank:{x,y}, heli:{x,y}} or {steal_tank:{...}}
          for (var key in src) {
            if (!src.hasOwnProperty(key)) continue;
            var v = src[key]; if (!v || typeof v !== 'object') continue;
            var kk2 = kindFrom(v) || kindFrom({ kind: key, tags: [key], id: key }) || ((String(key).toLowerCase().indexOf('heli') >= 0) ? 'heli' : (String(key).toLowerCase().indexOf('tank') >= 0 ? 'tank' : ''));
            if (kk2 && typeof v.x === 'number') push(v.x, v.y, kk2, v.label || v.name || (kk2 === 'heli' ? 'STEAL HELI' : 'STEAL TANK'));
          }
        }
      }
      absorb(explicit);

      /* 3) Fallback known coords (far from player spawn 320,716) if still missing */
      var hasTank = false, hasHeli = false;
      for (var m = 0; m < out.length; m++) { if (out[m].kind === 'tank') hasTank = true; if (out[m].kind === 'heli') hasHeli = true; }
      if (!hasTank || !hasHeli) {
        var fb = this._safe(function () {
          return (NC.CFG && (NC.CFG.MILITARY_SPAWNS || NC.CFG.STEAL_SPAWNS)) || null;
        }, null);
        if (fb) absorb(fb);
      }
      hasTank = false; hasHeli = false;
      for (var n = 0; n < out.length; n++) { if (out[n].kind === 'tank') hasTank = true; if (out[n].kind === 'heli') hasHeli = true; }
      // Final static fallbacks (far SE/NE from spawn) so markers are visible even before other agent wires tags.
      if (!hasTank) push(3200, 2050, 'tank', 'STEAL TANK');
      if (!hasHeli) push(3000, 420, 'heli', 'STEAL HELI');
      return out;
    },
    _mapPointForLandmark: function (lm, preferPark) {
      if (!lm || typeof lm !== 'object') return null;
      function isPt(p) { return p && typeof p === 'object' && typeof p.x === 'number' && typeof p.y === 'number'; }
      function pt(p) {
        if (!isPt(p)) return null;
        // Rect-like area (bay/zone): use center.
        if (typeof p.w === 'number' && typeof p.h === 'number' && (p.r == null && p.radius == null)) {
          return { x: p.x + p.w / 2, y: p.y + p.h / 2 };
        }
        return { x: p.x, y: p.y };
      }
      var out = null;
      if (preferPark) {
        out = pt(lm.park) || pt(lm.interior) || pt(lm.bay) || pt(lm.marker) || pt(lm.entry) || pt(lm);
      } else {
        out = pt(lm.marker) || pt(lm.entry) || pt(lm.park) || pt(lm.interior) || pt(lm.bay) || pt(lm);
      }
      if (out) return out;
      if (typeof lm.x === 'number' && typeof lm.y === 'number') return { x: lm.x, y: lm.y };
      return null;
    },

    _drawMapInto: function (ctx, W, H, big) {
      var CFG = NC.CFG || {};
      var worldW = CFG.WORLD_W || 3920, worldH = CFG.WORLD_H || 2960;
      var landR = CFG.LAND_RIGHT || 3480, landB = CFG.LAND_BOTTOM || 2480;
      var scale = Math.min(W / worldW, H / worldH);
      var ox = (W - worldW * scale) / 2, oy = (H - worldH * scale) / 2;
      function X(wx) { return ox + wx * scale; }
      function Y(wy) { return oy + wy * scale; }
      var t = this._time;
      /* bay */
      ctx.fillStyle = '#0a2e3a'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(110,231,239,0.06)';
      for (var wi = 0; wi < 5; wi++) { ctx.fillRect(0, ((t * 6 + wi * 37) % H + H) % H, W, 1); }
      /* land */
      ctx.fillStyle = big ? '#141b26' : '#18202d';
      ctx.fillRect(X(0), Y(0), landR * scale, landB * scale);
      /* blocks shading subtle */
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      var NS = CFG.NS_X || [420, 1080, 1740, 2400, 3060], EW = CFG.EW_Y || [360, 980, 1600, 2220];
      /* roads */
      ctx.strokeStyle = '#39424f'; ctx.lineWidth = big ? 7 : 3; ctx.lineCap = 'round';
      ctx.beginPath();
      for (var i = 0; i < NS.length; i++) { ctx.moveTo(X(NS[i]), Y(0)); ctx.lineTo(X(NS[i]), Y(2400)); }
      for (var j = 0; j < EW.length; j++) { ctx.moveTo(X(0), Y(EW[j])); ctx.lineTo(X(3400), Y(EW[j])); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(242,178,75,0.55)'; ctx.lineWidth = big ? 1.5 : 1;
      ctx.setLineDash(big ? [10, 8] : [4, 3]);
      ctx.beginPath();
      for (var a = 0; a < NS.length; a++) { ctx.moveTo(X(NS[a]), Y(0)); ctx.lineTo(X(NS[a]), Y(2400)); }
      for (var b = 0; b < EW.length; b++) { ctx.moveTo(X(0), Y(EW[b])); ctx.lineTo(X(3400), Y(EW[b])); }
      ctx.stroke(); ctx.setLineDash([]);
      /* shoreline */
      ctx.strokeStyle = 'rgba(110,231,239,0.5)'; ctx.lineWidth = big ? 2 : 1;
      ctx.strokeRect(X(0), Y(0), landR * scale, landB * scale);

      var bankById = {};
      var banks = this._banks();
      for (var bi = 0; bi < banks.length; bi++) if (banks[bi].id) bankById[banks[bi].id] = banks[bi];

      /* landmarks */
      var lms = this._landmarksForMap();
      var seenShopIds = {};
      var seenMilitary = {};
      var garageState = this._garageState();
      var militaryState = this._militaryState();
      var accessibleCoins = this._accessibleCoins();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (var li = 0; li < lms.length; li++) {
        var lm = lms[li]; if (!lm || lm.x == null) continue;
        var lmKind = String(lm.kind || '').toLowerCase();
        var isBank = lm.id === 'firstMeridian' || lm.id === 'harborSavings' || lm.id === 'vesperTrust' || lmKind === 'bank';
        var isGarage = lmKind === 'garage' || lm.id === 'garage';
        var isFix = lmKind === 'bodyshop' || lmKind === 'fix' || lm.id === 'bodyShop' || lm.id === 'fixPaint';
        var isMilitaryLm = lmKind === 'military' || lm.id === 'militaryTank' || lm.id === 'militaryHeli';
        var isShop = (!isFix) && (lmKind === 'shop' || lm.shop === true || lm.id === 'gunStore' || lm.id === 'medicShop' || lm.id === 'carDealer');
        if ((isShop || isGarage || isFix) && lm.id) seenShopIds[lm.id] = true;
        var bk = bankById[lm.id];
        var dim = bk && (bk.status === 'robbed' || bk.status === 'locked');
        var useParkPoint = isGarage || isFix;
        var mapPt = this._mapPointForLandmark(lm, useParkPoint);
        var px = mapPt && typeof mapPt.x === 'number' ? mapPt.x : lm.x;
        var py = mapPt && typeof mapPt.y === 'number' ? mapPt.y : lm.y;
        var bx = X(px), by = Y(py);
        var r = big ? ((isShop || isGarage || isFix || isMilitaryLm) ? 11 : 9) : ((isShop || isGarage || isFix || isMilitaryLm) ? 7 : 5);
        ctx.globalAlpha = dim ? 0.35 : 1;
        var col = lm.id === 'salYard' ? '#f2b24b'
          : (lm.kind === 'police' || lm.id === 'vesperPD') ? '#93c5fd'
          : isBank ? '#ffd166'
          : isGarage ? '#f0c674'
          : isFix ? '#7dd3fc'
          : (lm.id === 'gunStore' || lm.shopType === 'gun') ? '#ffd166'
          : (lm.id === 'medicShop' || lm.shopType === 'medic') ? '#7dff9a'
          : (lm.id === 'carDealer' || lm.shopType === 'dealer') ? '#6ee7ef'
          : (lm.color || '#6ee7ef');

        if (isGarage) {
          var stored = !!(garageState && garageState.storedCar);
          var doorClosed = !!(garageState && garageState.doorClosed);
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 2 : 1.4;
          ctx.beginPath(); ctx.arc(bx, by, r + (big ? 4 : 3), 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(10,14,20,0.92)';
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 1.8 : 1.2;
          ctx.stroke();
          /* simple car icon */
          var cw = big ? 10 : 7, ch = big ? 5 : 3.4;
          ctx.fillStyle = col;
          ctx.fillRect(bx - cw / 2, by - ch / 2, cw, ch);
          ctx.fillRect(bx - cw * 0.28, by - ch / 2 - (big ? 2.2 : 1.4), cw * 0.56, big ? 2.2 : 1.4);
          ctx.fillStyle = '#0b1018';
          ctx.fillRect(bx - cw * 0.38, by - (big ? 1.2 : 0.8), big ? 2 : 1.4, big ? 1.6 : 1.1);
          ctx.fillRect(bx + cw * 0.08, by - (big ? 1.2 : 0.8), big ? 2 : 1.4, big ? 1.6 : 1.1);
          /* stored indicator */
          if (stored) {
            ctx.fillStyle = '#7dff9a';
            ctx.beginPath(); ctx.arc(bx + (big ? 8 : 5), by - (big ? 8 : 5), big ? 3 : 2, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#0b1018'; ctx.lineWidth = 1;
            ctx.stroke();
          } else if (doorClosed) {
            ctx.strokeStyle = 'rgba(236,229,213,0.45)';
            ctx.lineWidth = big ? 1.2 : 1;
            ctx.beginPath(); ctx.arc(bx + (big ? 8 : 5), by - (big ? 8 : 5), big ? 2.6 : 1.8, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (isFix) {
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 2 : 1.4;
          ctx.beginPath(); ctx.arc(bx, by, r + (big ? 4 : 3), 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(10,14,20,0.92)';
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 1.8 : 1.2;
          ctx.stroke();
          /* wrench icon */
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = big ? 2 : 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx - (big ? 5 : 3.2), by + (big ? 5 : 3.2));
          ctx.lineTo(bx + (big ? 2 : 1.2), by - (big ? 2 : 1.2));
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bx + (big ? 4 : 2.8), by - (big ? 4 : 2.8), big ? 2.4 : 1.6, Math.PI * 0.15, Math.PI * 1.35);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(bx - (big ? 6 : 4), by + (big ? 4 : 2.6));
          ctx.lineTo(bx - (big ? 3 : 2), by + (big ? 7 : 4.4));
          ctx.stroke();
        } else if (isMilitaryLm) {
          var milId = lm.id === 'militaryHeli' ? 'militaryHeli' : (lm.id === 'militaryTank' ? 'militaryTank' : (String(lm.militaryType || lm.spawnType || '').toLowerCase().indexOf('heli') >= 0 ? 'militaryHeli' : 'militaryTank'));
          var milKind = milId === 'militaryHeli' ? 'heli' : 'tank';
          seenMilitary[milKind] = true;
          var milNode = militaryState && militaryState[milId] ? militaryState[milId] : null;
          var unlocked = !!(milNode && milNode.unlocked) || accessibleCoins >= 700;
          var mcol = unlocked ? (milKind === 'heli' ? '#7dd3fc' : '#a3e635') : '#ff8a7a';
          var pulse = (big ? 7 : 4) + Math.sin(t * 3.2 + li * 1.7) * (big ? 2 : 1);
          ctx.save();
          ctx.globalAlpha = unlocked ? 0.95 : 0.9;
          ctx.strokeStyle = unlocked ? (milKind === 'heli' ? 'rgba(125,211,252,0.35)' : 'rgba(163,230,53,0.28)') : 'rgba(255,100,100,0.25)';
          ctx.lineWidth = big ? 2 : 1.2;
          ctx.beginPath(); ctx.arc(bx, by, Math.max(3, pulse + (big ? 5 : 3)), 0, Math.PI * 2); ctx.stroke();
          if (milKind === 'heli') {
            ctx.strokeStyle = mcol; ctx.lineWidth = big ? 2 : 1.2;
            ctx.beginPath(); ctx.arc(bx, by, big ? 6 : 4, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(bx - (big ? 9 : 6), by); ctx.lineTo(bx + (big ? 9 : 6), by);
            ctx.moveTo(bx, by - (big ? 9 : 6)); ctx.lineTo(bx, by + (big ? 9 : 6));
            ctx.stroke();
            ctx.fillStyle = mcol; ctx.beginPath(); ctx.arc(bx, by, big ? 2.2 : 1.5, 0, Math.PI * 2); ctx.fill();
          } else {
            var ts = big ? 8 : 5;
            ctx.fillStyle = mcol;
            ctx.beginPath(); ctx.moveTo(bx, by - ts); ctx.lineTo(bx + ts, by); ctx.lineTo(bx, by + ts); ctx.lineTo(bx - ts, by); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#111a10'; ctx.lineWidth = 1;
            ctx.stroke();
            ctx.strokeStyle = mcol; ctx.lineWidth = big ? 1.8 : 1.2;
            ctx.beginPath(); ctx.moveTo(bx - ts - 2, by); ctx.lineTo(bx + ts + 2, by); ctx.stroke();
          }
          if (!unlocked) {
            /* lock indicator */
            var lx = bx + (big ? 10 : 7), ly = by - (big ? 10 : 7);
            var ls = big ? 4 : 3;
            ctx.strokeStyle = '#ffb0a8';
            ctx.lineWidth = big ? 1.5 : 1;
            ctx.strokeRect(lx - ls * 0.6, ly - ls * 0.1, ls * 1.2, ls);
            ctx.beginPath();
            ctx.arc(lx, ly - ls * 0.1, ls * 0.45, Math.PI, 0);
            ctx.stroke();
            ctx.fillStyle = '#ffb0a8';
            ctx.font = (big ? 'bold 9px' : 'bold 6px') + ' sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('700c', bx, by + (big ? 18 : 11));
          }
          if (big) {
            ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = mcol;
            ctx.fillText((milKind === 'heli' ? 'MILITARY HELI' : 'MILITARY TANK') + (unlocked ? '' : ' (LOCKED)'), bx, by - 18);
          } else {
            ctx.font = '5px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = unlocked ? 'rgba(236,229,213,0.9)' : '#ffb0a8';
            ctx.fillText(milKind === 'heli' ? 'HELI' : 'TANK', bx, by - 8);
          }
          ctx.restore();
          ctx.globalAlpha = 1;
          continue;
        } else if (isShop) {
          var shopKind = (lm.shopType || lmKind || lm.id || '');
          var isMedic = lm.id === 'medicShop' || shopKind === 'medic';
          var isGun = lm.id === 'gunStore' || shopKind === 'gun';
          var isDealer = lm.id === 'carDealer' || shopKind === 'dealer';
          // outer ring
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 2 : 1.4;
          ctx.beginPath(); ctx.arc(bx, by, r + (big ? 4 : 3), 0, Math.PI * 2); ctx.stroke();
          // icon backing
          ctx.fillStyle = 'rgba(10,14,20,0.92)';
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = big ? 1.8 : 1.2;
          ctx.stroke();

          if (isMedic) {
            // Green + sign
            ctx.fillStyle = '#7dff9a';
            var arm = big ? 7 : 4.5;
            var th = big ? 3 : 2.2;
            ctx.fillRect(bx - th / 2, by - arm, th, arm * 2);
            ctx.fillRect(bx - arm, by - th / 2, arm * 2, th);
          } else if (isDealer) {
            // Tire / wheel icon
            ctx.strokeStyle = '#6ee7ef';
            ctx.lineWidth = big ? 1.8 : 1.2;
            ctx.beginPath(); ctx.arc(bx, by, big ? 5.5 : 3.8, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(bx, by, big ? 2.2 : 1.5, 0, Math.PI * 2); ctx.stroke();
            for (var sp = 0; sp < 4; sp++) {
              var sa = sp * Math.PI / 2;
              ctx.beginPath();
              ctx.moveTo(bx + Math.cos(sa) * (big ? 2.2 : 1.5), by + Math.sin(sa) * (big ? 2.2 : 1.5));
              ctx.lineTo(bx + Math.cos(sa) * (big ? 5.5 : 3.8), by + Math.sin(sa) * (big ? 5.5 : 3.8));
              ctx.stroke();
            }
            ctx.fillStyle = '#d9fbff';
            ctx.beginPath(); ctx.arc(bx, by, big ? 1.1 : 0.8, 0, Math.PI * 2); ctx.fill();
          } else if (isGun) {
            // Simple gun icon
            ctx.fillStyle = '#ffd166';
            var gx0 = bx - (big ? 6 : 4), gy0 = by - (big ? 2 : 1.4);
            ctx.fillRect(gx0, gy0, big ? 10 : 7, big ? 3 : 2.2); // barrel/slide
            ctx.fillRect(gx0 + (big ? 1 : 0.8), gy0 + (big ? 2 : 1.6), big ? 3 : 2.2, big ? 4 : 3); // grip
            ctx.fillRect(gx0 + (big ? 8 : 5.5), gy0 - (big ? 1 : 0.8), big ? 2 : 1.4, big ? 1.8 : 1.2); // sight
          } else {
            ctx.fillStyle = col;
            ctx.font = (big ? 'bold 9px' : 'bold 6px') + ' sans-serif';
            ctx.fillText('S', bx, by + 0.5);
          }
        } else {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#070b12';
          ctx.font = (big ? 'bold 9px' : 'bold 6px') + ' sans-serif';
          var glyph = lm.id === 'salYard' ? '\u00A4'
            : isBank ? '\u00A7'
            : lm.id === 'vesperPD' ? '\u2605'
            : lm.id === 'lighthouse' ? '\u2726'
            : '\u00B7';
          ctx.fillText(glyph, bx, by + 0.5);
        }
        ctx.globalAlpha = 1;
        if (big) {
          ctx.font = ((isShop || isGarage || isFix) ? 'bold 11px' : '10px') + ' sans-serif';
          ctx.fillStyle = dim ? 'rgba(220,225,235,0.45)' : ((isShop || isGarage || isFix) ? col : 'rgba(236,229,213,0.92)');
          var lbl = String(lm.short || lm.name || (isGarage ? 'GARAGE' : (isFix ? 'FIX' : '')));
          ctx.fillText(lbl, bx, by - ((isShop || isGarage || isFix) ? 20 : 16));
        } else if (isShop || isGarage || isFix || lm.id === 'salYard' || lm.id === 'lighthouse' || lm.id === 'pier9') {
          ctx.font = ((isShop || isGarage || isFix) ? 'bold 6px' : '6px') + ' sans-serif';
          ctx.fillStyle = (isShop || isGarage || isFix) ? col : 'rgba(236,229,213,0.85)';
          var lbl2 = String(lm.short || lm.name || (isGarage ? 'GARAGE' : (isFix ? 'FIX' : '')));
          ctx.fillText(lbl2, bx, by - ((isShop || isGarage || isFix) ? 11 : 9));
        }
      }
      /* shops explicit fallback (in case landmarks missing) */
      var shopSpots = this._safe(function () { return NC.Interactions && NC.Interactions.shopSpots; }, null);
      if (shopSpots && shopSpots.length) {
        for (var si2 = 0; si2 < shopSpots.length; si2++) {
          var ss = shopSpots[si2];
          if (!ss || ss.x == null || (ss.id && seenShopIds[ss.id])) continue;
          // Prefer actual park/bay/interior point when available (drive-in service bays etc).
          var spotPt = (ss && (ss.park || ss.interior || ss.bay)) ? this._mapPointForLandmark(ss, true) : null;
          if (!spotPt && ss && ss.id) {
            var lmMatch = this._safe(function () { return NC.World && NC.World.getLandmark ? NC.World.getLandmark(ss.id) : (NC.World && NC.World.LANDMARKS ? NC.World.LANDMARKS[ss.id] : null); }, null);
            if (lmMatch) spotPt = this._mapPointForLandmark(lmMatch, true);
          }
          var ssx = spotPt && typeof spotPt.x === 'number' ? spotPt.x : ss.x;
          var ssy = spotPt && typeof spotPt.y === 'number' ? spotPt.y : ss.y;
          var sx = X(ssx), sy = Y(ssy);
          var scol = ss.color || (ss.kind === 'gun' ? '#ffd166' : ss.kind === 'medic' ? '#7dff9a' : '#6ee7ef');
          var sl = ss.short || (ss.kind === 'gun' ? 'GUN' : ss.kind === 'medic' ? 'MED' : 'CAR');
          var isMedicS = ss.kind === 'medic';
          var isGunS = ss.kind === 'gun';
          var isDealerS = ss.kind === 'dealer';
          var sr = big ? 11 : 7;
          ctx.strokeStyle = scol; ctx.lineWidth = big ? 2 : 1.4;
          ctx.beginPath(); ctx.arc(sx, sy, sr + (big ? 4 : 3), 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(10,14,20,0.92)';
          ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = scol; ctx.lineWidth = big ? 1.8 : 1.2; ctx.stroke();
          if (isMedicS) {
            ctx.fillStyle = '#7dff9a';
            var marm = big ? 7 : 4.5, mth = big ? 3 : 2.2;
            ctx.fillRect(sx - mth / 2, sy - marm, mth, marm * 2);
            ctx.fillRect(sx - marm, sy - mth / 2, marm * 2, mth);
          } else if (isDealerS) {
            ctx.strokeStyle = '#6ee7ef'; ctx.lineWidth = big ? 1.8 : 1.2;
            ctx.beginPath(); ctx.arc(sx, sy, big ? 5.5 : 3.8, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(sx, sy, big ? 2.2 : 1.5, 0, Math.PI * 2); ctx.stroke();
            for (var sp2 = 0; sp2 < 4; sp2++) {
              var sa2 = sp2 * Math.PI / 2;
              ctx.beginPath();
              ctx.moveTo(sx + Math.cos(sa2) * (big ? 2.2 : 1.5), sy + Math.sin(sa2) * (big ? 2.2 : 1.5));
              ctx.lineTo(sx + Math.cos(sa2) * (big ? 5.5 : 3.8), sy + Math.sin(sa2) * (big ? 5.5 : 3.8));
              ctx.stroke();
            }
            ctx.fillStyle = '#d9fbff'; ctx.beginPath(); ctx.arc(sx, sy, big ? 1.1 : 0.8, 0, Math.PI * 2); ctx.fill();
          } else if (isGunS) {
            ctx.fillStyle = '#ffd166';
            var gx1 = sx - (big ? 6 : 4), gy1 = sy - (big ? 2 : 1.4);
            ctx.fillRect(gx1, gy1, big ? 10 : 7, big ? 3 : 2.2);
            ctx.fillRect(gx1 + (big ? 1 : 0.8), gy1 + (big ? 2 : 1.6), big ? 3 : 2.2, big ? 4 : 3);
            ctx.fillRect(gx1 + (big ? 8 : 5.5), gy1 - (big ? 1 : 0.8), big ? 2 : 1.4, big ? 1.8 : 1.2);
          } else {
            ctx.fillStyle = scol; ctx.font = (big ? 'bold 9px' : 'bold 6px') + ' sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('S', sx, sy + 0.5);
          }
          ctx.font = (big ? 'bold 11px' : 'bold 6px') + ' sans-serif';
          ctx.fillStyle = scol;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(sl, sx, sy - (big ? 20 : 11));
        }
      }
      /* bank markers (in case landmarks missing) */
      for (var bk2 = 0; bk2 < banks.length; bk2++) {
        var bank = banks[bk2]; if (bank.x == null) continue;
        var dim2 = bank.status === 'robbed' || bank.status === 'locked';
        ctx.globalAlpha = dim2 ? 0.35 : 1;
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = big ? 2 : 1.5;
        ctx.strokeRect(X(bank.x) - (big ? 7 : 4), Y(bank.y) - (big ? 7 : 4), (big ? 14 : 8), (big ? 14 : 8));
        ctx.globalAlpha = 1;
      }
      /* street labels big */
      if (big) {
        ctx.font = '11px sans-serif'; ctx.fillStyle = 'rgba(159,198,220,0.75)'; ctx.textAlign = 'left';
        var nsNames = CFG.NS_NAMES || [], ewNames = CFG.EW_NAMES || [];
        for (var si = 0; si < NS.length; si++) if (nsNames[si]) ctx.fillText(nsNames[si], X(NS[si]) + 6, Y(40));
        for (var sj = 0; sj < EW.length; sj++) if (ewNames[sj]) ctx.fillText(ewNames[sj], X(30), Y(EW[sj]) - 8);
        ctx.textAlign = 'center';
        ctx.font = '12px sans-serif'; ctx.fillStyle = 'rgba(110,231,239,0.55)';
        ctx.fillText('V E S P E R   B A Y', X(3650), Y(1200));
      }
      /* stealable military spawns (tank / heli) */
      var _ui = this;
      var mil = this._safe(function () { return _ui._militarySpawns(); }, []);
      if (mil && mil.length) {
        for (var mi = 0; mi < mil.length; mi++) {
          var ms = mil[mi]; if (!ms || typeof ms.x !== 'number') continue;
          var isHeli = ms.kind === 'heli';
          if (seenMilitary && seenMilitary[isHeli ? 'heli' : 'tank']) continue;
          var mpx = X(ms.x), mpy = Y(ms.y);
          var milId2 = isHeli ? 'militaryHeli' : 'militaryTank';
          var milNode2 = militaryState && militaryState[milId2] ? militaryState[milId2] : null;
          var unlocked2 = !!(milNode2 && milNode2.unlocked) || accessibleCoins >= 700;
          var col = unlocked2 ? (isHeli ? '#7dd3fc' : '#a3e635') : '#ff8a7a';
          var glow = unlocked2 ? (isHeli ? 'rgba(125,211,252,0.35)' : 'rgba(163,230,53,0.28)') : 'rgba(255,100,100,0.25)';
          var pulse = (big ? 7 : 4) + Math.sin(t * 3.2 + mi * 1.7) * (big ? 2 : 1);
          ctx.save();
          ctx.globalAlpha = unlocked2 ? 0.95 : 0.9;
          /* glow ring */
          ctx.strokeStyle = glow; ctx.lineWidth = big ? 2 : 1.2;
          ctx.beginPath(); ctx.arc(mpx, mpy, Math.max(3, pulse + (big ? 5 : 3)), 0, Math.PI * 2); ctx.stroke();
          if (isHeli) {
            /* heli: rotor cross + circle */
            ctx.strokeStyle = col; ctx.lineWidth = big ? 2 : 1.2;
            ctx.beginPath(); ctx.arc(mpx, mpy, big ? 6 : 4, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(mpx - (big ? 9 : 6), mpy); ctx.lineTo(mpx + (big ? 9 : 6), mpy);
            ctx.moveTo(mpx, mpy - (big ? 9 : 6)); ctx.lineTo(mpx, mpy + (big ? 9 : 6));
            ctx.stroke();
            ctx.fillStyle = col; ctx.beginPath(); ctx.arc(mpx, mpy, big ? 2.2 : 1.5, 0, Math.PI * 2); ctx.fill();
          } else {
            /* tank: diamond / hull marker */
            var ts = big ? 8 : 5;
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.moveTo(mpx, mpy - ts); ctx.lineTo(mpx + ts, mpy); ctx.lineTo(mpx, mpy + ts); ctx.lineTo(mpx - ts, mpy); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#111a10'; ctx.lineWidth = 1;
            ctx.stroke();
            ctx.strokeStyle = col; ctx.lineWidth = big ? 1.8 : 1.2;
            ctx.beginPath(); ctx.moveTo(mpx - ts - 2, mpy); ctx.lineTo(mpx + ts + 2, mpy); ctx.stroke();
          }
          if (!unlocked2) {
            ctx.fillStyle = '#ffb0a8';
            ctx.font = (big ? 'bold 9px' : 'bold 6px') + ' sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('700c', mpx, mpy + (big ? 18 : 11));
          }
          if (big) {
            ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = col;
            ctx.fillText(String(ms.label || (isHeli ? 'MILITARY HELI' : 'MILITARY TANK')).toUpperCase() + (unlocked2 ? '' : ' (LOCKED)'), mpx, mpy - 18);
          } else {
            /* tiny label on minimap for readability */
            ctx.font = '5px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = unlocked2 ? 'rgba(236,229,213,0.9)' : '#ffb0a8';
            ctx.fillText(isHeli ? 'HELI' : 'TANK', mpx, mpy - 8);
          }
          ctx.restore();
        }
      }
      /* mission marker pulsing */
      var mk = this._marker();
      if (mk) {
        var mx = X(mk.x), my = Y(mk.y);
        var pr = (big ? 14 : 8) + Math.sin(t * 4) * (big ? 5 : 3);
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = big ? 2.5 : 1.8;
        ctx.beginPath(); ctx.arc(mx, my, Math.max(4, pr), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath(); ctx.arc(mx, my, big ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
        if (big && mk.label) { ctx.font = '11px sans-serif'; ctx.fillStyle = '#ffd166'; ctx.fillText(String(mk.label).toUpperCase(), mx, my - 24); }
      }
      /* police blips */
      var blips = this._blips();
      for (var pi = 0; pi < blips.length; pi++) {
        var bl = blips[pi]; if (!bl || bl.x == null) continue;
        ctx.fillStyle = bl.type === 'heli' ? '#fca5a5' : '#60a5fa';
        ctx.beginPath(); ctx.arc(X(bl.x), Y(bl.y), big ? 5 : 3, 0, Math.PI * 2); ctx.fill();
        if (big) { ctx.strokeStyle = 'rgba(96,165,250,0.7)'; ctx.beginPath(); ctx.arc(X(bl.x), Y(bl.y), 9 + Math.sin(t * 5 + pi) * 2, 0, Math.PI * 2); ctx.stroke(); }
      }
      /* player arrow */
      var pos = this._playerPos();
      if (pos) {
        var px = X(pos.x), py = Y(pos.y), ang = pos.angle || 0;
        var s = big ? 11 : 7;
        ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
        ctx.fillStyle = '#ece5d5'; ctx.strokeStyle = '#070b12'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * 0.7, s * 0.55); ctx.lineTo(-s * 0.3, 0); ctx.lineTo(-s * 0.7, -s * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
        if (big) { ctx.strokeStyle = 'rgba(236,229,213,0.5)'; ctx.beginPath(); ctx.arc(px, py, 18, 0, Math.PI * 2); ctx.stroke(); }
      }
    },
    _drawMinimap: function () {
      var c = this._els.minimap; if (!c) return;
      var ctx = c.getContext('2d'); if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      this._drawMapInto(ctx, c.width, c.height, false);
    },
    _drawBigMap: function () {
      var c = this._els.bigmap; if (!c) return;
      var ctx = c.getContext('2d'); if (!ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      this._drawMapInto(ctx, c.width, c.height, true);
    }
  };

})();
