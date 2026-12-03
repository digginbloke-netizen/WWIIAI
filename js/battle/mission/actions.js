// The player's mission actions: keys (F charge, E interact/extract, H medkit, Q squad hold/follow),
// demolition charges, freeing prisoners, taking documents, and the on-screen action prompt.
import * as THREE from 'three';
import { audio } from '../../audio.js';
import { SLOTS, assetLabel } from './common.js';

export const Actions = {
  // ---------- input ----------
  onKey(code) {
    const p = this.player;
    if (code === 'KeyF') this._plantCharge();
    if (code === 'KeyE') this._interact();
    if (code === 'KeyH') this._useMedkit();
    if (code === 'KeyQ') {
      this.squadHold = !this.squadHold;
      this.squadHoldPos = { x: p.pos.x, z: p.pos.z };
      this.hud.message(this.squadHold ? 'Squad: hold this position' : 'Squad: on me', 1.5);
      audio.ui();
      const r = this.rangers.filter((x) => x.alive).sort((a, c) => a.pos.distanceTo(p.pos) - c.pos.distanceTo(p.pos))[0];
      if (r) this.chatter.say(r, this.squadHold ? 'hold' : 'follow', { force: true });
    }
  },

  _nearestAsset(maxExtra = 3.5) {
    const p = this.player.pos;
    let best = null, bd = Infinity;
    for (const a of this.world.assets) {
      if (!a.alive || a.allied) continue;
      const d = Math.hypot(a.x - p.x, a.z - p.z);
      if (d < a.r + maxExtra && d < bd) { bd = d; best = a; }
    }
    return best;
  },

  _nearBunker() {
    const p = this.player.pos;
    for (const B of this.world.buildings) {
      if (!B.bunker) continue;
      const dx = Math.max(B.x0 - p.x, 0, p.x - B.x1), dz = Math.max(B.z0 - p.z, 0, p.z - B.z1);
      if (Math.hypot(dx, dz) < 2.2) return B;
    }
    return null;
  },

  _plantCharge() {
    const p = this.player;
    if (!p.alive) return;
    if (p.satchels <= 0) { this.hud.message('No demolition charges left', 1.5); return; }
    p.satchels--;
    const a = this._nearestAsset();
    const v = this.vehicles.find((v) => v.alive && Math.hypot(v.x - p.pos.x, v.z - p.pos.z) < 5);
    const av = !a && !v ? this._nearArmor() : null;
    const bk = !a && !v && !av ? this._nearBunker() : null;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.22), new THREE.MeshLambertMaterial({ color: 0x5a5236 }));
    const fx = p.pos.x - Math.sin(p.yaw) * 0.7, fz = p.pos.z - Math.cos(p.yaw) * 0.7;
    mesh.position.set(fx, this.world.groundAt(fx, fz, p.pos.y + 0.5) + 0.09, fz);
    this.scene.add(mesh);
    this.charges.push({ x: fx, z: fz, y: mesh.position.y, t: 9, mesh, beep: 0, asset: a, bunker: bk, armor: av });
    this.hud.message(a ? `Charge set on the ${assetLabel(a).toLowerCase()} — 9 seconds, get clear!` : v ? 'Charge set on the truck — 9 seconds!' : av ? `Charge set on the ${av.name} — 9 seconds, get clear!` : bk ? 'Charge set on the bunker — 9 seconds, get clear!' : 'Charge set — 9 seconds!', 2.5);
    audio.click();
  },

  // demolition charges ticking down, then going off
  _charges(dt) {
    const p = this.player;
    for (const ch of this.charges) {
      ch.t -= dt; ch.beep -= dt;
      if (ch.beep <= 0) { ch.beep = ch.t < 3 ? 0.25 : 0.8; if (Math.hypot(ch.x - this.camera.position.x, ch.z - this.camera.position.z) < 40) audio.click(); }
      if (ch.t <= 0) {
        this.scene.remove(ch.mesh); ch.mesh.geometry.dispose();
        if (ch.asset && ch.asset.alive) { ch.asset.hp = 0; this._destroyAsset(ch.asset, p); }
        if (ch.armor && ch.armor.alive && Math.hypot(ch.armor.pos.x - ch.x, ch.armor.pos.z - ch.z) < ch.armor.T.len * 0.6 + 2) { p._lastWeapon = 'Demolition charge'; ch.armor.hit(1500, null, p); }
        if (ch.bunker && !ch.bunker.blown) {
          // the blast goes through the slit and the door: nobody inside survives
          const B = ch.bunker; B.blown = true;
          for (const b of this.bots) if (b.alive && this.world.bldAt(b.pos.x, b.pos.z) === B.idx) { p._lastWeapon = 'Demolition charge'; b.damage(500, p, { x: ch.x, z: ch.z }); }
          this.fires.push({ x: B.cx, z: B.cz, y: B.floor + 2.9, r: 3, t: 60, big: false });
        }
        this.explode(ch.x, ch.y, ch.z, 9, 300, p, true, 'Demolition charge');
      }
    }
    this.charges = this.charges.filter((c) => c.t > 0);
  },

  _useMedkit() {
    if (this.medkits <= 0) { this.hud.message('No medical kit', 1.2); return; }
    this.medkits--;
    const p = this.player; p.health = 100;
    for (const b of this.rangers) if (b.alive && b.pos.distanceTo(p.pos) < 12) b.health = 100;
    this.hud.message('Medic! The squad patches up its wounded', 2);
  },

  _interact() {
    const p = this.player, w = this.world;
    if (!p.alive) return;
    // documents
    if (this.docs && !this.docs.taken && Math.hypot(this.docs.x - p.pos.x, this.docs.z - p.pos.z) < 2.5) {
      this.docs.taken = true; this.scene.remove(this.docs.mesh);
      this.hud.message('Documents secured — get them back to HQ', 3); audio.ui(); return;
    }
    // prisoners
    const pow = this.pows.find((b) => b.alive && b.role === 'captive' && b.pos.distanceTo(p.pos) < 4);
    if (pow) {
      for (const b of this.pows) if (b.alive && b.role === 'captive') {
        b.role = 'follow'; b.squadRef = this.rangerSquad; this.rangerSquad.members.push(b); b.squad = this.rangerSquad;
        b.slot = SLOTS[4 + this.pows.indexOf(b)]; b.alert = true;
      }
      this.freed = true;
      this.hud.message('Prisoners freed — escort them to the extraction point', 3); audio.ui(); return;
    }
    // extraction
    if (Math.hypot(p.pos.x - w.exfil.x, p.pos.z - w.exfil.z) < w.exfil.radius) {
      if (!this.objectiveDone() && this.time > this.extractConfirm) {
        this.extractConfirm = this.time + 4;
        this.hud.message('Objective not complete — press E again to extract anyway', 3);
        return;
      }
      this.finish(true, this.objectiveDone() ? 'The squad has been extracted. Mission accomplished.' : 'The squad pulled out before completing the mission.');
    }
  },

  // the action prompt shown at the bottom of the screen ('' for none)
  _prompt() {
    const p = this.player, w = this.world;
    if (!p.alive) return '';
    let prompt = '';
    const a = this._nearestAsset();
    if (a) prompt = `[F] Plant demolition charge — ${assetLabel(a)}${p.satchels ? '' : ' (none left)'}`;
    if (this.vehicles.some((v) => v.alive && v.mesh.visible && Math.hypot(v.x - p.pos.x, v.z - p.pos.z) < 5)) prompt = '[F] Plant demolition charge — truck';
    else if (!a && this._nearArmor()) prompt = `[F] Plant demolition charge — ${this._nearArmor().name}${p.satchels ? '' : ' (none left)'}`;
    else if (!a) { const bk = this._nearBunker(); if (bk && !bk.blown) prompt = `[F] Plant demolition charge — bunker${p.satchels ? '' : ' (none left)'}`; }
    if (this.docs && !this.docs.taken && Math.hypot(this.docs.x - p.pos.x, this.docs.z - p.pos.z) < 2.5) prompt = '[E] Take the documents';
    if (this.pows.some((b) => b.alive && b.role === 'captive' && b.pos.distanceTo(p.pos) < 4)) prompt = '[E] Free the prisoners';
    const op = w.sites.ops && w.sites.ops.find((o) => !o.done && Math.hypot(o.x - p.pos.x, o.z - p.pos.z) < 10);
    if (op) prompt = `Observing… keep still (${Math.round(op.t / 10 * 100)}%)`;
    if (Math.hypot(p.pos.x - w.exfil.x, p.pos.z - w.exfil.z) < w.exfil.radius) prompt = '[E] Extract the squad';
    return prompt;
  },
};
