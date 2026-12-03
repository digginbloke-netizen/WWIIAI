// The battlefield: a 1 km sector generated fresh for every mission. This file is the core: the
// World class, obstacles and the spatial hash, collision, line of sight, ray casts and the
// navigation targets. The rest lives in ./world/ and is added to World at the bottom:
//   common.js      dimensions and geometry batching
//   terrain.js     the height field and ground meshes
//   sector.js      the sector layout: roads, villages, farms, woods, fortifications, mission sites
//   structures.js  houses, bunkers, sandbags, hedgerows, trees, wrecks, enemy assets
//   meshes.js      materials and the meshes that draw it all
//   nav.js         the AI's navigation grid, flow fields, paths and building lookups
import { mulberry32, makeNoise2D, clamp } from '../util.js';
import { gfx } from './gfx.js';
import { EXT, CS, CN, NN, CHUNK, Batch, HALF, NAV } from './world/common.js';
import { Terrain } from './world/terrain.js';
import { Structures } from './world/structures.js';
import { Meshes } from './world/meshes.js';
import { SECTOR } from './world/sector.js';
import { NAVIGATION } from './world/nav.js';
export { HALF, NAV, NN, CHUNK, dims } from './world/common.js';

export class World {
  constructor(scene, cfg) {
    this.q = gfx();
    this.lod = [];
    this.scene = scene;
    this.cfg = cfg;
    this.rng = mulberry32(cfg.seed || 1);
    this.noise = makeNoise2D(cfg.seed || 1);
    this.obstacles = [];
    this.cells = Array.from({ length: CN * CN }, () => []);
    this.stamp = 1;
    this.coverPts = [];
    this.batches = {};
    this.buildings = [];
    this.trees = [];
    this.bushes = [];
    this.clear = [];
    this.water = cfg.terrain === 'beach';
    this._buildHeights();
    this._layout();
    this._buildTerrainMesh();
    this._buildMeshes();
    this._buildNav();
  }

