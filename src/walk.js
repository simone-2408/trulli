import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const RELIEFS = ["stone", "plaster", "wood", "linen", "marble", "floor"];
let reliefs;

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
      const kind = mesh.name;
      const { color, normal } = mesh.geometry.attributes;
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
  for (const mesh of model.children) {
    if (!mesh.isMesh) continue;
    mesh.userData.lightTint?.setRGB(
      (1 + sunset * .045 - night * .23) ** exponent,
      (1 - sunset * .08 - night * .36) ** exponent,
      (1 - sunset * .20 - night * .46) ** exponent,
    );
    const gain = (mesh.material.map ? 255 / 229 : 1) * 1.035;
    if (mesh.name === "light") {
      mesh.material.color.setRGB(1.4, 1.23, 1.08);
    } else {
      mesh.material.color.setRGB(
        gain * (1 + sunset * .045 - night * .23) ** exponent,
        gain * (1 - sunset * .08 - night * .36) ** exponent,
        gain * (1 - sunset * .20 - night * .46) ** exponent,
      );
    }
  }
}
