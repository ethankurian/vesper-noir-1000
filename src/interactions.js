/* VESPER NOIR: 1000 — NC.Interactions: chop-shop car sales + bank vault heists
 * + ground pickups (weapons/ammo/armor) + store looting.
 * Classic script, everything on window.NC. Runs before Player.update in main's
 * frame order (per input.js contract) and consumes KeyE when it acts, so the
 * same press never also enters/exits a car in Player.
 * All cross-module calls are guarded so this works standalone/headless. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};
  const CFG = () => NC.CFG || {};
  const HOLD_TIME = 3.5; // seconds holding E to crack a vault
  const STORE_HOLD = 2.0;
  const PICKUP_RADIUS = 34;
  const PICKUP_AUTO_RADIUS = 20;

  // Pay 'n' Spray (body shop) pricing: repair and paint are separate purchases.
  const BODY_SHOP_REPAIR_COST = 67;
  const BODY_SHOP_COLORS = [
    { id:'red',   name:'Red',   hex:'#d94141', extra:5 },
    { id:'blue',  name:'Blue',  hex:'#4a7dff', extra:10 },
    { id:'green', name:'Green', hex:'#57b36a', extra:15 },
    { id:'yellow',name:'Yellow',hex:'#f2c14b', extra:20 },
    { id:'grey',  name:'Grey',  hex:'#8a9099', extra:30 },
    { id:'black', name:'Black', hex:'#1a1d22', extra:40 },
    { id:'white', name:'White', hex:'#e8e5dd', extra:50 }
  ];
  const BODY_SHOP_PAINT_MIN = Math.min.apply(null, BODY_SHOP_COLORS.map(c => c.extra));
  const BODY_SHOP_PAINT_MAX = Math.max.apply(null, BODY_SHOP_COLORS.map(c => c.extra));

  // Fallback bank data (mirrors NC.World.BANKS) used only if World is absent.
  const FALLBACK_BANKS = [
    { id: 'firstMeridian', name: 'First Meridian Bank', reward: 260, story: true, requiresMission: 'm3', marker: { x: 1410, y: 1392, r: 52 } },
    { id: 'harborSavings', name: 'Harbor Savings', reward: 140, story: false, requiresMission: null, requiresAfter: null, marker: { x: 750, y: 1996, r: 52 } },
    { id: 'vesperTrust', name: 'Vesper Trust', reward: 200, story: false, requiresMission: null, requiresAfter: 'm1', marker: { x: 2730, y: 740, r: 52 } }
  ];

  // Weapon tiers (common->legendary). Rarer = higher tier. Used by pickup system.
  const TIER_COLORS = { common:'#d7d2c6', uncommon:'#7fe38a', rare:'#6ee7ef', legendary:'#ffd166' };
  const WEAPON_DEFS = [
    { id:'pistol',   name:'Street Pistol', tier:'common',    tierRank:0, color:TIER_COLORS.common,    mag:12, damage:22, fireRate:0.16, bulletSpeed:780, spread:0.024, ammoPack:24 },
    { id:'heavy',    name:'Heavy Pistol',  tier:'uncommon',  tierRank:1, color:TIER_COLORS.uncommon,  mag:10, damage:34, fireRate:0.24, bulletSpeed:800, spread:0.018, ammoPack:20 },
    { id:'smg',      name:'Rainmaker SMG', tier:'rare',      tierRank:2, color:TIER_COLORS.rare,      mag:24, damage:16, fireRate:0.075,bulletSpeed:840, spread:0.045, ammoPack:48 },
    { id:'carbine',  name:'Ledger Carbine',tier:'legendary', tierRank:3, color:TIER_COLORS.legendary, mag:20, damage:30, fireRate:0.10, bulletSpeed:940, spread:0.014, ammoPack:40 },
    { id:'magnum',   name:'Vesper Magnum', tier:'legendary', tierRank:3, color:TIER_COLORS.legendary, mag:8,  damage:62, fireRate:0.30, bulletSpeed:980, spread:0.010, ammoPack:16 }
  ];
  const TIER_WEIGHTS = [0.46, 0.26, 0.16, 0.12]; // common -> legendary

  // Fallback store locations (sidewalk-front spots near actual building blocks/landmarks).
  const STORE_DEFS = [
    { id:'cornerMart',   name:'Corner Mart (Merchant Row)', x: 520,  y: 900, reward: 55, heat:0.5 },
    { id:'dockLiquor',   name:'Dockside Liquor',            x: 980,  y: 2140,reward: 65, heat:0.6 },
    { id:'pawnRow',      name:'Pawn & Loan (Harbor Ave)',   x: 2310, y: 900, reward: 80, heat:0.8 },
    { id:'neonDeli',     name:'Neon Deli (Eastpoint)',      x: 3150, y: 1520,reward: 60, heat:0.5 },
    { id:'harborBodega', name:'Harbor Bodega',              x: 1650, y: 2310,reward: 55, heat:0.5 },
    { id:'stationKiosk', name:'Station Kiosk (Cathedral)',  x: 1840, y: 900, reward: 60, heat:0.6 },
    { id:'northSnacks',  name:'Northgate Snacks',           x: 1170, y: 286, reward: 50, heat:0.4 }
  ];

  function salZone() {
    const z = CFG().SAL_ZONE;
    return (z && isFinite(z.x) && isFinite(z.y)) ? z : { x: 165, y: 690, r: 95 };
  }
  function vaultPoint() {
    const z = salZone();
    // Offset from Sal's sell circle center: distinct on-foot interaction spot.
    return { x: z.x + 74, y: z.y + 44, r: 34 };
  }
  function isPlaying() {
    const g = NC.Game;
    return !g || !g.state || g.state === 'playing';
  }
  function playerPos(p) {
    if (!p) return null;
    const x = isFinite(p.x) ? p.x : null, y = isFinite(p.y) ? p.y : null;
    if (x !== null && y !== null) return { x, y };
    if (typeof p.getPos === 'function') { try { const q = p.getPos(); if (q && isFinite(q.x)) return q; } catch (e) {} }
    return null;
  }
  function sfx(name) { try { if (NC.Audio && NC.Audio.sfx) NC.Audio.sfx(name); } catch (e) {} }
  function addHeat(n, reason) {
    try {
      if (NC.Police && NC.Police.addHeat) NC.Police.addHeat(n, reason);
      else if (NC.Police && NC.Police.raise) NC.Police.raise(n, reason);
    } catch (e) {}
  }
  function emit(type, detail) { try { if (NC.Events && NC.Events.emit) NC.Events.emit(type, detail); } catch (e) {} }
  function bumpStat(key) {
    try {
      if (NC.Game) {
        if (!NC.Game.stats || typeof NC.Game.stats !== 'object') NC.Game.stats = {};
        NC.Game.stats[key] = (NC.Game.stats[key] || 0) + 1;
      }
    } catch (e) {}
  }
  function toast(msg, opts) { try { if (NC.UI && NC.UI.toast) NC.UI.toast(msg, opts); } catch (e) {} }
  function rand(a,b){ return a + Math.random()*(b-a); }
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }

  // Pick a weapon tier index by rarity weights.
  function pickTierIndex(maxTier) {
    const maxIdx = TIER_WEIGHTS.length - 1;
    maxTier = isFinite(maxTier) ? Math.max(0, Math.min(maxIdx, maxTier | 0)) : maxIdx;
    let total = 0;
    for (let i=0;i<=maxTier;i++) total += TIER_WEIGHTS[i];
    let r = Math.random() * total;
    for (let i=0;i<=maxTier;i++) { r -= TIER_WEIGHTS[i]; if (r <= 0) return i; }
    return 0;
  }

  function isSafePickupSpot(x,y) {
    const C = NC.CFG || {};
    const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
    if (x < 90 || y < 90 || x > lr - 90 || y > lb - 90) return false;
    try { if (NC.World && NC.World.isWater && NC.World.isWater(x,y)) return false; } catch(e) {}
    try { if (NC.World && NC.World.pointInSolid && NC.World.pointInSolid(x,y)) return false; } catch(e) {}
    try { if (NC.World && NC.World.circleHits && NC.World.circleHits(x,y,14)) return false; } catch(e) {}
    // Avoid roads/sidewalks so pickups sit on lots/corners (still reachable).
    try { if (NC.World && NC.World.isRoad && NC.World.isRoad(x,y)) return false; } catch(e) {}
    try { if (NC.World && NC.World.isSidewalk && NC.World.isSidewalk(x,y)) return false; } catch(e) {}
    // Keep clear of Sal's sale zone center a bit.
    const sz = salZone();
    if (Math.hypot(x-sz.x, y-sz.y) < 70) return false;
    // Keep clear of bank markers.
    try {
      const banks = (NC.World && NC.World.BANKS) || FALLBACK_BANKS;
      for (const b of banks) { const m=b.marker||b; if (Math.hypot(x-m.x,y-m.y) < (m.r||52)+30) return false; }
    } catch(e) {}
    return true;
  }

  function nudgeToSafe(x,y,tries) {
    tries = tries || 30;
    if (isSafePickupSpot(x,y)) return {x,y};
    for (let i=0;i<tries;i++) {
      const a = Math.random()*Math.PI*2;
      const d = 20 + Math.random()*120;
      const nx = x + Math.cos(a)*d, ny = y + Math.sin(a)*d;
      if (isSafePickupSpot(nx,ny)) return {x:nx,y:ny};
    }
    // As a fallback, resolve against solids if on land.
    try {
      if (NC.World && NC.World.resolveCircle && !(NC.World.isWater && NC.World.isWater(x,y))) {
        const r = NC.World.resolveCircle(x,y,16);
        if (r && isSafePickupSpot(r.x,r.y)) return {x:r.x,y:r.y};
      }
    } catch(e) {}
    return null;
  }

  // ---- Difficulty / tuning (scales with heist size) ----
  function bankProfile(bank) {
    // Small: Harbor Savings (easy), Medium: Vesper Trust, Big/story: First Meridian
    const id = (bank && bank.id) || '';
    if (id === 'firstMeridian') {
      return { tier:'big', label:'STORY BANK', holdTime:5.2, alarmHeat:1.25, crackHeat:1.25, rewardMult:1.0, lockpickTime:5.2 };
    }
    if (id === 'vesperTrust') {
      return { tier:'medium', label:'MEDIUM BANK', holdTime:4.2, alarmHeat:1.0, crackHeat:1.0, rewardMult:1.0, lockpickTime:4.2 };
    }
    // harborSavings / fallback small
    return { tier:'small', label:'SMALL BANK', holdTime:3.0, alarmHeat:0.75, crackHeat:0.75, rewardMult:1.0, lockpickTime:3.0 };
  }

  function storeProfile(store) {
    // Stores are "small" heists; make them easier overall. Slight variation by payout.
    const reward = (store && isFinite(store.reward)) ? store.reward : 60;
    const heat = (store && isFinite(store.heat)) ? store.heat : 0.6;
    // Small store baseline: generous timer, low intimidation needed.
    const small = reward <= 65;
    return {
      kind: 'store',
      tier: small ? 'small' : 'small+',
      label: small ? 'SMALL STORE' : 'STORE',
      timer: small ? 24.0 : 21.0,
      intimidateNeeded: small ? 20 : 28,
      intimidateGain: small ? 34 : 28,
      scareGain: small ? 1.8 : 1.3,
      scarePanicGain: 14,
      grabChunkRatio: small ? 0.55 : 0.45,
      startHeat: Math.max(0.25, heat * 0.6),
      failHeat: 1.5,
      successHeat: Math.max(0.35, heat * 0.75),
      rewardMult: 1.0,
      grabLabel: 'Grab Register',
      threatenLabel: 'Threaten Clerk',
      scareLabel: 'Scare Civilians'
    };
  }

  function bankRobberyProfile(bank) {
    const id = (bank && bank.id) || '';
    if (id === 'firstMeridian') {
      return {
        kind: 'bank', tier: 'big', label: 'BIG BANK HEIST',
        timer: 14.0,
        intimidateNeeded: 60,
        intimidateGain: 22,
        scareGain: 0.9,
        scarePanicGain: 10,
        grabChunkRatio: 0.34,
        startHeat: 1.25,
        failHeat: 2.8,
        successHeat: 1.5,
        rewardMult: 1.0,
        grabLabel: 'Crack Vault / Grab Cash',
        threatenLabel: 'Control Guards',
        scareLabel: 'Clear the Floor'
      };
    }
    if (id === 'vesperTrust') {
      return {
        kind: 'bank', tier: 'medium', label: 'MEDIUM BANK HEIST',
        timer: 18.0,
        intimidateNeeded: 42,
        intimidateGain: 28,
        scareGain: 1.2,
        scarePanicGain: 12,
        grabChunkRatio: 0.45,
        startHeat: 1.0,
        failHeat: 2.2,
        successHeat: 1.1,
        rewardMult: 1.0,
        grabLabel: 'Crack Vault / Grab Cash',
        threatenLabel: 'Intimidate Staff',
        scareLabel: 'Control Room'
      };
    }
    // Harbor Savings / small bank
    return {
      kind: 'bank', tier: 'small', label: 'SMALL BANK HEIST',
      timer: 24.0,
      intimidateNeeded: 25,
      intimidateGain: 34,
      scareGain: 1.8,
      scarePanicGain: 14,
      grabChunkRatio: 0.55,
      startHeat: 0.75,
      failHeat: 1.6,
      successHeat: 0.8,
      rewardMult: 1.0,
      grabLabel: 'Crack Vault / Grab Cash',
      threatenLabel: 'Intimidate Teller',
      scareLabel: 'Control Room'
    };
  }

  // ---- Player weapon/armor/ammo integration (prefer real Player APIs) ----
  function ensurePlayerWeaponSystem() {
    const P = NC.Player;
    if (!P || P.__lootPatched) return;
    P.__lootPatched = true;
    // If real weapon system exists (added in player.js), do not shim over it.
    if (typeof P.equipWeapon === 'function' && typeof P.addAmmo === 'function' && typeof P.addArmor === 'function') {
      return;
    }
    // Fallback shim (only if player.js lacks weapon system).
    if (P.weapon === undefined) P.weapon = null;
    if (!isFinite(P.reserveAmmo)) P.reserveAmmo = 0;
    if (!isFinite(P.armor)) P.armor = 0;
    if (!isFinite(P.maxArmor)) P.maxArmor = 50;
    if (!P.weapon) {
      P.ammo = 0; P.reloadT = 0;
      if (!P.__unarmedPatched) {
        P._tryFire_unarmed = function(){ /* no weapon equipped */ };
        P._startReload_unarmed = function(){ this.reloadT = 0; };
      }
      if (!P._weaponFireInstalled) {
        P._tryFire = function(){ if (this.weapon && this._weaponTryFire) return this._weaponTryFire(); /* unarmed */ };
        P._startReload = function(){ if (this.weapon && this._startReloadWeapon) return this._startReloadWeapon(); this.reloadT = 0; this.ammo = 0; };
      }
      P.__unarmedPatched = true;
    }

    // Wrap takeDamage to absorb armor first (minimal local workaround).
    if (typeof P.takeDamage === 'function' && !P.__armorWrapped) {
      const orig = P.takeDamage.bind(P);
      P.takeDamage = function(n, source) {
        n = +n || 0;
        if (!(n > 0) || !this.alive) return;
        if ((this.armor || 0) > 0) {
          const absorb = Math.min(this.armor, n * 0.6);
          this.armor = Math.max(0, this.armor - absorb);
          n = Math.max(0, n - absorb);
          if (n <= 0.01) { this.hurtT = 0; this.sinceHurt = 0; return; }
        }
        return orig(n, source);
      };
      P.__armorWrapped = true;
    }

    // Provide addAmmo/giveWeapon/equipWeapon APIs if missing.
    if (typeof P.addAmmo !== 'function') {
      P.addAmmo = function(amount) {
        amount = Math.max(0, Math.round(+amount || 0));
        if (!amount) return 0;
        this.reserveAmmo = (this.reserveAmmo || 0) + amount;
        // If currently unarmed but somehow has a weapon later, reserve is kept.
        return amount;
      };
    }
    if (typeof P.addArmor !== 'function') {
      P.addArmor = function(amount) {
        amount = Math.max(0, Math.round(+amount || 0));
        if (!amount) return 0;
        this.maxArmor = this.maxArmor || 50;
        this.armor = clamp((this.armor || 0) + amount, 0, this.maxArmor);
        return this.armor;
      };
    }

    const installWeaponFire = function(def) {
      if (!def) return;
      P.weapon = Object.assign({}, def);
      P.weaponMag = def.mag;
      P.ammo = def.mag;
      P.reloadT = 0;
      P.fireT = 0;
      P._weaponFireInstalled = true;
      // Patch _tryFire to use weapon stats.
      P._tryFire = function() {
        const w = this.weapon;
        if (!w) return; // unarmed
        if (this.fireT > 0 || this.reloadT > 0 || this.inCar) return;
        if ((this.ammo || 0) <= 0) { this._startReloadWeapon(); return; }
        this.ammo -= 1;
        this.fireT = w.fireRate || 0.16;
        this.muzzleT = 0.06;
        const gx = this.x + Math.cos(this.angle) * 18;
        const gy = this.y + Math.sin(this.angle) * 18;
        const spread = (Math.random() - 0.5) * (w.spread || 0.024);
        const a = this.angle + spread;
        const speed = w.bulletSpeed || 780;
        if (NC.Combat && NC.Combat.addBullet) {
          NC.Combat.addBullet({
            x: gx, y: gy,
            vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
            damage: w.damage || 22, team: 'player', owner: 'player',
            color: w.color || '#f2b24b', life: 1.4, radius: 3, glow: true
          });
        }
        if (NC.Game && NC.Game.stats) NC.Game.stats.shotsFired = (NC.Game.stats.shotsFired || 0) + 1;
        sfx('shot');
        try { if (NC.Camera && NC.Camera.addShake) NC.Camera.addShake(1.2); } catch(e) {}
        if (typeof this._spawnParticles === 'function') this._spawnParticles(gx, gy, w.color || '#ffb347', 3, 140);
        if ((this.ammo || 0) <= 0) this._startReloadWeapon();
      };
      P._startReloadWeapon = function() {
        const w = this.weapon; if (!w) { this.reloadT = 0; return; }
        const mag = w.mag || 12;
        if (this.reloadT > 0 || (this.ammo||0) >= mag) return;
        if ((this.reserveAmmo||0) <= 0) return; // no reserve to reload from
        this.reloadT = 1.1;
        // actual ammo transfer happens at reload completion; wrap update tick via a flag
        this._pendingReloadMag = mag;
      };
      // Also patch _startReload for R key path.
      P._startReload = function() { return this._startReloadWeapon ? this._startReloadWeapon() : (this.weapon ? null : (this.reloadT=0)); };
    };

    // Install update wrapper once regardless of weapon state.
    if (!P.__reloadWrapped && typeof P.update === 'function') {
      const origUpdate = P.update.bind(P);
      P.update = function(dt) {
        const wasReloading = (this.reloadT || 0) > 0;
        const preT = this.reloadT || 0;
        const ammoBefore = this.ammo || 0;
        origUpdate(dt);
        const reloadJustFinished = wasReloading && preT > 0 && (this.reloadT === 0);
        if (reloadJustFinished) {
          if (!this.weapon) {
            this.ammo = 0;
            this._pendingReloadMag = 0;
          } else {
            const mag = this.weapon.mag || this._pendingReloadMag || 12;
            this.ammo = ammoBefore; // undo default refill
            const need = Math.max(0, mag - (this.ammo || 0));
            const take = Math.min(need, this.reserveAmmo || 0);
            this.ammo = (this.ammo || 0) + take;
            this.reserveAmmo = Math.max(0, (this.reserveAmmo || 0) - take);
            this._pendingReloadMag = 0;
          }
        }
        if (!this.weapon && this.ammo > 0 && !this._allowLegacyAmmo) { this.ammo = 0; this.reloadT = 0; }
        if (this.weapon) { this.weaponName = this.weapon.name; this.weaponTier = this.weapon.tier; this.maxAmmo = this.weapon.mag; }
        else { this.weaponName = ''; this.weaponTier = ''; this.maxAmmo = 0; }
        if (isFinite(this.armor) && isFinite(this.maxArmor)) this.armor = clamp(this.armor, 0, this.maxArmor);
      };
      P.__reloadWrapped = true;
    }

    if (typeof P.equipWeapon !== 'function' && typeof P.giveWeapon !== 'function') {
      P.equipWeapon = function(def, opts) {
        if (!def) return false;
        const old = this.weapon ? this.weapon.id : null;
        installWeaponFire(def);
        const ammoBonus = (opts && opts.ammoBonus) || 0;
        if (ammoBonus > 0) this.addAmmo(ammoBonus);
        // Ensure there's reserve for at least one reload if new pickup.
        if ((this.reserveAmmo || 0) < (def.mag || 12) && (opts && opts.grantReserve !== false)) {
          this.reserveAmmo = (this.reserveAmmo || 0) + (def.ammoPack || def.mag || 12);
        }
        emit('player:weapon', { weapon: def.id, name: def.name, tier: def.tier, old: old });
        return true;
      };
      P.giveWeapon = P.equipWeapon;
    }
  }

  function givePlayerWeapon(def) {
    const P = NC.Player; if (!P || !def) return false;
    ensurePlayerWeaponSystem();
    try {
      if (typeof P.equipWeapon === 'function') return P.equipWeapon(def, { grantReserve: true });
      if (typeof P.giveWeapon === 'function') return P.giveWeapon(def, { grantReserve: true });
    } catch(e) {}
    return false;
  }
  function givePlayerAmmo(amount) {
    const P = NC.Player; if (!P) return 0;
    ensurePlayerWeaponSystem();
    amount = Math.max(0, Math.round(+amount || 0));
    let added = 0;
    try {
      if (typeof P.addAmmo === 'function') added = P.addAmmo(amount);
      else { P.reserveAmmo = (P.reserveAmmo || 0) + amount; added = amount; }
    } catch(e) { P.reserveAmmo = (P.reserveAmmo || 0) + amount; added = amount; }
    emit('player:ammo', { amount: added, reserve: P.reserveAmmo || 0 });
    // If weapon equipped but mag empty and reserve now available, auto-reload.
    try { if (P.weapon && (P.ammo||0) <= 0 && (P.reserveAmmo||0) > 0 && (P.reloadT||0) <= 0 && P._startReloadWeapon) P._startReloadWeapon(); } catch(e) {}
    return added;
  }
  function givePlayerArmor(amount) {
    const P = NC.Player; if (!P) return 0;
    ensurePlayerWeaponSystem();
    amount = Math.max(0, Math.round(+amount || 0));
    let val = 0;
    try {
      if (typeof P.addArmor === 'function') val = P.addArmor(amount);
      else { P.maxArmor = P.maxArmor || 50; P.armor = clamp((P.armor || 0) + amount, 0, P.maxArmor); val = P.armor; }
    } catch(e) { P.maxArmor = P.maxArmor || 50; P.armor = clamp((P.armor || 0) + amount, 0, P.maxArmor); val = P.armor; }
    emit('player:armor', { armor: P.armor || 0, maxArmor: P.maxArmor || 50 });
    return val;
  }
  function givePlayerHealth(amount) {
    const P = NC.Player; if (!P) return 0;
    amount = Math.max(0, Math.round(+amount || 0));
    if (!amount) return (P && P.hp) || 0;
    let hp = P.hp || 0;
    try {
      if (typeof P.heal === 'function') hp = P.heal(amount);
      else {
        const maxHp = isFinite(P.maxHp) ? P.maxHp : 100;
        P.hp = clamp((+P.hp || 0) + amount, 0, maxHp);
        hp = P.hp;
      }
    } catch (e) {
      const maxHp = isFinite(P.maxHp) ? P.maxHp : 100;
      P.hp = clamp((+P.hp || 0) + amount, 0, maxHp);
      hp = P.hp;
    }
    emit('player:healed', { amount, hp, maxHp: P.maxHp || 100 });
    return hp;
  }

  const Interactions = NC.Interactions = {
    banks: {},
    particles: [],
    saleCooldown: 0,
    _prompt: null,
    _built: false,
    activeBankId: null,
    // pickups / stores
    pickups: [],
    stores: [],
    hotLoot: 0,
    _escapeBonusArmed: false,
    _pickupUid: 1,
    // store robbery minigame
    activeRobbery: null,
    _robberyUi: null,
    // Sal's vault (safe storage, survives death/bust; reset on new game)
    vaultBalance: 0,
    _vaultHoldDeposit: 0,
    _vaultHoldWithdraw: 0,
    // Shops (gun / medic / car dealer)
    activeShop: null,
    shopSpots: [],
    // Garage (owned car storage, survives death/bust; reset on new game)
    garage: { doorClosed: false, storedCar: null, cooldown: 0 },
    // Body shop / Pay 'n' Spray (drive-in, door closes while in car)
    bodyShop: { doorClosed: false, carId: null, repaired: false, cooldown: 0, exitOpen: false, dismissedCarId: null },
    // Military restricted zones (unlocked by minigame; requires 700c access)
    military: {
      militaryTank: { unlocked: false, cooldown: 0 },
      militaryHeli: { unlocked: false, cooldown: 0 }
    },

    // ------------------------------------------------------------- lifecycle
    init() {
      this._buildBanks();
      this._buildStores();
      this._buildShops();
      this.particles = [];
      this.saleCooldown = 0;
      this._prompt = null;
      this.activeBankId = null;
      this.hotLoot = 0;
      this._escapeBonusArmed = false;
      this.activeRobbery = null;
      this.storeMinigame = null;
      this._robberyUi = null;
      this.vaultBalance = 0;
      this._vaultHoldDeposit = 0;
      this._vaultHoldWithdraw = 0;
      this.activeShop = null;
      this.garage = { doorClosed: false, storedCar: null, cooldown: 0 };
      this.bodyShop = { doorClosed: false, carId: null, repaired: false, cooldown: 0, exitOpen: false, dismissedCarId: null };
      this.military = {
        militaryTank: { unlocked: false, cooldown: 0 },
        militaryHeli: { unlocked: false, cooldown: 0 }
      };
      this._registerVaultMarker();
      this._registerGarageMarker();
      this._registerMilitaryMarkers();
      this._bindEvents();
      this._spawnInitialPickups();
      ensurePlayerWeaponSystem();
      this.syncWorldState();
    },

    reset() {
      if (!this._built) this._buildBanks();
      for (const id in this.banks) {
        const b = this.banks[id];
        b.progress = 0;
        b.alarmed = false;
        b._retryCooldown = 0;
        b._heistActive = false;
        b._crackHeatT = 0;
        b.status = this._isAvailable(b) ? 'available' : 'locked';
      }
      this._buildStores();
      this._buildShops();
      this.particles = [];
      this.saleCooldown = 0;
      this._prompt = null;
      this.activeBankId = null;
      this.hotLoot = 0;
      this._escapeBonusArmed = false;
      this.activeRobbery = null;
      this.storeMinigame = null;
      this._robberyUi = null;
      this.vaultBalance = 0;
      this._vaultHoldDeposit = 0;
      this._vaultHoldWithdraw = 0;
      this.activeShop = null;
      this.garage = { doorClosed: false, storedCar: null, cooldown: 0 };
      this.bodyShop = { doorClosed: false, carId: null, repaired: false, cooldown: 0, exitOpen: false, dismissedCarId: null };
      this.military = {
        militaryTank: { unlocked: false, cooldown: 0 },
        militaryHeli: { unlocked: false, cooldown: 0 }
      };
      this._registerVaultMarker();
      this._registerGarageMarker();
      this._registerMilitaryMarkers();
      this._spawnInitialPickups();
      ensurePlayerWeaponSystem();
      // Player starts with no gun on a fresh game; keep that contract.
      try {
        const P = NC.Player;
        if (P) { P.weapon = null; P.weaponName = ''; P.ammo = 0; P.reserveAmmo = 0; P.armor = 0; P.reloadT = 0; }
      } catch(e) {}
      this.syncWorldState();
    },

    isBusy() {
      return !!((this.activeRobbery && this.activeRobbery.active) || this.activeShop);
    },

    getShopState() {
      return this.activeShop;
    },

    getStoreMinigame() {
      return this.activeRobbery;
    },

    // ------------------------------------------------------------- shops
    _buildShops() {
      // Shop interaction points are placed at the actual building entrances
      // (matching dedicated buildings in src/buildings.js). Spread across the map.
      const defs = [
        { id: 'gunStore',   kind:'gun',    name:'Iron Sights Armory',  short:'GUN',  x:1290, y:1886, r:52, prompt:'E  Enter Gun Store (guns / ammo / armor)',  color:'#ffd166', building:'Iron Sights Armory (c1r2, south-central)' },
        { id: 'medicShop',  kind:'medic',  name:'Mercy Medical Clinic', short:'MED', x:2770, y:1276, r:52, prompt:'E  Visit Medic Clinic (heals / armor)',     color:'#7dff9a', building:'Mercy Medical Clinic (c3r1, east side)' },
        { id: 'carDealer',  kind:'dealer', name:'Vesper Auto Sales',    short:'CAR', x:625,  y:656,  r:58, prompt:'E  Browse Vesper Auto (buy cars)',          color:'#6ee7ef', building:'Vesper Auto Sales (c0r0, near spawn)' },
        // Drive-in only: marker/circle inside the bay (park point), not the street entrance.
        { id: 'bodyShop',   kind:'bodyshop',name:"Dockside Fix & Paint", short:'FIX', x:704, y:1174, r:52, prompt:'Drive in  •  Fix & Paint (repair ' + BODY_SHOP_REPAIR_COST + 'c, paint ' + BODY_SHOP_PAINT_MIN + '-' + BODY_SHOP_PAINT_MAX + 'c)',  color:'#9fd7ff', building:"Dockside Fix & Paint (drive-in, west/mid c0r1)" }
      ];
      this.shopSpots = defs.map(d => {
        // Keep nudge safety, but prefer the authored entrance point.
        // Skip nudging for bodyShop: its bay/entry is intentionally placed by world geometry.
        const p = (d.kind === 'bodyshop') ? { x:d.x, y:d.y } : this._safeShopSpot(d.x, d.y, 160);
        return Object.assign({}, d, { x: p.x, y: p.y });
      });
      // Register as world landmarks for minimap labels (safe if world exists).
      try {
        const W = NC.World;
        const L = W && (W.landmarks || W.LANDMARKS);
        if (L && typeof L === 'object') {
          for (const s of this.shopSpots) {
            const existing = L[s.id] && typeof L[s.id] === 'object' ? L[s.id] : null;
            // Don't clobber real landmark geometry (garage/bodyShop/military) with shop-marker data.
            if (existing && (s.id === 'bodyShop' || s.id === 'garage')) {
              L[s.id] = Object.assign({}, existing, {
                name: existing.name || s.name,
                short: existing.short || s.short || s.name,
                kind: existing.kind || s.kind,
                color: existing.color || s.color,
                shop: true
              });
              continue;
            }
            L[s.id] = Object.assign({}, existing || {}, { id:s.id, name:s.name, short:s.short || s.name, kind:s.kind, x:s.x, y:s.y, r:s.r, color:s.color, marker:{x:s.x,y:s.y,r:s.r}, shop:true });
          }
        }
      } catch (e) {}
    },

    _safeShopSpot(x, y, tries) {
      tries = tries || 60;
      const ok = (px, py) => {
        const C = NC.CFG || {};
        const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
        if (px < 90 || py < 90 || px > lr - 90 || py > lb - 90) return false;
        try { if (NC.World && NC.World.isWater && NC.World.isWater(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.pointInSolid && NC.World.pointInSolid(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.circleHits && NC.World.circleHits(px,py,16)) return false; } catch(e) {}
        // prefer not on road center; sidewalks/lots are fine
        try { if (NC.World && NC.World.isRoad && NC.World.isRoad(px,py)) return false; } catch(e) {}
        return true;
      };
      if (ok(x,y)) return {x,y};
      for (let i=0;i<tries;i++) {
        const a = (i / tries) * Math.PI * 2;
        const d = 12 + i * 4;
        const nx = x + Math.cos(a) * d;
        const ny = y + Math.sin(a) * d;
        if (ok(nx,ny)) return {x:nx,y:ny};
      }
      // relax: allow sidewalks
      const ok2 = (px,py) => {
        const C = NC.CFG || {};
        const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
        if (px < 90 || py < 90 || px > lr - 90 || py > lb - 90) return false;
        try { if (NC.World && NC.World.isWater && NC.World.isWater(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.pointInSolid && NC.World.pointInSolid(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.circleHits && NC.World.circleHits(px,py,14)) return false; } catch(e) {}
        return true;
      };
      if (ok2(x,y)) return {x,y};
      for (let i=0;i<tries;i++) {
        const a=Math.random()*Math.PI*2, d=10+Math.random()*140;
        const nx=x+Math.cos(a)*d, ny=y+Math.sin(a)*d;
        if (ok2(nx,ny)) return {x:nx,y:ny};
      }
      return {x,y};
    },

    _shopAt(x, y) {
      let best=null, bestD=Infinity;
      for (const s of (this.shopSpots || [])) {
        if (!s) continue;
        const d = Math.hypot(x - s.x, y - s.y);
        const r = s.r || 44;
        if (d <= r && d < bestD) { best=s; bestD=d; }
      }
      return best;
    },

    _gunShopItems() {
      // Map to existing WEAPON_DEFS / player tiers.
      const defs = WEAPON_DEFS;
      const byId = (id) => defs.find(d => d.id === id);
      const catalog = [
        { weaponId:'pistol',  price:120 },
        { weaponId:'heavy',   price:220 },
        { weaponId:'smg',     price:380 },
        { weaponId:'carbine', price:600 },
        { weaponId:'magnum',  price:900 }
      ];
      const P = NC.Player;
      const ownedId = (P && P.weapon && P.weapon.id) ? P.weapon.id : null;
      const items = catalog.map(c => {
        const def = byId(c.weaponId);
        if (!def) return null;
        const owned = ownedId === def.id;
        return {
          id: 'gun_' + def.id,
          label: def.name,
          desc: (def.tier || 'weapon').toUpperCase() + '  •  mag ' + def.mag + '  •  dmg ' + def.damage,
          price: c.price,
          action: 'buyGun',
          payload: { weaponId: def.id },
          badge: owned ? 'EQUIPPED' : (def.tier || '').toUpperCase(),
          tier: def.tier || 'common',
          color: def.color || TIER_COLORS[def.tier] || '#fff',
          disabled: false
        };
      }).filter(Boolean);
      // Ammo packs
      items.push({ id:'ammo_24',  label:'Ammo Pack (24)',  desc:'Add 24 rounds to reserve.',   price:40,  action:'buyAmmo', payload:{ amount:24 },  badge:'AMMO', color:'#f2b24b' });
      items.push({ id:'ammo_60',  label:'Ammo Box (60)',   desc:'Add 60 rounds to reserve.',   price:90,  action:'buyAmmo', payload:{ amount:60 },  badge:'AMMO', color:'#f2b24b' });
      items.push({ id:'ammo_120', label:'Ammo Crate (120)',desc:'Add 120 rounds to reserve.',  price:160, action:'buyAmmo', payload:{ amount:120 }, badge:'AMMO', color:'#f2b24b' });
      // Armor (also sold here so the gun store is a one-stop combat shop)
      const armor = P ? (P.armor || 0) : 0;
      const maxArmor = P ? (P.maxArmor || 50) : 50;
      items.push({
        id:'armor_light', label:'Light Armor (+25)', desc:'Adds 25 armor (capped at max).',
        price:80, action:'buyArmor', payload:{ amount:25 },
        badge: Math.round(armor) + '/' + Math.round(maxArmor) + ' ARMOR', color:'#6ee7ef',
        disabled: armor >= maxArmor - 0.1
      });
      items.push({
        id:'armor_full', label:'Full Armor (+50)', desc:'Fills armor to max (50).',
        price:140, action:'buyArmor', payload:{ amount:50, fill:true },
        badge: Math.round(armor) + '/' + Math.round(maxArmor) + ' ARMOR', color:'#9fd7ff',
        disabled: armor >= maxArmor - 0.1
      });
      return items;
    },

    _medicShopItems() {
      const P = NC.Player;
      const small = P ? (P.smallHeals || 0) : 0;
      const big = P ? (P.bigHeals || 0) : 0;
      const maxSmall = P ? (P.maxSmallHeals || 5) : 5;
      const maxBig = P ? (P.maxBigHeals || 3) : 3;
      const armor = P ? (P.armor || 0) : 0;
      const maxArmor = P ? (P.maxArmor || 50) : 50;
      return [
        {
          id:'heal_small', label:'Small Heal (+1)', desc:'Carry a small heal. Use with H (+25 HP).',
          price:35, action:'buyHeal', payload:{ type:'small', count:1 },
          badge: small + '/' + maxSmall + ' OWNED', color:'#7dff9a',
          disabled: small >= maxSmall
        },
        {
          id:'heal_big', label:'Big Heal (+1)', desc:'Carry a big heal. Use with J (+50 HP).',
          price:60, action:'buyHeal', payload:{ type:'big', count:1 },
          badge: big + '/' + maxBig + ' OWNED', color:'#66f28a',
          disabled: big >= maxBig
        },
        {
          id:'armor_light', label:'Light Armor (+25)', desc:'Adds 25 armor (capped at max).',
          price:80, action:'buyArmor', payload:{ amount:25 },
          badge: Math.round(armor) + '/' + Math.round(maxArmor) + ' ARMOR', color:'#6ee7ef',
          disabled: armor >= maxArmor - 0.1
        },
        {
          id:'armor_full', label:'Full Armor (+50)', desc:'Fills armor to max (50).',
          price:140, action:'buyArmor', payload:{ amount:50, fill:true },
          badge: Math.round(armor) + '/' + Math.round(maxArmor) + ' ARMOR', color:'#9fd7ff',
          disabled: armor >= maxArmor - 0.1
        }
      ];
    },

    _dealerShopItems() {
      const defs = (NC.CFG && NC.CFG.CAR_TYPES) || {};
      const catalog = [
        { kind:'sedan',  price:200 },
        { kind:'van',    price:240 },
        { kind:'coupe',  price:260 },
        { kind:'suv',    price:320 },
        { kind:'muscle', price:380 },
        { kind:'sports', price:500 },
        { kind:'oracle', price:800 }
      ];
      return catalog.map(c => {
        const def = defs[c.kind] || {};
        return {
          id: 'car_' + c.kind,
          label: def.name || c.kind,
          desc: 'Spawns a parked ' + (def.name || c.kind) + ' nearby. Yours to keep as a getaway car.',
          price: c.price,
          action: 'buyCar',
          payload: { kind: c.kind },
          badge: 'CAR',
          color: def.color || '#9fd7ff'
        };
      });
    },

    _getBodyShopBayRect() {
      const lm = this._getLandmark('bodyShop') || {};
      const interior = lm.interior || lm.bay || null;
      if (interior && isFinite(interior.x) && isFinite(interior.y)) {
        return { x: interior.x, y: interior.y, w: interior.w || 180, h: interior.h || 140 };
      }
      // Fallback: use building footprint interior (inside walls), not the outside entry.
      const fp = lm.footprint || null;
      if (fp && isFinite(fp.x) && isFinite(fp.y)) {
        return { x: fp.x + 10, y: fp.y + 10, w: (fp.w || 240) - 20, h: (fp.h || 150) - 20 };
      }
      const e = lm.entry || lm.marker || { x:704, y:1264, r:48 };
      return { x: (e.x || 704) - 90, y: (e.y || 1264) - 160, w: 180, h: 140 };
    },

    _isCarInsideBodyShop(car) {
      if (!car) return false;
      // Only count the actual inside bay/parking area (no outside-entry fallback).
      const rect = this._getBodyShopBayRect();
      if (this._isPointInRect(car.x || 0, car.y || 0, rect, 24)) return true;
      // Secondary check: inside the building footprint (behind walls/door line).
      const lm = this._getLandmark('bodyShop') || {};
      const fp = lm.footprint;
      if (fp && isFinite(fp.x) && isFinite(fp.y)) {
        const insideFootprint = this._isPointInRect(car.x || 0, car.y || 0, { x: fp.x + 10, y: fp.y + 10, w: (fp.w || 0) - 20, h: (fp.h || 0) - 20 }, 8);
        if (insideFootprint) return true;
      }
      return false;
    },

    _bodyShopEntryPoint() {
      const lm = this._getLandmark('bodyShop') || {};
      const e = lm.entry || lm.marker || { x: 704, y: 1264, r: 52 };
      return { x: +e.x || 704, y: +e.y || 1264, r: +e.r || 52 };
    },

    _isPlayerCarApproachingBodyShop(car) {
      // Allow the player to drive in (door opens briefly) but keep it closed by default against cops.
      if (!car || car.dead || car.removed) return false;
      const p = NC.Player;
      if (!p || p.alive === false || p.inCar !== car) return false;
      if (this._isCarInsideBodyShop(car)) return false;
      const e = this._bodyShopEntryPoint();
      const dx = (car.x || 0) - e.x;
      const dy = (car.y || 0) - e.y;
      const dist = Math.hypot(dx, dy);
      // Tight approach window outside the south entrance (prevents cops from casually getting an open door).
      // y must be near/below entry side (south of the bay door line) so we don't open from weird angles.
      return dist <= Math.max(58, (e.r || 52) + 10) && (car.y || 0) >= (e.y - 28);
    },

    _bodyShopWantsDoorOpen() {
      const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0, exitOpen:false, dismissedCarId:null });
      // Explicit repaint-exit flow: keep door open until the serviced car has left the bay.
      if (bs.exitOpen) return true;
      // While service UI is active, keep door closed (protected session).
      if (this.activeShop && this.activeShop.kind === 'bodyshop') return false;
      // Default OPEN so player can drive in freely (do not block entry with the physical door).
      return true;
    },

    _syncBodyShopDoor(forceClosed) {
      const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0, exitOpen:false, dismissedCarId:null });
      const wantOpen = forceClosed ? false : this._bodyShopWantsDoorOpen();
      bs.doorClosed = !wantOpen;
      try { if (NC.Buildings && typeof NC.Buildings.setBodyShopDoorClosed === 'function') NC.Buildings.setBodyShopDoorClosed(!!bs.doorClosed); } catch (e) {}
      try { if (NC.Buildings && typeof NC.Buildings.setGarageDoorClosed === 'function' && NC.Buildings.bodyShopDoorUsesGarageApi) NC.Buildings.setGarageDoorClosed(!!bs.doorClosed); } catch (e) {}
      return bs.doorClosed;
    },

    _setBodyShopDoorClosed(closed) {
      const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0, exitOpen:false, dismissedCarId:null });
      bs.doorClosed = !!closed;
      if (!closed) {
        // Door opened for exit/entry flow; do not clear repair state here (repaint success manages it explicitly).
        // But if we are not in an exit flow and not actively servicing, clear car binding.
        if (!bs.exitOpen && !(this.activeShop && this.activeShop.kind === 'bodyshop')) {
          bs.carId = null;
        }
      }
      try { if (NC.Buildings && typeof NC.Buildings.setBodyShopDoorClosed === 'function') NC.Buildings.setBodyShopDoorClosed(!!closed); } catch (e) {}
      try { if (NC.Buildings && typeof NC.Buildings.setGarageDoorClosed === 'function' && NC.Buildings.bodyShopDoorUsesGarageApi) NC.Buildings.setGarageDoorClosed(!!closed); } catch (e) {}
      return bs.doorClosed;
    },

    _bodyShopCar() {
      // Prefer car player is currently in (drive-in). Fallback to nearest eligible car near bay.
      const P = NC.Player;
      if (P && P.inCar && !P.inCar.dead) return P.inCar;
      const pos = P && playerPos(P);
      if (!pos) return null;
      const list = (NC.Vehicles && NC.Vehicles.getAll) ? NC.Vehicles.getAll() : ((NC.Vehicles && NC.Vehicles.list) || []);
      let best=null, bd=Infinity;
      for (const car of list) {
        if (!car || car.dead || car.removed) continue;
        if (car.owner === 'police' || (Array.isArray(car.tags) && car.tags.indexOf('police') >= 0)) continue;
        const d = Math.hypot((car.x||0)-pos.x,(car.y||0)-pos.y);
        if (d <= 120 && d < bd) { best=car; bd=d; }
      }
      return best;
    },

    _bodyShopItems() {
      const car = this._bodyShopCar();
      const carName = this._carDisplayName(car);
      const hp = car && isFinite(car.hp) ? Math.max(0, Math.round(car.hp)) : null;
      const maxHp = car && isFinite(car.maxHp) ? Math.max(1, Math.round(car.maxHp)) : null;
      const damaged = !!(car && isFinite(car.hp) && isFinite(car.maxHp) && car.hp < car.maxHp - 0.5);
      const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0 });
      // Repair is tracked per bay session. Paint is a separate purchase and never repairs the car.
      const repairedUnlocked = !!(bs.repaired && bs.carId && car && bs.carId === car.id);
      const items = [];

      items.push({
        id: 'repair_first',
        label: repairedUnlocked ? ('Repair Complete (' + BODY_SHOP_REPAIR_COST + 'c paid)') : ('Repair Car (' + BODY_SHOP_REPAIR_COST + 'c)'),
        desc: !car
          ? 'Drive a car into the bay.'
          : (repairedUnlocked
            ? (carName + ' repaired. You can still pick a color below to repaint and lose the cops.')
            : ('Repair ' + carName + ' for ' + BODY_SHOP_REPAIR_COST + ' coins.' + (hp!=null&&maxHp!=null ? (' Current: ' + hp + '/' + maxHp + ' HP.') : '') + ' Paint colors are sold separately below.')),
        price: BODY_SHOP_REPAIR_COST,
        action: 'repairCar',
        payload: {},
        badge: !car ? 'NO CAR' : (repairedUnlocked ? 'DONE' : 'REPAIR'),
        color: '#9fd7ff',
        disabled: !car || repairedUnlocked
      });

      for (const c of BODY_SHOP_COLORS) {
        items.push({
          id: 'paint_' + c.id,
          label: c.name + ' (' + c.extra + 'c)',
          desc: !car
            ? ('Drive a car into the bay to repaint it ' + c.name.toLowerCase() + '.')
            : ('Repaint ' + carName + ' ' + c.name.toLowerCase() + ' for ' + c.extra + 'c (paint only). Clears cops to 0 stars and opens the door.'),
          price: c.extra,
          action: 'paintCar',
          payload: { colorId: c.id, color: c.hex, hex: c.hex, extra: c.extra, name: c.name },
          badge: c.extra + 'c',
          color: c.hex,
          disabled: !car
        });
      }
      return items;
    },

    _buildShopState(kind) {
      const spot = (this.shopSpots || []).find(s => s.kind === kind) || { name: 'Shop' };
      let title = 'SHOP', subtitle = '', items = [];
      if (kind === 'gun') { title = 'GUN STORE'; subtitle = 'Buy guns, ammo, and armor with coins. Better guns cost more.'; items = this._gunShopItems(); }
      else if (kind === 'medic') { title = 'MEDIC SHOP'; subtitle = 'Buy healing items and armor with coins. H = small heal, J = big heal.'; items = this._medicShopItems(); }
      else if (kind === 'dealer') { title = 'CAR DEALERSHIP'; subtitle = 'Buy a getaway car. It spawns parked nearby.'; items = this._dealerShopItems(); }
      else if (kind === 'bodyshop') { title = "FIX & PAINT"; subtitle = 'Drive-in service. Repair for ' + BODY_SHOP_REPAIR_COST + 'c, or pick any color to repaint (+' + BODY_SHOP_PAINT_MIN + '..+' + BODY_SHOP_PAINT_MAX + 'c). Repair and paint are separate. Repainting shakes the cops.'; items = this._bodyShopItems(); }
      return {
        kind, title, subtitle, items,
        name: spot.name || title,
        message: '',
        messageType: 'info'
      };
    },

    openShop(kind) {
      if (!kind) return false;
      if (this.activeRobbery && this.activeRobbery.active) return false;
      if (this.activeShop) return false;
      const p = NC.Player;
      if (!p || p.alive === false) return false;
      // Body shop is drive-in: must be in a car inside the bay.
      if (kind === 'bodyshop') {
        if (!p.inCar || !this._isCarInsideBodyShop(p.inCar)) return false;
        const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0 });
        bs.carId = p.inCar.id;
        bs.dismissedCarId = null;
        // Door closes when the service popup opens.
        this._setBodyShopDoorClosed(true);
        bs.doorClosed = true;
      } else {
        if (p.inCar) return false;
      }
      if (!isPlaying()) return false;
      this.activeShop = this._buildShopState(kind);
      this._prompt = null;
      try { if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE'); } catch(e) {}
      sfx('click');
      emit('shop:opened', { kind });
      return true;
    },

    closeShop(opts) {
      if (!this.activeShop) return;
      const kind = this.activeShop.kind;
      opts = opts || {};
      if (kind === 'bodyshop') {
        const bs = this.bodyShop || (this.bodyShop = { doorClosed:true, carId:null, repaired:false, cooldown:0, exitOpen:false, dismissedCarId:null });
        if (this.bodyShop) {
          this.bodyShop.cooldown = opts.cooldown != null ? opts.cooldown : 1.2;
          // If player manually closed while still inside the bay, don't instantly reopen.
          const p = NC.Player;
          const car = p && p.inCar;
          if (car && this._isCarInsideBodyShop(car)) this.bodyShop.dismissedCarId = car.id;
          else this.bodyShop.dismissedCarId = null;
        }
        // Exit-open flow (successful repaint) keeps the door open until the car leaves.
        // Otherwise keep the door CLOSED to block cops / keep the bay protected.
        if (!bs.exitOpen) {
          this._setBodyShopDoorClosed(true);
        } else {
          this._setBodyShopDoorClosed(false);
        }
      }
      this.activeShop = null;
      this._prompt = null;
      sfx('click');
      emit('shop:closed', { kind });
    },

    _refreshShopItems() {
      if (!this.activeShop) return;
      const kind = this.activeShop.kind;
      const fresh = this._buildShopState(kind);
      // preserve message
      fresh.message = this.activeShop.message || '';
      fresh.messageType = this.activeShop.messageType || 'info';
      this.activeShop = fresh;
    },

    shopAction(action, payload) {
      const shop = this.activeShop;
      if (!shop) return { ok:false, message:'Shop is closed.' };
      payload = payload || {};
      if (action === 'close') { this.closeShop(); return { ok:true }; }

      if (action === 'buyGun') {
        const def = WEAPON_DEFS.find(w => w.id === payload.weaponId);
        if (!def) return { ok:false, message:'Weapon not found.' };
        const item = (shop.items || []).find(i => i.action === 'buyGun' && i.payload && i.payload.weaponId === def.id) || this._gunShopItems().find(i => i.payload && i.payload.weaponId === def.id) || {};
        const price = item.price || 0;
        const P = NC.Player;
        if (!P) return { ok:false, message:'No player.' };
        // If same weapon equipped, sell ammo/reserve instead
        if (P.weapon && P.weapon.id === def.id) {
          const refillPrice = Math.max(25, Math.round(price * 0.2));
          if (refillPrice > 0 && !(NC.Wallet && NC.Wallet.spend(refillPrice, 'gun_ammo_refill'))) {
            shop.message = 'Not enough coins for ammo refill.'; shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
          }
          givePlayerAmmo(def.ammoPack || def.mag || 24);
          shop.message = 'Already equipped ' + def.name + '. Bought ammo refill (-' + refillPrice + 'c, +' + (def.ammoPack || def.mag || 24) + ').';
          shop.messageType = 'good'; sfx('pickup'); this._refreshShopItems();
          return { ok:true, message:shop.message };
        }
        if (!(NC.Wallet && NC.Wallet.spend(price, 'buy_gun_' + def.id))) {
          shop.message = 'Not enough coins for ' + def.name + '.'; shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
        }
        givePlayerWeapon(def);
        shop.message = 'Purchased ' + def.name + ' [' + (def.tier||'').toUpperCase() + ']. Ready to use.';
        shop.messageType = 'good';
        sfx('pickup');
        toast('Bought ' + def.name, { type:'info' });
        this._refreshShopItems();
        return { ok:true, message:shop.message };
      }

      if (action === 'buyAmmo') {
        const amount = Math.max(0, Math.round(+payload.amount || 0));
        if (!amount) return { ok:false, message:'Invalid ammo pack.' };
        // price lookup
        const item = (shop.items || []).find(i => i.action === 'buyAmmo' && i.payload && i.payload.amount === amount) || this._gunShopItems().find(i => i.action === 'buyAmmo' && i.payload && i.payload.amount === amount);
        const price = item ? item.price : Math.max(10, Math.round(amount * 1.5));
        if (!(NC.Wallet && NC.Wallet.spend(price, 'buy_ammo_' + amount))) {
          shop.message = 'Not enough coins for ammo.'; shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
        }
        givePlayerAmmo(amount);
        shop.message = 'Bought ammo +' + amount + '.';
        shop.messageType = 'good';
        sfx('pickup');
        this._refreshShopItems();
        return { ok:true, message:shop.message };
      }

      if (action === 'buyHeal') {
        const type = payload.type === 'big' ? 'big' : 'small';
        const count = Math.max(1, Math.round(+payload.count || 1));
        const item = (shop.items || []).find(i => i.action === 'buyHeal' && i.payload && i.payload.type === type) || this._medicShopItems().find(i => i.action === 'buyHeal' && i.payload && i.payload.type === type);
        const price = item ? item.price : (type === 'big' ? 60 : 35);
        const P = NC.Player;
        if (!P) return { ok:false, message:'No player.' };
        const max = type === 'big' ? (P.maxBigHeals || 3) : (P.maxSmallHeals || 5);
        const cur = type === 'big' ? (P.bigHeals || 0) : (P.smallHeals || 0);
        if (cur >= max) { shop.message = (type === 'big' ? 'Big' : 'Small') + ' heal slots full.'; shop.messageType='bad'; sfx('empty'); this._refreshShopItems(); return {ok:false,message:shop.message}; }
        if (!(NC.Wallet && NC.Wallet.spend(price, 'buy_heal_' + type))) {
          shop.message = 'Not enough coins.'; shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
        }
        if (typeof P.addHealItem === 'function') P.addHealItem(type, count);
        else {
          if (type === 'big') P.bigHeals = Math.min(max, (P.bigHeals||0) + count);
          else P.smallHeals = Math.min(max, (P.smallHeals||0) + count);
        }
        shop.message = 'Bought ' + (type === 'big' ? 'Big' : 'Small') + ' Heal x' + count + '.';
        shop.messageType = 'good';
        sfx('pickup');
        toast('Bought ' + (type === 'big' ? 'big' : 'small') + ' heal', { type:'pickup' });
        this._refreshShopItems();
        return { ok:true, message:shop.message };
      }

      if (action === 'buyArmor') {
        const amount = Math.max(0, Math.round(+payload.amount || 0));
        const fill = !!payload.fill;
        const item = (shop.items || []).find(i => i.action === 'buyArmor' && i.payload && i.payload.amount === amount && !!i.payload.fill === fill)
          || this._medicShopItems().find(i => i.action === 'buyArmor' && i.payload && i.payload.amount === amount && !!i.payload.fill === fill)
          || this._gunShopItems().find(i => i.action === 'buyArmor' && i.payload && i.payload.amount === amount && !!i.payload.fill === fill);
        const price = item ? item.price : (fill ? 140 : 80);
        const P = NC.Player;
        if (!P) return { ok:false, message:'No player.' };
        const maxArmor = P.maxArmor || 50;
        if ((P.armor || 0) >= maxArmor - 0.1) { shop.message = 'Armor already full.'; shop.messageType='bad'; sfx('empty'); this._refreshShopItems(); return {ok:false,message:shop.message}; }
        if (!(NC.Wallet && NC.Wallet.spend(price, 'buy_armor_' + amount))) {
          shop.message = 'Not enough coins for armor.'; shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
        }
        if (fill) {
          const need = Math.max(0, maxArmor - (P.armor || 0));
          givePlayerArmor(need);
          shop.message = 'Armor filled to max.';
        } else {
          givePlayerArmor(amount);
          shop.message = 'Bought armor +' + amount + '.';
        }
        shop.messageType = 'good';
        sfx('pickup');
        toast('Armor equipped', { type:'armor' });
        this._refreshShopItems();
        return { ok:true, message:shop.message };
      }

      if (action === 'buyCar') {
        const kind = String(payload.kind || 'sedan');
        const defs = (NC.CFG && NC.CFG.CAR_TYPES) || {};
        const def = defs[kind];
        if (!def) { shop.message = 'Car unavailable.'; shop.messageType='bad'; return {ok:false,message:shop.message}; }
        const item = this._dealerShopItems().find(i => i.payload && i.payload.kind === kind);
        const price = item ? item.price : 250;
        if (!(NC.Wallet && NC.Wallet.spend(price, 'buy_car_' + kind))) {
          shop.message = 'Not enough coins for ' + (def.name || kind) + '.'; shop.messageType='bad'; sfx('empty'); return {ok:false,message:shop.message};
        }
        const spot = this._findDealerSpawnSpot(kind);
        if (!spot) {
          // refund (direct restore; do not count as earnings)
          try {
            if (NC.Wallet) {
              NC.Wallet.coins = Math.max(0, Math.round((NC.Wallet.coins || 0) + price));
              if (NC.Events && NC.Events.emit) NC.Events.emit('coins:changed', { coins: NC.Wallet.coins, delta: price, reason: 'buy_car_refund' });
            }
          } catch(e) {}
          shop.message = 'No safe parking spot available. Refunded.'; shop.messageType='bad'; sfx('empty');
          this._refreshShopItems();
          return { ok:false, message:shop.message };
        }
        let car = null;
        try {
          if (NC.Vehicles && typeof NC.Vehicles.spawn === 'function') {
            car = NC.Vehicles.spawn({ kind, x: spot.x, y: spot.y, angle: spot.angle || 0, owner:'player', driver:null, name: def.name, tags:['owned','dealer','nosell'] });
          }
        } catch(e) { car = null; }
        if (!car) {
          try {
            if (NC.Wallet) {
              NC.Wallet.coins = Math.max(0, Math.round((NC.Wallet.coins || 0) + price));
              if (NC.Events && NC.Events.emit) NC.Events.emit('coins:changed', { coins: NC.Wallet.coins, delta: price, reason: 'buy_car_refund' });
            }
          } catch(e) {}
          shop.message = 'Could not deliver car. Refunded.'; shop.messageType='bad'; sfx('empty');
          this._refreshShopItems();
          return { ok:false, message:shop.message };
        }
        car._ownedByPlayer = true;
        car._nosell = true;
        car.owner = 'player';
        car.driver = null;
        car.tags = Array.isArray(car.tags) ? car.tags : [];
        if (car.tags.indexOf('owned') < 0) car.tags.push('owned');
        if (car.tags.indexOf('dealer') < 0) car.tags.push('dealer');
        if (car.tags.indexOf('nosell') < 0) car.tags.push('nosell');
        this._burst(car.x || spot.x, car.y || spot.y, '#6ee7ef', 16);
        shop.message = (def.name || kind) + ' delivered nearby. It\'s parked and ready.';
        shop.messageType = 'good';
        sfx('sale');
        toast('Bought ' + (def.name || kind), { type:'coin' });
        this._refreshShopItems();
        return { ok:true, message:shop.message, carId: car.id };
      }

      if (action === 'repairCar' || action === 'paintCar') {
        const car = this._bodyShopCar();
        if (!car || car.dead) { shop.message = 'Drive a car into the bay first.'; shop.messageType='bad'; sfx('empty'); this._refreshShopItems(); return {ok:false,message:shop.message}; }
        const P = NC.Player;
        if (!P || P.inCar !== car) { shop.message = 'Stay in the car inside the bay.'; shop.messageType='bad'; sfx('empty'); return {ok:false,message:shop.message}; }
        const bs = this.bodyShop || (this.bodyShop = { doorClosed:false, carId:null, repaired:false, cooldown:0 });
        const maxHp = isFinite(car.maxHp) && car.maxHp > 0 ? car.maxHp : ((car.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[car.kind] && CFG().CAR_TYPES[car.kind].hp) || 100);
        const repairedUnlocked = !!(bs.repaired && bs.carId === car.id);

        if (action === 'repairCar') {
          if (repairedUnlocked) { shop.message = 'Repair already paid. Choose a paint color below.'; shop.messageType='info'; this._refreshShopItems(); return {ok:false,message:shop.message}; }
          const price = BODY_SHOP_REPAIR_COST;
          if (!(NC.Wallet && NC.Wallet.spend(price, 'bodyshop_repair'))) {
            shop.message = 'Not enough coins (' + price + 'c needed for repair).'; shop.messageType='bad'; sfx('empty'); return { ok:false, message:shop.message };
          }
          car.maxHp = maxHp;
          car.hp = maxHp;
          bs.repaired = true;
          bs.carId = car.id;
          bs.doorClosed = true;
          this._burst(car.x || 0, car.y || 0, '#9fd7ff', 14);
          emit('car:repaired', { carId: car.id, kind: car.kind, repaired:true, painted:false, color: car.color, cost: price });
          shop.message = 'Repair complete (' + price + 'c). Now pick a color below to repaint and lose the cops.';
          shop.messageType = 'good';
          sfx('sale');
          toast('Repair complete - pick a color', { type:'info' });
          this._refreshShopItems();
          return { ok:true, message:shop.message, carId: car.id, repaired:true };
        }

        // paintCar: paint is its own purchase (5..50c) and does not include a repair.
        const extra = Math.max(0, Math.round(+payload.extra || 0));
        const color = payload.hex || payload.color || null;
        const colorName = payload.name || payload.colorId || 'new color';
        if (!color) { shop.message = 'Pick a color.'; shop.messageType='bad'; return {ok:false,message:shop.message}; }
        const paintCost = extra;
        if (paintCost > 0 && !(NC.Wallet && NC.Wallet.spend(paintCost, 'bodyshop_paint_' + (payload.colorId || 'color')))) {
          shop.message = 'Not enough coins for ' + colorName + ' (' + paintCost + 'c).';
          shop.messageType = 'bad'; sfx('empty'); return { ok:false, message:shop.message };
        }

        const beforeColor = car.color;
        try {
          car.color = color;
        } catch (e) {
          if (paintCost > 0) {
            try { if (NC.Wallet) { NC.Wallet.coins = Math.max(0, Math.round((NC.Wallet.coins || 0) + paintCost)); if (NC.Events && NC.Events.emit) NC.Events.emit('coins:changed', { coins: NC.Wallet.coins, delta: paintCost, reason: 'bodyshop_refund' }); } } catch(_e) {}
          }
          car.color = beforeColor;
          shop.message = 'Paint failed. Refunded.'; shop.messageType='bad'; this._refreshShopItems(); return {ok:false,message:shop.message};
        }

        this._burst(car.x || 0, car.y || 0, color, 18);
        emit('car:painted', { carId: car.id, kind: car.kind, color: car.color, colorName, cost: extra, totalCost: paintCost });

        // Main way to lose cops: repaint changes the car's look.
        try { if (NC.Police && typeof NC.Police.clear === 'function') NC.Police.clear('Pay N Spray'); } catch (e) {}
        try {
          if (NC.Police) {
            if ('heat' in NC.Police) NC.Police.heat = 0;
            if ('wanted' in NC.Police) NC.Police.wanted = 0;
            if ('stars' in NC.Police) NC.Police.stars = 0;
            if ('wantedLevel' in NC.Police) NC.Police.wantedLevel = 0;
          }
        } catch (e) {}
        try { if (typeof NC.Police?.setHeat === 'function') NC.Police.setHeat(0); } catch(e) {}
        this._escapeBonusArmed = false;
        this.hotLoot = 0;

        // Successful repaint is the ONLY action that clears cops/heat.
        // Open door for exit flow only; it will auto-close once the car leaves the bay.
        bs.exitOpen = true;
        bs.repaired = false;
        bs.carId = car.id;
        bs.dismissedCarId = car.id;
        this._setBodyShopDoorClosed(false);
        const costMsg = paintCost + 'c paint';
        shop.message = 'Painted ' + colorName + ' for ' + costMsg + '! Cops lost (0 stars). Door is open - drive out.';
        shop.messageType = 'good';
        sfx('sale');
        toast('Pay \'n\' Spray: 0 stars - drive out!', { type:'coin' });
        this._refreshShopItems();
        // Close popup after repaint so player can drive away immediately.
        const result = { ok:true, message:shop.message, carId: car.id, painted:true };
        this.closeShop({ cooldown: 4.0 });
        // Keep exit door open until the car actually leaves the bay (update() will close it).
        bs.exitOpen = true;
        bs.dismissedCarId = car.id;
        this._setBodyShopDoorClosed(false);
        this.bodyShop.cooldown = 4.0;
        return result;
      }

      shop.message = 'Unknown action.';
      shop.messageType = 'bad';
      return { ok:false, message:shop.message };
    },

    _findDealerSpawnSpot(kind) {
      const dealer = (this.shopSpots || []).find(s => s.kind === 'dealer') || { x:1860, y:860 };
      // Try a set of parking spots near dealer, preferring road-adjacent lot areas.
      const candidates = [
        {x: dealer.x + 90, y: dealer.y + 60, angle: 0},
        {x: dealer.x + 150, y: dealer.y + 60, angle: 0},
        {x: dealer.x - 90, y: dealer.y + 70, angle: Math.PI},
        {x: dealer.x + 90, y: dealer.y - 70, angle: 0},
        {x: dealer.x - 150, y: dealer.y + 60, angle: Math.PI},
        {x: dealer.x + 40, y: dealer.y + 120, angle: Math.PI/2},
        {x: dealer.x - 40, y: dealer.y + 120, angle: -Math.PI/2},
        {x: dealer.x + 210, y: dealer.y + 10, angle: 0},
        {x: dealer.x - 210, y: dealer.y + 10, angle: Math.PI}
      ];
      const carW = (NC.CFG && NC.CFG.CAR_TYPES && NC.CFG.CAR_TYPES[kind] && NC.CFG.CAR_TYPES[kind].w) || 46;
      const carH = (NC.CFG && NC.CFG.CAR_TYPES && NC.CFG.CAR_TYPES[kind] && NC.CFG.CAR_TYPES[kind].h) || 22;
      const radius = Math.max(carW, carH) * 0.55;
      for (const c of candidates) {
        const p = this._safeCarSpawnSpot(c.x, c.y, radius);
        if (p) return { x:p.x, y:p.y, angle:c.angle };
      }
      // radial fallback
      for (let i=0;i<24;i++) {
        const a = (i/24) * Math.PI * 2;
        const d = 90 + (i%4) * 28;
        const x = dealer.x + Math.cos(a) * d;
        const y = dealer.y + Math.sin(a) * d;
        const p = this._safeCarSpawnSpot(x, y, radius);
        if (p) return { x:p.x, y:p.y, angle:a };
      }
      return null;
    },

    _safeCarSpawnSpot(x, y, radius) {
      const C = NC.CFG || {};
      const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
      if (x < 120 || y < 120 || x > lr - 120 || y > lb - 120) return null;
      try { if (NC.World && NC.World.isWater && NC.World.isWater(x,y)) return null; } catch(e) {}
      try { if (NC.World && NC.World.pointInSolid && NC.World.pointInSolid(x,y)) return null; } catch(e) {}
      try { if (NC.World && NC.World.circleHits && NC.World.circleHits(x,y, radius || 28)) return null; } catch(e) {}
      // avoid placing directly on top of player
      try {
        const p = NC.Player && playerPos(NC.Player);
        if (p && Math.hypot(p.x-x,p.y-y) < 60) return null;
      } catch(e) {}
      // avoid overlap with other cars
      try {
        const list = (NC.Vehicles && NC.Vehicles.getAll) ? NC.Vehicles.getAll() : ((NC.Vehicles && NC.Vehicles.list) || []);
        for (const c of list) {
          if (!c || c.dead || c.removed) continue;
          if (Math.hypot((c.x||0)-x, (c.y||0)-y) < 70) return null;
        }
      } catch(e) {}
      // Nudge out of solids if resolveCircle exists
      try {
        if (NC.World && NC.World.resolveCircle) {
          const r = NC.World.resolveCircle(x,y, radius || 28);
          if (r && isFinite(r.x) && isFinite(r.y)) {
            if (!(NC.World.isWater && NC.World.isWater(r.x,r.y)) && !(NC.World.pointInSolid && NC.World.pointInSolid(r.x,r.y))) {
              // recheck car overlap
              let ok = true;
              const list = (NC.Vehicles && NC.Vehicles.getAll) ? NC.Vehicles.getAll() : ((NC.Vehicles && NC.Vehicles.list) || []);
              for (const c of list) { if (c && !c.dead && !c.removed && Math.hypot((c.x||0)-r.x,(c.y||0)-r.y) < 70) { ok=false; break; } }
              if (ok) return { x:r.x, y:r.y };
            }
          }
        }
      } catch(e) {}
      return { x, y };
    },

    _registerVaultMarker() {
      try {
        const W = NC.World;
        if (!W) return;
        const L = W.landmarks || W.LANDMARKS;
        if (!L || typeof L !== 'object') return;
        const vp = vaultPoint();
        if (!L.salVault) {
          L.salVault = { id: 'salVault', name: "Sal's Vault", kind: 'vault', x: vp.x, y: vp.y, r: vp.r, color: '#7fe38a', marker: { x: vp.x, y: vp.y, r: vp.r } };
        } else {
          L.salVault.x = vp.x; L.salVault.y = vp.y; L.salVault.marker = { x: vp.x, y: vp.y, r: vp.r };
        }
      } catch (e) {}
    },

    _rgba(color, a) {
      if (typeof color !== 'string') return 'rgba(255,255,255,' + (a == null ? 1 : a) + ')';
      if (color.indexOf('rgba(') === 0) return color;
      if (color.indexOf('rgb(') === 0) {
        const inner = color.slice(4, -1);
        return 'rgba(' + inner + ',' + (a == null ? 1 : a) + ')';
      }
      let h = color.replace('#', '').trim();
      if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
      if (h.length !== 6) return color;
      const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
      if (![r,g,b].every(n => isFinite(n))) return color;
      return 'rgba(' + r + ',' + g + ',' + b + ',' + (a == null ? 1 : a) + ')';
    },

    _getAccessibleCoins() {
      const wallet = Math.max(0, Math.round((NC.Wallet && NC.Wallet.coins) || 0));
      const vault = Math.max(0, Math.round(this.vaultBalance || 0));
      return { wallet, vault, max: Math.max(wallet, vault) };
    },

    getGarageState() {
      const g = this.garage || (this.garage = { doorClosed:false, storedCar:null, cooldown:0 });
      return {
        doorClosed: !!g.doorClosed,
        hasCar: !!g.storedCar,
        storedCar: g.storedCar ? Object.assign({}, g.storedCar) : null,
        cooldown: Math.max(0, g.cooldown || 0)
      };
    },

    getMilitaryState() {
      const m = this.military || {};
      const out = {};
      for (const id of ['militaryTank','militaryHeli']) {
        const z = m[id] || {};
        out[id] = { unlocked: !!z.unlocked, cooldown: Math.max(0, z.cooldown || 0) };
      }
      return out;
    },

    _getLandmark(id) {
      try {
        const W = NC.World;
        const L = W && (W.landmarks || W.LANDMARKS);
        if (L && L[id]) return L[id];
      } catch (e) {}
      // Fallbacks for known planned landmarks (keep aligned with src/core/world.js)
      const fallbacks = {
        garage: { id:'garage', name:"Mara's Garage", x:175, y:1190, r:120, entry:{x:332,y:1236,r:42}, marker:{x:170,y:1200,r:42}, park:{x:170,y:1200,angle:0}, interior:{x:70,y:1130,w:210,h:140} },
        bodyShop: { id:'bodyShop', name:"Dockside Fix & Paint", x:636, y:1151, r:130, entry:{x:704,y:1264,r:52}, marker:{x:704,y:1174,r:52}, bay:{x:664,y:1136,w:80,h:88}, door:{x:674,y:1218,w:60,h:8}, park:{x:704,y:1174,angle:-Math.PI/2} },
        militaryTank: { id:'militaryTank', name:'Fort Vesper Motor Pool', x:2730, y:140, r:220, gateEntry:{x:2488,y:156,r:46}, marker:{x:2488,y:156,r:46}, gate:{x:2520,y:120,w:6,h:72}, interior:{x:2740,y:140} },
        militaryHeli: { id:'militaryHeli', name:'Vesper Helipad', x:3260, y:1880, r:200, gateEntry:{x:3256,y:2098,r:40}, marker:{x:3256,y:2098,r:40}, gate:{x:3220,y:2058,w:72,h:6}, interior:{x:3260,y:1880} }
      };
      return fallbacks[id] || null;
    },

    _registerGarageMarker() {
      try {
        const W = NC.World; if (!W) return;
        const L = W.landmarks || W.LANDMARKS; if (!L || typeof L !== 'object') return;
        const g = this._getLandmark('garage');
        if (!g) return;
        const entry = g.entry || g.marker || { x:g.x, y:g.y, r:g.r||48 };
        // Map icon should mark the actual park/interior area, not the street entry.
        const park = g.park || (g.interior ? { x:g.interior.x + (g.interior.w||0)/2, y:g.interior.y + (g.interior.h||0)/2 } : null);
        const m = g.marker || park || entry;
        L.garage = Object.assign({}, L.garage || {}, {
          id:'garage', name:'Garage', kind:'garage', short:'GAR',
          x:m.x, y:m.y, r:m.r || 48, color:'#9fd7ff',
          marker:{x:m.x,y:m.y,r:m.r||48}, entry: entry, park:g.park || L.garage && L.garage.park, interior:g.interior || L.garage && L.garage.interior
        });
      } catch (e) {}
    },

    _registerMilitaryMarkers() {
      try {
        const W = NC.World; if (!W) return;
        const L = W.landmarks || W.LANDMARKS; if (!L || typeof L !== 'object') return;
        for (const id of ['militaryTank','militaryHeli']) {
          const lm = this._getLandmark(id);
          if (!lm) continue;
          const gate = lm.gateEntry || lm.entry || lm.marker || { x:lm.x, y:lm.y, r:lm.r||46 };
          const name = id === 'militaryTank' ? 'Tank Yard' : 'Heli Base';
          const short = id === 'militaryTank' ? 'TANK' : 'HELI';
          L[id] = Object.assign({}, L[id] || {}, {
            id, name, kind:'military', short, color:'#ff8e8e',
            x: gate.x, y: gate.y, r: gate.r || 46,
            marker:{x:gate.x,y:gate.y,r:gate.r||46}, gateEntry: gate,
            interior: lm.interior || (L[id] && L[id].interior)
          });
        }
      } catch (e) {}
    },

    syncWorldState() {
      // Safe to call after init/reset; keeps buildings visuals in sync with interaction state.
      try {
        const g = this.garage || {};
        if (NC.Buildings && typeof NC.Buildings.setGarageDoorClosed === 'function') {
          NC.Buildings.setGarageDoorClosed(!!(g.doorClosed && g.storedCar));
        }
      } catch (e) {}
      try {
        this._syncBodyShopDoor();
      } catch (e) {}
      try {
        if (NC.Buildings && typeof NC.Buildings.setMilitaryGateOpen === 'function') {
          NC.Buildings.setMilitaryGateOpen('militaryTank', !!(this.military && this.military.militaryTank && this.military.militaryTank.unlocked));
          NC.Buildings.setMilitaryGateOpen('militaryHeli', !!(this.military && this.military.militaryHeli && this.military.militaryHeli.unlocked));
        }
      } catch (e) {}
      this._registerGarageMarker();
      this._registerMilitaryMarkers();
      return this;
    },

    _isOwnedGarageCar(car) {
      if (!car || car.dead || car.removed) return false;
      if (car._nosell) return false;
      const tags = Array.isArray(car.tags) ? car.tags : [];
      if (tags.indexOf('nosell') >= 0) return false;
      if (tags.indexOf('police') >= 0 || car.owner === 'police') return false;
      if (tags.indexOf('mission') >= 0 || car.owner === 'story' || car.owner === 'mission') return false;
      if (car._ownedByPlayer) return true;
      if (tags.indexOf('owned') >= 0 || tags.indexOf('dealer') >= 0) return true;
      // Fallback: player-owned by owner field
      if (car.owner === 'player' && tags.indexOf('civilian') < 0) return true;
      return false;
    },

    _garageRect() {
      const g = this._getLandmark('garage') || {};
      const interior = g.interior || (NC.World && NC.World.landmarks && NC.World.landmarks.garage && NC.World.landmarks.garage.interior) || null;
      if (interior && isFinite(interior.x) && isFinite(interior.y)) {
        return { x: interior.x, y: interior.y, w: interior.w || 250, h: interior.h || 150 };
      }
      // Fallback around known garage point
      const entry = g.entry || { x:332, y:1236 };
      return { x: entry.x - 170, y: entry.y - 90, w: 300, h: 220 };
    },

    _isPointInRect(x, y, rect, pad) {
      pad = pad || 0;
      return !!(rect && x >= rect.x - pad && x <= rect.x + rect.w + pad && y >= rect.y - pad && y <= rect.y + rect.h + pad);
    },

    _isCarInsideGarage(car) {
      if (!car) return false;
      const rect = this._garageRect();
      return this._isPointInRect(car.x || 0, car.y || 0, rect, 26);
    },

    _getGarageEntry() {
      const g = this._getLandmark('garage') || {};
      const e = g.entry || g.marker || { x:332, y:1236, r:42 };
      return { x: e.x || 332, y: e.y || 1236, r: e.r || 42 };
    },

    _getGarageParkSpot() {
      const g = this._getLandmark('garage') || {};
      const p = g.park || { x:170, y:1190, angle:0 };
      return { x: isFinite(p.x) ? p.x : 170, y: isFinite(p.y) ? p.y : 1190, angle: isFinite(p.angle) ? p.angle : 0 };
    },

    _carDisplayName(car) {
      if (!car) return 'Car';
      const def = car.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[car.kind];
      return car.name || (def && def.name) || car.kind || 'Car';
    },

    _serializeCarForGarage(car) {
      if (!car) return null;
      try {
        if (NC.Vehicles && typeof NC.Vehicles.serializeCar === 'function') return NC.Vehicles.serializeCar(car);
      } catch (e) {}
      return {
        kind: car.kind,
        name: this._carDisplayName(car),
        color: car.color,
        hp: isFinite(car.hp) ? car.hp : undefined,
        maxHp: isFinite(car.maxHp) ? car.maxHp : undefined,
        angle: isFinite(car.angle) ? car.angle : 0,
        x: car.x, y: car.y,
        owner: car.owner || 'player',
        tags: Array.isArray(car.tags) ? car.tags.slice() : [],
        _ownedByPlayer: !!car._ownedByPlayer,
        _nosell: !!car._nosell
      };
    },

    _getNearestGarageEligibleCar(pos, maxDist) {
      const list = (NC.Vehicles && NC.Vehicles.getAll) ? NC.Vehicles.getAll() : ((NC.Vehicles && NC.Vehicles.list) || []);
      let best = null, bd = Infinity;
      for (const car of list) {
        if (!this._isOwnedGarageCar(car)) continue;
        const d = Math.hypot((car.x||0) - pos.x, (car.y||0) - pos.y);
        if (d <= maxDist && d < bd) { best = car; bd = d; }
      }
      return best;
    },

    storeGarageCar(car) {
      const g = this.garage || (this.garage = { doorClosed:false, storedCar:null, cooldown:0 });
      if (g.storedCar) { toast('Garage already has a car stored.', { type:'info' }); return false; }
      if (!car) return false;
      if (!this._isOwnedGarageCar(car)) { toast('Only your owned car can be stored.', { type:'bad' }); return false; }
      if (!this._isCarInsideGarage(car)) { toast('Drive the car inside the garage first.', { type:'info' }); return false; }
      const P = NC.Player;
      if (P && P.inCar === car) { toast('Exit the car inside the garage to store it.', { type:'info' }); return false; }

      const record = this._serializeCarForGarage(car);
      if (!record) return false;
      try { if (NC.Vehicles && NC.Vehicles.remove) NC.Vehicles.remove(car); } catch (e) {}
      g.storedCar = record;
      g.doorClosed = true;
      g.cooldown = 0.5;
      try { if (NC.Buildings && NC.Buildings.setGarageDoorClosed) NC.Buildings.setGarageDoorClosed(true); } catch (e) {}
      this._registerGarageMarker();
      emit('garage:stored', { car: record });
      sfx('sale');
      toast('Stored ' + (record.name || 'car') + ' in garage.', { type:'info' });
      return true;
    },

    retrieveGarageCar() {
      const g = this.garage || (this.garage = { doorClosed:false, storedCar:null, cooldown:0 });
      if (!g.storedCar) { toast('No car stored in garage.', { type:'info' }); return null; }
      const park = this._getGarageParkSpot();
      let spawnPos = this._safeCarSpawnSpot(park.x, park.y, 28) || { x: park.x, y: park.y };
      // If park is occupied, nudge outside/forward.
      if (!spawnPos) spawnPos = { x: park.x, y: park.y };
      let car = null;
      const rec = Object.assign({}, g.storedCar);
      try {
        if (NC.Vehicles && typeof NC.Vehicles.spawnStoredCar === 'function') {
          car = NC.Vehicles.spawnStoredCar(rec, { x: spawnPos.x, y: spawnPos.y, angle: park.angle });
        } else if (NC.Vehicles && typeof NC.Vehicles.spawn === 'function') {
          car = NC.Vehicles.spawn({ kind: rec.kind || 'sedan', x: spawnPos.x, y: spawnPos.y, angle: park.angle, owner:'player', driver:null, name: rec.name, tags: rec.tags || ['owned','dealer','nosell'] });
          if (car) {
            if (isFinite(rec.hp)) car.hp = rec.hp;
            if (isFinite(rec.maxHp)) car.maxHp = rec.maxHp;
            if (rec.color) car.color = rec.color;
            car._ownedByPlayer = true;
            car._nosell = rec._nosell !== false;
            car.owner = 'player';
          }
        }
      } catch (e) { car = null; }
      if (!car) { toast('Could not retrieve car here.', { type:'bad' }); return null; }
      g.storedCar = null;
      g.doorClosed = false;
      g.cooldown = 0.5;
      try { if (NC.Buildings && NC.Buildings.setGarageDoorClosed) NC.Buildings.setGarageDoorClosed(false); } catch (e) {}
      this._registerGarageMarker();
      emit('garage:retrieved', { carId: car.id, kind: car.kind });
      sfx('click');
      toast('Retrieved ' + this._carDisplayName(car) + ' from garage.', { type:'info' });
      return car;
    },

    _drawGarage(ctx, t, inView) {
      const e = this._getGarageEntry();
      const rect = this._garageRect();
      if (!inView(e.x, e.y, 180) && !inView(rect.x + rect.w/2, rect.y + rect.h/2, 220)) return;
      const g = this.garage || {};
      const stored = !!g.storedCar;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      // Icon/label at actual park/interior area (not entrance).
      const lm = this._getLandmark('garage') || {};
      const park = lm.park || { x: rect.x + rect.w * 0.45, y: rect.y + rect.h * 0.5 };
      const iconX = park.x;
      const iconY = park.y;
      const iconR = 34;
      ctx.save();
      // Garage bay outline (dashed rect removed - was confusing/wired)
      // Entry marker (subtle) stays at door so player sees where to drive in
      ctx.strokeStyle = stored ? 'rgba(126,227,138,' + (0.25 + pulse*0.12).toFixed(3) + ')' : 'rgba(159,215,255,' + (0.18 + pulse*0.1).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, (e.r || 42) * 0.7, 0, Math.PI*2); ctx.stroke();
      // icon at park area
      ctx.strokeStyle = stored ? 'rgba(126,227,138,' + (0.45 + pulse*0.25).toFixed(3) + ')' : 'rgba(159,215,255,' + (0.35 + pulse*0.2).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(iconX, iconY, iconR, 0, Math.PI*2); ctx.stroke();
      ctx.fillStyle = 'rgba(12,18,24,0.92)';
      ctx.strokeStyle = stored ? '#7fe38a' : '#9fd7ff';
      ctx.lineWidth = 2;
      this._roundRect(ctx, iconX - 18, iconY - 12, 36, 24, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = stored ? '#7fe38a' : '#9fd7ff';
      ctx.fillRect(iconX - 12, iconY - 2, 24, 8);
      ctx.fillRect(iconX - 9, iconY - 8, 18, 7);
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(iconX - 8, iconY + 8, 3, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(iconX + 8, iconY + 8, 3, 0, Math.PI*2); ctx.fill();
      // labels
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillStyle = stored ? '#9fffa8' : '#b9e3ff';
      ctx.fillText('GARAGE', iconX, iconY - iconR - 14);
      ctx.font = '9px sans-serif';
      ctx.fillStyle = 'rgba(236,229,213,0.9)';
      ctx.fillText(stored ? ('STORED: ' + ((g.storedCar && g.storedCar.name) || 'Car')) : 'EMPTY (1 CAR)', iconX, iconY + iconR + 14);
      ctx.restore();
    },

    _getMilitaryZone(zoneId) {
      const lm = this._getLandmark(zoneId);
      if (!lm) return null;
      const gate = lm.gateEntry || lm.entry || lm.marker || { x: lm.x, y: lm.y, r: lm.r || 46 };
      const name = zoneId === 'militaryTank' ? 'Tank Yard' : 'Heli Base';
      const label = zoneId === 'militaryTank' ? 'Tank Yard' : 'Heli Base';
      return { id: zoneId, name, label, gate: { x: gate.x, y: gate.y, r: gate.r || 46 }, interior: lm.interior || null };
    },

    _militaryAt(pos) {
      if (!pos) return null;
      for (const id of ['militaryTank','militaryHeli']) {
        const z = this._getMilitaryZone(id);
        if (!z) continue;
        const d = Math.hypot(pos.x - z.gate.x, pos.y - z.gate.y);
        if (d <= (z.gate.r || 46)) return z;
      }
      return null;
    },

    startMilitaryBreakIn(zoneId) {
      if (this.activeRobbery) return false;
      const zone = this._getMilitaryZone(zoneId);
      if (!zone) return false;
      const state = (this.military && this.military[zoneId]) || null;
      if (!state || state.unlocked) return false;
      if ((state.cooldown || 0) > 0) { toast('Security is still resetting (' + Math.ceil(state.cooldown) + 's).', { type:'info' }); return false; }
      const access = this._getAccessibleCoins();
      if (access.max < 700) { toast('Need 700 coins in wallet or vault to break in.', { type:'bad' }); sfx('empty'); return false; }
      const p = NC.Player;
      if (!p || p.inCar || p.alive === false) return false;
      const pos = playerPos(p);
      if (pos && Math.hypot(pos.x - zone.gate.x, pos.y - zone.gate.y) > (zone.gate.r + 10)) return false;
      const prof = {
        kind: 'military', tier: 'military', label: 'MILITARY BREAK-IN',
        timer: 22.0,
        intimidateNeeded: 45,
        intimidateGain: 28,
        scareGain: 1.2,
        scarePanicGain: 12,
        grabChunkRatio: 1.0,
        startHeat: 0.8,
        failHeat: 2.0,
        successHeat: 0.6,
        rewardMult: 0,
        grabLabel: 'Cut Gate / Breach',
        threatenLabel: 'Disable Guards',
        scareLabel: 'Create Distraction'
      };
      // Use robbery minigame UI/flow. Use nominal cashTotal as "breach progress"; no payout on success.
      const started = this._startRobberyMinigame({
        kind: 'military',
        id: zoneId,
        name: zone.name,
        x: zone.gate.x, y: zone.gate.y,
        reward: 100, // nominal progress units (not paid out for military)
        target: { id: zoneId, progress: 0, alarmed: true, _heistActive: true, kind:'military' },
        profile: prof,
        startMessage: 'Breach the ' + zone.name + ' gate. Use Threaten/Scare then Grab to cut through.',
        startToast: 'Break-in started: ' + zone.name,
        startHeatReason: 'Military break-in',
        startEvent: 'military:breakinStarted'
      });
      if (started && this.activeRobbery) {
        this.activeRobbery.militaryZoneId = zoneId;
        this.activeRobbery.zoneId = zoneId;
        // Keep cashTotal as progress units; finish handler will not pay for military.
        this.activeRobbery.message = 'Breach the ' + zone.name + ' gate. Use Threaten/Scare then Grab to cut through.';
        this.activeRobbery.statusText = this.activeRobbery.message;
      }
      return started;
    },

    _drawMilitary(ctx, t, inView) {
      for (const id of ['militaryTank','militaryHeli']) {
        const z = this._getMilitaryZone(id);
        if (!z) continue;
        const st = (this.military && this.military[id]) || { unlocked:false, cooldown:0 };
        if (!inView(z.gate.x, z.gate.y, 140)) continue;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.8 + z.gate.x * 0.01);
        const locked = !st.unlocked;
        const access = this._getAccessibleCoins();
        const canAfford = access.max >= 700;
        const color = st.unlocked ? '#7fe38a' : (canAfford ? '#ffbf6b' : '#ff7b7b');
        ctx.save();
        ctx.strokeStyle = this._rgba(color, 0.35 + pulse * 0.25);
        ctx.lineWidth = 2.5;
        ctx.setLineDash(locked ? [10,7] : []);
        ctx.beginPath(); ctx.arc(z.gate.x, z.gate.y, z.gate.r || 46, 0, Math.PI*2); ctx.stroke();
        ctx.setLineDash([]);
        // gate icon
        ctx.fillStyle = 'rgba(20,14,14,0.92)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        this._roundRect(ctx, z.gate.x - 18, z.gate.y - 14, 36, 28, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(z.gate.x - 10, z.gate.y - 8, 20, 16);
        ctx.fillStyle = '#1a1414';
        for (let i=-6;i<=6;i+=6) ctx.fillRect(z.gate.x + i - 1, z.gate.y - 8, 2, 16);
        // lock dot
        ctx.fillStyle = st.unlocked ? '#9fffa8' : '#ffd166';
        ctx.beginPath(); ctx.arc(z.gate.x, z.gate.y + 1, 2.5, 0, Math.PI*2); ctx.fill();

        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillStyle = color;
        ctx.fillText(id === 'militaryTank' ? 'TANK YARD' : 'HELI BASE', z.gate.x, z.gate.y - (z.gate.r||46) - 14);
        ctx.font = '9px sans-serif';
        ctx.fillStyle = 'rgba(236,229,213,0.9)';
        ctx.fillText(st.unlocked ? 'GATE UNLOCKED' : (canAfford ? '700c READY - BREAK IN' : 'LOCKED (NEED 700c)'), z.gate.x, z.gate.y + (z.gate.r||46) + 14);
        if (locked && (st.cooldown || 0) > 0) {
          ctx.fillStyle = 'rgba(255,160,160,0.9)';
          ctx.fillText('Cooldown ' + Math.ceil(st.cooldown) + 's', z.gate.x, z.gate.y + (z.gate.r||46) + 26);
        }
        ctx.restore();
      }
    },

    _bindEvents() {
      if (this._eventsBound) return;
      this._eventsBound = true;
      // Escape bonus: if player looted a store and then clears heat, grant small bonus.
      try {
        if (NC.Events && NC.Events.on) {
          NC.Events.on('police:heatCleared', () => {
            if (this._escapeBonusArmed && this.hotLoot > 0) {
              const bonus = 25;
              if (NC.Wallet && NC.Wallet.add) NC.Wallet.add(bonus, 'escape_bonus');
              toast('Clean getaway +' + bonus + ' coins', { type:'coin' });
              sfx('coin');
              this._escapeBonusArmed = false;
              this.hotLoot = 0;
            }
          });
        }
      } catch(e) {}
    },

    _buildBanks() {
      const src = (NC.World && Array.isArray(NC.World.BANKS) && NC.World.BANKS.length)
        ? NC.World.BANKS : FALLBACK_BANKS;
      const map = {};
      for (const s of src) {
        if (!s || !s.id) continue;
        const m = s.marker || {};
        map[s.id] = {
          id: s.id,
          name: s.name || s.id,
          reward: isFinite(s.reward) ? s.reward : 0,
          story: !!s.story,
          requiresMission: s.requiresMission || null,
          requiresAfter: s.requiresAfter || null,
          marker: {
            x: isFinite(m.x) ? m.x : 0,
            y: isFinite(m.y) ? m.y : 0,
            r: isFinite(m.r) && m.r > 0 ? m.r : 52
          },
          status: 'locked',
          progress: 0,
          alarmed: false
        };
      }
      // Guarantee the three canonical banks exist even if World data differs.
      for (const f of FALLBACK_BANKS) {
        if (!map[f.id]) {
          map[f.id] = {
            id: f.id, name: f.name, reward: f.reward, story: f.story,
            requiresMission: f.requiresMission, requiresAfter: f.requiresAfter,
            marker: { x: f.marker.x, y: f.marker.y, r: f.marker.r },
            status: 'locked', progress: 0, alarmed: false
          };
        }
      }
      this.banks = map;
      for (const id in this.banks) {
        const b = this.banks[id];
        b.status = this._isAvailable(b) ? 'available' : 'locked';
      }
      this._built = true;
    },

    _buildStores() {
      // Place robbery points at actual storefront entrances (south facade door/awning)
      // by scanning placed buildings. Fallback to fixed defs.
      const stores = [];
      const used = new Set();
      const sitePool = [];
      const siteSeen = new Set();
      const addSite = (def) => {
        if (!def) return null;
        const pos = this._safeStoreSpot(def.x, def.y, 70);
        const x = pos ? pos.x : def.x;
        const y = pos ? pos.y : def.y;
        const key = (def.id ? ('id:' + def.id) : '') + '|@' + Math.round(x / 12) + ',' + Math.round(y / 12);
        if (siteSeen.has(key)) return null;
        const site = {
          id: def.id || ('store_site_' + Math.round(x) + '_' + Math.round(y)),
          name: def.name || 'Store',
          x, y,
          reward: isFinite(def.reward) ? def.reward : 60,
          heat: isFinite(def.heat) ? def.heat : 0.6
        };
        siteSeen.add(key);
        sitePool.push(site);
        return site;
      };
      const addStore = (def) => {
        if (!def || !def.id || used.has(def.id)) return null;
        const site = addSite(def) || {
          id: def.id,
          name: def.name || 'Store',
          x: def.x, y: def.y,
          reward: isFinite(def.reward) ? def.reward : 60,
          heat: isFinite(def.heat) ? def.heat : 0.6
        };
        const x = site.x, y = site.y;
        const store = {
          id: def.id, name: site.name || def.name || 'Store', x, y,
          reward: isFinite(site.reward) ? site.reward : (isFinite(def.reward) ? def.reward : 60),
          heat: isFinite(site.heat) ? site.heat : (isFinite(def.heat) ? def.heat : 0.6),
          r: 42,
          progress: 0,
          looted: false,
          alarmed: false,
          cooldown: 0
        };
        stores.push(store);
        used.add(def.id);
        return store;
      };

      const buildingCandidates = [];
      try {
        const B = NC.Buildings;
        const list = (B && Array.isArray(B.list)) ? B.list : [];
        const storeKinds = { store:1, diner:1, pawn:1, motel:1 };
        for (const b of list) {
          if (!b || !storeKinds[b.kind]) continue;
          // south entrance: middle of south facade, just outside the building on sidewalk.
          const ex = b.x + (b.w || 0) / 2;
          const ey = b.y + (b.h || 0) + 18;
          buildingCandidates.push({ b, ex, ey });
        }
        // Deterministic spread order for initial picks, but keep every candidate in the pool.
        buildingCandidates.sort((a,b)=> (a.ex+a.ey*2) - (b.ex+b.ey*2));
        // Add all building entrances to pool first so respawns can use any other store building.
        for (const p of buildingCandidates) {
          const b = p.b;
          const kindName = b.kind === 'diner' ? 'Diner' : b.kind === 'pawn' ? 'Pawn Shop' : b.kind === 'motel' ? 'Motel Office' : 'Corner Store';
          const nm = (b.name && b.name.indexOf('—') >= 0) ? ((kindName + ' — ' + b.name.split('—').pop().trim())) : (b.name || kindName);
          addSite({
            id: 'store_' + b.kind + '_' + Math.round(b.x) + '_' + Math.round(b.y),
            name: nm,
            x: p.ex, y: p.ey,
            reward: b.kind === 'pawn' ? 80 : b.kind === 'motel' ? 70 : b.kind === 'diner' ? 60 : 55,
            heat: b.kind === 'pawn' ? 0.8 : 0.6
          });
        }

        const want = 7;
        const step = Math.max(1, Math.floor(buildingCandidates.length / want));
        let count = 0;
        for (let i = 0; i < buildingCandidates.length && count < want; i += step) {
          const p = buildingCandidates[i];
          const b = p.b;
          const kindName = b.kind === 'diner' ? 'Diner' : b.kind === 'pawn' ? 'Pawn Shop' : b.kind === 'motel' ? 'Motel Office' : 'Corner Store';
          const nm = (b.name && b.name.indexOf('—') >= 0) ? ((kindName + ' — ' + b.name.split('—').pop().trim())) : (b.name || kindName);
          addStore({
            id: 'store_' + b.kind + '_' + Math.round(b.x) + '_' + Math.round(b.y),
            name: nm,
            x: p.ex, y: p.ey,
            reward: b.kind === 'pawn' ? 80 : b.kind === 'motel' ? 70 : b.kind === 'diner' ? 60 : 55,
            heat: b.kind === 'pawn' ? 0.8 : 0.6
          });
          count++;
        }
      } catch(e) {}

      // Ensure fallback/landmark-flavored stores exist if scan yielded too few.
      for (const s of STORE_DEFS) {
        if (stores.length >= 7) break;
        addStore(s);
      }
      // Final safety: if still empty, use fixed defs.
      if (!stores.length) {
        for (const s of STORE_DEFS) addStore(s);
      }
      // Always include fallback defs in the site pool so rotation works even on sparse maps.
      for (const s of STORE_DEFS) addSite(s);

      this.stores = stores;
      this._storeSitePool = sitePool;
    },

    _safeStoreSpot(x, y, tries) {
      tries = tries || 50;
      const ok = (px, py) => {
        const C = NC.CFG || {};
        const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
        if (px < 90 || py < 90 || px > lr - 90 || py > lb - 90) return false;
        try { if (NC.World && NC.World.isWater && NC.World.isWater(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.pointInSolid && NC.World.pointInSolid(px,py)) return false; } catch(e) {}
        try { if (NC.World && NC.World.circleHits && NC.World.circleHits(px,py,14)) return false; } catch(e) {}
        // Avoid being directly on road center (sidewalks fine for storefront feel).
        try { if (NC.World && NC.World.isRoad && NC.World.isRoad(px,py)) return false; } catch(e) {}
        return true;
      };
      if (ok(x,y)) return {x,y};
      for (let i=0;i<tries;i++) {
        const a=Math.random()*Math.PI*2, d=10+i*3;
        const nx=x+Math.cos(a)*d, ny=y+Math.sin(a)*d;
        if (ok(nx,ny)) return {x:nx,y:ny};
      }
      // Try nudging north (up onto sidewalk) since entrances face south.
      for (let i=1;i<10;i++) { const nx=x, ny=y-i*10; if (ok(nx,ny)) return {x:nx,y:ny}; }
      try {
        if (NC.World && NC.World.resolveCircle) {
          const r = NC.World.resolveCircle(x,y,14);
          if (r && ok(r.x,r.y)) return {x:r.x,y:r.y};
        }
      } catch(e) {}
      return {x,y};
    },

    _getStoreSitePool() {
      if (Array.isArray(this._storeSitePool) && this._storeSitePool.length) return this._storeSitePool;
      // Fallback: derive pool from current stores + static defs (robust if pool missing).
      const pool = [];
      const seen = new Set();
      const add = (def) => {
        if (!def) return;
        const x = isFinite(def.x) ? def.x : null;
        const y = isFinite(def.y) ? def.y : null;
        if (x === null || y === null) return;
        const key = Math.round(x / 12) + ',' + Math.round(y / 12) + '|' + String(def.id || def.name || '');
        if (seen.has(key)) return;
        seen.add(key);
        pool.push({
          id: def.id || ('store_site_' + Math.round(x) + '_' + Math.round(y)),
          name: def.name || 'Store',
          x, y,
          reward: isFinite(def.reward) ? def.reward : 60,
          heat: isFinite(def.heat) ? def.heat : 0.6
        });
      };
      if (Array.isArray(this.stores)) for (const s of this.stores) add(s);
      for (const s of STORE_DEFS) add(s);
      this._storeSitePool = pool;
      return pool;
    },

    _respawnReplacementStore(lootedStore) {
      if (!lootedStore || !Array.isArray(this.stores)) return false;
      const pool = this._getStoreSitePool();
      if (!pool.length) return false;

      const sameSpot = (a, b) => {
        if (!a || !b) return false;
        const ax = isFinite(a.x) ? a.x : 0, ay = isFinite(a.y) ? a.y : 0;
        const bx = isFinite(b.x) ? b.x : 0, by = isFinite(b.y) ? b.y : 0;
        return Math.hypot(ax - bx, ay - by) < 40;
      };

      // Avoid sites occupied by any other store slot (active or inactive) to prevent duplicate markers.
      const occupiedByOther = (site) => this.stores.some(s => s && s !== lootedStore && sameSpot(s, site));
      const occupiedByActiveOther = (site) => this.stores.some(s => s && s !== lootedStore && !s.looted && (s.cooldown || 0) <= 0 && sameSpot(s, site));

      // Prefer sites not at same spot and not occupied by any other store.
      let candidates = pool.filter(site => !sameSpot(site, lootedStore) && !occupiedByOther(site));
      // Fallback: allow sites not occupied by an active store (could reuse an inactive slot location).
      if (!candidates.length) candidates = pool.filter(site => !sameSpot(site, lootedStore) && !occupiedByActiveOther(site));
      // Last resort (very limited sites): any different site.
      if (!candidates.length) candidates = pool.filter(site => !sameSpot(site, lootedStore));
      // Absolute fallback (single-site map): reuse same site after a short cooldown.
      if (!candidates.length) candidates = pool.slice();

      if (!candidates.length) return false;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];

      // Reuse the looted store slot so we don't grow the list; relocate it to the new site and reactivate.
      // This keeps markers/prompts working (same store object/shape) and ensures no store drought.
      const oldX = lootedStore.x, oldY = lootedStore.y;
      lootedStore.id = pick.id || lootedStore.id || ('store_' + Math.round(pick.x) + '_' + Math.round(pick.y));
      lootedStore.name = pick.name || lootedStore.name || 'Store';
      lootedStore.x = pick.x;
      lootedStore.y = pick.y;
      lootedStore.reward = isFinite(pick.reward) ? pick.reward : (isFinite(lootedStore.reward) ? lootedStore.reward : 60);
      lootedStore.heat = isFinite(pick.heat) ? pick.heat : (isFinite(lootedStore.heat) ? lootedStore.heat : 0.6);
      lootedStore.r = isFinite(lootedStore.r) ? lootedStore.r : 42;
      lootedStore.progress = 0;
      lootedStore.looted = false;
      lootedStore.alarmed = false;
      lootedStore.cooldown = 0;

      // If by bad luck we picked the same spot (only-one-site fallback), keep it available after a short delay
      // rather than immediately reusing the exact same entrance.
      if (Math.hypot((oldX||0) - lootedStore.x, (oldY||0) - lootedStore.y) < 1) {
        lootedStore.cooldown = 8;
      }

      try { if (NC.World && NC.World.invalidateStoreCache) NC.World.invalidateStoreCache(); } catch (e) {}
      try { if (this.syncWorldState) this.syncWorldState(); } catch (e) {}
      emit('store:respawned', { id: lootedStore.id, name: lootedStore.name, x: lootedStore.x, y: lootedStore.y });
      return true;
    },

    _isAvailable(bank) {
      if (!bank || bank.status === 'robbed') return false;
      const story = NC.Story;
      if (bank.requiresMission) {
        // e.g. firstMeridian: only while M3 is active.
        return !!(story && typeof story.isMissionActive === 'function' &&
          story.isMissionActive(bank.requiresMission));
      }
      if (bank.id === 'firstMeridian') {
        return !!(story && typeof story.isMissionActive === 'function' &&
          story.isMissionActive('m3'));
      }
      if (bank.requiresAfter) {
        // e.g. vesperTrust: past M1. No Story module -> allow (per spec).
        if (story && typeof story.hasCompleted === 'function') {
          return !!story.hasCompleted(bank.requiresAfter);
        }
        return true;
      }
      if (bank.id === 'vesperTrust') {
        if (story && typeof story.hasCompleted === 'function') return !!story.hasCompleted('m1');
        return true;
      }
      return true; // harborSavings and anything unrestricted
    },

    getBanks() {
      if (!this._built) this._buildBanks();
      for (const id in this.banks) {
        const b = this.banks[id];
        if (b.status !== 'robbed') b.status = this._isAvailable(b) ? 'available' : 'locked';
      }
      return this.banks;
    },

    // ------------------------------------------------------------- pickups
    _spawnPickup(kind, x, y, opts) {
      opts = opts || {};
      const pos = nudgeToSafe(x, y, 40);
      if (!pos) return null;
      const p = {
        id: 'pk_' + (this._pickupUid++),
        kind: kind, // 'weapon'|'ammo'|'armor'|'health'
        x: pos.x, y: pos.y,
        r: kind === 'weapon' ? 18 : 15,
        alive: true,
        bob: Math.random() * Math.PI * 2,
      };
      if (kind === 'weapon') {
        const def = opts.weaponDef || WEAPON_DEFS[0];
        p.weaponId = def.id;
        p.name = def.name;
        p.tier = def.tier;
        p.color = def.color || TIER_COLORS[def.tier] || '#fff';
      } else if (kind === 'ammo') {
        p.amount = opts.amount || 24;
        p.name = 'Ammo Pack';
        p.color = '#f2b24b';
      } else if (kind === 'armor') {
        p.amount = opts.amount || 35;
        p.name = 'Body Armor';
        p.color = '#6ee7ef';
      } else if (kind === 'health') {
        p.amount = opts.amount || 25;
        p.name = p.amount >= 50 ? 'Big Medkit' : 'Medkit';
        p.color = '#66f28a';
        p.r = p.amount >= 50 ? 17 : 14;
      }
      this.pickups.push(p);
      return p;
    },

    _spawnInitialPickups() {
      // Random world loot spawns are intentionally disabled.
      // Guns, ammo, armor, and healing items are purchased from shops now.
      // Keep the pickups array/system functional for any future scripted pickups.
      this.pickups = [];
      this._pickupUid = 1;

      // Fixed easter-egg pickup: Legendary gun at the far end of an
      // existing dock going into the ocean (south dock at x=700, near Sal's Lane /
      // Dockside Drive side of the map), on walkable dock surface.
      try {
        const base = WEAPON_DEFS.find(w => w.id === 'magnum') || WEAPON_DEFS[WEAPON_DEFS.length - 1];
        if (base) {
          const def = {
            ...base,
            // Clone magnum stats but make this pickup clearly Legendary tier.
            id: 'magnum',
            name: 'Legendary Vesper Magnum',
            tier: 'legendary',
            tierRank: 3,
            color: TIER_COLORS.legendary,
            // Keep strong magnum stats.
            damage: base.damage,
            mag: base.mag,
            fireRate: base.fireRate,
            bulletSpeed: base.bulletSpeed,
            spread: base.spread,
            ammoPack: base.ammoPack,
            reserveMax: Math.max(64, (base.ammoPack || 16) * 4),
            ammoCapacity: Math.max(64, (base.ammoPack || 16) * 4)
          };
          const ex = 700, ey = 2748; // far end tip of existing south dock (at x=700)
          const onDock = NC.World && NC.World.isOnDock ? NC.World.isOnDock(ex, ey, 0) : true;
          const inWater = NC.World && NC.World.isWater ? NC.World.isWater(ex, ey) : false;
          if (onDock && !inWater) {
            this.pickups.push({
              id: 'pk_easter_legendary',
              kind: 'weapon',
              x: ex, y: ey,
              r: 20,
              alive: true,
              bob: Math.random() * Math.PI * 2,
              weaponId: def.id,
              weaponDef: def,
              name: def.name,
              tier: def.tier,
              color: def.color || TIER_COLORS.legendary || '#f2b24b',
              legendaryEasterEgg: true
            });
          }
        }
      } catch (e) {}
    },

    _randomPickupSpot() {
      const C = NC.CFG || {};
      const lr = C.LAND_RIGHT || 3480, lb = C.LAND_BOTTOM || 2480;
      for (let i = 0; i < 60; i++) {
        const x = 120 + Math.random() * Math.max(200, lr - 240);
        const y = 120 + Math.random() * Math.max(200, lb - 240);
        const p = nudgeToSafe(x, y, 25);
        if (p) return p;
      }
      return null;
    },

    _spawnSmallHealthPickups(count) {
      const want = Math.max(0, Math.round(+count || 0));
      for (let i = 0; i < want; i++) this._spawnSmallHealthPickup();
    },

    _spawnSmallHealthPickup() {
      const aliveSmall = this.pickups.filter(p => p && p.alive && p.kind === 'health' && (p.amount || 0) < 50).length;
      if (aliveSmall >= 3) return null;
      const spot = this._randomPickupSpot();
      if (!spot) return null;
      return this._spawnPickup('health', spot.x, spot.y, { amount: 25 });
    },

    _spawnBigHealthPickup() {
      const aliveBig = this.pickups.some(p => p && p.alive && p.kind === 'health' && (p.amount || 0) >= 50);
      if (aliveBig) return null;
      const spot = this._randomPickupSpot();
      if (!spot) return null;
      return this._spawnPickup('health', spot.x, spot.y, { amount: 50 });
    },

    _pickupAt(x,y, maxDist) {
      let best=null, bestD=Infinity;
      for (const p of this.pickups) {
        if (!p.alive) continue;
        const d = Math.hypot(x-p.x, y-p.y);
        if (d <= maxDist && d < bestD) { best=p; bestD=d; }
      }
      return best;
    },

    _collectPickup(p) {
      if (!p || !p.alive) return false;
      const P = NC.Player; if (!P) return false;
      ensurePlayerWeaponSystem();
      if (p.kind === 'weapon') {
        const def = p.weaponDef || WEAPON_DEFS.find(w => w.id === p.weaponId) || WEAPON_DEFS[0];
        givePlayerWeapon(def);
        const tierLabel = String(def.tier || p.tier || 'common').toUpperCase();
        const nameLabel = def.name || p.name || 'Weapon';
        toast('Picked up ' + nameLabel + ' [' + tierLabel + ']', { type:'info' });
        sfx('pickup');
        this._burst(p.x, p.y, def.color || TIER_COLORS[def.tier] || p.color || '#fff', 10);
      } else if (p.kind === 'ammo') {
        givePlayerAmmo(p.amount || 24);
        toast('Ammo +' + (p.amount||24), { type:'info' });
        sfx('pickup');
        this._burst(p.x, p.y, '#f2b24b', 8);
      } else if (p.kind === 'armor') {
        givePlayerArmor(p.amount || 35);
        toast('Armor +' + (p.amount||35), { type:'info' });
        sfx('pickup');
        this._burst(p.x, p.y, '#6ee7ef', 8);
      } else if (p.kind === 'health') {
        const amt = Math.max(0, Math.round(+p.amount || 25));
        givePlayerHealth(amt);
        toast('Health +' + amt, { type:'info' });
        sfx('pickup');
        this._burst(p.x, p.y, '#66f28a', 10);
      }
      p.alive = false;
      emit('pickup:collected', { kind:p.kind, id:p.id, name:p.name, tier:p.tier||null, amount:p.amount||0 });

      // No automatic random respawn: buyable items come from shops.
      return true;
    },

    // Pure prompt computation (no side effects); update() stores the result.
    _computePrompt() {
      if (!isPlaying()) return null;
      if (this.isBusy()) return null;
      const p = NC.Player;
      if (!p) return null;
      // Car sale (in car at Sal's) takes precedence.
      const sale = this._saleContext();
      if (sale) {
        const dmg = sale.cond < 0.99 ? ' (damaged ' + Math.round(sale.cond * 100) + '%)' : '';
        return { key: 'E', text: 'Sell ' + sale.name + ' — ' + sale.price + ' coins' + dmg };
      }

      // Drive-in garage/bodyshop hints while in car.
      if (p.inCar && p.alive !== false) {
        const car = p.inCar;
        if (car && !car.dead) {
          if (this._isCarInsideBodyShop(car)) {
            return { key: 'E', text: 'Fix & Paint (drive-in) — repair ' + BODY_SHOP_REPAIR_COST + 'c, paint ' + BODY_SHOP_PAINT_MIN + '-' + BODY_SHOP_PAINT_MAX + 'c', hold:false, progress:0 };
          }
          if (this._isOwnedGarageCar(car) && this._isCarInsideGarage(car)) {
            const g = this.garage || {};
            if (g.storedCar) return { key: null, text: 'Garage full (1 car max). Drive out.', hold:false, progress:0, _hint:true };
            return { key: null, text: 'Park inside and exit, then press E to store car', hold:false, progress:0, _hint:true };
          }
        }
      }

      // On-foot prompts.
      if (!p.inCar && p.alive !== false) {
        const pos = playerPos(p);
        if (pos) {
          const b = this._bankAt(pos.x, pos.y, true);
          if (b) return { key: 'E', text: 'Hold to crack the vault', hold: true, progress: b.progress || 0 };
          const store = this._storeAt(pos.x, pos.y);
          if (store && !store.looted && (store.cooldown || 0) <= 0) {
            return { key: 'E', text: 'Rob ' + store.name + ' (+' + store.reward + ')', hold: false, progress: 0 };
          }

          // Garage (on foot)
          const ge = this._getGarageEntry();
          if (Math.hypot(pos.x - ge.x, pos.y - ge.y) <= (ge.r || 42) + 10) {
            const g = this.garage || {};
            if (g.storedCar) {
              return { key:'E', text: 'Open garage & retrieve ' + ((g.storedCar && g.storedCar.name) || 'car'), hold:false, progress:0 };
            }
            // If an eligible owned car is parked inside, allow storing.
            const parked = this._getNearestGarageEligibleCar({ x:(this._garageRect().x + this._garageRect().w/2), y:(this._garageRect().y + this._garageRect().h/2) }, 260);
            if (parked && this._isCarInsideGarage(parked) && !(NC.Player && NC.Player.inCar === parked)) {
              return { key:'E', text: 'Store ' + this._carDisplayName(parked) + ' in garage (1 car)', hold:false, progress:0 };
            }
            return { key:null, text: 'Garage empty — drive an owned car inside, exit, then press E', hold:false, progress:0, _hint:true };
          }

          // Military gates
          const mz = this._militaryAt(pos);
          if (mz) {
            const st = (this.military && this.military[mz.id]) || { unlocked:false, cooldown:0 };
            if (st.unlocked) {
              return { key:null, text: mz.name + ' gate unlocked', hold:false, progress:0, _hint:true };
            }
            const access = this._getAccessibleCoins();
            if (access.max < 700) {
              return { key:null, text: mz.name + ' locked — need 700c in wallet or vault (' + access.max + '/700)', hold:false, progress:0, _hint:true };
            }
            if ((st.cooldown || 0) > 0) {
              return { key:null, text: mz.name + ' security resetting (' + Math.ceil(st.cooldown) + 's)', hold:false, progress:0, _hint:true };
            }
            return { key:'E', text: 'Break into ' + mz.name + ' (minigame) — 700c required', hold:false, progress:0 };
          }

          const vp = this._vaultAt(pos.x, pos.y);
          if (vp) return { key: 'E', text: this._vaultPromptText(), hold: false, progress: 0 };
          const shopSpot = this._shopAt(pos.x, pos.y);
          if (shopSpot && shopSpot.kind !== 'bodyshop') return { key:'E', text: shopSpot.prompt || ('Enter ' + (shopSpot.name || 'Shop')), hold:false, progress:0 };
          const pk = this._pickupAt(pos.x, pos.y, PICKUP_RADIUS);
          if (pk) {
            const label = pk.kind === 'weapon' ? ('Pick up ' + pk.name + ' [' + (pk.tier||'').toUpperCase() + ']') :
                          pk.kind === 'armor' ? ('Pick up Body Armor (+' + pk.amount + ')') :
                          pk.kind === 'health' ? ('Pick up ' + ((pk.amount||0) >= 50 ? 'Big Heal' : 'Heal') + ' (+' + (pk.amount||25) + ' HP)') :
                          ('Pick up Ammo (+' + pk.amount + ')');
            return { key: 'E', text: label, hold: false, progress: 0 };
          }
          // Car entry hint (do not consume; Player handles actual entry).
          const nearCar = this._nearestEnterableCar(pos.x, pos.y, 72);
          if (nearCar) {
            const occupied = !!(nearCar.driver && nearCar.driver !== 'player');
            const nm = nearCar.name || (nearCar.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[nearCar.kind] && CFG().CAR_TYPES[nearCar.kind].name) || 'Car';
            return { key: 'E', text: (occupied ? 'Jack ' : 'Enter ') + nm, hold: false, progress: 0, _hint:true };
          }
        }
      }
      return null;
    },

    getPrompt() {
      return this._prompt || this._computePrompt();
    },

    _nearestEnterableCar(x,y,maxDist) {
      try {
        if (NC.Vehicles && NC.Vehicles.getNearest) {
          return NC.Vehicles.getNearest(x,y,maxDist, function(c){ return c && !c.dead && !c.removed; });
        }
        if (NC.Vehicles && NC.Vehicles.getAll) {
          const all = NC.Vehicles.getAll() || [];
          let best=null, bd=Infinity;
          for (const c of all) {
            if (!c || c.dead || c.removed) continue;
            const d = Math.hypot((c.x||0)-x,(c.y||0)-y);
            if (d<=maxDist && d<bd) { best=c; bd=d; }
          }
          return best;
        }
      } catch(e) {}
      return null;
    },

    // Live, sellable car context, or null. {car,name,price,x,y}
    _saleContext() {
      const p = NC.Player;
      if (!p || !p.inCar) return null;
      const car = p.inCar;
      if (!car || car.dead) return null;
      if (typeof car.hp === 'number' && car.hp <= 0) return null;
      const tags = Array.isArray(car.tags) ? car.tags : [];
      if (tags.indexOf('nosell') >= 0) return null;
      if (car._nosell || car._ownedByPlayer) return null;
      const cx = isFinite(car.x) ? car.x : (playerPos(p) || {}).x;
      const cy = isFinite(car.y) ? car.y : (playerPos(p) || {}).y;
      if (!isFinite(cx) || !isFinite(cy)) return null;
      const z = salZone();
      const r = isFinite(z.r) && z.r > 0 ? z.r : 95;
      if (Math.hypot(cx - z.x, cy - z.y) > r) return null;
      let basePrice = 0;
      if (isFinite(car.value)) basePrice = Math.round(car.value);
      else if (car.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[car.kind] &&
               isFinite(CFG().CAR_TYPES[car.kind].value)) {
        basePrice = Math.round(CFG().CAR_TYPES[car.kind].value);
      }
      basePrice = Math.max(0, basePrice);
      const maxHp = (isFinite(car.maxHp) && car.maxHp > 0)
        ? car.maxHp
        : ((car.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[car.kind] && CFG().CAR_TYPES[car.kind].hp) || 100);
      const hp = isFinite(car.hp) ? clamp(car.hp, 0, maxHp) : maxHp;
      const cond = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 1;
      // Damaged car = less coins: pristine 100%, wrecked-but-sellable down to 25%.
      const price = Math.max(basePrice > 0 ? 1 : 0, Math.round(basePrice * (0.25 + 0.75 * cond)));
      const typeName = car.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[car.kind]
        ? CFG().CAR_TYPES[car.kind].name : null;
      const name = car.name || typeName || 'Car';
      return { car, name, price, basePrice, cond, x: cx, y: cy };
    },

    _bankAt(x, y, availableOnly) {
      if (!this._built) this._buildBanks();
      let best = null, bestD = Infinity;
      for (const id in this.banks) {
        const b = this.banks[id];
        if (b.status === 'robbed') continue;
        const d = Math.hypot(x - b.marker.x, y - b.marker.y);
        const r = b.marker.r || 52;
        if (d > r) continue;
        if (availableOnly && this._isAvailable(b) === false) continue;
        if (d < bestD) { bestD = d; best = b; }
      }
      return best;
    },

    _storeAt(x, y) {
      let best=null, bestD=Infinity;
      for (const s of this.stores) {
        if (s.looted) continue;
        const d = Math.hypot(x-s.x, y-s.y);
        if (d <= (s.r||44) && d < bestD) { best=s; bestD=d; }
      }
      return best;
    },

    // ------------------------------------------------------- robbery minigames (stores + banks)
    startStoreRobbery(store) {
      if (this.activeRobbery) return false;
      const p = NC.Player;
      if (!p || p.inCar || p.alive === false) return false;
      // Accept store object, store id, or null (use nearest store).
      if (!store || typeof store === 'string') {
        const sid = (typeof store === 'string') ? store : null;
        if (sid) store = this.stores.find(s => s.id === sid) || null;
        if (!store) {
          const pos = playerPos(p);
          if (pos) store = this._storeAt(pos.x, pos.y);
        }
      }
      if (!store || store.looted) return false;
      const pos = playerPos(p);
      if (pos && Math.hypot(pos.x - store.x, pos.y - store.y) > ((store.r || 44) + 20)) return false;
      const prof = storeProfile(store);
      return this._startRobberyMinigame({
        kind: 'store',
        id: store.id,
        name: store.name || 'Store',
        x: store.x, y: store.y,
        reward: isFinite(store.reward) ? store.reward : 60,
        target: store,
        profile: prof,
        startMessage: 'You burst in. The clerk freezes. Decide fast.',
        startToast: 'Robbery started: ' + (store.name || 'Store'),
        startHeatReason: 'Store robbery',
        startEvent: 'store:robberyStarted'
      });
    },

    startBankRobbery(bank) {
      if (this.activeRobbery) return false;
      const p = NC.Player;
      if (!p || p.inCar || p.alive === false) return false;
      if (!bank || typeof bank === 'string') {
        const bid = (typeof bank === 'string') ? bank : null;
        if (bid) bank = this.banks[bid] || null;
        if (!bank) {
          const pos = playerPos(p);
          if (pos) bank = this._bankAt(pos.x, pos.y, true);
        }
      }
      if (!bank || bank.status === 'robbed' || !this._isAvailable(bank)) return false;
      const pos = playerPos(p);
      const m = bank.marker || {x:bank.x,y:bank.y,r:52};
      if (pos && Math.hypot(pos.x - m.x, pos.y - m.y) > ((m.r || 52) + 10)) return false;
      const prof = bankRobberyProfile(bank);
      return this._startRobberyMinigame({
        kind: 'bank',
        id: bank.id,
        name: bank.name || 'Bank',
        x: m.x, y: m.y,
        reward: isFinite(bank.reward) ? bank.reward : 140,
        target: bank,
        profile: prof,
        startMessage: prof.tier === 'big'
          ? 'You hit the vault room. This is the big one — move fast and keep control.'
          : (prof.tier === 'medium'
            ? 'You breach the bank floor. Security is tight — control the room before grabbing cash.'
            : 'Small bank, nervous teller. Keep it calm and grab the cash.'),
        startToast: 'Bank heist started: ' + (bank.name || 'Bank'),
        startHeatReason: 'Bank robbery',
        startEvent: 'bank:heistStarted'
      });
    },

    _startRobberyMinigame(opts) {
      const prof = opts.profile || storeProfile({});
      const total = Math.max(20, Math.round((isFinite(opts.reward) ? opts.reward : 60) * (prof.rewardMult || 1)));
      const timer = isFinite(prof.timer) ? prof.timer : 22.0;
      const kind = opts.kind || 'store';
      const name = opts.name || (kind === 'bank' ? 'Bank' : 'Store');
      this.activeRobbery = {
        active: true,
        kind: kind,
        storeId: opts.id,
        bankId: kind === 'bank' ? opts.id : null,
        id: opts.id,
        name: name,
        storeName: name,
        targetName: name,
        x: opts.x, y: opts.y,
        reward: total,
        cashTotal: total,
        cashMax: total,
        cash: 0,
        cashGrabbed: 0,
        loot: 0,
        timer: timer,
        maxTimer: timer,
        timerMax: timer,
        duration: timer,
        intimidation: 0,
        threat: 0,
        civilians: kind === 'bank' ? (prof.tier === 'big' ? 5 : (prof.tier === 'medium' ? 4 : 3)) : 3,
        crowd: kind === 'bank' ? (prof.tier === 'big' ? 5 : (prof.tier === 'medium' ? 4 : 3)) : 3,
        panic: kind === 'bank' ? 20 : 15,
        phase: 'active', // active | success | failed
        state: 'active',
        message: opts.startMessage || 'Decide fast.',
        statusText: opts.startMessage || 'Decide fast.',
        log: [(kind === 'bank' ? 'Bank heist started.' : 'Store entered.') + ' Cops timer started.'],
        copsCalled: false,
        canExit: true,
        registerOpen: false,
        canGrab: false,
        grabbed: false,
        tier: prof.tier || 'small',
        label: prof.label || '',
        _profile: prof,
        // button rects for mouse (screen-space) populated during draw
        _buttons: []
      };
      // Mark target
      const target = opts.target;
      if (target) {
        target.progress = 0;
        target.alarmed = true;
        if (kind === 'bank') target._heistActive = true;
      }
      this._prompt = null;
      addHeat(isFinite(prof.startHeat) ? prof.startHeat : 0.6, opts.startHeatReason || 'Robbery');
      emit(opts.startEvent || (kind === 'bank' ? 'bank:heistStarted' : 'store:robberyStarted'), { id: opts.id, storeId: opts.id, bankId: kind==='bank'?opts.id:null, name: name, tier: prof.tier, kind });
      sfx('alarm');
      this.storeMinigame = this.activeRobbery;
      this._syncStoreRobberyFields(this.activeRobbery);
      toast(opts.startToast || ('Robbery started: ' + name), { type:'danger' });
      return true;
    },

    getStoreMinigameState() {
      return this.activeRobbery;
    },
    getStoreRobbery() { return this.activeRobbery; },
    getRobberyMinigame() { return this.activeRobbery; },
    getRobbery() { return this.activeRobbery; },
    getMinigame() { return this.activeRobbery; },

    handleStoreInput(key) {
      // Public API for UI/main to forward input.
      if (!this.activeRobbery || !this.activeRobbery.active) return false;
      const k = String(key || '').toLowerCase();
      if (k === '1' || k === 't' || k === 'threaten') return this.chooseStoreAction('threaten');
      if (k === '2' || k === 's' || k === 'scare' || k === 'c') return this.chooseStoreAction('scare');
      if (k === '3' || k === 'g' || k === 'r' || k === 'rob' || k === 'grab') return this.chooseStoreAction('rob');
      if (k === '4' || k === 'e' || k === 'escape' || k === 'exit' || k === 'leave' || k === 'x') return this.chooseStoreAction('exit');
      return false;
    },

    // UI compatibility aliases
    storeAction(action) { return this.chooseStoreAction(action); },
    robberyAction(action) { return this.chooseStoreAction(action); },
    doStoreAction(action) { return this.chooseStoreAction(action); },
    minigameAction(action) { return this.chooseStoreAction(action); },
    handleStoreAction(action) { return this.chooseStoreAction(action); },
    storeMinigameAction(action) { return this.chooseStoreAction(action); },
    isStoreMinigameActive() { return !!(this.activeRobbery && this.activeRobbery.active); },
    startStoreMinigame(store) { return this.startStoreRobbery(store); },
    openStoreMinigame(store) { return this.startStoreRobbery(store); },

    // Public: end the active robbery/heist immediately ('success' | 'failed' | 'left').
    // Used by main.playerDown so being busted/wasted mid-robbery resolves cleanly
    // instead of leaving a half-dead minigame that blocks the UI.
    endRobbery(outcome) {
      if (!this.activeRobbery) return false;
      this._finishStoreRobbery(typeof outcome === 'string' && outcome ? outcome : 'failed');
      return true;
    },

    // Public close used by UI escape/close paths (no-op when nothing is active).
    closeStoreMinigame(outcome) {
      const m = this.activeRobbery;
      if (!m) return false;
      let out = (typeof outcome === 'string' && outcome) ? outcome : null;
      if (!out) out = (m.phase === 'failed') ? 'failed' : ((m.cashGrabbed || 0) > 0 ? 'success' : 'left');
      this._finishStoreRobbery(out);
      return true;
    },

    _syncStoreRobberyFields(m) {
      if (!m) return;
      m.threat = m.intimidation;
      m.crowd = m.civilians;
      m.cash = m.cashGrabbed;
      m.loot = m.cashGrabbed;
      m.grab = m.cashGrabbed;
      m.cashMax = m.cashTotal;
      m.timerMax = m.maxTimer;
      m.duration = m.maxTimer;
      m.storeName = m.name;
      m.state = m.phase;
      m.statusText = m.message;
      m.grabbed = (m.cashGrabbed || 0) > 0;
      const prof = m._profile || storeProfile({ reward: m.reward || 60, heat: 0.6 });
      m.canGrab = m.registerOpen || (m.intimidation >= (prof.intimidateNeeded || 25));
    },

    chooseStoreAction(action) {
      const m = this.activeRobbery;
      if (!m || !m.active || m.phase !== 'active') return false;
      const a = String(action || '').toLowerCase();
      const prof = m._profile || storeProfile({ reward: m.reward || 60, heat: 0.6 });
      if (a === 'threaten') {
        const gain = isFinite(prof.intimidateGain) ? prof.intimidateGain : 28;
        m.intimidation = clamp((m.intimidation || 0) + gain, 0, 100);
        m.panic = clamp((m.panic || 0) + 8, 0, 100);
        m.timer = Math.max(0, m.timer - 0.25);
        const need = isFinite(prof.intimidateNeeded) ? prof.intimidateNeeded : 25;
        if (m.intimidation >= need) m.registerOpen = true;
        m.message = m.registerOpen
          ? (m.kind === 'bank' ? 'The room is under control. Vault access is open!' : 'Clerk panics and opens the register!')
          : (m.kind === 'bank' ? 'You take control. Staff is shaking.' : 'You threaten the clerk. They\'re shaking.');
        m.log.push('Threaten/control (' + Math.round(m.intimidation) + '%).');
        if (!m.copsCalled) { m.copsCalled = true; addHeat(Math.max(0.2, (prof.startHeat || 0.4) * 0.7), 'Store alarm'); }
        this._syncStoreRobberyFields(m);
        sfx('hit');
        emit('store:threaten', { storeId:m.storeId, intimidation:m.intimidation });
        return true;
      }
      if (a === 'scare') {
        if ((m.civilians || 0) > 0) {
          m.civilians = Math.max(0, (m.civilians || 0) - 1);
          m.panic = clamp((m.panic || 0) + 14, 0, 100);
          const bonus = isFinite(prof.scareGain) ? prof.scareGain : 1.4;
          m.timer = Math.min(m.maxTimer, m.timer + bonus); // buys a little time by controlling room
          m.message = m.civilians > 0 ? 'You scare a civilian into the corner. A bit more control.' : 'Civilians are subdued. The room is yours.';
          m.log.push('Scared civilians (' + m.civilians + ' left).');
        } else {
          m.timer = Math.min(m.maxTimer, m.timer + 0.6);
          m.message = 'No civilians left to scare. Move fast.';
        }
        this._syncStoreRobberyFields(m);
        sfx('pickup');
        emit('store:scare', { storeId:m.storeId, civilians:m.civilians });
        return true;
      }
      if (a === 'rob' || a === 'grab') {
        if (m.cashGrabbed >= m.cashTotal) {
          m.message = 'Register is empty. Get out!';
          this._syncStoreRobberyFields(m);
          return true;
        }
        const need = isFinite(prof.intimidateNeeded) ? prof.intimidateNeeded : 25;
        if (m.intimidation < need && !m.registerOpen) {
          m.intimidation = clamp((m.intimidation || 0) + 10, 0, 100);
          m.timer = Math.max(0, m.timer - 0.6);
          m.message = (m.kind === 'bank')
            ? (prof.tier === 'big' ? 'Security resists! Control the room (Threaten/Scare) before cracking the vault.' : 'Staff resists! Threaten/control the room, then grab the cash.')
            : 'Clerk resists! Threaten them once, then grab the register.';
          m.log.push('Grab failed (need control).');
          this._syncStoreRobberyFields(m);
          sfx('alarm');
          return true;
        }
        const ratio = isFinite(prof.grabChunkRatio) ? prof.grabChunkRatio : 0.45;
        const chunk = Math.max(15, Math.round(m.cashTotal * (m.intimidation >= 70 ? Math.min(0.85, ratio + 0.2) : ratio)));
        const take = Math.min(m.cashTotal - m.cashGrabbed, chunk);
        m.cashGrabbed += take;
        m.registerOpen = true;
        m.timer = Math.max(0, m.timer - 0.5);
        m.panic = clamp((m.panic || 0) + 6, 0, 100);
        if (m.cashGrabbed >= m.cashTotal) {
          m.message = (m.kind === 'bank')
            ? ('Vault cracked! You got the full haul (+' + m.cashGrabbed + '). Exit now!')
            : (m.kind === 'military')
              ? ('Gate breached! Security bypassed. Exit now!')
              : ('You grabbed the full register (+' + m.cashGrabbed + '). Exit now!');
        } else {
          m.message = (m.kind === 'bank')
            ? ('You grabbed +' + take + ' coins from the vault. More cash inside!')
            : (m.kind === 'military')
              ? ('Breach progress ' + m.cashGrabbed + '/' + m.cashTotal + '. Keep going!')
              : ('You grabbed +' + take + ' coins. Register still has cash.');
        }
        m.log.push('Grabbed cash +' + take + ' (total ' + m.cashGrabbed + '/' + m.cashTotal + ').');
        this._syncStoreRobberyFields(m);
        sfx('coin');
        this._burst((NC.Player && NC.Player.x) || m.x, (NC.Player && NC.Player.y) || m.y, '#9fffa8', 8);
        emit('store:cashGrabbed', { storeId:m.storeId, amount:take, total:m.cashGrabbed });
        if (m.kind === 'military' && m.cashGrabbed >= m.cashTotal) {
          this._finishStoreRobbery('success');
        }
        return true;
      }
      if (a === 'exit' || a === 'leave' || a === 'escape') {
        this._finishStoreRobbery(m.cashGrabbed > 0 ? 'success' : 'left');
        return true;
      }
      return false;
    },

    _finishStoreRobbery(outcome) {
      const m = this.activeRobbery;
      if (!m) return;
      const isBank = m.kind === 'bank';
      const isMilitary = m.kind === 'military';
      const store = (!isBank && !isMilitary) ? (this.stores.find(s => s.id === m.storeId) || null) : null;
      const bank = isBank ? (this.banks[m.bankId || m.storeId] || null) : null;
      const grabbed = Math.max(0, Math.round(m.cashGrabbed || 0));
      // Military break-in: success when the player completed the breach action (grabbed/progress) or exited after breaching.
      // We treat any cashGrabbed>0 as "breached" (we award breach progress via grab action).
      const success = isMilitary ? (outcome === 'success' && grabbed > 0) : (outcome === 'success' && grabbed > 0);
      const failed = outcome === 'failed';

      if (store) {
        store.progress = 0;
        store.alarmed = false;
        if (success) {
          store.looted = true;
          store.cooldown = 9999;
        } else if (failed) {
          // failed robbery: store can be attempted later but heat is bad now
          store.looted = false;
          store.cooldown = 20;
        } else {
          // left with nothing
          store.looted = false;
          store.cooldown = 8;
        }
      }

      if (bank) {
        bank.progress = 0;
        bank.alarmed = false;
        bank._heistActive = false;
        bank._crackHeatT = 0;
        if (success) {
          bank.status = 'robbed';
        } else if (failed) {
          // failed bank heist: can retry later (tougher now) unless story mission logic depends; keep available.
          if (bank.status !== 'robbed') bank.status = this._isAvailable(bank) ? 'available' : bank.status;
          bank._retryCooldown = 18;
        } else {
          if (bank.status !== 'robbed') bank.status = this._isAvailable(bank) ? 'available' : bank.status;
          bank._retryCooldown = 6;
        }
      }

      const prof = m._profile || (isBank ? bankRobberyProfile(bank || {}) : storeProfile({ reward: m.reward || 60, heat: 0.6 }));
      if (success) {
        if (isMilitary) {
          const zoneId = m.militaryZoneId || m.zoneId || m.id;
          if (this.military && this.military[zoneId]) {
            this.military[zoneId].unlocked = true;
            this.military[zoneId].cooldown = 0;
          }
          try { if (NC.Buildings && typeof NC.Buildings.setMilitaryGateOpen === 'function') NC.Buildings.setMilitaryGateOpen(zoneId, true); } catch (e) {}
          addHeat(isFinite(prof.successHeat) ? prof.successHeat : 0.8, 'Military break-in');
          this._burst(m.x, m.y, '#ffbf6b', 22);
          emit('military:unlocked', { id: zoneId, name: m.name });
          sfx('vault');
          toast((m.name || 'Military base') + ' gate unlocked!', { type:'coin' });
        } else {
          if (NC.Wallet && NC.Wallet.add) { try { NC.Wallet.add(grabbed, isBank ? 'bank_heist' : 'store_loot'); } catch(e) {} }
          if (isBank) {
            bumpStat('banksRobbed');
            addHeat(isFinite(prof.successHeat) ? prof.successHeat : 1.0, 'Vault cracked');
            this._burst(m.x, m.y, '#ffd166', 26);
            emit('bank:robbed', { bankId: m.bankId || m.storeId, reward: grabbed, story: !!(bank && bank.story), tier: prof.tier });
            emit('store:robbed', { storeId: m.storeId, bankId: m.bankId || m.storeId, reward: grabbed, name: m.name, escaped: true, kind:'bank' });
            sfx('vault');
            sfx('coin');
            toast((m.name || 'Bank') + ' heist complete! +' + grabbed + ' coins', { type:'coin' });
          } else {
            bumpStat('storesLooted');
            addHeat(isFinite(prof.successHeat) ? prof.successHeat : 0.6, 'Store robbed');
            this.hotLoot = 30;
            this._escapeBonusArmed = true;
            this._burst(m.x, m.y, '#9fffa8', 18);
            // Rotate in a replacement store at a different building entrance so the player
            // always has somewhere else to loot (no permanent store drought).
            try { if (store) this._respawnReplacementStore(store); } catch (e) {}
            emit('store:robbed', { storeId: m.storeId, reward: grabbed, name: m.name, escaped: true, kind:'store' });
            sfx('coin');
            toast('Escaped with +' + grabbed + ' coins. Shake the cops!', { type:'coin' });
          }
        }
      } else if (failed) {
        if (isMilitary) {
          const zoneId = m.militaryZoneId || m.zoneId || m.id;
          if (this.military && this.military[zoneId]) this.military[zoneId].cooldown = 12;
          addHeat(isFinite(prof.failHeat) ? prof.failHeat : 2.0, 'Military break-in failed');
          emit('military:breakinFailed', { id: zoneId, name: m.name });
          sfx('bust');
          toast('Alarm! You failed to breach ' + (m.name || 'the gate') + '.', { type:'danger' });
        } else {
          addHeat(isFinite(prof.failHeat) ? prof.failHeat : 1.5, isBank ? 'Bank heist failed' : 'Robbery failed');
          emit(isBank ? 'bank:heistFailed' : 'store:robberyFailed', { storeId: m.storeId, bankId: m.bankId || null, name: m.name, cashGrabbed: grabbed });
          sfx('bust');
          toast('Cops arrived! You fled with nothing.', { type:'danger' });
        }
      } else {
        // left with nothing/cancelled - small suspicion only if alarm was already called
        if (isMilitary) {
          const zoneId = m.militaryZoneId || m.zoneId || m.id;
          if (this.military && this.military[zoneId]) this.military[zoneId].cooldown = 4;
          if (m.copsCalled) addHeat(0.2, 'Military suspicion');
          emit('military:breakinExited', { id: zoneId, name: m.name });
          toast('You backed off the break-in.', { type:'info' });
        } else {
          if (m.copsCalled) addHeat(0.15, 'Suspicious exit');
          emit(isBank ? 'bank:heistExited' : 'store:robberyExited', { storeId: m.storeId, bankId: m.bankId || null, name: m.name, cashGrabbed: grabbed });
          toast(grabbed > 0 ? 'You slipped out before the big payout.' : (isBank ? 'You backed off the heist.' : 'You left the store.'), { type:'info' });
        }
      }

      this.activeRobbery = null;
      this.storeMinigame = null;
      this._prompt = null;
    },

    _updateStoreRobbery(dt) {
      const m = this.activeRobbery;
      if (!m || !m.active) return;
      if (m.phase !== 'active') return;
      const p = NC.Player;
      if (!p || p.alive === false || p.inCar) {
        // Defensive: shouldn't happen, but never get stuck.
        this._finishStoreRobbery((m.cashGrabbed||0) > 0 ? 'success' : 'left');
        return;
      }
      // Timer counts down; panic/civilians make it feel tighter.
      const pressure = 1 + ((m.civilians || 0) * 0.03) + ((m.panic || 0) > 75 ? 0.10 : 0);
      m.timer -= dt * pressure;
      this._syncStoreRobberyFields(m);
      if (m.timer <= 0) {
        m.timer = 0;
        m.phase = 'failed';
        m.state = 'failed';
        m.message = 'COPS! The sirens hit the door. You bail out empty-handed.';
        m.statusText = m.message;
        this._finishStoreRobbery('failed');
        return;
      }

      // Input (keyboard) while minigame active.
      try {
        const I = NC.Input;
        if (I) {
          if (I.justPressed && (I.justPressed('Digit1') || I.justPressed('Numpad1') || I.justPressed('KeyT'))) { if (I.consume) I.consume('Digit1'); if (I.consume) I.consume('Numpad1'); if (I.consume) I.consume('KeyT'); this.chooseStoreAction('threaten'); }
          else if (I.justPressed && (I.justPressed('Digit2') || I.justPressed('Numpad2') || I.justPressed('KeyC'))) { if (I.consume) I.consume('Digit2'); if (I.consume) I.consume('Numpad2'); if (I.consume) I.consume('KeyC'); this.chooseStoreAction('scare'); }
          else if (I.justPressed && (I.justPressed('Digit3') || I.justPressed('Numpad3') || I.justPressed('KeyG') || I.justPressed('KeyR'))) { if (I.consume) I.consume('Digit3'); if (I.consume) I.consume('Numpad3'); if (I.consume) I.consume('KeyG'); if (I.consume) I.consume('KeyR'); this.chooseStoreAction('rob'); }
          else if (I.justPressed && (I.justPressed('Digit4') || I.justPressed('Numpad4') || I.justPressed('Enter') || I.justPressed('KeyX'))) {
            if (I.consume) { I.consume('Digit4'); I.consume('Numpad4'); I.consume('Enter'); I.consume('KeyX'); }
            // Exit the store (back to street). Avoid Escape to reduce pause-menu conflict.
            this.chooseStoreAction('exit');
          }
          // Also allow E to exit quickly (after consume to avoid re-entry)
          else if (I.justPressed && I.justPressed('KeyE')) {
            if (I.consume) I.consume('KeyE');
            // If they haven't grabbed cash, E exits; if they have, E also exits (leave through exit).
            this.chooseStoreAction('exit');
          }

          // Mouse click on popup buttons.
          if (I.mouse && I.mouse.pressed && m._buttons && m._buttons.length) {
            const mx = I.mouse.screenX, my = I.mouse.screenY;
            for (const btn of m._buttons) {
              if (mx >= btn.x && mx <= btn.x + btn.w && my >= btn.y && my <= btn.y + btn.h) {
                if (I.consumeClick) I.consumeClick(); else I.mouse.pressed = false;
                this.chooseStoreAction(btn.action);
                break;
              }
            }
          }
        }
      } catch(e) {}

      // Keep prompt hidden while minigame active.
      this._prompt = null;
    },

    // --------------------------------------------------------------- vault
    _vaultAt(x, y) {
      const v = vaultPoint();
      return Math.hypot(x - v.x, y - v.y) <= (v.r || 34) ? v : null;
    },

    getVaultBalance() { return Math.max(0, Math.round(this.vaultBalance || 0)); },

    depositToVault(amount) {
      const W = NC.Wallet;
      if (!W) return 0;
      const have = Math.max(0, Math.round(W.coins || 0));
      const want = amount === 'all' ? have : Math.max(0, Math.round(+amount || 0));
      const n = Math.min(have, want);
      if (n <= 0) return 0;
      // Move coins out of wallet into vault (not a fine/loss).
      W.coins = have - n;
      try { W.ledger.push({ amount: -n, reason: 'vault_deposit', t: Date.now() }); } catch (e) {}
      try { NC.Events.emit('coins:changed', { coins: W.coins, delta: -n, reason: 'vault_deposit' }); } catch (e) {}
      this.vaultBalance = this.getVaultBalance() + n;
      emit('vault:deposit', { amount: n, balance: this.vaultBalance });
      sfx('coin');
      return n;
    },

    withdrawFromVault(amount) {
      const W = NC.Wallet;
      if (!W) return 0;
      const bal = this.getVaultBalance();
      const want = amount === 'all' ? bal : Math.max(0, Math.round(+amount || 0));
      const n = Math.min(bal, want);
      if (n <= 0) return 0;
      this.vaultBalance = bal - n;
      try { W.add(n, 'vault_withdraw'); } catch (e) { W.coins = (W.coins || 0) + n; }
      emit('vault:withdraw', { amount: n, balance: this.vaultBalance });
      sfx('coin');
      return n;
    },

    _vaultPromptText() {
      const bal = this.getVaultBalance();
      const wallet = (NC.Wallet && Math.max(0, Math.round(NC.Wallet.coins || 0))) || 0;
      return "Sal's Vault: " + bal + "c safe | Wallet: " + wallet + "c  —  E deposit 50  Shift+E deposit ALL  |  Q withdraw 50  Shift+Q withdraw ALL";
    },

    _updateVault(vp) {
      const I = NC.Input;
      this._prompt = { key: 'E', text: this._vaultPromptText(), hold: false, progress: 0 };
      if (!I) return true;
      const shift = !!(I.isDown && (I.isDown('ShiftLeft') || I.isDown('ShiftRight')));

      if (I.justPressed && I.justPressed('KeyE')) {
        if (I.consume) I.consume('KeyE');
        const amt = shift ? 'all' : 50;
        const n = this.depositToVault(amt);
        const wallet = (NC.Wallet && Math.max(0, Math.round(NC.Wallet.coins || 0))) || 0;
        if (n > 0) {
          toast((shift ? 'Deposited all ' : 'Deposited ') + n + 'c to vault. Vault: ' + this.getVaultBalance() + 'c (safe).', { type:'coin' });
          this._burst(vp.x, vp.y - 10, '#7fe38a', 8);
        } else {
          toast(wallet <= 0 ? 'No coins to deposit.' : 'Nothing to deposit.', { type:'info' });
          sfx('click');
        }
        this._prompt = { key: 'E', text: this._vaultPromptText(), hold: false, progress: 0 };
        return true;
      }

      if (I.justPressed && I.justPressed('KeyQ')) {
        if (I.consume) I.consume('KeyQ');
        const amt = shift ? 'all' : 50;
        const n = this.withdrawFromVault(amt);
        if (n > 0) {
          toast((shift ? 'Withdrew all ' : 'Withdrew ') + n + 'c. Wallet: ' + ((NC.Wallet && Math.round(NC.Wallet.coins||0))||0) + 'c.', { type:'coin' });
          this._burst(vp.x, vp.y - 10, '#ffd166', 8);
        } else {
          toast(this.getVaultBalance() <= 0 ? 'Vault is empty.' : 'Nothing to withdraw.', { type:'info' });
          sfx('click');
        }
        this._prompt = { key: 'E', text: this._vaultPromptText(), hold: false, progress: 0 };
        return true;
      }
      return true;
    },

    // ---------------------------------------------------------------- update
    update(dt) {
      dt = isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
      if (!this._built) this._buildBanks();
      // Defensive: a robbery that was marked inactive without being finished
      // (e.g. interrupted by death/bust) must never linger and block play.
      if (this.activeRobbery && !this.activeRobbery.active) {
        const stale = this.activeRobbery;
        const tgt = stale.target;
        if (tgt) { tgt.progress = 0; tgt.alarmed = false; if (stale.kind === 'bank') tgt._heistActive = false; }
        if (stale.kind === 'bank') {
          const b = this.banks[stale.bankId || stale.storeId];
          if (b) { b._heistActive = false; b._crackHeatT = 0; b._retryCooldown = Math.max(b._retryCooldown || 0, 6); }
        }
        if (stale.kind === 'military') {
          const zid = stale.militaryZoneId || stale.zoneId || stale.id;
          if (this.military && this.military[zid]) this.military[zid].cooldown = Math.max(this.military[zid].cooldown || 0, 4);
        }
        this.activeRobbery = null;
        this.storeMinigame = null;
        this._prompt = null;
      }
      this._updateParticles(dt);
      if (this.saleCooldown > 0) this.saleCooldown = Math.max(0, this.saleCooldown - dt);
      if (this.hotLoot > 0) this.hotLoot = Math.max(0, this.hotLoot - dt);
      for (const s of this.stores) { if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt); }
      for (const id in this.banks) { const b=this.banks[id]; if (b && b._retryCooldown > 0) b._retryCooldown = Math.max(0, b._retryCooldown - dt); }
      if (this.bodyShop && this.bodyShop.cooldown > 0) this.bodyShop.cooldown = Math.max(0, this.bodyShop.cooldown - dt);
      if (this.garage && this.garage.cooldown > 0) this.garage.cooldown = Math.max(0, this.garage.cooldown - dt);
      if (this.military) { for (const k of ['militaryTank','militaryHeli']) { if (this.military[k] && this.military[k].cooldown > 0) this.military[k].cooldown = Math.max(0, this.military[k].cooldown - dt); } }

      // Keep bank availability/status fresh (robbed is sticky until reset).
      for (const id in this.banks) {
        const b = this.banks[id];
        if (b.status !== 'robbed') b.status = this._isAvailable(b) ? 'available' : 'locked';
      }

      if (!isPlaying()) {
        // Paused/cutscene/title: hold progress pauses gracefully, no prompts.
        // Active robbery also pauses its timer, but abort if player is dead/busted.
        const gs = (NC.Game && NC.Game.state) || '';
        if (this.activeRobbery && this.activeRobbery.active && (gs === 'dead' || gs === 'busted')) {
          this._finishStoreRobbery('failed');
        }
        if (this.activeShop) this.activeShop = null;
        this._prompt = null;
        return;
      }

      const p = NC.Player;
      ensurePlayerWeaponSystem();

      // ---- 0) Active store robbery minigame (blocks normal play) ----------
      if (this.activeRobbery && this.activeRobbery.active) {
        // Ensure player is not stuck in a car during minigame.
        this._updateStoreRobbery(dt);
        return;
      }

      // ---- 0b) Active shop modal (blocks normal play / movement input usage) ---
      if (this.activeShop) {
        const inCarOk = (this.activeShop.kind === 'bodyshop' && p && p.inCar && p.alive !== false);
        const onFootOk = (p && !p.inCar && p.alive !== false);
        const canShop = !!((inCarOk || onFootOk) && isPlaying());
        if (!canShop) {
          // If bodyshop door was closed but shop closed unexpectedly, reopen door so player isn't trapped.
          if (this.activeShop.kind === 'bodyshop') this._setBodyShopDoorClosed(false);
          this.activeShop = null;
        } else {
          // Backup close keys (UI also handles Esc). E toggles close when already inside.
          try {
            if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('Escape')) {
              if (NC.Input.consume) NC.Input.consume('Escape');
              if (this.activeShop && this.activeShop.kind === 'bodyshop') this._setBodyShopDoorClosed(false);
              this.closeShop();
              this._prompt = null;
              return;
            }
            if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
              if (NC.Input.consume) NC.Input.consume('KeyE');
              if (this.activeShop && this.activeShop.kind === 'bodyshop') { this._setBodyShopDoorClosed(false); if (this.bodyShop) this.bodyShop.cooldown = 1.0; }
              this.closeShop();
              this._prompt = null;
              return;
            }
          } catch (e) {}
          this._prompt = null;
          return;
        }
      }

      // ---- 0c) Drive-in body shop (Pay 'n' Spray) --------------------------
      if (this.bodyShop) {
        const car = (p && p.inCar && !p.inCar.dead) ? p.inCar : null;
        const carInside = !!(car && this._isCarInsideBodyShop(car));

        // Exit-open flow (after successful repaint ONLY): keep door open until car leaves the bay/approach area.
        if (this.bodyShop.exitOpen) {
          const exitCarId = this.bodyShop.carId;
          const exitCar = car && (!exitCarId || car.id === exitCarId) ? car : car;
          const stillInside = !!(exitCar && this._isCarInsideBodyShop(exitCar));
          const stillNearEntry = !!(exitCar && Math.hypot((exitCar.x||0)-this._bodyShopEntryPoint().x, (exitCar.y||0)-this._bodyShopEntryPoint().y) < 90);
          if (!stillInside && !stillNearEntry) {
            this.bodyShop.exitOpen = false;
            this.bodyShop.dismissedCarId = null;
            this.bodyShop.carId = null;
            this.bodyShop.repaired = false;
          } else {
            this._setBodyShopDoorClosed(false);
          }
        }

        // Auto-open service when player drives into the bay (drive-in).
        if (!this.activeShop && !this.activeRobbery && carInside && (this.bodyShop.cooldown || 0) <= 0 && !this.bodyShop.exitOpen) {
          if (!(this.bodyShop.dismissedCarId && this.bodyShop.dismissedCarId === car.id)) {
            this.openShop('bodyshop'); // closes door + opens popup
            return;
          }
        } else if (this.bodyShop.dismissedCarId && !carInside) {
          this.bodyShop.dismissedCarId = null;
        }

        // If player leaves the car / walks out without repaint, do NOT clear wanted stars/heat.
        // Just ensure they are not trapped: if player is on foot inside the bay, open door temporarily.
        const pp = playerPos(p);
        const footInside = !!(pp && !p.inCar && this._isPointInRect(pp.x, pp.y, this._getBodyShopBayRect(), 18));
        if (footInside && !this.bodyShop.exitOpen && !(this.activeShop && this.activeShop.kind === 'bodyshop')) {
          // Allow on-foot exit/entry; cops are still blocked by defensive AI bay check below/elsewhere.
          this._setBodyShopDoorClosed(false);
        } else {
          // Default policy: closed unless explicit exit flow or player car is approaching entry to drive in.
          this._syncBodyShopDoor();
        }
      }

      // ---- 1) Car sale at Sal's -------------------------------------------
      const sale = this._saleContext();
      if (sale && this.saleCooldown <= 0) {
        const dmg = sale.cond < 0.99 ? ' (damaged ' + Math.round(sale.cond * 100) + '%)' : '';
        this._prompt = { key: 'E', text: 'Sell ' + sale.name + ' — ' + sale.price + ' coins' + dmg };
        if (NC.Input && NC.Input.consume && NC.Input.consume('KeyE')) {
          this._sellCar(sale);
          this._prompt = null;
          return;
        }
        // Prompt shown; bank/store/pickup prompts don't apply while driving — reset stale progress.
        for (const id in this.banks) this.banks[id].progress = 0;
        for (const s of this.stores) s.progress = 0;
        return;
      }

      const pos = p ? playerPos(p) : null;
      const onFoot = !!(p && !p.inCar && p.alive !== false && pos);

      // ---- 2) Bank heists (minigame) --------------------------------------
      let bank = null;
      if (onFoot) bank = this._bankAt(pos.x, pos.y, true);
      this.activeBankId = bank ? bank.id : null;

      if (bank) {
        // Reset store progress when in a bank zone (bank takes precedence).
        for (const s of this.stores) s.progress = 0;
        const bprof = bankRobberyProfile(bank);
        const ready = !(bank._retryCooldown > 0) && !bank._heistActive;
        const cd = Math.max(0, bank._retryCooldown || 0);
        this._prompt = {
          key: 'E',
          text: ready
            ? ('Rob ' + bank.name + ' [' + bprof.label + '] (+' + bank.reward + ')')
            : (bank.name + ' — heat cooling (' + Math.ceil(cd) + 's)'),
          hold: false,
          progress: 0
        };
        if (ready && NC.Input && (NC.Input.justPressed && NC.Input.justPressed('KeyE') || (NC.Input.isDown && NC.Input.isDown('KeyE')))) {
          // Support press or hold-E to start (compatible), but actual heist is a minigame.
          if (NC.Input.consume) NC.Input.consume('KeyE');
          this.startBankRobbery(bank);
          this._prompt = null;
        } else if (!ready) {
          // don't consume; just show cooldown
          bank.progress = 0;
        }
        return;
      }

      // Left every bank marker: reset bank progress.
      for (const id in this.banks) { this.banks[id].progress = 0; this.banks[id]._crackHeatT = 0; }

      // ---- 3) Store robbery (on foot, press E to enter minigame) ----------
      let store = null;
      if (onFoot) store = this._storeAt(pos.x, pos.y);
      if (store && !store.looted && (store.cooldown || 0) <= 0) {
        this._prompt = { key:'E', text:'Rob ' + store.name + ' (+' + store.reward + ')', hold:false, progress:0 };
        if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
          if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
          this.startStoreRobbery(store);
          this._prompt = null;
        }
        return;
      } else {
        for (const s of this.stores) { if (s.progress > 0) s.progress = 0; }
      }

      // ---- 3a) Garage (on foot: store/retrieve) ---------------------------
      if (onFoot) {
        const ge = this._getGarageEntry();
        if (Math.hypot(pos.x - ge.x, pos.y - ge.y) <= (ge.r || 42) + 10) {
          const g = this.garage || (this.garage = { doorClosed:false, storedCar:null, cooldown:0 });
          if (g.storedCar) {
            this._prompt = { key:'E', text:'Open garage & retrieve ' + ((g.storedCar && g.storedCar.name) || 'car'), hold:false, progress:0 };
            if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
              if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
              this.retrieveGarageCar();
              this._prompt = null;
            }
            return;
          }
          const parked = this._getNearestGarageEligibleCar({ x:(this._garageRect().x + this._garageRect().w/2), y:(this._garageRect().y + this._garageRect().h/2) }, 260);
          const canStore = parked && this._isCarInsideGarage(parked) && !(NC.Player && NC.Player.inCar === parked);
          if (canStore) {
            this._prompt = { key:'E', text:'Store ' + this._carDisplayName(parked) + ' in garage (1 car)', hold:false, progress:0 };
            if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
              if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
              this.storeGarageCar(parked);
              this._prompt = null;
            }
            return;
          }
          this._prompt = { key:null, text:'Garage empty — drive an owned car inside, exit, then press E', hold:false, progress:0, _hint:true };
          return;
        }
      }

      // ---- 3a2) Military gates (on foot: minigame break-in) ----------------
      if (onFoot) {
        const mz = this._militaryAt(pos);
        if (mz) {
          const st = (this.military && this.military[mz.id]) || { unlocked:false, cooldown:0 };
          if (st.unlocked) {
            this._prompt = { key:null, text: mz.name + ' gate unlocked', hold:false, progress:0, _hint:true };
            return;
          }
          const access = this._getAccessibleCoins();
          if (access.max < 700) {
            this._prompt = { key:null, text: mz.name + ' locked — need 700c in wallet or vault (' + access.max + '/700)', hold:false, progress:0, _hint:true };
            return;
          }
          if ((st.cooldown || 0) > 0) {
            this._prompt = { key:null, text: mz.name + ' security resetting (' + Math.ceil(st.cooldown) + 's)', hold:false, progress:0, _hint:true };
            return;
          }
          this._prompt = { key:'E', text: 'Break into ' + mz.name + ' (minigame) — 700c required', hold:false, progress:0 };
          if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
            if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
            this.startMilitaryBreakIn(mz.id);
            this._prompt = null;
          }
          return;
        }
      }

      // ---- 3b) Sal's vault (safe storage, survives death/bust) ------------
      if (onFoot) {
        const vp = this._vaultAt(pos.x, pos.y);
        if (vp) {
          this._vaultHoldDeposit = 0; this._vaultHoldWithdraw = 0;
          this._updateVault(vp);
          return;
        }
      }

      // ---- 3c) Shops (gun / medic / car dealer) ---------------------------
      if (onFoot) {
        const shopSpot = this._shopAt(pos.x, pos.y);
        if (shopSpot) {
          // Body shop is drive-in only: no on-foot shop prompt/lock message.
          if (shopSpot.kind === 'bodyshop') {
            // Let other prompts (garage/pickups/cars) handle naturally.
          } else {
            this._prompt = { key:'E', text: shopSpot.prompt || ('Enter ' + (shopSpot.name || 'Shop')), hold:false, progress:0 };
            if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
              if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
              this.openShop(shopSpot.kind);
              this._prompt = null;
            }
            return;
          }
        }
      }

      // ---- 4) Ground pickups (on foot) ------------------------------------
      if (onFoot) {
        // Auto-collect on walkover.
        const autoPk = this._pickupAt(pos.x, pos.y, PICKUP_AUTO_RADIUS);
        if (autoPk) {
          this._collectPickup(autoPk);
          // fall through to compute prompt for next frame; no consume needed
        }
        const pk = this._pickupAt(pos.x, pos.y, PICKUP_RADIUS);
        if (pk) {
          const label = pk.kind === 'weapon' ? ('Pick up ' + pk.name + ' [' + (pk.tier||'').toUpperCase() + ']') :
                        pk.kind === 'armor' ? ('Pick up Body Armor (+' + pk.amount + ')') :
                        pk.kind === 'health' ? ('Pick up ' + ((pk.amount||0) >= 50 ? 'Big Heal' : 'Heal') + ' (+' + (pk.amount||25) + ' HP)') :
                        ('Pick up Ammo (+' + pk.amount + ')');
          this._prompt = { key:'E', text: label, hold:false, progress:0 };
          if (NC.Input && NC.Input.justPressed && NC.Input.justPressed('KeyE')) {
            if (NC.Input && NC.Input.consume) NC.Input.consume('KeyE');
            this._collectPickup(pk);
            this._prompt = null;
          }
          return;
        }

        // ---- 5) Car entry hint (no consume; Player handles E) -------------
        const nearCar = this._nearestEnterableCar(pos.x, pos.y, 72);
        if (nearCar) {
          const occupied = !!(nearCar.driver && nearCar.driver !== 'player');
          const nm = nearCar.name || (nearCar.kind && CFG().CAR_TYPES && CFG().CAR_TYPES[nearCar.kind] && CFG().CAR_TYPES[nearCar.kind].name) || 'Car';
          const heatHint = (NC.Police && NC.Police.getHeat && NC.Police.getHeat() > 0 && !occupied) ? ' — escape the heat' : '';
          this._prompt = { key:'E', text: (occupied ? 'Jack ' : 'Enter ') + nm + heatHint, hold:false, progress:0, _hint:true };
          return;
        }
      }

      this._prompt = null;
    },

    _sellCar(sale) {
      const car = sale.car, price = sale.price, name = sale.name;
      // Snapshot before removal (Story listens on car:sold tags m1/m2/m4).
      const snapshot = {
        id: car.id,
        kind: car.kind,
        name: name,
        value: price,
        tags: Array.isArray(car.tags) ? car.tags.slice() : [],
        data: (car.data && typeof car.data === 'object') ? Object.assign({}, car.data) : {}
      };
      const carX = sale.x, carY = sale.y, carAngle = isFinite(car.angle) ? car.angle : 0;

      if (NC.Wallet && NC.Wallet.add) { try { NC.Wallet.add(price, 'car_sale'); } catch (e) {} }
      bumpStat('carsSold');

      // Eject the player to an open spot near the zone before/around removal.
      const p = NC.Player;
      if (p) {
        p.inCar = null;
        const spot = this._ejectSpot(carX, carY, carAngle);
        p.x = spot.x; p.y = spot.y;
        if (isFinite(carAngle)) p.angle = carAngle;
      }

      car.driver = null;
      car.ai = null;
      if (car.controls) { car.controls.throttle = 0; car.controls.brake = 0; car.controls.steer = 0; }
      try {
        if (NC.Vehicles && NC.Vehicles.remove) NC.Vehicles.remove(car);
        else if (NC.Vehicles && Array.isArray(NC.Vehicles.list)) {
          const i = NC.Vehicles.list.indexOf(car);
          if (i >= 0) NC.Vehicles.list.splice(i, 1);
        }
      } catch (e) {}

      this._burst(carX, carY, '#ffd166', 16);
      emit('car:sold', { car: snapshot, price: price, atSal: true });
      sfx('sale');
      sfx('coin');
      this.saleCooldown = 0.4;
      try {
        const dmgNote = (sale && sale.cond < 0.99) ? ' (damaged price)' : '';
        if (NC.UI && NC.UI.toast) NC.UI.toast('Sold ' + name + ' +' + price + ' coins' + dmgNote, { type: 'coin' });
      } catch (e) {}
    },

    _ejectSpot(carX, carY, angle) {
      const resolve = (x, y) => {
        try {
          if (NC.World && NC.World.resolveCircle) {
            const r = NC.World.resolveCircle(x, y, 11);
            if (r && isFinite(r.x)) return { x: r.x, y: r.y };
          }
        } catch (e) {}
        return { x, y };
      };
      const free = (x, y) => {
        try { return !(NC.World && NC.World.circleHits && NC.World.circleHits(x, y, 11)); }
        catch (e) { return true; }
      };
      const z = salZone();
      const px = Math.cos((angle || 0) + Math.PI / 2), py = Math.sin((angle || 0) + Math.PI / 2);
      const candidates = [
        { x: carX + px * 34, y: carY + py * 34 },
        { x: carX - px * 34, y: carY - py * 34 },
        { x: 180 + Math.random() * 24, y: 758 + Math.random() * 24 },
        { x: 170, y: 780 },
        { x: z.x + 20, y: z.y + 70 },
        { x: carX + 30, y: carY + 30 },
        { x: z.x, y: z.y }
      ];
      for (const c of candidates) {
        const r = resolve(c.x, c.y);
        if (free(r.x, r.y)) return r;
      }
      return resolve(170, 780);
    },

    _robBank(bank) {
      if (bank.status === 'robbed') { bank.progress = 1; this._prompt = null; return; }
      bank.status = 'robbed';
      bank.progress = 1;
      bank._crackHeatT = 0;
      const bprof = bankProfile(bank);
      const reward = Math.max(0, Math.round((isFinite(bank.reward) ? bank.reward : 0) * (isFinite(bprof.rewardMult) ? bprof.rewardMult : 1)));
      if (NC.Wallet && NC.Wallet.add) { try { NC.Wallet.add(reward, 'bank_heist'); } catch (e) {} }
      bumpStat('banksRobbed');
      addHeat(isFinite(bprof.crackHeat) ? bprof.crackHeat : 1, 'Vault cracked'); // scaled by bank size; alarm heat already applied on start
      this._burst(bank.marker.x, bank.marker.y, '#ffd166', 26);
      emit('bank:robbed', { bankId: bank.id, reward: reward, story: !!bank.story, tier: bprof.tier });
      sfx('vault');
      sfx('coin');
      toast(bank.name + ' cracked! +' + reward + ' coins', { type:'coin' });
      this._prompt = null;
      this.activeBankId = null;
    },

    _lootStore(store) {
      if (!store || store.looted) { if (store) store.progress = 0; this._prompt = null; return; }
      store.looted = true;
      store.progress = 1;
      if (NC.Wallet && NC.Wallet.add) { try { NC.Wallet.add(store.reward, 'store_loot'); } catch (e) {} }
      bumpStat('storesLooted');
      addHeat(0.4, 'Store looted');
      this.hotLoot = 30; // window to escape cops for bonus
      this._escapeBonusArmed = true;
      this._burst(store.x, store.y, '#9fffa8', 18);
      // Keep stores available by rotating a replacement in at a different building entrance.
      try { this._respawnReplacementStore(store); } catch (e) {}
      emit('store:robbed', { storeId: store.id, reward: store.reward, name: store.name });
      sfx('coin');
      toast('Looted ' + store.name + ' +' + store.reward + ' coins. Hop in a car and shake the cops!', { type:'coin' });
      this._prompt = null;
    },

    // --------------------------------------------------------------- particles
    _burst(x, y, color, n) {
      for (let i = 0; i < (n || 12); i++) {
        if (this.particles.length >= 140) break;
        const a = Math.random() * Math.PI * 2;
        const sp = 30 + Math.random() * 110;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
          life: 0, maxLife: 0.55 + Math.random() * 0.5,
          color: color || '#ffd166', size: 2 + Math.random() * 3
        });
      }
    },

    _updateParticles(dt) {
      const arr = this.particles;
      for (let i = arr.length - 1; i >= 0; i--) {
        const pt = arr[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) { arr.splice(i, 1); continue; }
        pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        pt.vy += 140 * dt; pt.vx *= (1 - 1.6 * dt);
      }
    },

    // ----------------------------------------------------------------px draw
    draw(ctx, cam, t) {
      if (!ctx) return;
      if (!this._built) this._buildBanks();
      const c = cam || NC.Camera || { x: 0, y: 0, ox: 0, oy: 0 };
      t = isFinite(t) ? t : 0;
      const inView = (x, y, pad) => {
        try {
          if (NC.Util && NC.Util.inView) return NC.Util.inView(x, y, c, pad == null ? 120 : pad);
        } catch (e) {}
        return x >= c.x - 120 && x <= c.x + 1400 && y >= c.y - 120 && y <= c.y + 840;
      };

      ctx.save();
      // World transform is already applied by main draw loop.
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      this._drawSalPad(ctx, t, inView);
      this._drawVault(ctx, t, inView);
      this._drawGarage(ctx, t, inView);
      this._drawMilitary(ctx, t, inView);
      this._drawStores(ctx, t, inView);
      this._drawShops(ctx, t, inView);
      this._drawPickups(ctx, t, inView);
      for (const id in this.banks) this._drawBank(ctx, this.banks[id], t, inView);
      this._drawParticles(ctx);

      // Store robbery minigame popup (screen space overlay).
      if (this.activeRobbery && this.activeRobbery.active) {
        ctx.save();
        try { ctx.setTransform(1, 0, 0, 1, 0, 0); } catch(e) {}
        this._drawStoreMinigame(ctx);
        ctx.restore();
      }
      ctx.restore();
    },

    _drawSalPad(ctx, t, inView) {
      const z = salZone();
      const r = isFinite(z.r) && z.r > 0 ? z.r : 95;
      if (!inView(z.x, z.y, r + 40)) return;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      ctx.save();
      // Subtle dashed sell ring.
      ctx.strokeStyle = 'rgba(242,178,75,' + (0.28 + 0.12 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.arc(z.x, z.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      // Tire-mark arcs (non-intrusive).
      ctx.strokeStyle = 'rgba(10,12,16,0.45)';
      ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (const [rr, a0, a1] of [[r - 18, 0.4, 1.7], [r - 30, 2.6, 3.9], [r - 24, 4.4, 5.4]]) {
        ctx.beginPath(); ctx.arc(z.x, z.y, rr, a0, a1); ctx.stroke();
      }
      // $ glyph + label.
      ctx.fillStyle = 'rgba(255,209,102,' + (0.55 + 0.25 * pulse).toFixed(3) + ')';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText('$', z.x, z.y - 4);
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = 'rgba(236,229,213,0.65)';
      ctx.fillText("SAL'S — SELL CARS", z.x, z.y + r + 14);
      ctx.restore();
    },

    _drawVault(ctx, t, inView) {
      const v = vaultPoint();
      if (!inView(v.x, v.y, 90)) return;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.0);
      const bal = this.getVaultBalance();
      ctx.save();
      // ground ring
      ctx.strokeStyle = 'rgba(126,227,138,' + (0.30 + 0.18 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(v.x, v.y, v.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // safe icon
      const bx = v.x - 14, by = v.y - 12, bw = 28, bh = 22;
      ctx.fillStyle = 'rgba(20, 34, 28, 0.94)';
      ctx.strokeStyle = 'rgba(126,227,138,0.95)';
      ctx.lineWidth = 2;
      this._roundRect(ctx, bx, by, bw, bh, 4);
      ctx.fill(); ctx.stroke();
      // dial/handle
      ctx.strokeStyle = '#9fffa8';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(v.x + 3, v.y - 1, 5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(v.x + 3, v.y - 1); ctx.lineTo(v.x + 7, v.y - 4); ctx.stroke();
      ctx.fillStyle = '#9fffa8';
      ctx.fillRect(v.x - 9, v.y - 5, 3, 10);

      // labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(159,255,168,0.95)';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText("SAL'S VAULT", v.x, v.y - v.r - 10);
      ctx.font = 'bold 9px sans-serif';
      ctx.fillStyle = 'rgba(236,229,213,0.88)';
      ctx.fillText(bal + 'c SAFE', v.x, v.y + v.r + 12);
      ctx.font = '8px sans-serif';
      ctx.fillStyle = 'rgba(159,255,168,0.72)';
      ctx.fillText('SURVIVES DEATH', v.x, v.y + v.r + 23);
      ctx.restore();
    },

    _drawStores(ctx, t, inView) {
      for (const s of this.stores) {
        if (!inView(s.x, s.y, 70)) continue;
        const looted = !!s.looted;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + s.x * 0.01);
        ctx.save();
        // Ground marker
        ctx.strokeStyle = looted ? 'rgba(120,130,140,0.25)' : 'rgba(159,255,168,' + (0.25 + 0.15*pulse).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.setLineDash(looted ? [4,6] : [6,6]);
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.stroke();
        ctx.setLineDash([]);
        // Shop icon (small awning/sign)
        if (!looted) {
          ctx.fillStyle = 'rgba(30,40,36,0.85)';
          ctx.fillRect(s.x - 16, s.y - 12, 32, 20);
          ctx.fillStyle = 'rgba(159,255,168,0.85)';
          ctx.fillRect(s.x - 16, s.y - 12, 32, 5);
          ctx.fillStyle = '#9fffa8';
          ctx.font = 'bold 10px sans-serif';
          ctx.fillText('$', s.x, s.y + 2);
        } else {
          ctx.fillStyle = 'rgba(90,96,104,0.5)';
          ctx.fillRect(s.x - 16, s.y - 12, 32, 20);
        }
        // Label
        ctx.font = 'bold 9px sans-serif';
        ctx.fillStyle = looted ? 'rgba(140,150,160,0.55)' : 'rgba(159,255,168,0.9)';
        ctx.fillText(looted ? 'LOOTED' : 'STORE', s.x, s.y - s.r - 10);
        ctx.font = '8px sans-serif';
        ctx.fillStyle = looted ? 'rgba(140,150,160,0.45)' : 'rgba(236,229,213,0.72)';
        ctx.fillText(s.name, s.x, s.y - s.r - 1);
        if (!looted) {
          ctx.fillStyle = 'rgba(159,255,168,0.85)';
          ctx.fillText('+' + s.reward, s.x, s.y + s.r + 12);
        }
        // Progress ring
        if (!looted && s.progress > 0) {
          ctx.strokeStyle = '#9fffa8';
          ctx.lineWidth = 4; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r + 6, -Math.PI/2, -Math.PI/2 + Math.PI*2*Math.min(1, s.progress));
          ctx.stroke();
        }
        ctx.restore();
      }
    },

    _drawPickups(ctx, t, inView) {
      for (const p of this.pickups) {
        if (!p.alive) continue;
        if (!inView(p.x, p.y, 50)) continue;
        const bob = Math.sin(t * 2.6 + (p.bob||0)) * 3;
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + (p.bob||0));
        ctx.save();
        // glow/shadow
        ctx.globalAlpha = 0.18 + pulse * 0.08;
        ctx.fillStyle = p.color || '#fff';
        ctx.beginPath(); ctx.arc(p.x, p.y + bob, 18, 0, Math.PI*2); ctx.fill();
        ctx.globalAlpha = 1;

        if (p.kind === 'weapon') {
          // Gun crate silhouette
          ctx.translate(p.x, p.y + bob);
          ctx.fillStyle = 'rgba(20,24,30,0.9)';
          ctx.strokeStyle = p.color || '#fff';
          ctx.lineWidth = 2;
          this._roundRect(ctx, -18, -10, 36, 20, 4);
          ctx.fill(); ctx.stroke();
          // gun icon
          ctx.fillStyle = p.color || '#ffd166';
          ctx.fillRect(-10, -2, 20, 4);
          ctx.fillRect(-10, -2, 6, 8);
          ctx.fillRect(6, -4, 4, 3);
          ctx.restore();
          // label
          ctx.font = 'bold 9px sans-serif';
          ctx.fillStyle = p.color || '#fff';
          ctx.fillText((p.tier||'').toUpperCase(), p.x, p.y + bob - 20);
          ctx.font = '8px sans-serif';
          ctx.fillStyle = 'rgba(236,229,213,0.85)';
          ctx.fillText(p.name, p.x, p.y + bob + 20);
        } else if (p.kind === 'ammo') {
          ctx.translate(p.x, p.y + bob);
          ctx.fillStyle = 'rgba(28,24,16,0.92)';
          ctx.strokeStyle = '#f2b24b';
          ctx.lineWidth = 2;
          this._roundRect(ctx, -12, -10, 24, 20, 3);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(-6, -5, 4, 10);
          ctx.fillRect(2, -5, 4, 10);
          ctx.fillStyle = '#f2b24b';
          ctx.font = 'bold 8px sans-serif';
          ctx.fillText('AMMO', 0, 15);
          ctx.restore();
          ctx.font = '8px sans-serif';
          ctx.fillStyle = 'rgba(255,209,102,0.9)';
          ctx.fillText('+' + p.amount, p.x, p.y + bob - 18);
        } else if (p.kind === 'armor') {
          ctx.translate(p.x, p.y + bob);
          ctx.fillStyle = 'rgba(16,28,38,0.92)';
          ctx.strokeStyle = '#6ee7ef';
          ctx.lineWidth = 2;
          this._roundRect(ctx, -14, -12, 28, 24, 5);
          ctx.fill(); ctx.stroke();
          // vest icon
          ctx.strokeStyle = '#6ee7ef';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(-6, -6); ctx.lineTo(0, -2); ctx.lineTo(6, -6);
          ctx.moveTo(0, -2); ctx.lineTo(0, 8);
          ctx.stroke();
          ctx.fillStyle = '#6ee7ef';
          ctx.font = 'bold 7px sans-serif';
          ctx.fillText('ARMOR', 0, 18);
          ctx.restore();
          ctx.font = '8px sans-serif';
          ctx.fillStyle = 'rgba(110,231,239,0.95)';
          ctx.fillText('+' + p.amount, p.x, p.y + bob - 20);
        } else if (p.kind === 'health') {
          const big = (+p.amount || 0) >= 50;
          const r = big ? 16 : 12;
          ctx.translate(p.x, p.y + bob);
          // circle background
          ctx.fillStyle = 'rgba(16, 40, 22, 0.92)';
          ctx.strokeStyle = '#66f28a';
          ctx.lineWidth = big ? 2.5 : 2;
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

          // big heal gets an extra outer circle ring
          if (big) {
            ctx.strokeStyle = 'rgba(102,242,138,0.95)';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, Math.PI * 2); ctx.stroke();
          }

          // green plus sign
          ctx.fillStyle = '#7dff9a';
          const arm = big ? 9 : 7;
          const thick = big ? 4 : 3.5;
          ctx.fillRect(-thick / 2, -arm / 2, thick, arm);
          ctx.fillRect(-arm / 2, -thick / 2, arm, thick);
          ctx.restore();

          ctx.font = big ? 'bold 9px sans-serif' : '8px sans-serif';
          ctx.fillStyle = '#8dffab';
          ctx.fillText(big ? 'BIG HEAL' : 'HEAL', p.x, p.y + bob - (big ? 26 : 20));
          ctx.font = '8px sans-serif';
          ctx.fillStyle = 'rgba(170,255,190,0.95)';
          ctx.fillText('+' + (p.amount || 25) + ' HP', p.x, p.y + bob + (big ? 28 : 22));
        } else {
          ctx.restore();
        }
      }
    },

    _drawShops(ctx, t, inView) {
      const list = this.shopSpots || [];
      for (const s of list) {
        if (!s) continue;
        if (!inView(s.x, s.y, 180)) continue;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + (s.x + s.y) * 0.01);
        const r = s.r || 52;
        const color = s.color || '#ffd166';
        const name = (s.name || 'SHOP').toUpperCase();
        const sub = s.kind === 'gun' ? 'GUNS • AMMO • ARMOR' : s.kind === 'medic' ? 'HEALS • ARMOR' : 'BUY CARS';
        ctx.save();

        // Vertical beacon/pillar so it's visible from distance
        const beamH = 72 + pulse * 10;
        const grad = ctx.createLinearGradient(s.x, s.y - beamH, s.x, s.y + 8);
        grad.addColorStop(0, this._rgba(color, 0.0));
        grad.addColorStop(0.35, this._rgba(color, 0.10 + pulse * 0.06));
        grad.addColorStop(1, this._rgba(color, 0.28 + pulse * 0.10));
        ctx.fillStyle = grad;
        ctx.fillRect(s.x - 7, s.y - beamH, 14, beamH + 8);
        ctx.strokeStyle = this._rgba(color, 0.35 + pulse * 0.2);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(s.x - 7, s.y - beamH, 14, beamH + 8);
        // Beacon top glow
        ctx.globalAlpha = 0.25 + pulse * 0.2;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(s.x, s.y - beamH - 2, 10 + pulse * 3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff8df';
        ctx.beginPath(); ctx.arc(s.x, s.y - beamH - 2, 3.5, 0, Math.PI * 2); ctx.fill();

        // Ground ring (bigger/brighter)
        ctx.strokeStyle = this._rgba(color, 0.45 + 0.28 * pulse);
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 7]);
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = this._rgba(color, 0.18 + 0.12 * pulse);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 10, 0, Math.PI * 2); ctx.stroke();

        // Icon box (larger)
        const bw = 44, bh = 30;
        const bx = s.x - bw/2, by = s.y - bh/2 - 2;
        ctx.fillStyle = 'rgba(10,14,20,0.94)';
        ctx.strokeStyle = this._rgba(color, 0.98);
        ctx.lineWidth = 2.5;
        this._roundRect(ctx, bx, by, bw, bh, 6);
        ctx.fill(); ctx.stroke();

        // Icon
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (s.kind === 'gun') {
          ctx.fillRect(s.x - 14, s.y - 4, 26, 5);
          ctx.fillRect(s.x - 14, s.y - 4, 7, 11);
          ctx.fillRect(s.x + 7, s.y - 7, 5, 4);
          ctx.fillStyle = '#fff2bf';
          ctx.fillRect(s.x - 2, s.y - 3, 6, 2);
        } else if (s.kind === 'medic') {
          ctx.fillRect(s.x - 4, s.y - 11, 8, 22);
          ctx.fillRect(s.x - 11, s.y - 4, 22, 8);
        } else if (s.kind === 'dealer') {
          ctx.fillStyle = color;
          ctx.fillRect(s.x - 16, s.y - 3, 32, 10);
          ctx.fillRect(s.x - 11, s.y - 10, 22, 9);
          ctx.fillStyle = '#d9f7ff';
          ctx.fillRect(s.x - 9, s.y - 9, 8, 6);
          ctx.fillRect(s.x + 1, s.y - 9, 8, 6);
          ctx.fillStyle = '#111';
          ctx.beginPath(); ctx.arc(s.x - 10, s.y + 8, 3.5, 0, Math.PI*2); ctx.fill();
          ctx.beginPath(); ctx.arc(s.x + 10, s.y + 8, 3.5, 0, Math.PI*2); ctx.fill();
        } else if (s.kind === 'bodyshop') {
          // Wrench icon
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(s.x - 10, s.y + 8);
          ctx.lineTo(s.x + 2, s.y - 4);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(s.x + 7, s.y - 8, 5, Math.PI * 0.15, Math.PI * 1.6);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(s.x + 10, s.y - 4);
          ctx.lineTo(s.x + 13, s.y - 1);
          ctx.stroke();
        } else {
          ctx.font = 'bold 16px sans-serif';
          ctx.fillText('$', s.x, s.y + 1);
        }

        // Name plate (always visible)
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 12px sans-serif';
        const labelY = s.y - r - 22;
        const tw = Math.max(72, ctx.measureText(name).width + 18);
        ctx.fillStyle = 'rgba(10,14,20,0.82)';
        this._roundRect(ctx, s.x - tw/2, labelY - 10, tw, 20, 8);
        ctx.fill();
        ctx.strokeStyle = this._rgba(color, 0.9);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = this._rgba(color, 0.98);
        ctx.fillText(name, s.x, labelY + 1);

        // Sub label
        ctx.font = 'bold 9px sans-serif';
        ctx.fillStyle = 'rgba(236,229,213,0.92)';
        ctx.fillText(sub, s.x, s.y + r + 16);
        ctx.font = '8px sans-serif';
        ctx.fillStyle = this._rgba(color, 0.85);
        ctx.fillText('OPEN  •  PRESS E', s.x, s.y + r + 28);

        ctx.restore();
      }
    },

    _rgba(hex, a) {
      // Accept #rgb/#rrggbb or fallback
      try {
        if (!hex || typeof hex !== 'string') return 'rgba(255,255,255,' + a + ')';
        let h = hex.trim().replace('#','');
        if (h.length === 3) h = h.split('').map(ch=>ch+ch).join('');
        if (h.length !== 6) return hex;
        const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
        return 'rgba(' + r + ',' + g + ',' + b + ',' + (a == null ? 1 : a) + ')';
      } catch(e) { return 'rgba(255,255,255,' + (a==null?1:a) + ')'; }
    },

    _drawStoreMinigame(ctx) {
      const m = this.activeRobbery;
      if (!m) return;
      // DOM UI renders the minigame popup; skip canvas duplicate.
      return;
      const W = (NC.CFG && NC.CFG.VIEW_W) || 1280;
      const H = (NC.CFG && NC.CFG.VIEW_H) || 720;
      const pw = 560, ph = 360;
      const px = Math.round((W - pw) / 2);
      const py = Math.round((H - ph) / 2);

      // Dim background
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 0, W, H);

      // Panel
      ctx.fillStyle = 'rgba(18, 20, 26, 0.96)';
      ctx.strokeStyle = '#f2b24b';
      ctx.lineWidth = 2;
      this._roundRect(ctx, px, py, pw, ph, 10);
      ctx.fill();
      ctx.stroke();

      // Header
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('STORE ROBBERY', px + 24, py + 18);
      ctx.fillStyle = '#ece5d5';
      ctx.font = '14px sans-serif';
      ctx.fillText(m.name || 'Store', px + 24, py + 48);

      // Timer bar
      const tRatio = clamp((m.timer || 0) / (m.maxTimer || 18), 0, 1);
      const barX = px + 24, barY = py + 76, barW = pw - 48, barH = 16;
      ctx.fillStyle = '#2a2f39';
      this._roundRect(ctx, barX, barY, barW, barH, 6); ctx.fill();
      ctx.fillStyle = tRatio < 0.25 ? '#ef4444' : (tRatio < 0.5 ? '#f2b24b' : '#7fe38a');
      this._roundRect(ctx, barX, barY, Math.max(0, barW * tRatio), barH, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1;
      this._roundRect(ctx, barX, barY, barW, barH, 6); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Cops arrive in ' + Math.max(0, m.timer).toFixed(1) + 's', px + pw/2, barY + 2);

      // Stats
      ctx.textAlign = 'left';
      ctx.font = '14px sans-serif';
      ctx.fillStyle = '#d7d2c6';
      const statsY = py + 110;
      ctx.fillText('Intimidation: ' + Math.round(m.intimidation) + '%', px + 24, statsY);
      ctx.fillText('Civilians in room: ' + m.civilians, px + 24, statsY + 24);
      ctx.fillText('Register: ' + m.cashGrabbed + ' / ' + m.cashTotal + ' coins', px + 24, statsY + 48);
      ctx.fillStyle = m.registerOpen ? '#7fe38a' : '#f2b24b';
      ctx.fillText(m.registerOpen ? 'Register: OPEN' : 'Register: locked (threaten clerk)', px + 300, statsY);

      // Message
      ctx.fillStyle = 'rgba(255,209,102,0.12)';
      ctx.fillRect(px + 24, py + 182, pw - 48, 44);
      ctx.strokeStyle = 'rgba(255,209,102,0.25)';
      ctx.strokeRect(px + 24, py + 182, pw - 48, 44);
      ctx.fillStyle = '#ffe7a3';
      ctx.font = '14px sans-serif';
      ctx.fillText(m.message || '', px + 34, py + 197);

      // Buttons
      const btns = [
        { label:'[1/T] Threaten Clerk', action:'threaten', color:'#f2b24b' },
        { label:'[2/C] Scare Civilians', action:'scare', color:'#6ee7ef' },
        { label:'[3/G] Grab Register', action:'rob', color:'#9fffa8' },
        { label:'[4/E] Exit to Street', action:'exit', color:'#ff8e8e' }
      ];
      const bw = 240, bh = 38, gap = 14;
      const startX = px + 28;
      const startY = py + 244;
      m._buttons = [];
      for (let i=0;i<btns.length;i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = startX + col * (bw + gap);
        const by = startY + row * (bh + gap);
        const b = btns[i];
        m._buttons.push({ x:bx, y:by, w:bw, h:bh, action:b.action });

        const hover = (NC.Input && NC.Input.mouse && NC.Input.mouse.screenX >= bx && NC.Input.mouse.screenX <= bx+bw && NC.Input.mouse.screenY >= by && NC.Input.mouse.screenY <= by+bh);
        ctx.fillStyle = hover ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2;
        this._roundRect(ctx, bx, by, bw, bh, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = b.color;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.label, bx + bw/2, by + bh/2 + 1);
      }

      // Footer
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#9aa3ad';
      ctx.font = '12px sans-serif';
      ctx.fillText('Grab cash then exit before cops arrive. Leaving through exit returns to the street.', px + pw/2, py + ph - 28);

      ctx.restore();
    },

    _roundRect(ctx, x, y, w, h, r) {
      r = Math.min(r, w/2, h/2);
      ctx.beginPath();
      ctx.moveTo(x+r, y);
      ctx.arcTo(x+w, y, x+w, y+h, r);
      ctx.arcTo(x+w, y+h, x, y+h, r);
      ctx.arcTo(x, y+h, x, y, r);
      ctx.arcTo(x, y, x+w, y, r);
      ctx.closePath();
    },

    _drawBank(ctx, b, t, inView) {
      const m = b.marker, r = m.r || 52;
      if (!inView(m.x, m.y, r + 60)) return;
      const robbed = b.status === 'robbed';
      const avail = !robbed && this._isAvailable(b);
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + m.x * 0.01);
      ctx.save();

      // Marker ring.
      ctx.strokeStyle = robbed ? 'rgba(139,149,163,0.35)'
        : avail ? 'rgba(255,209,102,' + (0.5 + 0.3 * pulse).toFixed(3) + ')'
        : 'rgba(139,149,163,0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash(avail && !robbed ? [8, 6] : []);
      ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // Diamond (rotated square) vault glyph.
      const s = (avail ? 17 + pulse * 3 : 16);
      ctx.save();
      ctx.translate(m.x, m.y); ctx.rotate(Math.PI / 4);
      if (robbed) {
        ctx.fillStyle = 'rgba(70,76,86,0.85)'; ctx.strokeStyle = 'rgba(139,149,163,0.7)';
      } else if (avail) {
        ctx.fillStyle = 'rgba(255,177,71,' + (0.75 + 0.25 * pulse).toFixed(3) + ')';
        ctx.strokeStyle = '#ffd166';
      } else {
        ctx.fillStyle = 'rgba(80,86,98,0.8)'; ctx.strokeStyle = 'rgba(214,120,120,0.8)';
      }
      ctx.lineWidth = 2;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.strokeRect(-s / 2, -s / 2, s, s);
      ctx.restore();

      if (!avail && !robbed) {
        // Red-ish padlock.
        ctx.strokeStyle = 'rgba(216,96,96,0.95)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(m.x, m.y - 7, 5, Math.PI, 0); ctx.stroke();
        ctx.fillStyle = 'rgba(216,96,96,0.9)';
        ctx.fillRect(m.x - 6, m.y - 7, 12, 10);
        ctx.fillStyle = '#1b2029';
        ctx.beginPath(); ctx.arc(m.x, m.y - 2, 2, 0, Math.PI * 2); ctx.fill();
      }
      if (robbed) {
        ctx.strokeStyle = 'rgba(139,149,163,0.9)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x - 8, m.y); ctx.lineTo(m.x - 2, m.y + 6); ctx.lineTo(m.x + 9, m.y - 8);
        ctx.stroke();
      }

      // Hold progress arc.
      if (!robbed && b.progress > 0) {
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(m.x, m.y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, b.progress));
        ctx.stroke();
      }

      // Labels.
      ctx.font = 'bold 11px sans-serif';
      ctx.fillStyle = robbed ? 'rgba(139,149,163,0.8)'
        : avail ? 'rgba(255,209,102,0.95)' : 'rgba(200,110,110,0.9)';
      ctx.fillText('BANK', m.x, m.y - r - 22);
      ctx.font = '9px sans-serif';
      ctx.fillStyle = 'rgba(236,229,213,0.7)';
      ctx.fillText(b.name || '', m.x, m.y - r - 10);
      ctx.font = 'bold 9px sans-serif';
      if (robbed) { ctx.fillStyle = 'rgba(139,149,163,0.85)'; ctx.fillText('ROBBED', m.x, m.y + r + 14); }
      else if (!avail) { ctx.fillStyle = 'rgba(216,96,96,0.9)'; ctx.fillText('LOCKED', m.x, m.y + r + 14); }
      else { ctx.fillStyle = 'rgba(255,209,102,0.85)'; ctx.fillText('+' + b.reward, m.x, m.y + r + 14); }
      ctx.restore();
    },

    _drawParticles(ctx) {
      if (!this.particles.length) return;
      ctx.save();
      for (const pt of this.particles) {
        const a = 1 - pt.life / pt.maxLife;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = pt.color;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  };
})();
