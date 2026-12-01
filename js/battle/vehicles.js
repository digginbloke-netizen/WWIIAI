// Armoured vehicles: M4 Sherman, Panzer IV (Ausf. H) and the SdKfz 251 half-track.
// They are moving obstacles in the world (bullets stop on the armour, infantry shelter behind
// them), drive themselves along paths to an objective, and fight with the main gun (HE against
// infantry and positions, AP against armour) and machine guns. Armour depends on the angle:
// the front shrugs off what would knock out the rear.
import * as THREE from 'three';
import { mergeParts } from './models.js';
import { audio } from '../audio.js';
import { clamp, angleDiff } from '../util.js';

export const VTYPES = {
  sherman: { team: 'allies', label: 'M4 Sherman', len: 5.9, wid: 2.62, hullH: 2.02, speed: 5.2, turn: 0.55, hp: 520, gun: true, reload: 6.5, he: 150, ap: 360, mgRange: 170, armor: [0.3, 0.7, 1.0], crew: 5 },
  panzer4: { team: 'axis', label: 'Panzer IV', len: 5.9, wid: 2.95, hullH: 2.0, speed: 4.8, turn: 0.5, hp: 520, gun: true, reload: 7, he: 140, ap: 400, mgRange: 170, armor: [0.3, 0.75, 1.0], crew: 5 },
  halftrack: { team: 'axis', label: 'SdKfz 251', len: 5.8, wid: 2.1, hullH: 1.75, speed: 7.5, turn: 0.7, hp: 260, gun: false, mgRange: 190, armor: [0.6, 0.9, 1.0], riders: 6, crew: 2 },
};

// ---------- models (vehicle-local: +z forward, y up from the ground) ----------
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cylX = (r, len, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylZ = (r1, r2, len, seg = 12) => new THREE.CylinderGeometry(r2, r1, len, seg).rotateX(Math.PI / 2);
// side profile [z, y] extruded across x
function side(pts, w) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2); g.rotateY(-Math.PI / 2);
  return g;
}
function star(r) {
  const s = new THREE.Shape();
  for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.4 : r; const p = [Math.cos(a) * rr, Math.sin(a) * rr]; k ? s.lineTo(...p) : s.moveTo(...p); }
  return new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
}
// Balkenkreuz: black cross with white edges, on a surface facing +x (side = 1) or -x
function cross(P, x, y, z, sideSign, s = 1) {
  const r = [0, sideSign * Math.PI / 2, 0];
  P.push({ g: box(0.86 * s, 0.3 * s, 0.02), c: 0xe8e8e0, p: [x, y, z], r });
  P.push({ g: box(0.3 * s, 0.86 * s, 0.02), c: 0xe8e8e0, p: [x, y, z], r });
  P.push({ g: box(0.7 * s, 0.17 * s, 0.03), c: 0x151515, p: [x + sideSign * 0.01, y, z], r });
  P.push({ g: box(0.17 * s, 0.7 * s, 0.03), c: 0x151515, p: [x + sideSign * 0.01, y, z], r });
}
function camo(P, rng, xs, y0, y1, z0, z1, n, cols) {
  for (let k = 0; k < n; k++) for (const x of xs) {
    const w = 0.5 + rng() * 0.9, h = 0.15 + rng() * 0.35;
    P.push({ g: box(0.02, h, w), c: cols[k % cols.length], p: [x + Math.sign(x) * 0.012, y0 + rng() * (y1 - y0), z0 + rng() * (z1 - z0)] });
  }
}
function wheels(P, xs, y, zs, r, c, w = 0.2) { for (const x of xs) for (const z of zs) P.push({ g: cylX(r, w, 14), c, p: [x, y, z] }); }

