// Mission forces: who is in the sector at the start, how soldiers and squads are created, the
// Ranger squad, deployment, taking over a Ranger when the player falls, and pruning the dead.
import * as THREE from 'three';
import { Bot } from '../soldier.js';
import { HALF } from '../world.js';
import { clamp } from '../../util.js';
import { MIX, SLOTS, FAR } from './common.js';

export const Forces = {
  // Everything in the sector at the start: German garrisons, special sites, the armies' own
  // operations, the Ranger squad and the artillery. Each step is a method below.
  _setupForces() {
    const cfg = this.cfg;
    this._initMissionState();
    this._garrison();
    if (this.world.sites.hq) this._officer();
    this._prisoners();
    if (this.world.sites.convoy) this._convoy(this.world.sites.convoy);
    if (this.world.sites.defend) this._defensePosition(this.world.sites.defend);
    this._frontForces();
    this._rangerSquad();
    this._dirInit();
    this._batteries();
    if (cfg.landing) this._landingSetup();
  },

  _initMissionState() {
    const cfg = this.cfg, w = this.world;
    this.type = cfg.mission.type;
    this.timeLimit = 50 * 60;
    this.stealth = true; this.alarm = false; this.alarmPos = null;
    this.qrfT = Infinity; this.destroyed = []; this.charges = []; this.fires = []; this.rockets = [];
    this.garrisonDead = 0; this.extractConfirm = 0; this.squadHold = false;
    this.msquads = []; this.aiObjectives = []; this.vehicles = []; this.armor = [];
    this.frontActive = false;
    this.combatants = [this.player];
    this.followIdx = w.addDynamicTarget(w.insert.x, w.insert.z);
    this.huntIdx = w.addDynamicTarget(w.insert.x, w.insert.z - 60);
    this.kit = cfg.kit || {};
    this.support = { art: this.kit.radio ? 2 : 0 };
    // army size setting: scales every force in the sector, not just the director's squads
    const S = this.armyScale = clamp((cfg.botCap || 28) / 28, 0.45, 1.6);
    this._sz = (n, min = 2) => Math.max(min, Math.round(n * S));
    // garrison strength from the campaign, scaled by the army size
    this.strength = clamp(cfg.garrison / 40, 0.6, 1.6) * S;
  },

  // German garrison: every strongpoint, bunker, asset and site is held, and patrols walk the sector.
  _garrison() {
    const cfg = this.cfg, w = this.world, DEF = w.sites.defend, strength = this.strength;
    const gsize = (base) => Math.max(2, Math.round(base * strength));
    let k = 0;
    for (const s of w.strongpoints) {
      if (DEF && s.z > DEF.z - 110) continue; // our side of the sector in a defense mission
      if (s.kind === 'bunker') continue; // crewed below
      const n = gsize({ town: 9, hamlet: 4, complex: 7, hq: 4, pow: 4, line: 6 }[s.kind] || 4);
      const sq = this._squad('axis', { role: 'guard', obj: s.nav.idx });
      for (let i = 0; i < n; i++) this._bot('axis', MIX[k++ % 6], sq, s.x, s.z, s.r);
      if (s.kind === 'town' || s.kind === 'complex' || s.kind === 'line') this.aiObjectives.push({ team: 'allies', target: s, label: 'position', held: 0, done: false });
    }
    // bunker crews: an MG team at the slit of every bunker, and they stay there
    for (const B of w.buildings) {
      if (!B.bunker || !B.ok || (DEF && B.cz > DEF.z - 110)) continue;
      const spB = w.strongpoints.find((q) => q.bld === B.idx);
      const n = cfg.landing && B.bluff ? 3 : 2;
      const sq = this._squad('axis', { role: 'garrison', bld: B.idx, face: { x: B.cx, z: B.cz + B.face * 100 }, fixed: true, full: n, obj: spB && spB.nav ? spB.nav.idx : 0 });
      for (let i = 0; i < n; i++) { const b = this._bot('axis', i === 1 ? 'rifleman' : 'support', sq, B.doors[0].d.x, B.doors[0].d.z, 0.6); b.alert = !!cfg.landing; }
      B.crew = sq;
    }
    for (const a of w.assets) {
      if (a.sub || a.allied) continue;
      const sq = this._squad('axis', { role: 'guard', obj: a.nav.idx });
      for (let i = 0; i < gsize(a.primary ? 4 : 3); i++) this._bot('axis', MIX[k++ % 6], sq, a.x, a.z, a.r + 6);
    }
    const nPatrol = Math.round(3 + strength * 2);
    for (let i = 0; i < nPatrol; i++) {
      const route = [...w.wpAxis].sort(() => Math.random() - 0.5).slice(0, 4).map((p) => p.idx);
      const sq = this._squad('axis', { role: 'patrol', route, leg: 1 });
      const t = w.targets[route[0]];
      for (let j = 0; j < 3; j++) this._bot('axis', MIX[k++ % 6], sq, t.x, t.z, 5);
    }
    this.reserve = Math.round(8 * strength);
  },

  // the staff officer for capture missions, marked with a gold diamond
  _officer() {
    const w = this.world;
    const sq = this.msquads.find((q) => q.role === 'guard' && w.targets[q.obj] === w.sites.hq.nav) || this._squad('axis', { role: 'guard', obj: w.sites.hq.nav.idx });
    const o = this._bot('axis', 'assault', sq, w.sites.hq.x + 6, w.sites.hq.z, 3);
    o.officer = true; o.name = 'Oberst von Reiche'; o.health = 80;
    const mk = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: 0xffd04a, depthTest: false, transparent: true, opacity: 0.9 }));
    mk.position.y = 2.3; mk.renderOrder = 11; o.model.add(mk); o.officerMark = mk;
    this.officer = o;
  },

  // prisoners for rescue missions
  _prisoners() {
    const w = this.world;
    this.pows = [];
    if (!w.sites.pow) return;
    const sq = this._squad('allies', { role: 'captive' });
    for (let i = 0; i < 3; i++) {
      const b = this._bot('allies', 'rifleman', sq, w.sites.pow.x, w.sites.pow.z, 5);
      b.name = ['Lt. Hollis (USAAF)', 'Sgt. Brandt (USAAF)', 'Pvt. Odell'][i];
      b.parts.arms.visible = false; b.health = 60;
      this.pows.push(b);
    }
  },

  // Defense missions: an Allied platoon holds the position, with MG nests and an ammunition dump;
  // German assault waves are on their way (see defense.js).
  _defensePosition(DEF) {
    const cfg = this.cfg, sz = this._sz;
    const dc = cfg.defense || { attackers: 40, defenders: 20 };
    const sq = this._squad('allies', { role: 'guard', obj: DEF.nav.idx });
    const nd = sz(clamp(Math.round(dc.defenders * 0.7), 10, 18), 6);
    for (let i = 0; i < nd; i++) { const b = this._bot('allies', i === 2 || i === 9 ? 'bazooka' : MIX[i % 6], sq, DEF.x, DEF.z, DEF.r * 0.6); b.alert = true; } // bazooka men on the line
    // MG nests: a gun team in each, and they stay at their gun
    for (const n of DEF.nests || []) {
      const nq = this._squad('allies', { role: 'guard', obj: n.nav.idx, fixed: true });
      for (let i = 0; i < 2; i++) { const b = this._bot('allies', i ? 'rifleman' : 'support', nq, n.x, n.z + 1, 1); b.alert = true; }
      n.crew = nq;
    }
    // a small guard on the ammunition dump
    if (DEF.dump) {
      DEF.dump.nav.holdPts = [0, 1, 2, 3].map((k) => ({ x: DEF.dump.x + Math.sin(k * 1.57) * (DEF.dump.r + 3.5), z: DEF.dump.z + Math.cos(k * 1.57) * (DEF.dump.r + 3.5) }));
      const gq = this._squad('allies', { role: 'guard', obj: DEF.dump.nav.idx, fixed: true });
      for (let i = 0; i < 4; i++) { const b = this._bot('allies', MIX[i], gq, DEF.dump.x, DEF.dump.z + 4, 4); b.alert = true; }
    }
    this.def0 = { main: sq };
    this.stealth = false; this.reserve = 0;
    const waves = clamp(Math.round(dc.attackers / 8), 4, 7);
    this.def = { site: DEF, n: waves, size: sz(clamp(Math.round(8 + dc.attackers / 6), 10, 16), 6), sent: 0, next: 75, squads: [], won: false, lost: false, lastWaveT: 0, sapT: 0 };
    this.def.obj = { team: 'axis', target: DEF, label: 'overrun', held: 0, done: false, w: 0.3 };
    this.aiObjectives.push(this.def.obj);
  },

  // The armies' own operations in the sector: a friendly patrol near the Allied side, and the
  // Allied assault or German counterattack when the sector's strategic battle is under way.
  _frontForces() {
    const cfg = this.cfg, w = this.world, sz = this._sz;
    const front = cfg.front;
    this.frontInfo = front;
    if (cfg.depth === 0) {
      const fr = w.wpAllies.map((p) => p.idx).sort(() => Math.random() - 0.5);
      const sq = this._squad('allies', { role: 'fpatrol', route: fr, leg: 1 });
      for (let j = 0; j < 4; j++) this._bot('allies', MIX[j], sq, w.targets[fr[0]].x, w.targets[fr[0]].z, 4);
    }
    if (front && front.attacker === 'allies' && !cfg.landing) {
      // Allied assault platoons go for the nearest German positions
      const targets = w.strongpoints.slice().sort((a, b) => b.z - a.z).slice(0, 2);
      targets.forEach((t, i) => {
        const sq = this._squad('allies', { role: 'assault', obj: t.nav.idx });
        const sx = clamp(t.x + (Math.random() - 0.5) * 200, -HALF + 40, HALF - 40);
        for (let j = 0; j < sz(8, 4); j++) { const b = this._bot('allies', MIX[j % 6], sq, sx, HALF - 30, 8); b.yaw = Math.PI; }
        if (i === 0 && Math.random() < 0.6) { const v = this.spawnVehicle('sherman', sx + 10, HALF - 36, Math.PI, { x: t.x, z: t.z, r: 25 }); v.maxSpeed = 3.2; } // a Sherman goes in with the first platoon
        this.aiObjectives.push({ team: 'allies', target: t, label: 'assault', held: 0, done: false, squad: sq });
      });
    }
    if (front && front.attacker === 'axis') {
      // German counterattack heading for the Allied side of the sector
      const goal = w.wpAllies[0];
      const sq = this._squad('axis', { role: 'assault', obj: goal.idx });
      for (let j = 0; j < sz(10, 5); j++) this._bot('axis', MIX[j % 6], sq, goal.x + (Math.random() - 0.5) * 160, -HALF + 40, 10);
      sq.members.forEach((b) => (b.alert = true));
      if (Math.random() < 0.6) { const v = this.spawnVehicle('panzer4', goal.x + 15, -HALF + 36, 0, { x: goal.x, z: goal.z, r: 25 }); v.maxSpeed = 3.2; }
      this.aiObjectives.push({ team: 'axis', target: goal, label: 'counterattack', held: 0, done: false, squad: sq });
    }
  },

  // the Ranger squad from the campaign roster; the player is the squad leader
  _rangerSquad() {
    const cfg = this.cfg;
    this.roster = cfg.squad.map((m) => ({ ...m, alive: true, kills: 0 }));
    this.controlIdx = Math.max(0, this.roster.findIndex((m) => m.leader));
    this.rangerSquad = this._squad('allies', { role: 'follow' });
    this.rangers = [];
    let slot = 0;
    this.roster.forEach((m, i) => {
      if (i === this.controlIdx) return;
      const b = new Bot(this, 'allies', m.cls === 'sniper' ? 'rifleman' : m.cls);
      if (b.launcher) b.atRounds = 3;
      b.name = `${m.rank} ${m.name}`; b.rosterIdx = i; b.skill = m.skill || 1.1; b.slot = SLOTS[slot++ % SLOTS.length];
      b.squadRef = this.rangerSquad; this.rangerSquad.members.push(b);
      this.bots.push(b); this.rangers.push(b);
    });
    const me = this.roster[this.controlIdx];
    this.player.name = me ? `${me.rank} ${me.name === 'You' ? '(You)' : me.name}` : 'You';
    this.combatants = [...this.bots, this.player];
    this.charges0 = 3 + (this.kit.demo ? 2 : 0);
    this.medkits = this.kit.medkit ? 1 : 0;
  },

  // artillery batteries, each with its own fire missions (see artillery.js)
  _batteries() {
    const cfg = this.cfg, w = this.world;
    this.batteries = [];
    const gAsset = w.assets.find((a) => a.type === 'artillery' && !a.sub && !a.allied);
    if (gAsset) this.batteries.push({ team: 'axis', x: gAsset.x, z: gAsset.z, asset: gAsset, onMap: true });
    else if (!cfg.artCut && (cfg.front || cfg.depth === 0 || cfg.fort >= 2)) this.batteries.push({ team: 'axis', x: (Math.random() - 0.5) * 600, z: -HALF - 380, onMap: false });
    if (cfg.front && cfg.front.attacker === 'allies') this.batteries.push({ team: 'allies', x: (Math.random() - 0.5) * 600, z: HALF + 520, onMap: false });
    for (const bt of this.batteries) { bt.cd = 35 + Math.random() * 45; bt.fired = 0; bt.alive = true; }
    this.incomingT = -99;
  },

  _squad(team, props) { const sq = { team, members: [], obj: 0, ...props }; this.msquads.push(sq); return sq; },

  _bot(team, cls, sq, x, z, r) {
    const b = new Bot(this, team, cls);
    // some riflemen carry an anti-tank weapon: a Panzerfaust, or a bazooka round for the team's launcher
    if (b.launcher) b.atRounds = 3;
    else if (cls === 'assault' || cls === 'rifleman') b.atRounds = Math.random() < (team === 'axis' ? 0.25 : 0.18) ? 1 : 0;
    b.squadRef = sq; sq.members.push(b); this.bots.push(b);
    const p = this._safeSpot(x, z, r);
    b.spawn(p.x, p.z, sq);
    if (sq.role !== 'assault') b.yaw = Math.random() * Math.PI * 2;
    return b;
  },

  // ---------- deployment ----------
  deployPlayer(cls) {
    const w = this.world;
    const L = this.landing;
    if (L && L.mine && !L.mine.released && !this.player.deaths) {
      // aboard the landing craft with the Rangers
      const bt = L.mine;
      this.player.spawn(bt.x, bt.z, cls);
      this.player.carrier = bt; this.player._seat = 2; this.player.yaw = 0; this.player.pitch = -0.05;
      this.player.satchels = this.charges0;
      this.rangers.forEach((b, i) => { b.spawn(bt.x, bt.z, this.rangerSquad); b.carrier = bt; b._seat = [0, 1, 3, 4, 6, 7][i % 6]; b.yaw = Math.PI; bt.riders.push(b); });
      this.paused = false;
      this.lockPointer();
      return true;
    }
    const p = this._safeSpot(w.insert.x, w.insert.z, 3);
    this.player.spawn(p.x, p.z, cls);
    this.player.yaw = Math.atan2(w.insert.x * 0.2, w.insert.z * 0.1);
    this.player.satchels = this.charges0;
    for (const b of this.rangers) {
      const q = this._safeSpot(p.x + b.slot[0], p.z + b.slot[1], 2);
      b.spawn(q.x, q.z, this.rangerSquad);
      b.yaw = this.player.yaw + Math.PI;
    }
    this.paused = false;
    this.lockPointer();
    this.hud.message(`<small>${this.cfg.region}</small><br>${this.cfg.mission.title}`, 4);
    return true;
  },

  // ---------- update ----------
  _updateBots(dt) {
    // full-rate AI near the player; distant groups think at a third of the rate and aren't drawn
    const c = this.camera.position;
    this.frameN = (this.frameN || 0) + 1;
    for (const b of this.bots) {
      if (b.retired) continue;
      const far = Math.hypot(b.pos.x - c.x, b.pos.z - c.z) > (this.q ? this.q.soldierDist : FAR);
      if (b.alive) b.model.visible = !far && !b.hidden;
      if (!far) b.update(dt);
      else if ((this.frameN + (b.rosterIdx || b.pos.x | 0)) % 3 === 0) b.update(Math.min(0.15, dt * 3));
    }
  },

  // player down: take over a surviving Ranger, or the mission ends
  _squadLeader() {
    const p = this.player;
    if (p.alive || this.over || !this.downT || this.time - this.downT <= 2) return;
    const next = this.rangers.find((b) => b.alive && !b.unarmed && b.role === 'follow');
    if (next) this._takeOver(next);
    else this.finish(false, 'The Ranger squad has been wiped out.');
    this.downT = 0;
  },

  _takeOver(b) {
    const p = this.player;
    this.controlIdx = b.rosterIdx;
    const m = this.roster[b.rosterIdx];
    b.alive = false; b.retired = true; b.model.visible = false;
    p.spawn(b.pos.x, b.pos.z, b.cls);
    p.health = Math.max(40, b.health);
    p.yaw = b.yaw + Math.PI;
    p.satchels = this.lastSatchels ?? 1;
    p.name = `${m.rank} ${m.name}`;
    this.rangers = this.rangers.filter((r) => r !== b);
    this.hud.message(`You take command as ${m.rank} ${m.name}`, 3);
  },

  // Bodies that have lain out of sight for a while, and soldiers who marched off the map, are
  // dropped from the simulation. The casualty counts the strategic battle needs are kept.
  _prune(dt) {
    this.pruneT = (this.pruneT ?? 10) - dt;
    if (this.pruneT > 0) return;
    this.pruneT = 10;
    const g = this.gone || (this.gone = { axis: { n: 0, dead: 0 }, allies: { n: 0, dead: 0 } });
    const keep = new Set(this.rangers);
    const out = [];
    for (const b of this.bots) {
      if (keep.has(b) || b.role === 'captive') continue;
      if (b.retired || (!b.alive && b.deadT > 25 && !b.model.visible)) out.push(b);
    }
    if (!out.length) return;
    const drop = new Set(out);
    for (const b of out) {
      if (!(b.team === 'allies' && b.role === 'follow')) { g[b.team].n++; if (b.deaths > 0) g[b.team].dead++; }
      if (b.retired && b.squadRef) b.squadRef.anyRetired = true;
      if (b.cover && b.cover.occ === b) b.cover.occ = null;
      if (b.holdPt && b.holdPt.occ === b) b.holdPt.occ = null;
      this.scene.remove(b.model);
    }
    this.bots = this.bots.filter((b) => !drop.has(b));
    for (const sq of this.msquads) if (sq.members.some((m) => drop.has(m))) sq.members = sq.members.filter((m) => !drop.has(m));
    this.combatants = [...this.bots, this.player];
  },
};