  // ---------- obstacles ----------
  addObstacle(o) {
    o.id = this.obstacles.length;
    o.st = 0;
    this.obstacles.push(o);
    let x0, x1, z0, z1;
    if (o.type !== 'cyl') { x0 = o.x0; x1 = o.x1; z0 = o.z0; z1 = o.z1; }
    else { x0 = o.x - o.r; x1 = o.x + o.r; z0 = o.z - o.r; z1 = o.z + o.r; }
    const ci0 = clamp(Math.floor((x0 + EXT) / CS), 0, CN - 1), ci1 = clamp(Math.floor((x1 + EXT) / CS), 0, CN - 1);
    const cj0 = clamp(Math.floor((z0 + EXT) / CS), 0, CN - 1), cj1 = clamp(Math.floor((z1 + EXT) / CS), 0, CN - 1);
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) this.cells[j * CN + i].push(o);
    return o;
  }
  // Moving obstacles (vehicles): a compound obstacle re-filed into the spatial cells as it moves.
  addDynamic(o) { o.id = this.obstacles.length; o.st = 0; o.cellIdx = []; o.dynamic = true; this.moveDynamic(o); return o; }
  moveDynamic(o) {
    for (const k of o.cellIdx) { const a = this.cells[k], i = a.indexOf(o); if (i >= 0) a.splice(i, 1); }
    o.cellIdx = [];
    if (o.removed) return;
    const ci0 = clamp(Math.floor((o.x0 + EXT) / CS), 0, CN - 1), ci1 = clamp(Math.floor((o.x1 + EXT) / CS), 0, CN - 1);
    const cj0 = clamp(Math.floor((o.z0 + EXT) / CS), 0, CN - 1), cj1 = clamp(Math.floor((o.z1 + EXT) / CS), 0, CN - 1);
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) { const k = j * CN + i; this.cells[k].push(o); o.cellIdx.push(k); }
  }
  isClear(x, z, r) {
    for (const c of this.clear) if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + r) ** 2) return false;
    return true;
  }
  boxFree(x0, z0, x1, z1, pad = 0.5) {
    const ci0 = clamp(Math.floor((x0 - pad + EXT) / CS), 0, CN - 1), ci1 = clamp(Math.floor((x1 + pad + EXT) / CS), 0, CN - 1);
    const cj0 = clamp(Math.floor((z0 - pad + EXT) / CS), 0, CN - 1), cj1 = clamp(Math.floor((z1 + pad + EXT) / CS), 0, CN - 1);
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) for (const o of this.cells[j * CN + i]) {
      if (o.type !== 'cyl') { if (o.x0 < x1 + pad && o.x1 > x0 - pad && o.z0 < z1 + pad && o.z1 > z0 - pad) return false; }
      else if (o.x + o.r > x0 - pad && o.x - o.r < x1 + pad && o.z + o.r > z0 - pad && o.z - o.r < z1 + pad) return false;
    }
    return true;
  }
  // geometry batches, split into chunks so off-screen parts are culled
  at(x, z) { this._cx = Math.floor((x + EXT) / CHUNK); this._cz = Math.floor((z + EXT) / CHUNK); }
  batch(name) {
    const key = `${name}#${this._cx || 0},${this._cz || 0}`;
    return this.batches[key] || (this.batches[key] = new Batch());
  }

  // Solid axis-aligned box sitting on terrain. Returns obstacle.
  solid(mat, x0, z0, x1, z1, height, opt = {}) {
    this.at((x0 + x1) / 2, (z0 + z1) / 2);
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const hs = [this.H(x0, z0), this.H(x1, z0), this.H(x0, z1), this.H(x1, z1), this.H((x0 + x1) / 2, (z0 + z1) / 2)];
    const base = opt.base !== undefined ? opt.base : Math.min(...hs) - 0.4;
    const top = (opt.top !== undefined ? opt.top : Math.max(...hs) + height);
    this.batch(mat).box(x0, base, z0, x1, top, z1, opt.us || 4, opt.vs || 3);
    const o = this.addObstacle({ type: 'box', x0, x1, z0, z1, y0: base, y1: top, mat });
    if (opt.cover !== false) this._coverAround(o);
    return o;
  }
  _coverAround(o) {
    const h = o.y1 - Math.max(this.H(o.x0, o.z0), this.H(o.x1, o.z1));
    if (h < 0.8) return;
    const off = 0.75;
    const push = (x, z, nx, nz) => { if (Math.abs(x) < HALF && Math.abs(z) < HALF) this.coverPts.push({ x, z, nx, nz, low: h < 1.6, occ: null }); };
    for (let x = o.x0 + 0.8; x <= o.x1 - 0.8; x += 3) { push(x, o.z0 - off, 0, -1); push(x, o.z1 + off, 0, 1); }
    for (let z = o.z0 + 0.8; z <= o.z1 - 0.8; z += 3) { push(o.x0 - off, z, -1, 0); push(o.x1 + off, z, 1, 0); }
  }

  // ---------- layout per terrain ----------
  _layout() {
    this.hedgehogs = []; this.barrels = []; this.wrecks = [];
    this._sectorLayout(); // sector.js
  }

  // Navigation targets that move (squad leader to follow, enemy hunting the Rangers).
  addDynamicTarget(x, z) {
    const t = { x, z, radius: 6, dynamic: true };
    this.targets.push(t);
    this.flow.push(this._dijkstra(x, z, 60));
    return this.targets.length - 1;
  }
  updateDynamicTarget(i, x, z) {
    const t = this.targets[i];
    if (Math.hypot(t.x - x, t.z - z) < 4) return;
    t.x = x; t.z = z;
    this.flow[i] = this._dijkstra(x, z, 60); // bounded: only the neighbourhood matters
  }

  // show/hide distance-limited chunks (grass, bushes) around the camera
  updateLOD(cam) {
    for (const l of this.lod) l.mesh.visible = Math.hypot(l.x - cam.x, l.z - cam.z) < l.d + CHUNK * 0.71;
  }

  // ---------- spatial queries ----------
  // Ray vs world. Returns distance to first hit (obstacle or terrain), or Infinity.
  raycast(ox, oy, oz, dx, dy, dz, maxT, skipTerrain = false, skip = null) {
    let best = maxT;
    let hitObj = null;
    const st = ++this.stamp;
    // traverse cells with DDA in xz
    let cx = Math.floor((ox + EXT) / CS), cz = Math.floor((oz + EXT) / CS);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? CS / Math.abs(dx) : Infinity, tdz = Math.abs(dz) > 1e-9 ? CS / Math.abs(dz) : Infinity;
    let tmx = Math.abs(dx) > 1e-9 ? ((dx > 0 ? (cx + 1) * CS - EXT - ox : ox - (cx * CS - EXT)) / Math.abs(dx)) : Infinity;
    let tmz = Math.abs(dz) > 1e-9 ? ((dz > 0 ? (cz + 1) * CS - EXT - oz : oz - (cz * CS - EXT)) / Math.abs(dz)) : Infinity;
    let tcur = 0;
    for (let guard = 0; guard < 200; guard++) {
      if (cx < 0 || cz < 0 || cx >= CN || cz >= CN || tcur > best) break;
      for (const o of this.cells[cz * CN + cx]) {
        if (o.st === st || o === skip) continue; o.st = st;
        if (o.type === 'house') {
          const tb = rayBox(ox, oy, oz, dx, dy, dz, o);
          if (tb < 0 || tb >= best) continue;
          for (const q of o.parts) { const t = rayBox(ox, oy, oz, dx, dy, dz, q); if (t >= 0 && t < best) { best = t; hitObj = q; } }
          continue;
        }
        const t = o.type === 'box' ? rayBox(ox, oy, oz, dx, dy, dz, o) : rayCyl(ox, oy, oz, dx, dy, dz, o);
        if (t >= 0 && t < best) { best = t; hitObj = o; }
      }
      if (tmx < tmz) { tcur = tmx; tmx += tdx; cx += stepX; } else { tcur = tmz; tmz += tdz; cz += stepZ; }
    }
    if (!skipTerrain) {
      const step = 1.0;
      for (let t = 0.5; t < best; t += step) {
        const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
        if (y < this.H(x, z)) {
          // refine
          let a = t - step, b = t;
          for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (oy + dy * m < this.H(ox + dx * m, oz + dz * m)) b = m; else a = m; }
          if (b < best) { best = b; hitObj = 'terrain'; }
          break;
        }
        if (Math.abs(x) > EXT || Math.abs(z) > EXT) break;
      }
    }
    this.lastHit = hitObj;
    return best < maxT ? best : Infinity;
  }
  los(ax, ay, az, bx, by, bz, skip = null) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.01) return true;
    return this.raycast(ax, ay, az, dx / L, dy / L, dz / L, L - 0.3, false, skip) === Infinity;
  }

  // Ground height under a point, considering walkable obstacle tops.
  groundAt(x, z, feetY, r = 0.3) {
    let g = this.H(x, z);
    const cx = clamp(Math.floor((x + EXT) / CS), 0, CN - 1), cz = clamp(Math.floor((z + EXT) / CS), 0, CN - 1);
    const m = r * 0.5;
    for (const o of this.cells[cz * CN + cx]) {
      if (o.type === 'cyl') continue;
      if (!(x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m)) continue;
      if (o.type === 'house') {
        for (const q of o.parts) if (x > q.x0 - m && x < q.x1 + m && z > q.z0 - m && z < q.z1 + m && q.y1 <= feetY + 0.65 && q.y1 > g) g = q.y1;
      } else if (o.y1 <= feetY + 0.65 && o.y1 > g) g = o.y1;
    }
    return g;
  }

  // Push a circle out of obstacles. p: {x, y(feet), z}
  collide(p, r, height = 1.8, skip = null) {
    const cx = clamp(Math.floor((p.x + EXT) / CS), 0, CN - 1), cz = clamp(Math.floor((p.z + EXT) / CS), 0, CN - 1);
    let hit = false;
    const st = ++this.stamp;
    for (let j = Math.max(0, cz - 1); j <= Math.min(CN - 1, cz + 1); j++) for (let i = Math.max(0, cx - 1); i <= Math.min(CN - 1, cx + 1); i++) {
      for (const o of this.cells[j * CN + i]) {
        if (o.st === st || o === skip) continue; o.st = st;
        if (o.y1 <= p.y + 0.6 || o.y0 >= p.y + height) continue;
        if (o.type === 'house') {
          if (p.x < o.x0 - r || p.x > o.x1 + r || p.z < o.z0 - r || p.z > o.z1 + r) continue;
          for (const q of o.parts) if (!(q.y1 <= p.y + 0.6 || q.y0 >= p.y + height) && pushBox(p, r, q)) hit = true;
        } else if (o.type === 'box') { if (pushBox(p, r, o)) hit = true; }
        else {
          const dx = p.x - o.x, dz = p.z - o.z, rr = r + o.r, d2 = dx * dx + dz * dz;
          if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2); p.x = o.x + dx / d * rr; p.z = o.z + dz / d * rr; hit = true; }
        }
      }
    }
    p.x = clamp(p.x, -HALF, HALF); p.z = clamp(p.z, -HALF, HALF);
    return hit;
  }

  navCell(x, z) { return [clamp(Math.floor((x + HALF) / NAV), 0, NN - 1), clamp(Math.floor((z + HALF) / NAV), 0, NN - 1)]; }

  findCover(x, z, tx, tz, maxD = 14, self = null) {
    let best = null, bs = Infinity;
    for (const c of this.coverPts) {
      const d2 = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (d2 > maxD * maxD) continue;
      if (c.occ && c.occ !== self && c.occ.alive) continue;
      // threat must be on the far side of the obstacle
      const ex = tx - c.x, ez = tz - c.z, el = Math.hypot(ex, ez) || 1;
      const dot = (ex * c.nx + ez * c.nz) / el;
      if (dot > -0.5) continue;
      const s = Math.sqrt(d2) + dot * 4;
      if (s < bs) { bs = s; best = c; }
    }
    return best;
  }
}

