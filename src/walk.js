import * as THREE from "three";
import { hourShares } from "./atmosphere.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const RELIEFS = ["stone", "plaster", "wood", "linen", "marble", "floor"];
let reliefs;

// Outdoors each point of the walk knows how much of the daylight is left at
// sunset, in the blue hour and at night (tools/luce_passeggiata.py). 1 is four
// times the day: next to a candle black iron is brighter than at noon.
export const EVENING = ["_tramonto", "_ora_blu", "_notte"];
export const BRIGHTEST = 4;
// From the courtyard the back of the vaults stands for the cones and the
// roofs. By day too it has their colour and not that of the room.
export const ROOFS = "_giorno";

// Bytes on the graphics card: the compressed file gives back floats. Their
// square root, which leaves enough steps to the dark hours.
function packEvening(geometry) {
  for (const name of [...EVENING, ROOFS]) {
    const share = geometry.getAttribute(name);
    if (!share) continue;
    const bytes = new Uint8Array(share.count * 4);
    for (let i = 0; i < share.count; i++) {
      for (let k = 0; k < 3; k++) bytes[4 * i + k] = Math.round(Math.sqrt(Math.max(0, share.getComponent(i, k))) * 255);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(bytes, 4, true));
  }
}

// Grey grain and joints only. The colour of each room and its indirect light
// are already baked into the vertices, sampled from the 360° views.
function loadReliefs() {
  const loader = new THREE.TextureLoader();
  reliefs ??= Promise.all(RELIEFS.map(async kind => {
    const texture = await loader.loadAsync(`./models/rilievi/${kind}.webp`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.flipY = false;
    texture.anisotropy = 4;
    return [kind, texture];
  })).then(Object.fromEntries).catch(error => {
    reliefs = null;
    throw error;
  });
  return reliefs;
}

// The walk and the cutaway share one format: a mesh for each finish, with the
// baked light in its vertices. The cutaway also reacts to the sun and the lamps.
export async function loadBakedModel(url, { lit = false } = {}) {
  const draco = new DRACOLoader().setDecoderPath("./draco/");
  try {
    const [gltf, maps] = await Promise.all([
      new GLTFLoader().setDRACOLoader(draco).loadAsync(url),
      loadReliefs(),
    ]);
    const managedSRGB = THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace;
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      // "stone_fuori" is the stone in the open air.
      const kind = mesh.userData.kind = mesh.name.split("_")[0];
      const { color, normal, _notte } = mesh.geometry.attributes;
      if (_notte) packEvening(mesh.geometry);
      const rgb = new THREE.Color();
      for (let i = 0; i < color.count; i++) {
        rgb.fromBufferAttribute(color, i);
        if (managedSRGB) rgb.convertLinearToSRGB();
        // Slight directional contrast on folds and reveals, kept subtler
        // than the captured indirect light. No additional light on glass.
        if (!lit && kind !== "light" && kind !== "glass") {
          const k = .957 + .085 * normal.getY(i) + .048 * normal.getX(i) + .035 * normal.getZ(i);
          rgb.multiplyScalar(managedSRGB ? k : k * k);
        }
        color.setXYZ(i, rgb.r, rgb.g, rgb.b);
      }
      color.needsUpdate = true;
      const clear = { glass: .2, water: .8 }[kind];
      const Finish = lit && kind !== "light" && kind !== "section" ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
      mesh.material.dispose();
      mesh.material = new Finish({
        vertexColors: true, toneMapped: lit, side: THREE.DoubleSide, map: maps[kind] ?? null,
        transparent: Boolean(clear), opacity: clear ?? 1, depthWrite: !clear,
      });
    });
    return gltf.scene;
  } finally {
    draco.dispose();
  }
}

export function lightWalk(model, t) {
  model.userData.timeOfDay = t;
  const sunset = 1 - Math.abs(2 * t - 1);
  const night = Math.max(0, 2 * t - 1);
  const exponent = THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? 1 : 2;
  const tint = [1 + sunset * .045 - night * .23, 1 - sunset * .08 - night * .36, 1 - sunset * .20 - night * .46]
    .map(v => v ** exponent);
  model.userData.hours?.fromArray(hourShares(t));
  for (const mesh of model.children) {
    if (!mesh.isMesh) continue;
    const { kind, lightTint } = mesh.userData;
    lightTint?.setRGB(...tint);
    // The veil of a pane is the light around it: in the evening it almost goes out.
    const veil = kind === "glass" ? (1 - night * .7) ** exponent : 1;
    const gain = (mesh.material.map ? 255 / 229 : 1) * 1.035 * veil;
    if (kind === "light") {
      mesh.material.color.setRGB(1.4, 1.23, 1.08);
    } else if (lightTint && mesh.geometry.attributes._notte) {
      mesh.material.color.setScalar(gain); // its points have the light of the hour
    } else {
      mesh.material.color.setRGB(...tint.map(v => gain * v));
    }
  }
}
