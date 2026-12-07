// Mission objectives and outcome: what counts as done, the objective list, destroying assets, the
// armies' hidden objectives, how the fight here feeds the strategic battle, and the result.
import * as THREE from 'three';
import { ASSET_TYPES } from '../../campaign/data.js';
import { audio } from '../../audio.js';
import { clamp } from '../../util.js';
import { assetLabel } from './common.js';

export const Objectives = {
  // ---------- objectives ----------
  objectiveDone() {
    const w = this.world;
    switch (this.type) {
      case 'sabotage': { const a = w.assets.find((x) => x.primary); return !!a && !a.alive; }
      case 'raid': return w.assets.filter((x) => x.sub).every((x) => !x.alive);
      case 'recon': return w.sites.ops.every((o) => o.done);
      case 'ambush': return this.vehicles.filter((v) => !v.alive).length >= 2;
      case 'capture': return !!(this.docs && this.docs.taken);
      case 'rescue': return this.pows.filter((b) => b.alive && b.role === 'follow').length >= 2;
      case 'defense': return !!(this.def && this.def.won);
      case 'landing': return !!(this.landing && this.landing.won);
    }
    return false;
  },

  objectiveText() {
    const w = this.world;
    switch (this.type) {
      case 'sabotage': { const a = w.assets.find((x) => x.primary); return [[`★ Destroy the ${assetLabel(a).toLowerCase()}`, !a.alive]]; }
      case 'raid': return w.assets.filter((x) => x.sub).map((a) => [`★ Demolish the ${assetLabel(a).toLowerCase()}`, !a.alive]);
      case 'recon': return w.sites.ops.map((o, i) => [`★ Observation post ${i + 1}${o.done ? '' : o.t > 0 ? ` (${Math.round(o.t / 10 * 100)}%)` : ''}`, o.done]);
      case 'ambush': { const n = this.vehicles.filter((v) => !v.alive).length; return [[`★ Destroy the convoy (${n}/2 trucks)`, n >= 2]]; }
      case 'capture': return [['★ Eliminate the German staff officer', this.officer && !this.officer.alive], ['★ Recover his documents', !!(this.docs && this.docs.taken)]];
      case 'defense': {
        const D = this.def, S = D.site, nests = (S.nests || []).filter((n) => n.crew && n.crew.members.some((b) => b.alive)).length;
        const out = [[`★ Break the German attack (wave ${Math.min(D.sent, D.n)}/${D.n})`, D.won], ['★ Do not let them take the position', !D.obj.done]];
        if (S.dump) out.push([`★ Protect the ammunition dump${D.sapT > 0 && S.dump.alive ? ' — SAPPERS!' : ''}`, S.dump.alive]);
        if (S.cp) out.push([`◆ Command post${S.cp.alive ? '' : ' (lost)'}`, S.cp.alive]);
        if (S.nests) out.push([`◆ MG nests manned: ${nests}/${S.nests.length}`, nests > 0]);
        return out;
      }
      case 'landing': { const L = this.landing, n = L.bunkers.filter((B) => B.cleared).length; return [['★ Get off the beach', !!L.offBeach], [`★ Knock out the bunkers on the bluff (${n}/${L.need})`, n >= L.need]]; }
      case 'rescue': return [['★ Free the prisoners', !!this.freed], [`★ Bring at least 2 out alive (${this.pows.filter((b) => b.alive).length} alive)`, this.objectiveDone()]];
    }
    return [];
  },

  // recon observation posts filling up, and the officer dropping his documents
  _objectiveProgress(dt) {
    const p = this.player, w = this.world;
    if (w.sites.ops && p.alive) for (const o of w.sites.ops) {
      if (o.done) continue;
      const near = Math.hypot(o.x - p.pos.x, o.z - p.pos.z) < 10;
      if (near && Math.hypot(p.vel.x, p.vel.z) < 1.2) { o.t += dt; if (o.t >= 10) { o.done = true; this.hud.message('Observation complete — positions noted', 2); audio.ui(); } }
    }
    if (this.officer && !this.officer.alive && !this.docs) {
      const o = this.officer;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.3), new THREE.MeshLambertMaterial({ color: 0x3a2a1a }));
      mesh.position.set(o.pos.x + 0.6, this.world.H(o.pos.x, o.pos.z) + 0.1, o.pos.z);
      this.scene.add(mesh);
      this.docs = { x: mesh.position.x, z: mesh.position.z, mesh, taken: false };
      this.hud.message('The officer is down — grab his documents [E]', 3);
    }
  },

  // enemy assets the player gets close to are marked on the map
  _spotAssets() {
    const p = this.player;
    for (const a of this.world.assets) if (!a.known && !a.allied && p.alive && Math.hypot(a.x - p.pos.x, a.z - p.pos.z) < 130) { a.known = true; if (!a.primary) this.hud.message(`Enemy ${assetLabel(a).toLowerCase()} spotted`, 2); }
  },

  _destroyAsset(a, by) {
    if (!a.alive) return;
    this.world.destroyAsset(a);
    if (a.allied) {
      // one of ours
      for (let i = 0; i < 4; i++) setTimeout(() => this.running && this._blast(a.x + (Math.random() - 0.5) * a.r, a.y + 0.5, a.z + (Math.random() - 0.5) * a.r, 7, 120, by || null, true), 300 + i * 450);
      this.fires.push({ x: a.x, y: a.y + 1, z: a.z, t: 240, r: a.r * 0.5, big: a.type === 'ammo' });
      audio.explosion(Math.hypot(a.x - this.camera.position.x, a.z - this.camera.position.z), 0, true);
      if (a.type === 'ammo') { this.hud.message('⚠ THE AMMUNITION DUMP HAS GONE UP!', 4); if (this.def && !this.def.lost) { this.def.lost = true; setTimeout(() => this.finish(false, 'German sappers blew up the ammunition dump. Without it the position cannot be held.'), 3500); } }
      else { this.hud.message('⚠ The command post has been knocked out<br><small>No more artillery support for the position</small>', 4); for (const bt of this.batteries) if (bt.team === 'allies') bt.alive = false; }
      return;
    }
    this.destroyed.push(a.id);
    const chain = a.type === 'fuel' || a.type === 'ammo' || a.type === 'storage' ? 4 : 2;
    for (let i = 0; i < chain; i++) {
      setTimeout(() => {
        if (!this.running) return;
        const ox = a.x + (Math.random() - 0.5) * a.r, oz = a.z + (Math.random() - 0.5) * a.r;
        this._blast(ox, a.y + 0.5, oz, 7, 120, by || null, true);
      }, 300 + i * 450);
    }
    this.fires.push({ x: a.x, y: a.y + 1, z: a.z, t: 240, r: a.r * 0.5, big: a.type === 'fuel' || a.type === 'storage' });
    const T = a.sub ? { label: assetLabel(a), effect: 'One step closer to shutting the plant down.' } : ASSET_TYPES[a.type];
    this.hud.message(`${a.primary && !a.sub ? '★ PRIMARY OBJECTIVE COMPLETE<br>' : ''}${T.label} destroyed<br><small>${T.effect}</small>`, 4);
    if (this.cb.onAsset && !a.sub) this.cb.onAsset(a);
    if (this.objectiveDone()) setTimeout(() => this.running && this.hud.message('Objective complete — get to the extraction point', 3), 4200);
    audio.explosion(Math.hypot(a.x - this.camera.position.x, a.z - this.camera.position.z), 0, true);
    this.raiseAlarm({ team: 'axis', pos: { x: a.x, z: a.z } }, null);
  },

  _assetNear(pos, extra) { return this.world.assets.find((a) => a.alive && !a.allied && Math.hypot(a.x - pos.x, a.z - pos.z) < a.r + extra); },

  // Hidden AI objectives: a position is taken when attackers hold it with no defenders nearby.
  _aiObjectives(dt) {
    for (const o of this.aiObjectives) {
      if (o.done || o.manual || !o.target) continue;
      const t = o.target, R = (t.r || t.radius || 15) + 8;
      let att = 0, def = 0;
      for (const c of this.combatants) {
        if (!c.alive || c.unarmed) continue;
        if (Math.hypot(c.pos.x - t.x, c.pos.z - t.z) > R) continue;
        if (c.team === o.team) att++; else def++;
      }
      o.held = att > 0 && def === 0 ? o.held + dt : Math.max(0, o.held - dt);
      if (o.held > 40) {
        o.done = true;
        if (t.owner !== undefined) {
          t.owner = o.team;
          // other objectives on this spot that were already won by the side that just lost it stay counted;
          // the new owner's pending ones are settled
          for (const q of this.aiObjectives) if (q !== o && q.target === t && !q.done && q.team === o.team) q.done = true, q.w = 0;
        }
        if (o.team === 'allies' && this.cb.onNews) this.cb.onNews(`Allied troops have taken a German position in the sector`, 'good');
        if (o.team === 'axis' && this.cb.onNews) this.cb.onNews(`German troops have broken into the Allied side of the sector`, 'bad');
      }
    }
  },

  // feeds the strategic battle in this sector
  frontBias() {
    let b = 0;
    for (const o of this.aiObjectives) if (o.done) b += (o.team === 'allies' ? 1 : -1) * (o.w ?? 0.15);
    // casualties (not soldiers who simply marched off the map), including those already pruned
    const g = this.gone || { axis: { n: 0, dead: 0 }, allies: { n: 0, dead: 0 } };
    const axis = this.bots.filter((x) => x.team === 'axis'), allies = this.bots.filter((x) => x.team === 'allies' && x.role !== 'follow' && x.role !== 'captive');
    const axN = axis.length + g.axis.n, alN = allies.length + g.allies.n;
    b += ((axis.filter((x) => x.deaths > 0).length + g.axis.dead) / (axN || 1)) * 0.25;
    if (alN) b -= ((allies.filter((x) => x.deaths > 0).length + g.allies.dead) / alN) * 0.12;
    return clamp(b, -0.45, 0.45);
  },

  // ---------- end ----------
  finish(extracted, reason) {
    if (this.over) return;
    this.over = true; this.extracted = extracted; this.reason = reason;
    document.exitPointerLock && document.exitPointerLock();
    this.player.mouse.left = false;
    setTimeout(() => this.cb.onEnd(this.result()), 1200);
  },

  result() {
    const done = this.objectiveDone() && (this.type !== 'capture' && this.type !== 'rescue' && this.type !== 'recon' ? true : !!this.extracted);
    return {
      mode: 'mission', type: this.type, region: this.cfg.regionIdx, missionId: this.cfg.mission.id,
      primaryId: this.cfg.mission.assetId, strategicId: this.cfg.mission.strategicId,
      primaryDone: done, destroyed: [...this.destroyed].filter((id) => typeof id === 'number'),
      kills: this.garrisonDead, extracted: !!this.extracted, reason: this.reason,
      trucks: this.vehicles.filter((v) => !v.alive).length,
      rescued: this.pows.filter((b) => b.alive && b.role === 'follow').length,
      alarm: this.alarm,
      squad: this.roster.map((m) => ({ idx: m.idx, alive: m.alive, kills: m.kills })),
      aiObjectives: this.aiObjectives.map((o) => ({ team: o.team, done: o.done })),
      front: this.cfg.front ? { battleId: this.cfg.front.battleId, bias: this.frontBias(), winner: this.def ? (this.def.won ? 'allies' : this.def.lost ? 'axis' : null) : this.landing ? (this.landing.won ? 'allies' : null) : null } : null,
      stats: { ...this.stats }, time: this.time,
      winner: done ? 'allies' : 'axis', tickets: { ...this.tickets }, tickets0: { ...this.tickets0 },
    };
  },

  retreatResolve() {
    this.over = true; this.extracted = true; this.reason = 'The squad was pulled out on your order.';
    document.exitPointerLock && document.exitPointerLock();
    return this.result();
  },
};
