import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const finishes = {
  stone: [/Bricks109A.*Color/i, .74],
  plaster: [/Plaster003.*Color/i, .68],
  wood: [/oak_veneer.*diff/i, .67],
  linen: [/rough_linen.*diff/i, .5],
  marble: [/Travertine009.*Color/i, .5],
  floor: [/Tiles143.*Color/i, .65],
};

// Keep only relief/veining from the original maps. The room-specific diffuse
// colour and indirect light are already baked into the vertex attributes.
function reliefMap(source, strength) {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source.image, 0, 0, size, size);
  const buffer = ctx.getImageData(0, 0, size, size);
  const pixels = buffer.data;
  let mean = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = pixels[i] * .26 + pixels[i + 1] * .67 + pixels[i + 2] * .07;
    mean += pixels[i];
  }
  mean /= size * size;
  for (let i = 0; i < pixels.length; i += 4) {
    const v = 229 + strength * (pixels[i] - mean);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
    pixels[i + 3] = 255;
  }
  ctx.putImageData(buffer, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

// The cutaway cannot be used at eye level. Load the complete rooms on demand
// and reuse textures already resident from the architectural model.
export async function loadWalkModel(maps) {
  const draco = new DRACOLoader().setDecoderPath("./draco/");
  try {
    const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync("./models/villa_walk.glb");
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
        if (kind !== "light" && kind !== "glass") {
          const k = .957 + .085 * normal.getY(i) + .048 * normal.getX(i) + .035 * normal.getZ(i);
          rgb.multiplyScalar(managedSRGB ? k : k * k);
        }
        color.setXYZ(i, rgb.r, rgb.g, rgb.b);
      }
      color.needsUpdate = true;
      const finish = finishes[kind];
      const source = finish && maps.find(m => finish[0].test(m.name));
      const glass = kind === "glass";
      mesh.material.dispose();
      mesh.material = new THREE.MeshBasicMaterial({
        vertexColors: true, toneMapped: false, side: THREE.DoubleSide,
        transparent: glass, opacity: glass ? .24 : 1, depthWrite: !glass,
        map: source ? reliefMap(source, finish[1]) : null,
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

// A large portion of the cutaway is exported without UVs by Blender.
// Project stone courses horizontally and keep grain vertical on wall faces.
export function addMissingUVs(geometry) {
  const { position, normal, uv } = geometry.attributes;
  if (uv || !position || !normal) return;
  const coords = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(normal.getX(i)), y = Math.abs(normal.getY(i)), z = Math.abs(normal.getZ(i));
    coords[2 * i] = (x > Math.max(y, z) ? position.getZ(i) : position.getX(i)) / 2.4;
    coords[2 * i + 1] = (y > Math.max(x, z) ? position.getZ(i) : -position.getY(i)) / 2.4;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(coords, 2));
}
