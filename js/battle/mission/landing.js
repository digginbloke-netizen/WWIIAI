// D-Day landing: landing craft run in to the beach with the Rangers and the first assault wave;
// the ramps drop in the shallows and everyone has one job: get off the beach and knock out the
// bunkers on the bluff. Follow-up waves keep coming until the beach is breached.
import * as THREE from 'three';
import { HALF } from '../world.js';
import { audio } from '../../audio.js';
import { clamp } from '../../util.js';
import { MIX } from './common.js';

export const Landing = {
  // ---------- the landing ----------
  // Landing craft run in to the beach with the Rangers and the first assault wave; the ramps drop
  // in the shallows and everyone has one job: get off the beach and knock out the bunkers.
  _landingSetup() {
    const w = this.world;
    this.stealth = false; this.alarm = true; this.reserve = Math.round(this.reserve * 0.5);
    for (const b of this.bots) if (b.team === 'axis') b.alert = true;
    this.dir.pool.allies = 0; // reinforcements come in by boat
    const bunkers = w.bluffBunkers || [];
    const L = this.landing = { boats: [], t: 0, released: false, waves: 0, nextWave: 100, won: false, splashT: 1, bunkers, need: Math.min(4, bunkers.length), msg: 0 };
    L.crestZ = bunkers.length ? bunkers.reduce((a, B) => a + B.cz, 0) / bunkers.length + 8 : w.insert.z - 60;
    for (const B of bunkers) {
      const sp = w.strongpoints.find((q) => q.bld === B.idx);
      B.sp = sp;
      if (sp) this.aiObjectives.push({ team: 'allies', target: sp, label: 'assault', held: 0, done: false, w: 0.05 });
    }
    const x0 = w.insert.x;
    for (const o of [-150, -100, -50, 0, 50, 100, 150]) {
      const x = clamp(x0 + o + (Math.random() - 0.5) * 10, -HALF + 20, HALF - 20);
      const boat = this._boat(x, HALF - 8 - Math.random() * 6);
      if (o === 0) { L.mine = boat; boat.zStop = 401; boat.speed = 4.2; for (let i = 0; i < 6; i++) this._boatRider(boat, 8 + i); continue; }
      for (let i = 0; i < this._sz(7, 4); i++) this._boatRider(boat, i);
    }
    this.combatants = [...this.bots, this.player];
  },

  _bunkerTarget(x) {
    const L = this.landing, open = L.bunkers.filter((B) => !B.cleared && B.sp && B.sp.nav);
    const list = open.length ? open : L.bunkers.filter((B) => B.sp && B.sp.nav);
    if (!list.length) return 0;
    return list.slice().sort((a, b) => Math.abs(a.cx - x) - Math.abs(b.cx - x))[0].sp.nav.idx;
  },

  // a GI of the boat's assault section, crouched at his place in the boat
  _boatRider(boat, seat) {
    if (!boat.sq) boat.sq = this._squad('allies', { role: 'assault', obj: this._bunkerTarget(boat.x) });
    const b = this._bot('allies', MIX[seat % 6], boat.sq, boat.x, boat.z - 30, 3);
    b.carrier = boat; b._seat = seat; b.alert = true; b.yaw = Math.PI;
    boat.riders.push(b);
    return b;
  },

  _boat(x, z) {
    const g = new THREE.Group();
    const hullM = new THREE.MeshLambertMaterial({ color: 0x75797b }), darkM = new THREE.MeshLambertMaterial({ color: 0x5d6164 }), deckM = new THREE.MeshLambertMaterial({ color: 0x4b4b48 }); // navy grey
    const box = (w, h, d, x, y, z, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; g.add(me); return me; };
    box(3.3, 1.1, 11, 0, -0.56, 0, hullM);                 // hull below the deck
    box(3.0, 0.04, 10.6, 0, 0.0, 0.1, deckM);              // deck
    for (const sx of [-1, 1]) box(0.16, 1.6, 10.7, sx * 1.57, 0.8, 0.15, hullM); // sides
    box(3.3, 1.75, 0.2, 0, 0.87, 5.4, hullM);              // stern
    box(1.0, 2.1, 1.0, 1.0, 1.05, 4.75, darkM);            // coxswain's station
    for (const sx of [-1, 1]) box(0.3, 1.6, 0.35, sx * 1.45, 0.8, -5.35, darkM); // bow frame
    const ramp = new THREE.Group(); ramp.position.set(0, 0, -5.5); g.add(ramp);
    const rp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.75, 0.14), darkM); rp.position.set(0, 0.87, -0.07); rp.castShadow = true; ramp.add(rp);
    for (let k = 0; k < 4; k++) { const rib = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.06), hullM); rib.position.set(0, 0.25 + k * 0.42, -0.16); ramp.add(rib); }
    this.scene.add(g);
    const boat = { x, z, y: -0.05, zStop: 399 + Math.random() * 6, speed: 3.9 + Math.random() * 0.5, mesh: g, ramp, t: Math.random() * 6, riders: [], yaw: Math.PI, duck: true, state: 'approach' };
    boat.seat = (who) => { const k = who._seat || 0; return { x: boat.x + (k % 2 ? 0.68 : -0.68), y: boat.y + 0.02, z: boat.z - 4.0 + Math.floor(k / 2) * 1.05 }; };
    this.landing.boats.push(boat);
    return boat;
  },

  _splash(x, z) {
    for (let i = 0; i < 26; i++) this.effects.smoke.spawn(x + (Math.random() - 0.5) * 2, -0.2, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2.5, 7 + Math.random() * 9, (Math.random() - 0.5) * 2.5, 1.4 + Math.random() * 1.2, 0.9 + Math.random() * 1.2, 0.86, 0.9, 0.94, 0.75, 9, 1.4, 0.4);
    const c = this.camera.position, d = Math.hypot(x - c.x, z - c.z);
    audio.explosion(d * 0.8 + 8, 0, d < 60);
  },

  _unload(bt) {
    bt.released = true; bt.duck = false;
    for (const r of bt.riders) { if (r.carrier === bt) { r.carrier = null; } }
    if (this.player.carrier === bt) {
      this.player.carrier = null;
      this.landing.released = true;
      this.hud.message('RAMP DOWN! GO! GO! GO!<br><small>Get off the beach and knock out the bunkers on the bluff</small>', 4);
      const r = this.rangers.find((x) => x.alive); if (r) this.chatter.say(r, 'attack', { force: true });
    }
  },

  _landing(dt) {
    const L = this.landing; if (!L) return;
    L.t += dt;
    this._moveBoats(dt);
    this._runIn(dt);
    this._landingWaves(dt);
    this._bluffBunkers(dt);
  },

  // landing craft: run in, drop the ramp, back off and leave
  _moveBoats(dt) {
    const L = this.landing;
    for (const bt of L.boats) {
      bt.t += dt;
      if (bt.state === 'approach') {
        bt.z = Math.max(bt.zStop, bt.z - bt.speed * dt);
        if (bt.z <= bt.zStop + 0.01) { bt.state = 'ramp'; bt.rampT = 0; }
      } else if (bt.state === 'ramp') {
        bt.rampT += dt;
        bt.ramp.rotation.x = -1.4 * Math.min(1, bt.rampT / 1.1) ** 2;
        if (bt.rampT > 1.0 && !bt.released) this._unload(bt);
        if (bt.rampT > 10) bt.state = 'leave';
      } else if (bt.state === 'leave') {
        bt.ramp.rotation.x = Math.min(0, bt.ramp.rotation.x + dt * 0.5);
        bt.z += 2.8 * dt; bt.leaveT = (bt.leaveT || 0) + dt;
        if (bt.leaveT > 30) { this.scene.remove(bt.mesh); bt.gone = true; }
      }
      const calm = bt.state === 'approach' ? 1 : 0.4;
      bt.y = -0.05 + Math.sin(bt.t * 1.4) * 0.07 * calm; // deck stays above the waterline (-0.25)
      bt.mesh.position.set(bt.x, bt.y, bt.z);
      bt.mesh.rotation.x = Math.sin(bt.t * 1.1) * 0.022 * calm; bt.mesh.rotation.z = Math.sin(bt.t * 0.9 + 1) * 0.03 * calm;
    }
    L.boats = L.boats.filter((b) => !b.gone);
  },

  // the run in: shell splashes among the boats, the coxswain's calls
  _runIn(dt) {
    const L = this.landing, mine = L.mine;
    if (!L.released && mine) {
      const eta = (mine.z - mine.zStop) / mine.speed;
      if (L.msg === 0 && L.t > 1.5) { L.msg = 1; this.hud.message(`H-HOUR · ${this.cfg.region}<br><small>Keep your head down until the ramp drops</small>`, 5); }
      if (L.msg === 1 && eta < 12) { L.msg = 2; this.hud.message('Thirty seconds!', 2.5); }
      if (L.msg === 2 && eta < 3) { L.msg = 3; this.hud.message('Stand by the ramp!', 2); }
    }
    L.splashT -= dt;
    if (L.splashT <= 0 && L.t < 240) {
      L.splashT = L.released ? 2 + Math.random() * 3 : 0.7 + Math.random() * 1.1;
      const ref = L.boats.length ? L.boats[Math.floor(Math.random() * L.boats.length)] : mine;
      if (ref) { const x = ref.x + (Math.random() - 0.5) * 50, z = Math.max(398, ref.z + (Math.random() - 0.5) * 50); if (Math.hypot(x - ref.x, z - ref.z) > 9) this._splash(x, z); }
    }
  },

  // follow-up waves keep coming until the bluff is taken
  _landingWaves(dt) {
    const L = this.landing;
    if (L.released && !L.won && L.waves < 4) {
      L.nextWave -= dt;
      if (L.nextWave <= 0) {
        L.nextWave = 90 + Math.random() * 30; L.waves++;
        for (let k = 0; k < 2; k++) {
          const x = clamp(this.world.insert.x + (Math.random() - 0.5) * 360, -HALF + 20, HALF - 20);
          const bt = this._boat(x, HALF - 8);
          for (let i = 0; i < this._sz(8, 4); i++) this._boatRider(bt, i);
        }
        this.combatants = [...this.bots, this.player];
        if (this.cb.onNews) this.cb.onNews('More landing craft are coming in to the beach', 'good');
      }
    }
  },

  // the bunkers on the bluff: cleared when their crew is gone; enough cleared and the beach is breached
  _bluffBunkers(dt) {
    const L = this.landing;
    L.checkT = (L.checkT || 0) - dt;
    if (L.checkT <= 0 && L.released) {
      L.checkT = 1;
      const W = this.world;
      for (const B of L.bunkers) {
        if (B.cleared) continue;
        const crew = B.crew ? B.crew.members.some((b) => b.alive) : false;
        const inside = this.bots.some((b) => b.alive && b.team === 'axis' && W.bldAt(b.pos.x, b.pos.z) === B.idx);
        if (!crew && !inside) {
          B.cleared = true;
          if (B.sp) B.sp.owner = 'allies';
          const n = L.bunkers.filter((q) => q.cleared).length;
          this.hud.news(`Bunker on the bluff knocked out (${n}/${L.need})`, 'good');
          for (const sq of this.msquads) if (sq.team === 'allies' && sq.role === 'assault' && B.sp && sq.obj === B.sp.nav.idx) sq.obj = this._bunkerTarget(B.cx);
        }
      }
      const P = [this.player, ...this.rangers].filter((r) => r.alive);
      if (!L.offBeach && P.some((r) => r.pos.z < L.crestZ)) { L.offBeach = true; this.hud.message('Off the beach! Keep pushing!', 2); }
      if (!L.won && L.bunkers.filter((q) => q.cleared).length >= L.need) {
        L.won = true;
        this.hud.message('★ THE BEACH IS BREACHED!<br><small>The follow-up waves are pouring through the gap.</small>', 5);
        if (this.cb.onNews) this.cb.onNews('The German beach defences have been breached', 'good');
        setTimeout(() => { if (!this.over) { this.extracted = true; this.finish(true, 'The bunkers on the bluff are silenced and the landing force is moving inland. The beachhead is secure.'); } }, 10000);
      }
    }
  },

};
