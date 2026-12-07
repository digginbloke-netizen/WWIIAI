// Ambush missions: a German truck convoy drives through the sector along the road; trucks that are
// hit stop and their riders dismount to fight.
import * as THREE from 'three';
import { clamp } from '../../util.js';
import * as M from '../models.js';
import { MIX } from './common.js';

export const Convoy = {
  // ---------- convoy ----------
  _convoy(pts) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const truckGeo = M.truckGeometry();
    const L = [];
    let acc = 0;
    for (let i = 0; i + 1 < pts.length; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); L.push([acc, d]); acc += d; }
    this.convoyRoute = { pts, segs: L, length: acc };
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(truckGeo, mat); mesh.castShadow = true;
      this.scene.add(mesh);
      // trucks wait off-map, then roll through the sector
      const v = { mesh, s: -i * 16 - 30, speed: 6.5, hp: 150, alive: true, stopped: false, escaped: false, riders: 3 };
      this.vehicles.push(v);
    }
    this.convoyDelay = 90 + Math.random() * 60; // seconds before the convoy appears
  },

  _routePos(s) {
    const R = this.convoyRoute;
    s = clamp(s, 0, R.length - 0.01);
    for (let i = 0; i < R.segs.length; i++) {
      const [a, d] = R.segs[i];
      if (s <= a + d) {
        const f = (s - a) / d, p = R.pts[i], q = R.pts[i + 1];
        return { x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f, yaw: Math.atan2(q[0] - p[0], q[1] - p[1]) };
      }
    }
    const p = R.pts[R.pts.length - 1];
    return { x: p[0], z: p[1], yaw: 0 };
  },

  _updateConvoy(dt) {
    if (!this.vehicles.length) return;
    if (this.convoyDelay > 0) { this.convoyDelay -= dt; if (this.convoyDelay <= 0) this.hud.message('Engines in the distance — the convoy is coming', 3); }
    const halted = this.vehicles.some((v) => !v.alive || v.stopped);
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      if (this.convoyDelay <= 0 && !v.stopped && !v.escaped) {
        v.s += v.speed * dt;
        if (halted) this._dismount(v);
        if (v.s >= this.convoyRoute.length - 1) { v.escaped = true; v.mesh.visible = false; this.hud.message('A truck has escaped the sector', 2); }
      }
      const p = this._routePos(Math.max(0, v.s));
      v.x = p.x; v.z = p.z;
      v.mesh.visible = v.s > 0 && !v.escaped;
      v.mesh.position.set(p.x, this.world.H(p.x, p.z), p.z);
      v.mesh.rotation.y = p.yaw;
      if (v.mesh.visible && this.time - (v.soundT || 0) > 2.5 && Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z) < 120) { v.soundT = this.time; }
    }
  },

  _dismount(v) {
    if (v.stopped) return;
    v.stopped = true;
    if (v.s <= 0) return;
    const sq = this._squad('axis', { role: 'qrf' });
    for (let i = 0; i < v.riders; i++) { const b = this._bot('axis', MIX[i], sq, v.x, v.z, 4); b.alert = true; }
    this.combatants = [...this.bots, this.player];
    this.raiseAlarm({ team: 'axis', pos: { x: v.x, z: v.z } }, { x: v.x, z: v.z });
  },

  _killVehicle(v, by) {
    if (!v.alive) return;
    v.alive = false;
    v.mesh.material = this.world.burntMat || new THREE.MeshLambertMaterial({ color: 0x2a2724 });
    v.mesh.scale.y = 0.75;
    setTimeout(() => this.running && this._blast(v.x, this.world.H(v.x, v.z) + 1, v.z, 7, 120, by || null, true), 200);
    this.fires.push({ x: v.x, y: this.world.H(v.x, v.z) + 1, z: v.z, t: 200, r: 1.5, big: false });
    this.hud.message('Truck destroyed', 1.5);
  },
};
