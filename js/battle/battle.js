// The first-person battle: a Ranger mission in a full-size sector. This file is the engine: scene,
// render loop, input, the per-frame update, and combat (shots, grenades, rockets, explosions,
// artillery, kills). What a mission contains and how it plays out lives in ./mission/:
//   forces.js      who is in the sector, the Ranger squad, deployment
//   objectives.js  mission goals, destroying assets, the result
//   actions.js     the player's keys, demolition charges, prompts
//   alerts.js      shouts, noise and who has seen whom
//   artillery.js   batteries and their fire missions
//   armor.js       tanks, half-tracks and anti-tank fire
//   convoy.js      the ambush convoy
//   defense.js     defense missions' assault waves
//   landing.js     the D-Day landing
//   director.js    the operations director: both armies' own squads and objectives
// Each of those adds its methods to Battle (see the bottom of this file), so inside them `this` is
// the battle, just as it is here.
import * as THREE from 'three';
import { gfx } from './gfx.js';
import { World } from './world.js';
import { Effects } from './effects.js';
import { Weather } from './weather.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Chatter } from './chatter.js';
import { DIFFICULTY, GRENADE } from './weapons.js';
import { WEATHER } from '../campaign/data.js';
import { audio } from '../audio.js';
import { clamp, mulberry32 } from '../util.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

import { Forces } from './mission/forces.js';
import { Objectives } from './mission/objectives.js';
import { Actions } from './mission/actions.js';
import { Alerts } from './mission/alerts.js';
import { Artillery } from './mission/artillery.js';
import { Armor } from './mission/armor.js';
import { Convoy } from './mission/convoy.js';
import { Defense } from './mission/defense.js';
import { Landing } from './mission/landing.js';
import { DIRECTOR } from './mission/director.js';
// Period film look: muted colour, warm highlights, vignette and grain.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, hurt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform vec2 res; uniform float hurt; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 0.74 - hurt * 0.5);
      c *= vec3(1.05, 1.0, 0.9);
      vec3 cc = clamp(c, 0.0, 1.0);
      c = mix(c, cc * cc * (3.0 - 2.0 * cc), 0.12);
      float v = smoothstep(0.92, 0.3, length((vUv - 0.5) * vec2(1.15, 1.0)));
      c *= mix(0.72, 1.0, v);
      float g = h(floor(vUv * res) + fract(time * 13.7)) - 0.5;
      c += g * 0.045 * (0.4 + l);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

let renderer = null;
function getRenderer(container) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }
  if (renderer.domElement.parentElement !== container) container.prepend(renderer.domElement);
  return renderer;
}

export class Battle {
  constructor(cfg, container, hudRoot, callbacks) {
    this.cfg = cfg;
    this.container = container;
    this.cb = callbacks;
    this.playerTeam = 'allies';
    // the Allies come from the +z side of the sector, the Germans from -z
    this.attTeam = 'allies';
    this.defTeam = 'axis';
    this.diff = DIFFICULTY[cfg.difficulty] || DIFFICULTY.normal;
    this.time = 0;
    this.keys = {};
    this.running = false;
    this.over = false;
    this.paused = true;
    this.grenades = [];
    this.shells = [];
    this.artyMarks = [];
    this.rng = mulberry32(cfg.seed ^ 0x9e3779b9);

    this._setupScene();
    this.world = new World(this.scene, cfg);
    this.effects = new Effects(this.scene, this.world, this.camera);
    this.weather = new Weather(this, cfg.weather, this.tod);
    const vis = { clear: 160, overcast: 140, rain: 105, storm: 90, fog: 55, snow: 90 }[cfg.weather] || 140;
    this.viewRange = vis * (cfg.terrain === 'forest' ? 0.6 : 1);

    this.player = new Player(this, this.camera);
    this.bots = [];
    this._setupForces(); // mission/forces.js

    this.hud = new HUD(hudRoot, this);
    this.chatter = new Chatter(this);
    this._bindInput();
    this.lastT = performance.now();
    this.stats = { kills: 0, deaths: 0, shots: 0, hits: 0, caps: 0 };
  }

