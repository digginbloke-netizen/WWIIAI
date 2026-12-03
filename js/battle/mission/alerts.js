// Shouts and noise. There is no sector-wide alarm: a German who spots or hears the squad shouts,
// and only the soldiers within earshot react. Everyone else carries on until they see or hear
// something.
import * as THREE from 'three';

export const Alerts = {
  // ---------- shouts & noise ----------
  // There is no sector-wide alarm: a German who spots or hears the squad shouts, and only the
  // soldiers within earshot react. Everyone else carries on until they see or hear something.
  raiseAlarm(src, pos) {
    if (src && src.team !== 'axis') return;
    const s0 = src && src.pos ? src.pos : pos;
    const nearSquad = s0 && [this.player, ...this.rangers].some((r) => r.alive && Math.hypot(r.pos.x - s0.x, r.pos.z - s0.z) < 90);
    if (pos && nearSquad) { this.alarmPos = { x: pos.x, z: pos.z }; this.alarmPosT = this.time; this.squadSeenT = this.time; this.alarm = true; }
    if (src && src.alive && src.isPlayer === false) this.chatter.say(src, 'alarm');
    if (!s0) return;
    for (const b of this.bots) {
      if (!b.alive || b.team !== 'axis' || b.alert) continue;
      if (Math.hypot(b.pos.x - s0.x, b.pos.z - s0.z) < 70) { b.alert = true; if (pos) { b.lastSeen = new THREE.Vector3(pos.x, 0, pos.z); b.lastSeenT = this.time; } }
    }
  },

  noise(pos, radius, src) {
    for (const b of this.bots) {
      if (!b.alive || b.team !== 'axis' || b.alert) continue;
      const d = Math.hypot(b.pos.x - pos.x, b.pos.z - pos.z);
      if (d > radius) continue;
      if (src && src.team === 'allies') {
        b.alert = true; b.lastSeen = new THREE.Vector3(pos.x, pos.y || 0, pos.z); b.lastSeenT = this.time;
        this.raiseAlarm(b, pos);
      } else b.suspicion += 0.5;
    }
  },

  // Who has seen whom: the hunt target follows the squad's last known position, the squad counts as
  // undetected again once no German has had eyes on it for a while, and both sides' sightings are
  // recorded for their artillery and the minimap.
  _detection() {
    const w = this.world;
    for (const b of this.bots) {
      if (b.alive && b.team === 'axis' && b.visible && b.target && (b.target.isPlayer || b.target.role === 'follow')) {
        this.alarmPos = { x: b.target.pos.x, z: b.target.pos.z }; this.alarmPosT = this.time; this.squadSeenT = this.time; this.alarm = true; break;
      }
    }
    if (this.alarmPos) w.updateDynamicTarget(this.huntIdx, this.alarmPos.x, this.alarmPos.z);
    if (!this.def && !this.landing) this.stealth = this.time - (this.squadSeenT ?? -99) > 25;
    // enemies seen by any allied bot are shown on the minimap
    for (const b of this.bots) {
      if (b.alive && b.team === this.playerTeam && b.visible && b.target && !b.target.isPlayer) b.target.spottedT = this.time;
    }
    for (const g of this.bots) {
      if (!g.alive || !g.visible || !g.target) continue;
      if (g.team === 'axis' && g.target.team === 'allies') g.target.seenByAxisT = this.time;
      else if (g.team === 'allies' && g.target.team === 'axis') g.target.seenByAlliesT = this.time;
    }
  },
};
