import {
  SplatEdit,
  SplatEditRgbaBlendMode,
  SplatEditSdf,
  SplatEditSdfType,
} from "gaussian-splat-lite";
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  float,
  Fn,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { createPoolLights } from "./poolLights.js";
import { VillaSky } from "./sky.js";

// Exact Blender -> Three.js coordinates extracted from Villa_Trulli_Cycles_v10.5_Interni.blend
// (ThreeX = Bx + 4.0, ThreeY = Bz, ThreeZ = 11.0 - By)
const POOL_CENTER = new THREE.Vector3(0.135, -2.348, 24.475);
const POOL_SIZE = { width: 11.94, depth: 6.22 };

// Depth-only proxy of the solid exterior (walls, roofs, trulli cones, closed garage door,
// retaining walls, pool basin & coping, terrain around villa and pool) plus a voxel hull of the
// trees, shrubs and garden furniture around the pool, exported from Blender by
// tools/export_occluder.py in the same Three.js frame as the splats.
const EXTERIOR_OCCLUDER_URL = "./models/exterior_occluder.glb";
// Gaussian splats are drawn with renderOrder 0, the pool water with 15, lantern cores with 20
// and fireflies with 22: the occluder must land between the splats and the water.
const EXTERIOR_OCCLUDER_RENDER_ORDER = 10;
// Rooms seen through the window panes when their lamps are on (tools/infissi_splat.py).
const LIT_WINDOWS_URL = "./models/finestre_notte";
const LIT_WINDOWS_RENDER_ORDER = 16;

const FIXTURES_URL = "./models/lampade.json";

/**
 * Hours of the day, measured in Cycles on the villa itself (tools/luci_splat.py).
 *
 * The exterior splats carry the four lights: their base colour is the night and the three
 * degree-1 coefficients add blue hour, sunset and day. `mix` weighs those coefficients. The sky,
 * the water and the lit windows follow the same keys, so everything on screen shares one light.
 * `sun`: direction of sun or moon in viewer axes, the one that casts the shadows in the splats.
 * `clock`: minutes after midnight shown in the panel.
 * `outside`: how much of the daylight is left on garden, veranda and sky seen from the rooms, whose
 * 360° pictures are taken by day. Measured where the same view has a real picture for every hour.
 */