  // ---------- scene ----------
  _setupScene() {
    const cfg = this.cfg;
    const w = WEATHER[cfg.weather] || WEATHER.clear;
    this.renderer = getRenderer(this.container);
    const scene = new THREE.Scene();
    this.scene = scene;
    const tod = this.rng() < 0.75 ? 'day' : this.rng() < 0.5 ? 'dusk' : 'dawn';
    this.tod = tod;
    let sky = new THREE.Color(0x9fb4c8), sun = new THREE.Color(0xfff1d6), sunI = 2.8, hemiI = 1.7;
    if (cfg.weather === 'overcast' || cfg.weather === 'rain') { sky.set(0x8a929a); sunI = 1.2; hemiI = 2.2; }
    if (cfg.weather === 'storm') { sky.set(0x666d74); sunI = 0.7; hemiI = 1.7; }
    if (cfg.weather === 'fog') { sky.set(0xa0a6a8); sunI = 0.8; hemiI = 2.3; }
    if (cfg.weather === 'snow') { sky.set(0xb4bcc4); sunI = 1.0; hemiI = 2.0; }
    if (tod === 'dusk' || tod === 'dawn') { sky.lerp(new THREE.Color(0xd08a5a), 0.45); sun.set(0xffb070); sunI *= 0.85; hemiI *= 0.85; }
    scene.background = sky;
    this.q = gfx();
    scene.fog = new THREE.FogExp2(sky.getHex(), w.fog * this.q.fog);
    this.skyColor = sky;
    const hemi = new THREE.HemisphereLight(sky.clone().lerp(new THREE.Color(0xffffff), 0.35), 0x6b6248, hemiI);
    scene.add(hemi);
    this.hemi = hemi;
    const dir = new THREE.DirectionalLight(sun, sunI);
    const el = tod === 'day' ? 0.9 : 0.35, az = this.rng() * Math.PI * 2;
    this.sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    this.sunColor = sun.clone();
    dir.castShadow = this.q.shadows > 0;
    if (this.q.shadows) dir.shadow.mapSize.set(this.q.shadows, this.q.shadows);
    const sc = dir.shadow.camera; sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 260;
    dir.shadow.bias = -0.0006; dir.shadow.normalBias = 0.03;
    scene.add(dir); scene.add(dir.target);
    this.sun = dir;
    // sky dome: gradient, sun glow and drifting procedural clouds
    const cover = { clear: 0.32, overcast: 0.72, rain: 0.85, storm: 0.95, fog: 0.8, snow: 0.82 }[cfg.weather] ?? 0.5;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: sky.clone().multiplyScalar(0.78) }, bot: { value: sky.clone().lerp(new THREE.Color(0xffffff), 0.22) },
        sunDir: { value: new THREE.Vector3() }, sunCol: { value: sun.clone() }, cover: { value: cover }, time: { value: 0 },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float cover; uniform float time; varying vec3 vDir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float hgt = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(bot, top, smoothstep(0.0, 0.55, hgt));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += sunCol * (pow(sd, 600.0) * 4.0 + pow(sd, 12.0) * 0.25);
          if (d.y > 0.0) {
            vec2 uv = d.xz / (d.y + 0.12) * 0.9 + vec2(time * 0.004, time * 0.0015);
            float n = fbm(uv * 1.4);
            float c = smoothstep(1.0 - cover - 0.05, 1.0 - cover + 0.35, n);
            float shade = 0.65 + 0.5 * fbm(uv * 1.4 + 0.35);
            vec3 cc = mix(vec3(0.55), vec3(1.0), shade) * (0.75 + 0.25 * sunCol);
            col = mix(col, mix(col, cc, 0.85), c * smoothstep(0.0, 0.18, d.y));
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    dome.material.uniforms.sunDir.value.copy(this.sunDir);
    // keep the dome inside the camera's far plane (short view distances on low settings would cut a
    // hole in the middle of the sky); drawn first and behind everything
    dome.scale.setScalar(Math.min(1, this.q.far * 0.9 / 900));
    dome.renderOrder = -1; dome.material.depthTest = false; dome.frustumCulled = false;
    scene.add(dome); this.dome = dome;
    // image-based reflections for metal (weapons) from the sky
    const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(dome.geometry, dome.material));
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = this.envRT.texture;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, this.q.far);
    scene.add(this.camera);
  }

  // ---------- input ----------
  _bindInput() {
    this._kd = (e) => {
      if (this.over) return;
      if (e.code === 'Tab') e.preventDefault();
      this.keys[e.code] = true; this.player.keys[e.code] = true;
      if (!this.player.alive || this.paused) return;
      if (e.code === 'KeyG') this._playerGrenade();
      if (e.code === 'KeyB') this._playerArtillery();
      if (e.code === 'KeyM') this.hud.toggleMap();
      if (this.onKey) this.onKey(e.code);
    };
    this._ku = (e) => { this.keys[e.code] = false; this.player.keys[e.code] = false; };
    this._mm = (e) => { if (document.pointerLockElement === this.renderer.domElement && !this.paused) this.player.onMouseMove(e); };
    this._md = (e) => {
      if (this.paused || this.over || !this.player.alive) return;
      if (document.pointerLockElement !== this.renderer.domElement) { if (e.target === this.renderer.domElement) this.lockPointer(); return; }
      if (e.button === 0) this.player.mouse.left = true;
      if (e.button === 2) this.player.mouse.right = true;
    };
    this._mu = (e) => { if (e.button === 0) this.player.mouse.left = false; if (e.button === 2) this.player.mouse.right = false; };
    this._plc = () => {
      if (document.pointerLockElement !== this.renderer.domElement && !this.paused && !this.over && this.player.alive) this.cb.onPause();
    };
    this._cm = (e) => e.preventDefault();
    this._rs = () => this.resize();
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('mousemove', this._mm);
    window.addEventListener('mousedown', this._md);
    window.addEventListener('mouseup', this._mu);
    window.addEventListener('contextmenu', this._cm);
    window.addEventListener('resize', this._rs);
    document.addEventListener('pointerlockchange', this._plc);
  }

  lockPointer() {
    const el = this.renderer.domElement;
    try { const p = el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  }

  _setupPost() {
    const G = this.q || gfx(), q = G.post === 'full' ? 'high' : G.post === 'bloom' ? 'medium' : 'low';
    this.composer = null;
    this.renderer.setPixelRatio(Math.min(G.pixelRatio, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = G.shadows > 0;
    if (q === 'low') return;
    const w = window.innerWidth, h = window.innerHeight;
    const c = new EffectComposer(this.renderer);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (q === 'high') {
      const ao = new GTAOPass(this.scene, this.camera, w, h);
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 12 });
      ao.updatePdMaterial({ radius: 6, rings: 2, samples: 12 });
      ao.blendIntensity = 0.6;
      c.addPass(ao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.32, 0.45, 0.88);
    c.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    this.composer = c;
  }

  render(dt) {
    if (this.composer) {
      const u = this.grade.uniforms;
      u.time.value = this.time; u.res.value.set(window.innerWidth, window.innerHeight);
      u.hurt.value = this.player && this.player.alive ? Math.max(0, 1 - this.player.health / 60) : 0;
      this.composer.render(dt);
    } else this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (this.composer) this.composer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // ---------- lifecycle ----------
  start() {
    this.running = true;
    this._setupPost();
    this.resize();
    audio.ambient(true);
    this.weather.start();
    // show initial camera overview at our spawn
    const sp = this.world.insert;
    const look = this.world.assets.find((a) => a.primary) || { x: 0, z: 0 };
    this.camera.position.set(sp.x, this.world.H(sp.x, sp.z) + 25, sp.z + 25);
    this.camera.lookAt(look.x, 0, look.z);
    // frame limit (setting): fewer frames = less work for the CPU and graphics card, quieter fans.
    // While paused or dead (menus, deploy screen) the scene only needs 10 frames a second.
    const cap = +(localStorage.getItem('rtb.fps') || 60);
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const limit = this.paused ? 10 : cap;
      if (limit > 0 && now - this.lastT < 1000 / limit - 3) return;
      const dt = Math.min(0.05, (now - this.lastT) / 1000);
      this.lastT = now;
      if (!this.paused) this.update(dt);
      else if (!this.player.alive) { this.effects.update(dt * 0.3); }
      this.dome.material.uniforms.time.value = this.time;
      this.render(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  _safeSpot(x, z, r) {
    for (let k = 0; k < 20; k++) {
      const p = { x: x + (this.rng() - 0.5) * r * 2, y: 0, z: z + (this.rng() - 0.5) * r * 2 };
      p.y = this.world.H(p.x, p.z);
      const q = { ...p };
      if (!this.world.collide(q, 0.5)) return p;
    }
    return { x, y: this.world.H(x, z), z };
  }

  update(dt) {
    this.time += dt;
    this.player.update(dt);
    this.world.servePaths(5);
    this._updateBots(dt);
    this._projectiles(dt);
    this.effects.update(dt);
    this.weather.update(dt);
    // sun/shadow and sky follow the camera
    const c = this.camera.position;
    this.sun.position.set(c.x + this.sunDir.x * 120, c.y + this.sunDir.y * 120, c.z + this.sunDir.z * 120);
    this.sun.target.position.set(c.x, c.y, c.z);
    this.dome.position.copy(c);
    this.world.updateLOD(c);
    this._missionUpdate(dt);
    this.hud.update(dt);
  }

  // Everything the mission does each frame beyond moving soldiers and projectiles.
  _missionUpdate(dt) {
    this.slowT = (this.slowT || 0) - dt;
    if (this.slowT <= 0) { this.slowT = 1.2; this._slowTick(1.2); }
    this._updateConvoy(dt);
    for (const v of this.armor) v.update(dt);
    this.atT = (this.atT || 0) - dt;
    if (this.atT <= 0) { this.atT = 0.5; this._antiTank(); }
    this._landing(dt);
    this._artillery(dt);
    this._charges(dt);
    this._rockets(dt);
    this._fires(dt);
    this._objectiveProgress(dt);
    this.prompt = this._prompt();
    this._squadLeader();
    if (!this.over && this.time >= this.timeLimit) this.finish(true, 'The operation window has closed; the squad withdraws.');
  }

  // Slower decisions, about once a second: who has seen whom, the armies' objectives, the director.
  _slowTick(dt) {
    const p = this.player;
    if (p.alive) this.world.updateDynamicTarget(this.followIdx, p.pos.x, p.pos.z);
    this._detection();
    this._spotAssets();
    this._aiObjectives(dt);
    this._director(dt);
    this._prune(dt);
    if (this.def) this._defense(dt);
  }

  // ---------- combat ----------
  sound(kind, pos) {
    const c = this.camera.position;
    const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz);
    const rx = Math.cos(this.player.yaw), rz = -Math.sin(this.player.yaw);
    const pan = d > 0.1 ? (dx * rx + dz * rz) / d : 0;
    audio.gunshot(kind, d, pan * 0.8);
  }

  // How easy a soldier is to spot, as a multiplier on the distance he can be seen from. Lying down
  // and crouching hide you, keeping still helps, sprinting gives you away; lying in grass or crops
  // hides you a little more, and so does the poor light at dawn and dusk. Firing gives you away.
  visibility(o) {
    if (o.firedT !== undefined && this.time - o.firedT < 1.5) return 1;
    const sp = Math.hypot(o.vel.x, o.vel.z);
    let v = o.prone ? 0.3 : o.crouch ? 0.55 : 1;
    v *= sp < 0.5 ? 0.75 : sp > 5 ? 1.3 : 1;
    if (o.prone && this.cfg.terrain !== 'city' && this.world.bldAt(o.pos.x, o.pos.z) < 0) v *= 0.8;
    if (this.tod !== 'day') v *= 0.85;
    return v;
  }

  bulletNear(ox, oy, oz, ux, uy, uz, len, shooter) {
    const p = this.player;
    if (!p.alive || shooter.team === p.team) return;
    const hx = p.pos.x - ox, hy = p.pos.y + 1.5 - oy, hz = p.pos.z - oz;
    const t = clamp(hx * ux + hy * uy + hz * uz, 0, len);
    const dx = hx - ux * t, dy = hy - uy * t, dz = hz - uz * t;
    const d = Math.hypot(dx, dy, dz);
    if (d < 2.5 && t > 3) {
      p.suppress = Math.min(1, p.suppress + 0.25);
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      audio.whiz(clamp(-(dx * rx + dz * rz), -1, 1));
    }
  }

  playerShot(o, d, p) {
    const w = p.w;
    this.stats.shots++;
    const wt = this.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, w.range);
    let best = wt, hitBot = null, head = false;
    for (const b of this.bots) {
      if (!b.alive || b.team === p.team) continue;
      const cx = b.pos.x - o.x, cy = b.pos.y + 1 - o.y, cz = b.pos.z - o.z;
      const t = cx * d.x + cy * d.y + cz * d.z;
      if (t < 0 || t > best) continue;
      const px = cx - d.x * t, py = cy - d.y * t, pz = cz - d.z * t;
      if (px * px + py * py + pz * pz > 1.6) continue;
      const h = b.rayHit(o, d);
      if (h && h.t < best) { best = h.t; hitBot = b; head = h.head; }
    }
    const end = best === Infinity ? w.range : best;
    const ex = o.x + d.x * end, ey = o.y + d.y * end, ez = o.z + d.z * end;
    const m = p.muzzleWorld(new THREE.Vector3());
    if (!w.auto || this.stats.shots % 2 === 0) this.effects.tracer(m.x, m.y, m.z, ex, ey, ez);
    this.effects.muzzle(m.x, m.y, m.z, false);
    if (hitBot) {
      this.stats.hits++;
      let dmg = w.dmg * (head ? 2.2 : 1);
      if (end > w.range * 0.6) dmg *= 0.8;
      const willDie = hitBot.health - dmg <= 0;
      this.effects.blood(ex, ey, ez);
      hitBot.damage(dmg, p, p.pos);
      if (willDie) hitBot.killedByHead = head;
      this.hud.hitmarker(head, willDie);
      audio.hit();
    } else if (best !== Infinity) {
      this.effects.impact(ex, ey, ez, this.world.lastHit === 'terrain' ? (this.world.water && ey < 0 ? 'water' : 'dirt') : 'stone');
    }
    // suppress enemies near the bullet's path
    for (const b of this.bots) {
      if (!b.alive || b.team === p.team || b === hitBot) continue;
      const cx = b.pos.x - o.x, cy = b.pos.y + 1.2 - o.y, cz = b.pos.z - o.z;
      const t = cx * d.x + cy * d.y + cz * d.z;
      if (t < 0 || t > end + 2) continue;
      const px = cx - d.x * t, py = cy - d.y * t, pz = cz - d.z * t;
      if (px * px + py * py + pz * pz < 9) { b.suppress = Math.min(1, b.suppress + 0.3); b.threat = p; b.lastHurt = this.time - 2; }
    }
    // the shot is heard
    this.noise(p.pos, this.player.cls === 'sniper' ? 60 : 85, p);
    // bullets do a little damage to trucks
    for (const v of this.vehicles) {
      if (!v.alive || !v.mesh.visible) continue;
      const cx = v.x - o.x, cz = v.z - o.z, t = cx * d.x + cz * d.z;
      if (t > 0 && t < 200 && Math.hypot(cx - d.x * t, cz - d.z * t) < 1.6) { v.hp -= 6; this._dismount(v); if (v.hp <= 0) this._killVehicle(v, p); }
    }
  }

  onKill(victim, killer) {
    if (!victim.alive) return;
    if (victim.isPlayer) {
      victim.die();
      this.roster[this.controlIdx].alive = false;
      this.lastSatchels = victim.satchels;
      this.stats.deaths++;
      this.hud.kill(killer, victim, killer && killer.w ? killer.w.name : '', false);
      this.hud.message(`${victim.name} is down!`, 2);
      this.downT = this.time;
      for (const b of this.bots) if (b.target === victim) { b.target = null; b.visible = false; }
      return;
    }
    victim.die();
    if (victim.team === 'axis') this.garrisonDead++;
    if (victim.rosterIdx !== undefined) this.roster[victim.rosterIdx].alive = false;
    if (killer && killer.rosterIdx !== undefined) this.roster[killer.rosterIdx].kills++;
    if (killer && killer.isPlayer && this.roster[this.controlIdx]) this.roster[this.controlIdx].kills++;
    if (killer && killer !== victim) killer.kills++;
    if (killer && killer.isPlayer) this.stats.kills++;
    this.hud.kill(killer, victim, killer ? (killer._lastWeapon || (killer.w && killer.w.name) || '') : '', victim.killedByHead);
    if (victim.team === 'axis') this.noise(victim.pos, 25, { team: 'allies' });
    if (victim.officer && victim.officerMark) victim.officerMark.visible = false;
    for (const b of this.bots) if (b.target === victim) { b.target = null; b.visible = false; }
  }

  fireRocket(o, d, p) {
    if (!this.rockets) this.rockets = [];
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x4a4a3a }));
    const pos = o.clone().addScaledVector(d, 0.8);
    mesh.position.copy(pos); this.scene.add(mesh);
    this.rockets.push({ pos, vel: d.clone().multiplyScalar(85), mesh, t: 0, owner: p, from: o.clone() });
    for (let i = 0; i < 10; i++) this.effects.smoke.spawn(o.x - d.x, o.y - d.y * 0.5, o.z - d.z, -d.x * 4 + (Math.random() - 0.5) * 2, 0.5, -d.z * 4 + (Math.random() - 0.5) * 2, 1.5, 1.2, 0.75, 0.73, 0.7, 0.5, 0, 1.5, 1);
    audio.explosion(3, 0, false);
    if (p.isPlayer) this.stats.shots++;
  }

  throwGrenade(origin, vel, owner) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 6), new THREE.MeshLambertMaterial({ color: owner.team === 'axis' ? 0x3a3a30 : 0x3e4a2e }));
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.grenades.push({ pos: origin.clone(), vel: vel.clone(), t: GRENADE.fuse * (owner.isPlayer ? 1 : 0.8 + this.rng() * 0.3), owner, mesh });
  }

  _playerGrenade() {
    const p = this.player;
    if (p.grenades <= 0) return;
    p.grenades--;
    const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const o = this.camera.position.clone().addScaledVector(d, 0.5);
    const v = d.clone().multiplyScalar(17).add(new THREE.Vector3(0, 4, 0)).add(new THREE.Vector3(p.vel.x, 0, p.vel.z));
    this.throwGrenade(o, v, p);
  }

  _aimPoint(maxD = 400) {
    const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const o = this.camera.position;
    const t = this.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, maxD);
    if (t === Infinity) return null;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }

  _playerArtillery() {
    if (this.support.art <= 0) { this.hud.message('No artillery support available', 1.5); return; }
    const a = this._aimPoint();
    if (!a) { this.hud.message('Invalid target', 1); return; }
    this.support.art--;
    this.callArtillery(this.playerTeam, a.x, a.z, 10, 14, { byPlayer: true });
    this.hud.message('Artillery barrage requested — rounds inbound', 2.5);
  }

  // opts: { delay (s before the first round lands), show (mark on the map), byPlayer (credit the player) }
  callArtillery(team, x, z, shells, spread, opts = {}) {
    const delay = opts.delay ?? 4;
    const mark = { x, z, t: delay + shells * 0.6 + 2 };
    if (opts.show !== false) this.artyMarks.push(mark);
    for (let k = 0; k < shells; k++) {
      const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * spread;
      this.shells.push({ t: delay + k * (opts.interval ?? 0.6) + this.rng() * 0.6, x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, team, whistled: false, mark, byPlayer: !!opts.byPlayer });
    }
  }

  // The blast itself: effect, sound, suppression and damage to soldiers. explode() adds what the
  // blast does to vehicles, assets and the AI's nerves.
  _blast(x, y, z, radius, dmg, owner, big = false, wname) {
    this.effects.explosion(x, y, z, big);
    const c = this.camera.position;
    const d = Math.hypot(x - c.x, y - c.y, z - c.z);
    const rx = Math.cos(this.player.yaw), rz = -Math.sin(this.player.yaw);
    audio.explosion(d, d > 0.1 ? clamp(((x - c.x) * rx + (z - c.z) * rz) / d, -1, 1) * 0.7 : 0, big);
    if (d < 40 && this.player.alive) this.player.suppress = Math.min(1, this.player.suppress + (1 - d / 40) * 0.9);
    for (const t of this.combatants) {
      if (!t.alive) continue;
      const dd = Math.hypot(t.pos.x - x, t.pos.y + 0.8 - y, t.pos.z - z);
      if (dd < radius * 2.5 && t.suppress !== undefined) t.suppress = Math.min(1, t.suppress + 0.6);
      if (dd > radius) continue;
      if (owner && t.team === owner.team && t !== owner) continue; // no team damage
      let dm = dmg * Math.pow(1 - dd / radius, 1.5);
      if (!this.world.los(x, y + 0.6, z, t.pos.x, t.pos.y + 1.0, t.pos.z)) dm *= 0.2;
      if (t.prone) dm *= 0.5; else if (t.crouch) dm *= 0.8; // lying flat, most of the blast goes over you
      if (owner) owner._lastWeapon = wname || (owner.isVehicle ? owner.w.name : big ? 'Artillery' : 'Grenade');
      t.damage(dm, owner || null, { x, z });
    }
    if (owner) owner._lastWeapon = null;
  }

  explode(x, y, z, radius, dmg, owner, big = false, wname) {
    this._blast(x, y, z, radius, dmg, owner, big, wname);
    // armour: a shell or grenade landing on (or right by) a vehicle hurts it, mostly through the thin roof and deck
    for (const v of this.armor) {
      if (!v.alive || v === owner) continue;
      const d = Math.hypot(v.pos.x - x, v.pos.z - z), reach = radius + v.T.wid * 0.5;
      if (d > reach) continue;
      v.hit(dmg * (big ? 0.55 : 0.3) * (1 - d / reach * 0.7), null, owner);
    }
    // everyone nearby gets their head down
    if (big) {
      for (const bt of this.bots) if (bt.alive && Math.hypot(bt.pos.x - x, bt.pos.z - z) < 35) { bt.duckUntil = this.time + 5 + Math.random() * 4; bt.suppress = 1; }
      const near = this.chatter.nearest(Math.random() < 0.5 ? 'axis' : 'allies', x, z, 40);
      if (near) this.chatter.say(near, 'incoming');
    }
    this.noise({ x, y, z }, 160, owner && owner.team ? owner : { team: 'allies' });
    for (const a of this.world.assets) {
      if (!a.alive) continue;
      const d = Math.hypot(a.x - x, a.z - z), reach = radius + a.r * 0.7;
      if (d > reach) continue;
      a.hp -= dmg * (1 - (d / reach) * 0.6) * (a.allied ? 0.07 : 1); // dug in and sandbagged against shellfire
      if (a.hp <= 0) this._destroyAsset(a, owner);
    }
    for (const v of this.vehicles) {
      if (!v.alive || !v.mesh.visible) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < radius + 3) { v.hp -= dmg * (1 - d / (radius + 3)); this._dismount(v); if (v.hp <= 0) this._killVehicle(v, owner); }
    }
  }

  _projectiles(dt) {
    const W = this.world;
    for (const g of this.grenades) {
      g.t -= dt;
      g.vel.y -= 9.8 * dt;
      const sp = g.vel.length();
      if (sp > 0.01) {
        const step = sp * dt;
        const ux = g.vel.x / sp, uy = g.vel.y / sp, uz = g.vel.z / sp;
        const ht = W.raycast(g.pos.x, g.pos.y, g.pos.z, ux, uy, uz, step + 0.1, true);
        if (ht !== Infinity) { g.vel.x *= -0.35; g.vel.z *= -0.35; g.vel.y *= 0.5; }
        else g.pos.addScaledVector(g.vel, dt);
      }
      const gy = W.groundAt(g.pos.x, g.pos.z, g.pos.y) + 0.05;
      if (g.pos.y < gy) { g.pos.y = gy; g.vel.y = Math.abs(g.vel.y) * 0.3; g.vel.x *= 0.55; g.vel.z *= 0.55; if (Math.abs(g.vel.y) < 0.5) g.vel.y = 0; }
      g.mesh.position.copy(g.pos); g.mesh.rotation.x += dt * sp; g.mesh.rotation.z += dt * sp * 0.5;
      if (g.t <= 0) {
        this.scene.remove(g.mesh); g.mesh.geometry.dispose();
        g.owner._lastWeapon = 'Grenade';
        this.explode(g.pos.x, g.pos.y, g.pos.z, GRENADE.radius, GRENADE.dmg, g.owner, false, 'Grenade');
      }
    }
    this.grenades = this.grenades.filter((g) => g.t > 0);
    // bots flee grenades nearby
    for (const g of this.grenades) {
      if (g.t > 1.8) continue;
      if (!g.warned && this.chatter) {
        g.warned = true;
        const foe = this.chatter.nearest(g.owner.team === 'axis' ? 'allies' : 'axis', g.pos.x, g.pos.z, 10);
        if (foe) this.chatter.say(foe, 'grenade', { force: true });
      }
      for (const b of this.bots) {
        if (!b.alive || b.flee === g) continue;
        if (Math.hypot(b.pos.x - g.pos.x, b.pos.z - g.pos.z) < 6 && Math.random() < 0.5) {
          b.flee = g;
          const a = Math.atan2(b.pos.x - g.pos.x, b.pos.z - g.pos.z);
          b.holdPt = { x: b.pos.x + Math.sin(a) * 8, z: b.pos.z + Math.cos(a) * 8 };
          b.state = 'hold'; b.holdReached = false; b.think = 1.2;
        }
      }
    }
    for (const s of this.shells) {
      s.t -= dt;
      if (!s.whistled && s.t < 1.6) {
        s.whistled = true;
        if (Math.hypot(s.x - this.player.pos.x, s.z - this.player.pos.z) < 60 && this.rng() < 0.5) audio.whistle();
      }
      if (s.t <= 0) {
        const y = W.H(s.x, s.z);
        const owner = s.byPlayer ? this.player : null;
        if (owner) owner._lastWeapon = 'Artillery';
        this.explode(s.x, y, s.z, 9, 230, owner || { team: s.team, name: 'Artillery', kills: 0, isPlayer: false }, true);
      }
    }
    this.shells = this.shells.filter((s) => s.t > 0);
    for (const m of this.artyMarks) m.t -= dt;
    this.artyMarks = this.artyMarks.filter((m) => m.t > 0);
  }

  // bazooka, Panzerschreck and Panzerfaust rockets in flight
  _rockets(dt) {
    const w = this.world, p = this.player;
    for (const r of this.rockets) {
      r.t += dt;
      const step = r.vel.length() * dt;
      const d = r.vel.clone().normalize();
      const own = r.owner || p, foe = own.team === 'axis' ? 'allies' : 'axis';
      const hit = w.raycast(r.pos.x, r.pos.y, r.pos.z, d.x, d.y, d.z, step + 0.2, false, own.isVehicle ? own.obs : null);
      const armorHit = hit !== Infinity && w.lastHit && w.lastHit.vehicle;
      const hitBot = this.bots.find((b) => b.alive && b.team === foe && b.rayHit(r.pos, d) && b.rayHit(r.pos, d).t < step);
      const hitVeh = this.vehicles.find((v) => v.alive && v.mesh.visible && Math.hypot(v.x - r.pos.x, v.z - r.pos.z) < 2.5);
      r.pos.addScaledVector(r.vel, dt); r.vel.y -= 2 * dt;
      r.mesh.position.copy(r.pos); r.mesh.lookAt(r.pos.clone().add(r.vel));
      this.effects.smoke.spawn(r.pos.x, r.pos.y, r.pos.z, 0, 0.3, 0, 0.8, 0.5, 0.7, 0.7, 0.7, 0.4, 0, 1.2, 1);
      if (hit !== Infinity || hitBot || hitVeh || r.t > 4 || r.pos.y < w.H(r.pos.x, r.pos.z)) {
        r.done = true; this.scene.remove(r.mesh);
        const wn = own.isPlayer ? own.w.name : own.launcher ? own.launcher.name : own.team === 'axis' ? 'Panzerfaust' : 'Bazooka';
        if (armorHit) { own._lastWeapon = wn; armorHit.hit(420, r.from || r.pos, own); this._armorFeedback(armorHit, own); }
        this.explode(r.pos.x, r.pos.y, r.pos.z, 4.5, 330, own, false, wn);
        if (hitVeh) { hitVeh.hp -= 200; if (hitVeh.hp <= 0) this._killVehicle(hitVeh, own); }
        if (own.team === 'allies') { const a = this._assetNear(r.pos, 3); if (a) { a.hp -= 180; if (a.hp <= 0) this._destroyAsset(a, own); } }
      }
    }
    this.rockets = this.rockets.filter((r) => !r.done);
  }

  // burning wrecks and destroyed assets keep smoking
  _fires(dt) {
    this.fireT = (this.fireT || 0) - dt;
    if (this.fireT <= 0) {
      this.fireT = 0.12;
      for (const f of this.fires) {
        if ((f.t -= 0.12) <= 0) continue;
        if (Math.hypot(f.x - this.camera.position.x, f.z - this.camera.position.z) > 450) continue;
        const ox = f.x + (Math.random() - 0.5) * f.r, oz = f.z + (Math.random() - 0.5) * f.r;
        this.effects.fire.spawn(ox, f.y, oz, 0, 2 + Math.random() * 2, 0, 0.5 + Math.random() * 0.4, f.big ? 3 : 2, 1, 0.5, 0.15, 0.9, -1, 1.5, 0.5);
        this.effects.smoke.spawn(ox, f.y + 2, oz, (Math.random() - 0.5) * 0.6, 2.5, (Math.random() - 0.5) * 0.6, 6, 2.5, 0.12, 0.11, 0.1, 0.55, -0.15, 1.8, 0.2);
      }
      this.fires = this.fires.filter((f) => f.t > 0);
    }
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    audio.ambient(false);
    this.weather.stop();
    if (this.chatter) this.chatter.stop();
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('mousemove', this._mm);
    window.removeEventListener('mousedown', this._md);
    window.removeEventListener('mouseup', this._mu);
    window.removeEventListener('contextmenu', this._cm);
    window.removeEventListener('resize', this._rs);
    document.removeEventListener('pointerlockchange', this._plc);
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (!m.map) m.dispose(); }
    });
    if (this.composer) { for (const p of this.composer.passes) if (p.dispose) p.dispose(); this.composer.dispose(); }
    if (this.envRT) this.envRT.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.clear();
  }
}

// The mission modules add their methods to Battle.
Object.assign(Battle.prototype, Forces, Objectives, Actions, Alerts, Artillery, Armor, Convoy, Defense, Landing, DIRECTOR);
