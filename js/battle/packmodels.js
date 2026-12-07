// Models from the PSX World War Pack (Retro Dimensions), loaded from assets/models. Licensed for
// use in this game only: see assets/models/README.txt.
//
// The pack's models are positioned with a few measured points (where the pistol grip and the bore
// are, how high the sights sit) so they slot into the game's existing code-built hands and sights.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const files = {};
// Starts loading a model file (once); resolves to its scene, or null if it can't be loaded.
function loadFile(name) {
  if (!files[name]) {
    files[name] = new GLTFLoader().loadAsync(`assets/models/${name}`)
      .then((gltf) => { smooth(gltf.scene); return gltf.scene; })
      .catch(() => null); // missing file: the game keeps its own models
  }
  return files[name];
}
// The pack's textures are tiny (128 px, 64 colours) and meant to be shown blocky; the game shows
// them smoothed so they sit with its photo-textured world.
function smooth(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m.map) continue;
      m.map.magFilter = THREE.LinearFilter; m.map.minFilter = THREE.LinearMipmapLinearFilter; m.map.anisotropy = 4;
      m.map.needsUpdate = true;
    }
  });
}

// Everything a battle needs from the pack; called while the battle loads.
export function loadPackModels() {
  return Promise.all([loadFile('fp_weapons.glb')]);
}

// ---------- first-person weapons ----------
// For each weapon taken from the pack: which object, and where on the model the pistol grip and the
// bore line are (model units = metres; the model lies along +x with the muzzle at -x). `data`
// overrides the code-built gun's measurements where the pack model differs: the sight line, and
// where the left hand holds the forend.
const FP = {
  allies: {
    // Off: tried and compared on 7 Dec 2026. Seen from behind the stock the pack's Thompson is a flat,
    // sightless slab, a step down from the code-built M1A1; it's better suited to soldiers' hands.
    assault: {
      enabled: false,
      file: 'fp_weapons.glb', node: 'Allies_Original_Tommy', grip: 0.105, bore: 0.176,
      data: { sightY: 0.063, rearU: -0.138, muzzleU: 0.482, boreY: 0.03, aperture: false, fore: [0, -0.012, -0.235], foreH: 0.046, foreW: 0.024 },
    },
  },
};

let fpReady = {};
loadFile('fp_weapons.glb').then((scene) => { fpReady['fp_weapons.glb'] = scene; });

// The pack's model of this team's weapon, turned and placed in the game's gun space (the muzzle
// along -z, the pistol grip where the code-built gun's grip is), with its measurement overrides;
// or null if there's no pack model for it (or it hasn't loaded).
export function packGun(team, cls, codeGun) {
  const def = FP[team] && FP[team][cls];
  if (!def || def.enabled === false) return null;
  const scene = fpReady[def.file];
  const src = scene && scene.getObjectByName(def.node);
  if (!src) return null;
  const g = new THREE.Group();
  const model = src.clone(true);
  model.position.set(0, 0, 0);
  // muzzle (-x) to -z, then move the pack's grip and bore onto the code gun's grip and bore
  const inner = new THREE.Group();
  inner.add(model);
  model.position.set(-def.grip, -def.bore, 0);
  inner.rotation.y = -Math.PI / 2;
  inner.position.set(0, codeGun.boreY, codeGun.grip[2]);
  g.add(inner);
  g.traverse((o) => { if (o.isMesh) { o.renderOrder = 5; o.castShadow = false; } });
  return { group: g, data: { ...codeGun, ...def.data } };
}
