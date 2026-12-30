/* VESPER NOIR: 1000 — Player (Mara Voss). Contract: docs/CONTRACTS.md §4 Player.
 * Classic script, window.NC. All optional modules guarded so this loads standalone.
 * Weapon tiers + ammo + armor owned here. */
(function () {
  'use strict';
  const NC = window.NC = window.NC || {};

  function cfgStart() {
    const s = (NC.CFG && NC.CFG.PLAYER_START) || { x: 320, y: 716 };
    return { x: +s.x || 320, y: +s.y || 716 };
  }
  function clampLand(x, y, r) {
    const c = NC.CFG || {};
    const lr = c.LAND_RIGHT || 3480, lb = c.LAND_BOTTOM || 2480;
    return {
      x: Math.min(Math.max(x, r), lr - r),
      y: Math.min(Math.max(y, r), lb - r)
    };
  }
  function resolve(x, y, r) {
    if (NC.World && NC.World.resolveCircle) {
      const out = NC.World.resolveCircle(x, y, r);
      return { x: out.x, y: out.y };
    }
    return clampLand(x, y, r);
  }

  // Keep on-foot player from walking over any car (including damaged/on-fire/parked/player-owned).
  function resolvePlayerVsCars(x, y, r) {
    const clampV = (v, a, b) => Math.max(a, Math.min(b, v));
    const V = NC.Vehicles;
    const list = V && (V.list || V.cars);
    if (!list || !list.length) return { x: x, y: y };
    const rr = (r != null) ? r : 11;
    for (let i = 0; i < list.length; i++) {
      const car = list[i];
      if (!car || car.dead || car.removed) continue;
      const hw = ((+car.w) || 40) * 0.5;
      const hh = ((+car.h) || 20) * 0.5;
      const dx = x - (+car.x || 0);
      const dy = y - (+car.y || 0);
      const maxR = hw + rr + 4;
      if ((dx * dx + dy * dy) > maxR * maxR) continue;
      const ang = -(+car.angle || 0);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const lx = dx * ca - dy * sa;
      const ly = dx * sa + dy * ca;
      if (Math.abs(lx) > hw + rr || Math.abs(ly) > hh + rr) continue;
      const cx = clampV(lx, -hw, hw);
      const cy = clampV(ly, -hh, hh);
      let ox = lx - cx;
      let oy = ly - cy;
      const dist2 = ox * ox + oy * oy;
      let pushLX = 0, pushLY = 0;
      if (dist2 < rr * rr) {
        if (dist2 > 0.0001) {
          const d = Math.sqrt(dist2);
          const overlap = rr - d;
          pushLX = (ox / d) * overlap;
          pushLY = (oy / d) * overlap;
        } else {
          const penX = hw - Math.abs(lx);
          const penY = hh - Math.abs(ly);
          if (penX < penY) {
            const sx = lx < 0 ? -1 : 1;
            pushLX = sx * (penX + rr + 0.5);
            pushLY = 0;
          } else {
            const sy = ly < 0 ? -1 : 1;
            pushLX = 0;
            pushLY = sy * (penY + rr + 0.5);
          }
        }
        const ica = Math.cos(-ang), isa = Math.sin(-ang);
        x += pushLX * ica - pushLY * isa;
        y += pushLX * isa + pushLY * ica;
      }
    }
    return { x: x, y: y };
  }
  function sfx(name) { if (NC.Audio && NC.Audio.sfx) { try { NC.Audio.sfx(name); } catch (e) {} } }
  function shake(n) { if (NC.Camera && NC.Camera.addShake) { try { NC.Camera.addShake(n); } catch (e) {} } }
  function emit(type, detail) { if (NC.Events && NC.Events.emit) { try { NC.Events.emit(type, detail); } catch (e) {} } }
  function inputDown(code) { return !!(NC.Input && NC.Input.isDown && NC.Input.isDown(code)); }
  function justPressed(code) { return !!(NC.Input && NC.Input.justPressed && NC.Input.justPressed(code)); }
  function consume(code) { if (NC.Input && NC.Input.consume) { try { NC.Input.consume(code); } catch (e) {} } }

  // Weapon tiers: common -> mythic. Higher = more damage, larger mag/reserve, faster fire/reload, better range.
  const WEAPON_TIERS = NC.WeaponTiers = {
    common:    { id:'common',    tier:'common',    name:'Street Pistol',  damage:12, magSize:10, fireRate:0.22, reloadTime:1.30, bulletSpeed:980,  range:0.90, ammoCapacity:40,  reserveMax:40,  color:'#cfd6df', glow:'#e8eef5' },
    uncommon:  { id:'uncommon',  tier:'uncommon',  name:'Vesper .45',     damage:18, magSize:12, fireRate:0.18, reloadTime:1.15, bulletSpeed:1080, range:1.00, ammoCapacity:72,  reserveMax:72,  color:'#6ee7ef', glow:'#a8f6fb' },
    rare:      { id:'rare',      tier:'rare',      name:"Mara's Sidearm", damage:26, magSize:15, fireRate:0.15, reloadTime:1.00, bulletSpeed:1180, range:1.10, ammoCapacity:120, reserveMax:120, color:'#5aa7ff', glow:'#9dcbff' },
    legendary: { id:'legendary', tier:'legendary', name:'Nightbreaker',   damage:38, magSize:20, fireRate:0.12, reloadTime:0.85, bulletSpeed:1300, range:1.25, ammoCapacity:180, reserveMax:180, color:'#f2b24b', glow:'#ffd37a' },
    mythic:    { id:'mythic',    tier:'mythic',    name:'Widowmaker',     damage:55, magSize:28, fireRate:0.09, reloadTime:0.70, bulletSpeed:1450, range:1.40, ammoCapacity:260, reserveMax:260, color:'#d86bff', glow:'#f0a8ff' }
  };
  const TIER_ORDER = ['common','uncommon','rare','legendary','mythic'];

  function cloneWeapon(def) {
    if (!def) return null;
    // Copy known fields; preserve any extra fields harmlessly.
    const out = {};
    for (const k in def) out[k] = def[k];
    // Normalize aliases (accept common alternate schemas from interactions/pickups)
    const tierRaw = String(out.tier || out.id || out.type || 'common').toLowerCase();
    const tierAlias = { epic: 'legendary', legendary: 'legendary' };
    out.tier = tierAlias[tierRaw] || tierRaw;
    out.id = out.id || out.tier;
    out.name = out.name || (WEAPON_TIERS[out.tier] && WEAPON_TIERS[out.tier].name) || out.label || 'Pistol';
    out.damage = +(out.damage != null ? out.damage : 12);
    const magSizeRaw = out.magSize != null ? out.magSize : (out.mag != null ? out.mag : (out.clipSize != null ? out.clipSize : 10));
    out.magSize = Math.max(1, Math.round(+magSizeRaw || 10));
    out.clipSize = out.magSize;
    out.fireRate = Math.max(0.04, +(out.fireRate != null ? out.fireRate : (out.fireDelay != null ? out.fireDelay : 0.2)));
    out.reloadTime = Math.max(0.2, +(out.reloadTime != null ? out.reloadTime : 1.1));
    out.bulletSpeed = Math.max(200, +(out.bulletSpeed != null ? out.bulletSpeed : 1000));
    out.range = Math.max(0.2, +(out.range != null ? out.range : 1.0));
    const reserveRaw = out.reserveMax != null ? out.reserveMax
      : (out.ammoCapacity != null ? out.ammoCapacity
      : (out.reserve != null ? out.reserve
      : (out.ammoPack != null ? Math.max(40, Math.round((+out.ammoPack || 0) * 2)) : 40)));
    const cap = Math.max(out.magSize, Math.round(+reserveRaw || 40));
    out.reserveMax = cap;
    out.ammoCapacity = cap;
    out.color = out.color || '#f2b24b';
    out.glow = out.glow || out.color;
    // Remove ambiguous static "mag" field (capacity) so UI/legacy readers don't
    // mistake it for current ammo-in-mag. Current ammo is synced separately.
    delete out.mag;
    return out;
  }

  function resolveWeaponDef(defOrName) {
    if (!defOrName) return null;
    if (typeof defOrName === 'string') {
      const keyRaw = defOrName.toLowerCase().trim();
      const key = keyRaw === 'epic' ? 'legendary' : keyRaw;
      if (WEAPON_TIERS[key]) return cloneWeapon(WEAPON_TIERS[key]);
      // allow matching by name
      for (let i = 0; i < TIER_ORDER.length; i++) {
        const w = WEAPON_TIERS[TIER_ORDER[i]];
        if (w.name.toLowerCase() === key || w.name.toLowerCase() === keyRaw) return cloneWeapon(w);
      }
      return null;
    }
    if (typeof defOrName === 'object') {
      // If it's {tier:'rare'} or {weapon:'rare'} pick base then overlay
      const tierRaw = String(defOrName.tier || defOrName.id || defOrName.weapon || defOrName.weaponId || '').toLowerCase();
      const tierKey = tierRaw === 'epic' ? 'legendary' : tierRaw;
      const base = WEAPON_TIERS[tierKey] ? cloneWeapon(WEAPON_TIERS[tierKey]) : null;
      if (base) {
        // overlay explicit numeric/name overrides if provided
        for (const k in defOrName) {
          if (k === 'tier' || k === 'id' || k === 'weapon') continue;
          base[k] = defOrName[k];
        }
        // keep canonical tier/id for the base weapon
        base.tier = tierKey;
        base.id = tierKey;
        return cloneWeapon(base);
      }
      // custom weapon object
      if (defOrName.name || defOrName.damage != null || defOrName.magSize != null || defOrName.mag != null) return cloneWeapon(defOrName);
      return null;
    }
    return null;
  }

  const Player = NC.Player = {
    x: 320, y: 716, angle: 0,
    hp: 100, maxHp: 100,
    inCar: null,
    alive: true,
    reloadT: 0,
    ammo: 0, // compat mirror of ammoInMag
    ammoInMag: 0,
    ammoReserve: 0,
    weapon: null, // current weapon def or null (empty hand)
    armor: 0,
    maxArmor: 100,
    smallHeals: 0,
    bigHeals: 0,
    maxSmallHeals: 5,
    maxBigHeals: 3,
    aimX: 320, aimY: 716,
    // extras (stable, harmless)
    fireT: 0, muzzleT: 0, hurtT: 99, sinceHurt: 99,
    walkT: 0, moving: false, sprinting: false,
    stamina: 100,
    maxStamina: 100,
    staminaExhausted: false,
    particles: [],
    combatTarget: null,
    target: null,
    _pickupBound: false,

    init() {
      this._bindPickups();
      const s = cfgStart();
      this._applyFullReset(s.x, s.y, { keepLoadout: false });
    },

    reset(x, y) {
      if (x === undefined || y === undefined) {
        const s = cfgStart();
        if (x === undefined) x = s.x;
        if (y === undefined) y = s.y;
      }
      // New game: no gun, no ammo, no armor.
      this._applyFullReset(+x, +y, { keepLoadout: false });
    },

    respawn() {
      const s = cfgStart();
      // Death/bust penalty: lose gun, ammo, armor, and heals on respawn (coins already fined in main).
      this._applyFullReset(s.x, s.y, { keepLoadout: false });
    },

    _bindPickups() {
      if (this._pickupBound || !NC.Events || !NC.Events.on) return;
      this._pickupBound = true;
      NC.Events.on('pickup:weapon', (d) => {
        try { this._handleWeaponPickup(d); } catch (e) {}
      });
      NC.Events.on('pickup:ammo', (d) => {
        try {
          const amount = (d && (d.amount != null ? d.amount : d.ammo != null ? d.ammo : d.count)) != null
            ? (d.amount != null ? d.amount : (d.ammo != null ? d.ammo : d.count)) : d;
          this.addAmmo(amount);
        } catch (e) {}
      });
      NC.Events.on('pickup:armor', (d) => {
        try {
          const amount = (d && (d.amount != null ? d.amount : d.armor != null ? d.armor : d.value)) != null
            ? (d.amount != null ? d.amount : (d.armor != null ? d.armor : d.value)) : d;
          this.addArmor(amount);
        } catch (e) {}
      });
      NC.Events.on('pickup:health', (d) => {
        try {
          const amount = (d && (d.amount != null ? d.amount : d.health != null ? d.health : d.hp != null ? d.hp : d.value)) != null
            ? (d.amount != null ? d.amount : (d.health != null ? d.health : (d.hp != null ? d.hp : d.value))) : d;
          this.heal(amount);
        } catch (e) {}
      });
      // Alias for convenience.
      NC.Events.on('pickup:gun', (d) => {
        try { this._handleWeaponPickup(d); } catch (e) {}
      });
    },

    _handleWeaponPickup(d) {
      if (!d) return null;
      // Supports: string tier, weapon def, {tier, ammo}, {weapon, ammoInMag, ammoReserve}
      let def = null;
      let ammoInMag = null;
      let ammoReserve = null;
      if (typeof d === 'string') {
        def = resolveWeaponDef(d);
      } else if (typeof d === 'object') {
        def = resolveWeaponDef(d.weapon || d.tier || d.id || d.def || d);
        if (d.ammoInMag != null) ammoInMag = +d.ammoInMag;
        if (d.ammoReserve != null) ammoReserve = +d.ammoReserve;
        if (d.mag != null && ammoInMag == null) ammoInMag = +d.mag;
        if (d.reserve != null && ammoReserve == null) ammoReserve = +d.reserve;
        // 'ammo' is treated as reserve ammo to grant on pickup (mag fills by default).
        if (d.ammo != null && ammoReserve == null && ammoInMag == null) {
          ammoReserve = +d.ammo;
        }
      }
      if (!def) return null;
      const opts = { ammoInMag, ammoReserve, pickup: true };
      return this.equipWeapon(def, opts);
    },

    _syncAmmoFields() {
      // Keep legacy/alternate field names in sync (interactions/UI use mixed names).
      // Single source of truth: ammoInMag (current mag rounds) + ammoReserve (shared reserve pool).
      this.ammoInMag = Math.max(0, Math.round(+this.ammoInMag || 0));
      this.ammoReserve = Math.max(0, Math.round(+this.ammoReserve || 0));
      if (this.weapon) {
        const magSize = Math.max(1, Math.round(+this.weapon.magSize || +this.weapon.clipSize || 1));
        const cap = Math.max(0, Math.round(+this.weapon.reserveMax || +this.weapon.ammoCapacity || 0));
        this.ammoInMag = Math.min(magSize, this.ammoInMag);
        // Shared ammo pool across guns: keep reserve as-is (clamped to sane max),
        // do not discard on gun switch just because new gun has smaller reserveMax.
        const reserveCap = Math.max(cap, Math.max(0, Math.round(+this.ammoReserveMax || 0)), 260);
        this.ammoReserve = Math.min(reserveCap, this.ammoReserve);
        this.ammoReserveMax = reserveCap;
        this.maxAmmo = magSize;
        this.weaponName = this.weapon.name || this.weaponName || '';
        this.weaponTier = this.weapon.tier || this.weaponTier || '';
        // Mirror current ammo onto weapon object because UI reads weapon fields first.
        this.weapon.magSize = magSize;
        this.weapon.clipSize = magSize;
        this.weapon.ammoInMag = this.ammoInMag;
        this.weapon.magAmmo = this.ammoInMag;
        this.weapon.ammo = this.ammoInMag; // current mag (legacy readers)
        this.weapon.mag = this.ammoInMag;   // current mag (UI fallback reads this)
        this.weapon.reserveAmmo = this.ammoReserve;
        this.weapon.ammoReserve = this.ammoReserve;
        this.weapon.reserve = this.ammoReserve;
        this.weapon.reserveMax = reserveCap;
        this.weapon.ammoCapacity = reserveCap;
      } else {
        this.maxAmmo = 0;
        this.weaponName = this.weaponName || '';
        this.weaponTier = this.weaponTier || '';
      }
      // Player-level legacy mirrors
      this.ammo = this.ammoInMag;
      this.magAmmo = this.ammoInMag;
      this.reserveAmmo = this.ammoReserve;
      this.reserve = this.ammoReserve;
    },

    _applyFullReset(x, y, opts) {
      opts = opts || {};
      const keepLoadout = !!opts.keepLoadout;
      // If we were somehow driving, relinquish it before dropping the ref.
      if (this.inCar) {
        try { if (this.inCar.driver === 'player') this.inCar.driver = null; } catch (e) {}
        this.inCar = null;
      }
      const p = resolve(+x || 0, +y || 0, 11);
      this.x = p.x; this.y = p.y;
      this.angle = 0;
      this.hp = this.maxHp = 100;
      this.alive = true;
      this.reloadT = 0;
      this.fireT = 0; this.muzzleT = 0; this.hurtT = 99; this.sinceHurt = 99;
      this.walkT = 0; this.moving = false; this.sprinting = false;
      this.stamina = this.maxStamina || 100;
      this.staminaExhausted = false;
      this.particles.length = 0;
      this.aimX = this.x + 60; this.aimY = this.y;

      if (!keepLoadout) {
        this.weapon = null;
        this.ammoInMag = 0;
        this.ammoReserve = 0;
        this.ammo = 0;
        this.reserveAmmo = 0;
        this.magAmmo = 0;
        this.reserve = 0;
        this.armor = 0;
        this.maxArmor = 100;
        this.smallHeals = 0;
        this.bigHeals = 0;
        this.maxSmallHeals = 5;
        this.maxBigHeals = 3;
        this.weaponName = '';
        this.weaponTier = '';
        this.maxAmmo = 0;
        this._lastAmmoInMag = 0;
        this._lastAmmoReserve = 0;
      } else {
        // Keep weapon/ammo/armor. Clamp to current weapon limits.
        this.maxArmor = 100;
        this.armor = Math.max(0, Math.min(this.maxArmor, +this.armor || 0));
        this.maxSmallHeals = 5;
        this.maxBigHeals = 3;
        this.smallHeals = Math.max(0, Math.min(this.maxSmallHeals, Math.round(+this.smallHeals || 0)));
        this.bigHeals = Math.max(0, Math.min(this.maxBigHeals, Math.round(+this.bigHeals || 0)));
        this._lastAmmoInMag = Math.max(0, Math.round(+this.ammoInMag || 0));
        this._lastAmmoReserve = Math.max(0, Math.round(+this.ammoReserve || 0));
        if (this.weapon) {
          const cap = this.weapon.reserveMax || this.weapon.ammoCapacity || 0;
          this.ammoReserve = Math.max(0, Math.min(cap, Math.round(+this.ammoReserve || 0)));
          this.ammoInMag = Math.max(0, Math.min(this.weapon.magSize || 0, Math.round(+this.ammoInMag || 0)));
          this.ammo = this.ammoInMag;
          this._syncAmmoFields();
        } else {
          // No weapon but keep shared reserve pool.
          this.ammoInMag = 0;
          this.ammoReserve = Math.max(0, Math.round(+this.ammoReserve || +this.reserveAmmo || 0));
          this.ammo = 0;
          this.reserveAmmo = this.ammoReserve;
          this.reserve = this.ammoReserve;
          this.maxAmmo = 0;
          this._lastAmmoInMag = 0;
          this._lastAmmoReserve = this.ammoReserve;
        }
      }
      this._ensureTarget();
    },

    // --- Public weapon/ammo/armor API ---
    equipWeapon(weaponDefOrName, opts) {
      opts = opts || {};
      const def = resolveWeaponDef(weaponDefOrName);
      if (!def) return null;
      const old = this.weapon;
      const hadWeapon = !!old;
      this.weapon = def;
      this.reloadT = 0;
      this.fireT = Math.min(this.fireT, 0.1);

      const mag = def.magSize;
      const cap = def.reserveMax;
      const pickupLike = !!(opts.pickup || opts.grantReserve || opts.fromPickup);
      const explicitMag = (opts.ammoInMag != null || opts.mag != null);
      const explicitReserve = (opts.ammoReserve != null || opts.reserve != null);
      const explicitAmmo = (explicitMag || explicitReserve || opts.ammo != null);
      const same = !!(old && (old.name === def.name || old.tier === def.tier));

      // Shared reserve pool: one ammo type across all guns.
      let magAmmo = this.ammoInMag;
      let reserveAmmo = this.ammoReserve;

      // Default: keep reserve pool; clamp mag to new gun.
      if (!explicitMag) {
        if (hadWeapon) magAmmo = Math.min(mag, Math.max(0, Math.round(+this.ammoInMag || 0)));
        else magAmmo = mag; // first gun comes ready
      } else {
        magAmmo = Math.round(+(opts.ammoInMag != null ? opts.ammoInMag : opts.mag) || 0);
      }

      if (explicitReserve) {
        reserveAmmo = Math.round(+(opts.ammoReserve != null ? opts.ammoReserve : opts.reserve) || 0);
      } else if (opts.ammo != null && !explicitMag) {
        // Plain `ammo` on pickup means "give this much ammo" (total grant) for convenience.
        // Treat as reserve/mixed grant while preserving shared-pool semantics.
        const grant = Math.max(0, Math.round(+opts.ammo || 0));
        if (!hadWeapon) {
          // New gun: fill mag first, rest to reserve.
          magAmmo = Math.min(mag, grant);
          reserveAmmo = Math.max(0, grant - magAmmo);
        } else if (pickupLike) {
          // Existing gun pickup with ammo payload: add to reserve pool.
          reserveAmmo = Math.max(0, Math.round(+this.ammoReserve || 0) + grant);
        } else {
          reserveAmmo = grant;
        }
      } else if (!hadWeapon && !explicitReserve) {
        // First pickup/load with no explicit reserve: give a decent starter reserve.
        reserveAmmo = Math.max(Math.round(+this.ammoReserve || 0), Math.round(cap * 0.5));
      }
      // else keep existing reserve pool (shared ammo across guns)

      // If pickup specified only {ammo: N} and mag was not specified, prefer filling mag then reserve
      // while not discarding existing reserve pool.
      if (pickupLike && !explicitMag && !explicitReserve && opts.ammo != null && hadWeapon) {
        const needMag = Math.max(0, mag - Math.max(0, Math.round(+this.ammoInMag || 0)));
        if (needMag > 0) {
          const grant = Math.max(0, Math.round(+opts.ammo || 0));
          const toMag = Math.min(needMag, grant);
          magAmmo = Math.max(0, Math.round(+this.ammoInMag || 0)) + toMag;
          reserveAmmo = Math.max(0, Math.round(+this.ammoReserve || 0) + Math.max(0, grant - toMag));
        }
      }

      // Same weapon pickup with no explicit ammo: keep ammo and top up reserve a bit.
      if (same && !explicitAmmo && pickupLike) {
        magAmmo = Math.min(mag, Math.max(0, Math.round(+this.ammoInMag || 0)));
        reserveAmmo = Math.max(0, Math.round(+this.ammoReserve || 0)) + Math.max(Math.round(mag * 0.5), Math.round(+opts.ammoBonus || 0));
      } else if (pickupLike && opts.ammoBonus != null) {
        reserveAmmo = Math.max(0, Math.round((reserveAmmo || 0) + (+opts.ammoBonus || 0)));
      }

      // Ensure pickups always grant at least some reserve for a newly acquired gun.
      if (pickupLike && !same && !explicitReserve && opts.ammo == null && reserveAmmo <= 0) {
        reserveAmmo = Math.max(0, Math.round(cap * 0.5));
      }

      // Never reduce reserve below existing pool unless explicitly requested.
      if (!explicitReserve && opts.ammo == null && opts.ammoBonus == null && hadWeapon) {
        reserveAmmo = Math.max(reserveAmmo, Math.max(0, Math.round(+this.ammoReserve || 0)));
      }

      const reserveCap = Math.max(cap, Math.max(0, Math.round(+this.ammoReserveMax || 0)), 260);
      this.ammoReserveMax = reserveCap;
      this.ammoInMag = Math.max(0, Math.min(mag, Math.round(+magAmmo || 0)));
      this.ammoReserve = Math.max(0, Math.min(reserveCap, Math.round(+reserveAmmo || 0)));
      // If mag is not full and we have reserve, leave reload to normal flow (don't auto-steal here except explicit fill).
      this._syncAmmoFields();

      emit('player:weaponEquipped', { weapon: this.weapon, old: old || null });
      sfx('pickup');
      return this.weapon;
    },

    giveWeapon(weaponDefOrName, ammo) {
      // Convenience for interactions/other modules.
      if (ammo && typeof ammo === 'object') return this.equipWeapon(weaponDefOrName, ammo);
      const opts = {};
      if (ammo != null) opts.ammo = +ammo;
      opts.pickup = true;
      return this.equipWeapon(weaponDefOrName, opts);
    },

    addAmmo(amount) {
      if (amount && typeof amount === 'object') {
        amount = amount.amount != null ? amount.amount
          : (amount.ammo != null ? amount.ammo
          : (amount.count != null ? amount.count
          : (amount.reserve != null ? amount.reserve
          : (amount.ammoReserve != null ? amount.ammoReserve : amount.value))));
      }
      amount = Math.round(+amount || 0);
      if (!amount) return this.ammoReserve || 0;

      // One ammo type shared across guns. Stash reserve even if unarmed.
      const weaponCap = this.weapon ? (this.weapon.reserveMax || this.weapon.ammoCapacity || 0) : 0;
      const cap = Math.max(weaponCap, Math.max(0, Math.round(+this.ammoReserveMax || 0)), 260);
      const before = Math.max(0, Math.round(+this.ammoReserve || 0));
      this.ammoReserve = cap > 0 ? Math.max(0, Math.min(cap, before + amount)) : Math.max(0, before + amount);

      // Auto-reload if we have a gun, mag empty, and reserve available.
      if (this.weapon && this.alive && this.ammoInMag <= 0 && this.ammoReserve > 0 && this.reloadT <= 0) {
        this._startReload();
      }
      this._syncAmmoFields();
      emit('player:ammoChanged', { ammoInMag: this.ammoInMag, ammoReserve: this.ammoReserve, weapon: this.weapon });
      // Back-compat event name used by some modules/UI hooks.
      emit('player:ammo', { amount: amount, ammoInMag: this.ammoInMag, ammoReserve: this.ammoReserve, reserve: this.ammoReserve });
      sfx('pickup');
      return this.ammoReserve;
    },

    addArmor(amount) {
      amount = Math.round(+amount || 0);
      if (!amount) return this.armor;
      this.maxArmor = 100;
      this.armor = Math.max(0, Math.min(this.maxArmor, (Math.round(+this.armor || 0) + amount)));
      emit('player:armorChanged', { armor: this.armor, maxArmor: this.maxArmor });
      sfx('pickup');
      return this.armor;
    },

    addHealItem(type, count) {
      count = Math.max(1, Math.round(+count || 1));
      const t = String(type || '').toLowerCase();
      if (t === 'small' || t === 'smallheal' || t === 'bandage' || t === 'med_small') {
        const before = Math.max(0, Math.round(+this.smallHeals || 0));
        this.smallHeals = Math.min(this.maxSmallHeals || 5, before + count);
        const added = this.smallHeals - before;
        if (added > 0) emit('player:healItemChanged', { type: 'small', smallHeals: this.smallHeals, bigHeals: this.bigHeals, added: added });
        return added;
      }
      if (t === 'big' || t === 'bigheal' || t === 'medkit' || t === 'med_big') {
        const before = Math.max(0, Math.round(+this.bigHeals || 0));
        this.bigHeals = Math.min(this.maxBigHeals || 3, before + count);
        const added = this.bigHeals - before;
        if (added > 0) emit('player:healItemChanged', { type: 'big', smallHeals: this.smallHeals, bigHeals: this.bigHeals, added: added });
        return added;
      }
      return 0;
    },

    canUseHeal(type) {
      if (!this.alive || this.inCar) return false;
      if (!(this.hp < this.maxHp)) return false;
      const t = String(type || '').toLowerCase();
      if (t === 'small') return (Math.round(+this.smallHeals || 0) > 0);
      if (t === 'big') return (Math.round(+this.bigHeals || 0) > 0);
      return false;
    },

    useHeal(type) {
      if (!this.alive || this.inCar) return false;
      if (NC.Interactions && NC.Interactions.isBusy && NC.Interactions.isBusy()) return false;
      const t = String(type || '').toLowerCase();
      const isSmall = (t === 'small');
      const isBig = (t === 'big');
      if (!isSmall && !isBig) return false;
      const have = isSmall ? Math.round(+this.smallHeals || 0) : Math.round(+this.bigHeals || 0);
      if (have <= 0) { sfx('empty'); return false; }
      if (!(this.hp < this.maxHp)) { sfx('empty'); return false; }
      const amount = isSmall ? 25 : 50;
      if (isSmall) this.smallHeals = have - 1;
      else this.bigHeals = have - 1;
      this.heal(amount);
      if (NC.Audio && NC.Audio.sfx) { try { NC.Audio.sfx('pickup'); } catch (e) {} }
      emit('player:healUsed', { type: isSmall ? 'small' : 'big', amount: amount, hp: this.hp, smallHeals: this.smallHeals, bigHeals: this.bigHeals });
      return true;
    },

    getWeapon() { return this.weapon; },
    hasGun() { return !!(this.weapon && this.alive); },
    getAmmo() { return { ammoInMag: this.ammoInMag, ammoReserve: this.ammoReserve, magSize: this.weapon ? this.weapon.magSize : 0, reserveMax: this.weapon ? this.weapon.reserveMax : 0 }; },

    _ensureTarget() {
      const self = this;
      if (!this.combatTarget) {
        this.combatTarget = {
          x: this.x, y: this.y, r: 12, team: 'player', alive: true, car: null,
          onHit(dmg, bullet) { self.takeDamage(dmg, bullet ? bullet.owner || 'bullet' : 'bullet'); }
        };
        this.target = this.combatTarget;
      }
      const t = this.combatTarget;
      t.x = this.x; t.y = this.y; t.r = 12; t.team = 'player'; t.car = null;
      t.alive = true; t.enabled = !this.inCar;
      if (typeof t.onHit !== 'function') t.onHit = function (dmg, bullet) { self.takeDamage(dmg, bullet ? bullet.owner : 'bullet'); };
      if (NC.Combat && NC.Combat.addTarget) {
        try { NC.Combat.addTarget(t); } catch (e) {}
      }
      return t;
    },

    getPos() { return { x: this.x, y: this.y }; },
    isOnFoot() { return !this.inCar; },

    heal(n) {
      n = +n || 0;
      if (!this.alive || n <= 0) return this.hp;
      this.hp = Math.min(this.maxHp, this.hp + n);
      return this.hp;
    },

    takeDamage(n, source) {
      if (!this.alive) return;
      n = +n || 0;
      if (!(n > 0)) return;
      // Armor absorbs damage before HP.
      let remaining = n;
      if (this.armor > 0) {
        const absorbed = Math.min(this.armor, remaining);
        this.armor = Math.max(0, this.armor - absorbed);
        remaining -= absorbed;
        this._spawnParticles(this.x, this.y, '#6ee7ef', 3, 70);
      }
      if (remaining > 0) {
        this.hp -= remaining;
        this._spawnParticles(this.x, this.y, '#b3323c', 5, 90);
      }
      this.hurtT = 0; this.sinceHurt = 0;
      shake(remaining > 0 ? 4 : 2);
      sfx('hurt');
      emit('player:damaged', { damage: n, remaining: remaining, armor: this.armor, hp: this.hp, source: source || null });
      if (this.hp <= 0) {
        this.hp = 0;
        this._die();
      }
    },

    _die() {
      this.alive = false;
      if (this.inCar) {
        const car = this.inCar;
        try {
          if (car.driver === 'player') car.driver = null;
          car.ai = null;
        } catch (e) {}
        this.inCar = null;
      }
      if (this.combatTarget) { this.combatTarget.alive = false; this.combatTarget.enabled = false; }
      if (NC.Game && NC.Game.playerDown) {
        try { NC.Game.playerDown('wasted'); } catch (e) {}
      }
    },

    _spawnParticles(x, y, color, n, speed) {
      for (let i = 0; i < (n || 4); i++) {
        if (this.particles.length >= 70) this.particles.shift();
        const a = Math.random() * Math.PI * 2;
        const sp = (speed || 120) * (0.3 + Math.random() * 0.7);
        this.particles.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.25 + Math.random() * 0.3, maxLife: 0.55, color, r: 1.5 + Math.random() * 2
        });
      }
    },

    _updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 0.88; p.vy *= 0.88;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    },

    _resetCarControls(car) {
      if (!car) return;
      if (!car.controls) car.controls = { throttle: 0, steer: 0, brake: 0, handbrake: false };
      car.controls.throttle = 0; car.controls.steer = 0; car.controls.brake = 0; car.controls.handbrake = false;
    },

    _findCar() {
      // Nearest car within 70px. Prefer unoccupied/not-player-driven, but allow jacking.
      const notDead = function (c) { return c && !c.dead && !c.removed; };
      let best = null, bestD = Infinity, bestOcc = true;
      const consider = (c) => {
        if (!notDead(c)) return;
        const d = Math.hypot((c.x || 0) - this.x, (c.y || 0) - this.y);
        if (d > 70) return;
        const occ = !!(c.driver && c.driver !== 'player');
        // Prefer unoccupied; otherwise nearest.
        if (!best || (bestOcc && !occ) || (bestOcc === occ && d < bestD)) {
          best = c; bestD = d; bestOcc = occ;
        }
      };
      if (NC.Vehicles && NC.Vehicles.getAll) {
        const all = NC.Vehicles.getAll() || [];
        for (let i = 0; i < all.length; i++) consider(all[i]);
        return best;
      }
      if (NC.Vehicles && NC.Vehicles.getNearest) {
        try { const c = NC.Vehicles.getNearest(this.x, this.y, 70, notDead); return notDead(c) ? c : null; } catch (e) { return null; }
      }
      return null;
    },

    _enterCar(car) {
      if (!car || car.dead || car.removed) return false;
      const hadDriver = !!(car.driver && car.driver !== 'player');
      // If a civilian was ejected and waiting beside this car, clear that state so they
      // don't freeze/reclaim the car after the player gets in (caused "can't enter / bugs out").
      if (car._ejectedDriver) {
        try {
          const ed = car._ejectedDriver;
          const ped = ed && ed.ped;
          if (ped && ped.alive !== false && NC.Civilians && typeof NC.Civilians._despawnPed === 'function') {
            NC.Civilians._despawnPed(ped);
          } else if (ped) { ped.alive = false; if (ped.target) ped.target.alive = false; }
        } catch (e) { /* guarded */ }
        car._ejectedDriver = null;
      }
      if (hadDriver) {
        car.driver = null;
        car.ai = null;
        emit('car:jacked', { car, hadDriver: true });
        sfx('jack');
        if (NC.Police && NC.Police.addHeat) {
          try { NC.Police.addHeat(0.5, 'Grand theft auto'); } catch (e) {}
        }
      } else {
        emit('car:jacked', { car, hadDriver: false });
      }
      car.driver = 'player';
      this._resetCarControls(car);
      this.inCar = car;
      this.x = car.x; this.y = car.y;
      this.angle = car.angle || 0;
      if (this.combatTarget) { this.combatTarget.enabled = false; this.combatTarget.x = this.x; this.combatTarget.y = this.y; }
      // Stolen heli becomes airborne-capable (flies over buildings) and keeps that state.
      if (car.kind === 'heli') car._airborne = true;

      // Special military steals: entering tank/heli grants 4 wanted stars.
      try {
        const isMilitarySteal = !!(car && ((car.tags && car.tags.indexOf('steal_4star') >= 0) || car.kind === 'tank' || car.kind === 'heli'));
        if (isMilitarySteal && NC.Police) {
          if (typeof NC.Police.setWanted === 'function') NC.Police.setWanted(4);
          else if (typeof NC.Police.addHeat === 'function') NC.Police.addHeat(99, 'Stole military vehicle');
        }
      } catch (e) { /* guarded */ }
      return true;
    },

    exitCar(force) {
      const car = this.inCar;
      if (!car) return false;
      const ang = (car.angle || 0);
      // Try both sides and prefer a resolved spot that does not overlap the car body
      // (avoids being pushed back into a still-moving/coasting car by wall resolve).
      const baseOff = ((car.h || 22) / 2) + 16;
      const sides = [ang + Math.PI / 2, ang - Math.PI / 2];
      let best = null;
      for (let i = 0; i < sides.length; i++) {
        const a = sides[i];
        const sx = (car.x || this.x) + Math.cos(a) * baseOff;
        const sy = (car.y || this.y) + Math.sin(a) * baseOff;
        const p = resolve(sx, sy, 11);
        const dx = p.x - (car.x || 0), dy = p.y - (car.y || 0);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        const overlapsCar = Math.abs(lx) < ((car.w || 44) * 0.5 + 10) && Math.abs(ly) < ((car.h || 22) * 0.5 + 10);
        if (!overlapsCar) { best = p; break; }
        if (!best) best = p; // fallback
      }
      const p = best || resolve((car.x || this.x) + Math.cos(ang + Math.PI / 2) * baseOff, (car.y || this.y) + Math.sin(ang + Math.PI / 2) * baseOff, 11);
      this.x = p.x; this.y = p.y;
      this.angle = ang;
      this.aimX = this.x + Math.cos(ang) * 60;
      this.aimY = this.y + Math.sin(ang) * 60;
      try {
        if (car.driver === 'player') car.driver = null;
        car.ai = null;
        // Safety: prevent a player-driven car from coasting into walls/traffic after exit,
        // which can cause collision damage -> explosion and kill the player standing beside it.
        car.speed = 0;
        if (typeof car.av === 'number') car.av = 0;
        if (car.controls) { car.controls.throttle = 0; car.controls.brake = 1; car.controls.steer = 0; car.controls.handbrake = true; }
      } catch (e) {}
      this._resetCarControls(car);
      this.inCar = null;
      this.moving = false;
      if (this.combatTarget) {
        this.combatTarget.enabled = true;
        this.combatTarget.x = this.x; this.combatTarget.y = this.y;
        this.combatTarget.alive = this.alive;
      }
      if (!force) sfx('ui');
      return true;
    },

    // Used by Vehicles.explode() when the player survives an in-car explosion.
    forceExit(force) {
      if (!this.inCar) return false;
      return this.exitCar(!!force);
    },

    _startReload() {
      const w = this.weapon;
      if (!w) return;
      if (this.reloadT > 0) return;
      if (this.ammoInMag >= w.magSize) return;
      if ((this.ammoReserve || 0) <= 0) return;
      this.reloadT = Math.max(0.2, +w.reloadTime || 1.1);
      emit('player:reloadStart', { weapon: w, ammoInMag: this.ammoInMag, ammoReserve: this.ammoReserve });
    },

    _finishReload() {
      const w = this.weapon;
      if (!w) { this.reloadT = 0; this.ammoInMag = 0; this.ammoReserve = 0; this._syncAmmoFields(); return; }
      const need = Math.max(0, (w.magSize || 0) - (this.ammoInMag || 0));
      if (need <= 0) { this.reloadT = 0; this._syncAmmoFields(); return; }
      const take = Math.min(need, Math.max(0, Math.round(+this.ammoReserve || 0)));
      this.ammoInMag = Math.min(w.magSize, (this.ammoInMag || 0) + take);
      this.ammoReserve = Math.max(0, (this.ammoReserve || 0) - take);
      this._syncAmmoFields();
      emit('player:reloadEnd', { weapon: w, ammoInMag: this.ammoInMag, ammoReserve: this.ammoReserve });
    },

    update(dt) {
      dt = Math.min(Math.max(+dt || 0, 0), 0.05);
      this._bindPickups(); // safe if events became available later
      this._updateParticles(dt);
      if (!this.alive) return;
      // Store robbery / interaction minigame lock.
      if (NC.Interactions && typeof NC.Interactions.isBusy === 'function') {
        try { if (NC.Interactions.isBusy()) { this.moving = false; return; } } catch (e) {}
      }

      this.sinceHurt += dt; this.hurtT += dt;
      if (this.muzzleT > 0) this.muzzleT -= dt;
      if (this.fireT > 0) this.fireT -= dt;

      // Passive regen after 6s without damage.
      if (this.sinceHurt >= 6 && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + 6 * dt);
      }

      // Keep combat target registered (other modules may clear on reset).
      this._ensureTarget();

      // Keep ammo fields consistent (other modules may touch legacy names like reserveAmmo).
      if (!this.weapon) {
        // No weapon: no magazine, but keep shared reserve pool (one ammo type).
        this.ammoInMag = 0;
        const r1 = Math.max(0, Math.round(+this.ammoReserve || 0));
        const r2 = Math.max(0, Math.round(+this.reserveAmmo || 0));
        if (r1 !== r2) {
          this.ammoReserve = (this.ammoReserve === this._lastAmmoReserve && r2 !== this._lastAmmoReserve) ? r2 : r1;
        } else {
          this.ammoReserve = r1;
        }
        this._syncAmmoFields();
        this._lastAmmoInMag = 0;
        this._lastAmmoReserve = this.ammoReserve;
      } else {
        // Reconcile legacy fields both ways (some modules may write reserveAmmo/ammo).
        const magA = Math.max(0, Math.round(+this.ammoInMag || 0));
        const magB = Math.max(0, Math.round(+this.ammo || 0));
        if (magA !== magB) {
          // Prefer the one that changed from last synced value; fallback to ammoInMag.
          // If ammo (legacy) was set and differs, accept it when ammoInMag looks stale.
          this.ammoInMag = (this.ammoInMag === this._lastAmmoInMag && magB !== this._lastAmmoInMag) ? magB : magA;
        }
        const resA = Math.max(0, Math.round(+this.ammoReserve || 0));
        const resB = Math.max(0, Math.round(+this.reserveAmmo || 0));
        if (resA !== resB) {
          this.ammoReserve = (this.ammoReserve === this._lastAmmoReserve && resB !== this._lastAmmoReserve) ? resB : resA;
        }
        this._syncAmmoFields();
        this._lastAmmoInMag = this.ammoInMag;
        this._lastAmmoReserve = this.ammoReserve;
      }

      // In-car: follow car, handle exit, no shooting.
      if (this.inCar) {
        const car = this.inCar;
        if (!car || car.dead || car.removed || car.driver !== 'player') {
          // Car vanished or was taken; drop to foot safely.
          this.inCar = null;
          if (car && car.driver === 'player') { try { car.driver = null; } catch (e) {} }
          this.moving = false;
        } else {
          this.x = car.x; this.y = car.y;
          this.angle = car.angle || this.angle;
          this.aimX = this.x + Math.cos(this.angle) * 60;
          this.aimY = this.y + Math.sin(this.angle) * 60;
          this.moving = Math.abs(car.speed || 0) > 5;
          this.sprinting = false;
          if (this.combatTarget) { this.combatTarget.x = this.x; this.combatTarget.y = this.y; this.combatTarget.enabled = false; }

          // Exit: only when Interactions didn't already consume E this frame.
          if (justPressed('KeyE')) {
            // Interactions runs before Player and consumes E when it uses it.
            consume('KeyE');
            this.exitCar(false);
          }
          return;
        }
      }

      // --- On foot ---
      // Aim at world mouse.
      let mx = this.aimX, my = this.aimY;
      if (NC.Input && NC.Input.worldMouse && NC.Camera) {
        try { const m = NC.Input.worldMouse(NC.Camera); mx = m.x; my = m.y; } catch (e) {}
      }
      this.aimX = mx; this.aimY = my;
      const adx = mx - this.x, ady = my - this.y;
      if (adx * adx + ady * ady > 0.0001) this.angle = Math.atan2(ady, adx);

      // Heal items (H = small, J = big). Only on foot, not busy/dead.
      if (justPressed('KeyH')) {
        if (this.useHeal('small')) consume('KeyH');
      }
      if (justPressed('KeyJ')) {
        if (this.useHeal('big')) consume('KeyJ');
      }

      // Movement.
      let ix = 0, iy = 0;
      if (inputDown('KeyA') || inputDown('ArrowLeft')) ix -= 1;
      if (inputDown('KeyD') || inputDown('ArrowRight')) ix += 1;
      if (inputDown('KeyW') || inputDown('ArrowUp')) iy -= 1;
      if (inputDown('KeyS') || inputDown('ArrowDown')) iy += 1;
      const wantSprint = !!(inputDown('ShiftLeft') || inputDown('ShiftRight'));
      const len = Math.hypot(ix, iy);
      if (len > 0) { ix /= len; iy /= len; }
      const movingNow = len > 0.01;

      // Stamina: drains only while sprinting on foot. Recovers while walking or standing still.
      // If stamina hits 0, force slower speed until partial recovery.
      const maxSt = Math.max(1, +this.maxStamina || 100);
      this.maxStamina = maxSt;
      this.stamina = Math.max(0, Math.min(maxSt, +this.stamina || 0));
      if (this.stamina <= 0) this.staminaExhausted = true;
      if (this.staminaExhausted && this.stamina >= Math.min(maxSt, 25)) this.staminaExhausted = false;

      const canSprint = wantSprint && movingNow && !this.staminaExhausted && this.stamina > 0;
      this.sprinting = canSprint;
      let speed = this.sprinting ? 245 : 175;
      if (movingNow && this.staminaExhausted) speed = 145; // exhausted: forced slower until recovery

      let nx = this.x + ix * speed * dt;
      let ny = this.y + iy * speed * dt;
      let rp = resolve(nx, ny, 11);
      // Block walking over any cars (damaged/on-fire/parked/player-owned/cops/etc).
      let cp = resolvePlayerVsCars(rp.x, rp.y, 11);
      if (cp.x !== rp.x || cp.y !== rp.y) rp = resolve(cp.x, cp.y, 11);
      // Also push out if a car moved into a stationary player.
      const cp2 = resolvePlayerVsCars(rp.x, rp.y, 11);
      if (cp2.x !== rp.x || cp2.y !== rp.y) rp = resolve(cp2.x, cp2.y, 11);
      this.x = rp.x; this.y = rp.y;
      this.moving = movingNow;
      if (this.moving) this.walkT += dt * (this.sprinting ? 10 : 7);

      // Apply stamina drain/refill after movement intent is known.
      if (this.sprinting) {
        this.stamina = Math.max(0, this.stamina - 28 * dt);
        if (this.stamina <= 0) { this.stamina = 0; this.staminaExhausted = true; }
      } else {
        const recover = movingNow ? 10 : 16;
        this.stamina = Math.min(maxSt, this.stamina + recover * dt);
        if (this.staminaExhausted && this.stamina >= Math.min(maxSt, 25)) this.staminaExhausted = false;
      }

      // Enter / jack car on E (Interactions already had first chance and consumed if used).
      if (justPressed('KeyE')) {
        const car = this._findCar();
        if (car) {
          consume('KeyE');
          this._enterCar(car);
          return;
        }
      }

      // Reload.
      const w = this.weapon;
      const magSize = w ? (w.magSize || 0) : 0;
      if (w && justPressed('KeyR') && this.ammoInMag < magSize && (this.ammoReserve || 0) > 0) {
        this._startReload();
      }
      // Auto reload when empty and have reserve.
      if (w && this.ammoInMag <= 0 && (this.ammoReserve || 0) > 0 && this.reloadT <= 0) this._startReload();

      if (this.reloadT > 0) {
        this.reloadT -= dt;
        if (this.reloadT <= 0) {
          this.reloadT = 0;
          this._finishReload();
        }
      }

      // Fire (semi-auto click or hold, cadence from weapon). No gun => nothing.
      const wantFire = !!(NC.Input && NC.Input.mouse && NC.Input.mouse.down);
      if (w && wantFire && this.fireT <= 0 && this.reloadT <= 0 && this.ammoInMag > 0 && NC.Combat && NC.Combat.addBullet) {
        this.fireT = Math.max(0.04, +w.fireRate || 0.16);
        this.ammoInMag = Math.max(0, Math.round(+this.ammoInMag || 0) - 1);
        this._syncAmmoFields(); // keep weapon/UI mirrors in sync immediately
        this.muzzleT = 0.06;
        if (NC.Game && NC.Game.stats) NC.Game.stats.shotsFired = (NC.Game.stats.shotsFired || 0) + 1;
        const muzzleDist = 16;
        const bx = this.x + Math.cos(this.angle) * muzzleDist;
        const by = this.y + Math.sin(this.angle) * muzzleDist;
        const speedB = Math.max(200, +w.bulletSpeed || 980);
        const life = Math.max(0.25, Math.min(1.4, (+w.range || 1.0) * 0.95));
        NC.Combat.addBullet({
          x: bx, y: by,
          vx: Math.cos(this.angle) * speedB,
          vy: Math.sin(this.angle) * speedB,
          damage: +w.damage || 12,
          team: 'player',
          owner: 'player',
          color: w.color || '#f2b24b',
          glow: true,
          life: life,
          radius: 3
        });
        sfx('shot');
        // tiny recoil kick particle
        this._spawnParticles(bx, by, w.glow || w.color || '#ffd27a', 2, 60);
        // auto-reload when mag empties (only if reserve exists)
        if (this.ammoInMag <= 0 && (this.ammoReserve || 0) > 0) this._startReload();
      }

      // Sync target.
      if (this.combatTarget) {
        this.combatTarget.x = this.x; this.combatTarget.y = this.y;
        this.combatTarget.enabled = !this.inCar;
        this.combatTarget.alive = this.alive;
      }
    },

    draw(ctx, cam, t) {
      if (!ctx) return;
      // Draw impact particles even if in car/dead? (small blood/sparks)
      if (this.particles.length) {
        ctx.save();
        for (let i = 0; i < this.particles.length; i++) {
          const p = this.particles[i];
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      if (!this.alive || this.inCar) return;

      const x = this.x, y = this.y, a = this.angle;
      const moving = this.moving;
      const bob = moving ? Math.sin(this.walkT * 2) * 1.5 : 0;
      const legSwing = moving ? Math.sin(this.walkT) * 3.2 : 0;
      const hurt = this.hurtT < 0.18;
      const w = this.weapon;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);

      // shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(0, 2.5, 11, 7.5, 0, 0, Math.PI * 2); ctx.fill();

      // legs
      ctx.strokeStyle = '#1a1d24';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2, -4 + legSwing); ctx.lineTo(4, -4 + legSwing * 0.2);
      ctx.moveTo(-2, 4 - legSwing); ctx.lineTo(4, 4 - legSwing * 0.2);
      ctx.stroke();

      // shoes
      ctx.fillStyle = '#111318';
      ctx.fillRect(2, -6 + legSwing * 0.2, 5, 3);
      ctx.fillRect(2, 3 - legSwing * 0.2, 5, 3);

      // coat/body (noir ex-driver)
      const coat = hurt ? '#7a4a4d' : '#2b2f38';
      ctx.fillStyle = coat;
      NC.Util && NC.Util.roundRect ? NC.Util.roundRect(ctx, -8, -7 + bob * 0.2, 16, 14, 3) : (ctx.beginPath(), ctx.rect(-8, -7 + bob * 0.2, 16, 14), ctx.fill());
      ctx.fill();
      // coat collar / lapel highlight
      ctx.strokeStyle = 'rgba(236,229,213,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-2, -5 + bob * 0.2); ctx.lineTo(4, 0); ctx.lineTo(-2, 5 + bob * 0.2); ctx.stroke();

      // arms + weapon / empty hands
      if (w) {
        // shoulder/arm leading to gun
        ctx.strokeStyle = '#3a3f48';
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(2, 4); ctx.lineTo(13, 6); ctx.stroke();

        // gun
        ctx.fillStyle = '#4a4f58';
        ctx.fillRect(10, 4.5, 10, 2.6); // barrel/slide
        ctx.fillStyle = w.color || '#6b7078';
        ctx.fillRect(8, 5, 4.5, 4.2); // grip accent (tier color)
        // tier glow dot
        ctx.fillStyle = w.glow || w.color || '#f2b24b';
        ctx.globalAlpha = 0.45;
        ctx.fillRect(16, 5.2, 2.2, 1.2);
        ctx.globalAlpha = 1;
      } else {
        // relaxed arms at sides (no forward gun pose)
        const armSwing = moving ? Math.sin(this.walkT) * 1.8 : 0;
        ctx.strokeStyle = '#3a3f48';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        // left arm (upper side in local coords)
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(3, -7.5 - armSwing * 0.25);
        ctx.lineTo(6, -5.5 - armSwing);
        ctx.stroke();
        // right arm
        ctx.beginPath();
        ctx.moveTo(0, 6);
        ctx.lineTo(3, 7.5 + armSwing * 0.25);
        ctx.lineTo(6, 5.5 + armSwing);
        ctx.stroke();
        // small hands
        ctx.fillStyle = '#d8c8ad';
        ctx.beginPath(); ctx.arc(6.5, -5.3 - armSwing, 1.7, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(6.5, 5.3 + armSwing, 1.7, 0, Math.PI * 2); ctx.fill();
      }

      // head
      ctx.fillStyle = '#d8c8ad';
      ctx.beginPath(); ctx.arc(0, bob * 0.3, 5.2, 0, Math.PI * 2); ctx.fill();
      // hair
      ctx.fillStyle = '#3b2b24';
      ctx.beginPath(); ctx.arc(-0.5, -1 + bob * 0.3, 5.2, Math.PI, Math.PI * 2); ctx.fill();
      // ear
      ctx.fillStyle = '#cdbba0';
      ctx.beginPath(); ctx.arc(-4.8, 0.5 + bob * 0.3, 1.2, 0, Math.PI * 2); ctx.fill();

      // muzzle flash
      if (this.muzzleT > 0 && w) {
        ctx.globalAlpha = Math.max(0, this.muzzleT / 0.06);
        ctx.fillStyle = w.glow || '#ffd27a';
        ctx.beginPath(); ctx.moveTo(20, 5.8); ctx.lineTo(28 + Math.random() * 4, 3.5); ctx.lineTo(24, 5.8); ctx.lineTo(29 + Math.random() * 4, 8.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff6cf';
        ctx.beginPath(); ctx.arc(21, 5.8, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.restore();

      // Aim line/reticle (subtle) so player can see aim direction
      if (w) {
        ctx.save();
        ctx.strokeStyle = 'rgba(242,178,75,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18); ctx.lineTo(x + Math.cos(a) * 42, y + Math.sin(a) * 42); ctx.stroke();
        ctx.restore();
      }

      // Armor ring indicator (small, readable, doesn't replace UI)
      if (this.armor > 0) {
        const ar = Math.max(0, Math.min(1, this.armor / (this.maxArmor || 100)));
        ctx.save();
        ctx.strokeStyle = 'rgba(110,231,239,0.18)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 14.5, -Math.PI / 2, Math.PI * 1.5); ctx.stroke();
        ctx.strokeStyle = 'rgba(110,231,239,0.75)';
        ctx.beginPath(); ctx.arc(x, y, 14.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ar); ctx.stroke();
        ctx.restore();
      }

      // Reload indicator
      if (this.reloadT > 0 && w) {
        const total = Math.max(0.2, +w.reloadTime || 1.1);
        const p = Math.max(0, Math.min(1, 1 - (this.reloadT / total)));
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(x - 14, y - 24, 28, 3);
        ctx.fillStyle = w.color || '#f2b24b';
        ctx.fillRect(x - 14, y - 24, 28 * p, 3);
        ctx.restore();
      }
    }
  };

  // Expose weapon tiers for other modules (read-only convenience).
  NC.Player.WEAPON_TIERS = WEAPON_TIERS;
  NC.Player.TIER_ORDER = TIER_ORDER;
})();