function sherman() {
  const OD = 0x4f5636, ODd = 0x3e4429, TR = 0x2b2a27, H = [], T = [];
  H.push({ g: box(1.6, 0.6, 5.5), c: ODd, p: [0, 0.72, 0] });                                       // lower hull
  for (const x of [-1.12, 1.12]) H.push({ g: box(0.5, 0.82, 5.6), c: TR, p: [x, 0.5, 0] });          // tracks
  wheels(H, [-1.38, 1.38], 0.4, [-1.95, -1.4, -0.3, 0.25, 1.35, 1.9], 0.3, 0x30332a, 0.18);           // VVSS bogie wheels
  for (const z of [-1.67, -0.02, 1.62]) for (const x of [-1.38, 1.38]) H.push({ g: box(0.16, 0.45, 0.7), c: ODd, p: [x, 0.6, z] }); // bogie housings
  wheels(H, [-1.12, 1.12], 0.78, [2.6], 0.4, 0x30332a, 0.52);                                      // drive sprockets
  wheels(H, [-1.12, 1.12], 0.55, [-2.65], 0.34, 0x30332a, 0.5);                                    // idlers
  H.push({ g: side([[-2.95, 1.0], [-2.95, 1.95], [0.75, 2.02], [2.45, 1.36], [2.95, 0.95], [2.95, 0.7], [-2.0, 0.85]], 2.58), c: OD, p: [0, 0, 0] }); // upper hull with sloped glacis
  H.push({ g: box(0.5, 0.1, 0.6), c: ODd, p: [-0.55, 2.05, 1.15] }); H.push({ g: box(0.5, 0.1, 0.6), c: ODd, p: [0.55, 2.05, 1.15] }); // driver hatches
  H.push({ g: cylZ(0.05, 0.05, 0.4, 8), c: 0x222222, p: [0.5, 1.6, 2.6] });                         // bow MG
  for (const x of [-1.3, 1.3]) { const st = star(0.32); st.rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2); H.push({ g: st, c: 0xd8d8cc, p: [x + Math.sign(x) * 0.01, 1.5, -0.6] }); }
  H.push({ g: box(0.9, 0.05, 1.2), c: ODd, p: [0, 2.0, -2.2] });                                    // engine deck grille
  // turret (pivot at its own origin), cast and rounded
  T.push({ g: new THREE.CylinderGeometry(0.86, 1.0, 0.78, 18), c: OD, p: [0, 0.39, 0], s: [1, 1, 1.18] });
  T.push({ g: new THREE.CylinderGeometry(0.9, 0.86, 0.2, 18), c: OD, p: [0, 0.83, -0.05], s: [0.95, 1, 1.1] });
  T.push({ g: box(1.05, 0.55, 0.32), c: ODd, p: [0, 0.42, 1.12] });                                // gun mantlet
  T.push({ g: cylZ(0.072, 0.065, 2.65, 12), c: ODd, p: [0, 0.42, 2.55] });                         // 75 mm gun
  T.push({ g: new THREE.CylinderGeometry(0.3, 0.32, 0.3, 14), c: ODd, p: [-0.38, 1.05, -0.25] });  // commander's cupola
  T.push({ g: cylZ(0.035, 0.035, 0.9, 6), c: 0x222222, p: [0.38, 1.25, -0.1] });                    // .50 cal on the roof
  T.push({ g: box(0.6, 0.05, 0.5), c: ODd, p: [0.35, 0.95, -0.4] });
  return { hull: H, turret: T, pivot: [0, 2.02, -0.3], muzzle: [0, 0.42, 3.9], mg: [0.3, 0.45, 1.2] };
}