function pushBox(p, r, o) {
  const qx = clamp(p.x, o.x0, o.x1), qz = clamp(p.z, o.z0, o.z1);
  const dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = qx + dx / d * r; p.z = qz + dz / d * r; }
  else { // inside: push out along the smallest axis
    const pens = [p.x - o.x0, o.x1 - p.x, p.z - o.z0, o.z1 - p.z];
    const m = Math.min(...pens), k = pens.indexOf(m);
    if (k === 0) p.x = o.x0 - r; else if (k === 1) p.x = o.x1 + r; else if (k === 2) p.z = o.z0 - r; else p.z = o.z1 + r;
  }
  return true;
}
function rayBox(ox, oy, oz, dx, dy, dz, o) {
  let tmin = -Infinity, tmax = Infinity;
  const ax = [[ox, dx, o.x0, o.x1], [oy, dy, o.y0, o.y1], [oz, dz, o.z0, o.z1]];
  for (const [p, d, lo, hi] of ax) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return -1; continue; }
    let t1 = (lo - p) / d, t2 = (hi - p) / d;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  return tmin >= 0 ? tmin : 0;
}
function rayCyl(ox, oy, oz, dx, dy, dz, o) {
  const fx = ox - o.x, fz = oz - o.z;
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return -1;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - o.r * o.r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  let t = (-b - s) / (2 * a);
  if (t < 0) t = (-b + s) / (2 * a);
  if (t < 0) return -1;
  const y = oy + dy * t;
  if (y < o.y0 || y > o.y1) return -1;
  return t;
}

// The world modules add their methods to World (nav.js last: it replaces nothing, but builds on all).
Object.assign(World.prototype, Terrain, Structures, Meshes, SECTOR, NAVIGATION);
