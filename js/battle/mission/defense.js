// Defense missions: German assault waves (after a barrage) go for the position, its MG nests and,
// with sappers, the ammunition dump; riflemen re-man silenced nests; the position holds or falls.
import { HALF } from '../world.js';
import { clamp } from '../../util.js';
import { MIX } from './common.js';

export const Defense = {
  // Defense missions: German assault waves after a barrage; the position holds or falls
  _defense(dt) {
    const D = this.def; if (this.over || D.won) return;
    if (D.obj.done) {
      if (!D.lost) { D.lost = true; this.hud.message('⚠ The position has been overrun!', 3); this.finish(false, 'The Germans have overrun the position.'); }
      return;
    }
    const alive = D.squads.reduce((a, sq) => a + sq.members.filter((b) => b.alive).length, 0);
    // the next wave goes in once the last one is spent (or after a while regardless)
    const spent = alive < D.size * 0.6;
    if (spent || this.time - D.lastWaveT > 210) D.next -= dt;
    if (D.sent < D.n && (D.next <= 0 || (D.sent > 0 && alive < 3 && this.time - D.lastWaveT > 45))) this._defenseWave();
    this._sappers(dt);
    this._remanNests();
    if (D.lost) return;
    if (D.sent >= D.n && ((alive <= Math.max(2, D.size * 0.2) && this.time - D.lastWaveT > 25) || this.time - D.lastWaveT > 240)) {
      D.won = true;
      this.hud.message('★ The German attack has been broken!<br><small>Relief troops are taking over the position.</small>', 4);
      if (this.cb.onNews) this.cb.onNews('The German attack on the sector has been broken', 'good');
      setTimeout(() => { if (!this.over) { this.extracted = true; this.finish(true, 'The German attack has been broken and the position held. Relief troops take over.'); } }, 9000);
    }
  },

  // Barrage first, then the infantry on a broad front: a main assault on the position, flank groups
  // going for the MG nests, armour from the third wave, and from the second wave a sapper team
  // sent round the flank for the ammunition dump.
  _defenseWave() {
    const D = this.def, P = D.site;
    D.sent++; D.lastWaveT = this.time; D.next = 40 + Math.random() * 30;
    // barrage first, then the infantry
    this.callArtillery('axis', P.x, P.z, 6 + D.sent, 26, { delay: 4, show: false });
    this.hud.message(`⚠ German attack! Wave ${D.sent} of ${D.n}`, 3);
    // the wave comes in on a broad front: a main assault on the position, flank groups going for
    // the MG nests, and from the second wave on a sapper team sent for the ammunition dump
    const z0 = clamp(P.z - 250 - Math.random() * 60, -HALF + 30, HALF - 30);
    const raise = (obj, n, x, classes = MIX) => {
      const sq = this._squad('axis', { role: 'assault', obj, mobile: false });
      for (let i = 0; i < n; i++) { const b = this._bot('axis', classes[i % classes.length], sq, x + (i % 5) * 4, z0 - Math.floor(i / 5) * 4, 6); b.alert = true; b.yaw = 0; }
      D.squads.push(sq); return sq;
    };
    const nests = (P.nests || []).filter((n) => n.crew && n.crew.members.some((b) => b.alive));
    const nMain = Math.round(D.size * (nests.length ? 0.55 : 0.8));
    const mainX = clamp(P.x + (Math.random() - 0.5) * 80, -HALF + 40, HALF - 40);
    raise(P.nav.idx, nMain, mainX);
    // armour joins the later waves: a Panzer IV with the main assault, then a half-track of Panzergrenadiers
    if (D.sent >= 3) { const t = this.spawnVehicle('panzer4', mainX + 12, z0 - 10, 0, { x: P.x, z: P.z, r: 35 }); t.maxSpeed = 3.0; }
    if (D.sent >= 5) {
      const hx = clamp(mainX + (Math.random() < 0.5 ? -90 : 90), -HALF + 40, HALF - 40);
      const ht = this.spawnVehicle('halftrack', hx, z0 - 20, 0, { x: hx + (P.x - hx) * 0.5, z: P.z - 120, r: 12 });
      ht.riders = 6; ht.riderObj = P.nav.idx; ht.onArrive = (v) => this.unloadVehicle(v);
    }
    if (nests.length) {
      const flanks = nests.length > 1 ? [nests[0], nests[nests.length - 1]] : nests;
      flanks.forEach((n) => raise(n.nav.idx, Math.max(3, Math.round((D.size - nMain) / flanks.length)), clamp(n.x + (n.x < P.x ? -60 : 60), -HALF + 40, HALF - 40)));
    }
    if (D.sent >= 2 && P.dump && P.dump.alive) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sap = raise(P.dump.nav.idx, 3 + (D.sent > 4 ? 1 : 0), clamp(P.x + side * 170, -HALF + 40, HALF - 40), ['assault', 'rifleman', 'assault', 'rifleman']);
      sap.sappers = true;
      if (this.cb.onNews && D.sent === 2) this.cb.onNews('Intelligence: German engineers are trying to work round the flank toward the dump', 'bad');
    }
    this.combatants = [...this.bots, this.player];
  },

  // sappers at the dump: if nobody drives them off they set their charges
  _sappers(dt) {
    const D = this.def, P = D.site;
    const dump = P.dump;
    if (dump && dump.alive) {
      const at = D.squads.some((sq) => sq.sappers && sq.members.some((b) => b.alive && Math.hypot(b.pos.x - dump.x, b.pos.z - dump.z) < dump.r + 6));
      const guarded = this.combatants.some((c) => c.alive && c.team === 'allies' && c.role !== 'captive' && Math.hypot(c.pos.x - dump.x, c.pos.z - dump.z) < dump.r + 18);
      if (at && !guarded) {
        if (D.sapT === 0) { this.hud.message('⚠ German sappers are at the ammunition dump!', 3); const r = this.rangers.find((x) => x.alive); if (r) this.chatter.say(r, 'contact', { force: true }); }
        D.sapT += dt;
        if (D.sapT > 20) { dump.hp = 0; this._destroyAsset(dump, null); }
      } else D.sapT = Math.max(0, D.sapT - dt * 0.5);
    }
  },

  // MG nests that lose their crews; riflemen from the line move up to man the gun again, if the
  // Germans aren't sitting in it
  _remanNests() {
    const D = this.def, P = D.site;
    for (const n of P.nests || []) {
      if (!n.crew || n.crew.members.some((b) => b.alive)) continue;
      if (n.alive) { n.alive = false; n.lostT = this.time; this.hud.news('An MG nest on the line has been knocked out', 'bad'); }
      // riflemen from the line move up to man the gun again, if the Germans aren't sitting in it
      const held = this.bots.some((b) => b.alive && b.team === 'axis' && Math.hypot(b.pos.x - n.x, b.pos.z - n.z) < 12);
      if (!held && this.time - (n.lostT || 0) > 25 && this.time - (n.remanT || -99) > 60) {
        // the nearest riflemen holding the line (not other gun teams, not the Rangers)
        const pick = this.bots.filter((b) => b.alive && b.team === 'allies' && (b.role === 'guard' || b.role === 'assault') && b.squadRef && !b.squadRef.fixed && Math.hypot(b.pos.x - n.x, b.pos.z - n.z) < 150)
          .sort((a, c) => Math.hypot(a.pos.x - n.x, a.pos.z - n.z) - Math.hypot(c.pos.x - n.x, c.pos.z - n.z)).slice(0, 2);
        if (pick.length) {
          n.remanT = this.time; n.alive = true;
          for (const b of pick) { const old = b.squadRef; old.members.splice(old.members.indexOf(b), 1); b.role = 'guard'; b.squad = n.crew; b.squadRef = n.crew; n.crew.members.push(b); b.holdPt = null; }
          this.hud.news('Riflemen are moving up to man a silent MG nest', 'good');
        }
      }
    }
  },

};
