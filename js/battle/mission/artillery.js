// Artillery batteries: each side's guns pick their own fire missions (enemy groups somebody can
// see, preparation fire before an assault, harassing fire, counter-battery), never within 45 m of
// their own men. The Rangers are just another target.
import { HALF } from '../world.js';
import { audio } from '../../audio.js';

export const Artillery = {
  // ---------- artillery ----------
  _artillery(dt) {
    for (const bt of this.batteries) {
      if (bt.asset && !bt.asset.alive) { if (bt.alive) this.hud.news('The German battery in the sector has been silenced', 'good'); bt.alive = false; }
      if (!bt.alive) continue;
      bt.cd -= dt;
      if (bt.cd > 0) continue;
      const m = bt.team === 'axis' ? this._germanFireMission(bt) : this._alliedFireMission(bt);
      bt.cd = m ? (65 + Math.random() * 55) * (this._observer(bt.team) ? 0.6 : 1) : 12;
      if (m) this._fire(bt, m);
    }
    // warning when rounds are about to land near you
    const p = this.player;
    if (p.alive && this.time - this.incomingT > 12 && this.shells.some((s) => !s.byPlayer && s.t < 2.5 && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < 55)) {
      this.incomingT = this.time; this.hud.message('⚠ INCOMING!', 1.5);
      const r = this.rangers.find((x) => x.alive); if (r) this.chatter.say(r, 'incoming', { force: true });
    }
  },

  _centroid(list) { let x = 0, z = 0; for (const b of list) { x += b.pos.x; z += b.pos.z; } return { x: x / list.length, z: z / list.length }; },

  // Groups of enemy soldiers that somebody on `team`'s side can see (or their forward observer),
  // scored for a fire mission. The Rangers are just another group. Nothing is fired within 45 m of
  // the team's own men, and groups attacking one of the team's positions come first.
  _fireTargets(team) {
    const enemy = team === 'axis' ? 'allies' : 'axis', key = team === 'axis' ? 'seenByAxisT' : 'seenByAlliesT';
    const fo = this._observer(team), foP = fo && fo.sq.members.find((x) => x.alive);
    const cells = new Map();
    for (const c of this.combatants) {
      if (!c.alive || c.team !== enemy || c.role === 'captive' || c.carrier || c.hidden) continue;
      const seen = this.time - (c[key] || -99) < 12 || (foP && Math.hypot(c.pos.x - foP.pos.x, c.pos.z - foP.pos.z) < 230);
      if (!seen) continue;
      const k = Math.round(c.pos.x / 35) * 10000 + Math.round(c.pos.z / 35);
      (cells.get(k) || cells.set(k, []).get(k)).push(c);
    }
    const w = this.world, posts = [...w.strongpoints.filter((p) => p.owner === team || (team === 'axis' && p.owner === undefined)), ...(team === 'allies' && w.sites.defend ? [w.sites.defend] : [])];
    const out = [];
    for (const list of cells.values()) {
      if (list.length < 3) continue;
      const c = this._centroid(list);
      if (this.combatants.some((o) => o.alive && o.team === team && Math.hypot(o.pos.x - c.x, o.pos.z - c.z) < 45)) continue; // danger close
      let sc = list.length;
      if (posts.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 160)) sc += 4;
      out.push({ x: c.x, z: c.z, s: sc, n: Math.min(10, 4 + list.length), spread: 22, delay: 7, why: 'defensive' });
    }
    return out;
  },

  // a planned assault by the team that hasn't had its preparation fire yet
  _prepTarget(team) {
    for (const o of this.aiObjectives) {
      if (o.team !== team || o.done || o.prepped || !o.squad || !o.target || !['assault', 'counterattack'].includes(o.label)) continue;
      const al = o.squad.members.filter((b) => b.alive); if (al.length < 3) continue;
      const c = this._centroid(al), d = Math.hypot(c.x - o.target.x, c.z - o.target.z);
      if (d < 380 && d > 90) return { o, x: o.target.x, z: o.target.z, s: 9, n: 12, spread: 26, delay: 8, interval: 0.45, why: 'prep' };
    }
    return null;
  },

  _pickMission(cands) {
    let best = null;
    for (const m of cands) {
      // don't keep hammering the same spot
      const s = m.s * (this._lastFire && Math.hypot(this._lastFire.x - m.x, this._lastFire.z - m.z) < 40 ? 0.6 : 1) * (0.85 + Math.random() * 0.3);
      if (!best || s > best.sc) best = { ...m, sc: s };
    }
    if (best && best.o) best.o.prepped = true;
    if (best) this._lastFire = { x: best.x, z: best.z };
    return best;
  },

  _germanFireMission(bt) {
    const w = this.world, cands = [...this._fireTargets('axis')];
    const prep = this._prepTarget('axis'); if (prep) cands.push(prep);
    // harassing fire on the roads and assembly areas on the Allied side, when there's nothing better
    if (Math.random() < 0.5) {
      for (let k = 0; k < 8; k++) {
        const rd = w.roads[Math.floor(Math.random() * w.roads.length)]; if (!rd || rd.pts.length < 2) continue;
        const i = Math.floor(Math.random() * (rd.pts.length - 1)), f = Math.random(), a = rd.pts[i], c = rd.pts[i + 1];
        const x = a[0] + (c[0] - a[0]) * f, z = a[1] + (c[1] - a[1]) * f;
        if (Math.abs(x) < HALF - 30 && z > -HALF * 0.1 && z < HALF - 30 && !this.combatants.some((o) => o.alive && o.team === 'axis' && Math.hypot(o.pos.x - x, o.pos.z - z) < 60)) { cands.push({ x, z, s: 2, n: 4, spread: 30, delay: 6, why: 'harass' }); break; }
      }
      const wp = w.wpAllies[Math.floor(Math.random() * w.wpAllies.length)];
      if (wp) cands.push({ x: wp.x, z: wp.z, s: 1.5, n: 4, spread: 30, delay: 6, why: 'harass' });
    }
    return this._pickMission(cands);
  },

  _alliedFireMission(bt) {
    const cands = [...this._fireTargets('allies')];
    const prep = this._prepTarget('allies'); if (prep) cands.push(prep);
    // counter-battery once a German battery has given itself away
    const gb = this.batteries.find((b) => b.team === 'axis' && b.alive && b.onMap && b.fired >= 2);
    if (gb) cands.push({ x: gb.x, z: gb.z, s: 6, n: 8, spread: 16, delay: 8, why: 'counter' });
    return this._pickMission(cands);
  },

  _fire(bt, m) {
    bt.fired++;
    const cam = this.camera.position;
    if (bt.onMap) {
      // the guns flash and thunder where they stand
      for (let k = 0; k < 2; k++) setTimeout(() => {
        if (!this.running || !bt.alive) return;
        const gx = bt.x + (k ? 5 : -5), gz = bt.z, gy = this.world.H(gx, gz) + 1.4;
        this.effects.muzzle(gx, gy, gz + 2.5, true);
        for (let i = 0; i < 8; i++) this.effects.smoke.spawn(gx, gy, gz + 2.5, (Math.random() - 0.5) * 2, 1 + Math.random(), 2 + Math.random() * 2, 3, 2.5, 0.7, 0.68, 0.64, 0.5, -0.2, 1.4, 0.8);
        const d = Math.hypot(gx - cam.x, gz - cam.z);
        audio.explosion(d * 0.8 + 10, 0, true);
      }, k * 700);
    } else {
      const d = Math.hypot(bt.x - cam.x, bt.z - cam.z);
      audio.explosion(d * 0.6, 0, false); // distant guns
    }
    const own = bt.team === this.playerTeam;
    this.callArtillery(bt.team, m.x, m.z, m.n, m.spread, { delay: m.delay + (bt.onMap ? 2 : 5), show: own, interval: m.interval });
    if (own && m.why === 'prep' && this.player.alive && Math.hypot(m.x - this.player.pos.x, m.z - this.player.pos.z) < 400) this.hud.news('Allied guns are shelling the German line ahead of an assault', 'good');
  },
};