function panzer4(seed = 1) {
  let s0 = seed; const rng = () => ((s0 = (s0 * 16807) % 2147483647) / 2147483647);
  const DG = 0x9c8c5c, DGd = 0x857750, TR = 0x2a2724, CAM = [0x56613e, 0x6e4e33], H = [], T = [];
  H.push({ g: side([[-2.9, 0.5], [-2.9, 1.25], [2.0, 1.25], [2.95, 0.95], [2.95, 0.55]], 1.95), c: DGd, p: [0, 0, 0] }); // lower hull, glacis
  for (const x of [-1.18, 1.18]) H.push({ g: box(0.44, 0.72, 5.9), c: TR, p: [x, 0.42, 0] });
  wheels(H, [-1.35, 1.35], 0.32, [-2.05, -1.45, -0.85, -0.25, 0.35, 0.95, 1.55, 2.1], 0.27, 0x3a3830, 0.16);
  wheels(H, [-1.18, 1.18], 0.72, [2.7], 0.36, 0x3a3830, 0.46);
  H.push({ g: box(2.75, 0.78, 4.4), c: DG, p: [0, 1.62, -0.45] });                                   // superstructure
  H.push({ g: box(2.0, 0.85, 0.25), c: DG, p: [0, 1.62, 1.85] });                                    // driver's front plate
  H.push({ g: box(0.32, 0.14, 0.06), c: 0x111111, p: [-0.5, 1.75, 1.99] });                         // vision port
  H.push({ g: cylZ(0.05, 0.05, 0.35, 8), c: 0x222222, p: [0.55, 1.55, 2.05] });                     // hull MG
  for (const x of [-1.5, 1.5]) H.push({ g: box(0.05, 1.0, 4.7), c: DG, p: [x, 1.42, -0.2] });       // Schürzen (side skirts)
  camo(H, rng, [-1.53, 1.53], 1.0, 1.85, -2.4, 2.0, 5, CAM);
  for (const x of [-1.53, 1.53]) cross(H, x + Math.sign(x) * 0.02, 1.42, -0.4, Math.sign(x), 0.9);
  H.push({ g: box(1.8, 0.06, 1.6), c: DGd, p: [0, 2.03, -2.0] });                                   // engine deck
  T.push({ g: box(1.85, 0.78, 2.15), c: DG, p: [0, 0.39, -0.15] });                                  // turret
  T.push({ g: box(1.6, 0.1, 1.9), c: DGd, p: [0, 0.82, -0.15] });                                    // roof
  for (const x of [-1.17, 1.17]) T.push({ g: box(0.05, 0.75, 2.3), c: DG, p: [x, 0.38, -0.3] });    // turret skirts
  camo(T, rng, [-1.2, 1.2], 0.1, 0.7, -1.3, 0.8, 3, CAM);
  T.push({ g: box(0.95, 0.5, 0.3), c: DGd, p: [0, 0.4, 1.05] });                                     // mantlet
  T.push({ g: cylZ(0.065, 0.055, 3.4, 12), c: DGd, p: [0, 0.4, 2.85] });                             // long 7.5 cm KwK 40
  T.push({ g: cylZ(0.1, 0.1, 0.3, 12), c: DGd, p: [0, 0.4, 4.6] });                                  // muzzle brake
  T.push({ g: new THREE.CylinderGeometry(0.33, 0.35, 0.32, 14), c: DGd, p: [0, 1.0, -0.85] });     // cupola
  return { hull: H, turret: T, pivot: [0, 2.02, 0.15], muzzle: [0, 0.4, 4.75], mg: [0.25, 0.42, 1.1] };
}

function halftrack(seed = 2) {
  let s0 = seed; const rng = () => ((s0 = (s0 * 16807) % 2147483647) / 2147483647);
  const DG = 0x9c8c5c, DGd = 0x857750, TR = 0x2a2724, H = [];
  wheels(H, [-0.88, 0.88], 0.45, [2.05], 0.45, 0x1e1d1b, 0.24);                                     // steered front wheels
  for (const x of [-0.86, 0.86]) H.push({ g: box(0.36, 0.7, 3.4), c: TR, p: [x, 0.4, -1.0] });       // rear tracks
  wheels(H, [-1.0, 1.0], 0.36, [-2.3, -1.6, -0.9, -0.2, 0.4], 0.3, 0x3a3830, 0.12);
  H.push({ g: side([[-2.8, 0.7], [-2.85, 1.72], [0.7, 1.72], [1.25, 1.52], [2.85, 1.2], [2.95, 0.78], [2.5, 0.62]], 2.02), c: DG, p: [0, 0, 0] }); // armoured body
  H.push({ g: box(1.76, 0.04, 3.3), c: 0x2a2620, p: [0, 1.735, -1.05] });                           // open troop compartment
  H.push({ g: box(0.62, 0.46, 0.04), c: DGd, p: [0, 1.98, 0.62] });                                 // MG shield
  H.push({ g: cylZ(0.03, 0.03, 0.85, 6), c: 0x1a1a1a, p: [0, 1.95, 1.0] });                          // MG42
  for (const x of [-1.02, 1.02]) cross(H, x + Math.sign(x) * 0.01, 1.25, -1.2, Math.sign(x), 0.75);
  camo(H, rng, [-1.02, 1.02], 0.9, 1.6, -2.6, 2.4, 4, [0x56613e, 0x6e4e33]);
  return { hull: H, turret: null, pivot: [0, 1.75, 0.6], muzzle: [0, 0.2, 1.4], mg: [0, 0.2, 1.4] };
}
const BUILD = { sherman, panzer4, halftrack };
const geoCache = {};
function geometry(type) {
  if (!geoCache[type]) { const M = BUILD[type](); geoCache[type] = { hull: mergeParts(M.hull), turret: M.turret ? mergeParts(M.turret) : null, M }; }
  return geoCache[type];
}

