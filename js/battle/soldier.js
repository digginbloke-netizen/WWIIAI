// Soldier models + bot AI.
import * as THREE from 'three';
import { WEAPONS } from './weapons.js';
import { clamp, angleDiff, pick } from '../util.js';
import { soldierGeometry } from './models.js';
import { photo } from './textures.js';

const NAMES = {
  allies: ['Miller', 'Johnson', 'Davis', 'Walsh', 'Kowalski', 'Russo', 'Baker', 'Carter', 'Hughes', 'Brennan', 'Ortiz', 'Fisher', 'Price', 'Doyle', 'Morgan', 'Hayes', 'Lindqvist', 'Novak', 'Reed', 'Tucker', 'Sullivan', 'Parker', 'Grant', 'Hale', 'Foster', 'Webb', 'Kane', 'Murphy', 'Ward', 'Ellis'],
  axis: ['Bauer', 'Fischer', 'Weber', 'Wagner', 'Becker', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Neumann', 'Schwarz', 'Braun', 'Zimmer', 'Krüger', 'Hartmann', 'Lange', 'Werner', 'Krause', 'Vogel', 'Jäger', 'Roth', 'Lorenz', 'Kuhn', 'Brandt', 'Graf', 'Seidel', 'Haas', 'Dietrich', 'Sommer'],
};
const RANKS = { allies: ['Pvt.', 'Pvt.', 'Pfc.', 'Cpl.', 'Sgt.'], axis: ['Schtz.', 'Schtz.', 'Gefr.', 'Uffz.', 'Fw.'] };
export function soldierName(team) { return `${pick(RANKS[team])} ${pick(NAMES[team])}`; }

// ---------- shared model assets ----------
let ASSETS = null;
function assets() {
  if (ASSETS) return ASSETS;
  ASSETS = {
    marker: new THREE.MeshBasicMaterial({ color: 0x66bbff, transparent: true, opacity: 0.85, depthTest: false }),
    markerGeo: (() => { const g = new THREE.ConeGeometry(0.07, 0.14, 4); g.rotateX(Math.PI); return g; })(),
  };
  return ASSETS;
}

let SOLDIER_MAT = null;
export function buildSoldierModel(team, cls, variant = 0) {
  if (!SOLDIER_MAT) SOLDIER_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, map: photo('fabric', 'diff', { gray: 0.92, contrast: 0.7 }) });
  const G = soldierGeometry(team, cls, variant);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hipY = 0.92;
  const mk = (g, parent, x, y, z) => { const m = new THREE.Mesh(g, SOLDIER_MAT); m.position.set(x, y, z); parent.add(m); return m; };
  const legL = mk(G.thigh, body, -0.1, hipY, 0), legR = mk(G.thigh, body, 0.1, hipY, 0);
  const shinL = mk(G.shin, legL, 0, -0.43, 0), shinR = mk(G.shin, legR, 0, -0.43, 0);
  const upper = mk(G.upper, body, 0, hipY, 0);
  upper.castShadow = true; legL.castShadow = true; legR.castShadow = true;
  const arms = mk(G.arms, upper, 0, 0.47, 0);
  const head = new THREE.Object3D();
  root.userData = { body, legL, legR, shinL, shinR, upper, head, arms };
  return root;
}

export function friendMarker() {
  const A = assets();
  const m = new THREE.Mesh(A.markerGeo, A.marker);
  m.renderOrder = 10;
  return m;
}

// ---------- AABB ray test for hit detection ----------
export function rayAABB(o, d, min, max) {
  let tmin = -Infinity, tmax = Infinity;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < min[k] || o[k] > max[k]) return -1; continue; }
    let t1 = (min[k] - o[k]) / d[k], t2 = (max[k] - o[k]) / d[k];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmax < 0 ? -1 : Math.max(0, tmin);
}

// ---------- Bot ----------
export class Bot {
  constructor(battle, team, cls) {
    this.b = battle;
    this.team = team; this.cls = cls;
    this.isPlayer = false;
    this.name = soldierName(team);
    this.w = WEAPONS[team][cls];
    // anti-tank soldiers carry their rifle for infantry and the launcher (slung on the back) for armour
    if (this.w.rocket) { this.launcher = this.w; this.w = WEAPONS[team].rifleman; }
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.model = buildSoldierModel(team, cls, Math.floor(Math.random() * 3));
    this.parts = this.model.userData;
    battle.scene.add(this.model);
    if (team === battle.playerTeam) { this.marker = friendMarker(); this.model.add(this.marker); this.marker.position.y = 2.1; }
    this.alive = false;
    this.kills = 0; this.deaths = 0;
    this.skill = 0.75 + Math.random() * 0.5;
  }

  spawn(x, z, squad) {
    this.pos.set(x, 0, z);
    this.pos.y = this.b.world.groundAt(x, z, this.b.world.H(x, z) + 1.2); // ground floor, never a roof
    this.health = 100; this.alive = true;
    this.mag = this.w.mag; this.ammo = this.w.reserve;
    this.grenades = Math.random() < 0.35 ? 1 : 0;
    this.squad = squad;
    this.role = squad.role || 'front';
    this.alert = !(this.role === 'guard' || this.role === 'patrol' || this.role === 'captive');
    this.unarmed = this.role === 'captive';
    this.suspicion = 0;
    this.state = 'advance';
    this.target = null; this.lastSeen = null; this.lastSeenT = -99;
    this.think = Math.random() * 0.3;
    this.fireCd = 0; this.burst = 0; this.reloadT = 0;
    this.aimT = 0; this.suppress = 0; this.crouch = false; this.reactDelay = 0.6; this.visible = false;
    this.cover = null; this.holdPt = null; this.holdT = 0;
    this.stuckT = 0; this.lastPos = this.pos.clone(); this.sidestep = 0; this.sideDir = 1;
    this.lastHurt = -99; this.threat = null;
    this.deadT = 0; this.walkPhase = Math.random() * 6;
    this.grenadeCd = 15 + Math.random() * 25;
    this.strafeT = 0; this.strafeDir = 1; this.boundT = Math.random() * 3; this.bounding = true; this.push = false;
    this.model.visible = true;
    this.model.rotation.set(0, 0, 0);
    this.parts.body.position.set(0, 0, 0); this.parts.body.rotation.set(0, 0, 0);
    for (const k of ['upper', 'arms', 'legL', 'legR', 'shinL', 'shinR']) this.parts[k].rotation.set(0, 0, 0);
    this.recoil = 0; this.flinch = 0; this.throwT = 0; this.prone = false; this.bigHit = null; this._animYaw = undefined;
    this.yaw = this.team === this.b.attTeam ? Math.PI : 0;
    if (this.marker) this.marker.visible = true;
  }

  get moving() { return this.vel.lengthSq() > 0.5; }
  eyeY() { return this.pos.y + (this.prone ? 0.42 : this.crouch ? 1.15 : 1.62); }
  // returns {t, head} or null
  rayHit(o, d) {
    const top = this.prone ? 0.5 : this.crouch ? 1.38 : 1.82;
    const t = rayAABB(o, d, { x: this.pos.x - 0.3, y: this.pos.y, z: this.pos.z - 0.3 }, { x: this.pos.x + 0.3, y: this.pos.y + top, z: this.pos.z + 0.3 });
    if (t < 0) return null;
    const hy = o.y + d.y * t;
    return { t, head: hy > this.pos.y + top - 0.3 };
  }

