// Armour in a mission: spawning tanks and half-tracks, crews bailing out, half-track riders
// unloading, and infantry anti-tank fire (Panzerfausts, bazookas, Panzerschrecks), which AT
// soldiers also use against houses, bunkers and MG nests. The vehicles themselves: vehicles.js.
import * as THREE from 'three';
import { Vehicle } from '../vehicles.js';
import { MIX } from './common.js';

export const Armor = {
  // ---------- armour ----------
  spawnVehicle(type, x, z, yaw, goal) {
    const p = this._safeSpot(x, z, 6);
    const v = new Vehicle(this, type, p.x, p.z, yaw);
    if (goal) v.setGoal(goal.x, goal.z, goal.r || 15);
    this.armor.push(v);
    return v;
  },

  onVehicleDestroyed(v, by) {
    const near = this.player.alive && Math.hypot(v.pos.x - this.player.pos.x, v.pos.z - this.player.pos.z) < 300;
    if (by && by.isPlayer) { this.stats.tanks = (this.stats.tanks || 0) + 1; this.hud.message(`${v.name} destroyed!`, 2.5); }
    else if (near) this.hud.news(`${v.team === 'axis' ? 'A German' : 'An Allied'} ${v.name} has been knocked out`, v.team === 'axis' ? 'good' : 'bad');
    if (v.team === 'axis') this.garrisonDead += 3;
    // the crew bails out (those that can)
    const n = v.type === 'halftrack' ? 1 : 2;
    const sq = this._squad(v.team, { role: 'guard', obj: 0 });
    for (let i = 0; i < n; i++) if (Math.random() < 0.6) { const b = this._bot(v.team, 'assault', sq, v.pos.x + (Math.random() - 0.5) * 4, v.pos.z + (Math.random() - 0.5) * 4, 3); b.alert = true; b.health = 50; }
    sq.obj = this._nearestNav(v.pos);
    this.combatants = [...this.bots, this.player];
  },

  // troops ride in a half-track to a dismount point, then go in on foot
  unloadVehicle(v, frac = 1) {
    if (v.unloaded) return;
    v.unloaded = true; v.goal = null;
    const n = Math.round((v.riders || 0) * frac);
    const sq = v.riderSq || this._squad(v.team, { role: 'assault', obj: v.riderObj || this._nearestNav(v.pos) });
    const bx = v.pos.x - Math.sin(v.yaw) * 4, bz = v.pos.z - Math.cos(v.yaw) * 4;
    for (let i = 0; i < n; i++) { const b = this._bot(v.team, MIX[i % 6], sq, bx, bz, 3); b.alert = true; b.yaw = v.yaw; }
    this.combatants = [...this.bots, this.player];
  },

  _armorFeedback(v, by) { if (by && by.isPlayer) { this.hud.hitmarker(false, !v.alive); if (v.alive) this.hud.message(`Hit on the ${v.name}${v.lastMult < 0.5 ? ' — the front armour held' : ''}`, 1.5); } },

  _nearestNav(pos) {
    const t = this.world.targets; let best = 0, bd = Infinity;
    for (let i = 0; i < t.length; i++) { if (t[i].dynamic) continue; const d = Math.hypot(t[i].x - pos.x, t[i].z - pos.z); if (d < bd) { bd = d; best = i; } }
    return best;
  },

  _nearArmor() {
    const p = this.player.pos;
    return this.armor.find((v) => v.alive && v.team !== 'allies' && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < v.T.len * 0.5 + 1.8) || null;
  },

  // infantry with a Panzerfaust or a bazooka round go after enemy armour that comes close
  _antiTank() {
    this._atStrongpoints();
    if (!this.armor.some((v) => v.alive)) return;
    const W = this.world;
    for (const b of this.bots) {
      if (!b.alive || !b.atRounds || b.carrier || b.role === 'captive' || this.time < (b.atT || 0)) continue;
      if (b.role === 'follow' && (!b.launcher || this.stealth)) continue;
      for (const v of this.armor) {
        if (!v.alive || v.team === b.team) continue;
        const d = Math.hypot(v.pos.x - b.pos.x, v.pos.z - b.pos.z);
        if (d > (b.launcher ? 160 : b.team === 'axis' ? 45 : 90) || d < 10) continue;
        const e = { x: b.pos.x, y: b.eyeY(), z: b.pos.z };
        const dx = v.pos.x - e.x, dy = v.pos.y + 1.1 - e.y, dz = v.pos.z - e.z, L = Math.hypot(dx, dy, dz);
        const t = W.raycast(e.x, e.y, e.z, dx / L, dy / L, dz / L, L);
        if (t === Infinity || !(W.lastHit && W.lastHit.vehicle === v)) continue;
        if (Math.random() < 0.45) {
          const err = 0.01 + d * 0.0006;
          const dir = new THREE.Vector3(dx / L + (Math.random() - 0.5) * err, dy / L + 0.004 + (Math.random() - 0.5) * err, dz / L + (Math.random() - 0.5) * err).normalize();
          b.yaw = Math.atan2(dx, dz);
          this.fireRocket(new THREE.Vector3(e.x, e.y, e.z), dir, b);
          b.atRounds--;
        }
        b.atT = this.time + 6 + Math.random() * 4;
        break;
      }
    }
  },

  // AT soldiers also rocket enemies dug into houses, bunkers and MG nests; while enemy armour is
  // about they keep a round for it
  _atStrongpoints() {
    const W = this.world, tanks = this.armor.some((v) => v.alive);
    for (const b of this.bots) {
      if (!b.alive || !b.launcher || b.atRounds < (tanks ? 2 : 1) || b.carrier || b.role === 'captive' || this.time < (b.atT || 0)) continue;
      if (b.role === 'follow' && this.stealth) continue;
      const t = b.target;
      if (!t || !t.alive || !b.visible) continue;
      const d = Math.hypot(t.pos.x - b.pos.x, t.pos.z - b.pos.z);
      if (d < 25 || d > 150) continue;
      const dug = W.bldAt(t.pos.x, t.pos.z) >= 0 || (t.squadRef && t.squadRef.fixed) || (t.garrison && t.cls === 'support');
      if (!dug) continue;
      b.atT = this.time + 3 + Math.random() * 3;
      if (Math.random() < 0.5) continue;
      const e = new THREE.Vector3(b.pos.x, b.eyeY(), b.pos.z);
      const err = 0.012 + d * 0.0005;
      const dir = new THREE.Vector3(t.pos.x - e.x, t.pos.y + 1.2 - e.y, t.pos.z - e.z).normalize();
      dir.x += (Math.random() - 0.5) * err; dir.y += 0.004 + (Math.random() - 0.5) * err; dir.z += (Math.random() - 0.5) * err; dir.normalize();
      b.yaw = Math.atan2(dir.x, dir.z);
      this.fireRocket(e, dir, b);
      b.atRounds--;
      b.atT = this.time + 12 + Math.random() * 8;
    }
  },
};
