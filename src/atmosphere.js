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

// Physically-based MULTIPLICATIVE 2700K architectural light volumes tucked strictly inside
// real fixtures, vaulted veranda bays, under-pergola seating, portal arches & terrace lanterns.
// Using MULTIPLY_RGBA preserves stone mortar contrast and dark shadows (zero milky additive fog!)
// and keeps roof parapets and pergola tops dark and sculptural at night.
const WARM_ARCHITECTURAL_LIGHTS = [
  // Veranda East arched gallery & outdoor dining table (2 rattan pendants, strictly below roof slab)
  {
    id: "veranda_dining",
    type: SplatEditSdfType.BOX,
    pos: [1.85, 0.78, 4.80],
    scale: [1.45, 1.15, 2.40],
    radius: 0.25,
    strength: 1.05,
    sunsetStrength: 0.85,
  },
  // Veranda SW vaulted lounge bay (oak daybeds, jute rug & floor lanterns, below roof slab)
  {
    id: "veranda_lounge",
    type: SplatEditSdfType.BOX,
    pos: [-2.65, 0.78, 8.85],
    scale: [2.90, 1.15, 1.80],
    radius: 0.25,
    strength: 1.18,
    sunsetStrength: 0.65,
  },
  // Curved stone steps between veranda & central solarium loungers (subtle warm step light)
  {
    id: "solarium_steps",
    type: SplatEditSdfType.SPHERE,
    pos: [-0.85, -0.82, 14.50],
    radius: 1.55,
    strength: 0.56,
    sunsetStrength: 0.18,
  },
  // Solarium Puglian cane pergola (strictly UNDER the canopy at Y=-1.1..+0.6, never lighting roof top)
  {
    id: "pergola_under",
    type: SplatEditSdfType.BOX,
    pos: [-4.55, -0.38, 16.65],
    scale: [2.15, 0.78, 1.65],
    radius: 0.22,
    strength: 0.88,
    sunsetStrength: 0.24,
  },
  // Pool terrace East loungers & striped parasols (low warm lantern light below parasol tops)
  {
    id: "pool_lanterns_east",
    type: SplatEditSdfType.BOX,
    pos: [7.40, -1.95, 24.40],
    scale: [1.55, 0.85, 3.00],
    radius: 0.25,
    strength: 0.82,
    sunsetStrength: 0.32,
  },
  // Pool coping West bronze lanterns (tight low warm pools, zero spill onto olive foliage)
  {
    id: "pool_lantern_nw",
    type: SplatEditSdfType.SPHERE,
    pos: [-6.35, -2.02, 21.15],
    radius: 1.35,
    strength: 0.76,
    sunsetStrength: 0.45,
  },
  {
    id: "pool_lantern_sw",
    type: SplatEditSdfType.SPHERE,
    pos: [-6.35, -2.02, 27.80],
    radius: 1.35,
    strength: 0.76,
    sunsetStrength: 0.45,
  },
  // Trulli Central Portal C4 & stone steps (warm interior hearth glow spilling strictly out the arch)
  {
    id: "trulli_portal_c4",
    type: SplatEditSdfType.SPHERE,
    pos: [3.55, 0.85, -14.30],
    radius: 2.05,
    strength: 1.08,
    sunsetStrength: 0.85,
  },
  // Soggiorno & Ingresso East arched window spill onto limestone court
  {
    id: "east_arch_south",
    type: SplatEditSdfType.SPHERE,
    pos: [3.65, 0.78, -2.80],
    radius: 1.95,
    strength: 0.86,
    sunsetStrength: 0.65,
  },
  // Trulli East stone facade recessed base grazers (keeps conical roofs sculptural above)
  {
    id: "east_trulli_mid",
    type: SplatEditSdfType.SPHERE,
    pos: [2.95, 0.65, -8.80],
    radius: 1.85,
    strength: 0.72,
    sunsetStrength: 0.45,
  },
  {
    id: "east_trulli_north",
    type: SplatEditSdfType.SPHERE,
    pos: [3.55, 0.70, -20.50],
    radius: 2.05,
    strength: 0.76,
    sunsetStrength: 0.50,
  },
];

