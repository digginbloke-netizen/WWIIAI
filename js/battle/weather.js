// Weather in a battle: rain and snow falling around the camera, splashes on the ground, drifting
// ground fog and dawn mist, lightning in thunderstorms, and the weather sounds (rain, wind, thunder),
// muffled when you're indoors. Textures and sounds: assets/weather (PSX Weather & Atmosphere by
// Retro Dimensions, licensed for this game only - see assets/weather/README.txt).
import * as THREE from 'three';
import { audio } from '../audio.js';

const TEX = 'assets/weather/';
const loader = new THREE.TextureLoader();
const texCache = {};
function wxTexture(name) {
  if (!texCache[name]) {
    const t = loader.load(TEX + name);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; // smooth, not blocky
    texCache[name] = t;
  }
  return texCache[name];
}

// Point sprites drawn with a texture. `aspect` squeezes the texture sideways inside the square sprite
// (rain streaks are much taller than they are wide).
const VS = `
#include <fog_pars_vertex>
attribute float size; attribute float alpha;
uniform float scale;
varying float vA;
void main(){
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vA = alpha * smoothstep(0.8, 2.5, -mvPosition.z); // nothing smeared right across the lens
  gl_PointSize = size * scale / max(0.1, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FS = `
#include <fog_pars_fragment>
uniform sampler2D map; uniform vec3 color; uniform float opacity; uniform float aspect;
varying float vA;
void main(){
  vec2 uv = vec2((gl_PointCoord.x - 0.5) * aspect + 0.5, 1.0 - gl_PointCoord.y);
  if (uv.x < 0.0 || uv.x > 1.0) discard;
  vec4 t = texture2D(map, uv);
  float a = t.a * opacity * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(color * t.rgb, a);
  #include <fog_fragment>
}`;

// What each kind of weather brings: falling particles, how hard it blows, and the sound levels.
const KINDS = {
  clear:    { wind: 0.05 },
  overcast: { wind: 0.12, gust: 0.6 },
  rain:     { fall: 'rain', n: 2600, speed: 21, wind: 0.2, gust: 1.2, rainSnd: 0.5, splashes: 1 },
  storm:    { fall: 'rain', n: 4200, speed: 25, wind: 0.45, gust: 3.5, rainSnd: 0.75, splashes: 1.6, lightning: true },
  snow:     { fall: 'snow', n: 2000, speed: 1.6, wind: 0.32, gust: 1.0 },
  fog:      { wind: 0.06, fog: 0.45 },
};

export class Weather {
  constructor(battle, kind, tod) {
    this.b = battle;
    this.scene = battle.scene; this.world = battle.world; this.camera = battle.camera;
    this.kind = KINDS[kind] ? kind : 'clear';
    this.K = KINDS[this.kind];
    const q = battle.q || { clutter: 1 };
    this.density = 0.45 + 0.55 * q.clutter; // fewer particles on the low graphics settings
    this.wind = new THREE.Vector2((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(this.K.gust || 0);
    this.t = 0;
    if (this.K.fall) this._makeFall();
    if (this.K.splashes) this._makeSplashes();
    // ground fog in fog weather; a thin mist lying over the fields at dawn
    const mist = this.K.fog || (tod === 'dawn' && this.kind !== 'snow' && this.kind !== 'storm' ? 0.32 : 0);
    if (mist) this._makeGroundFog(mist);
    if (this.K.lightning) this.boltT = 8 + Math.random() * 15;
    this.indoor = false;
  }

  // the sounds start with the battle (the audio needs the first click to have happened)
  start() { audio.weather(this.K.rainSnd || 0, this.K.wind || 0); }
  stop() { audio.stopWeather(); }

  _material(tex, color, opacity, aspect, fog = true) {
    return new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { scale: { value: 600 }, color: { value: new THREE.Color(color) }, opacity: { value: opacity }, aspect: { value: aspect } }]), map: { value: wxTexture(tex) } },
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, fog,
    });
  }
  _points(n, mat) {
    const pos = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const p = new THREE.Points(g, mat); p.frustumCulled = false; p.renderOrder = 2;
    this.scene.add(p);
    return { p, g, pos, size, alpha, n };
  }
  // somewhere around the camera that is open to the sky (no rain falling through roofs)
  _openSpot(radius) {
    const c = this.camera.position, W = this.world;
    for (let k = 0; k < 4; k++) {
      const x = c.x + (Math.random() - 0.5) * 2 * radius, z = c.z + (Math.random() - 0.5) * 2 * radius;
      const bi = W.bldAt(x, z);
      if (bi < 0 || W.buildings[bi].ruined) return [x, z];
    }
    return null;
  }

  // ---------- rain and snow ----------
  _makeFall() {
    const rain = this.K.fall === 'rain';
    const n = Math.round(this.K.n * this.density);
    const mat = rain ? this._material('Rain_Streak_8x16.png', 0xd8e2ec, 0.6, 7) : this._material('Snowflake_16x16.png', 0xffffff, 0.95, 1);
    this.fall = this._points(n, mat);
    const F = this.fall, c = this.camera.position;
    for (let i = 0; i < n; i++) {
      F.pos[i * 3] = c.x + (Math.random() - 0.5) * 60; F.pos[i * 3 + 1] = c.y - 8 + Math.random() * 30; F.pos[i * 3 + 2] = c.z + (Math.random() - 0.5) * 60;
      F.size[i] = rain ? 0.55 + Math.random() * 0.35 : 0.13 + Math.random() * 0.12;
    }
  }
  _updateFall(dt) {
    const F = this.fall, c = this.camera.position, rain = this.K.fall === 'rain';
    const sp = this.K.speed, wx = this.wind.x, wz = this.wind.y;
    for (let i = 0; i < F.n; i++) {
      const k = i * 3;
      F.pos[k + 1] -= sp * dt * (0.85 + (i % 5) * 0.07);
      F.pos[k] += wx * dt * (rain ? 1 : 1.5); F.pos[k + 2] += wz * dt * (rain ? 1 : 1.5);
      if (!rain) { F.pos[k] += Math.sin(i + F.pos[k + 1] * 0.5) * dt * 0.5; F.pos[k + 2] += Math.cos(i * 1.7 + F.pos[k + 1] * 0.4) * dt * 0.35; }
      const dx = F.pos[k] - c.x, dz = F.pos[k + 2] - c.z;
      if (F.pos[k + 1] < c.y - 10 || dx * dx + dz * dz > 1200) {
        const s = this._openSpot(30);
        if (s) { F.pos[k] = s[0]; F.pos[k + 2] = s[1]; F.pos[k + 1] = c.y + 12 + Math.random() * 10; } else F.pos[k + 1] = -1000; // tried a roof: wait for the next turn
      }
    }
    F.g.attributes.position.needsUpdate = true;
  }

  // ---------- splashes where the rain hits the ground ----------
  _makeSplashes() {
    const n = Math.round(160 * this.K.splashes * this.density);
    this.spl = this._points(n, this._material('Rain_Splash_16x16.png', 0xe4ecf4, 0.75, 1));
    this.spl.life = new Float32Array(n).map(() => Math.random() * 0.3);
    this.spl.alpha.fill(0);
  }
  _updateSplashes(dt) {
    const S = this.spl, W = this.world;
    for (let i = 0; i < S.n; i++) {
      S.life[i] -= dt;
      if (S.life[i] <= 0) {
        const s = this._openSpot(16);
        S.life[i] = 0.22 + Math.random() * 0.1;
        if (!s) { S.alpha[i] = 0; continue; }
        S.pos[i * 3] = s[0]; S.pos[i * 3 + 2] = s[1];
        S.pos[i * 3 + 1] = W.groundAt(s[0], s[1], this.camera.position.y + 1) + 0.08;
      }
      const f = S.life[i] / 0.3; // 1 -> 0 over the splash
      S.size[i] = 0.22 + (1 - f) * 0.2; S.alpha[i] = Math.min(1, f * 2);
    }
    S.g.attributes.position.needsUpdate = true; S.g.attributes.size.needsUpdate = true; S.g.attributes.alpha.needsUpdate = true;
  }

  // ---------- ground fog and mist ----------
  // Big soft sprites lying low over the ground, drifting with the wind, faded out close to the
  // camera so you walk through the fog rather than into a wall.
  _makeGroundFog(opacity) {
    const n = Math.round(80 * this.density);
    const mats = [this._material('Ground_Fog_32x32.png', 0xdfe3e6, opacity, 1), this._material('Mist_32x32.png', 0xe6e9ec, opacity * 0.8, 1)];
    this.fogLayers = mats.map((m) => this._points(Math.ceil(n / 2), m));
    const c = this.camera.position;
    for (const L of this.fogLayers) for (let i = 0; i < L.n; i++) this._placeFog(L, i, c.x + (Math.random() - 0.5) * 130, c.z + (Math.random() - 0.5) * 130);
  }
  _placeFog(L, i, x, z) {
    L.pos[i * 3] = x; L.pos[i * 3 + 2] = z;
    L.pos[i * 3 + 1] = this.world.H(x, z) + 0.6 + Math.random() * 2.2;
    L.size[i] = 16 + Math.random() * 16;
  }
  _updateGroundFog(dt) {
    const c = this.camera.position, wx = this.wind.x * 0.4 + 0.25, wz = this.wind.y * 0.4;
    for (const L of this.fogLayers) {
      for (let i = 0; i < L.n; i++) {
        const k = i * 3;
        L.pos[k] += wx * dt; L.pos[k + 2] += wz * dt;
        let dx = L.pos[k] - c.x, dz = L.pos[k + 2] - c.z;
        if (Math.abs(dx) > 65 || Math.abs(dz) > 65) {
          // drifted too far from the camera: move it across to the far side of the area
          if (dx > 65) dx -= 130; else if (dx < -65) dx += 130;
          if (dz > 65) dz -= 130; else if (dz < -65) dz += 130;
          this._placeFog(L, i, c.x + dx, c.z + dz);
        }
        const d = Math.hypot(dx, dz, L.pos[k + 1] - c.y);
        L.alpha[i] = Math.min(1, Math.max(0, (d - 4) / 14)); // thin out within a few metres
      }
      L.g.attributes.position.needsUpdate = true; L.g.attributes.alpha.needsUpdate = true;
    }
  }

  // ---------- thunderstorms ----------
  // A lightning flash lights up the whole scene for a moment, in two or three flickers; the thunder
  // follows after the time the sound takes to arrive (about 3 s per kilometre).
  _lightning(dt) {
    this.boltT -= dt;
    if (this.boltT <= 0) {
      this.boltT = 12 + Math.random() * 25;
      const dist = 400 + Math.random() * 2600;
      this.flash = { t: 0, n: 2 + (Math.random() < 0.5 ? 1 : 0), power: Math.max(0.35, 1.4 - dist / 2500) };
      audio.thunder(dist);
    }
    const b = this.b, F = this.flash;
    if (!F || !b.hemi) return;
    const sky = b.dome && b.dome.material.uniforms;
    if (!this.base) this.base = { hemi: b.hemi.intensity, sun: b.sun.intensity, top: sky && sky.top.value.clone(), bot: sky && sky.bot.value.clone() };
    F.t += dt;
    // flickers at 0, 0.12 and 0.26 s, each fading in about 0.08 s
    let k = 0;
    for (let j = 0; j < F.n; j++) { const s = F.t - j * (j === 1 ? 0.12 : 0.13); if (s >= 0 && s < 0.16) k = Math.max(k, 1 - s / 0.16); }
    b.hemi.intensity = this.base.hemi * (1 + 3.5 * k * F.power);
    b.sun.intensity = this.base.sun * (1 + 2.5 * k * F.power);
    if (sky) { // the clouds light up from inside
      sky.top.value.copy(this.base.top).lerp(new THREE.Color(0xdfe6ff), Math.min(1, k * F.power * 0.8));
      sky.bot.value.copy(this.base.bot).lerp(new THREE.Color(0xeef0ff), Math.min(1, k * F.power * 0.6));
    }
    if (F.t > 0.5) {
      b.hemi.intensity = this.base.hemi; b.sun.intensity = this.base.sun;
      if (sky) { sky.top.value.copy(this.base.top); sky.bot.value.copy(this.base.bot); }
      this.flash = null;
    }
  }

  update(dt) {
    this.t += dt;
    // gusts: the wind slowly swings round and changes strength
    if (this.K.gust) { const a = Math.sin(this.t * 0.07) * 0.6; const g = this.K.gust * (0.7 + 0.3 * Math.sin(this.t * 0.31)); this.wind.set(Math.cos(a) * g, Math.sin(a) * g); }
    if (this.fall) this._updateFall(dt);
    if (this.spl) this._updateSplashes(dt);
    if (this.fogLayers) this._updateGroundFog(dt);
    if (this.K.lightning) this._lightning(dt);
    // indoors (under a roof that's still there) the weather sounds muffled
    const c = this.camera.position, bi = this.world.bldAt(c.x, c.z);
    const indoor = bi >= 0 && !this.world.buildings[bi].ruined && c.y < this.world.buildings[bi].floor + 6;
    if (indoor !== this.indoor) { this.indoor = indoor; audio.setIndoor(indoor); }
  }
}