  damage(dmg, attacker, fromPos) {
    if (!this.alive) return;
    // behind the concrete of a bunker slit, little more than a helmet shows
    if (this.garrison && this.holdReached && this.holdPt && this.holdPt.stand && dmg < 200) dmg *= 0.4;
    else if (this.garrison && this.squadRef && this.squadRef.fixed && dmg < 200) dmg *= 0.6; // behind the sandbags of a gun pit
    this.health -= dmg;
    this.lastHurt = this.b.time;
    this.flinch = 1; this.flinchDir = Math.random() < 0.5 ? -1 : 1;
    if (dmg >= 70 && fromPos) this.bigHit = { x: fromPos.x, z: fromPos.z };
    if (this.health > 0 && Math.random() < 0.4 && this.b.chatter) this.b.chatter.say(this, 'hit');
    this.suppress = Math.min(1, this.suppress + 0.5);
    if (!this.alert) { this.alert = true; if (this.b.raiseAlarm) this.b.raiseAlarm(this, fromPos || this.pos); }
    if (attacker && attacker.alive) {
      this.threat = attacker;
      if (!this.target || !this.target.alive) { this.lastSeen = attacker.pos.clone(); this.lastSeenT = this.b.time; }
    }
    if (this.health <= 0) this.b.onKill(this, attacker);
  }

  die() {
    this.alive = false; this.deadT = 0; this.deaths++;
    if (this.cover) { this.cover.occ = null; this.cover = null; }
    if (this.marker) this.marker.visible = false;
    this.fallDir = Math.random() < 0.5 ? 1 : -1;
    this.deathKind = this.bigHit && Math.hypot(this.bigHit.x - this.pos.x, this.bigHit.z - this.pos.z) > 0.5 ? 'blast' : pick(['back', 'fwd', 'crumple', 'crumple', 'side']);
    this.prone = false;
  }

  // death: knees buckle, the body topples, the rifle drops
  _animateDeath() {
    const P = this.parts, t = this.deadT, c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
    let rx = 0, rz = 0, y = 0, th = 0, sh = 0, up = 0;
    if (this.deathKind === 'crumple') {
      const k1 = c01(t / 0.35), k2 = c01((t - 0.3) / 0.5), f = k2 * k2;
      th = -1.1 * k1 * (1 - k2) - 0.2 * k2; sh = 2.0 * k1 * (1 - k2) + 0.3 * k2;
      y = -0.38 * k1 * (1 - f) - 0.05 * f; rx = 1.42 * f; up = 0.45 * k1 * (1 - k2);
    } else if (this.deathKind === 'blast') {
      const k = c01(t / 0.38), f = 1 - (1 - k) * (1 - k);
      const ax = this.pos.x - this.bigHit.x, az = this.pos.z - this.bigHit.z, L = Math.hypot(ax, az) || 1;
      const c = Math.cos(this.yaw), s2 = Math.sin(this.yaw), lx = (ax * c - az * s2) / L, lz = (ax * s2 + az * c) / L;
      rx = lz * 1.48 * f; rz = -lx * 1.48 * f; th = -0.4 * f; sh = 0.6 * f; y = -0.05 * f;
    } else {
      const k = c01(t / 0.6), f = k * k;
      if (this.deathKind === 'fwd') { rx = 1.44 * f; th = -0.15 * k; sh = 0.25 * k; }
      else if (this.deathKind === 'back') { rx = -1.46 * f; th = -0.5 * k * (1 - f) - 0.1; sh = 0.9 * k * (1 - f) + 0.15; }
      else { rz = this.fallDir * 1.46 * f; up = 0.3 * k; th = -0.2 * k; sh = 0.35 * k; }
      y = -0.05 * f;
    }
    P.body.rotation.x = rx; P.body.rotation.z = rz; P.body.position.y = y;
    P.legL.rotation.x = th; P.legR.rotation.x = th * 0.6 - 0.1 * c01(t / 0.6); P.shinL.rotation.x = sh; P.shinR.rotation.x = sh * 0.8;
    P.upper.rotation.x = up; P.upper.rotation.y = (this.deathKind === 'side' ? 0.4 : 0) * c01(t / 0.6);
    P.arms.rotation.x += (1.25 - P.arms.rotation.x) * Math.min(1, 0.016 * 9 + t * 0.2);
    P.arms.rotation.z += (this.fallDir * 0.3 - P.arms.rotation.z) * 0.1;
  }

  // --------- AI ---------
  // One frame of a soldier: think now and then, pick where to go, move there, face and fight.
  update(dt) {
    if (!this.alive) { this._updateDead(dt); return; }
    if (this.carrier) { this._ride(dt); return; }
    this._tick(dt);
    const tgt = this.target && this.target.alive ? this.target : null;
    const plan = this._moveGoal(dt, tgt);
    const [mx, mz, speed] = this._steer(dt, plan.goal, plan.speed);
    this._move(dt, plan.goal, speed, mx, mz);
    const faceYaw = this._face(dt, tgt);
    this._fight(dt, tgt, faceYaw);
    this._animate(dt);
  }

  _updateDead(dt) {
    this.deadT += dt;
    if (this.deadT < 1.5) this._animateDeath();
    if (this.deadT > 20) this.model.visible = false;
  }

  // riding a landing craft: crouched in place until the ramp drops
  _ride(dt) {
    const p = this.carrier.seat(this);
    this.pos.set(p.x, p.y, p.z); this.vel.set(0, 0, 0);
    this.crouch = this.carrier.duck; this.prone = false; this.state = 'idle';
    this.yaw += angleDiff(this.yaw, this.carrier.yaw) * Math.min(1, dt * 4);
    this._animate(dt);
  }

