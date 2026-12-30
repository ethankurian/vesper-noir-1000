/* VESPER NOIR: 1000 — Story / missions / cutscenes / enemies / boss.
 * Classic script. Everything hangs off window.NC. See docs/CONTRACTS.md §4 Story
 * and docs/status/story.md. All optional modules are called through guards.
 */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const CFG = NC.CFG || {};
  const U = NC.Util || {};
  const clamp = U.clamp || ((v, a, b) => v < a ? a : (v > b ? b : v));
  const dist = U.dist || ((ax, ay, bx, by) => Math.hypot(bx - ax, by - ay));

  // --------------------------------------------------------------------------
  // Static mission/dialogue data
  // --------------------------------------------------------------------------
  const SAL = { x: 165, y: 690, r: 95 };
  const MISSIONS = {
    m1: {
      id: 'm1', chapter: 'CHAPTER 1', title: 'Rain on Asphalt', tag: 'm1',
      car: { x: 720, y: 1004, angle: Math.PI, kind: 'muscle', name: 'Sabre', value: 45 }
    },
    m2: {
      id: 'm2', chapter: 'CHAPTER 2', title: "The Mark's Oracle", tag: 'm2',
      car: { x: 1410, y: 848, angle: Math.PI / 2, kind: 'oracle', name: "The Mark's Oracle", value: 160 }
    },
    m3: {
      id: 'm3', chapter: 'CHAPTER 3', title: 'Withdrawal', tag: 'm3',
      bankMarker: { x: 1410, y: 1392, r: 52, label: 'First Meridian Bank' }
    },
    m4: {
      id: 'm4', chapter: 'CHAPTER 4', title: 'Black Maria', tag: 'm4',
      car: { x: 2030, y: 840, angle: 0, kind: 'evidence', name: 'Evidence Van', value: 160 }
    },
    m5: {
      id: 'm5', chapter: 'CHAPTER 5', title: 'Pier 9', tag: 'm5',
      marker: { x: 2070, y: 2038, r: 130, label: 'Pier 9' }
    },
    final: {
      id: 'final', chapter: 'CHAPTER 6', title: 'The Last Payment', tag: 'final',
      marker: { x: 2740, y: 2012, r: 96, label: 'St. Jude Lighthouse' }
    }
  };

  function P(speaker, text) { return { speaker: speaker, text: text }; }

  const SCRIPT = {
    intro: [
      P('MARA VOSS', 'Vesper City never dries out. It just learns to shine in the rain — neon on wet asphalt, sirens through the fog, and men like Silas Crane smiling behind glass.'),
      P('MARA VOSS', 'My brother Theo used to drive for Crane. Fastest wheelman in the bay, until Crane decided Theo knew too much about a black ledger full of stolen pension money.'),
      P("SAL", '"Theo\'s gone, Mara. Crane pays the cops, the banks, the press — everyone but the families he robbed. That ledger is the only thing he fears."'),
      P('MARA VOSS', 'One book with every bribe, every payoff, every name. Prove it exists and Crane falls. Bring a thousand coins to buy my way into his world — and he will come to me.'),
      P('CRANE (RECORDING)', '"Miss Voss. A thousand coins, delivered discreetly, and your brother\'s debt dies with him. Come alone to Lighthouse Point when you can pay. No police. No copies."'),
      P('MARA VOSS', 'He thinks money can bury Theo twice. He is wrong about the money, and he is wrong about me. I drove getaways for five years. I can steal a city blind.'),
      P("SAL", '"Start easy, kid. A black Sabre, Merchant Row, east end — 720, 1004. Boost it, bring it here, I pay cash. No questions, no cops — unless you invite them."')
    ],
    m1toM2: [
      P("SAL", '"Clean work. Crane\'s people will miss that Sabre by morning, but by then it\'s parts. Now listen — the Mark\'s Oracle sleeps at the Vesper Grand, forecourt, south side."'),
      P('MARA VOSS', 'A hotel, a driver with a coffee habit, and a car worth more than my rent. Crane\'s money drives itself to the curb. I\'ll take it for a ride.')
    ],
    m2toM3: [
      P("SAL", '"That Oracle had a silent alarm and a lot of secrets in the trunk. Crane\'s laundering the pension fund through First Meridian — the vault on Ledger Avenue."'),
      P('MARA VOSS', 'A bank vault, a hold on E, and every cop in Vesper looking for a reason. Fine. I\'ve had worse family dinners. I crack it, I run it to you.')
    ],
    m3toM4: [
      P("SAL", '"Heat\'s off — you never robbed anything, you hear me? But Crane moved part of that ledger tonight. Evidence van, VCPD forecourt. Pages the city cannot afford to lose."'),
      P('MARA VOSS', 'Stealing from the police station itself. Theo would laugh, then he\'d check the mirrors for me. Get the van, get it to Sal\'s.')
    ],
    m4toM5: [
      P("SAL", '"Those pages prove Crane bought the port. His collectors count cash at Pier 9 — the yard south of the warehouse. They will not wave you in, Mara."'),
      P('MARA VOSS', 'Then I don\'t knock. Six of Crane\'s collectors, armed, counting stolen money in the rain. I clear the yard, I take what I\'m owed.'),
      P("SAL", '"And when you\'ve got your thousand, kid — don\'t come back here. Finish this at the lighthouse, where Crane can\'t hide behind badges."')
    ],
    finalCall: [
      P('CRANE (PHONE)', '"Miss Voss. I hear the city is suddenly full of small thefts. A thousand coins is a round number. Bring it to Lighthouse Point — and leave the ledger where it lies."'),
      P('MARA VOSS', 'You have my number because you always planned to use it. I have the coins, Commissioner. The ledger pages go to people who print newspapers.'),
      P('CRANE (PHONE)', '"Come alone, Miss Voss. At the lighthouse your brother liked so well. Theo should have understood the value of being bought."'),
      P('MARA VOSS', 'He understood it better than you. I\'ll bring your thousand, Crane. Every coin. Meet me at St. Jude Lighthouse.')
    ],
    betrayal: [
      P('MARA VOSS', 'No guards on the road. No patrols at the plaza. Crane controls this city, and tonight he wanted it quiet enough to hear a gun.' ),
      P('CRANE', '"Miss Voss. The thousand coins, if you please. You\'ve caused the department a great deal of paperwork — and my collectors a short, unpleasant day at Pier 9."'),
      P('MARA VOSS', 'You killed Theo for a book you were too cowardly to burn. The pages are copied, Crane. Press, prosecutors, every widow he stole from.'),
      P('CRANE', '"Theo should have stayed bought. Men like you always think one last score makes you clean. My enforcers disagree. Take her money — and her."'),
      P('MARA VOSS', 'Then we settle it the Vesper way. In the rain. All of it.')
    ],
    ending: [
      P('MARA VOSS', 'Sirens, rotors, armor — Crane threw the whole rotten city at me. Then the guns went quiet, one by one, and I was still breathing.'),
      P('MARA VOSS', 'Crane fell face-first on wet stone, reaching for a badge that could not save him. The last of his collectors bled out in the rain beside him.'),
      P('MARA VOSS', 'The ledger copies were already gone — to a newsroom on Cathedral Ave, a prosecutor nobody owned, and the pensioners\' widows who deserved the truth first.'),
      P('SAL', '"By dawn the precinct was turning on itself. Crane\'s collectors, his bankers, his bought men — every name in ink, read aloud on the radio."'),
      P('MARA VOSS', 'I left the thousand coins on the lighthouse steps, where Theo used to watch the bay. Not payment. Evidence. Let the city count what Crane stole.'),
      P('MARA VOSS', 'No one bought me. No one buried my brother quietly. In Vesper City, that is as close to justice as the rain allows.'),
      P('MARA VOSS', 'The storm broke over the bay, and for the first time in years, St. Jude\'s light fell on a city that could finally see itself.'),
      P('MARA VOSS', 'THE END. Case closed. Drive safe, Theo. I kept the wheel — and I kept the truth in the light.')
    ]
  };

  // --------------------------------------------------------------------------
  // Small guarded helpers
  // --------------------------------------------------------------------------
  function emit(type, data) {
    try { if (NC.Events && NC.Events.emit) NC.Events.emit(type, data || {}); } catch (e) { /* guarded */ }
  }
  function sfx(name) {
    try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx(name); } catch (e) { /* guarded */ }
  }
  function setMusic(mode) {
    try { if (NC.Audio && NC.Audio.setMusic) NC.Audio.setMusic(mode); } catch (e) { /* guarded */ }
  }
  function banner(kicker, title, sub) {
    try { if (NC.UI && NC.UI.banner) NC.UI.banner(kicker, title, sub); } catch (e) { /* guarded */ }
  }
  function toast(text, type) {
    try { if (NC.UI && NC.UI.toast) NC.UI.toast(text, type ? { type: type } : undefined); } catch (e) { /* guarded */ }
  }
  function gameState() { return (NC.Game && NC.Game.state) || null; }
  function isPlaying() {
    const s = gameState();
    return !s || s === 'playing';
  }
  function setGameState(s) {
    try {
      if (NC.Game && NC.Game.setState) { NC.Game.setState(s); return; }
      if (NC.Game) NC.Game.state = s;
    } catch (e) { /* guarded */ }
  }
  function playerPos() {
    const pl = NC.Player;
    if (!pl) return null;
    if (typeof pl.getPos === 'function') { try { const p = pl.getPos(); if (p) return p; } catch (e) { /* fall through */ } }
    if (typeof pl.x === 'number' && typeof pl.y === 'number') return { x: pl.x, y: pl.y };
    return null;
  }
  function resolve(x, y, r) {
    if (NC.World && NC.World.resolveCircle) {
      try { const out = NC.World.resolveCircle(x, y, r); return { x: out.x, y: out.y }; } catch (e) { /* fall through */ }
    }
    return { x: x, y: y };
  }
  function hasLOS(x1, y1, x2, y2) {
    if (NC.World && NC.World.lineOfSight) {
      try { return !!NC.World.lineOfSight(x1, y1, x2, y2); } catch (e) { return true; }
    }
    if (NC.World && NC.World.lineBlocked) {
      try { return !NC.World.lineBlocked(x1, y1, x2, y2); } catch (e) { return true; }
    }
    return true;
  }
  function coins() {
    return (NC.Wallet && typeof NC.Wallet.coins === 'number') ? NC.Wallet.coins : 0;
  }
  function tagsOf(carOrSnap) {
    if (!carOrSnap) return [];
    if (Array.isArray(carOrSnap.tags)) return carOrSnap.tags.slice();
    return [];
  }
  function carSoldTag(detail) {
    if (!detail) return null;
    const lists = [tagsOf(detail.car), tagsOf(detail), tagsOf(detail.data)];
    for (let i = 0; i < lists.length; i++) {
      for (let j = 0; j < lists[i].length; j++) {
        const t = lists[i][j];
        if (t === 'm1' || t === 'm2' || t === 'm4') return t;
      }
    }
    // Fallback: live car reference still carries tags/kind.
    if (detail.car && detail.car.kind) {
      const byKind = { muscle: 'm1', oracle: 'm2', evidence: 'm4' };
      // Only trust kind when an expected mission car is active (avoids ambient cars).
      const expected = { 'm1': 'muscle', 'm2': 'oracle', 'm4': 'evidence' };
      for (const id in expected) if (expected[id] === detail.car.kind && Story._activeId === id) return id;
      void byKind;
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // NC.Story
  // --------------------------------------------------------------------------
  const Story = NC.Story = {
    enemies: [],
    particles: [],

    _inited: false,
    _listenersWired: false,
    _activeId: null,          // 'm1'..'m5' | 'final' | 'finalPending' | null
    _pendingNext: null,       // mission awaiting post-cutscene start
    _completed: {},
    _step: null,              // per-mission step enum (see startMission)
    _entered: false,          // player currently entered the mission car this attempt
    _heatGiven: {},           // id -> true once that mission's entry heat was applied
    _bankRobbed: false,       // M3
    _m5Triggered: false,
    _m5RewardGiven: false,
    _finalCallPlayed: false,
    _finalActivated: false,
    _betrayalTriggered: false,
    _bossResolved: false,
    _finished: false,
    _endingPending: false,
    _coinsToastShown: false,
    _spawnCooldown: 0,
    _arena: null,             // {x,y,r} leash for active enemies
    _enemySeq: 0,
    // Final showdown (6-star limited assault, no respawns)
    _finalAssaultActive: false,
    _finalAssaultArmed: false,
    _finalAssaultSpawnT: 0,
    _finalAssaultLocked: false,

    // Cutscene state
    _cut: null,               // {panels, idx, onDone, variant, chars, typeT, done}
    _cutEl: null,
    _cutEls: null,
    _lastAdvanceAt: 0,

    // -- lifecycle ------------------------------------------------------------
    init() {
      this._ensureDom();
      if (!this._inited) {
        this._inited = true;
        if (NC.Events && NC.Events.on) {
          NC.Events.on('car:sold', (d) => this._onCarSold(d));
          NC.Events.on('car:exploded', (d) => this._onCarExploded(d));
          NC.Events.on('bank:robbed', (d) => this._onBankRobbed(d));
        }
      }
    },

    reset() { this.startNewGame(); },

    startNewGame() {
      this.init();
      // Cancel any in-flight cutscene without running its callback.
      this._cancelCutscene();
      this._clearEnemies();
      this._completed = {};
      this._activeId = null;
      this._pendingNext = null;
      this._step = null;
      this._entered = false;
      this._heatGiven = {};
      this._bankRobbed = false;
      this._m5Triggered = false;
      this._m5RewardGiven = false;
      this._finalCallPlayed = false;
      this._finalActivated = false;
      this._betrayalTriggered = false;
      this._bossResolved = false;
      this._finished = false;
      this._endingPending = false;
      this._coinsToastShown = false;
      this._spawnCooldown = 0;
      this._arena = null;
      this._finalAssaultActive = false;
      this._finalAssaultArmed = false;
      this._finalAssaultSpawnT = 0;
      this._finalAssaultLocked = false;
      this._finalFailed = false;
      this._finalFailedKind = null;
      this.particles.length = 0;
      // Remove any stale tagged mission cars (no duplicates on restart).
      ['m1', 'm2', 'm4'].forEach((t) => this._removeByTag(t));
      try {
        const old = document.querySelector('#story-layer .vn-endcard');
        if (old) old.classList.remove('vn-endcard-show');
      } catch (e) { /* guarded */ }

      this._pendingNext = 'm1';
      this.playCutscene(SCRIPT.intro, {
        variant: 'cutscene', id: 'intro',
        onDone: () => { this._pendingNext = null; this._startMission('m1'); }
      });
    },

    onFinalShowdownFailed(kind) {
      // Final showdown death/bust = lose condition (no respawn). Clean up assault state.
      this._finalFailed = true;
      this._finalFailedKind = kind || 'wasted';
      this._endFinalAssault('final_failed');
      this._clearEnemies();
    },

    onRespawn() {
      this.init();
      if (this._cut) this._cancelCutscene();
      const id = this._activeId;
      // Final showdown failure should never respawn into the fight; main forces restart.
      if (id === 'final' && this._step === 'boss' && (this._finalFailed || this.isFinalShowdownActive())) {
        this._endFinalAssault('final_failed');
        this._clearEnemies();
        return;
      }
      // If we died during the final showdown, reset the police assault cleanly.
      if (id === 'final' && this._step === 'boss') {
        this._endFinalAssault('respawn');
      }
      if (id === 'm1' || id === 'm2' || id === 'm4') {
        // Keep the car if it still exists somewhere; re-enter to resume delivery.
        // heatGiven is preserved so re-entry does not re-heat the player.
        const car = this._findByTag(MISSIONS[id].tag);
        this._entered = !!(NC.Player && NC.Player.inCar && tagsOf(NC.Player.inCar).indexOf(MISSIONS[id].tag) >= 0);
        this._step = this._entered ? 'sell' : 'steal';
        if (!car) this._spawnMissionCar(id);
      } else if (id === 'm3') {
        // Bank/robbed state survives death: keep 'return' if already robbed.
        this._step = this._bankRobbed ? 'return' : 'rob';
      } else if (id === 'm5') {
        this._clearEnemies();
        this._m5Triggered = false;
        this._step = 'go';
        this._arena = null;
      } else if (id === 'final' && this._step === 'boss') {
        // Cutscene already played: rebuild the ambush immediately.
        this._clearEnemies();
        this._spawnBossFight();
      } else if (id === 'final') {
        this._step = 'lighthouse';
      }
      // finalPending / interstitials: nothing to rebuild.
    },

    // -- mission flow ---------------------------------------------------------
    _startMission(id) {
      const m = MISSIONS[id];
      if (!m) return;
      this._activeId = id;
      this._entered = false;
      this._stepCooldownGuardReset(id);
      if (id === 'm1' || id === 'm2' || id === 'm4') {
        this._step = 'steal';
        this._spawnMissionCar(id);
      } else if (id === 'm3') {
        this._bankRobbed = false;
        this._step = 'rob';
        this._removeByTag('m3');
      } else if (id === 'm5') {
        this._m5Triggered = false;
        this._step = 'go';
        this._arena = { x: 2070, y: 2038, r: 420 };
      } else if (id === 'final') {
        this._step = 'lighthouse';
        this._arena = { x: 2740, y: 2012, r: 420 };
      }
      emit('story:missionStart', { id: id, title: m.title, chapter: m.chapter });
      emit('story:step', { id: id, text: this.getObjective().text });
      banner(m.chapter, m.title, this.getObjective().text);
      sfx('mission');
      if (gameState() === 'cutscene') setGameState('playing');
    },
    _stepCooldownGuardReset(id) { void id; /* per-mission flags live on Story fields */ },

    _completeMission(id) {
      if (this._completed[id]) return false;
      this._completed[id] = true;
      const m = MISSIONS[id];
      emit('story:missionComplete', { id: id, title: m ? m.title : id });
      sfx('mission');
      if (this._activeId === id) this._activeId = null;
      return true;
    },

    _afterCarMission(nextId, panels, scriptId) {
      this._pendingNext = nextId;
      this.playCutscene(panels, {
        variant: 'cutscene', id: scriptId,
        onDone: () => { this._pendingNext = null; this._startMission(nextId); }
      });
    },

    _onCarSold(detail) {
      const tag = carSoldTag(detail);
      if (!tag || this._completed[tag]) return;
      if (this._activeId !== tag) return; // stale/duplicate sale
      if (tag === 'm1') {
        if (NC.Wallet && NC.Wallet.add) NC.Wallet.add(CFG.M1_BONUS || 80, 'mission_m1');
        this._completeMission('m1');
        this._afterCarMission('m2', SCRIPT.m1toM2, 'm1-m2');
      } else if (tag === 'm2') {
        this._completeMission('m2');
        this._afterCarMission('m3', SCRIPT.m2toM3, 'm2-m3');
      } else if (tag === 'm4') {
        this._completeMission('m4');
        this._afterCarMission('m5', SCRIPT.m4toM5, 'm4-m5');
      }
    },

    _onCarExploded(detail) {
      const car = detail && detail.car;
      const tags = tagsOf(car);
      const id = this._activeId;
      if (!id || !MISSIONS[id] || !MISSIONS[id].car) return;
      if (tags.indexOf(MISSIONS[id].tag) < 0) return;
      // Car gone: next update tick respawns it and resets the step to 'steal'.
      this._entered = false;
      this._step = 'steal';
      this._spawnCooldown = Math.min(this._spawnCooldown || 0, 0.4);
    },

    _onBankRobbed(detail) {
      if (!detail || detail.bankId !== 'firstMeridian') return;
      if (this._activeId !== 'm3' || this._bankRobbed || this._completed.m3) return;
      this._bankRobbed = true;
      this._step = 'return';
      try { if (NC.Police && NC.Police.addHeat) NC.Police.addHeat(1, 'First Meridian heist'); } catch (e) { /* guarded */ }
      emit('story:step', { id: 'm3', text: this.getObjective().text });
      toast("Vault cracked. Get back to Sal's — he'll cool the heat.", 'story');
    },

    _completeM3() {
      try { if (NC.Police && NC.Police.clear) NC.Police.clear('Sal cooled the heat'); } catch (e) { /* guarded */ }
      if (!this._completeMission('m3')) return;
      this._afterCarMission('m4', SCRIPT.m3toM4, 'm3-m4');
    },

    _completeM5() {
      if (!this._completeMission('m5')) return;
      if (!this._m5RewardGiven) {
        this._m5RewardGiven = true;
        if (NC.Wallet && NC.Wallet.add) NC.Wallet.add(CFG.M5_BONUS || 160, 'mission_m5');
      }
      this._activeId = 'finalPending';
      this._step = 'earn';
      this._arena = null;
      this._checkFinalUnlock(true);
    },

    _checkFinalUnlock(fromM5) {
      if (this._finished || this._finalActivated || this._finalCallPlayed) return false;
      if (!this._completed.m5) {
        if (coins() >= 1000 && !this._coinsToastShown) {
          this._coinsToastShown = true;
          banner('1,000 COINS', "Crane's loose ends first", 'Finish Pier 9 — then answer Crane at the lighthouse.');
          toast('1,000 coins reached — finish Crane\'s loose ends at Pier 9.', 'story');
        }
        return false;
      }
      if (coins() < 1000) return false;
      this._finalCallPlayed = true;
      this._pendingNext = 'final';
      this.playCutscene(SCRIPT.finalCall, {
        variant: 'cutscene', id: 'final-call',
        onDone: () => {
          this._pendingNext = null;
          this._finalActivated = true;
          this._activeId = 'final';
          this._step = 'lighthouse';
          this._arena = { x: 2740, y: 2012, r: 420 };
          emit('story:finalUnlocked', {});
          emit('story:missionStart', { id: 'final', title: MISSIONS.final.title, chapter: MISSIONS.final.chapter });
          banner(MISSIONS.final.chapter, MISSIONS.final.title, this.getObjective().text);
          sfx('mission');
        }
      });
      void fromM5;
      return true;
    },

    _triggerBetrayal() {
      if (this._betrayalTriggered) return;
      this._betrayalTriggered = true;
      this.playCutscene(SCRIPT.betrayal, {
        variant: 'cutscene', id: 'betrayal',
        onDone: () => {
          try { if (NC.Weather && NC.Weather.set) NC.Weather.set('storm'); } catch (e) { /* guarded */ }
          this._step = 'boss';
          this._arena = { x: 2740, y: 2012, r: 420 };
          this._spawnBossFight();
          emit('story:step', { id: 'final', text: this.getObjective().text });
          banner('FINAL SHOWDOWN', 'No Backup. No Respawns.', 'Survive the 6-star assault and take Crane down.');
          toast('Final showdown: eliminate Crane\'s last force. No respawns.', 'story');
          setMusic('finale');
        }
      });
    },

    _finishStory() {
      if (this._finished || this._endingPending) return;
      this._endingPending = true;
      this._clearEnemies();
      this._endFinalAssault('final_cleared');
      this._activeId = null;
      this._step = 'done';
      this.playCutscene(SCRIPT.ending, {
        variant: 'ending', id: 'ending',
        onDone: () => {
          try { if (NC.Weather && NC.Weather.set) NC.Weather.set('rain'); } catch (e) { /* guarded */ }
          sfx('mission');
          try {
            if (NC.Game && NC.Game.finishGame) {
              NC.Game.finishGame(); // emits story:finished and sets state=won
            } else {
              emit('story:finished', {});
              if (NC.Game) NC.Game.state = 'won';
            }
          } catch (e) {
            try { emit('story:finished', {}); } catch (e2) { /* guarded */ }
          }
          this._showEndCard();
        }
      });
    },

    // -- vehicles -------------------------------------------------------------
    _findByTag(tag) {
      try {
        if (NC.Vehicles && NC.Vehicles.findByTag) {
          const c = NC.Vehicles.findByTag(tag);
          if (c && !c.dead) return c;
          if (c && c.dead) return null;
          return c || null;
        }
      } catch (e) { /* guarded */ }
      try {
        if (NC.Vehicles && NC.Vehicles.getAll) {
          const all = NC.Vehicles.getAll() || [];
          for (let i = 0; i < all.length; i++) if (!all[i].dead && tagsOf(all[i]).indexOf(tag) >= 0) return all[i];
        } else if (NC.Vehicles && NC.Vehicles.list) {
          for (let i = 0; i < NC.Vehicles.list.length; i++) {
            const c = NC.Vehicles.list[i];
            if (c && !c.dead && tagsOf(c).indexOf(tag) >= 0) return c;
          }
        }
      } catch (e) { /* guarded */ }
      return null;
    },

    _removeByTag(tag) {
      try {
        if (NC.Vehicles && NC.Vehicles.removeByTag) { NC.Vehicles.removeByTag(tag); return; }
      } catch (e) { /* guarded */ }
      try {
        if (NC.Vehicles && NC.Vehicles.getAll && NC.Vehicles.remove) {
          const all = NC.Vehicles.getAll() || [];
          for (let i = all.length - 1; i >= 0; i--) if (tagsOf(all[i]).indexOf(tag) >= 0) NC.Vehicles.remove(all[i]);
        }
      } catch (e) { /* guarded */ }
    },

    _spawnMissionCar(id) {
      const m = MISSIONS[id];
      if (!m || !m.car) return null;
      // De-duplicate: remove extras, keep the first live tagged car.
      let existing = this._findByTag(m.tag);
      if (existing) {
        try {
          if (NC.Vehicles && NC.Vehicles.getAll && NC.Vehicles.remove) {
            const all = (NC.Vehicles.getAll() || []).filter((c) => c && tagsOf(c).indexOf(m.tag) >= 0);
            for (let i = 1; i < all.length; i++) NC.Vehicles.remove(all[i]);
          }
        } catch (e) { /* guarded */ }
        return existing;
      }
      if (!NC.Vehicles || !NC.Vehicles.spawn) return null;
      const spec = m.car;
      try {
        const car = NC.Vehicles.spawn({
          x: spec.x, y: spec.y, angle: spec.angle, kind: spec.kind,
          name: spec.name, value: spec.value,
          owner: 'mission', driver: null, tags: [m.tag],
          data: { mission: id }
        });
        return car || null;
      } catch (e) { return null; }
    },

    _ensureMissionCarEachTick(dt) {
      this._spawnCooldown -= dt;
      const id = this._activeId;
      if (!id || !MISSIONS[id] || !MISSIONS[id].car) return;
      if (this._completed[id]) return;
      if (this._findByTag(MISSIONS[id].tag)) return;
      if (this._spawnCooldown > 0) return;
      this._spawnCooldown = 0.5;
      this._entered = false;
      this._step = 'steal';
      this._spawnMissionCar(id);
    },

    // -- enemies --------------------------------------------------------------
    _makeEnemy(x, y, kind, hp, arena) {
      const p = resolve(x, y, 11);
      const pp = playerPos();
      const e = {
        x: p.x, y: p.y, spawnX: p.x, spawnY: p.y,
        angle: pp ? Math.atan2(pp.y - p.y, pp.x - p.x) : 0,
        hp: hp, maxHp: hp, alive: true,
        team: 'enemy', kind: kind,
        name: kind === 'boss' ? 'COMMISSIONER CRANE' : (kind === 'collector' ? "Crane's Collector" : 'Crane Enforcer'),
        speed: kind === 'boss' ? 100 : 72 + Math.random() * 44,
        shootT: 0.5 + Math.random() * 1.1,
        muzzleT: 0, hitT: 0, deadT: 0,
        strafeSeed: Math.random() * Math.PI * 2,
        arena: arena || this._arena || null,
        target: null
      };
      const target = {
        x: e.x, y: e.y, r: kind === 'boss' ? 16 : 13, team: 'enemy', alive: true, car: null,
        onHit: (dmg) => { this._damageEnemy(e, dmg); }
      };
      e.target = target;
      e.r = target.r;
      try { if (NC.Combat && NC.Combat.addTarget) NC.Combat.addTarget(target); } catch (err) { /* guarded */ }
      this.enemies.push(e);
      return e;
    },

    _removeEnemyTarget(e) {
      if (e && e.target) {
        e.target.alive = false;
        try { if (NC.Combat && NC.Combat.removeTarget) NC.Combat.removeTarget(e.target); } catch (err) { /* guarded */ }
      }
    },

    _clearEnemies() {
      for (let i = 0; i < this.enemies.length; i++) this._removeEnemyTarget(this.enemies[i]);
      this.enemies.length = 0;
    },

    _damageEnemy(e, dmg) {
      if (!e || !e.alive) return;
      const n = Math.max(0, Number(dmg) || 0);
      e.hp -= n;
      e.hitT = 0.12;
      sfx('hit');
      if (e.hp <= 0) {
        e.hp = 0;
        e.alive = false;
        e.deadT = 0;
        this._removeEnemyTarget(e);
        if (NC.Game && NC.Game.stats) NC.Game.stats.kills = (NC.Game.stats.kills || 0) + 1;
        this._burst(e.x, e.y, e.kind === 'boss' ? '#ef4444' : '#b3323c', e.kind === 'boss' ? 22 : 12);
        if (e.kind === 'boss') {
          emit('story:finalBossDown', { id: 'final' });
          banner('CRANE DOWN', 'Commissioner Silas Crane', 'The ledger falls with him');
        }
      }
    },

    _burst(x, y, color, count) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length > 140) break;
        const a = Math.random() * Math.PI * 2;
        const sp = 30 + Math.random() * 90;
        this.particles.push({
          x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.35 + Math.random() * 0.4, maxLife: 0.75, color: color, size: 2 + Math.random() * 2
        });
      }
    },

    _spawnM5Enemies() {
      this._clearEnemies();
      const arena = { x: 2070, y: 2038, r: 420 };
      this._arena = arena;
      const spots = [
        [1900, 1980], [2240, 1980], [1900, 2100], [2240, 2100], [2070, 1968], [2070, 2118]
      ];
      for (let i = 0; i < spots.length; i++) this._makeEnemy(spots[i][0], spots[i][1], 'collector', 55, arena);
      emit('story:step', { id: 'm5', text: this.getObjective().text });
    },

    _spawnBossFight() {
      this._clearEnemies();
      this._bossResolved = false;
      const arena = { x: 2740, y: 2012, r: 420 };
      this._arena = arena;
      try { if (NC.Weather && NC.Weather.set) NC.Weather.set('storm'); } catch (e) { /* guarded */ }
      // Final showdown: Crane + 2 enforcers (story) PLUS a limited 6-star police
      // assault (cops / cars / tank / heli). No respawns; survive & clear to win.
      // Moderately hard, winnable with good weapons + armor.
      this._makeEnemy(2805, 2035, 'boss', 140, arena);
      const spots = [[2645, 1945], [2655, 2085], [2825, 2115]];
      for (let i = 0; i < spots.length; i++) this._makeEnemy(spots[i][0], spots[i][1], 'enforcer', 55, arena);
      this._startFinalAssault();
      setMusic('finale');
    },

    _aliveEnemies() {
      let n = 0;
      for (let i = 0; i < this.enemies.length; i++) if (this.enemies[i].alive) n++;
      return n;
    },

    _updateEnemies(dt) {
      const pp = playerPos();
      const playerAlive = !NC.Player || NC.Player.alive !== false;
      // Particles always tick (they are cosmetic) but enemy AI only while playing.
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) { this.particles.splice(i, 1); continue; }
        pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        pt.vx *= Math.exp(-3 * dt); pt.vy *= Math.exp(-3 * dt);
      }
      if (!isPlaying() || !pp) return;

      const now = (NC.Game && typeof NC.Game.time === 'number') ? NC.Game.time : 0;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.target) { e.target.x = e.x; e.target.y = e.y; }
        if (e.muzzleT > 0) e.muzzleT -= dt;
        if (e.hitT > 0) e.hitT -= dt;
        if (!e.alive) { e.deadT += dt; continue; }

        const dx = pp.x - e.x, dy = pp.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const angTo = Math.atan2(dy, dx);
        e.angle = angTo;

        // Movement: close beyond 240, back off below 140, strafe inside the band.
        const far = e.kind === 'boss' ? 225 : 240;
        const near = e.kind === 'boss' ? 150 : 140;
        let mx = 0, my = 0;
        if (playerAlive) {
          if (d > far) { mx = dx / d; my = dy / d; }
          else if (d < near) { mx = -dx / d; my = -dy / d; }
          else {
            const s = Math.sin(now * 0.9 + e.strafeSeed) >= 0 ? 1 : -1;
            mx = (-dy / d) * s * 0.45; my = (dx / d) * s * 0.45;
          }
        }
        // Leash: never stray beyond the arena radius from its center.
        const arena = e.arena || this._arena;
        if (arena) {
          const adx = e.x - arena.x, ady = e.y - arena.y;
          const ad = Math.hypot(adx, ady);
          if (ad > arena.r) { mx += -(adx / (ad || 1)) * 1.2; my += -(ady / (ad || 1)) * 1.2; }
        }
        const ml = Math.hypot(mx, my);
        if (ml > 0.001 && playerAlive) {
          const sp = e.speed * clamp(ml, 0, 1);
          const nx = e.x + (mx / ml) * sp * dt * (ml > 1 ? 1 / ml : 1) * (ml > 1 ? ml : 1) / (ml > 1 ? ml : 1) * (ml > 1 ? 1 : ml);
          // Simpler equivalent (kept bounded): apply velocity directly.
          void nx;
          const vx = (mx / ml) * e.speed * Math.min(ml, 1) * (ml > 1 ? 1 : 1);
          const vy = (my / ml) * e.speed * Math.min(ml, 1) * (ml > 1 ? 1 : 1);
          const r = resolve(e.x + vx * dt, e.y + vy * dt, 11);
          e.x = r.x; e.y = r.y;
        }

        // Separation (tiny nudge so goons don't stack).
        for (let j = 0; j < this.enemies.length; j++) {
          if (j === i) continue;
          const o = this.enemies[j];
          if (!o.alive) continue;
          const sx = e.x - o.x, sy = e.y - o.y;
          const sd = Math.hypot(sx, sy);
          if (sd > 0.01 && sd < 30) {
            const push = (30 - sd) * 0.25;
            const r = resolve(e.x + (sx / sd) * push, e.y + (sy / sd) * push, 11);
            e.x = r.x; e.y = r.y;
          }
        }

        // Shooting.
        e.shootT -= dt;
        if (playerAlive && d <= 350 && e.shootT <= 0) {
          if (hasLOS(e.x, e.y, pp.x, pp.y)) {
            const spread = (Math.random() - 0.5) * (e.kind === 'boss' ? 0.07 : 0.12);
            const a = angTo + spread;
            const gx = e.x + Math.cos(angTo) * 18, gy = e.y + Math.sin(angTo) * 18;
            try {
              if (NC.Combat && NC.Combat.addBullet) {
                NC.Combat.addBullet({
                  x: gx, y: gy, vx: Math.cos(a) * 600, vy: Math.sin(a) * 600,
                  damage: e.kind === 'boss' ? 8 : 6, team: 'enemy', owner: 'story',
                  color: e.kind === 'boss' ? '#ff5a3c' : '#ff8a5c', life: 1.4, radius: 3
                });
              }
            } catch (err) { /* guarded */ }
            e.muzzleT = 0.07;
            sfx('shot_enemy');
            this._burst(gx, gy, '#ffb347', 2);
            e.shootT = e.kind === 'boss' ? 0.7 + Math.random() * 0.3 : 0.9 + Math.random() * 0.6;
          } else {
            e.shootT = 0.25;
          }
        }
        if (e.target) { e.target.x = e.x; e.target.y = e.y; }
      }
    },

    // -- final showdown (limited 6-star police assault, no respawns) ----------
    _startFinalAssault() {
      this._finalAssaultActive = true;
      this._finalAssaultArmed = false;
      this._finalAssaultSpawnT = 0;
      this._finalAssaultLocked = false;
      try {
        const P = NC.Police;
        if (!P) { this._finalAssaultActive = false; this._finalAssaultArmed = true; return; }
        // Defensive flags (police.js may ignore unknown properties, but set them).
        P.finalAssault = true;
        P.noRespawn = true;
        if (typeof P.clear === 'function') P.clear('final_assault');
        // 6-star pressure; we'll freeze spawning once a limited set is present.
        if (typeof P.setWanted === 'function') P.setWanted(6);
        else if (typeof P.addHeat === 'function') P.addHeat(6, 'Final assault');
        P.hidden = false; P.hiddenT = 0; P.decay = 0; P.bustT = 0;
        P.spawnT = 0; // allow the system to build the initial limited wave quickly
      } catch (e) {
        // If police integration fails, don't block the story ending.
        this._finalAssaultActive = false;
        this._finalAssaultArmed = true;
      }
    },

    _endFinalAssault(reason) {
      this._finalAssaultActive = false;
      this._finalAssaultArmed = false;
      this._finalAssaultSpawnT = 0;
      this._finalAssaultLocked = false;
      this._finalFailed = false;
      this._finalFailedKind = null;
      try {
        const P = NC.Police;
        if (!P) return;
        P.finalAssault = false;
        P.noRespawn = false;
        if (typeof P.clear === 'function') P.clear(reason || 'final_assault_end');
        else if (typeof P.setWanted === 'function') P.setWanted(0);
      } catch (e) { /* guarded */ }
    },

    _finalAssaultUnits() {
      const P = NC.Police;
      if (!P) return { cops: 0, cars: 0, heli: 0, total: 0 };
      let cops = 0, cars = 0, heli = 0;
      try {
        if (Array.isArray(P.cops)) cops = P.cops.filter((c) => c && c.alive !== false).length;
        if (Array.isArray(P.carUnits)) cars = P.carUnits.filter((u) => u && u.car && !u.car.dead).length;
        if (P.heli && P.heli.alive !== false) heli = 1;
      } catch (e) { /* guarded */ }
      return { cops: cops, cars: cars, heli: heli, total: cops + cars + heli };
    },

    _tickFinalAssault(dt) {
      if (!this._finalAssaultActive) return;
      const P = NC.Police;
      if (!P) return;
      try {
        // Keep pressure maxed but prevent evasion/decay from ending the fight.
        P.finalAssault = true;
        P.noRespawn = true;
        P.heat = 6;
        P.hidden = false; P.hiddenT = 0; P.decay = 0;
      } catch (e) { /* guarded */ }

      const u = this._finalAssaultUnits();
      // Moderate, winnable force: 4 foot cops, 2 vehicles (incl. tank if present), 1 heli.
      const desired = { cops: 4, cars: 2, heli: 1, total: 7 };
      // Let Police.js spawn the initial wave naturally for a short window, then lock.
      if (!this._finalAssaultArmed) {
        this._finalAssaultSpawnT += dt;
        const minSpawnWindow = this._finalAssaultSpawnT > 2.5; // give the system time to spawn something
        const ready = (u.cops >= desired.cops && u.cars >= 1 && u.heli >= 1) || this._finalAssaultSpawnT > 8 || (minSpawnWindow && u.total === 0);
        // If over the desired count, prune extras defensively (no respawn after lock).
        if (u.cops > desired.cops && Array.isArray(P.cops)) {
          const extras = P.cops.filter((c) => c && c.alive !== false).slice(desired.cops);
          for (let i = 0; i < extras.length; i++) { try { if (extras[i].onHit) extras[i].onHit(9999); extras[i].alive = false; } catch (e) { /* guarded */ } }
        }
        if (u.cars > desired.cars && Array.isArray(P.carUnits)) {
          // Prefer keeping one tank (if any) and one other car for pressure.
          const alive = P.carUnits.filter((x) => x && x.car && !x.car.dead);
          const tanks = alive.filter((x) => x.isTank);
          const others = alive.filter((x) => !x.isTank);
          const keep = [];
          if (tanks[0]) keep.push(tanks[0]);
          for (let i = 0; i < others.length && keep.length < desired.cars; i++) keep.push(others[i]);
          for (let i = 0; i < alive.length; i++) {
            if (keep.indexOf(alive[i]) >= 0) continue;
            try { if (alive[i].car && alive[i].car.damage) alive[i].car.damage(9999); } catch (e) { /* guarded */ }
          }
        }
        if (ready) {
          this._finalAssaultArmed = true;
          this._finalAssaultLocked = true;
        }
      }
      // Lock spawns once the limited wave is established.
      if (this._finalAssaultLocked) {
        try { P.spawnT = 99999; P.noRespawn = true; P.spawnDisabled = true; P.finalAssault = true; } catch (e) { /* guarded */ }
      }
    },

    // -- per-frame update -----------------------------------------------------
    update(dt) {
      dt = Math.max(0, Math.min(Number(dt) || 0, 0.1));
      // Cutscene timers + input run in every state main routes here.
      if (this._cut) {
        this._updateCutscene(dt);
        this._pollCutsceneInput();
        this._updateParticlesOnly(dt);
        return;
      }
      if (!isPlaying()) return;
      this._updateParticlesOnly(dt);

      const pp = playerPos();
      // Enemy AI / completion bookkeeping.
      this._updateEnemies(dt);
      if (this._activeId === 'm5' && this._step === 'fight' && this._m5Triggered && this._aliveEnemies() === 0 && this.enemies.length > 0) {
        this._completeM5();
        return;
      }
      if (this._activeId === 'final' && this._step === 'boss' && !this._bossResolved) {
        this._tickFinalAssault(dt);
        const enemiesDone = this.enemies.length > 0 && this._aliveEnemies() === 0;
        const assault = this._finalAssaultUnits();
        const assaultDone = !this._finalAssaultActive || (this._finalAssaultArmed && assault.total === 0);
        if (enemiesDone && assaultDone) {
          this._bossResolved = true;
          this._endFinalAssault('final_cleared');
          this._finishStory();
          return;
        }
      }
      if (!pp) return;

      this._ensureMissionCarEachTick(dt);

      const id = this._activeId;
      const pCar = (NC.Player && NC.Player.inCar) || null;

      // Entered-a-mission-car detection (M1/M2/M4), with one-time entry heat.
      if ((id === 'm1' || id === 'm2' || id === 'm4') && pCar) {
        const tag = MISSIONS[id].tag;
        if (tagsOf(pCar).indexOf(tag) >= 0 && !this._entered) {
          this._entered = true;
          this._step = 'sell';
          if (!this._heatGiven[id]) {
            this._heatGiven[id] = true;
            try {
              if (NC.Police && NC.Police.addHeat) {
                if (id === 'm2') NC.Police.addHeat(2, 'Silent alarm — Oracle stolen');
                else if (id === 'm4') NC.Police.addHeat(2, 'Evidence van stolen');
              }
            } catch (e) { /* guarded */ }
          }
          emit('story:step', { id: id, text: this.getObjective().text });
        }
      }

      // M3: return to Sal's drop radius (110) on foot or by car.
      if (id === 'm3' && this._step === 'return') {
        if (dist(pp.x, pp.y, SAL.x, SAL.y) <= 110) { this._completeM3(); return; }
      }

      // M5: walking/driving into the yard triggers the collectors.
      if (id === 'm5' && this._step === 'go') {
        const mk = MISSIONS.m5.marker;
        if (dist(pp.x, pp.y, mk.x, mk.y) <= mk.r) {
          this._m5Triggered = true;
          this._step = 'fight';
          this._spawnM5Enemies();
          banner(MISSIONS.m5.chapter, MISSIONS.m5.title, "Crane's Collectors — eliminate all 6");
          return;
        }
      }

      // Final: reaching Lighthouse Point starts the betrayal.
      if (id === 'final' && this._step === 'lighthouse') {
        const mk = MISSIONS.final.marker;
        if (dist(pp.x, pp.y, mk.x, mk.y) <= mk.r) { this._triggerBetrayal(); return; }
      }

      // 1,000-coin detection (also fires right after M5 via _completeM5).
      if (this._activeId === 'finalPending' || (this._completed.m5 && !this._finalActivated)) {
        this._checkFinalUnlock(false);
      } else if (!this._completed.m5 && coins() >= 1000 && !this._finalActivated) {
        this._checkFinalUnlock(false);
      }
    },

    _updateParticlesOnly(dt) {
      // _updateEnemies already ticks particles while playing; during cutscenes
      // just decay them here so muzzle sparks never freeze on screen.
      if (this._cut) {
        for (let i = this.particles.length - 1; i >= 0; i--) {
          const pt = this.particles[i];
          pt.life -= dt;
          if (pt.life <= 0) { this.particles.splice(i, 1); continue; }
          pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        }
      }
    },

    // -- objectives / markers -------------------------------------------------
    getChapter() {
      const id = this._activeId && this._activeId !== 'finalPending' ? this._activeId : (this._pendingNext || (this._completed.m5 ? 'final' : null));
      if (id && MISSIONS[id]) return MISSIONS[id].chapter;
      if (this._finished || this._endingPending) return 'CHAPTER 6';
      if (this._completed.m5) return 'CHAPTER 6';
      // Before M1 starts (intro) we are in Chapter 1.
      return 'CHAPTER 1';
    },

    isMissionActive(id) {
      if (!id) return false;
      if (id === 'final') return this._activeId === 'final';
      return this._activeId === id;
    },

    hasCompleted(id) { return !!this._completed[id]; },

    getActiveMission() {
      if (this._activeId === 'finalPending') return 'final';
      return this._activeId || null;
    },

    isFinalShowdownActive() {
      // Final boss fight / showdown phase (Crane + assault). Used to force game-over on death.
      return !this._finalFailed && this._activeId === 'final' && this._step === 'boss' && !this._bossResolved && !this._finished;
    },

    getMood() {
      if ((this._cut && this._cut.variant === 'ending') || this._endingPending) return 'ending';
      if (this._activeId === 'final' || this._finalActivated) return 'finale';
      return 'normal';
    },

    getCutsceneVariant() {
      if (this._cut && this._cut.variant) return this._cut.variant;
      if (this._endingPending) return 'ending';
      return 'cutscene';
    },

    getObjective() {
      const id = this._activeId;
      const pending = this._pendingNext;
      const eff = MISSIONS[id] || (pending ? MISSIONS[pending] : null) || MISSIONS.m1;
      let title = eff.title;
      let chapter = eff.chapter;
      let text = '';
      let progress = null;

      if (this._finished || this._endingPending) {
        chapter = 'CHAPTER 6'; title = 'The Last Payment';
        text = 'Case closed. Crane\'s ledger is public — the city can finally see.';
        return { chapter: chapter, title: title, text: text, progress: null };
      }

      if (id === 'm1') {
        text = this._entered ? "Deliver the Sabre to Sal's Scrapyard and sell it — drive into the yard and press E."
          : 'Steal the Sabre on Merchant Row — get in and drive west to Sal\'s.';
      } else if (id === 'm2') {
        text = this._entered ? "The silent alarm is out — drive the Oracle to Sal's Scrapyard and sell it."
          : "Take the Mark's Oracle from the Vesper Grand forecourt.";
      } else if (id === 'm3') {
        text = this._bankRobbed ? "Get back to Sal's Scrapyard — Sal will cool the heat."
          : 'Crack the First Meridian vault on foot — hold E at the marker.';
      } else if (id === 'm4') {
        text = this._entered ? "Drive the evidence van to Sal's Scrapyard and sell it. Every cop knows that van."
          : 'Jack the evidence van from the VCPD forecourt.';
      } else if (id === 'm5') {
        if (this._step === 'fight') {
          const killed = 6 - this._aliveEnemies();
          text = "Eliminate Crane's Collectors at Pier 9 (" + killed + "/6).";
          progress = { cur: killed, total: 6 };
        } else {
          text = "Reach the Pier 9 yard. Crane's collectors are counting his money — and waiting.";
        }
      } else if (id === 'finalPending') {
        const c = coins();
        const need = Math.max(0, 1000 - c);
        text = need > 0 ? ('Earn ' + need + ' more coins to reach 1,000 (' + c + '/1,000) — side banks and car sales pay well.')
          : '1,000 coins reached. Answer Crane.';
        progress = { cur: Math.min(c, 1000), total: 1000 };
      } else if (id === 'final') {
        if (this._step === 'boss') {
          const totalEnemies = this.enemies.length || 0;
          const killedEnemies = totalEnemies - this._aliveEnemies();
          const a = this._finalAssaultUnits();
          const left = (totalEnemies - killedEnemies) + a.total;
          text = 'FINAL SHOWDOWN (no respawns): survive and eliminate every unit. Crane crew ' + killedEnemies + '/' + totalEnemies +
            ' · cops ' + a.cops + ' · vehicles ' + a.cars + ' · heli ' + a.heli + ' · ' + left + ' left.';
          progress = { cur: killedEnemies, total: totalEnemies || 1 };
        } else {
          text = 'Bring 1,000 coins to St. Jude Lighthouse. Meet Crane at Lighthouse Point.';
        }
      } else if (pending === 'm1') {
        text = 'Steal the Sabre on Merchant Row — get in and drive west to Sal\'s.';
      } else if (pending === 'm2' || pending === 'm3' || pending === 'm4' || pending === 'm5' || pending === 'final') {
        text = MISSIONS[pending].title + ' — follow the marker.';
        if (pending === 'final') { title = MISSIONS.final.title; text = 'Bring 1,000 coins to St. Jude Lighthouse. Meet Crane at Lighthouse Point.'; }
      } else if (this._completed.m5) {
        const c = coins();
        text = 'Earn ' + Math.max(0, 1000 - c) + ' more coins to reach 1,000 (' + c + '/1,000).';
        progress = { cur: Math.min(c, 1000), total: 1000 };
        title = 'The Last Payment'; chapter = 'CHAPTER 6';
      } else {
        // Intro / prestart fallback.
        title = 'Rain on Asphalt'; chapter = 'CHAPTER 1';
        text = 'Steal the Sabre on Merchant Row — get in and drive west to Sal\'s.';
      }
      return { chapter: chapter, title: title, text: text, progress: progress };
    },

    getMarker() {
      const id = this._activeId;
      const pending = this._pendingNext;
      const sal = (label, r) => ({ x: SAL.x, y: SAL.y, r: r || 95, label: label, type: 'objective' });

      if (id === 'm1') {
        if (!this._entered) {
          const c = this._findByTag('m1');
          if (c) return { x: c.x, y: c.y, r: 46, label: 'Sabre', type: 'objective' };
          return { x: MISSIONS.m1.car.x, y: MISSIONS.m1.car.y, r: 46, label: 'Sabre', type: 'objective' };
        }
        return sal("Sal's Scrapyard", 95);
      }
      if (id === 'm2') {
        if (!this._entered) {
          const c = this._findByTag('m2');
          if (c) return { x: c.x, y: c.y, r: 52, label: 'Oracle', type: 'objective' };
          return { x: MISSIONS.m2.car.x, y: MISSIONS.m2.car.y, r: 52, label: 'Oracle', type: 'objective' };
        }
        return sal("Sal's Scrapyard", 95);
      }
      if (id === 'm3') {
        if (!this._bankRobbed) return { x: MISSIONS.m3.bankMarker.x, y: MISSIONS.m3.bankMarker.y, r: MISSIONS.m3.bankMarker.r, label: 'First Meridian Bank', type: 'objective' };
        return sal("Sal's Scrapyard", 110);
      }
      if (id === 'm4') {
        if (!this._entered) {
          const c = this._findByTag('m4');
          if (c) return { x: c.x, y: c.y, r: 56, label: 'Evidence Van', type: 'objective' };
          return { x: MISSIONS.m4.car.x, y: MISSIONS.m4.car.y, r: 56, label: 'Evidence Van', type: 'objective' };
        }
        return sal("Sal's Scrapyard", 95);
      }
      if (id === 'm5') {
        const mk = MISSIONS.m5.marker;
        return { x: mk.x, y: mk.y, r: mk.r, label: 'Pier 9', type: 'objective' };
      }
      if (id === 'finalPending') return null; // earn coins anywhere; no fixed destination
      if (id === 'final') {
        if (this._step === 'boss') return null; // marker hidden once the ambush starts
        const mk = MISSIONS.final.marker;
        return { x: mk.x, y: mk.y, r: mk.r, label: 'St. Jude Lighthouse', type: 'objective' };
      }
      if (pending === 'm1') return { x: MISSIONS.m1.car.x, y: MISSIONS.m1.car.y, r: 46, label: 'Sabre', type: 'objective' };
      if (pending === 'm2') { const c = this._findByTag('m2'); return c ? { x: c.x, y: c.y, r: 52, label: 'Oracle', type: 'objective' } : { x: MISSIONS.m2.car.x, y: MISSIONS.m2.car.y, r: 52, label: 'Oracle', type: 'objective' }; }
      if (pending === 'm3') return { x: MISSIONS.m3.bankMarker.x, y: MISSIONS.m3.bankMarker.y, r: 52, label: 'First Meridian Bank', type: 'objective' };
      if (pending === 'm4') { const c = this._findByTag('m4'); return c ? { x: c.x, y: c.y, r: 56, label: 'Evidence Van', type: 'objective' } : { x: MISSIONS.m4.car.x, y: MISSIONS.m4.car.y, r: 56, label: 'Evidence Van', type: 'objective' }; }
      if (pending === 'm5') { const mk = MISSIONS.m5.marker; return { x: mk.x, y: mk.y, r: mk.r, label: 'Pier 9', type: 'objective' }; }
      if (pending === 'final') { const mk = MISSIONS.final.marker; return { x: mk.x, y: mk.y, r: mk.r, label: 'St. Jude Lighthouse', type: 'objective' }; }
      if (this._finished || this._endingPending) return null;
      return { x: MISSIONS.m1.car.x, y: MISSIONS.m1.car.y, r: 46, label: 'Sabre', type: 'objective' };
    },

    _showEndCard() {
      try {
        this._ensureDom();
        const layer = document.getElementById('story-layer');
        if (!layer) return;
        let card = layer.querySelector('.vn-endcard');
        if (!card) {
          card = document.createElement('div');
          card.className = 'vn-endcard';
          card.innerHTML = '' +
            '<div class="vn-endcard-inner">' +
              '<div class="vn-endcard-kicker">VESPER NOIR: 1000</div>' +
              '<div class="vn-endcard-title">THE END</div>' +
              '<div class="vn-endcard-sub">Crane is gone. Theo\'s name is clean. Vesper finally breathes.</div>' +
              '<div class="vn-endcard-actions">' +
                '<button type="button" class="vn-endcard-btn vn-endcard-freeroam" data-action="freeroam">Free Roam</button>' +
                '<button type="button" class="vn-endcard-btn" data-action="replay">Replay</button>' +
                '<button type="button" class="vn-endcard-btn vn-endcard-btn-ghost" data-action="close">Close Tab</button>' +
              '</div>' +
              '<div class="vn-endcard-note">"Close Tab" may be blocked by your browser — you can also close it manually.</div>' +
            '</div>';
          layer.appendChild(card);
          card.addEventListener('click', (ev) => {
            const btn = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
            if (!btn) return;
            const action = btn.getAttribute('data-action');
            if (action === 'freeroam') {
              try {
                card.classList.remove('vn-endcard-show');
                card.style.display = 'none';
              } catch (e) { /* guarded */ }
              try {
                if (NC.Game && typeof NC.Game.enterFreeRoam === 'function') { NC.Game.enterFreeRoam(); return; }
              } catch (e) { /* guarded */ }
              return;
            }
            if (action === 'replay') {
              try {
                if (NC.Game && typeof NC.Game.restart === 'function') { NC.Game.restart(); return; }
              } catch (e) { /* fallback */ }
              try { location.reload(); } catch (e) { /* guarded */ }
            } else if (action === 'close') {
              try { window.close(); } catch (e) { /* guarded */ }
              // If browser blocks close, show a tiny hint.
              try {
                const note = card.querySelector('.vn-endcard-note');
                if (note) note.textContent = 'Browser blocked window.close(). You can safely close this tab now.';
              } catch (e) { /* guarded */ }
            }
          });
        }
        card.classList.add('vn-endcard-show');
        card.style.display = '';
      } catch (e) { /* guarded */ }
    },

    // -- drawing --------------------------------------------------------------
    _camX(cam) { const c = cam || NC.Camera || {}; return (c.x || 0) + (c.ox || 0); },
    _camY(cam) { const c = cam || NC.Camera || {}; return (c.y || 0) + (c.oy || 0); },

    drawGround(ctx, cam, t) {
      if (!ctx) return;
      const mk = this.getMarker();
      if (!mk) return;
      const cx = this._camX(cam), cy = this._camY(cam);
      // Cull cheaply against the 1280x720 view.
      if (mk.x < cx - 220 || mk.x > cx + 1280 + 220 || mk.y < cy - 220 || mk.y > cy + 720 + 220) return;
      const pulse = 0.5 + 0.5 * Math.sin((t || 0) * 3.2);
      ctx.save();
      // World transform is already applied by main draw loop.

      // Soft pillar of light above the marker.
      const grd = ctx.createLinearGradient(0, mk.y - 130, 0, mk.y);
      grd.addColorStop(0, 'rgba(242,178,75,0)');
      grd.addColorStop(1, 'rgba(242,178,75,' + (0.10 + pulse * 0.08).toFixed(3) + ')');
      ctx.fillStyle = grd;
      ctx.fillRect(mk.x - 11, mk.y - 130, 22, 130);

      // Ground ring (dashed, gently pulsing).
      ctx.beginPath();
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -(t || 0) * 24;
      ctx.strokeStyle = 'rgba(242,178,75,0.85)';
      ctx.lineWidth = 2.5;
      ctx.arc(mk.x, mk.y, mk.r * (0.72 + pulse * 0.04), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,209,102,' + (0.35 + pulse * 0.3).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(mk.x, mk.y, mk.r, 0, Math.PI * 2); ctx.stroke();

      // Rotating amber diamond at the center.
      const s = 10 + pulse * 3;
      ctx.save();
      ctx.translate(mk.x, mk.y);
      ctx.rotate(((t || 0) * 0.9) % (Math.PI * 2));
      ctx.fillStyle = '#f2b24b';
      ctx.strokeStyle = 'rgba(255,230,170,0.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -s); ctx.lineTo(s, 0); ctx.lineTo(0, s); ctx.lineTo(-s, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(mk.x, mk.y, 2.5, 0, Math.PI * 2); ctx.fill();

      // Label.
      if (mk.label) {
        ctx.font = '600 12px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 5;
        ctx.fillStyle = '#ffe9bd';
        ctx.fillText(String(mk.label).toUpperCase(), mk.x, mk.y - mk.r - 14 - pulse * 2);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    },

    draw(ctx, cam, t) {
      if (!ctx) return;
      const cx = this._camX(cam), cy = this._camY(cam);
      ctx.save();
      // World transform is already applied by main draw loop.
      const time = t || 0;

      // Particles under bodies.
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        const a = clamp(pt.life / (pt.maxLife || 0.75), 0, 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = pt.color;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.x < cx - 90 || e.x > cx + 1370 || e.y < cy - 90 || e.y > cy + 810) continue;
        const boss = e.kind === 'boss';
        const scale = boss ? 1.45 : 1;
        const bob = e.alive ? Math.sin(time * 7 + e.strafeSeed) * 1.2 : 0;

        ctx.save();
        ctx.translate(e.x, e.y);
        if (!e.alive) ctx.rotate(e.angle + Math.PI / 2);
        else ctx.rotate(e.angle);

        // Shadow.
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.ellipse(2, 3, 13 * scale, 9 * scale, 0, 0, Math.PI * 2); ctx.fill();

        if (!e.alive) {
          // Fallen body: dark coat sprawled, ties loose.
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = boss ? '#14161f' : '#1b1e28';
          ctx.beginPath(); ctx.ellipse(0, 0, 16 * scale, 9 * scale, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = boss ? '#d8cbb8' : '#c9b8a3';
          ctx.beginPath(); ctx.arc(15 * scale, 0, 5 * scale, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        } else {
          ctx.translate(0, bob * 0.3);
          // Trench coat body (top-down shoulders).
          ctx.fillStyle = boss ? '#10121c' : (e.hitT > 0 ? '#4a2430' : '#20242f');
          ctx.beginPath(); ctx.ellipse(0, 0, 13 * scale, 10 * scale, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = boss ? '#1d2130' : '#2b303d';
          ctx.beginPath(); ctx.ellipse(-2 * scale, 0, 8 * scale, 6.5 * scale, 0, 0, Math.PI * 2); ctx.fill();
          // Red tie / scarf pointing forward.
          ctx.strokeStyle = boss ? '#ef4444' : '#b3323c';
          ctx.lineWidth = 2.4 * scale;
          ctx.beginPath(); ctx.moveTo(2 * scale, 0); ctx.lineTo(11 * scale, 0); ctx.stroke();
          // Gun arm.
          ctx.strokeStyle = '#15181f';
          ctx.lineWidth = 3.4 * scale;
          ctx.beginPath(); ctx.moveTo(5 * scale, 6 * scale); ctx.lineTo(15 * scale, 6 * scale); ctx.stroke();
          ctx.strokeStyle = '#3a3f48';
          ctx.lineWidth = 2 * scale;
          ctx.beginPath(); ctx.moveTo(14 * scale, 6 * scale); ctx.lineTo(20 * scale, 6 * scale); ctx.stroke();
          // Head.
          ctx.fillStyle = boss ? '#e6d9c4' : '#cdb69c';
          ctx.beginPath(); ctx.arc(2 * scale, 0, 5.2 * scale, 0, Math.PI * 2); ctx.fill();
          // Hat brim (collectors/enforcers noir fedora hint).
          if (!boss) {
            ctx.fillStyle = '#14161d';
            ctx.beginPath(); ctx.ellipse(1 * scale, 0, 6 * scale, 4.4 * scale, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#cdb69c';
            ctx.beginPath(); ctx.arc(3 * scale, 0, 3 * scale, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.fillStyle = '#0b0d13';
            ctx.beginPath(); ctx.arc(-1 * scale, 0, 4 * scale, 0, Math.PI * 2); ctx.fill();
          }
          // Muzzle flash.
          if (e.muzzleT > 0) {
            const fx = 21 * scale, fy = 6 * scale;
            ctx.fillStyle = '#ffd166';
            ctx.beginPath();
            ctx.moveTo(fx + 8, fy); ctx.lineTo(fx, fy - 4); ctx.lineTo(fx + 2, fy); ctx.lineTo(fx, fy + 4);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = 'rgba(255,150,60,0.75)';
            ctx.beginPath(); ctx.arc(fx + 3, fy, 5, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();

        // Health bar + (boss) name, drawn upright.
        if (e.alive && e.hp < e.maxHp) {
          const w = boss ? 52 : 32;
          const h = boss ? 6 : 4;
          const bx = e.x - w / 2, by = e.y - (boss ? 30 : 22);
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
          const frac = clamp(e.hp / e.maxHp, 0, 1);
          ctx.fillStyle = frac > 0.4 ? '#b3323c' : '#ef4444';
          // bg track first in dark red, then fill
          ctx.fillStyle = '#3a1620';
          ctx.fillRect(bx, by, w, h);
          ctx.fillStyle = boss ? '#ef4444' : '#e05252';
          ctx.fillRect(bx, by, w * frac, h);
          if (boss) {
            ctx.font = '700 10px Georgia, "Times New Roman", serif';
            ctx.textAlign = 'center';
            ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4;
            ctx.fillStyle = '#f5d7d7';
            ctx.fillText('COMMISSIONER CRANE', e.x, by - 6);
            ctx.shadowBlur = 0;
          }
        } else if (boss && e.alive) {
          ctx.font = '700 10px Georgia, "Times New Roman", serif';
          ctx.textAlign = 'center';
          ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4;
          ctx.fillStyle = '#f5d7d7';
          ctx.fillText('COMMISSIONER CRANE', e.x, e.y - 30);
          ctx.shadowBlur = 0;
        }
      }
      ctx.restore();
    },

    // -- cutscenes ------------------------------------------------------------
    playCutscene(panels, opts) {
      opts = opts || {};
      if (!panels || !panels.length) {
        if (opts.onDone) opts.onDone();
        return null;
      }
      this.init();
      // Replace any current cutscene silently (its callback is NOT run).
      if (this._cut) this._teardownCutsceneDom();
      this._cut = {
        panels: panels.slice(), idx: 0,
        onDone: typeof opts.onDone === 'function' ? opts.onDone : null,
        variant: opts.variant || 'cutscene', id: opts.id || 'cutscene',
        chars: 0, typeT: 0, done: false
      };
      this._ensureDom();
      this._showCutsceneDom();
      this._renderPanel();
      setGameState('cutscene');
      setMusic(this._cut.variant === 'ending' ? 'ending' : 'cutscene');
      return this._cut;
    },

    _ensureDom() {
      if (this._cutEl && document.body.contains(this._cutEl)) return;
      let layer = document.getElementById('story-layer');
      if (!layer) {
        layer = document.createElement('div');
        layer.id = 'story-layer';
        const shell = document.getElementById('game-shell') || document.body;
        shell.appendChild(layer);
      }
      const root = document.createElement('div');
      root.className = 'vn-story vn-story-hidden';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-live', 'polite');
      root.setAttribute('aria-label', 'Cutscene');

      const mk = (cls, tag, text) => {
        const el = document.createElement(tag || 'div');
        el.className = cls;
        if (text != null) el.textContent = text;
        return el;
      };
      const barTop = mk('vn-story-bar vn-story-bar-top');
      const barBot = mk('vn-story-bar vn-story-bar-bottom');
      const scrim = mk('vn-story-scrim');
      const skip = document.createElement('button');
      skip.type = 'button';
      skip.className = 'vn-story-skip';
      skip.textContent = 'Skip  ▸▸  (Esc)';
      const panel = mk('vn-story-panel');
      const kicker = mk('vn-story-kicker', 'div', 'VESPER NOIR: 1000');
      const speaker = mk('vn-story-speaker');
      const text = mk('vn-story-text');
      const hint = mk('vn-story-hint', 'div', 'Space / Enter / Click — advance      Esc — skip');
      const count = mk('vn-story-count');
      panel.appendChild(kicker);
      panel.appendChild(speaker);
      panel.appendChild(text);
      panel.appendChild(hint);
      panel.appendChild(count);
      root.appendChild(scrim);
      root.appendChild(barTop);
      root.appendChild(barBot);
      root.appendChild(skip);
      root.appendChild(panel);
      layer.appendChild(root);

      this._cutEl = root;
      this._cutEls = {
        skip: skip, panel: panel, speaker: speaker, text: text, hint: hint, count: count, kicker: kicker
      };

      // Single wiring, guarded by _listenersWired (elements are built once).
      if (!this._listenersWired) {
        this._listenersWired = true;
        root.addEventListener('click', (ev) => {
          if (!this._cut) return;
          if (ev.target === skip) return; // skip handler below handles it
          this._advanceCutscene();
        });
        skip.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (this._cut) this.skipCutscene();
        });
        window.addEventListener('keydown', (ev) => {
          if (!this._cut) return;
          if (ev.code === 'Escape') { ev.preventDefault(); this.skipCutscene(); }
          else if (ev.code === 'Space' || ev.code === 'Enter' || ev.code === 'NumpadEnter') {
            ev.preventDefault();
            this._advanceCutscene();
          }
        });
      }
    },

    _showCutsceneDom() {
      this._ensureDom();
      if (this._cutEl) this._cutEl.classList.remove('vn-story-hidden');
    },
    _hideCutsceneDom() {
      if (this._cutEl) this._cutEl.classList.add('vn-story-hidden');
    },

    _renderPanel() {
      const cut = this._cut;
      if (!cut || !this._cutEls) return;
      const panel = cut.panels[cut.idx];
      if (!panel) return;
      cut.chars = 0;
      cut.typeT = 0;
      this._cutEls.speaker.textContent = panel.speaker || '';
      this._cutEls.text.textContent = '';
      this._cutEls.kicker.textContent = cut.variant === 'ending' ? 'VESPER NOIR: 1000 — CASE CLOSED' : 'VESPER NOIR: 1000';
      this._cutEls.count.textContent = (cut.idx + 1) + ' / ' + cut.panels.length;
      // Restart the CSS fade/panel-in animation without layout thrash.
      const el = this._cutEls.panel;
      el.classList.remove('vn-story-panel-in');
      void el.offsetWidth;
      el.classList.add('vn-story-panel-in');
    },

    _updateCutscene(dt) {
      const cut = this._cut;
      if (!cut) return;
      const panel = cut.panels[cut.idx];
      if (!panel) return;
      const full = panel.text || '';
      if (cut.chars < full.length) {
        cut.typeT += dt;
        const rate = 55; // chars per second — calm, readable noir pace
        const add = Math.floor(cut.typeT * rate);
        if (add > 0) {
          cut.typeT -= add / rate;
          cut.chars = Math.min(full.length, cut.chars + add);
          if (this._cutEls) this._cutEls.text.textContent = full.slice(0, cut.chars);
        }
      }
    },

    _pollCutsceneInput() {
      if (!this._cut) return;
      const inp = NC.Input;
      if (!inp) return;
      try {
        if (inp.justPressed && inp.justPressed('Escape')) { this.skipCutscene(); return; }
        if (inp.consume && inp.consume('Space')) { this._advanceCutscene(); return; }
        if (inp.consume && inp.consume('Enter')) { this._advanceCutscene(); return; }
        if (inp.consumeClick && inp.consumeClick()) { this._advanceCutscene(); return; }
      } catch (e) { /* guarded */ }
    },

    _advanceCutscene() {
      if (!this._cut) return;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (now - this._lastAdvanceAt < 220) return; // debounce DOM key + Input poll double-fire
      this._lastAdvanceAt = now;
      const cut = this._cut;
      const panel = cut.panels[cut.idx];
      const full = panel ? (panel.text || '') : '';
      if (cut.chars < full.length) {
        cut.chars = full.length;
        if (this._cutEls) this._cutEls.text.textContent = full;
        return;
      }
      if (cut.idx < cut.panels.length - 1) {
        cut.idx++;
        this._renderPanel();
      } else {
        this._finishCutscene();
      }
    },

    _teardownCutsceneDom() {
      this._hideCutsceneDom();
    },

    _finishCutscene() {
      const cut = this._cut;
      if (!cut || cut.done) return false;
      cut.done = true;
      this._cut = null;
      this._hideCutsceneDom();
      const cb = cut.onDone;
      const wasEnding = cut.variant === 'ending';
      if (wasEnding) {
        this._endingPending = false;
        this._finished = true;
      }
      if (cb) {
        try { cb(); } catch (e) { /* a callback must never strand the game in cutscene */ }
      }
      if (!this._cut && gameState() === 'cutscene') setGameState('playing');
      return true;
    },

    _cancelCutscene() {
      if (!this._cut) { this._hideCutsceneDom(); return; }
      this._cut.done = true;
      this._cut = null;
      this._endingPending = false;
      this._hideCutsceneDom();
    },

    skipCutscene() {
      if (!this._cut) return false;
      // Finish the current cutscene; if its callback chains another one,
      // drain the chain too so tests/headless flows land in 'playing'/'won'.
      let guard = 0;
      let any = false;
      while (this._cut && guard++ < 12) {
        any = true;
        if (!this._finishCutscene()) break;
      }
      return any;
    },

    // Debug/testing convenience (not part of the contract, harmless).
    _debugDamageEnemy(index, dmg) {
      const e = this.enemies[index];
      if (e) this._damageEnemy(e, dmg == null ? 9999 : dmg);
      return e || null;
    }
  };

  // Fix _finishStory flag handling: _finished is set when the ending actually
  // completes (in _finishCutscene). While the ending plays, _endingPending
  // drives getMood()/getCutsceneVariant()/getObjective().
  Story._endingPending = false;

  return Story;
})();