// ---------- the vehicle ----------
let MAT = null, BURNT = null;
export class Vehicle {
  constructor(battle, type, x, z, yaw = 0) {
    const T = VTYPES[type];
    this.b = battle; this.type = type; this.T = T; this.team = T.team;
    this.name = T.label; this.w = { name: { sherman: '75 mm M3 gun', panzer4: '7.5 cm KwK 40', halftrack: 'MG42' }[type] }; this.kills = 0; this.isVehicle = true;
    this.pos = new THREE.Vector3(x, battle.world.H(x, z), z);
    this.yaw = yaw; this.speed = 0; this.hp = T.hp; this.alive = true;
    this.turretYaw = 0; this.reload = 2 + Math.random() * 3; this.mgCd = 0; this.burst = 0;
    this.thinkT = Math.random() * 0.5; this.target = null; this.path = null; this.goal = null;
    this.lastPos = this.pos.clone(); this.stuckT = 0; this.reverseT = 0;
    MAT = MAT || new THREE.MeshLambertMaterial({ vertexColors: true });
    BURNT = BURNT || new THREE.MeshLambertMaterial({ color: 0x24211e });
    const G = geometry(type);
    this.mesh = new THREE.Group();
    this.hullMesh = new THREE.Mesh(G.hull, MAT); this.hullMesh.castShadow = true; this.hullMesh.receiveShadow = true;
    this.mesh.add(this.hullMesh);
    this.turret = new THREE.Group(); this.turret.position.set(...G.M.pivot); this.mesh.add(this.turret);
    if (G.turret) { this.turretMesh = new THREE.Mesh(G.turret, MAT); this.turretMesh.castShadow = true; this.turret.add(this.turretMesh); }
    this.muzzleLocal = new THREE.Vector3(...G.M.muzzle); this.mgLocal = new THREE.Vector3(...G.M.mg);
    battle.scene.add(this.mesh);
    // collision: three boxes along the hull plus the turret, re-filed as the vehicle moves
    this.parts = [0, 1, 2, 3].map(() => ({ type: 'box', x0: 0, x1: 0, z0: 0, z1: 0, y0: 0, y1: 0, vehicle: this }));
    this.obs = battle.world.addDynamic(Object.assign({ type: 'house', parts: this.parts, vehicle: this }, this._bounds()));
    this._sync();
  }
  _bounds() {
    const T = this.T, f = [Math.sin(this.yaw), Math.cos(this.yaw)], r = [f[1], -f[0]], L = T.len, W = T.wid, y = this.pos.y;
    let X0 = Infinity, X1 = -Infinity, Z0 = Infinity, Z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const t = (k - 1) * L / 3, cx = this.pos.x + f[0] * t, cz = this.pos.z + f[1] * t;
      const hx = Math.abs(f[0]) * L / 6 + Math.abs(r[0]) * W / 2, hz = Math.abs(f[1]) * L / 6 + Math.abs(r[1]) * W / 2;
      const p = this.parts[k];
      p.x0 = cx - hx; p.x1 = cx + hx; p.z0 = cz - hz; p.z1 = cz + hz; p.y0 = y - 0.3; p.y1 = y + T.hullH;
      X0 = Math.min(X0, p.x0); X1 = Math.max(X1, p.x1); Z0 = Math.min(Z0, p.z0); Z1 = Math.max(Z1, p.z1);
    }
    const tp = this.parts[3], tw = this.type === 'halftrack' ? 0.4 : 0.95, tc = this.turretWorld();
    tp.x0 = tc.x - tw; tp.x1 = tc.x + tw; tp.z0 = tc.z - tw; tp.z1 = tc.z + tw; tp.y0 = y + T.hullH - 0.05; tp.y1 = y + T.hullH + (this.type === 'halftrack' ? 0.5 : 0.85);
    return { x0: X0, x1: X1, z0: Z0, z1: Z1, y0: y - 0.3, y1: tp.y1 };
  }
  turretWorld() { const p = this.mesh ? this.turret.position : { x: 0, z: 0 }; const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return { x: this.pos.x + p.x * c + p.z * s, z: this.pos.z - p.x * s + p.z * c }; }
  _sync() {
    Object.assign(this.obs, this._bounds());
    this.b.world.moveDynamic(this.obs);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(-(this.pitch || 0), this.yaw, this.roll || 0, 'YXZ');
    this.turret.rotation.y = this.turretYaw;
  }
  // world position of a point given in turret coordinates
  _turretPoint(local, out = new THREE.Vector3()) { return this.turret.localToWorld(out.copy(local)); }

  // ---------- damage ----------
  // dmg: the raw punch of the weapon; the armour facing `from` decides how much gets through
  hit(dmg, from, by) {
    if (!this.alive) return;
    let mult = 1;
    if (from) {
      const a = Math.abs(angleDiff(this.yaw, Math.atan2(from.x - this.pos.x, from.z - this.pos.z)));
      mult = a < 0.8 ? this.T.armor[0] : a > 2.3 ? this.T.armor[2] : this.T.armor[1];
    }
    this.hp -= dmg * mult; this.lastMult = mult;
    this.lastHitBy = by || this.lastHitBy;
    // troops in a half-track bail out once it's being hit hard
    if (this.riders && !this.unloaded && this.hp < this.T.hp * 0.7 && this.b.unloadVehicle) this.b.unloadVehicle(this, this.hp > 0 ? 1 : 0.5);
    if (this.hp <= 0) this.destroy(by);
    else if (by && by.team && by.team !== this.team && !this.target) this.threatFrom = by;
    return mult;
  }
  destroy(by) {
    if (!this.alive) return;
    this.alive = false; this.speed = 0;
    this.hullMesh.material = BURNT; if (this.turretMesh) this.turretMesh.material = BURNT;
    this.turret.rotation.z = (Math.random() - 0.5) * 0.25; this.turret.position.y += 0.08;
    const b = this.b, y = this.pos.y + 1.5;
    setTimeout(() => b.running && b.explode(this.pos.x, y, this.pos.z, 6, 110, by || null, true), 150);
    if (b.fires) b.fires.push({ x: this.pos.x, y: this.pos.y + 1.8, z: this.pos.z, t: 300, r: 1.4, big: true });
    if (b.onVehicleDestroyed) b.onVehicleDestroyed(this, by);
  }

  // ---------- AI ----------
  setGoal(x, z, r = 15) { this.goal = { x, z, r }; this.path = null; this.pathT = -99; }
  update(dt) {
    if (!this.alive) return;
    const b = this.b, W = b.world, T = this.T;
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 0.6; this._pickTarget(); }
    // ---- driving ----
    let want = 0, steer = 0;
    if (this.reverseT > 0) { this.reverseT -= dt; want = -2.2; steer = this.revDir; }
    else if (this.goal && !this.holdPos) {
      const gd = Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z);
      if (gd > this.goal.r) {
        if (!this.path || b.time - this.pathT > 12) { this.path = W.findPath(this.pos.x, this.pos.z, this.goal.x, this.goal.z, 12000); this.pathT = b.time; }
        let wp = this.path && this.path.length ? this.path[0] : this.goal;
        while (this.path && this.path.length > 1 && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 5) { this.path.shift(); wp = this.path[0]; }
        const d = angleDiff(this.yaw, Math.atan2(wp.x - this.pos.x, wp.z - this.pos.z));
        steer = clamp(d * 2, -1, 1);
        want = T.speed * clamp(1 - Math.abs(d) / 1.4, 0.15, 1) * (this.maxSpeed ? Math.min(1, this.maxSpeed / T.speed) : 1);
        if (this.target && this.T.gun && this.reload < 1.5) want *= 0.25; // slow to fire
      } else if (this.onArrive) { const f = this.onArrive; this.onArrive = null; f(this); }
    }
    this.yaw += steer * T.turn * dt * (this.speed < 0 ? -0.6 : 1);
    this.speed += clamp(want - this.speed, -3 * dt, 1.6 * dt);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.pos.x += fx * this.speed * dt; this.pos.z += fz * this.speed * dt;
    const p = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    W.collide(p, T.wid * 0.5, 2.0, this.obs);
    this.pos.x = p.x; this.pos.z = p.z;
    // follow the ground: height, pitch and roll from the terrain under the hull
    const L = T.len * 0.42, Wd = T.wid * 0.42;
    const hF = W.H(this.pos.x + fx * L, this.pos.z + fz * L), hB = W.H(this.pos.x - fx * L, this.pos.z - fz * L);
    const hR = W.H(this.pos.x + fz * Wd, this.pos.z - fx * Wd), hL = W.H(this.pos.x - fz * Wd, this.pos.z + fx * Wd);
    this.pos.y = Math.max((hF + hB + hR + hL) / 4, W.H(this.pos.x, this.pos.z) - 0.1);
    this.pitch = Math.atan2(hF - hB, 2 * L); this.roll = Math.atan2(hL - hR, 2 * Wd);
    // stuck: back off and try another way
    this.stuckT += dt;
    if (this.stuckT > 2.5) {
      if (want > 1.5 && Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z) < 1.0 && this.reverseT <= 0) { this.reverseT = 1.6; this.revDir = Math.random() < 0.5 ? -1 : 1; this.path = null; }
      this.stuckT = 0; this.lastPos.copy(this.pos);
    }
    // ---- turret and guns ----
    const tg = this.target && this.target.alive ? this.target : null;
    if (tg) {
      const tc = this.turretWorld();
      const want = angleDiff(this.yaw, Math.atan2(tg.pos.x - tc.x, tg.pos.z - tc.z));
      const err = angleDiff(this.turretYaw, want);
      this.turretYaw += clamp(err, -0.75 * dt, 0.75 * dt);
      this.aimErr = Math.abs(err);
    } else this.turretYaw += clamp(-this.turretYaw, -0.4 * dt, 0.4 * dt) * (this.speed > 1 ? 1 : 0);
    this.reload -= dt; this.mgCd -= dt;
    if (tg && T.gun && this.reload <= 0 && this.aimErr < 0.04 && this.targetVis) this._fireGun(tg);
    const mgT = this.mgTarget && this.mgTarget.alive ? this.mgTarget : null;
    if (mgT && this.mgCd <= 0) this._fireMG(mgT);
    this._sync();
  }
  _eye() { return { x: this.pos.x, y: this.pos.y + this.T.hullH + 0.6, z: this.pos.z }; }
  // can the crew see `t` (a soldier or a vehicle)?
  _sees(t) {
    const e = this._eye(), ty = t.isVehicle ? t.pos.y + 1.4 : t.pos.y + (t.crouch ? 0.9 : 1.3);
    const dx = t.pos.x - e.x, dy = ty - e.y, dz = t.pos.z - e.z, L = Math.hypot(dx, dy, dz);
    const hitT = this.b.world.raycast(e.x, e.y, e.z, dx / L, dy / L, dz / L, L - 0.3, false, this.obs);
    if (hitT === Infinity) return true;
    const lh = this.b.world.lastHit;
    return !!(t.isVehicle && lh && lh.vehicle === t);
  }
  _pickTarget() {
    const b = this.b, enemy = this.team === 'axis' ? 'allies' : 'axis';
    let best = null, bs = -Infinity, mg = null, md = Infinity;
    if (this.T.gun) for (const v of b.armor || []) {
      if (!v.alive || v.team !== enemy) continue;
      const d = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z);
      if (d > 600 || !this._sees(v)) continue;
      const s = 1000 - d;
      if (s > bs) { bs = s; best = v; }
    }
    const inf = [];
    for (const c of b.combatants) {
      if (!c.alive || c.team !== enemy || c.hidden || c.carrier || c.role === 'captive') continue;
      const d = Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z);
      if (d > 320) continue;
      inf.push([c, d]);
    }
    inf.sort((a, c) => a[1] - c[1]);
    for (const [c, d] of inf.slice(0, 24)) {
      if (!this._sees(c)) continue;
      if (d < this.T.mgRange && d < md) { md = d; mg = c; }
      if (!best && this.T.gun && d > 25) {
        // HE where it will do most: the soldier with the most comrades around him
        const n = inf.filter(([o]) => Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z) < 7).length;
        if (n * 100 - d * 0.2 > bs) { bs = n * 100 - d * 0.2; best = c; }
      }
    }
    if (!best && this.threatFrom && this.threatFrom.alive && this.T.gun) best = this.threatFrom;
    this.target = best; this.targetVis = !!best; this.mgTarget = mg;
  }
  _fireGun(tg) {
    const b = this.b, W = b.world;
    this.reload = this.T.reload * (0.85 + Math.random() * 0.3);
    this.firedT = b.time;
    const m = this._turretPoint(this.muzzleLocal);
    const d = Math.hypot(tg.pos.x - m.x, tg.pos.z - m.z);
    const err = 0.004 + d * 0.00004;
    const ty = tg.isVehicle ? tg.pos.y + 1.2 : tg.pos.y + 0.6;
    let dx = tg.pos.x - m.x, dy = ty - m.y, dz = tg.pos.z - m.z; const L = Math.hypot(dx, dy, dz);
    dx = dx / L + (Math.random() - 0.5) * err * 2; dy = dy / L + (Math.random() - 0.5) * err; dz = dz / L + (Math.random() - 0.5) * err * 2;
    const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
    const hitT = W.raycast(m.x, m.y, m.z, dx, dy, dz, L + 40, false, this.obs);
    const t = hitT === Infinity ? L + 40 : hitT, lh = W.lastHit;
    const ex = m.x + dx * t, ey = m.y + dy * t, ez = m.z + dz * t;
    b.effects.muzzle(m.x, m.y, m.z, true);
    for (let i = 0; i < 8; i++) b.effects.smoke.spawn(m.x, m.y, m.z, dx * 4 + (Math.random() - 0.5) * 2, 0.6 + Math.random(), dz * 4 + (Math.random() - 0.5) * 2, 1.6, 1.4, 0.72, 0.7, 0.66, 0.55, -0.2, 1.6, 1);
    b.effects.tracer(m.x, m.y, m.z, ex, ey, ez);
    const cam = b.camera.position; audio.explosion(Math.hypot(m.x - cam.x, m.z - cam.z) * 0.6 + 6, 0, false);
    if (tg.isVehicle && lh && lh.vehicle) {
      // armour-piercing round on a vehicle
      this._lastWeapon = this.w.name;
      lh.vehicle.hit(this.T.ap * (0.85 + Math.random() * 0.3), this.pos, this);
      b.effects.impact(ex, ey, ez, 'stone'); b.effects.muzzle(ex, ey, ez, true);
    } else {
      this._lastWeapon = this.w.name;
      b.explode(ex, ey, ez, 5, this.T.he, this, false);
    }
  }
  _fireMG(tg) {
    const b = this.b, W = b.world;
    if (this.burst <= 0) this.burst = 5 + Math.floor(Math.random() * 8);
    this.burst--; this.mgCd = this.burst > 0 ? 0.075 : 0.9 + Math.random() * 1.2;
    const m = this.turretMesh ? this._turretPoint(this.mgLocal) : this.mesh.localToWorld(new THREE.Vector3(0, this.T.hullH + 0.25, 1.0));
    const d = Math.hypot(tg.pos.x - m.x, tg.pos.z - m.z);
    let p = 0.2 / (1 + (d / 90) ** 2) * (tg.crouch ? 0.6 : 1) * (tg.prone ? 0.5 : 1);
    p *= tg.isPlayer ? b.diff.dmgToPlayer : 0.45;
    const hit = Math.random() < p;
    const ty = tg.pos.y + (tg.crouch ? 0.8 : 1.15);
    let tx = tg.pos.x, tz = tg.pos.z, ay = ty;
    if (!hit) { const k = 0.6 + Math.random() * 2; const a = Math.random() * 6.28; tx += Math.cos(a) * k; tz += Math.sin(a) * k * 0.5; ay += (Math.random() - 0.3) * k; }
    const dx = tx - m.x, dy = ay - m.y, dz = tz - m.z, L = Math.hypot(dx, dy, dz);
    const wt = W.raycast(m.x, m.y, m.z, dx / L, dy / L, dz / L, hit ? L - 0.3 : L + 30, false, this.obs);
    const end = wt !== Infinity ? wt : hit ? L : L + 30;
    const ex = m.x + dx / L * end, ey = m.y + dy / L * end, ez = m.z + dz / L * end;
    if (this.burst % 2 === 0) b.effects.tracer(m.x, m.y, m.z, ex, ey, ez);
    b.sound('lmg', this.pos);
    if (wt !== Infinity) b.effects.impact(ex, ey, ez, W.lastHit === 'terrain' ? 'dirt' : 'stone');
    else if (hit) { this._lastWeapon = this.type === 'sherman' ? '.30 cal MG' : 'MG34'; b.effects.blood(tx, ty, tz); tg.damage(28, this, this.pos); }
    else if (tg.suppress !== undefined) tg.suppress = Math.min(1, tg.suppress + 0.2);
    if (b.bulletNear) b.bulletNear(m.x, m.y, m.z, dx / L, dy / L, dz / L, end, this);
  }
}