// Trulli cones, south to north: axis, height of the pinnacle, radius where the cone leaves the
// roof, and the small uplights resting in the valley around it. Heights and valleys are measured
// on exterior_occluder.glb, so every light sits on the roof and is hidden by the cones in front.
const TRULLI_CONES = [
  { x: 0.70, z: -8.91, top: 6.16, radius: 1.60, spots: [[1.9, 2.51, -10.11], [1.62, 2.34, -7.31], [-0.9, 2.51, -8.91]] },
  { x: 1.74, z: -11.59, top: 5.51, radius: 1.40, spots: [[2.77, 2.36, -12.62], [2.52, 2.3, -10.25], [0.0, 2.39, -11.12]] },
  { x: -2.84, z: -11.37, top: 5.90, radius: 2.05, spots: [[-0.76, 2.51, -11.93], [-2.27, 2.45, -9.24], [-5.11, 2.36, -10.76], [-3.4, 2.52, -13.45]] },
  { x: 1.86, z: -14.70, top: 6.64, radius: 2.10, spots: [[2.88, 2.47, -16.48], [3.52, 2.36, -13.04], [0.81, 2.39, -12.88], [0.34, 2.51, -16.22]] },
  { x: -2.54, z: -15.61, top: 6.13, radius: 2.05, spots: [[-0.72, 2.38, -16.66], [-1.42, 2.39, -13.66], [-4.06, 2.44, -14.09], [-3.62, 2.39, -17.47]] },
  { x: 2.83, z: -17.65, top: 4.89, radius: 1.40, spots: [[3.68, 2.43, -19.12], [3.18, 2.46, -16.35], [1.48, 2.38, -18.01]] },
  { x: 3.15, z: -21.24, top: 5.97, radius: 2.05, spots: [[4.67, 2.37, -22.76], [4.62, 2.41, -20.39], [2.12, 2.43, -19.46], [1.63, 2.39, -22.76]] },
  { x: -1.13, z: -22.26, top: 5.79, radius: 2.10, spots: [[0.86, 2.4, -23.41], [-0.57, 2.36, -20.18], [-3.17, 2.39, -21.08], [-2.28, 2.39, -24.25]] },
];
const CONE_WASH_Y = 2.95;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRGB(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function rgbToCss(rgb, alpha = 1) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0] * 255)));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1] * 255)));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2] * 255)));
  return alpha >= 0.999 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

// Sky gradient stops (top zenith -> upper sky -> twilight band -> horizon -> Puglian earth below)
const SKY_DAY = [
  [0.0, [0.255, 0.482, 0.725]],
  [0.24, [0.392, 0.608, 0.816]],
  [0.42, [0.635, 0.768, 0.882]],
  [0.492, [0.815, 0.866, 0.898]],
  [0.508, [0.680, 0.695, 0.545]],
  [0.57, [0.565, 0.605, 0.430]],
  [0.74, [0.435, 0.485, 0.320]],
  [1.0, [0.335, 0.382, 0.240]],
];

const SKY_SUNSET = [
  [0.0, [0.068, 0.132, 0.325]],
  [0.24, [0.165, 0.215, 0.415]],
  [0.39, [0.465, 0.295, 0.405]],
  [0.462, [0.825, 0.445, 0.305]],
  [0.495, [0.975, 0.705, 0.415]],
  [0.512, [0.335, 0.245, 0.185]],
  [0.64, [0.165, 0.155, 0.125]],
  [1.0, [0.085, 0.085, 0.078]],
];

const SKY_NIGHT = [
  [0.0, [0.008, 0.015, 0.042]],
  [0.24, [0.016, 0.030, 0.074]],
  [0.42, [0.030, 0.052, 0.112]],
  [0.492, [0.048, 0.078, 0.148]],
  [0.510, [0.028, 0.040, 0.062]],
  [0.60, [0.018, 0.026, 0.040]],
  [0.76, [0.012, 0.018, 0.026]],
  [1.0, [0.008, 0.012, 0.018]],
];

/**
 * Creates the live WebGPU TSL (or WebGL2 fallback) animated pool water surface.
 * Splats write no depth, so the water is hidden behind walls, roofs, terrain and trees by the
 * depth-only exterior occluder drawn just before it (see createExteriorOccluder).
 */
