// Everything placed on the map: walk-in houses, bunkers, sandbag walls, strongpoints, hedgerows,
// trees, wrecks, hedgehogs, and the enemy assets the Rangers go after.
import * as THREE from 'three';
import { clamp } from '../../util.js';
import * as M from '../models.js';
import { HALF } from './common.js';

export const Structures = {
  // A walk-in house: walls with door and window openings, floors, stairs, roof, and the record the
  // AI uses to enter it and fight from its windows. Returns false if there's no room for it.
  // Each step below adds what it works out to H, the house's shared measurements and helpers.
  house(cx, cz, w, d, floors, style = {}) {
    this.at(cx, cz);
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    if (!this.boxFree(x0, z0, x1, z1, 1.5)) return false;
    const H = this._houseFrame(cx, cz, w, d, floors, style, x0, x1, z0, z1);
    this._houseFrontDoor(H);
    this._houseStairs(H);
    this._houseBackDoor(H);
    this._houseWindows(H);
    this._houseWalls(H);
    this._houseDoorsteps(H);
    this._houseFloors(H);
    this._houseRoof(H);
    this._houseRecord(H);
    return true;
  },

  // footprint, floor height, materials, and part() / deco() for solid and decorative boxes
  _houseFrame(cx, cz, w, d, floors, style, x0, x1, z0, z1) {
    const r = this.rng;
    const hs = [this.H(x0, z0), this.H(x1, z0), this.H(x0, z1), this.H(x1, z1), this.H(cx, cz)];
    const floor = Math.max(...hs) + 0.12, base = Math.min(...hs) - 0.6;
    const ruined = !!style.ruined;
    const wallMat = style.wall || 'wall', plain = wallMat === 'wood' ? 'wood' : wallMat + '_p';
    const T = 0.3;
    const ix0 = x0 + T, ix1 = x1 - T, iz0 = z0 + T, iz1 = z1 - T;
    const parts = [];
    const part = (bx0, by0, bz0, bx1, by1, bz1, mat, us = 4, vs = 3, top = true, bottom = false) => {
      if (bx1 - bx0 < 0.01 || by1 - by0 < 0.01 || bz1 - bz0 < 0.01) return;
      parts.push({ type: 'box', x0: bx0, x1: bx1, z0: bz0, z1: bz1, y0: by0, y1: by1 });
      if (mat) this.batch(mat).boxW(bx0, by0, bz0, bx1, by1, bz1, us, vs, top, bottom);
    };
    const deco = (mat, bx0, by0, bz0, bx1, by1, bz1, us = 2, vs = 2) => this.batch(mat).boxW(bx0, by0, bz0, bx1, by1, bz1, us, vs, true, true);
    return { cx, cz, w, d, floors, style, x0, x1, z0, z1, r, floor, base, ruined, wallMat, plain, T, ix0, ix1, iz0, iz1, parts, part, deco };
  },

  // the door side: a wall with open ground in front of it (long walls preferred)
  _houseFrontDoor(H) {
    const { w, d, x0, x1, z0, z1, iz0, iz1, T, r } = H;
    const wallDef = (s) => s === 0 ? { s, A: 'x', a0: x0, a1: x1, c0: z0, c1: z0 + T, n: -1 }
      : s === 1 ? { s, A: 'x', a0: x0, a1: x1, c0: z1 - T, c1: z1, n: 1 }
        : s === 2 ? { s, A: 'z', a0: iz0, a1: iz1, c0: x0, c1: x0 + T, n: -1 }
          : { s, A: 'z', a0: iz0, a1: iz1, c0: x1 - T, c1: x1, n: 1 };
    const walls = [0, 1, 2, 3].map(wallDef);
    for (const W of walls) { W.outer = W.n < 0 ? W.c0 : W.c1; W.inner = W.n < 0 ? W.c1 : W.c0; W.cols = []; }
    const wpt = (W, a, off) => (W.A === 'x' ? { x: a, z: W.outer + W.n * off } : { x: W.outer + W.n * off, z: a });
    const doorPos = (W) => { const m = (W.a0 + W.a1) / 2, L = W.a1 - W.a0; return clamp(m + (r() - 0.5) * L * 0.4, W.a0 + 1.1, W.a1 - 1.1); };
    let best = null;
    for (const W of walls) {
      const pd = doorPos(W), o = wpt(W, pd, 1.8);
      const free = this.boxFree(o.x - 1, o.z - 1, o.x + 1, o.z + 1, 0.2) && Math.abs(o.x) < HALF - 4 && Math.abs(o.z) < HALF - 4;
      const long = W.a1 - W.a0 >= (W.A === 'x' ? d : w) - 0.01;
      const s = (free ? 10 : 0) + (long ? 3 : 0) + r() * 4;
      if (!best || s > best.s) best = { s, W, pd };
    }
    const DW = best.W, back = walls[DW.s ^ 1];
    const doors = [];
    const addDoor = (W, pd) => {
      W.cols.push({ c: pd, wd: 1.2, door: true });
      doors.push({ W, c: pd, o: wpt(W, pd, 1.4), d: wpt(W, pd, -T - 0.8), ok: true });
    };
    addDoor(DW, best.pd);
    Object.assign(H, { walls, wpt, doorPos, best, DW, back, doors, addDoor });
  },

  // stairs along the back wall, at the end away from the door (two storeys, if there is room)
  _houseStairs(H) {
    const { floors, ruined, ix0, ix1, iz0, iz1, DW, back, best } = H;
    let lv = ruined ? 1 : Math.min(floors, 2);
    const A = DW.A;
    const ia0 = A === 'x' ? ix0 : iz0, ia1 = A === 'x' ? ix1 : iz1;
    const depth = A === 'x' ? iz1 - iz0 : ix1 - ix0;
    const bi = back.inner, sg = -back.n; // across coordinate: distance from the back wall's inner face
    const P = (a, c) => (A === 'x' ? { x: a, z: bi + sg * c } : { x: bi + sg * c, z: a });
    const R = (a0, a1, c0, c1) => { const p = P(a0, c0), q = P(a1, c1); return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z) }; };
    let stair = null;
    if (lv === 2 && ia1 - ia0 >= 5.0 && depth >= 3.2) {
      const low = best.pd >= (ia0 + ia1) / 2;
      const sa0 = low ? ia0 : ia1 - 3.0, sa1 = sa0 + 3.0;
      const footA = low ? sa1 + 0.6 : sa0 - 0.6, topA = low ? sa0 + 0.2 : sa1 - 0.2, landA = low ? sa0 + 0.5 : sa1 - 0.5;
      stair = { sa0, sa1, low, rect: R(sa0, sa1, 0, 1.0), hole: R(sa0 - 0.05, sa1 + 0.05, 0, 1.05),
        F: { ...P(footA, 0.5), direct: true }, S: { ...P(topA, 0.5), direct: true }, T: { ...P(landA, 1.65), direct: true } };
    } else if (lv === 2) lv = 1;
    Object.assign(H, { lv, ia0, ia1, depth, R, stair });
  },

  // a back door when it doesn't clash with the stairs
  _houseBackDoor(H) {
    const { r, stair, ia0, ia1, doorPos, back, addDoor } = H;
    // a back door when it doesn't clash with the stairs
    if (r() < 0.55) {
      const pb = stair ? (stair.low ? ia1 - 1.2 : ia0 + 1.2) : doorPos(back);
      const clash = stair && (stair.low ? pb - 0.6 < stair.sa1 + 1.3 : pb + 0.6 > stair.sa0 - 1.3);
      if (!clash) addDoor(back, pb);
    }
  },

  // windows spaced along every wall, clear of the doors
  _houseWindows(H) {
    const { walls } = H;
    for (const W of walls) {
      const L = W.a1 - W.a0, n = Math.max(1, Math.round(L / 3));
      for (let k = 0; k < n; k++) {
        const c = W.a0 + (k + 0.5) * L / n;
        if (c - W.a0 < 1.0 || W.a1 - c < 1.0) continue;
        if (W.cols.some((o) => Math.abs(o.c - c) < 1.55)) continue;
        W.cols.push({ c, wd: 1.0 });
      }
      W.cols.sort((a, b) => a.c - b.c);
    }
  },

  // walls between the openings (broken off if ruined), frames, sills, shutters and the firing posts inside each window
  _houseWalls(H) {
    const { floor, base, lv, floors, ruined, plain, T, r, part, deco, walls } = H;
    const hTop = floor + lv * 3;
    const gapsOf = (col) => {
      const g = [];
      for (let L = 0; L < lv; L++) g.push(L === 0 && col.door ? [floor, floor + 2.15] : [floor + 3 * L + 0.9, floor + 3 * L + 2.0]);
      return g;
    };
    // ruined walls: broken off at uneven heights
    const ruinTop = () => floor + 1.3 + r() * (Math.min(floors, 2) * 3 * 0.85 - 1.3);
    const wallBox = (W, aLo, aHi, yLo, yHi) => {
      if (W.A === 'x') part(aLo, yLo, W.c0, aHi, yHi, W.c1, plain, 4, 3, true, true);
      else part(W.c0, yLo, aLo, W.c1, yHi, aHi, plain, 4, 3, true, true);
    };
    const across = (W, oIn, oOut) => { const a = W.outer - W.n * oIn, b = W.outer + W.n * oOut; return [Math.min(a, b), Math.max(a, b)]; };
    const dbox = (W, mat, aLo, aHi, yLo, yHi, oIn, oOut) => {
      const [c0, c1] = across(W, oIn, oOut);
      if (W.A === 'x') deco(mat, aLo, yLo, c0, aHi, yHi, c1); else deco(mat, c0, yLo, aLo, c1, yHi, aHi);
    };
    const posts = [];
    for (const W of walls) {
      let cur = W.a0;
      const pier = (a, b) => {
        if (b - a < 0.02) return;
        const pt = ruined ? ruinTop() : hTop;
        wallBox(W, a, b, base, pt);
        dbox(W, 'stone', a, b, base, floor + 0.45, 0.1, 0.05);
      };
      for (const col of W.cols) {
        const ca = col.c - col.wd / 2, cb = col.c + col.wd / 2;
        pier(cur, ca);
        const pt = ruined ? Math.max(ruinTop(), col.door ? floor + 2.5 : floor + 1.2) : hTop;
        let y = base;
        const gaps = gapsOf(col).filter((g) => g[0] < pt);
        for (const [g0, g1] of gaps) { wallBox(W, ca, cb, y, g0); y = Math.min(g1, pt); }
        if (y < pt) wallBox(W, ca, cb, y, pt);
        if (!col.door) dbox(W, 'stone', ca, cb, base, floor + 0.45, 0.1, 0.05);
        // dressing: frames, sills, shutters, the door leaf
        const nb = Math.min(...W.cols.filter((o) => o !== col).map((o) => Math.abs(o.c - col.c)), Infinity);
        gaps.forEach(([g0, g1], L) => {
          const top = Math.min(g1, pt);
          if (!ruined || top - g0 > 1.0) {
            dbox(W, 'frame', ca - 0.07, ca, g0, top, 0.04, 0.03); dbox(W, 'frame', cb, cb + 0.07, g0, top, 0.04, 0.03);
            if (top >= g1) dbox(W, 'frame', ca - 0.07, cb + 0.07, g1, g1 + 0.08, 0.04, 0.03);
          }
          if (col.door && L === 0) {
            const [c0, c1] = across(W, T + 1.05, -T);
            if (!ruined || r() < 0.4) { if (W.A === 'x') deco('frame', ca + 0.02, floor, c0, ca + 0.07, floor + 2.1, c1); else deco('frame', c0, floor, ca + 0.02, c1, floor + 2.1, ca + 0.07); }
            return;
          }
          dbox(W, 'stone', ca - 0.1, cb + 0.1, g0 - 0.07, g0, 0.12, 0.08);
          if (!ruined && nb > 2.7 && r() < 0.8) {
            dbox(W, 'shutter', ca - 0.6, ca - 0.08, g0 + 0.02, g1 - 0.02, -0.03, 0.07);
            dbox(W, 'shutter', cb + 0.08, cb + 0.6, g0 + 0.02, g1 - 0.02, -0.03, 0.07);
          }
          // firing post just inside the window
          const ip = W.A === 'x' ? { x: col.c, z: W.inner - W.n * 0.55 } : { x: W.inner - W.n * 0.55, z: col.c };
          posts.push({ x: ip.x, z: ip.z, y: floor + 3 * L, lvl: L, nx: W.A === 'x' ? 0 : W.n, nz: W.A === 'x' ? W.n : 0, yaw: W.A === 'x' ? (W.n > 0 ? 0 : Math.PI) : (W.n > 0 ? Math.PI / 2 : -Math.PI / 2), occ: null });
        });
        cur = cb;
      }
      pier(cur, W.a1);
    }
    Object.assign(H, { hTop, across, posts });
  },

  // a step up to each door when the floor is above the ground
  _houseDoorsteps(H) {
    const { floor, doors, wpt, across } = H;
    for (const dr of doors) {
      const o = wpt(dr.W, dr.c, 0.3), ho = this.H(o.x, o.z);
      if (floor - ho < 0.25) continue;
      const [c0, c1] = across(dr.W, 0, 0.65), yt = floor - (floor - ho) * 0.5;
      const bx = dr.W.A === 'x' ? [dr.c - 0.75, c0, dr.c + 0.75, c1] : [c0, dr.c - 0.75, c1, dr.c + 0.75];
      this.addObstacle({ type: 'box', x0: bx[0], z0: bx[1], x1: bx[2], z1: bx[3], y0: ho - 0.4, y1: yt, mat: 'step' });
      this.batch('stone').boxW(bx[0], ho - 0.4, bx[1], bx[2], yt, bx[3], 2, 2);
    }
  },

  // ground floor, stairs and the upper floor with its stairwell, ceiling or collapsed ceiling
  _houseFloors(H) {
    const { x0, x1, z0, z1, ix0, ix1, iz0, iz1, base, floor, floors, lv, hTop, ruined, style, wallMat, plain, parts, part, stair, R, ia0, ia1, depth, best } = H;
    part(ix0, base, iz0, ix1, floor, iz1, 'boards', 2, 2);
    let blockR = null; // area the AI can't walk through on the ground floor
    if (stair) {
      const s = stair;
      for (let k = 0; k < 10; k++) {
        const a0 = s.low ? s.sa1 - 0.3 * (k + 1) : s.sa0 + 0.3 * k, rr = R(a0, a0 + 0.3, 0, 1.0);
        part(rr.x0, floor, rr.z0, rr.x1, floor + 0.3 * (k + 1), rr.z1, 'boards', 2, 2);
      }
      const y0 = floor + 2.78, y1 = floor + 3.0;
      const ha0 = s.sa0 - 0.05, ha1 = s.sa1 + 0.05;
      for (const rr of [R(ia0, ha0, 0, depth), R(ha1, ia1, 0, depth), R(ha0, ha1, 1.05, depth)]) part(rr.x0, y0, rr.z0, rr.x1, y1, rr.z1, 'boards', 2, 2, true, true);
      blockR = s.rect;
    }
    if (ruined) {
      // collapsed ceiling: a rubble heap in a back corner
      const low = best.pd >= (ia0 + ia1) / 2;
      const ra0 = low ? ia0 : ia1 - 1.8, rr = R(ra0, ra0 + 1.8, 0, 1.5);
      this.solid('rubble', rr.x0, rr.z0, rr.x1, rr.z1, 0, { top: floor + 0.85, us: 3, vs: 2, cover: false });
      blockR = rr;
    }
    let roofBase = hTop;
    if (!ruined) {
      part(x0, hTop, z0, x1, hTop + 0.25, z1, plain, 4, 3, true, true);
      roofBase = hTop + 0.25;
      if (floors > lv) {
        // upper storeys nobody can reach: a solid block with painted windows
        const topB = floor + floors * 3;
        this.batch(wallMat).box(x0, roofBase, z0, x1, topB, z1, 4, 3, style.gable === false);
        parts.push({ type: 'box', x0, x1, z0, z1, y0: roofBase, y1: topB });
        roofBase = topB;
      }
    }
    Object.assign(H, { blockR, roofBase });
  },

  // gable roof with collision parts, and sometimes a chimney
  _houseRoof(H) {
    const { cx, cz, w, d, x0, x1, z0, z1, ruined, style, plain, parts, deco, r, roofBase } = H;
    let roofTop = roofBase;
    if (!ruined && style.gable !== false) {
      const top = roofBase;
      const rb = this.batch(style.roof || 'roof');
      const rh = 2.2, ov = 0.4;
      roofTop = top + rh;
      if (w >= d) {
        const zm = cz;
        const a = [x0 - ov, top, z0 - ov], b = [x1 + ov, top, z0 - ov], c = [x1 + ov, top + rh, zm], dd = [x0 - ov, top + rh, zm];
        const e = [x0 - ov, top, z1 + ov], f = [x1 + ov, top, z1 + ov];
        rb.quad(a, dd, c, b, [0, 0.7, -0.7], [[0, 0], [0, 2], [w / 2, 2], [w / 2, 0]]);
        rb.quad(f, c, dd, e, [0, 0.7, 0.7], [[0, 0], [0, 2], [w / 2, 2], [w / 2, 0]]);
        this.batch(plain).tri([x0, top, z1], [x0, top + rh, zm], [x0, top, z0], [[0, 0], [d / 8, 0.7], [d / 4, 0]]);
        this.batch(plain).tri([x1, top, z0], [x1, top + rh, zm], [x1, top, z1], [[0, 0], [d / 8, 0.7], [d / 4, 0]]);
        parts.push({ type: 'box', x0, x1, z0: cz - d * 0.3, z1: cz + d * 0.3, y0: top, y1: top + rh * 0.45 });
        parts.push({ type: 'box', x0, x1, z0: cz - d * 0.12, z1: cz + d * 0.12, y0: top, y1: top + rh * 0.8 });
        if (r() < 0.7) { const chx = cx + (r() < 0.5 ? -1 : 1) * w * 0.28; deco('stone', chx - 0.35, top + 0.6, zm - 0.35, chx + 0.35, top + rh + 0.8, zm + 0.35); }
      } else {
        const xm = cx;
        const a = [x0 - ov, top, z1 + ov], b = [x0 - ov, top, z0 - ov], c = [xm, top + rh, z0 - ov], dd = [xm, top + rh, z1 + ov];
        const e = [x1 + ov, top, z0 - ov], f = [x1 + ov, top, z1 + ov];
        rb.quad(a, dd, c, b, [-0.7, 0.7, 0], [[0, 0], [0, 2], [d / 2, 2], [d / 2, 0]]);
        rb.quad(e, c, dd, f, [0.7, 0.7, 0], [[0, 0], [0, 2], [d / 2, 2], [d / 2, 0]]);
        this.batch(plain).tri([x0, top, z0], [xm, top + rh, z0], [x1, top, z0], [[0, 0], [w / 8, 0.7], [w / 4, 0]]);
        this.batch(plain).tri([x1, top, z1], [xm, top + rh, z1], [x0, top, z1], [[0, 0], [w / 8, 0.7], [w / 4, 0]]);
        parts.push({ type: 'box', x0: cx - w * 0.3, x1: cx + w * 0.3, z0, z1, y0: top, y1: top + rh * 0.45 });
        parts.push({ type: 'box', x0: cx - w * 0.12, x1: cx + w * 0.12, z0, z1, y0: top, y1: top + rh * 0.8 });
        if (r() < 0.7) { const chz = cz + (r() < 0.5 ? -1 : 1) * d * 0.28; deco('stone', xm - 0.35, top + 0.6, chz - 0.35, xm + 0.35, top + rh + 0.8, chz + 0.35); }
      }
    }
    Object.assign(H, { roofTop });
  },

  // the collision obstacle, rubble outside a ruin, and the AI record: doors, stairs, firing posts
  _houseRecord(H) {
    const { cx, cz, w, d, x0, x1, z0, z1, ix0, ix1, iz0, iz1, base, floor, lv, ruined, r, parts, doors, posts, blockR, stair, roofTop } = H;
    let maxY = roofTop;
    for (const q of parts) maxY = Math.max(maxY, q.y1);
    const o = this.addObstacle({ type: 'house', x0, x1, z0, z1, y0: base, y1: maxY, parts });
    this._coverAround(o);
    if (ruined) {
      for (let k = 0; k < 3; k++) {
        const rx = cx + (r() - 0.5) * (w + 4), rz = cz + (r() < 0.5 ? -1 : 1) * (d / 2 + 1.5);
        if (doors.some((dr) => Math.hypot(dr.o.x - rx, dr.o.z - rz) < 3.2)) continue;
        if (this.boxFree(rx - 1, rz - 0.8, rx + 1, rz + 0.8, 0.2)) this.solid('rubble', rx - 1.2, rz - 0.8, rx + 1.2, rz + 0.8, 0.9 + r() * 0.5, { us: 3, vs: 2 });
      }
    }
    // ---- AI record: doors, stairs, firing posts ----
    const inR = (q, x, z, m) => x > q.x0 - m && x < q.x1 + m && z > q.z0 - m && z < q.z1 + m;
    const segHits = (q, ax, az, bx, bz, m) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25); for (let i = 0; i <= n; i++) { const t = i / Math.max(1, n); if (inR(q, ax + (bx - ax) * t, az + (bz - az) * t, m)) return true; } return false; };
    const D0 = doors[0].d;
    const idx = this.buildings.length;
    const okPosts = posts.filter((p) => {
      if (p.lvl === 0) {
        if (Math.hypot(p.x - D0.x, p.z - D0.z) < 1.0) return false;
        if (blockR && (inR(blockR, p.x, p.z, 0.45) || segHits(blockR, D0.x, D0.z, p.x, p.z, 0.38))) return false;
        return true;
      }
      return stair && !inR(stair.hole, p.x, p.z, 0.45) && !segHits(stair.hole, stair.T.x, stair.T.z, p.x, p.z, 0.35);
    });
    for (const p of okPosts) p.bld = idx;
    this.buildings.push({ idx, x0, x1, z0, z1, ix0, ix1, iz0, iz1, cx, cz, floor, lv, ruined, stair, posts: okPosts, ok: false,
      doors: doors.map((dr) => ({ o: { x: dr.o.x, z: dr.o.z }, d: { x: dr.d.x, z: dr.d.z, direct: true }, ok: true })) });
  },

  sandbagWall(x, z, len, alongX, height = 1.1) {
    const hw = 0.35;
    if (alongX) return this.boxFree(x - len / 2, z - hw, x + len / 2, z + hw, 0.2) && this.solid('sandbag', x - len / 2, z - hw, x + len / 2, z + hw, height, { us: 2, vs: 1 });
    return this.boxFree(x - hw, z - len / 2, x + hw, z + len / 2, 0.2) && this.solid('sandbag', x - hw, z - len / 2, x + hw, z + len / 2, height, { us: 2, vs: 1 });
  },

  // ring of sandbags with gaps (foxhole / strongpoint)
  strongpoint(x, z, r) {
    const L = r * 1.1;
    this.sandbagWall(x, z - r, L, true);
    this.sandbagWall(x, z + r, L, true);
    this.sandbagWall(x - r, z, L, false);
    this.sandbagWall(x + r, z, L, false);
  },

  // Concrete bunker with a firing slit toward the enemy and a door at the back. The crew's posts
  // are at the slit. Returns the building record (also used by the AI), or null.
  bunker(x, z, faceSign) {
    this.at(x, z);
    const w = 8, d = 6, T = 0.6, f = faceSign >= 0 ? 1 : -1;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    if (!this.boxFree(x0 - 0.9, z0 - 0.9, x1 + 0.9, z1 + 0.9, 0.6)) return null;
    const hs = [this.H(x0, z0), this.H(x1, z0), this.H(x0, z1), this.H(x1, z1), this.H(x, z)];
    const floor = Math.max(...hs) + 0.05, base = Math.min(...hs) - 0.8;
    const top = floor + 2.2, roof = top + 0.7;
    const parts = [];
    const P = (bx0, by0, bz0, bx1, by1, bz1, mat = 'concrete', us = 3, vs = 3) => {
      if (bx1 - bx0 < 0.01 || by1 - by0 < 0.01 || bz1 - bz0 < 0.01) return;
      parts.push({ type: 'box', x0: bx0, x1: bx1, z0: bz0, z1: bz1, y0: by0, y1: by1 });
      if (mat) this.batch(mat).boxW(bx0, by0, bz0, bx1, by1, bz1, us, vs, true, true);
    };
    // front (slit) and back (door) walls run along x; zF/zB are their [z0, z1] ranges
    const zF = f > 0 ? [z1 - T, z1] : [z0, z0 + T], zB = f > 0 ? [z0, z0 + T] : [z1 - T, z1];
    const sl = 1.9; // half-width of the slit
    P(x0, base, zF[0], x - sl, top, zF[1]); P(x + sl, base, zF[0], x1, top, zF[1]);
    P(x - sl, base, zF[0], x + sl, floor + 1.3, zF[1]); P(x - sl, floor + 1.78, zF[0], x + sl, top, zF[1]);
    const dx = x + (this.rng() < 0.5 ? -1 : 1) * 2.1, dw = 0.6;
    P(x0, base, zB[0], dx - dw, top, zB[1]); P(dx + dw, base, zB[0], x1, top, zB[1]);
    P(dx - dw, base, zB[0], dx + dw, floor, zB[1]); P(dx - dw, floor + 2.0, zB[0], dx + dw, top, zB[1]);
    P(x0, base, z0 + T, x0 + T, top, z1 - T); P(x1 - T, base, z0 + T, x1, top, z1 - T);
    P(x0 + T, base, z0 + T, x1 - T, floor, z1 - T, 'concrete');
    // thick roof slab with a visor over the slit
    const zr0 = f > 0 ? z0 - 0.3 : z0 - 0.9, zr1 = f > 0 ? z1 + 0.9 : z1 + 0.3;
    P(x0 - 0.3, top, zr0, x1 + 0.3, roof, zr1);
    // earth and sandbags banked against the sides
    for (const sx of [x0 - 0.9, x1]) this.batch('earth').boxW(sx, base, z0 - 0.2, sx + 0.9, floor + 1.0, z1 + 0.2, 3, 3);
    parts.push({ type: 'box', x0: x0 - 0.9, x1: x0, z0: z0 - 0.2, z1: z1 + 0.2, y0: base, y1: floor + 0.55 }, { type: 'box', x0: x1, x1: x1 + 0.9, z0: z0 - 0.2, z1: z1 + 0.2, y0: base, y1: floor + 0.55 });
    const o = this.addObstacle({ type: 'house', x0: x0 - 0.9, x1: x1 + 0.9, z0: Math.min(z0, zr0), z1: Math.max(z1, zr1), y0: base, y1: roof, parts });
    this._coverAround(o);
    // AI record
    const idx = this.buildings.length;
    const inner = f > 0 ? zF[0] : zF[1];
    const posts = [-1.15, 0, 1.15].map((ox) => ({ x: x + ox, z: inner - f * 0.5, y: floor, lvl: 0, nx: 0, nz: f, yaw: f > 0 ? 0 : Math.PI, occ: null, bld: idx, stand: true }));
    const back = f > 0 ? zB[0] : zB[1], backIn = f > 0 ? zB[1] : zB[0];
    const door = { o: { x: dx, z: back - f * 1.4 }, d: { x: dx, z: backIn + f * 0.7, direct: true }, ok: true };
    const B = { idx, x0, x1, z0, z1, ix0: x0 + T, ix1: x1 - T, iz0: z0 + T, iz1: z1 - T, cx: x, cz: z, floor, lv: 1, ruined: false, stair: null, bunker: true, face: f, posts, ok: false, doors: [door] };
    this.buildings.push(B);
    if (this.strongpoints) this.strongpoints.push({ x: dx, z: back - f * 5, r: 8, kind: 'bunker', bld: idx });
    return B;
  },

  hedgehog(x, z) {
    if (!this.boxFree(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 0.5)) return;
    const y = this.H(x, z);
    this.hedgehogs.push([x, y, z, this.rng() * Math.PI]);
    this.addObstacle({ type: 'box', x0: x - 0.7, x1: x + 0.7, z0: z - 0.7, z1: z + 0.7, y0: y - 0.2, y1: y + 1.2 });
  },

  wreck(x, z) {
    this.at(x, z);
    if (!this.boxFree(x - 3.5, z - 3.5, x + 3.5, z + 3.5, 0.8) || !this.isClear(x, z, 4)) return;
    const along = this.rng() < 0.5;
    const L = 3.2, W = 1.6;
    const o = along ? this.solid('wreck', x - L, z - W, x + L, z + W, 1.4, { us: 3, vs: 3 }) : this.solid('wreck', x - W, z - L, x + W, z + L, 1.4, { us: 3, vs: 3 });
    this.wrecks.push({ x, z, along, y: this.H(x, z) });
    o.y1 += 0.6;
  },

  tree(x, z, kind, scale = 1) {
    if (!this.isClear(x, z, 2)) return;
    const y = this.H(x, z);
    this.trees.push({ x, y, z, kind, s: scale * (0.8 + this.rng() * 0.5), rot: this.rng() * 6 });
    this.addObstacle({ type: 'cyl', x, z, r: 0.3 * scale, y0: y - 1, y1: y + 6 * scale });
  },

  _hedgeSeg(x0, z0, x1, z1) {
    const hw = 0.8, r = this.rng;
    // split segment to avoid clear zones
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 4));
    let start = null;
    const flush = (sx, sz, ex, ez) => {
      if (Math.hypot(ex - sx, ez - sz) < 2) return;
      const bx0 = Math.min(sx, ex) - (sx === ex ? hw : 0), bx1 = Math.max(sx, ex) + (sx === ex ? hw : 0);
      const bz0 = Math.min(sz, ez) - (sz === ez ? hw : 0), bz1 = Math.max(sz, ez) + (sz === ez ? hw : 0);
      this.solid('hedge', bx0, bz0, bx1, bz1, 2.3 + r() * 0.6, { us: 3, vs: 3 });
      if (r() < 0.6) this.tree(bx0 + (bx1 - bx0) * r(), bz0 + (bz1 - bz0) * r(), 'oak', 1.1);
    };
    for (let k = 0; k <= n; k++) {
      const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n;
      const ok = this.isClear(x, z, 3) && Math.abs(x) <= HALF && Math.abs(z) <= HALF;
      if (ok && !start) start = [x, z];
      if ((!ok || k === n) && start) { flush(start[0], start[1], x, z); start = null; }
    }
  },

  _assetStructures() {
    const r = this.rng;
    for (const a of this.assets) {
      if (a.obs) continue; // already built
      const M2 = M.assetModel(a.type);
      a.r = M2.r;
      const c = Math.cos(a.rot), sn = Math.sin(a.rot);
      const tw = (x, z) => [a.x + x * c + z * sn, a.z - x * sn + z * c];
      const g = this.H(a.x, a.z);
      a.y = g;
      a.obs = [];
      for (const [x0, z0, x1, z1, h] of M2.boxes) {
        const p1 = tw(x0, z0), p2 = tw(x1, z1);
        const o = this.addObstacle({ type: 'box', x0: Math.min(p1[0], p2[0]), x1: Math.max(p1[0], p2[0]), z0: Math.min(p1[1], p2[1]), z1: Math.max(p1[1], p2[1]), y0: g - 0.3, y1: g + h, mat: 'asset' });
        this._coverAround(o);
        a.obs.push(o);
      }
      if (M2.mast) { const [mx, mz] = tw(...M2.mast); this.addObstacle({ type: 'cyl', x: mx, z: mz, r: 0.15, y0: g, y1: g + 15 }); }
      a.model = M2;
      // a partial sandbag ring around gun positions and dumps
      if (a.type !== 'radio' && a.type !== 'trucks' && !a.sub) {
        const R = a.r + 3;
        for (let k = 0; k < 6; k++) {
          if (k === 1 || (k === 4 && r() < 0.5)) continue; // gaps to walk through
          const ang = a.rot + k * Math.PI / 3;
          const x = a.x + Math.sin(ang) * R, z = a.z + Math.cos(ang) * R;
          this.sandbagWall(x, z, 4, Math.abs(Math.cos(ang)) > 0.5, 1.0);
        }
      }
    }
  },

  _buildAssetMeshes() {
    this.assetMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.burntMat = new THREE.MeshLambertMaterial({ color: 0x2a2724 });
    for (const a of this.assets) {
      const geo = M.mergeParts(a.model.parts);
      const mesh = new THREE.Mesh(geo, this.assetMat);
      mesh.position.set(a.x, a.y, a.z); mesh.rotation.y = a.rot;
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
      a.mesh = mesh;
    }
  },

  destroyAsset(a) {
    a.alive = false;
    a.mesh.material = this.burntMat;
    a.mesh.scale.y = a.type === 'radio' ? 0.55 : 0.8;
    a.mesh.rotation.z = (this.rng() - 0.5) * 0.08;
    for (const o of a.obs) o.y1 = o.y0 + (o.y1 - o.y0) * 0.7;
  },
};
