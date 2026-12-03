// Ground: the height field (per terrain type, with the coast on beach sectors), flattening for
// buildings, and the textured terrain and water meshes.
import * as THREE from 'three';
import { clamp } from '../../util.js';
import { tex, photo, hasPhoto } from '../textures.js';
import { HALF, EXT, HS, HN } from './common.js';

export const Terrain = {
  // ---------- height ----------
  _rawH(x0, z0) {
    const t = this.cfg.terrain, n = this.noise;
    // broad landforms; on the coast the shoreline sits at the Allied (+z) edge
    const f = 0.6;
    const x = x0 * f, z = t === 'beach' ? z0 - (HALF - 200) : z0 * f;
    let h = n.fbm(x * 0.011, z * 0.011, 4) * 3.2 + n(x * 0.05, z * 0.05) * 0.4;
    if (t === 'hills') h = n.fbm(x * 0.009, z * 0.009, 5) * 11 + n(x * 0.04, z * 0.04) * 0.8 + 3;
    if (t === 'forest') h = n.fbm(x * 0.012, z * 0.012, 4) * 5;
    if (t === 'city' || t === 'town') h *= 0.4;
    if (t === 'beach') {
      // inland plateau at -z, bluff around z=25, sand to waterline at z=92
      const inland = n.fbm(x * 0.012, z * 0.012, 3) * 2 + 7;
      const s = clamp((z - 15) / 25, 0, 1);
      const bluff = inland * (1 - s * s * (3 - 2 * s));
      const sand = clamp((92 - z) / 60, 0, 1) * 1.6 - 0.6;
      h = Math.max(bluff, sand) + n(x * 0.06, z * 0.06) * 0.25;
      if (z > 92) h = Math.max(-1.15, -0.7 - (z - 92) * 0.02);
    }
    if (t !== 'beach') h *= 1.5;
    // edges rise slightly to frame the battlefield
    const e = Math.max(Math.abs(x0), Math.abs(z0)) - HALF;
    if (e > 0 && !(t === 'beach' && z > 0)) h += e * 0.12;
    return h;
  },

  _buildHeights() {
    this.hgrid = new Float32Array(HN * HN);
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) this.hgrid[j * HN + i] = this._rawH(-EXT + i * HS, -EXT + j * HS);
  },

  H(x, z) {
    const fx = (x + EXT) / HS, fz = (z + EXT) / HS;
    const i = clamp(Math.floor(fx), 0, HN - 2), j = clamp(Math.floor(fz), 0, HN - 2);
    const u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
    const g = this.hgrid;
    const a = g[j * HN + i], b = g[j * HN + i + 1], c = g[(j + 1) * HN + i], d = g[(j + 1) * HN + i + 1];
    // match PlaneGeometry triangle split
    if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  },

  flatten(x, z, r, y, fall = 6) {
    const R = r + fall;
    const i0 = clamp(Math.floor((x - R + EXT) / HS), 0, HN - 1), i1 = clamp(Math.ceil((x + R + EXT) / HS), 0, HN - 1);
    const j0 = clamp(Math.floor((z - R + EXT) / HS), 0, HN - 1), j1 = clamp(Math.ceil((z + R + EXT) / HS), 0, HN - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = -EXT + i * HS, pz = -EXT + j * HS;
      const d = Math.hypot(px - x, pz - z);
      if (d > R) continue;
      const t = clamp((d - r) / fall, 0, 1);
      const k = j * HN + i;
      this.hgrid[k] = y + (this.hgrid[k] - y) * t;
    }
  },

  // ---------- meshes ----------
  _buildTerrainMesh() {
    const t = this.cfg.terrain, winter = this.cfg.winter || this.cfg.weather === 'snow';
    const seg = (EXT * 2) / HS;
    const geo = new THREE.PlaneGeometry(EXT * 2, EXT * 2, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      const i = Math.round((x + EXT) / HS), j = Math.round((z + EXT) / HS);
      const y = this.hgrid[j * HN + i];
      pos.setY(k, y);
      const n = this.noise(x * 0.07, z * 0.07) * 0.5 + 0.5, n2 = this.noise(x * 0.015 + 30, z * 0.015) * 0.5 + 0.5;
      if (winter) c.setRGB(0.82 + n * 0.1, 0.84 + n * 0.1, 0.88 + n * 0.08);
      else if (t === 'beach' && z - this.waterOffset() > 28) { const wet = clamp((z - this.waterOffset() - 75) / 20, 0, 1); c.setRGB(0.76 - wet * 0.25, 0.68 - wet * 0.22, 0.5 - wet * 0.15); }
      else if (t === 'city' || t === 'town') c.setRGB(0.36 + n * 0.12, 0.35 + n * 0.1, 0.3 + n * 0.08);
      else if (t === 'forest') c.setRGB(0.24 + n * 0.08, 0.27 + n * 0.1, 0.15 + n * 0.05);
      else c.setRGB(0.3 + n * 0.12 + n2 * 0.08, 0.4 + n * 0.12, 0.2 + n * 0.05);
      // mud/dirt patches
      if (!winter && n2 > 0.72 && !(t === 'beach' && z - this.waterOffset() > 28)) c.lerp(new THREE.Color(0.35, 0.29, 0.21), (n2 - 0.72) * 3);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mat = hasPhoto('grass') ? this._photoTerrain(geo, t, winter) : new THREE.MeshLambertMaterial({ vertexColors: true, map: Object.assign(tex('ground'), {}) });
    if (!hasPhoto('grass')) mat.map.repeat.set(EXT / 4, EXT / 4);
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    this.scene.add(m);
    this.terrainMesh = m;
    // dirt roads drawn as darker strips (decal planes) for towns/farm
    if (this.water) {
      const wg = new THREE.PlaneGeometry(EXT * 2.5, 340, 1, 1); wg.rotateX(-Math.PI / 2);
      const wm = new THREE.MeshPhongMaterial({ color: 0x3d5a66, transparent: true, opacity: 0.62, shininess: 80, specular: 0x667788 });
      const water = new THREE.Mesh(wg, wm); water.position.set(0, -0.25, 92 + 70 + this.waterOffset());
      this.scene.add(water); this.waterMesh = water;
    }
    // distant ground plane
    const far = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: winter ? 0xcfd4da : (this.water ? 0x3d5a66 : 0x4a5530) }));
    far.position.y = this.water ? -0.3 : 2; far.renderOrder = -1;
    if (!this.water) far.position.y = -3;
    this.scene.add(far);
  },

  // Photo-textured ground: a main surface, a second surface splatted in (mud, sand, dirt),
  // and a large-scale sample of the same texture to hide tiling.
  _photoTerrain(geo, t, winter) {
    // full sectors are mostly countryside: grass with gravel/mud on roads and in villages
    const main = winter ? 'snow' : t === 'forest' ? 'forest' : 'grass';
    const second = winter ? 'mud' : t === 'beach' ? 'sand' : t === 'city' || t === 'town' ? 'dirt' : 'mud';
    const pos = geo.attributes.position, col = geo.attributes.color;
    const splat = new Float32Array(pos.count);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      const n = this.noise(x * 0.07, z * 0.07) * 0.5 + 0.5, n2 = this.noise(x * 0.015 + 30, z * 0.015) * 0.5 + 0.5;
      let w = clamp((n2 - 0.62) * 3.2, 0, 1);
      if (winter) w *= 0.35;
      if (t === 'beach') w = Math.max(w * 0.6, clamp((z - 22 - this.waterOffset()) / 10, 0, 1));
      if (this.settlements) for (const st of this.settlements) { const d = Math.hypot(x - st.x, z - st.z); if (d < st.r) w = Math.max(w, clamp((st.r - d) / 25, 0, 1) * 0.85); }
      splat[k] = w;
      // gentle brightness / hue variation instead of painted colors
      const v = (0.82 + n * 0.26) * (main === 'forest' ? 1.45 : 1);
      // tint the photo toward a summer green on grass, keep other surfaces neutral
      const tint = main === 'grass' ? [0.7, 0.9, 0.52] : main === 'forest' ? [0.95, 1.05, 0.85] : [1, 1, 1];
      c.setRGB(v * tint[0] * (1.02 + n2 * 0.06), v * tint[1], v * tint[2] * (0.94 - n2 * 0.04));
      if (t === 'beach') {
        // the green grass tint must not tint the sand: fade to a neutral warm tone on the beach
        const lz = z - this.waterOffset(), sw = clamp((lz - 22) / 10, 0, 1);
        if (sw > 0) c.lerp(new THREE.Color(v * 1.02, v * 0.98, v * 0.9), sw);
        if (lz > 75) c.multiplyScalar(1 - clamp((lz - 75) / 20, 0, 1) * 0.35); // wet sand toward the water
      }
      if (this.roadMask) { const gi = Math.round((x + EXT) / HS), gj = Math.round((z + EXT) / HS); const rm = this.roadMask[gj * HN + gi] || 0; if (rm > splat[k]) splat[k] = rm; if (rm > 0.5) c.multiplyScalar(0.92); }
      for (const cr of this.craters) {
        const d = Math.hypot(x - cr.x, z - cr.z);
        if (d < cr.R * 1.5) { const k2 = 1 - d / (cr.R * 1.5); c.multiplyScalar(1 - k2 * 0.45); if (!winter && t !== 'beach') splat[k] = Math.max(splat[k], k2 * 1.2); }
      }
      col.setXYZ(k, c.r, c.g, c.b);
    }
    geo.setAttribute('splat', new THREE.BufferAttribute(splat, 1));
    const rep = (EXT * 2) / 3.5;
    const map = photo(main, 'diff'), nor = photo(main, 'nor'), map2 = photo(second, 'diff');
    map.repeat.set(rep, rep); nor.repeat.set(rep, rep);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map, normalMap: this.q.normals ? nor : null });
    mat.normalScale.set(0.8, 0.8);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.map2 = { value: map2 };
      sh.vertexShader = 'attribute float splat;\nvarying float vSplat;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vSplat = splat;');
      sh.fragmentShader = 'uniform sampler2D map2;\nvarying float vSplat;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        vec3 farTone = texture2D(map, vMapUv * 0.11).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), farTone / max(vec3(0.05), vec3(dot(farTone, vec3(0.333)))) * 0.5 + 0.5, 0.45);
        vec3 s2 = texture2D(map2, vMapUv * 0.8).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, s2, smoothstep(0.0, 1.0, vSplat));`);
    };
    return mat;
  },

  waterOffset() { return this.cfg.terrain === 'beach' ? HALF - 200 : 0; },
};