  // timers, and a few times a second: look around and decide what to do
  _tick(dt) {
    const b = this.b;
    this.suppress = Math.max(0, this.suppress - dt * 0.35);
    this.fireCd -= dt; this.grenadeCd -= dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.mag = this._pendingMag || this.w.mag; }
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.25 + Math.random() * 0.2; this._perceive(); this._decide();
      if (this.suppress > 0.85 && this.alert && Math.random() < 0.08 && b.chatter) b.chatter.say(this, 'pinned');
    }
  }

  // Where to move this frame and how fast, from the current state (engage, retreat, search, hold,
  // advance). goal is a point {x, z}, a nav target {flag: index}, or null to stay put.
  _moveGoal(dt, tgt) {
    let goal = null; let speed = 3.7;
    if (this.state === 'engage' && tgt && this.garrison) {
      // holding a house: fight from the window
      if (!this.holdReached) { goal = this.holdPt; speed = 3.0; }
    } else if (this.state === 'engage' && tgt) {
      const d = this.pos.distanceTo(tgt.pos);
      const ideal = this.cls === 'assault' ? 14 : this.cls === 'support' ? 45 : 35;
      if (this.cover && !this.coverReached) goal = this.cover;
      else if (this.push && this.suppress < 0.65) { goal = { flag: this.squad.obj }; speed = 3.3; }
      else if (d > ideal * 1.6 && this.suppress < 0.5) goal = { x: tgt.pos.x, z: tgt.pos.z, direct: d < 25 };
      else {
        // strafe while fighting if not in cover
        if (!this.coverReached && !this.crouch) {
          this.strafeT -= dt;
          if (this.strafeT <= 0) { this.strafeT = 0.8 + Math.random() * 1.5; this.strafeDir = Math.random() < 0.5 ? -1 : 1; if (Math.random() < 0.4) this.strafeDir = 0; }
          if (this.strafeDir) {
            const ang = Math.atan2(tgt.pos.x - this.pos.x, tgt.pos.z - this.pos.z) + this.strafeDir * Math.PI / 2;
            goal = { x: this.pos.x + Math.sin(ang) * 3, z: this.pos.z + Math.cos(ang) * 3, direct: true };
            speed = 2.2;
          }
        }
      }
      if (this.cover && !this.coverReached) speed = 4.6;
    } else if (this.state === 'retreat' && this.cover) {
      goal = this.cover; speed = 4.8;
    } else if (this.state === 'search' && this.lastSeen) {
      goal = { x: this.lastSeen.x, z: this.lastSeen.z, direct: false }; speed = 3.2;
    } else if (this.state === 'hold' && this.holdPt) {
      goal = this.holdPt; speed = Math.hypot(this.holdPt.x - this.pos.x, this.holdPt.z - this.pos.z) > 30 ? 4.0 : 3.2;
    } else if (this.state === 'advance') {
      goal = this.navGoal || { flag: this.squad.obj };
      speed = this.navSpeed || 4.2;
    }

    return { goal, speed };
  }

  // A unit direction toward the goal: into and out of buildings, along flow fields or planned paths,
  // sidestepping when stuck, and keeping a little space from everyone nearby. Returns [mx, mz, speed]
  // (doors and stairs are taken more slowly).
  _steer(dt, goal, speed) {
    const b = this.b, W = b.world;
    let mx = 0, mz = 0;
    if (goal) {
      let tx = null, tz = null;
      const hg = W.buildings.length ? this._houseStep(goal) : goal;
      if (hg !== goal) {
        // door, stairs or landing on the way into / out of a building
        const L = Math.hypot(hg.x - this.pos.x, hg.z - this.pos.z);
        if (hg.direct) { if (L > 0.1) { tx = hg.x; tz = hg.z; } }
        else {
          if (this._lwGoal !== hg || b.time - this._lwT > 0.4) { this._lwGoal = hg; this._lwT = b.time; this._lwOk = L < 40 && W.lineWalk(this.pos.x, this.pos.z, hg.x, hg.z, 1.0); }
          const wp = this._lwOk ? hg : this._followPath(hg);
          tx = wp.x; tz = wp.z;
        }
        if (speed > 3.4 && hg.direct) speed = 3.4;
      } else if (goal.flag !== undefined) {
        if (this._detourUntil > b.time) {
          // stuck earlier: follow an explicit A* route toward the objective for a while
          const t = W.targets[goal.flag];
          const wp = this._followPath(t);
          tx = wp.x; tz = wp.z;
        } else {
          // flow field with look-ahead, refreshed a few times a second
          if (!this._ft || this._ftFlag !== goal.flag || b.time - this._ftT > 0.35 || Math.hypot(this._ft.x - this.pos.x, this._ft.z - this.pos.z) < 1.2) {
            this._ft = W.flowTarget(this.pos.x, this.pos.z, goal.flag); this._ftFlag = goal.flag; this._ftT = b.time;
          }
          tx = this._ft.x; tz = this._ft.z;
        }
      } else {
        const L = Math.hypot(goal.x - this.pos.x, goal.z - this.pos.z);
        if (L <= (goal.bld !== undefined ? 0.35 : 0.9)) {
          if (goal === this.cover) this.coverReached = true;
          else if (goal === this.holdPt) this.holdReached = true;
        } else if (this._hsDirect || (goal.direct && L < 8)) { tx = goal.x; tz = goal.z; }
        else {
          // straight line if clear (checked a few times a second), otherwise a planned path
          if (this._lwGoal !== goal || b.time - this._lwT > 0.4) { this._lwGoal = goal; this._lwT = b.time; this._lwOk = L < 40 && W.lineWalk(this.pos.x, this.pos.z, goal.x, goal.z, 1.0); }
          const wp = this._lwOk ? goal : this._followPath(goal);
          tx = wp.x; tz = wp.z;
        }
      }
      if (tx !== null) {
        const dx = tx - this.pos.x, dz = tz - this.pos.z, L = Math.hypot(dx, dz);
        if (L > 0.05) { [mx, mz] = W.steer(this.pos.x, this.pos.z, dx / L, dz / L); }
      }
    }
    // stuck handling
    if (this.sidestep > 0) {
      this.sidestep -= dt;
      const s = this.sideDir;
      const nx = -mz * s, nz = mx * s;
      mx = mx * 0.3 + nx; mz = mz * 0.3 + nz;
      const L = Math.hypot(mx, mz) || 1; mx /= L; mz /= L;
    }
    // keep a little space from everyone nearby, not just squadmates
    let sx = 0, sz = 0;
    for (const o of b.bots) {
      if (o === this || !o.alive) continue;
      const dx = this.pos.x - o.pos.x; if (dx > 1.6 || dx < -1.6) continue;
      const dz = this.pos.z - o.pos.z; if (dz > 1.6 || dz < -1.6) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < 2.4 && d2 > 1e-4) { sx += dx / d2; sz += dz / d2; }
    }
    if (mx || mz) { mx += sx * 0.35; mz += sz * 0.35; const L = Math.hypot(mx, mz) || 1; mx /= L; mz /= L; }

    return [mx, mz, speed];
  }

  // Posture (crouch, prone under shellfire), speed, the actual movement, and stuck detection.
  _move(dt, goal, speed, mx, mz) {
    const b = this.b;
    const wantCrouch = (this.role === 'follow' && this.state !== 'engage' && this.b.player.crouch) || (this.state === 'engage' && (this.coverReached ? (this.cover && this.cover.low) : !goal) && this.suppress > 0.2) || (this.state === 'hold' && this.holdReached) || (this.state === 'engage' && !goal && this.cls === 'support');
    this.crouch = wantCrouch && !(this.holdPt && this.holdPt.stand && this.holdReached && this.garrison);
    // under shellfire: hit the dirt for a few seconds, then move on crouched
    const ducking = this.duckUntil - b.time > 2.5 && this.state !== 'engage';
    // the Rangers get down and crawl when their leader does, so they don't give the squad away
    const crawl = this.role === 'follow' && this.state !== 'engage' && b.player.alive && b.player.prone;
    this.prone = ducking || crawl;
    if (ducking) speed = 0;
    else if (crawl) { this.crouch = false; speed = Math.min(speed, 1.25); }
    else if (this.duckUntil > b.time && this.state !== 'engage') { this.crouch = true; speed *= 0.6; }
    if (this.crouch) speed *= 0.55;
    if (this.suppress > 0.6) speed *= 0.8;
    if (b.world.water && b.world.H(this.pos.x, this.pos.z) < -0.3) speed *= 0.6;
    const ax = mx * speed, az = mz * speed;
    const k = Math.min(1, dt * 8);
    this.vel.x += (ax - this.vel.x) * k; this.vel.z += (az - this.vel.z) * k;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    b.world.collide(this.pos, 0.35);
    const gy = b.world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    this.pos.y += (gy - this.pos.y) * Math.min(1, dt * 12);

    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 1.2) {
      const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z);
      if ((mx || mz) && moved < 0.6 * speed / 3.7) {
        // stuck: throw away the route and plan a fresh one; nudge sideways if it keeps happening
        this.stuckN = (this.stuckN || 0) + 1;
        this.path = null; this._ft = null; this._lwT = -9;
        if (goal && goal.flag !== undefined) this._detourUntil = b.time + 6;
        if (this.stuckN >= 2 && this.sidestep <= 0) { this.sidestep = 0.5 + Math.random() * 0.5; this.sideDir = Math.random() < 0.5 ? 1 : -1; }
      } else this.stuckN = 0;
      this.stuckT = 0; this.lastPos.copy(this.pos);
    }

  }

  // Turn toward the target, the way we're walking, the last sighting or the hold direction.
  _face(dt, tgt) {
    const b = this.b;
    let faceYaw = this.yaw;
    if (tgt && this.state === 'engage') {
      faceYaw = Math.atan2(tgt.pos.x - this.pos.x, tgt.pos.z - this.pos.z);
      const dy = (tgt.pos.y + 1.2) - this.eyeY();
      this.pitch = Math.atan2(dy, Math.hypot(tgt.pos.x - this.pos.x, tgt.pos.z - this.pos.z));
    } else if (this.vel.lengthSq() > 0.3) { faceYaw = Math.atan2(this.vel.x, this.vel.z); this.pitch = 0; }
    else if (this.lastSeen && b.time - this.lastSeenT < 8) faceYaw = Math.atan2(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z);
    else if (this.state === 'hold') faceYaw = this.holdYaw ?? faceYaw;
    this.yaw += angleDiff(this.yaw, faceYaw) * Math.min(1, dt * 7);

    return faceYaw;
  }

  // aim, fire and reload
  _fight(dt, tgt, faceYaw) {
    if (this.state === 'engage' && tgt && this.visible && !this.unarmed) {
      this.aimT += dt;
      if (this.reloadT <= 0 && this.mag <= 0) this._reload();
      else if (this.fireCd <= 0 && this.reloadT <= 0 && this.aimT > this.reactDelay && Math.abs(angleDiff(this.yaw, faceYaw)) < 0.3) this._shoot(tgt);
    } else this.aimT = Math.max(0, this.aimT - dt);
    if (this.reloadT <= 0 && this.mag < this.w.mag * 0.3 && (!tgt || !this.visible) && this.ammo > 0) this._reload();

  }

  // Moving through buildings: out through a door, in through a door, up or down the stairs.
  // Returns the next point to head for ({direct} legs inside), or the goal itself.
  _houseStep(goal) {
    const W = this.b.world, px = this.pos.x, pz = this.pos.z, now = this.b.time;
    const leg = this._doorLeg;
    this._hsDirect = false;
    if (leg) {
      if (Math.hypot(leg.x - px, leg.z - pz) > 0.45 && now - leg.t < 5) return leg;
      this._doorLeg = null;
    }
    const here = W.bldAt(px, pz);
    const gb = goal.flag !== undefined ? -1 : goal.bld !== undefined ? goal.bld : W.bldAt(goal.x, goal.z);
    this._hsDirect = here >= 0 && here === gb;
    if (here < 0 && gb < 0) return goal;
    if (here >= 0) {
      const B = W.buildings[here], st = B.stair;
      const want = here === gb ? (goal.lvl || 0) : 0;
      if (st) {
        const q = st.rect, on = px > q.x0 - 0.05 && px < q.x1 + 0.05 && pz > q.z0 - 0.05 && pz < q.z1 + 0.05;
        const lvl = W.bldLevel(B, this.pos.y);
        const near = (p, d) => Math.hypot(p.x - px, p.z - pz) < d;
        if (on) return want === 1 ? (near(st.S, 0.35) ? st.T : st.S) : st.F;
        if (lvl === 1 && want === 0) return near(st.T, 0.4) ? st.S : st.T;
        if (lvl === 0 && want === 1) return near(st.F, 0.4) ? st.S : st.F;
      }
      if (here === gb) return goal;
      // leaving: to the inside of the nearest door, then out
      const d = W.nearestDoor(B, px, pz);
      if (!d) return goal;
      if (Math.hypot(d.d.x - px, d.d.z - pz) > 0.6) return d.d;
      this._doorLeg = { x: d.o.x, z: d.o.z, t: now, direct: true };
      return this._doorLeg;
    }
    // outside, heading in: walk to the doorstep, then step through
    const d = W.nearestDoor(W.buildings[gb], px, pz);
    if (!d) return goal;
    if (Math.hypot(d.o.x - px, d.o.z - pz) > 0.9) return d.o;
    this._doorLeg = { x: d.d.x, z: d.d.z, t: now, direct: true };
    return this._doorLeg;
  }
  _takePost(p) {
    if (this.holdPt && this.holdPt.occ === this) this.holdPt.occ = null;
    p.occ = this; this.holdPt = p; this.holdYaw = p.yaw; this.holdReached = false;
  }

  // Follow (and refresh) an A* route to goal; returns the waypoint to steer toward.
  _followPath(goal) {
    const b = this.b, W = b.world;
    const stale = !this.path || !this.pathGoal || Math.hypot(this.pathGoal.x - goal.x, this.pathGoal.z - goal.z) > 3 || b.time - this.pathT > 8;
    if (stale) W.requestPath(this, goal.x, goal.z);
    if (this.path && this.path.length) {
      let wp = this.path[0];
      while (this.path.length > 1 && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 1.4) { this.path.shift(); wp = this.path[0]; }
      if (this.path.length > 1 && b.time - (this._skipT || 0) > 0.5) {
        this._skipT = b.time;
        if (W.lineWalk(this.pos.x, this.pos.z, this.path[1].x, this.path[1].z, 0.9)) { this.path.shift(); wp = this.path[0]; }
      }
      return wp;
    }
    return goal;
  }

  _reload() {
    if (this.ammo <= 0) { this.ammo = this.w.reserve; } // bots get resupplied (keep fights going)
    this.reloadT = this.w.reload * (0.9 + Math.random() * 0.4);
    this.reloadT0 = this.reloadT;
    if (this.target && this.b.time - this.lastSeenT < 5 && Math.random() < 0.4 && this.b.chatter) this.b.chatter.say(this, 'reload');
    const n = Math.min(this.w.mag, this.ammo); this.ammo -= n; this.mag = 0;
    this._pendingMag = n;
  }

  _perceive() {
    const b = this.b;
    if (!this.alert) return this._perceiveCalm();
    const range = b.viewRange;
    const ex = this.pos.x, ez = this.pos.z, eyeY = this.eyeY();
    let best = null, bd = Infinity;
    const fwdX = Math.sin(this.yaw), fwdZ = Math.cos(this.yaw);
    const cands = [];
    for (const o of b.combatants) {
      if (!o.alive || o.team === this.team || o.role === 'captive' || o.hidden || o.carrier) continue;
      const dx = o.pos.x - ex, dz = o.pos.z - ez, d2 = dx * dx + dz * dz;
      if (d2 > range * range) continue;
      const d = Math.sqrt(d2);
      const alert = this.suppress > 0.1 || b.time - this.lastHurt < 3 || d < 12 || (o.firedT !== undefined && b.time - o.firedT < 0.6 && d < range * 0.8);
      if (!alert && (dx * fwdX + dz * fwdZ) / (d || 1) < -0.2) continue; // behind us
      const tracking = o === this.target && b.time - this.lastSeenT < 3;
      if (!alert && !tracking && d > range * clamp(b.visibility(o) * 1.6, 0.3, 1)) continue; // hidden
      let score = d;
      if (o === this.threat) score *= 0.5;
      if (o === this.target) score *= 0.7;
      if (o.isPlayer) score *= 0.9;
      // crouched/prone in cover is harder to pick out at range
      if ((o.crouch || o.prone) && d > 50) score *= 1.4;
      cands.push([score, o]);
    }
    cands.sort((a, c) => a[0] - c[0]);
    let checks = 0;
    for (const [s, o] of cands) {
      if (checks++ >= 3) break;
      const h = o.prone ? 0.35 : o.crouch ? 1.0 : 1.45;
      if (b.world.los(ex, eyeY, ez, o.pos.x, o.pos.y + h, o.pos.z)) { best = o; bd = s; break; }
    }
    void bd;
    const prev = this.target;
    this.visible = !!best;
    if (best) {
      if (best !== prev) {
        this.aimT = 0; this.reactDelay = b.diff.react * (0.6 + Math.random() * 0.8) / this.skill;
        if (!prev && b.chatter && Math.random() < 0.7) b.chatter.say(this, best.cls === 'support' && best.team === 'axis' && !best.isPlayer ? 'contactMG' : 'contact');
      }
      this.target = best; this.lastSeen = best.pos.clone(); this.lastSeenT = b.time;
    } else if (this.target && (!this.target.alive || b.time - this.lastSeenT > 6)) {
      this.target = null;
    }
  }

  // Unaware sentries: short sight, narrow field of view, need a moment to recognise a threat.
  _perceiveCalm() {
    const b = this.b;
    const range = Math.min(b.viewRange, 60);
    const ex = this.pos.x, ez = this.pos.z, eyeY = this.eyeY();
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let seen = null, sd = Infinity;
    for (const o of b.combatants) {
      if (!o.alive || o.team === this.team || o.role === 'captive' || o.hidden || o.carrier) continue;
      const dx = o.pos.x - ex, dz = o.pos.z - ez, d = Math.hypot(dx, dz);
      const rr = range * b.visibility(o);
      if (d > rr || d >= sd) continue;
      if (d > 5 && (dx * fx + dz * fz) / d < 0.35) continue;
      if (!b.world.los(ex, eyeY, ez, o.pos.x, o.pos.y + (o.prone ? 0.35 : o.crouch ? 1.0 : 1.45), o.pos.z)) continue;
      seen = o; sd = d;
    }
    this.visible = false;
    if (seen) {
      const rr = range * b.visibility(seen);
      const was = this.suspicion;
      this.suspicion += (1.25 - sd / rr) * 0.45;
      if (was < 0.3 && this.suspicion >= 0.3 && this.suspicion < 1 && b.chatter) b.chatter.say(this, 'suspicious');
      this.holdYaw = Math.atan2(seen.pos.x - ex, seen.pos.z - ez);
      if (this.suspicion >= 1 || sd < 7) {
        this.alert = true; this.target = seen; this.visible = true; this.lastSeen = seen.pos.clone(); this.lastSeenT = b.time;
        this.aimT = 0; this.reactDelay = 0.6 + b.diff.react;
        if (b.raiseAlarm) b.raiseAlarm(this, seen.pos);
      }
    } else this.suspicion = Math.max(0, this.suspicion - 0.08);
  }

  // What the soldier's role (follow the player, patrol, hold a house, assault, guard...) wants
  // when there's no fight: sets navGoal / navSpeed and returns the state to be in.
  _roleMove() {
    const role = this.role;
    this.navGoal = null; this.navSpeed = 4.2;
    if (role === 'follow') return this._followLeader();
    if (role === 'patrol' || role === 'fpatrol' || role === 'route') return this._walkRoute();
    if (role === 'garrison') return this._manWindows();
    const b = this.b, sq = this.squad;
    if (role === 'qrf') { this.navGoal = { flag: b.huntIdx }; this.navSpeed = 4.4; const t = b.world.targets[b.huntIdx]; if (Math.hypot(t.x - this.pos.x, t.z - this.pos.z) > 10) return 'advance'; }
    if (role === 'captive') return 'idle';
    if (role === 'assault') {
      // hidden objective: take and hold a position
      const t = b.world.targets[sq.obj];
      const d = Math.hypot(t.x - this.pos.x, t.z - this.pos.z);
      if (d > t.radius * 0.8) { this.navGoal = { flag: sq.obj }; this.navSpeed = d > 60 ? 3.6 : 3.0; return 'advance'; }
    }
    // guards (and arrived QRF): hold around the objective target
    const tgt = role === 'qrf' ? b.world.targets[b.huntIdx] : b.world.targets[sq.obj];
    if (this.state !== 'hold' || !this.holdPt) this._pickHold(tgt);
    this.holdT -= 0.3;
    if (this.holdT <= 0) this._pickHold(tgt);
    return 'hold';
  }

  // Rangers (and freed prisoners): hold where ordered (manning the windows if it's a building),
  // follow the leader into buildings, or keep their slot behind him
  _followLeader() {
    const b = this.b;
    const p = b.player;
    const W = b.world;
    if (b.squadHold && b.squadHoldPos) {
      // ordered to hold inside a building: man its windows
      const hb = W.bldAt(b.squadHoldPos.x, b.squadHoldPos.z);
      if (hb >= 0 && W.buildings[hb].ok) {
        if (!this.holdPt || this.holdPt.bld !== hb) { const post = W.freePost(b.squadHoldPos.x, b.squadHoldPos.z, 30, undefined, undefined, this, hb); if (post) this._takePost(post); }
        if (this.holdPt && this.holdPt.bld === hb) return 'hold';
      }
      this.navGoal = { x: b.squadHoldPos.x + this.slot[0], z: b.squadHoldPos.z + this.slot[1], direct: false }; this.navSpeed = 3.6;
      return 'advance';
    }
    if (this.holdPt && this.holdPt.occ === this) this.holdPt.occ = null;
    this.holdPt = null;
    const pb = p.alive ? W.bldAt(p.pos.x, p.pos.z) : -1;
    if (pb >= 0) {
      // the leader went into a building: follow him in, onto the same floor
      const B = W.buildings[pb];
      const gx = clamp(p.pos.x - Math.sin(p.yaw) * 1.4 + this.slot[0] * 0.3, B.ix0 + 0.5, B.ix1 - 0.5), gz = clamp(p.pos.z - Math.cos(p.yaw) * 1.4 + this.slot[1] * 0.3, B.iz0 + 0.5, B.iz1 - 0.5);
      const lvl = W.bldLevel(B, p.pos.y);
      const d = Math.hypot(gx - this.pos.x, gz - this.pos.z);
      if (d < 1.6 && W.bldAt(this.pos.x, this.pos.z) === pb && W.bldLevel(B, this.pos.y) === lvl) return 'idle';
      this.navGoal = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) > 30 ? { flag: b.followIdx } : { x: gx, z: gz, bld: pb, lvl };
      this.navSpeed = 3.4;
      return 'advance';
    }
    if (p.alive) {
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      // slot offsets are relative to the leader's facing (behind and to the sides)
      const ox = this.slot[0] * c + this.slot[1] * sn, oz = -this.slot[0] * sn + this.slot[1] * c;
      const gx = p.pos.x + ox, gz = p.pos.z + oz;
      const d = Math.hypot(gx - this.pos.x, gz - this.pos.z);
      if (d < 1.8) return 'idle';
      this.navGoal = d > 14 ? { flag: b.followIdx } : { x: gx, z: gz, direct: true };
      this.navSpeed = d > 10 ? 5.2 : p.moving ? Math.max(2.2, Math.hypot(p.vel.x, p.vel.z) * 1.05) : 2.6;
    }
    return 'advance';
  }

  // patrols and route squads walk their waypoints; an alerted patrol goes after nearby contact
  _walkRoute() {
    const b = this.b, role = this.role, sq = this.squad;
    // an alerted patrol goes after the squad, but only if the contact was nearby
    if (role === 'patrol' && this.alert && b.huntIdx !== undefined) { const h = b.world.targets[b.huntIdx]; if (Math.hypot(h.x - this.pos.x, h.z - this.pos.z) < 220 && b.time - (b.alarmPosT || -99) < 60) { this.navGoal = { flag: b.huntIdx }; this.navSpeed = 4.0; return 'advance'; } }
    const li = sq.once ? Math.min(sq.leg, sq.route.length - 1) : sq.leg % sq.route.length;
    const t = b.world.targets[sq.route[li]];
    const lead = sq.members.find((m) => m.alive);
    if (sq.legT === undefined) sq.legT = b.time;
    // next leg when the leader arrives, or give up on a waypoint that is taking far too long
    if (lead === this && (Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < t.radius || b.time - sq.legT > 150)) { sq.leg++; sq.legT = b.time; }
    if (sq.once && sq.leg >= sq.route.length) { const tt = b.world.targets[sq.route[sq.route.length - 1]]; if (Math.hypot(tt.x - this.pos.x, tt.z - this.pos.z) < tt.radius) return 'idle'; }
    this.navGoal = { flag: sq.route[sq.once ? Math.min(sq.leg, sq.route.length - 1) : sq.leg % sq.route.length] };
    this.navSpeed = role === 'route' ? (sq.speed || 2.6) : this.alert && role === 'patrol' ? 3.8 : 2.0;
    if (lead && lead !== this && Math.hypot(lead.pos.x - this.pos.x, lead.pos.z - this.pos.z) > 7) this.navSpeed = 3.2;
    return 'advance';
  }

  // a squad sent to hold a building: each man takes a window
  _manWindows() {
    const b = this.b, sq = this.squad;
    const W = b.world, B = W.buildings[sq.bld];
    const taken = this.holdPt && this.holdPt.occ && this.holdPt.occ !== this && this.holdPt.occ.alive;
    if (!this.holdPt || taken) {
      const post = W.freePost(B.cx, B.cz, 5, sq.face ? sq.face.x : undefined, sq.face ? sq.face.z : undefined, this, sq.bld);
      if (post) this._takePost(post); else this._pickHold({ x: B.cx, z: B.cz, radius: 12 });
    }
    return 'hold';
  }



  _decide() {
    const b = this.b;
    if (this.role !== 'front') return this._decideRole();
    const tgt = this.target && this.target.alive ? this.target : null;
    const flag = b.world.targets[this.squad.obj];
    const prevState = this.state;
    const hurt = this.health < 40 && b.time - this.lastHurt < 4;
    this.garrison = this._inPost();
    // fire-and-maneuver: alternate bounding forward and fixing the enemy with fire
    const df0 = Math.hypot(this.pos.x - flag.x, this.pos.z - flag.z);
    this.boundT -= 0.3;
    if (this.boundT <= 0) { this.bounding = !this.bounding; this.boundT = this.bounding ? 3 + Math.random() * 4 : 1.5 + Math.random() * 3; }
    const wasPush = this.push;
    this.push = flag.owner !== this.team && df0 > flag.radius * 0.6 && (this.bounding || this.cls === 'assault');
    if (this.push && !wasPush && this.cover) { this.cover.occ = null; this.cover = null; }
    if (tgt && this.visible && this.pos.distanceTo(tgt.pos) > this.w.range * 0.8 && !(this.threat === tgt)) {
      // out of effective range: keep moving
      this.visible = false;
    }
    if (tgt && this.visible) {
      this.state = 'engage';
      // grab cover when under fire or low hp
      if ((this.suppress > 0.35 || hurt || this.cls !== 'assault') && !this.cover && !this.push && !this.garrison && Math.random() < 0.5) {
        const c = b.world.findCover(this.pos.x, this.pos.z, tgt.pos.x, tgt.pos.z, hurt ? 18 : 10, this);
        if (c) { this.cover = c; c.occ = this; this.coverReached = false; }
      }
      // grenade at clustered / dug-in enemies
      if (this.grenades > 0 && this.grenadeCd <= 0) {
        const d = this.pos.distanceTo(tgt.pos);
        if (d > 10 && d < 26 && (tgt.crouch || tgt.prone) && Math.random() < 0.35) { this._throwGrenade(tgt.pos); }
      }
    } else if (hurt && this.threat && this.threat.alive && !this.garrison) {
      this.state = 'retreat';
      if (!this.cover) {
        const c = b.world.findCover(this.pos.x, this.pos.z, this.threat.pos.x, this.threat.pos.z, 20, this);
        if (c) { this.cover = c; c.occ = this; this.coverReached = false; }
      }
    } else if (this.lastSeen && b.time - this.lastSeenT < 6 && this.pos.distanceTo(this.lastSeen) > 4 && this.pos.distanceTo(this.lastSeen) < 35 && this.suppress < 0.5 && !this.push && !this.garrison) {
      this.state = 'search';
      if (this.grenades > 0 && this.grenadeCd <= 0 && b.time - this.lastSeenT < 3) {
        const d = this.pos.distanceTo(this.lastSeen);
        if (d > 10 && d < 24 && Math.random() < 0.15) this._throwGrenade(this.lastSeen);
      }
    } else {
      const df = Math.hypot(this.pos.x - flag.x, this.pos.z - flag.z);
      if (df < flag.radius + 4) {
        if (this.state !== 'hold' || !this.holdPt) this._pickHold(flag);
        this.state = 'hold';
        this.holdT -= 0.3;
        if (this.holdT <= 0) this._pickHold(flag);
      } else {
        this.state = 'advance';
      }
    }
    if (this.state !== 'engage' && this.state !== 'retreat' && this.cover) {
      if (prevState === 'engage' || this.state === 'advance') { this.cover.occ = null; this.cover = null; }
    }
    if (this.cover && tgt && this.coverReached) {
      // check cover still valid against current target
      const c = this.cover;
      const ex = tgt.pos.x - c.x, ez = tgt.pos.z - c.z, el = Math.hypot(ex, ez) || 1;
      if ((ex * c.nx + ez * c.nz) / el > -0.3) { c.occ = null; this.cover = null; }
    }
  }

  _decideRole() {
    const b = this.b;
    let tgt = this.target && this.target.alive ? this.target : null;
    const prevState = this.state;
    const hurt = this.health < 40 && b.time - this.lastHurt < 4;
    this.push = false;
    this.garrison = this._inPost();
    // Rangers hold fire while the squad is undetected unless the target is already fighting
    if (this.role === 'follow' && tgt) {
      // fire discipline: undetected, only shoot enemies that are already shooting at the squad;
      // detected, only fight what threatens the squad rather than distant battles
      const onSquad = tgt.target && (tgt.target.isPlayer || tgt.target.role === 'follow');
      const nearLeader = b.player.alive && Math.hypot(tgt.pos.x - b.player.pos.x, tgt.pos.z - b.player.pos.z) < 70;
      if (b.stealth ? !(tgt.alert && onSquad) : !(nearLeader || onSquad)) this.visible = false;
    }
    if (tgt && this.visible && this.pos.distanceTo(tgt.pos) > this.w.range * 0.8) this.visible = false;
    if (this.unarmed) this.visible = false;
    const leashed = this.role === 'follow' && b.player.alive && this.pos.distanceTo(b.player.pos) > 28;
    if (tgt && this.visible && !leashed) {
      this.state = 'engage';
      if ((this.suppress > 0.3 || hurt || this.cls !== 'assault') && !this.cover && !this.garrison && Math.random() < 0.5) {
        const c = b.world.findCover(this.pos.x, this.pos.z, tgt.pos.x, tgt.pos.z, hurt ? 16 : 9, this);
        if (c) { this.cover = c; c.occ = this; this.coverReached = false; }
      }
      if (this.grenades > 0 && this.grenadeCd <= 0) {
        const d = this.pos.distanceTo(tgt.pos);
        if (d > 10 && d < 26 && (tgt.crouch || tgt.prone) && Math.random() < 0.35) this._throwGrenade(tgt.pos);
      }
    } else if (hurt && this.threat && this.threat.alive && !leashed && !this.garrison) {
      this.state = 'retreat';
      if (!this.cover) {
        const c = b.world.findCover(this.pos.x, this.pos.z, this.threat.pos.x, this.threat.pos.z, 18, this);
        if (c) { this.cover = c; c.occ = this; this.coverReached = false; }
      }
    } else if (this.alert && this.role !== 'follow' && !this.garrison && this.lastSeen && b.time - this.lastSeenT < 10 && this.pos.distanceTo(this.lastSeen) > 4 && this.pos.distanceTo(this.lastSeen) < 60 && this.suppress < 0.5) {
      this.state = 'search';
    } else {
      this.state = this._roleMove();
    }
    if (this.state !== 'engage' && this.state !== 'retreat' && this.cover && prevState === 'engage') { this.cover.occ = null; this.cover = null; }
    if (this.cover && tgt && this.coverReached) {
      const c = this.cover;
      const ex = tgt.pos.x - c.x, ez = tgt.pos.z - c.z, el = Math.hypot(ex, ez) || 1;
      if ((ex * c.nx + ez * c.nz) / el > -0.3) { c.occ = null; this.cover = null; }
    }
  }

  // in its own building, at its window
  _inPost() {
    const p = this.holdPt;
    // a gun team in a fixed position (MG nest) stays at its gun
    if (p && this.squadRef && this.squadRef.fixed && p.bld === undefined) return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 2.5;
    return !!(p && p.bld !== undefined && p.occ === this && this.b.world.bldAt(this.pos.x, this.pos.z) === p.bld);
  }
  _pickHold(flag) {
    const b = this.b, W = b.world;
    // already manning a window near here: stay put
    if (this.holdPt && this.holdPt.bld !== undefined && this.holdPt.occ === this && Math.hypot(this.holdPt.x - flag.x, this.holdPt.z - flag.z) < (flag.radius || 15) + 22) { this.holdT = 30 + Math.random() * 30; return; }
    if (this.holdPt && this.holdPt.occ === this) this.holdPt.occ = null;
    this.holdT = 6 + Math.random() * 10;
    this.holdReached = false;
    // face toward where the enemy comes from
    const enemySpawn = this.team === b.attTeam ? b.world.spawns.def : b.world.spawns.att;
    const tx = enemySpawn.x, tz = enemySpawn.z;
    this.holdYaw = Math.atan2(tx - flag.x, tz - flag.z) + (Math.random() - 0.5) * 1.2;
    if (flag.holdPts && flag.holdPts.length) {
      // manning a trench: stand behind the parapet, facing the Allied side
      const p = flag.holdPts[Math.floor(Math.random() * flag.holdPts.length)];
      this.holdPt = { x: p.x + (Math.random() - 0.5) * 1.5, z: p.z };
      this.holdYaw = (this.team === 'axis' ? 0 : Math.PI) + (Math.random() - 0.5) * 0.6;
      this.holdT = 20 + Math.random() * 30;
      return;
    }
    if (W.buildings.length && Math.random() < 0.6) {
      // houses near the position make the best strongpoints
      const post = W.freePost(flag.x, flag.z, (flag.radius || 15) + 18, tx, tz, this);
      if (post) { this._takePost(post); this.holdT = 35 + Math.random() * 40; return; }
    }
    if (this.holdPt && this.holdPt.occ === this) this.holdPt.occ = null;
    if (Math.random() < 0.6) {
      const c = b.world.findCover(flag.x + (Math.random() - 0.5) * 8, flag.z + (Math.random() - 0.5) * 8, tx, tz, flag.radius + 2, this);
      if (c) { if (this.holdPt && this.holdPt.occ === this) this.holdPt.occ = null; c.occ = this; this.holdPt = c; return; }
    }
    const a = Math.random() * Math.PI * 2, r = Math.random() * flag.radius * 0.8;
    this.holdPt = { x: flag.x + Math.cos(a) * r, z: flag.z + Math.sin(a) * r };
  }

  _throwGrenade(at) {
    this.grenades--; this.grenadeCd = 25 + Math.random() * 20;
    const b = this.b;
    this.throwT = 0.65;
    if (b.chatter) b.chatter.say(this, 'throw');
    const o = new THREE.Vector3(this.pos.x, this.pos.y + 1.7, this.pos.z);
    const dx = at.x - o.x, dz = at.z - o.z, d = Math.hypot(dx, dz);
    const err = 1 + d * 0.08;
    const tx = at.x + (Math.random() - 0.5) * err, tz = at.z + (Math.random() - 0.5) * err;
    // 45 degree-ish lob
    const ddx = tx - o.x, ddz = tz - o.z, dd = Math.hypot(ddx, ddz);
    const v = Math.sqrt(dd * 9.8 / Math.sin(2 * 0.7)) * 0.95;
    const vel = new THREE.Vector3(ddx / dd * Math.cos(0.7) * v, Math.sin(0.7) * v, ddz / dd * Math.cos(0.7) * v);
    b.throwGrenade(o, vel, this);
  }

  _shoot(tgt) {
    const b = this.b, w = this.w;
    this.mag--;
    this.firedT = b.time;
    this.recoil = w.auto ? 0.55 : 1;
    if (w.auto) {
      if (this.burst <= 0) this.burst = 3 + Math.floor(Math.random() * (this.cls === 'support' ? 8 : 5));
      this.burst--;
      this.fireCd = this.burst > 0 ? w.rof : 0.7 + Math.random() * 1.0;
    } else this.fireCd = Math.max(w.rof, 1.1 + Math.random() * 1.4);
    if (this.mag <= 0) this.fireCd = 0.1;
    // muzzle position (approx)
    const mx = this.pos.x + Math.sin(this.yaw) * 0.7 + Math.cos(this.yaw) * 0.05;
    const mz = this.pos.z + Math.cos(this.yaw) * 0.7 - Math.sin(this.yaw) * 0.05;
    const my = this.pos.y + (this.crouch ? 1.05 : 1.45);
    const d = Math.hypot(tgt.pos.x - this.pos.x, tgt.pos.z - this.pos.z);
    // hit probability model
    let p = 0.26 * b.diff.acc * this.skill;
    const dc = d / (w.auto ? (this.cls === 'support' ? 70 : 40) : 85);
    p /= 1 + dc * dc;
    if (w.auto) p *= 0.55;
    if (tgt.prone) p *= 0.45; else if (tgt.crouch) p *= 0.6;
    if (tgt.moving) p *= 0.8;
    if (this.moving) p *= 0.5;
    p *= 1 - this.suppress * 0.6;
    p *= clamp(0.35 + this.aimT * 0.45, 0.35, 1.1);
    if (tgt.isPlayer) p *= b.diff.dmgToPlayer; else p *= 0.32; // bot-vs-bot fights are slower, keeping the battle alive
    const hit = Math.random() < p;
    const head = hit && Math.random() < 0.12;
    const ty = tgt.pos.y + (tgt.prone ? (head ? 0.45 : 0.25) : head ? (tgt.crouch ? 1.2 : 1.65) : (tgt.crouch ? 0.8 : 1.15));
    let tx = tgt.pos.x, tz = tgt.pos.z, aimY = ty;
    if (!hit) {
      const m = 0.6 + Math.random() * 1.8;
      const a = Math.random() * Math.PI * 2;
      tx += Math.cos(a) * m; tz += Math.sin(a) * m * 0.4; aimY += (Math.random() - 0.3) * m;
    }
    // trace the bullet against world geometry
    const dx = tx - mx, dy = aimY - my, dz = tz - mz;
    const L = Math.hypot(dx, dy, dz);
    const ux = dx / L, uy = dy / L, uz = dz / L;
    const reach = hit ? L - 0.3 : L + 40;
    const wt = b.world.raycast(mx, my, mz, ux, uy, uz, reach);
    const blocked = wt !== Infinity;
    const endT = blocked ? wt : (hit ? L : reach);
    const ex = mx + ux * endT, ey = my + uy * endT, ez = mz + uz * endT;
    b.effects.muzzle(mx, my, mz, this.cls === 'support');
    if (Math.random() < 0.55 || this.cls !== 'assault') b.effects.tracer(mx, my, mz, ex, ey, ez);
    b.sound(w.sound, this.pos);
    if (this.role !== 'front' && b.noise) b.noise(this.pos, 75, this);
    if (blocked) b.effects.impact(ex, ey, ez, b.world.lastHit === 'terrain' ? 'dirt' : 'stone');
    else if (hit) {
      let dmg = w.dmg * (head ? 2.2 : 1) * (0.85 + Math.random() * 0.3);
      if (d > w.range * 0.6) dmg *= 0.8;
      b.effects.blood(tx, ty, tz);
      tgt.damage(dmg, this, this.pos);
    } else {
      b.effects.impact(ex, Math.max(ey, b.world.H(ex, ez)), ez, 'dirt');
      if (tgt.suppress !== undefined) tgt.suppress = Math.min(1, tgt.suppress + 0.15);
    }
    // near-miss feedback for the player
    b.bulletNear(mx, my, mz, ux, uy, uz, endT, this);
  }

  _animate(dt) {
    const P = this.parts, b = this.b;
    this.model.position.copy(this.pos);
    this.model.rotation.y = this.yaw;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    // turning on the spot shuffles the feet
    const turn = this._animYaw === undefined ? 0 : Math.abs(angleDiff(this._animYaw, this.yaw)) / Math.max(dt, 1e-3);
    this._animYaw = this.yaw;
    const eff = Math.max(sp, Math.min(1.4, turn * 0.6));
    this.walkPhase += dt * eff * 2.4;
    const sw = Math.min(1, eff / 3.5);
    const ph = this.walkPhase;
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.flinch = Math.max(0, this.flinch - dt * 4);
    if (this.throwT > 0) this.throwT -= dt;
    const sprint = sp > 3.8, calm = !this.alert, engaged = this.state === 'engage' && this.target && this.visible;
    let hip, tL, tR, kL, kR, lean, pitch = 0, bodyY = 0;
    if (this.prone) {
      // flat on the ground, legs a little apart, chest raised on the elbows; crawling: the legs work
      const cr = Math.min(1, sp / 1.2) * 0.35;
      hip = 0.92; tL = 0.06 - Math.max(0, Math.sin(ph)) * cr; tR = -0.04 - Math.max(0, -Math.sin(ph)) * cr;
      kL = 0.12 + Math.max(0, Math.sin(ph)) * cr * 2.2; kR = 0.05 + Math.max(0, -Math.sin(ph)) * cr * 2.2; lean = -0.18; pitch = 1.42; bodyY = 0.06;
    } else if (this.crouch && sp > 0.6) {
      // crouched run: bent knees, hunched forward
      const amp = 0.45 * sw + 0.05;
      tL = -0.55 + Math.sin(ph) * amp; tR = -0.55 - Math.sin(ph) * amp;
      kL = 0.95 + Math.max(0, -Math.sin(ph + 0.9)) * 0.55; kR = 0.95 + Math.max(0, Math.sin(ph + 0.9)) * 0.55;
      hip = 0.75 - Math.abs(Math.cos(ph)) * 0.025; lean = 0.42;
    } else if (this.crouch) {
      // kneeling: left foot planted forward, right knee on the ground
      const step = Math.sin(ph) * sw * 0.3;
      hip = 0.54; tL = -1.35 + step; kL = 1.35 - step; tR = -0.15 - step; kR = 1.75; lean = 0.18;
    } else {
      const amp = (sprint ? 0.75 : 0.55) * sw + 0.02;
      tL = Math.sin(ph) * amp; tR = -Math.sin(ph) * amp;
      const kn = sprint ? 1.5 : 1.1;
      kL = Math.max(0, -Math.sin(ph + 0.9)) * kn * sw + 0.08; kR = Math.max(0, Math.sin(ph + 0.9)) * kn * sw + 0.08;
      hip = 0.92 - Math.abs(Math.cos(ph)) * (sprint ? 0.06 : 0.035) * sw - (sprint ? 0.04 : 0);
      lean = sprint ? 0.26 : 0.05 + sw * 0.06;
    }
    const k = Math.min(1, dt * 14), kb = Math.min(1, dt * 5);
    P.body.rotation.x += (pitch - P.body.rotation.x) * kb;
    P.body.position.y += (bodyY - P.body.position.y) * kb;
    P.legL.rotation.x += (tL - P.legL.rotation.x) * k; P.legR.rotation.x += (tR - P.legR.rotation.x) * k;
    P.legL.rotation.z = this.prone ? -0.12 : 0; P.legR.rotation.z = this.prone ? 0.12 : 0;
    P.shinL.rotation.x += (kL - P.shinL.rotation.x) * k; P.shinR.rotation.x += (kR - P.shinR.rotation.x) * k;
    P.legL.position.y = P.legR.position.y = P.upper.position.y = P.upper.position.y + (hip - P.upper.position.y) * k;
    // upper body: lean, gait twist, breathing, recoil and flinch; idle sentries look about
    const breathe = Math.sin(b.time * 1.7 + this.walkPhase) * 0.012;
    let twist = Math.sin(ph) * 0.08 * sw;
    if (calm && sp < 0.3 && !this.prone) twist += Math.sin(b.time * 0.35 + this.walkPhase * 3) * 0.32;
    let ax, ay = 0, az = 0;
    if (this.throwT > 0) {
      // wind up over the shoulder, then whip forward
      const p = 1 - this.throwT / 0.65;
      if (p < 0.45) { ax = -1.35 * (p / 0.45); ay = 0.35; twist -= 0.45 * (p / 0.45); }
      else { const q = (p - 0.45) / 0.55; ax = -1.35 + q * 2.2; ay = 0.35 - q * 0.6; twist += -0.45 + q * 0.9; }
    } else if (this.reloadT > 0) {
      // rifle down and canted while the hands work the action / change the magazine
      const r = 1 - this.reloadT / (this.reloadT0 || 1);
      ax = 0.5 + Math.sin(r * Math.PI) * 0.15 + Math.sin(this.reloadT * 9) * 0.04; ay = -0.25; az = 0.18 + Math.sin(this.reloadT * 6) * 0.06;
    } else if (engaged || (this.state === 'engage' && !sprint)) { ax = 0; }
    else if (sprint) { ax = 0.8; ay = -0.5; az = 0.3; }                      // carried across the body at the run
    else if (calm) { ax = 0.9 + Math.sin(ph) * 0.05 * sw; ay = -0.15; }      // low carry on patrol
    else { ax = 0.38; }                                                         // alert, at the ready
    const upX = lean + breathe - this.recoil * 0.035 - this.flinch * 0.28;
    P.upper.rotation.x += (upX - P.upper.rotation.x) * k;
    P.upper.rotation.y += (twist - P.upper.rotation.y) * k;
    P.upper.rotation.z = (this.flinchDir || 1) * this.flinch * 0.14;
    const aim = (ax === 0 ? -this.pitch * 0.9 : ax) - P.upper.rotation.x - P.body.rotation.x - this.recoil * 0.13;
    P.arms.rotation.x += (aim - P.arms.rotation.x) * k;
    P.arms.rotation.y += (ay + Math.sin(ph) * 0.04 * sw - P.arms.rotation.y) * k;
    P.arms.rotation.z += (az - P.arms.rotation.z) * k;
  }
}
