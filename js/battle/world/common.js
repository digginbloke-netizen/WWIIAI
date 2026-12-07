// World dimensions and geometry batching, shared by the world modules.
import * as THREE from 'three';

// World dimensions: a mission sector is a full square kilometre.
export const HALF = 500;      // playable half-extent (m)
export const EXT = 580;              // terrain half-extent (the playable area plus a border)
export const SZ = HALF / 118;        // scale factor for vegetation density
export const HS = 4;                 // height grid spacing
export const HN = (EXT * 2) / HS + 1;
export const CS = 8;                 // spatial hash cell
export const CN = Math.ceil((EXT * 2) / CS);
export const NAV = 4;         // nav cell size
export const NN = Math.ceil((HALF * 2) / NAV);
export const CHUNK = 128;     // render chunk size for culling
export function dims() { return { HALF, EXT, HS, HN, NAV, NN, CS, CN }; }

// --- geometry batching (one draw call per material) ---
export class Batch {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.idx = []; this.n = 0; }
  quad(a, b, c, d, n, uvs) {
    const s = this.n;
    for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); }
    for (const u of uvs) this.uv.push(u[0], u[1]);
    this.idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
    this.n += 4;
  }
  tri(a, b, c, uvs) {
    const s = this.n;
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const l = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0] / l, n[1] / l, n[2] / l); }
    for (const u of uvs) this.uv.push(u[0], u[1]);
    this.idx.push(s, s + 1, s + 2);
    this.n += 3;
  }
  // world-scaled UV box; us = horizontal meters per texture repeat, vs = vertical
  box(x0, y0, z0, x1, y1, z1, us = 4, vs = 3, top = true) {
    const W = (x1 - x0) / us, D = (z1 - z0) / us, H = (y1 - y0) / vs;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[0, 0], [W, 0], [W, H], [0, H]]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[0, 0], [W, 0], [W, H], [0, H]]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[0, 0], [D, 0], [D, H], [0, H]]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[0, 0], [D, 0], [D, H], [0, H]]);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[0, 0], [W, 0], [W, D], [0, D]]);
  }
  // same, but UVs anchored to world coordinates so neighbouring pieces of a wall line up
  boxW(x0, y0, z0, x1, y1, z1, us = 4, vs = 3, top = true, bottom = false) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0 / us, y0 / vs], [x1 / us, y0 / vs], [x1 / us, y1 / vs], [x0 / us, y1 / vs]]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[-x1 / us, y0 / vs], [-x0 / us, y0 / vs], [-x0 / us, y1 / vs], [-x1 / us, y1 / vs]]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[-z1 / us, y0 / vs], [-z0 / us, y0 / vs], [-z0 / us, y1 / vs], [-z1 / us, y1 / vs]]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0 / us, y0 / vs], [z1 / us, y0 / vs], [z1 / us, y1 / vs], [z0 / us, y1 / vs]]);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0 / us, z1 / us], [x1 / us, z1 / us], [x1 / us, z0 / us], [x0 / us, z0 / us]]);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0 / us, z0 / us], [x1 / us, z0 / us], [x1 / us, z1 / us], [x0 / us, z1 / us]]);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
}