function createAnimatedPoolWater(isNodeRenderer) {
  const geo = new THREE.PlaneGeometry(POOL_SIZE.width, POOL_SIZE.depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  if (isNodeRenderer) {
    const uNight = uniform(0.0);
    const uSunset = uniform(0.0);
    const uWaterAmp = uniform(1.0);
    const uSunDir = uniform(new THREE.Vector3(-0.55, 0.62, -0.55).normalize());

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

      // Sky reflection color per time-of-day (warm amber-coral at sunset, deep indigo-silver at night)
      const skyDay = vec3(0.56, 0.80, 0.94);
      const skySet = vec3(0.98, 0.56, 0.30);
      const skyNit = vec3(0.05, 0.12, 0.24);
      const skyRefl = mix(mix(skyDay, skySet, uSunset), skyNit, uNight);

      // Luminous underwater body (clear emerald-turquoise by day, warm-deep dusk teal at sunset, backlit aquamarine at night)
      const bodyDay = vec3(0.16, 0.62, 0.68);
      const bodySet = vec3(0.16, 0.34, 0.40);
      const bodyNit = vec3(0.03, 0.40, 0.52);
      const waterBody = mix(mix(bodyDay, bodySet, uSunset), bodyNit, uNight);

      const glintDay = vec3(1.0, 0.99, 0.94);
      const glintSet = vec3(1.0, 0.78, 0.44);
      const glintNit = vec3(0.48, 0.86, 0.96);
      const glintCol = mix(mix(glintDay, glintSet, uSunset), glintNit, uNight);

      // Soft localized underwater LED pool glow centered gently along the 4 recessed wall lamps
      const ledL = pow(clamp(float(1.0).sub(abs(uv().x.sub(0.24)).mul(2.4)), 0.0, 1.0), float(2.0));
      const ledR = pow(clamp(float(1.0).sub(abs(uv().x.sub(0.76)).mul(2.4)), 0.0, 1.0), float(2.0));
      const wallV = float(1.0).sub(abs(uv().y.sub(0.5)).mul(1.7));
      const basinGlow = clamp(ledL.add(ledR).mul(clamp(wallV, 0.2, 1.0)), 0.15, 1.0);

      const reflWeight = mix(float(0.54), float(0.74), uSunset);
      const ledShimmer = caustic.mul(mix(float(0.09), float(0.18), uNight));
      const baseMix = mix(waterBody, skyRefl, fresnel.mul(reflWeight));
      const finalRgb = baseMix
        .add(vec3(0.08, 0.52, 0.64).mul(basinGlow.mul(uNight).mul(0.24)))
        .add(vec3(0.24, 0.78, 0.88).mul(ledShimmer))
        .add(glintCol.mul(spec.mul(mix(float(0.92), float(0.42), uNight))))
        .add(vec3(0.03, 0.08, 0.10).mul(ripple.mul(0.22)));

      return finalRgb;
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
      const baseAlpha = mix(mix(float(0.22), float(0.34), uSunset), float(0.32), uNight)
        .add(fresnel.mul(mix(float(0.25), float(0.38), uSunset)))
        .add(caustic.mul(mix(float(0.07), float(0.11), uNight)));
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
      update({ night, sunset, sunDir, liveMotion }) {
        uNight.value = night;
        uSunset.value = sunset;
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
    uNight: { value: 0 },
    uSunset: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.55, 0.62, -0.55).normalize() },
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
      uniform float uNight;
      uniform float uSunset;
      uniform vec3 uSunDir;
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
        vec3 skyRefl = mix(mix(vec3(0.56,0.80,0.94), vec3(0.98,0.56,0.30), uSunset), vec3(0.05,0.12,0.24), uNight);
        vec3 body = mix(mix(vec3(0.16,0.62,0.68), vec3(0.16,0.34,0.40), uSunset), vec3(0.03,0.40,0.52), uNight);
        vec3 glint = mix(mix(vec3(1.0,0.99,0.94), vec3(1.0,0.78,0.44), uSunset), vec3(0.48,0.86,0.96), uNight);
        float ledL = pow(clamp(1.0 - abs(vUv.x - 0.24) * 2.4, 0.0, 1.0), 2.0);
        float ledR = pow(clamp(1.0 - abs(vUv.x - 0.76) * 2.4, 0.0, 1.0), 2.0);
        float basinGlow = clamp((ledL + ledR) * clamp(1.0 - abs(vUv.y - 0.5) * 1.7, 0.2, 1.0), 0.15, 1.0);
        vec3 col = mix(body, skyRefl, fresnel * mix(0.54, 0.74, uSunset))
          + vec3(0.08,0.52,0.64) * basinGlow * uNight * 0.24
          + vec3(0.24,0.78,0.88) * caustic * mix(0.09, 0.18, uNight)
          + glint * spec * mix(0.92, 0.42, uNight);
        float ex = smoothstep(0.0, 0.025, vUv.x) * smoothstep(0.0, 0.025, 1.0 - vUv.x);
        float ey = smoothstep(0.0, 0.035, vUv.y) * smoothstep(0.0, 0.035, 1.0 - vUv.y);
        float a = clamp(mix(mix(0.22, 0.34, uSunset), 0.32, uNight) + fresnel * mix(0.25, 0.38, uSunset) + caustic * mix(0.07, 0.11, uNight), 0.0, 0.72) * ex * ey;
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
    update({ elapsed, night, sunset, sunDir, liveMotion }) {
      if (liveMotion) uniforms.uTime.value = elapsed;
      uniforms.uNight.value = night;
      uniforms.uSunset.value = sunset;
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
    map.colorSpace = THREE.SRGBColorSpace;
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
    update(t) {
      material.opacity = THREE.MathUtils.smoothstep(t, 0.4, 0.8);
      mesh.visible = ready && material.opacity > 0.01;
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
function createGlowDotTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.14, "rgba(255,244,218,0.88)");
  g.addColorStop(0.42, "rgba(255,204,132,0.22)");
  g.addColorStop(0.75, "rgba(255,180,96,0.04)");
  g.addColorStop(1.0, "rgba(255,180,96,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/**
 * Creates a crisp starry night sky dome + delicate olive-grove fireflies + tight candle/bulb cores.
 */
function createStarsAndFireflies() {
  const dotTex = createGlowDotTexture();

  // 1. Crisp starfield dome (varied subtle brightness, high-elevation Mediterranean night sky)
  const starCount = 520;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const elev = 0.06 + Math.pow(rand(), 0.78) * (Math.PI * 0.44);
    const r = 1850;
    starPos[i * 3] = Math.cos(elev) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = Math.sin(elev) * r;
    starPos[i * 3 + 2] = Math.cos(elev) * Math.sin(theta) * r;
    const mag = 0.35 + Math.pow(rand(), 2.2) * 0.65;
    const warm = rand() > 0.72;
    starCol[i * 3] = mag * (warm ? 1.0 : 0.84);
    starCol[i * 3 + 1] = mag * (warm ? 0.92 : 0.91);
    starCol[i * 3 + 2] = mag * (warm ? 0.78 : 1.0);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    map: dotTex,
    vertexColors: true,
    size: 8.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -95;
  stars.frustumCulled = false;

  // 2. Delicate Puglian olive-grove fireflies (small, subtle, natural — kept over garden & olives)
  const moteCount = 38;
  const moteBase = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount * 3);
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const zone = i % 2;
    let x, y, z;
    if (zone === 0) {
      // Lavender garden & south olive edge
      x = -12 + rand() * 26;
      y = -1.2 + rand() * 2.4;
      z = 14 + rand() * 18;
    } else {
      // East olive grove
      x = 6 + rand() * 22;
      y = 0.2 + rand() * 2.8;
      z = -20 + rand() * 28;
    }
    moteBase[i * 3] = motePos[i * 3] = x;
    moteBase[i * 3 + 1] = motePos[i * 3 + 1] = y;
    moteBase[i * 3 + 2] = motePos[i * 3 + 2] = z;
    motePhase[i * 3] = rand() * Math.PI * 2;
    motePhase[i * 3 + 1] = 0.4 + rand() * 0.6;
    motePhase[i * 3 + 2] = 0.3 + rand() * 0.7;
  }
  const moteGeo = new THREE.BufferGeometry();
  const moteAttr = new THREE.BufferAttribute(motePos, 3);
  moteGeo.setAttribute("position", moteAttr);
  const moteMat = new THREE.PointsMaterial({
    map: dotTex,
    color: new THREE.Color(0xffe09c),
    size: 0.18,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.renderOrder = 22;
  motes.frustumCulled = false;

  // 3. Tight, realistic warm 2700K candle/bulb cores placed strictly inside real lanterns & pendants
  // (No bulky floating cyan pool blobs — the TSL water & tight pool SDF handle underwater light cleanly!)
  const haloPositions = [
    // Two rattan pendant bulbs under East veranda dining vault
    { pos: [1.58, 1.85, 4.94], scale: 0.46 },
    { pos: [1.58, 1.85, 3.82], scale: 0.46 },
    // Veranda SW & SE floor lanterns
    { pos: [-5.10, -0.22, 10.42], scale: 0.34 },
    { pos: [3.25, -0.22, 10.46], scale: 0.34 },
    // Pool coping bronze lanterns (NE, SE, NW, SW)
    { pos: [6.75, -2.05, 21.05], scale: 0.36 },
    { pos: [6.85, -2.05, 27.85], scale: 0.36 },
    { pos: [-6.35, -2.05, 21.15], scale: 0.36 },
    { pos: [-6.35, -2.05, 27.80], scale: 0.36 },
    // Uplights at the foot of the trulli cones
    ...TRULLI_CONES.flatMap((cone) => cone.spots.map((pos) => ({ pos, scale: 0.55 }))),
  ];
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
  const haloGroup = new THREE.Group();
  for (const h of haloPositions) {
    const sp = new THREE.Sprite(warmMat);
    sp.position.set(h.pos[0], h.pos[1], h.pos[2]);
    sp.scale.setScalar(h.scale);
    sp.renderOrder = 20;
    haloGroup.add(sp);
  }

  return {
    stars,
    starMat,
    motes,
    moteMat,
    haloGroup,
    warmMat,
    update(elapsed, night, sunset, liveMotion) {
      const duskFactor = Math.max(night, sunset * 0.45);
      starMat.opacity = Math.max(0, (night - 0.12) / 0.88) * (0.78 + 0.10 * Math.sin(elapsed * 1.1));
      stars.visible = starMat.opacity > 0.01;

      if (liveMotion && duskFactor > 0.05) {
        for (let i = 0; i < moteCount; i++) {
          const ph = motePhase[i * 3];
          const spd = motePhase[i * 3 + 1];
          const amp = motePhase[i * 3 + 2];
          motePos[i * 3] = moteBase[i * 3] + Math.sin(elapsed * spd * 0.45 + ph) * amp * 1.1;
          motePos[i * 3 + 1] = moteBase[i * 3 + 1] + Math.sin(elapsed * spd * 0.75 + ph * 1.7) * 0.32;
          motePos[i * 3 + 2] = moteBase[i * 3 + 2] + Math.cos(elapsed * spd * 0.42 + ph * 0.8) * amp * 1.0;
        }
        moteAttr.needsUpdate = true;
      }

      // Subtle fireflies visible mainly from late dusk into night
      moteMat.opacity = Math.max(0, night * 0.42 + sunset * 0.10) * (0.82 + 0.18 * Math.sin(elapsed * 2.1));
      moteMat.size = lerp(0.14, 0.21, night);
      motes.visible = moteMat.opacity > 0.015;

      // Crisp warm candle/bulb cores
      const lightStrength = Math.max(sunset * 0.35, night);
      warmMat.opacity = lightStrength * (0.34 + 0.03 * Math.sin(elapsed * 2.8));
      haloGroup.visible = lightStrength > 0.02;
    },
    dispose() {
      starGeo.dispose();
      starMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      warmMat.dispose();
      dotTex.dispose();
    },
  };
}

/**
 * VillaAtmosphereEngine:
 * - Real-time Day (0.0) <-> Golden Hour Sunset (0.5) <-> Illuminated Night (1.0)
 * - Physically-based MULTIPLY_RGBA volumetric 3DGS relighting (preserves shadows & stone texture)
 * - 2D Equirectangular dynamic Mediterranean sky dome with directional sunset sun bloom & starry night
 * - Live WebGPU TSL animated swimming pool water (golden sunset reflections + nocturnal LED glow)
 * - Delicate olive-grove fireflies & tight architectural lantern cores
 */
export class VillaAtmosphereEngine {
  constructor(scene, renderer, horizonDome, { onChange } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.horizonDome = horizonDome;
    this.onChange = onChange || (() => {});

    this.timeOfDay = 0.0; // 0 = Day 13:00, 0.5 = Sunset 18:45, 1.0 = Night 22:30
    this.targetTimeOfDay = 0.0;
    this.exteriorVisible = true;
    this.liveMotion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this._lastSkyT = -1;
    this._sunDir = new THREE.Vector3(-0.55, 0.62, -0.55).normalize();

    // 2D Equirectangular dynamic sky canvas for directional sunset glow + subtle twilight clouds
    this._skyCanvas = document.createElement("canvas");
    this._skyCanvas.width = 512;
    this._skyCanvas.height = 256;
    this._skyCtx = this._skyCanvas.getContext("2d");
    this._skyTex = new THREE.CanvasTexture(this._skyCanvas);
    this._skyTex.colorSpace = renderer?.isWebGPURenderer
      ? THREE.NoColorSpace
      : THREE.SRGBColorSpace;
    this._skyTex.wrapS = THREE.RepeatWrapping;
    this._skyTex.wrapT = THREE.ClampToEdgeWrapping;
    this._skyTex.magFilter = THREE.LinearFilter;
    this._skyTex.minFilter = THREE.LinearFilter;
    if (this.horizonDome?.material) {
      this.horizonDome.material.map?.dispose?.();
      this.horizonDome.material.map = this._skyTex;
      this.horizonDome.material.needsUpdate = true;
    }

    // 1. Global Day -> Sunset -> Night volumetric splat atmospheric multiplier
    this.ambientEdit = new SplatEdit({
      name: "VillaAtmosphereAmbient",
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY_RGBA,
    });
    this.ambientSdf = new SplatEditSdf({
      type: SplatEditSdfType.ALL,
      color: { r: 1, g: 1, b: 1 },
    });
    this.ambientEdit.add(this.ambientSdf);
    this.scene.add(this.ambientEdit);

    // 2. Physically-based MULTIPLICATIVE 2700K architectural light volumes (tight softEdge = 1.45m)
    this.warmLightsEdit = new SplatEdit({
      name: "VillaArchitecturalWarmLights",
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY_RGBA,
      softEdge: 1.45,
      sdfSmooth: 0.55,
    });
    this.warmLightEntries = [];
    for (const def of WARM_ARCHITECTURAL_LIGHTS) {
      const sdf = new SplatEditSdf({
        type: def.type,
        radius: def.radius,
        color: { r: 1, g: 1, b: 1 },
      });
      sdf.position.set(def.pos[0], def.pos[1], def.pos[2]);
      if (def.scale) {
        sdf.scale.set(def.scale[0], def.scale[1], def.scale[2]);
      }
      this.warmLightsEdit.add(sdf);
      this.warmLightEntries.push({ def, sdf });
    }
    // Uplights around the trulli cones: a warm wash brightest at the foot of the cone and fading
    // with height, plus a paler accent on the white cap. They share the edit with the facade
    // lights so overlapping pools blend instead of multiplying into burnt spots.
    this.coneWashes = [];
    this.coneCaps = [];
    for (const cone of TRULLI_CONES) {
      const wash = new SplatEditSdf({
        type: SplatEditSdfType.ELLIPSOID,
        color: { r: 1, g: 1, b: 1 },
      });
      wash.position.set(cone.x, CONE_WASH_Y, cone.z);
      wash.scale.set(cone.radius + 0.1, (cone.top - 2.3) * 0.42, cone.radius + 0.1);
      const cap = new SplatEditSdf({
        type: SplatEditSdfType.SPHERE,
        radius: 0.24,
        color: { r: 1, g: 1, b: 1 },
      });
      cap.position.set(cone.x, cone.top - 0.42, cone.z);
      this.warmLightsEdit.add(wash, cap);
      this.coneWashes.push(wash);
      this.coneCaps.push(cap);
    }
    this.warmLightsEdit.visible = false;
    this.scene.add(this.warmLightsEdit);

    // 3. Tight underwater pool basin multiplicative luminance (zero bleed onto lawn or olive trees!)
    this.poolGlowEdit = new SplatEdit({
      name: "VillaPoolUnderwaterMultiply",
      rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY_RGBA,
      softEdge: 0.48,
      sdfSmooth: 0.15,
    });
    this.poolGlowSdf = new SplatEditSdf({
      type: SplatEditSdfType.BOX,
      radius: 0.15,
      color: { r: 1, g: 1, b: 1 },
    });
    this.poolGlowSdf.position.set(0.135, -2.88, 24.475);
    this.poolGlowSdf.scale.set(5.95, 0.72, 3.08);
    this.poolGlowEdit.add(this.poolGlowSdf);
    this.poolGlowEdit.visible = false;
    this.scene.add(this.poolGlowEdit);

    // 4. Tiny inner-basin emissive underwater LED fill (strictly inside water walls, softEdge 0.30m)
    this.poolEmissiveEdit = new SplatEdit({
      name: "VillaPoolUnderwaterEmissive",
      rgbaBlendMode: SplatEditRgbaBlendMode.ADD_RGBA,
      softEdge: 0.30,
      sdfSmooth: 0.1,
    });
    this.poolEmissiveSdf = new SplatEditSdf({
      type: SplatEditSdfType.BOX,
      radius: 0.12,
      color: { r: 0, g: 0, b: 0 },
    });
    this.poolEmissiveSdf.position.set(0.135, -2.86, 24.475);
    this.poolEmissiveSdf.scale.set(5.65, 0.50, 2.85);
    this.poolEmissiveEdit.add(this.poolEmissiveSdf);
    this.poolEmissiveEdit.visible = false;
    this.scene.add(this.poolEmissiveEdit);

    // 5. Living exterior group (TSL Pool Water + Stars + Delicate Fireflies + Tight Lantern Cores)
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = "VillaLivingAtmosphereFX";
    // Depth-only villa, terrain & garden proxy: hides water, lantern cores and fireflies behind
    // walls and trees.
    // It lives in fxGroup so it is shown and hidden together with the effects it clips.
    this.occluder = createExteriorOccluder(Boolean(renderer?.isWebGPURenderer), () => this.onChange());
    this.fxGroup.add(this.occluder.group);
    this.water = createAnimatedPoolWater(Boolean(renderer?.isWebGPURenderer));
    this.fxGroup.add(this.water.mesh);
    this.litWindows = createLitWindows(() => this.onChange());
    this.fxGroup.add(this.litWindows.mesh);

    this.particles = createStarsAndFireflies();
    this.fxGroup.add(this.particles.stars);
    this.fxGroup.add(this.particles.motes);
    this.fxGroup.add(this.particles.haloGroup);
    this.scene.add(this.fxGroup);

    this._applyAtmosphere(0.0, 0);
  }

  setExteriorVisible(visible) {
    const next = Boolean(visible);
    this.exteriorVisible = next;
    this.fxGroup.visible = next;
    this.ambientEdit.visible = next && this.timeOfDay > 0.004;
    const hasLights = next && this.timeOfDay > 0.14;
    this.warmLightsEdit.visible = hasLights;
    this.poolGlowEdit.visible = hasLights;
    this.poolEmissiveEdit.visible = next && this.timeOfDay > 0.42;
  }

  setLiveMotion(enabled) {
    this.liveMotion = Boolean(enabled);
  }

  /** Smoothly animate or jump immediately to timeOfDay in [0..1] (0=Day, 0.5=Sunset, 1=Night). */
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
    const minutes =
      t <= 0.5
        ? Math.round(lerp(13 * 60, 18 * 60 + 45, t * 2))
        : Math.round(lerp(18 * 60 + 45, 22 * 60 + 30, (t - 0.5) * 2));
    const hh = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    const phase = t < 0.28 ? "Giorno" : t < 0.72 ? "Tramonto" : "Notte";
    return { phase, clock: `${hh}:${mm}` };
  }

  /** Computes calibrated RGB mood multipliers for 3DGS exterior, 360° interiors & Dollhouse. */
  getLightingState(t = this.timeOfDay) {
    const sunset = Math.max(0, 1 - Math.abs(t - 0.5) * 2.0);
    const night = Math.max(0, (t - 0.5) * 2.0);
    const day = Math.max(0, 1 - t * 2.0);

    // Exterior ambient multiplier on 3DGS splats:
    // - Day (0.0): untouched [1, 1, 1]
    // - Sunset (0.5): rich, non-clipping Golden Hour [0.91, 0.72, 0.54] (deep shadows, warm stone, no clipped peach)
    // - Night (1.0): genuine velvety Mediterranean twilight-night [0.105, 0.145, 0.245] so architectural lights POP!
    let extMul;
    if (t <= 0.5) {
      const k = Math.pow(t * 2.0, 1.08);
      extMul = lerpRGB([1.0, 1.0, 1.0], [0.91, 0.72, 0.54], k);
    } else {
      const k = Math.pow((t - 0.5) * 2.0, 1.12);
      extMul = lerpRGB([0.91, 0.72, 0.54], [0.105, 0.145, 0.245], k);
    }

    // Interior 360° warm evening grade (cozy warm dusk & intimate evening without muddy cast)
    let intTint;
    if (t <= 0.5) {
      intTint = lerpRGB([1.0, 1.0, 1.0], [1.01, 0.92, 0.80], t * 2.0);
    } else {
      intTint = lerpRGB([1.01, 0.92, 0.80], [0.74, 0.66, 0.58], (t - 0.5) * 2.0);
    }

    return { t, day, sunset, night, extMul, intTint };
  }

  _redrawSkyDome(t) {
    if (Math.abs(t - this._lastSkyT) < 0.008) return;
    this._lastSkyT = t;
    const ctx = this._skyCtx;
    const W = this._skyCanvas.width;
    const H = this._skyCanvas.height;

    const fromStops = t <= 0.5 ? SKY_DAY : SKY_SUNSET;
    const toStops = t <= 0.5 ? SKY_SUNSET : SKY_NIGHT;
    const k = t <= 0.5 ? t * 2.0 : (t - 0.5) * 2.0;

    // 1. Vertical base atmospheric gradient
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    for (let i = 0; i < fromStops.length; i++) {
      const pos = fromStops[i][0];
      const col = lerpRGB(fromStops[i][1], toStops[i][1], k);
      grad.addColorStop(pos, rgbToCss(col));
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 2. Directional Sunset Golden Sun Glow (West-SW horizon, tiled seamlessly across u=0/1 wrap!)
    const sunset = Math.max(0, 1 - Math.abs(t - 0.5) * 2.0);
    if (sunset > 0.02) {
      const sunX = W * 0.27;
      const sunY = H * 0.478;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H * 0.506);
      ctx.clip();
      for (const offset of [-W, 0, W]) {
        const sx = sunX + offset;
        const wideGlow = ctx.createRadialGradient(sx, sunY, 4, sx, sunY, W * 0.32);
        wideGlow.addColorStop(0.0, rgbToCss([1.0, 0.86, 0.58], 0.80 * sunset));
        wideGlow.addColorStop(0.24, rgbToCss([0.99, 0.62, 0.34], 0.52 * sunset));
        wideGlow.addColorStop(0.58, rgbToCss([0.82, 0.36, 0.28], 0.20 * sunset));
        wideGlow.addColorStop(1.0, rgbToCss([0.22, 0.16, 0.32], 0));
        ctx.fillStyle = wideGlow;
        ctx.fillRect(0, 0, W, H * 0.506);
      }

      // Subtle backlit evening horizon cloud bands (wrapped seamlessly)
      const bandSpecs = [
        [sunX - 38, H * 0.43, 110, 8, 0.17],
        [sunX + 46, H * 0.40, 95, 7, 0.13],
        [sunX - 8, H * 0.36, 130, 9, 0.10],
        [W * 0.72, H * 0.42, 120, 7, 0.08],
      ];
      for (const [cx, cy, rx, ry, alpha] of bandSpecs) {
        for (const offset of [-W, 0, W]) {
          const x = cx + offset;
          if (x + rx < 0 || x - rx > W) continue;
          const cg = ctx.createRadialGradient(x, cy, 1, x, cy, rx);
          cg.addColorStop(0, rgbToCss([1.0, 0.74, 0.48], alpha * sunset));
          cg.addColorStop(1, rgbToCss([0.65, 0.32, 0.36], 0));
          ctx.save();
          ctx.translate(x, cy);
          ctx.scale(1, ry / rx);
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // 3. Subtle cool silver moonlight atmospheric halo at Night (wrapped seamlessly)
    const night = Math.max(0, (t - 0.5) * 2.0);
    if (night > 0.05) {
      const moonX = W * 0.74;
      const moonY = H * 0.26;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H * 0.502);
      ctx.clip();
      for (const offset of [-W, 0, W]) {
        const mx = moonX + offset;
        const moonGlow = ctx.createRadialGradient(mx, moonY, 2, mx, moonY, W * 0.20);
        moonGlow.addColorStop(0.0, rgbToCss([0.55, 0.72, 0.96], 0.22 * night));
        moonGlow.addColorStop(0.35, rgbToCss([0.24, 0.38, 0.64], 0.10 * night));
        moonGlow.addColorStop(1.0, rgbToCss([0.04, 0.08, 0.18], 0));
        ctx.fillStyle = moonGlow;
        ctx.fillRect(0, 0, W, H * 0.502);
      }
      ctx.restore();
    }

    this._skyTex.needsUpdate = true;
  }

  _applyAtmosphere(t, elapsed) {
    const { sunset, night, extMul } = this.getLightingState(t);

    // 1. Global splat atmospheric multiplier
    this.ambientEdit.visible = this.exteriorVisible && t > 0.004;
    this.ambientSdf.color.r = extMul[0];
    this.ambientSdf.color.g = extMul[1];
    this.ambientSdf.color.b = extMul[2];

    // 2. Physically-based MULTIPLICATIVE 2700K architectural light pools
    // Smoothly ramps from neutral [1,1,1] (Day) -> warm amber glow (Sunset) -> luminous 2700K candlelight (Night)
    const warmActive = this.exteriorVisible && t > 0.14;
    this.warmLightsEdit.visible = warmActive;
    if (warmActive) {
      const flicker = this.liveMotion ? 1.0 + 0.022 * Math.sin(elapsed * 2.6) : 1.0;
      const sunsetRamp = t <= 0.5 ? Math.pow(Math.max(0, (t - 0.14) / 0.36), 1.4) : 1.0 - (t - 0.5) * 2.0;
      const nightRamp = Math.pow(night, 0.85);
      for (const { def, sdf } of this.warmLightEntries) {
        // Target multiplicative gains relative to [1, 1, 1]
        // Sunset: warm accent [1 + 0.52*s, 1 + 0.22*s, 1 - 0.12*s]
        // Night:  warm 2700K restore [1 + 6.9*s, 1 + 3.6*s, 1 + 0.82*s] over dark [0.105, 0.145, 0.245]
        const sSet = def.sunsetStrength * sunsetRamp;
        const sNit = def.strength * nightRamp * flicker;
        sdf.color.r = 1.0 + 0.52 * sSet + 6.90 * sNit;
        sdf.color.g = 1.0 + 0.22 * sSet + 3.65 * sNit;
        sdf.color.b = Math.max(0.75, 1.0 - 0.12 * sSet + 0.82 * sNit);
      }
    }

    // 2b. Trulli cone uplights: steady electric light, softly on at dusk and full at night
    if (warmActive) {
      const dusk = t <= 0.5 ? Math.pow((t - 0.14) / 0.36, 1.4) : 1.0 - night;
      const full = Math.pow(night, 0.85);
      for (const { color } of this.coneWashes) {
        color.r = 1.0 + 0.30 * dusk + 9.2 * full;
        color.g = 1.0 + 0.12 * dusk + 4.4 * full;
        color.b = 1.0 - 0.06 * dusk + 0.8 * full;
      }
      for (const { color } of this.coneCaps) {
        color.r = 1.0 + 0.20 * dusk + 6.2 * full;
        color.g = 1.0 + 0.10 * dusk + 3.6 * full;
        color.b = 1.0 + 1.1 * full;
      }
    }

    // 3. Tight underwater pool basin luminance (MULTIPLY + subtle inner-basin ADD)
    this.poolGlowEdit.visible = warmActive;
    if (warmActive) {
      const shimmer = this.liveMotion ? 1.0 + 0.03 * Math.sin(elapsed * 2.2) : 1.0;
      const setK = t <= 0.5 ? Math.pow(Math.max(0, (t - 0.14) / 0.36), 1.4) : 1.0 - night;
      const nitK = Math.pow(night, 0.85) * shimmer;
      this.poolGlowSdf.color.r = 1.0 + 0.08 * setK - 0.15 * nitK;
      this.poolGlowSdf.color.g = 1.0 + 0.24 * setK + 3.45 * nitK;
      this.poolGlowSdf.color.b = 1.0 + 0.26 * setK + 3.75 * nitK;
    }

    const poolAddActive = this.exteriorVisible && t > 0.42;
    this.poolEmissiveEdit.visible = poolAddActive;
    if (poolAddActive) {
      const addK = Math.pow(Math.max(0, (t - 0.42) / 0.58), 1.3);
      this.poolEmissiveSdf.color.r = 0.008 * addK;
      this.poolEmissiveSdf.color.g = 0.068 * addK;
      this.poolEmissiveSdf.color.b = 0.088 * addK;
    }

    // 4. Dynamic 2D equirectangular sky dome + sun direction vector
    this._redrawSkyDome(t);
    const elev = lerp(0.76, 0.11, Math.min(1, t * 1.45));
    const azim = lerp(-2.35, -1.35, t);
    this._sunDir.set(
      Math.cos(elev) * Math.cos(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.sin(azim),
    ).normalize();

    // 5. Update animated WebGPU TSL pool water & stars/fireflies/lantern cores
    this.water.update({
      elapsed,
      night,
      sunset,
      sunDir: this._sunDir,
      liveMotion: this.liveMotion,
    });
    this.particles.update(elapsed, night, sunset, this.liveMotion);
    this.litWindows.update(t);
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
    this.scene.remove(
      this.ambientEdit,
      this.warmLightsEdit,
      this.poolGlowEdit,
      this.poolEmissiveEdit,
      this.fxGroup,
    );
    this.occluder.dispose();
    this.water.dispose();
    this.litWindows.dispose();
    this.particles.dispose();
    this._skyTex.dispose();
  }
}