const LIGHT_KEYS = [
  {
    t: 0, clock: 780, mix: [0, 0, 1], sky: "giorno", sun: [0.308, 0.614, 0.726], windows: 0, lamps: 0, stars: 0,
    outside: [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
    water: { sky: [0.56, 0.8, 0.94], body: [0.16, 0.62, 0.68], glint: [1, 0.99, 0.94], shine: 0.92, caustic: 0.09, alpha: 0.22, edge: 0.25, lamps: 0 },
  },
  {
    t: 0.5, clock: 1125, mix: [0, 1, 0], sky: "tramonto", sun: [-0.892, 0.216, 0.397], windows: 0.3, lamps: 0.3, stars: 0,
    outside: [[0.82, 0.76, 0.78], [0.98, 0.89, 0.88], [1, 0.95, 0.94]],
    water: { sky: [0.86, 0.66, 0.54], body: [0.13, 0.36, 0.42], glint: [1, 0.78, 0.46], shine: 0.7, caustic: 0.05, alpha: 0.2, edge: 0.42, lamps: 0 },
  },
  {
    t: 0.76, clock: 1215, mix: [1, 0, 0], sky: "ora_blu", sun: [-0.7, 0.35, 0.4], windows: 1, lamps: 0.75, stars: 0.12,
    outside: [[0.42, 0.44, 0.55], [0.61, 0.52, 0.46], [0.52, 0.64, 0.85]],
    water: { sky: [0.3, 0.4, 0.55], body: [0.06, 0.3, 0.38], glint: [0.6, 0.72, 0.88], shine: 0, caustic: 0.07, alpha: 0.14, edge: 0.4, lamps: 0.7 },
  },
  {
    t: 1, clock: 1350, mix: [0, 0, 0], sky: "notte", sun: [0.43, 0.743, 0.512], windows: 1, lamps: 1, stars: 1,
    outside: [[0.15, 0.16, 0.2], [0.41, 0.28, 0.19], [0.07, 0.165, 0.28]],
    water: { sky: [0.05, 0.08, 0.14], body: [0.03, 0.22, 0.28], glint: [0.7, 0.8, 0.95], shine: 0.35, caustic: 0.08, alpha: 0.1, edge: 0.4, lamps: 1 },
  },
];

/** The two keys around `t` and how far it is from the first one. */
function lightAt(t) {
  const next = Math.max(1, LIGHT_KEYS.findIndex((key) => t <= key.t));
  const from = LIGHT_KEYS[next - 1];
  const to = LIGHT_KEYS[next];
  return { from, to, k: THREE.MathUtils.clamp((t - from.t) / (to.t - from.t), 0, 1) };
}

/** Weights of sunset, blue hour and night at `t`: what is left to one is day. */
export function hourShares(t) {
  const { from, to, k } = lightAt(t);
  const [blueHour, sunset, day] = from.mix.map((v, i) => lerp(v, to.mix[i], k));
  return [sunset, blueHour, 1 - sunset - blueHour - day];
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRGB(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

/**
 * Creates the live WebGPU TSL (or WebGL2 fallback) animated pool water surface.
 * Splats write no depth, so the water is hidden behind walls, roofs, terrain and trees by the
 * depth-only exterior occluder drawn just before it (see createExteriorOccluder).
 */
function createAnimatedPoolWater(isNodeRenderer) {
  const geo = new THREE.PlaneGeometry(POOL_SIZE.width, POOL_SIZE.depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  if (isNodeRenderer) {
    const uSky = uniform(new THREE.Vector3());
    const uBody = uniform(new THREE.Vector3());
    const uGlint = uniform(new THREE.Vector3());
    const uCaustic = uniform(0.0);
    const uAlpha = uniform(0.0);
    const uEdge = uniform(0.0);
    const uWaterAmp = uniform(1.0);
    const uSunDir = uniform(new THREE.Vector3(0, 1, 0));

    const waterColorFn = Fn(() => {
      const p = uv().mul(vec2(16.0, 8.6));
      const t = time.mul(uWaterAmp);

      // Fine multi-scale Mediterranean breeze ripples (organic, zero grid pattern)
      const w1 = sin(p.x.mul(2.1).add(p.y.mul(0.8)).add(t.mul(1.25)).add(cos(p.y.mul(1.9).sub(t.mul(0.7))).mul(0.9)));
      const w2 = cos(p.y.mul(2.9).sub(p.x.mul(0.65)).sub(t.mul(1.55)).add(sin(p.x.mul(2.6).add(t.mul(0.95))).mul(0.8)));
      const w3 = sin(p.x.mul(4.7).sub(p.y.mul(3.8)).add(t.mul(1.9)));
      const w4 = cos(p.x.mul(3.3).add(p.y.mul(5.1)).sub(t.mul(1.35)));
      const ripple = w1.mul(0.34).add(w2.mul(0.32)).add(w3.mul(0.20)).add(w4.mul(0.14));

      // Subtle, soft organic caustic shimmer
      const causticRaw = float(1.0).sub(abs(w1.mul(0.45).add(w2.mul(0.42)).add(w3.mul(0.25))));
      const caustic = pow(clamp(causticRaw, 0.0, 1.0), float(2.8));

      // Soft perturbed water normal for Fresnel & crisp sun/moon micro-sparkle
      const n = normalize(vec3(w1.mul(0.075).add(w3.mul(0.045)), float(1.0), w2.mul(0.075).add(w4.mul(0.045))));
      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const ndotv = clamp(dot(n, viewDir), 0.0, 1.0);
      const fresnel = pow(float(1.0).sub(ndotv), float(2.3));

      const halfVec = normalize(uSunDir.add(viewDir));
      const spec = pow(max(dot(n, halfVec), float(0.0)), float(72.0));

      return mix(uBody, uSky, fresnel.mul(0.6))
        .add(vec3(0.24, 0.78, 0.88).mul(caustic).mul(uCaustic))
        .add(uGlint.mul(spec))
        .add(uSky.mul(ripple).mul(0.03));
    });

    const waterAlphaFn = Fn(() => {
      const p = uv().mul(vec2(16.0, 8.6));
      const t = time.mul(uWaterAmp);
      const w1 = sin(p.x.mul(2.1).add(p.y.mul(0.8)).add(t.mul(1.25)));
      const w2 = cos(p.y.mul(2.9).sub(p.x.mul(0.65)).sub(t.mul(1.55)));
      const caustic = pow(clamp(float(1.0).sub(abs(w1.mul(0.45).add(w2.mul(0.42)))), 0.0, 1.0), float(2.8));

      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const fresnel = pow(float(1.0).sub(clamp(viewDir.y, 0.0, 1.0)), float(2.2));

      const edgeFadeX = smoothstep(0.0, 0.025, uv().x).mul(smoothstep(0.0, 0.025, float(1.0).sub(uv().x)));
      const edgeFadeY = smoothstep(0.0, 0.035, uv().y).mul(smoothstep(0.0, 0.035, float(1.0).sub(uv().y)));
      const baseAlpha = uAlpha.add(fresnel.mul(uEdge)).add(caustic.mul(0.07));
      return clamp(baseAlpha, 0.0, 0.72).mul(edgeFadeX).mul(edgeFadeY);
    });

    const mat = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    mat.colorNode = waterColorFn();
    mat.opacityNode = waterAlphaFn();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(POOL_CENTER);
    mesh.renderOrder = 15;
    mesh.raycast = () => {};
    return {
      mesh,
      update({ look, sunDir, liveMotion }) {
        uSky.value.fromArray(look.sky);
        uBody.value.fromArray(look.body);
        uGlint.value.fromArray(look.glint).multiplyScalar(look.shine);
        uCaustic.value = look.caustic;
        uAlpha.value = look.alpha;
        uEdge.value = look.edge;
        uWaterAmp.value = liveMotion ? 1.0 : 0.0;
        uSunDir.value.copy(sunDir);
      },
      dispose() {
        geo.dispose();
        mat.dispose();
      },
    };
  }

  // Classic WebGL2 fallback ShaderMaterial (matched visual look)
  const uniforms = {
    uTime: { value: 0 },
    uSky: { value: new THREE.Vector3() },
    uBody: { value: new THREE.Vector3() },
    uGlint: { value: new THREE.Vector3() },
    uCaustic: { value: 0 },
    uAlpha: { value: 0 },
    uEdge: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSky, uBody, uGlint, uSunDir;
      uniform float uCaustic, uAlpha, uEdge;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = vUv * vec2(16.0, 8.6);
        float w1 = sin(p.x * 2.1 + p.y * 0.8 + uTime * 1.25 + cos(p.y * 1.9 - uTime * 0.7) * 0.9);
        float w2 = cos(p.y * 2.9 - p.x * 0.65 - uTime * 1.55 + sin(p.x * 2.6 + uTime * 0.95) * 0.8);
        float w3 = sin(p.x * 4.7 - p.y * 3.8 + uTime * 1.9);
        float w4 = cos(p.x * 3.3 + p.y * 5.1 - uTime * 1.35);
        float caustic = pow(clamp(1.0 - abs(w1 * 0.45 + w2 * 0.42 + w3 * 0.25), 0.0, 1.0), 2.8);
        vec3 n = normalize(vec3(w1 * 0.075 + w3 * 0.045, 1.0, w2 * 0.075 + w4 * 0.045));
        vec3 v = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.3);
        float spec = pow(max(dot(n, normalize(uSunDir + v)), 0.0), 72.0);
        float ripple = w1 * 0.34 + w2 * 0.32 + w3 * 0.20 + w4 * 0.14;
        vec3 col = mix(uBody, uSky, fresnel * 0.6)
          + vec3(0.24, 0.78, 0.88) * caustic * uCaustic
          + uGlint * spec
          + uSky * ripple * 0.03;
        float ex = smoothstep(0.0, 0.025, vUv.x) * smoothstep(0.0, 0.025, 1.0 - vUv.x);
        float ey = smoothstep(0.0, 0.035, vUv.y) * smoothstep(0.0, 0.035, 1.0 - vUv.y);
        float a = clamp(uAlpha + fresnel * uEdge + caustic * 0.07, 0.0, 0.72) * ex * ey;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(POOL_CENTER);
  mesh.renderOrder = 15;
  mesh.raycast = () => {};
  return {
    mesh,
    update({ elapsed, look, sunDir, liveMotion }) {
      if (liveMotion) uniforms.uTime.value = elapsed;
      uniforms.uSky.value.fromArray(look.sky);
      uniforms.uBody.value.fromArray(look.body);
      uniforms.uGlint.value.fromArray(look.glint).multiplyScalar(look.shine);
      uniforms.uCaustic.value = look.caustic;
      uniforms.uAlpha.value = look.alpha;
      uniforms.uEdge.value = look.edge;
      uniforms.uSunDir.value.copy(sunDir);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** One quad per window pane: invisible by day, it fades to the lit room after sunset. */
function createLitWindows(onChange) {
  const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  material.color.setRGB(1.0, 0.86, 0.66);
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = "VillaLitWindows";
  mesh.renderOrder = LIT_WINDOWS_RENDER_ORDER;
  mesh.visible = false;
  let ready = false;
  let disposed = false;
  Promise.all([
    fetch(`${LIT_WINDOWS_URL}.json`).then((r) => r.json()),
    new THREE.TextureLoader().loadAsync(`${LIT_WINDOWS_URL}.webp`),
  ]).then(([{ vetri }, map]) => {
    if (disposed) return map.dispose();
    // On WebGPU the working space is already sRGB: decoding the picture would darken it.
    map.colorSpace =
      THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    material.map = map;
    material.needsUpdate = true;
    const position = [], uv = [], index = [];
    for (const { angoli, uv: [u0, v0, u1, v1] } of vetri) {
      const i = position.length / 3;
      position.push(...angoli.flat());
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    mesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    mesh.geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    mesh.geometry.setIndex(index);
    ready = true;
    onChange();
  }).catch((err) => console.warn("[VillaAtmosphere] Lit windows unavailable:", err));
  return {
    mesh,
    update(strength) {
      material.opacity = strength;
      mesh.visible = ready && strength > 0.01;
    },
    dispose() {
      disposed = true;
      mesh.geometry.dispose();
      material.map?.dispose();
      material.dispose();
    },
  };
}

/**
 * Invisible depth-only stand-in for the exterior architecture, terrain, trees and furniture.
 *
 * Gaussian splats never write depth (depthWrite: false), so before this the pool water,
 * the lantern cores and the fireflies passed every depth test and floated in front of the
 * garage, roofs, walls, slopes and olives whenever the pool was behind them. This mesh writes depth
 * only (colorWrite: false). It sits in the transparent queue with a renderOrder between the
 * splat renderer (0) and the water (15): the splats are already on screen when it draws,
 * so they are never touched, and everything drawn after it is clipped where the villa
 * really stands in front. Until the GLB has loaded the water simply draws as before.
 */
function createExteriorOccluder(isNodeRenderer, onReady) {
  const group = new THREE.Group();
  group.name = "VillaExteriorDepthOccluder";

  const params = {
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    // Opaque meshes draw before the transparent splats and would hide splats behind them:
    // the transparent queue keeps the occluder after the splats.
    transparent: true,
    blending: THREE.NoBlending,
    // Decimated proxy, winding not guaranteed: occlude from both sides in one pass.
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    fog: false,
  };
  const material = isNodeRenderer
    ? new MeshBasicNodeMaterial(params)
    : new THREE.MeshBasicMaterial(params);

  const geometries = [];
  let disposed = false;
  const draco = new DRACOLoader().setDecoderPath("./draco/");
  new GLTFLoader()
    .setDRACOLoader(draco)
    .loadAsync(EXTERIOR_OCCLUDER_URL)
    .then((gltf) => {
      const sources = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((obj) => {
        if (obj.isMesh) sources.push(obj);
      });
      for (const src of sources) {
        const mats = Array.isArray(src.material) ? src.material : [src.material];
        for (const m of mats) m?.dispose?.();
        if (disposed) {
          src.geometry.dispose();
          continue;
        }
        const geo = src.geometry;
        geo.applyMatrix4(src.matrixWorld);
        geometries.push(geo);
        const mesh = new THREE.Mesh(geo, material);
        mesh.name = src.name || "ExteriorOccluder";
        mesh.renderOrder = EXTERIOR_OCCLUDER_RENDER_ORDER;
        mesh.raycast = () => {}; // keep double-click focus on the splats
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
      }
      if (!disposed && geometries.length > 0) onReady();
    })
    .catch((err) => {
      console.warn("[VillaAtmosphere] Exterior depth occluder unavailable:", err);
    })
    .finally(() => draco.dispose());

  return {
    group,
    dispose() {
      disposed = true;
      group.clear();
      for (const geo of geometries) geo.dispose();
      geometries.length = 0;
      material.dispose();
    },
  };
}

/**
 * Crisp pinpoint glow sprite texture (sharp hot core + smooth exponential falloff, no fuzzy flat disc).
 */
function createGlowDotTexture(stops) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

const FLAME_DOT = [
  [0, "rgba(255,255,255,1)"], [0.14, "rgba(255,244,218,0.88)"], [0.42, "rgba(255,204,132,0.22)"],
  [0.75, "rgba(255,180,96,0.04)"], [1, "rgba(255,180,96,0)"],
];
const SUN_DISC = [[0, "rgba(255,255,255,1)"], [0.82, "rgba(255,255,255,1)"], [1, "rgba(255,255,255,0)"]];
const SUN_GLOW = [
  [0, "rgba(255,255,255,1)"], [0.06, "rgba(255,255,255,0.62)"], [0.14, "rgba(255,255,255,0.34)"], [0.28, "rgba(255,255,255,0.15)"],
  [0.55, "rgba(255,255,255,0.04)"], [1, "rgba(255,255,255,0)"],
];
const STAR_DOT = [
  [0, "rgba(255,255,255,1)"], [0.3, "rgba(255,255,255,0.85)"], [0.55, "rgba(255,255,255,0.22)"], [1, "rgba(255,255,255,0)"],
];
/** Colours written as they appear on screen, whatever space the renderer works in. */
const WORKING_SPACE = THREE.SRGBColorSpace;
const STAR_COUNT = 620;
const SKY_CARDS_DISTANCE = 1850;

/** One square per item, seen from the villa under `radius` degrees. */
function skyCards(items) {
  const position = [], color = [], uv = [], index = [];
  const right = new THREE.Vector3(), up = new THREE.Vector3(), corner = new THREE.Vector3();
  items.forEach((item, i) => {
    right.crossVectors(item.direction, THREE.Object3D.DEFAULT_UP).normalize();
    up.crossVectors(right, item.direction);
    const half = Math.tan(THREE.MathUtils.degToRad(item.radius)) * SKY_CARDS_DISTANCE;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.copy(item.direction).multiplyScalar(SKY_CARDS_DISTANCE).addScaledVector(right, x * half).addScaledVector(up, y * half);
      position.push(corner.x, corner.y, corner.z);
      color.push(...item.color);
      uv.push((x + 1) / 2, (y + 1) / 2);
    }
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** Azimuth from north towards east and elevation of the sun, in degrees: early afternoon, sunset, behind the hills. */
const SUN_PATH = [
  { t: 0, azimuth: 157, elevation: 37.9 },
  { t: 0.5, azimuth: 246, elevation: 12.5 },
  { t: 0.7, azimuth: 258, elevation: -4 },
];

function sunAt(t) {
  const next = Math.max(1, SUN_PATH.findIndex((stop) => t <= stop.t));
  const from = SUN_PATH[next - 1];
  const to = SUN_PATH[next];
  const k = (t - from.t) / (to.t - from.t);
  return { azimuth: lerp(from.azimuth, to.azimuth, k), elevation: lerp(from.elevation, to.elevation, k) };
}

/** Full moon with its seas. */
function createMoonTexture() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / 2, size / 2);
  const face = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.96);
  face.addColorStop(0, "#fffdf4");
  face.addColorStop(0.8, "#f7f3e6");
  face.addColorStop(0.95, "#e4e0d6");
  face.addColorStop(1, "rgba(228, 224, 214, 0)");
  ctx.fillStyle = face;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.globalCompositeOperation = "source-atop";
  for (const [x, y, r] of [
    [-0.34, -0.38, 0.3], [0.16, -0.3, 0.2], [0.4, -0.12, 0.2], [0.56, 0.12, 0.13], [-0.5, 0.02, 0.32], [-0.2, 0.36, 0.2],
  ]) {
    const sea = ctx.createRadialGradient(x, y, 0, x, y, r);
    sea.addColorStop(0, "rgba(120, 124, 130, 0.42)");
    sea.addColorStop(1, "rgba(120, 124, 130, 0)");
    ctx.fillStyle = sea;
    ctx.fillRect(-1, -1, 2, 2);
  }
  return new THREE.CanvasTexture(canvas);
}

/** Sun, stars and moon, fireflies, glow of the bulbs. */
function createStarsAndFireflies(onChange) {
  const dotTex = createGlowDotTexture(FLAME_DOT);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 1. Stars and moon: small cards facing the villa, because WebGPU draws every point one pixel wide.
  const starCards = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const azimuth = rand() * Math.PI * 2;
    const elevation = Math.asin(0.05 + rand() * 0.94);
    // Each magnitude has about three times the stars of the one before: few bright, many faint.
    const magnitude = 4.6 + Math.log10(0.004 + rand() * 0.996) / 0.48;
    const light = Math.min(1, Math.pow(10, -0.32 * magnitude) * 2.2);
    const warm = rand();
    const tint = warm > 0.82 ? [1, 0.84, 0.66] : warm > 0.5 ? [1, 0.97, 0.92] : [0.8, 0.89, 1];
    starCards.push({
      direction: new THREE.Vector3(
        Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth)),
      radius: 0.1 + 0.12 * light, // degrees
      color: tint.map((c) => c * (0.24 + 0.76 * light) * Math.min(1, Math.sin(elevation) * 3.2)),
    });
  }
  const starMat = new THREE.MeshBasicMaterial({
    map: createGlowDotTexture(STAR_DOT),
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const stars = new THREE.Mesh(skyCards(starCards), starMat);
  stars.renderOrder = -95;
  stars.frustumCulled = false;
  stars.raycast = () => {};

  // The sun is not in the pictures: it goes down on its own while they fade into each other.
  const sun = new THREE.Group();
  const sunCard = (stops, radius) => {
    // Light on light: the disc can only be brighter than the glow and the sky behind it.
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({
        map: createGlowDotTexture(stops),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    card.scale.setScalar(Math.tan(THREE.MathUtils.degToRad(radius)) * SKY_CARDS_DISTANCE);
    card.renderOrder = -93;
    card.frustumCulled = false;
    card.raycast = () => {};
    sun.add(card);
    return card.material;
  };
  const sunGlow = sunCard(SUN_GLOW, 11);
  const sunDisc = sunCard(SUN_DISC, 0.5);

  const moonMat = new THREE.MeshBasicMaterial({
    map: createMoonTexture(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const moonDirection = new THREE.Vector3(...LIGHT_KEYS.at(-1).sun).normalize();
  const moon = new THREE.Mesh(skyCards([{ direction: moonDirection, radius: 0.42, color: [1, 1, 1] }]), moonMat);
  moon.renderOrder = -94;
  moon.frustumCulled = false;
  moon.raycast = () => {};

  // 2. Fireflies over the lavender and among the olives, each with its own flash.
  const motes = new THREE.Group();
  for (let i = 0; i < 38; i++) {
    const mote = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: dotTex,
        color: 0xe9ff9a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    const home =
      i % 2 === 0
        ? new THREE.Vector3(-12 + rand() * 26, -1.2 + rand() * 2.4, 14 + rand() * 18)
        : new THREE.Vector3(6 + rand() * 22, 0.2 + rand() * 2.8, -20 + rand() * 28);
    mote.userData = { home, phase: rand() * Math.PI * 2, pace: 0.4 + rand() * 0.6, reach: 0.3 + rand() * 0.7 };
    mote.position.copy(home);
    mote.scale.setScalar(0.13);
    mote.renderOrder = 22;
    motes.add(mote);
  }

  // 3. Glow of the bulbs you can see: lanterns, pendants, sconces, bollards and cone uplights,
  // where the Blender scene has them (tools/luci_splat.py writes the list).
  const warmMat = new THREE.SpriteMaterial({
    map: dotTex,
    color: new THREE.Color(0xffc97a),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  // The bodies of lanterns, sconces and bollards belong to the depth proxy, which would hide a glow
  // drawn inside them: `front` metres bring it out towards the eye.
  const haloGroup = new THREE.Group();
  const towardsEye = new THREE.Vector3();
  fetch(FIXTURES_URL)
    .then((r) => r.json())
    .then((fixtures) => {
      for (const { pos, size, front } of fixtures) {
        const sprite = new THREE.Sprite(warmMat);
        const lamp = new THREE.Vector3().fromArray(pos);
        sprite.position.copy(lamp);
        sprite.scale.setScalar(size);
        sprite.renderOrder = 20;
        if (front) {
          sprite.onBeforeRender = (_renderer, _scene, camera) => {
            towardsEye.setFromMatrixPosition(camera.matrixWorld).sub(lamp);
            const step = Math.min(front, towardsEye.length() / 2);
            sprite.position.copy(lamp).add(towardsEye.setLength(step));
            sprite.updateMatrixWorld();
          };
        }
        haloGroup.add(sprite);
      }
      onChange();
    })
    .catch((err) => console.warn("[VillaAtmosphere] Lamp list unavailable:", err));

  return {
    sun,
    stars,
    moon,
    starMat,
    motes,
    haloGroup,
    warmMat,
    update(elapsed, t, { stars: starlight, lamps }, night, liveMotion) {
      sun.visible = t > 0.12 && t < SUN_PATH.at(-1).t;
      if (sun.visible) {
        const { azimuth, elevation } = sunAt(t);
        const height = THREE.MathUtils.degToRad(elevation);
        const heading = THREE.MathUtils.degToRad(azimuth);
        sun.position.set(Math.cos(height) * Math.sin(heading), Math.sin(height), -Math.cos(height) * Math.cos(heading));
        sun.position.multiplyScalar(SKY_CARDS_DISTANCE);
        sun.lookAt(0, 0, 0);
        const redness = 1 - THREE.MathUtils.smoothstep(elevation, -1, 14);
        const shown = THREE.MathUtils.smoothstep(t, 0.12, 0.36);
        sunDisc.color.setRGB(...lerpRGB([1, 0.95, 0.8], [0.7, 0.42, 0.08], redness), WORKING_SPACE);
        sunGlow.color.setRGB(...lerpRGB([1, 0.8, 0.52], [1, 0.46, 0.16], redness), WORKING_SPACE);
        sunDisc.opacity = shown;
        sunGlow.opacity = shown * lerp(0.5, 0.36, redness);
      }

      starMat.opacity = starlight * (0.94 + 0.06 * Math.sin(elapsed * 1.1));
      stars.visible = starMat.opacity > 0.01;
      moonMat.opacity = THREE.MathUtils.smoothstep(starlight, 0.3, 1);
      moon.visible = moonMat.opacity > 0.01;

      motes.visible = night > 0.6;
      if (motes.visible) {
        for (const mote of motes.children) {
          const { home, phase, pace, reach } = mote.userData;
          // Half a second of light, then dark for a few seconds. Without motion they simply glow.
          const flash = liveMotion ? Math.max(0, Math.sin(elapsed * (0.9 + pace) + phase * 3)) ** 5 : 0.4;
          mote.material.opacity = flash * 0.8 * THREE.MathUtils.smoothstep(night, 0.6, 1);
          if (!liveMotion) continue;
          mote.position.set(
            home.x + Math.sin(elapsed * pace * 0.45 + phase) * reach * 1.1,
            home.y + Math.sin(elapsed * pace * 0.75 + phase * 1.7) * 0.32,
            home.z + Math.cos(elapsed * pace * 0.42 + phase * 0.8) * reach,
          );
        }
      }

      warmMat.opacity = lamps * 0.3;
      haloGroup.visible = lamps > 0.02;
    },
    dispose() {
      for (const card of sun.children) {
        card.geometry.dispose();
        card.material.map.dispose();
        card.material.dispose();
      }
      stars.geometry.dispose();
      starMat.map.dispose();
      starMat.dispose();
      moon.geometry.dispose();
      moonMat.map.dispose();
      moonMat.dispose();
      for (const mote of motes.children) mote.material.dispose();
      warmMat.dispose();
      dotTex.dispose();
    },
  };
}

/**
 * Time of day of the exterior: light mix of the splats, sky, pool water, lit windows, stars.
 *
 * `lightMix` is the colour shared by every splat batch of a model that carries the four lights
 * (see VillaSplatEngine.loadSource). Models without them, such as a file opened by the visitor,
 * only get a plain tint.
 */
export class VillaAtmosphereEngine {
  constructor(scene, renderer, horizonDome, { onChange, lightMix, hasMeasuredLight, skyStops } = {}) {
    this.scene = scene;
    this.onChange = onChange || (() => {});
    this.lightMix = lightMix || new THREE.Color();
    this.hasMeasuredLight = hasMeasuredLight || (() => false);

    this.timeOfDay = 0.0; // position on LIGHT_KEYS: 0 day, 0.5 sunset, 0.76 blue hour, 1 night
    this.targetTimeOfDay = 0.0;
    this.exteriorVisible = true;
    this.liveMotion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this._sunDir = new THREE.Vector3();

    const compact = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches;
    this.sky = new VillaSky(scene, horizonDome, { compact, onChange: this.onChange });
    for (const { sky } of LIGHT_KEYS) this.sky.register(sky, skyStops[sky]);

    // Plain tint for models without measured light
    this.ambientEdit = new SplatEdit({
      name: "VillaAtmosphereAmbient",
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY_RGBA,
    });
    this.ambientSdf = new SplatEditSdf({
      type: SplatEditSdfType.ALL,
      color: { r: 1, g: 1, b: 1 },
    });
    this.ambientEdit.add(this.ambientSdf);
    this.ambientEdit.visible = false;
    this.scene.add(this.ambientEdit);

    this.fxGroup = new THREE.Group();
    this.fxGroup.name = "VillaLivingAtmosphereFX";
    // Depth-only villa, terrain & garden proxy: hides water, lamps and fireflies behind walls
    // and trees.
    // It lives in fxGroup so it is shown and hidden together with the effects it clips.
    this.occluder = createExteriorOccluder(Boolean(renderer?.isWebGPURenderer), () => this.onChange());
    this.fxGroup.add(this.occluder.group);
    this.water = createAnimatedPoolWater(Boolean(renderer?.isWebGPURenderer));
    this.fxGroup.add(this.water.mesh);
    this.poolLights = createPoolLights(Boolean(renderer?.isWebGPURenderer), POOL_CENTER, POOL_SIZE);
    this.fxGroup.add(this.poolLights.mesh);
    this.litWindows = createLitWindows(() => this.onChange());
    this.fxGroup.add(this.litWindows.mesh);

    this.particles = createStarsAndFireflies(() => this.onChange());
    this.fxGroup.add(this.particles.sun, this.particles.stars, this.particles.moon);
    this.fxGroup.add(this.particles.motes);
    this.fxGroup.add(this.particles.haloGroup);
    this.scene.add(this.fxGroup);

    this._applyAtmosphere(0.0, 0);
  }

  setExteriorVisible(visible) {
    this.exteriorVisible = Boolean(visible);
    this.fxGroup.visible = this.exteriorVisible;
    this._tintPlainModel(this.timeOfDay);
  }

  setLiveMotion(enabled) {
    this.liveMotion = Boolean(enabled);
  }

  /** Fetches the skies of the other hours, so the first change of hour has them ready. */
  preloadSkies() {
    for (const { sky } of LIGHT_KEYS) this.sky.load(sky);
  }

  /** Smoothly animate or jump immediately to timeOfDay in [0..1] (see LIGHT_KEYS). */
  setTimeOfDay(t, { instant = false } = {}) {
    const clamped = Math.max(0, Math.min(1, Number(t) || 0));
    this.targetTimeOfDay = clamped;
    if (instant) {
      this.timeOfDay = clamped;
      this._applyAtmosphere(clamped, performance.now() * 0.001);
      this.onChange();
    }
  }

  getClockLabel(t = this.targetTimeOfDay) {
    const { from, to, k } = lightAt(t);
    const minutes = Math.round(lerp(from.clock, to.clock, k));
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    const phase = t < 0.25 ? "Giorno" : t < 0.63 ? "Tramonto" : t < 0.88 ? "Ora blu" : "Notte";
    return { phase, clock: `${hh}:${mm}` };
  }

  /** Mood multiplier for 360° interiors & Dollhouse. */
  getLightingState(t = this.timeOfDay) {
    // Cozy warm dusk & intimate evening without muddy cast
    const intTint =
      t <= 0.5
        ? lerpRGB([1.0, 1.0, 1.0], [1.01, 0.92, 0.80], t * 2.0)
        : lerpRGB([1.01, 0.92, 0.80], [0.74, 0.66, 0.58], (t - 0.5) * 2.0);
    const { from, to, k } = lightAt(t);
    const outside = from.outside.map((color, i) => lerpRGB(color, to.outside[i], k));
    return { t, night: Math.max(0, (t - 0.5) * 2.0), intTint, outside };
  }

  _tintPlainModel(t) {
    this.ambientEdit.visible = this.exteriorVisible && t > 0.004 && !this.hasMeasuredLight();
    if (!this.ambientEdit.visible) return;
    const tint =
      t <= 0.5
        ? lerpRGB([1, 1, 1], [0.91, 0.76, 0.6], t * 2)
        : lerpRGB([0.91, 0.76, 0.6], [0.14, 0.18, 0.27], (t - 0.5) * 2);
    [this.ambientSdf.color.r, this.ambientSdf.color.g, this.ambientSdf.color.b] = tint;
  }

  _applyAtmosphere(t, elapsed) {
    const { from, to, k } = lightAt(t);
    const [r, g, b] = lerpRGB(from.mix, to.mix, k);
    this.lightMix.r = r;
    this.lightMix.g = g;
    this.lightMix.b = b;
    this._tintPlainModel(t);
    this.sky.show(from.sky, to.sky, k);

    this._sunDir.set(...lerpRGB(from.sun, to.sun, k)).normalize();
    const look = {};
    for (const [name, value] of Object.entries(from.water)) {
      look[name] = Array.isArray(value) ? lerpRGB(value, to.water[name], k) : lerp(value, to.water[name], k);
    }
    const { night } = this.getLightingState(t);
    this.water.update({ elapsed, look, sunDir: this._sunDir, liveMotion: this.liveMotion });
    this.poolLights.update(look.lamps, elapsed, this.liveMotion);
    this.particles.update(
      elapsed,
      t,
      { stars: lerp(from.stars, to.stars, k), lamps: lerp(from.lamps, to.lamps, k) },
      night,
      this.liveMotion,
    );
    this.litWindows.update(lerp(from.windows, to.windows, k));
  }

  /** Called every animation frame. Returns true if the scene needs a render pass. */
  update(dt, nowMs) {
    const elapsed = nowMs * 0.001;
    const diff = this.targetTimeOfDay - this.timeOfDay;
    let changed = false;

    if (Math.abs(diff) > 0.0015) {
      const step = Math.min(1, dt * 4.5);
      this.timeOfDay += diff * step;
      if (Math.abs(this.targetTimeOfDay - this.timeOfDay) <= 0.002) {
        this.timeOfDay = this.targetTimeOfDay;
      }
      changed = true;
    }

    if (this.exteriorVisible && (changed || this.liveMotion)) {
      this._applyAtmosphere(this.timeOfDay, elapsed);
      return true;
    }
    if (changed) {
      this._applyAtmosphere(this.timeOfDay, elapsed);
      return true;
    }
    return false;
  }

  dispose() {
    this.scene.remove(this.ambientEdit, this.fxGroup);
    this.sky.dispose();
    this.occluder.dispose();
    this.water.dispose();
    this.poolLights.dispose();
    this.litWindows.dispose();
    this.particles.dispose();
  }
}
