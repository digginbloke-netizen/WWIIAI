// Turning the world into things to draw: materials, the batched walls and roofs, and instanced
// props (trees, hedges, sandbags, rocks, logs, hay, wrecks, hedgehogs, bushes, grass, clutter).
import * as THREE from 'three';
import { tex, photo, photoWall, hasPhoto } from '../textures.js';
import * as M from '../models.js';
import { EXT, SZ, CHUNK } from './common.js';

export const Meshes = {
  // Turn the world's geometry batches and props into meshes, one step per kind of thing. The steps
  // run in a fixed order because the random rolls that place props have to stay in that order for
  // a seed to always look the same. K carries the shared materials and helpers between the steps.
  _buildMeshes() {
    const K = { winter: this.cfg.winter || this.cfg.weather === 'snow', r: this.rng };
    K.L = (map, color = 0xffffff) => new THREE.MeshLambertMaterial({ map, color });
    K.mats = this._materials(K);
    this._batchMeshes(K.mats);
    K.inst = this._instancer();
    K.byMat = (name) => this.obstacles.filter((o) => o.type === 'box' && o.mat === name);
    K.VC = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.photoMats ? photo('rust', 'diff', { gray: 0.8, contrast: 1.4 }) : null });
    this._treeMeshes(K);
    this._hedgeMeshes(K);
    this._sandbagMeshes(K);
    this._rockMeshes(K);
    this._logHayMeshes(K);
    this._wreckMeshes(K);
    this._hedgehogMeshes(K);
    this._groundCover(K);
    this._buildClutterMeshes(K.inst, K.mats);
    if (this.assets) this._buildAssetMeshes();
  },

  // materials for everything built from batches: photo textures when available, else generated ones
  _materials(K) {
    const { winter, L } = K;
    const mats = {
      wall: L(tex('wall')), wall2: L(tex('wall', { color: '#a59a8a', shutter: '#5a4535' })), wall3: L(tex('wall', { color: '#c9bda0', shutter: '#3e5560' })),
      stonewall: L(tex('wall', { color: '#8c877c', shutter: '#4a3a2a' })),
      roof: L(tex('roof')), roof2: L(tex('roof', { color: '#4e4a48' })),
      sandbag: L(tex('sandbag')), hedge: L(tex('hedge')), concrete: L(tex('concrete')), wood: L(tex('wood')),
      stone: L(tex('stone')), rock: L(tex('stone'), 0x9a968e), rubble: L(tex('stone'), 0x8f8577), log: L(tex('bark')),
      wall_p: L(tex('wall', { plain: true })), wall2_p: L(tex('wall', { color: '#a59a8a', plain: true })), wall3_p: L(tex('wall', { color: '#c9bda0', plain: true })),
      stonewall_p: L(tex('wall', { color: '#8c877c', plain: true })),
      boards: L(tex('wood'), 0xb09a80), frame: L(tex('wood'), 0x7a6650), shutter: L(tex('wood'), 0x5f7a52),
      hay: L(tex('wood'), 0xd8c070), wreck: L(tex('concrete'), 0x3a3a34), earth: L(tex('ground'), 0x6a5a44), revet: L(tex('wood'), 0x8a7860), shadow: new THREE.MeshBasicMaterial({ color: 0x17140f }),
    };
    if (hasPhoto('plaster')) {
      const PW = (key, o, color = 0xffffff) => { const w = photoWall(key, o); const m = new THREE.MeshLambertMaterial({ map: w.map, normalMap: w.normalMap, color }); return m; };
      const PM = (key, color = 0xffffff, repeat, nscale = 1) => {
        const m = new THREE.MeshLambertMaterial({ map: photo(key, 'diff'), normalMap: photo(key, 'nor'), color });
        m.normalScale.set(nscale, nscale); return m;
      };
      Object.assign(mats, {
        wall: PW('plaster', { shutter: 'rgba(70,95,60,0.6)' }), wall2: PW('brick', { shutter: 'rgba(90,60,40,0.6)', metres: 2 }),
        wall3: PW('plasterstone', { shutter: 'rgba(60,85,100,0.6)' }), stonewall: PW('stonewall', { shutter: 'rgba(80,60,40,0.6)' }),
        wall_p: PW('plaster', { plain: true }), wall2_p: PW('brick', { metres: 2, plain: true }), wall3_p: PW('plasterstone', { plain: true }), stonewall_p: PW('stonewall', { plain: true }),
        boards: PM('planks', 0xc8b49a), frame: PM('planks', 0x8a7458), shutter: PM('planks', 0x6f8f60),
        roof: PM('roof'), roof2: PM('roof2'), concrete: PM('concrete'), wood: PM('planks'), stone: PM('stonewall', 0xd8d4cc),
        rock: PM('rock', 0xc8c4bc), rubble: PM('stonewall', 0xb8aea0), log: PM('bark'),
        hedge: new THREE.MeshLambertMaterial({ map: photo('leaves', 'diff', { gray: 0.8, contrast: 1.4 }), normalMap: photo('leaves', 'nor'), color: 0x55703c }),
        wreck: PM('rust', 0x8a8070), sandbag: PM('hessian', 0xd8c8a0), earth: PM('dirt', 0xc0ae94), revet: PM('planks', 0x9c8870),
      });
      this.photoMats = true;
    }
    if (winter) { mats.roof.color.set(0xe8eef4); mats.roof2.color.set(0xe8eef4); mats.hedge.color.set(0xb8c4b0); }
    // roofs are seen from below at the eaves; house interiors in shade shouldn't go pitch black
    mats.roof.side = THREE.DoubleSide; mats.roof2.side = THREE.DoubleSide;
    for (const k of ['wall_p', 'wall2_p', 'wall3_p', 'stonewall_p', 'boards']) { mats[k].emissive.set(0x2c2824); mats[k].emissiveMap = mats[k].map; }
    // old graphics cards: no normal maps anywhere
    if (!this.q.normals) for (const m of Object.values(mats)) if (m.normalMap) { m.normalMap = null; m.needsUpdate = true; }
    this.mats = mats;
    return mats;
  },

  // one mesh per material and chunk for walls, roofs, floors and the like
  _batchMeshes(mats) {
    // these obstacle types are drawn as organic instanced props instead of textured boxes
    const PROP = new Set(['sandbag', 'rock', 'log', 'hay', 'wreck', 'rubble']);
    for (const [k, b] of Object.entries(this.batches)) {
      const name = k.split('#')[0];
      if (!b.n || PROP.has(name)) continue;
      this.scene.add(b.mesh(mats[name] || mats.concrete));
    }
  },

  // inst(geo, mat, items): instanced meshes, one per chunk, items = [{x,y,z, rx,ry,rz, sx,sy,sz, c?, v?}]
  _instancer() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const col = new THREE.Color();
    // Instanced helper: items = [{x,y,z, rx,ry,rz, sx,sy,sz, c?}]
    const instImpl = (geo, mat, items, shadow = true, lodDist = 0) => {
      if (!items.length) return null;
      // one instanced mesh per chunk: frustum culling and distance fading work per tile
      const groups = new Map();
      for (const it of items) {
        const key = Math.floor((it.x + EXT) / CHUNK) * 1000 + Math.floor((it.z + EXT) / CHUNK);
        (groups.get(key) || groups.set(key, []).get(key)).push(it);
      }
      for (const [key, list] of groups) {
        const im = build(list);
        im.computeBoundingSphere();
        if (lodDist) this.lod.push({ mesh: im, x: (Math.floor(key / 1000) + 0.5) * CHUNK - EXT, z: ((key % 1000) + 0.5) * CHUNK - EXT, d: lodDist });
      }
      return null;
    };
    const build = (items) => {
      const geo = this._instGeo, mat = this._instMat, shadow = this._instShadow;
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, k) => {
        e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e);
        p.set(it.x, it.y, it.z); s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
        m.compose(p, q, s); im.setMatrixAt(k, m);
        if (it.c !== undefined) { col.setHex(it.c); if (it.v) col.multiplyScalar(it.v); im.setColorAt(k, col); }
      });
      im.castShadow = shadow; im.receiveShadow = true;
      this.scene.add(im);
      return im;
    };
    return (geo, mat, items, shadow = true, lodDist = 0) => { this._instGeo = geo; this._instMat = mat; this._instShadow = shadow; return instImpl(geo, mat, items, shadow, lodDist); };
  },

  // tree trunks and crowns
  _treeMeshes(K) {
    const { winter, L, mats, inst } = K;
    const pines = this.trees.filter((t) => t.kind === 'pine'), oaks = this.trees.filter((t) => t.kind === 'oak');
    const barkMat = this.photoMats ? mats.log : L(tex('bark'));
    inst(M.trunkGeometry(), barkMat, this.trees.map((t) => ({ x: t.x, y: t.y - 0.3, z: t.z, ry: t.rot, sx: t.s, sy: (t.kind === 'pine' ? 3.4 : 4.2) * t.s, sz: t.s })));
    const leafTex = hasPhoto('leaves') ? photo('leaves', 'diff', { gray: 0.88, contrast: 1.5 }) : null;
    const pineMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex || tex('leaves', { color: '#b0b0b0' }) });
    const oakMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex || tex('leaves', { color: '#b8b8b8' }) });
    if (winter) { pineMat.color.set(0xa8b0ac); oakMat.color.set(0x8a7c66); }
    const tint = (t) => 0.85 + ((t.rot * 1000) % 1) * 0.3;
    inst(M.pineGeometry(), pineMat, pines.map((t) => ({ x: t.x, y: t.y - 0.3, z: t.z, ry: t.rot, sx: t.s, sy: t.s * (0.9 + (t.rot % 1) * 0.3), sz: t.s, c: 0xffffff, v: tint(t) })));
    inst(M.oakGeometry(), oakMat, oaks.map((t) => ({ x: t.x, y: t.y - 0.3, z: t.z, ry: t.rot, sx: t.s, sy: t.s * (0.9 + (t.rot % 1) * 0.3), sz: t.s, c: 0xffffff, v: tint(t) })));

    K.barkMat = barkMat; K.leafTex = leafTex;
  },

  // hedgerows: irregular foliage masses over the solid core
  _hedgeMeshes(K) {
    const { winter, r, inst, byMat, leafTex } = K;
    const leafMat = new THREE.MeshLambertMaterial({ map: leafTex || tex('leaves', { color: '#c0c0c0' }) });
    const blob = M.blobGeometry(1, 3, 0.3);
    const hedgeBlobs = [];
    const greens = winter ? [0x7d8577, 0x6f7768, 0x8a917f] : [0x34502a, 0x3d5c2e, 0x2e4824, 0x456632];
    for (const o of byMat('hedge')) {
      const alongX = o.x1 - o.x0 > o.z1 - o.z0;
      const L0 = alongX ? o.x0 : o.z0, L1 = alongX ? o.x1 : o.z1;
      const cA = alongX ? (o.z0 + o.z1) / 2 : (o.x0 + o.x1) / 2;
      for (let t = L0 + 0.5; t < L1 - 0.3; t += 1.15 + r() * 0.3) {
        const off = (r() - 0.5) * 0.5;
        const g = this.H(alongX ? t : cA, alongX ? cA : t);
        const top = o.y1;
        const rad = 0.8 + r() * 0.35;
        const x = alongX ? t : cA + off, z = alongX ? cA + off : t;
        hedgeBlobs.push({ x, y: top - 0.35 + r() * 0.3, z, ry: r() * 6, sx: rad, sy: rad * (0.7 + r() * 0.3), sz: rad, c: greens[(r() * greens.length) | 0] });
        if (r() < 0.55) {
          const side = r() < 0.5 ? -1 : 1, sr = 0.55 + r() * 0.3;
          const sx = alongX ? t : cA + side * 0.75, sz = alongX ? cA + side * 0.75 : t;
          hedgeBlobs.push({ x: sx, y: g + 0.5 + r() * 0.8, z: sz, ry: r() * 6, sx: sr, sy: sr, sz: sr, c: greens[(r() * greens.length) | 0] });
        }
      }
    }
    inst(blob, leafMat, hedgeBlobs);

    K.leafMat = leafMat; K.blob = blob; K.greens = greens;
  },

  // sandbags: stacked pillow-shaped bags
  _sandbagMeshes(K) {
    const { winter, L, r, inst, byMat } = K;
    const bagGeo = M.sandbagGeometry();
    const bags = [];
    const bagCols = winter ? [0xb8b0a0, 0xa8a090] : [0xa8956a, 0x9c8a60, 0xb09d72, 0x948259];
    for (const o of byMat('sandbag')) {
      const alongX = o.x1 - o.x0 >= o.z1 - o.z0;
      const L0 = alongX ? o.x0 : o.z0, L1 = alongX ? o.x1 : o.z1;
      const cA = alongX ? (o.z0 + o.z1) / 2 : (o.x0 + o.x1) / 2;
      const g0 = this.H((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2);
      const rows = Math.max(1, Math.round((o.y1 - g0) / 0.21));
      for (let row = 0; row < rows; row++) {
        const stag = (row % 2) * 0.21;
        for (let t = L0 + 0.22 + stag; t <= L1 - 0.18; t += 0.43) {
          const x = alongX ? t : cA, z = alongX ? cA : t;
          const g = Math.max(this.H(x, z), g0 - 0.3);
          bags.push({ x: x + (r() - 0.5) * 0.04, y: g + 0.1 + row * 0.205, z: z + (r() - 0.5) * 0.04,
            ry: (alongX ? Math.PI / 2 : 0) + (r() - 0.5) * 0.15, rz: (r() - 0.5) * 0.08,
            sx: 0.21, sy: 0.115, sz: 0.36, c: bagCols[(r() * bagCols.length) | 0] });
        }
      }
    }
    inst(bagGeo, this.photoMats ? new THREE.MeshLambertMaterial({ map: photo('hessian', 'diff', { gray: 0.82, contrast: 1.2 }), normalMap: photo('hessian', 'nor') }) : L(tex('sandbag')), bags);
  },

  // rocks and rubble
  _rockMeshes(K) {
    const { winter, r, inst, byMat } = K;
    const rockGeo = M.blobGeometry(1, 7, 0.35);
    const rockMat = new THREE.MeshLambertMaterial({ map: this.photoMats ? photo('rock', 'diff', { gray: 0.75 }) : tex('stone'), normalMap: this.photoMats ? photo('rock', 'nor') : null, flatShading: true });
    const rocks = [];
    for (const o of byMat('rock')) {
      const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, g = this.H(cx, cz), h = o.y1 - g;
      rocks.push({ x: cx, y: g + h * 0.3, z: cz, rx: r() * 0.4, ry: r() * 6, sx: (o.x1 - o.x0) * 0.6, sy: h * 0.75, sz: (o.z1 - o.z0) * 0.6, c: winter ? 0xd0d4d8 : 0xa09a90, v: 0.8 + r() * 0.3 });
    }
    for (const o of byMat('rubble')) {
      const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, g = this.H(cx, cz), h = o.y1 - g;
      for (let k = 0; k < 4; k++) {
        const sc = 0.4 + r() * 0.5;
        rocks.push({ x: cx + (r() - 0.5) * (o.x1 - o.x0) * 0.7, y: g + h * (0.15 + r() * 0.35), z: cz + (r() - 0.5) * (o.z1 - o.z0) * 0.7, rx: r() * 3, ry: r() * 6, sx: sc * 1.3, sy: sc * h * 0.8, sz: sc, c: 0x9a8c7a, v: 0.75 + r() * 0.35 });
      }
    }
    inst(rockGeo, rockMat, rocks);
  },

  // logs and hay bales
  _logHayMeshes(K) {
    const { L, r, inst, byMat, barkMat } = K;
    const logGeo = new THREE.CylinderGeometry(1, 1, 1, 9); logGeo.rotateZ(Math.PI / 2);
    inst(logGeo, barkMat, byMat('log').map((o) => {
      const alongX = o.x1 - o.x0 > o.z1 - o.z0, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
      return { x: cx, y: this.H(cx, cz) + 0.3, z: cz, ry: alongX ? 0 : Math.PI / 2, sx: (alongX ? o.x1 - o.x0 : o.z1 - o.z0), sy: 0.38, sz: 0.38 };
    }));
    const hayGeo = new THREE.CylinderGeometry(0.8, 0.8, 1.2, 14); hayGeo.rotateX(Math.PI / 2);
    inst(hayGeo, L(tex('hedge'), 0xf0d890), byMat('hay').flatMap((o) => {
      const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, g = this.H(cx, cz), ry = r() * Math.PI;
      return [{ x: cx, y: g + 0.75, z: cz, ry }, ...(r() < 0.5 ? [{ x: cx, y: g + 1.95, z: cz, ry: ry + 0.4, sx: 0.9, sy: 0.9, sz: 0.9 }] : [])];
    }));
  },

  // burnt-out tank wrecks
  _wreckMeshes(K) {
    const { r, inst, VC } = K;
    inst(M.tankWreckGeometry(), VC, this.wrecks.map((w) => ({ x: w.x, y: w.y - 0.15, z: w.z, ry: (w.along ? 0 : Math.PI / 2) + (r() < 0.5 ? Math.PI : 0), rz: (r() - 0.5) * 0.06 })));
  },

  // Czech hedgehogs (beach and road obstacles)
  _hedgehogMeshes(K) {
    const { inst } = K;
    if (this.hedgehogs.length) {
      const beam = new THREE.BoxGeometry(2.2, 0.16, 0.16);
      const hh = [];
      for (const [x, y, z, a] of this.hedgehogs) for (let b = 0; b < 3; b++) {
        hh.push({ x, y: y + 0.55, z, rx: b === 0 ? 0.6 : b === 1 ? -0.6 : 0, ry: a + b * 2.1, rz: b === 2 ? 0.7 : 0.4 });
      }
      inst(beam, new THREE.MeshLambertMaterial({ color: 0x3b3430 }), hh);
    }
  },

  // bushes and grass tufts over the open ground
  _groundCover(K) {
    const { winter, r, inst, leafMat, blob, greens } = K;
    const terr = this.cfg.terrain;
    if (terr !== 'city') {
      const bushes = [];
      for (let i = 0; i < 3000 && bushes.length < 550 * SZ * SZ * this.q.clutter; i++) {
        const x = (r() - 0.5) * 236 * SZ, z = (r() - 0.5) * 236 * SZ;
        if (this.water && z - this.waterOffset() > 18) continue; // nothing green on the sand
        if (!this.boxFree(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0) || !this.isClear(x, z, 1)) continue;
        const sc = 0.45 + r() * 0.8;
        bushes.push({ x, y: this.H(x, z) + sc * 0.25, z, ry: r() * 6, sx: sc * 1.3, sy: sc * 0.85, sz: sc * 1.3, c: greens[(r() * greens.length) | 0] });
      }
      inst(blob, leafMat, bushes, this.q.shadows > 0, this.q.level === 'potato' ? 200 : 360);
    }
    if (!winter && terr !== 'city') {
      // unlit so both sides of each blade read the same; tinted to sit with the lit ground
      const gmat = new THREE.MeshBasicMaterial({ map: M.grassTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: terr === 'forest' ? 0x6e745c : 0x8c9472 });
      const tufts = [];
      const N = Math.round((terr === 'town' ? 3000 : 7000) * SZ * 1.3 * this.q.clutter);
      for (let i = 0; i < N * 2 && tufts.length < N; i++) {
        const x = (r() - 0.5) * 250 * SZ, z = (r() - 0.5) * 250 * SZ;
        if (this.water && z - this.waterOffset() > 18) continue;
        if (!this.boxFree(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0)) continue;
        const sc = 0.7 + r() * 0.9;
        tufts.push({ x, y: this.H(x, z) - 0.03, z, ry: r() * 6, sx: sc, sy: sc * (0.8 + r() * 0.6), sz: sc });
      }
      inst(M.grassGeometry(), gmat, tufts, false, this.q.level === 'potato' ? 70 : this.q.level === 'low' ? 100 : 140);
    }
  },

  _buildClutterMeshes(inst, mats) {
    const winter = this.cfg.winter || this.cfg.weather === 'snow';
    const wood = this.photoMats ? mats.log : new THREE.MeshLambertMaterial({ color: 0x4a3a2a });
    // telegraph poles with crossbars and sagging wires
    if (this.poles.length) {
      const pole = new THREE.CylinderGeometry(0.1, 0.14, 7.5, 7); pole.translate(0, 3.75, 0);
      inst(pole, wood, this.poles.map((p) => ({ x: p.x, y: this.H(p.x, p.z) - 0.3, z: p.z, rz: p.tilt })));
      const bar = new THREE.BoxGeometry(1.8, 0.1, 0.1);
      inst(bar, wood, this.poles.map((p) => ({ x: p.x + Math.sin(-p.tilt) * 6.7, y: this.H(p.x, p.z) - 0.3 + Math.cos(p.tilt) * 6.7, z: p.z, rz: p.tilt })));
      const pts = [];
      for (let i = 0; i + 1 < this.poles.length; i++) {
        const a = this.poles[i], b = this.poles[i + 1];
        if (Math.abs(a.tilt) > 0.2 || Math.abs(b.tilt) > 0.2) continue; // downed pole: wires cut
        for (const off of [-0.75, 0, 0.75]) {
          const ya = this.H(a.x, a.z) + 6.45, yb = this.H(b.x, b.z) + 6.45;
          const N = 10;
          for (let k = 0; k < N; k++) {
            const t0 = k / N, t1 = (k + 1) / N;
            const sag = (u) => 4 * u * (1 - u) * 0.9;
            pts.push(a.x + off + (b.x - a.x) * t0, ya + (yb - ya) * t0 - sag(t0), a.z + (b.z - a.z) * t0);
            pts.push(a.x + off + (b.x - a.x) * t1, ya + (yb - ya) * t1 - sag(t1), a.z + (b.z - a.z) * t1);
          }
        }
      }
      if (pts.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        this.scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a1a1a })));
      }
    }
    // fences
    if (this.fencePosts.length) {
      const post = new THREE.CylinderGeometry(0.06, 0.07, 1.25, 6); post.translate(0, 0.55, 0);
      inst(post, wood, this.fencePosts.map((p) => ({ x: p.x, y: this.H(p.x, p.z), z: p.z, rx: p.lean, rz: -p.lean })));
      const rail = new THREE.BoxGeometry(1, 0.07, 0.05);
      const rails = [];
      for (const f of this.fenceRails) {
        const y = this.H(f.x, f.z);
        rails.push({ x: f.x, y: y + 0.85, z: f.z, ry: f.along ? 0 : Math.PI / 2, sx: f.len });
        if (!f.broken) rails.push({ x: f.x, y: y + 0.45, z: f.z, ry: f.along ? 0 : Math.PI / 2, sx: f.len });
        else rails.push({ x: f.x, y: y + 0.3, z: f.z, ry: f.along ? 0 : Math.PI / 2, rz: 0.4, sx: f.len * 0.8 });
      }
      inst(rail, wood, rails);
    }
    // railway tracks (rail yard raids)
    if (this.rails && this.rails.length) {
      const sleepers = [], rails = [];
      for (const t of this.rails) {
        for (let x = t.x0; x < t.x1; x += 0.8) sleepers.push({ x, y: this.H(x, t.z) + 0.06, z: t.z, sx: 0.25, sy: 0.12, sz: 2.6 });
        for (const o of [-0.72, 0.72]) rails.push({ x: (t.x0 + t.x1) / 2, y: this.H((t.x0 + t.x1) / 2, t.z) + 0.2, z: t.z + o, sx: t.x1 - t.x0, sy: 0.12, sz: 0.08 });
      }
      inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x3a2c20 }), sleepers, false);
      inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x55504a, metalness: 0.7, roughness: 0.4 }), rails, false);
    }
    // barbed wire coils on X-shaped stakes
    if (this.wire.length) {
      const coil = new THREE.TorusGeometry(0.42, 0.012, 3, 14);
      const items = [], stakes = [];
      for (const w of this.wire) {
        const ang = Math.atan2(w.z1 - w.z0, w.x1 - w.x0);
        for (let d = 0; d < w.L; d += 0.32) {
          const x = w.x0 + Math.cos(ang) * d, z = w.z0 + Math.sin(ang) * d;
          items.push({ x, y: this.H(x, z) + 0.42, z, ry: -ang + Math.PI / 2 + (Math.random() - 0.5) * 0.3, rx: (Math.random() - 0.5) * 0.3 });
        }
        for (let d = 0; d < w.L; d += 3) {
          const x = w.x0 + Math.cos(ang) * d, z = w.z0 + Math.sin(ang) * d;
          stakes.push({ x, y: this.H(x, z) + 0.5, z, ry: -ang, rz: 0.5 }, { x, y: this.H(x, z) + 0.5, z, ry: -ang, rz: -0.5 });
        }
      }
      const metal = new THREE.MeshLambertMaterial({ color: winter ? 0x3a3a3a : 0x2a2622 });
      inst(coil, metal, items, false);
      const stake = new THREE.BoxGeometry(0.05, 1.3, 0.05);
      inst(stake, wood, stakes);
    }
  },
};
