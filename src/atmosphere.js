import {
  SplatEdit,
  SplatEditRgbaBlendMode,
  SplatEditSdf,
  SplatEditSdfType,
} from "gaussian-splat-lite";
import * as THREE from "three";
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
// (ThreeX = Bx + 4.0, ThreeY = Bz, ThreeZ = -(By - 11.0))
const POOL_CENTER = new THREE.Vector3(0.135, -2.348, 24.475);
const POOL_SIZE = { width: 11.94, depth: 6.22 };

// Volumetric 3D architectural night-light anchors placed directly on the 1.70M RAD splats
const ARCHITECTURAL_LIGHTS = [
  // Underwater swimming pool basin (BOX SDF -> luminous turquoise glow)
  {
    id: "pool_basin",
    type: SplatEditSdfType.BOX,
    pos: [0.135, -2.55, 24.475],
    scale: [6.2, 1.45, 3.3],
    radius: 0.55,
    dayColor: [0, 0, 0],
    nightColor: [0.04, 0.42, 0.52],
    sunsetWeight: 0.45,
  },
  // Veranda East arches & outdoor dining table (2 rattan pendants)
  {
    id: "veranda_dining",
    type: SplatEditSdfType.SPHERE,
    pos: [1.58, 1.3, 4.4],
    radius: 4.8,
    nightColor: [0.46, 0.27, 0.11],
    sunsetWeight: 0.4,
  },
  // Veranda SW lounge daybeds
  {
    id: "veranda_lounge",
    type: SplatEditSdfType.SPHERE,
    pos: [-3.1, 0.65, 8.8],
    radius: 4.4,
    nightColor: [0.42, 0.24, 0.09],
    sunsetWeight: 0.35,
  },
  // Solarium Puglian cane pergola
  {
    id: "pergola_solarium",
    type: SplatEditSdfType.SPHERE,
    pos: [-4.55, 0.2, 16.65],
    radius: 4.2,
    nightColor: [0.40, 0.23, 0.09],
    sunsetWeight: 0.35,
  },
  // Pool terrace lanterns (NE & SE parasols / loungers)
  {
    id: "pool_lanterns_east",
    type: SplatEditSdfType.SPHERE,
    pos: [6.8, -1.65, 24.3],
    radius: 5.0,
    nightColor: [0.36, 0.21, 0.08],
    sunsetWeight: 0.35,
  },
  // Pool terrace lanterns (NW & SW coping + ancient olive tree)
  {
    id: "pool_lanterns_west",
    type: SplatEditSdfType.SPHERE,
    pos: [-6.4, -1.65, 24.3],
    radius: 4.5,
    nightColor: [0.32, 0.19, 0.08],
    sunsetWeight: 0.3,
  },
  // Trulli Central Portal C4 & stone steps (warm interior hearth spill)
  {
    id: "trulli_portal_c4",
    type: SplatEditSdfType.SPHERE,
    pos: [4.2, 1.45, -14.3],
    radius: 5.2,
    nightColor: [0.48, 0.28, 0.11],
    sunsetWeight: 0.42,
  },
  // East facade arched windows & stone court (Soggiorno / Ingresso / Camera Giuseppe)
  {
    id: "east_windows_south",
    type: SplatEditSdfType.SPHERE,
    pos: [3.8, 1.4, -4.5],
    radius: 4.8,
    nightColor: [0.38, 0.23, 0.09],
    sunsetWeight: 0.35,
  },
  {
    id: "east_windows_north",
    type: SplatEditSdfType.SPHERE,
    pos: [3.8, 1.4, -21.5],
    radius: 4.8,
    nightColor: [0.36, 0.21, 0.09],
    sunsetWeight: 0.32,
  },
  // Olive grove spotlight (terrazzino vicino alla vasca)
  {
    id: "olive_uplight_pool",
    type: SplatEditSdfType.SPHERE,
    pos: [-11.5, -1.1, 24.4],
    radius: 4.6,
    nightColor: [0.28, 0.18, 0.08],
    sunsetWeight: 0.25,
  },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRGB(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function rgbToHex(rgb) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0] * 255)));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1] * 255)));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2] * 255)));
  return `rgb(${r},${g},${b})`;
}

// Sky gradient stops (top zenith -> horizon -> puglian earth below horizon)
const SKY_DAY = [
  [0.0, [0.275, 0.498, 0.725]],
  [0.28, [0.416, 0.624, 0.816]],
  [0.45, [0.651, 0.773, 0.875]],
  [0.492, [0.812, 0.863, 0.894]],
  [0.508, [0.718, 0.729, 0.584]],
  [0.56, [0.620, 0.659, 0.478]],
  [0.72, [0.498, 0.553, 0.369]],
  [1.0, [0.388, 0.439, 0.282]],
];

const SKY_SUNSET = [
  [0.0, [0.165, 0.212, 0.412]],
  [0.26, [0.408, 0.302, 0.478]],
  [0.42, [0.863, 0.475, 0.322]],
  [0.492, [0.976, 0.733, 0.431]],
  [0.508, [0.498, 0.376, 0.267]],
  [0.56, [0.345, 0.290, 0.212]],
  [0.72, [0.235, 0.216, 0.165]],
  [1.0, [0.145, 0.141, 0.118]],
];

const SKY_NIGHT = [
  [0.0, [0.024, 0.043, 0.102]],
  [0.28, [0.047, 0.078, 0.169]],
  [0.45, [0.082, 0.125, 0.235]],
  [0.492, [0.114, 0.161, 0.267]],
  [0.508, [0.075, 0.098, 0.133]],
  [0.56, [0.055, 0.075, 0.098]],
  [0.72, [0.039, 0.055, 0.067]],
  [1.0, [0.024, 0.035, 0.043]],
];

/**
 * Creates the live WebGPU TSL (or WebGL2 fallback) animated pool water surface.
 * Depth-tested directly against the 3DGS pool coping & submerged loungers!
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
      const caustic = pow(clamp(causticRaw, 0.0, 1.0), float(2.6));

      // Soft perturbed water normal for Fresnel & crisp sun/moon micro-sparkle
      const n = normalize(vec3(w1.mul(0.08).add(w3.mul(0.05)), float(1.0), w2.mul(0.08).add(w4.mul(0.05))));
      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const ndotv = clamp(dot(n, viewDir), 0.0, 1.0);
      const fresnel = pow(float(1.0).sub(ndotv), float(2.6));

      const halfVec = normalize(uSunDir.add(viewDir));
      const spec = pow(max(dot(n, halfVec), float(0.0)), float(84.0));

      // Sky reflection color per time-of-day
      const skyDay = vec3(0.56, 0.80, 0.94);
      const skySet = vec3(0.98, 0.66, 0.39);
      const skyNit = vec3(0.08, 0.22, 0.36);
      const skyRefl = mix(mix(skyDay, skySet, uSunset), skyNit, uNight);

      // Luminous underwater body (clear emerald-turquoise by day, soft backlit aquamarine LED by night)
      const bodyDay = vec3(0.16, 0.62, 0.68);
      const bodySet = vec3(0.22, 0.48, 0.54);
      const bodyNit = vec3(0.06, 0.56, 0.68);
      const waterBody = mix(mix(bodyDay, bodySet, uSunset), bodyNit, uNight);

      const glintDay = vec3(1.0, 0.99, 0.94);
      const glintSet = vec3(1.0, 0.80, 0.50);
      const glintNit = vec3(0.58, 0.92, 1.0);
      const glintCol = mix(mix(glintDay, glintSet, uSunset), glintNit, uNight);

      // Smooth radial LED illumination along basin interior so night water feels naturally lit
      const edgeU = float(1.0).sub(abs(uv().x.sub(0.5)).mul(2.0));
      const edgeV = float(1.0).sub(abs(uv().y.sub(0.5)).mul(2.0));
      const basinGlow = clamp(edgeU.mul(edgeV).mul(1.6), 0.25, 1.0);

      const ledShimmer = caustic.mul(mix(float(0.10), float(0.19), uNight));
      const baseMix = mix(waterBody, skyRefl, fresnel.mul(0.56));
      const finalRgb = baseMix
        .add(vec3(0.16, 0.72, 0.82).mul(basinGlow.mul(uNight).mul(0.22)))
        .add(vec3(0.32, 0.86, 0.94).mul(ledShimmer))
        .add(glintCol.mul(spec.mul(mix(float(0.95), float(0.52), uNight))))
        .add(vec3(0.04, 0.10, 0.12).mul(ripple.mul(0.26)));

      return finalRgb;
    });

    const waterAlphaFn = Fn(() => {
      const p = uv().mul(vec2(16.0, 8.6));
      const t = time.mul(uWaterAmp);
      const w1 = sin(p.x.mul(2.1).add(p.y.mul(0.8)).add(t.mul(1.25)));
      const w2 = cos(p.y.mul(2.9).sub(p.x.mul(0.65)).sub(t.mul(1.55)));
      const caustic = pow(clamp(float(1.0).sub(abs(w1.mul(0.45).add(w2.mul(0.42)))), 0.0, 1.0), float(2.6));

      const viewDir = normalize(cameraPosition.sub(positionWorld));
      const fresnel = pow(float(1.0).sub(clamp(viewDir.y, 0.0, 1.0)), float(2.4));

      // Keep both day & night gently translucent so travertine steps & submerged loungers stay visible!
      const edgeFadeX = smoothstep(0.0, 0.03, uv().x).mul(smoothstep(0.0, 0.03, float(1.0).sub(uv().x)));
      const edgeFadeY = smoothstep(0.0, 0.04, uv().y).mul(smoothstep(0.0, 0.04, float(1.0).sub(uv().y)));
      const baseAlpha = mix(float(0.22), float(0.36), uNight)
        .add(fresnel.mul(0.26))
        .add(caustic.mul(mix(float(0.08), float(0.12), uNight)));
      return clamp(baseAlpha, 0.0, 0.68).mul(edgeFadeX).mul(edgeFadeY);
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

  // Classic WebGL2 fallback ShaderMaterial (identical visual look)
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
        float caustic = pow(clamp(1.0 - abs(w1 * 0.45 + w2 * 0.42 + w3 * 0.25), 0.0, 1.0), 2.6);
        vec3 n = normalize(vec3(w1 * 0.08 + w3 * 0.05, 1.0, w2 * 0.08 + w4 * 0.05));
        vec3 v = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.6);
        float spec = pow(max(dot(n, normalize(uSunDir + v)), 0.0), 84.0);
        vec3 skyRefl = mix(mix(vec3(0.56,0.80,0.94), vec3(0.98,0.66,0.39), uSunset), vec3(0.08,0.22,0.36), uNight);
        vec3 body = mix(mix(vec3(0.16,0.62,0.68), vec3(0.22,0.48,0.54), uSunset), vec3(0.06,0.56,0.68), uNight);
        vec3 glint = mix(mix(vec3(1.0,0.99,0.94), vec3(1.0,0.80,0.50), uSunset), vec3(0.58,0.92,1.0), uNight);
        float basinGlow = clamp((1.0 - abs(vUv.x - 0.5) * 2.0) * (1.0 - abs(vUv.y - 0.5) * 2.0) * 1.6, 0.25, 1.0);
        vec3 col = mix(body, skyRefl, fresnel * 0.56)
          + vec3(0.16,0.72,0.82) * basinGlow * uNight * 0.22
          + vec3(0.32,0.86,0.94) * caustic * mix(0.10, 0.19, uNight)
          + glint * spec * mix(0.95, 0.52, uNight);
        float ex = smoothstep(0.0, 0.03, vUv.x) * smoothstep(0.0, 0.03, 1.0 - vUv.x);
        float ey = smoothstep(0.0, 0.04, vUv.y) * smoothstep(0.0, 0.04, 1.0 - vUv.y);
        float a = clamp(mix(0.22, 0.36, uNight) + fresnel * 0.26 + caustic * mix(0.08, 0.12, uNight), 0.0, 0.68) * ex * ey;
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

/**
 * Soft glowing particle sprite texture (works identically on WebGPU & WebGL2 without custom shaders).
 */
function createGlowDotTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.28, "rgba(255,244,210,0.85)");
  g.addColorStop(0.62, "rgba(255,214,135,0.24)");
  g.addColorStop(1.0, "rgba(255,214,135,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/**
 * Creates a starry night sky dome layer + drifting olive-grove breeze motes / Puglian fireflies.
 */
function createStarsAndFireflies() {
  const dotTex = createGlowDotTexture();

  // 1. Starfield dome (fades in smoothly during twilight -> night)
  const starCount = 480;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const elev = 0.08 + Math.pow(Math.random(), 0.72) * (Math.PI * 0.45);
    const r = 1850;
    starPos[i * 3] = Math.cos(elev) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = Math.sin(elev) * r;
    starPos[i * 3 + 2] = Math.cos(elev) * Math.sin(theta) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    map: dotTex,
    color: new THREE.Color(0xdbe8ff),
    size: 16,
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

  // 2. Living garden breeze motes & Puglian olive-grove fireflies (80 particles drifting around garden & pool)
  const moteCount = 80;
  const moteBase = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount * 3);
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    // Cluster around olive grove, lavender garden, pool deck & east facade
    const zone = i % 3;
    let x, y, z;
    if (zone === 0) {
      // Pool & lavender garden south/east
      x = -12 + Math.random() * 28;
      y = -1.8 + Math.random() * 4.2;
      z = 12 + Math.random() * 20;
    } else if (zone === 1) {
      // East olive grove & stone court
      x = 4 + Math.random() * 24;
      y = 0.4 + Math.random() * 4.8;
      z = -24 + Math.random() * 34;
    } else {
      // Near trulli terrace & veranda
      x = -10 + Math.random() * 18;
      y = 0.6 + Math.random() * 4.0;
      z = -20 + Math.random() * 28;
    }
    moteBase[i * 3] = motePos[i * 3] = x;
    moteBase[i * 3 + 1] = motePos[i * 3 + 1] = y;
    moteBase[i * 3 + 2] = motePos[i * 3 + 2] = z;
    motePhase[i * 3] = Math.random() * Math.PI * 2;
    motePhase[i * 3 + 1] = 0.45 + Math.random() * 0.75;
    motePhase[i * 3 + 2] = 0.35 + Math.random() * 0.9;
  }
  const moteGeo = new THREE.BufferGeometry();
  const moteAttr = new THREE.BufferAttribute(motePos, 3);
  moteGeo.setAttribute("position", moteAttr);
  const moteMat = new THREE.PointsMaterial({
    map: dotTex,
    color: new THREE.Color(0xffdfa0),
    size: 0.42,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.renderOrder = 22;
  motes.frustumCulled = false;

  // 3. Soft architectural lantern glow halos (pool LEDs + veranda pendants tucked under arches + pool lanterns)
  const haloPositions = [
    // 4 underwater pool LEDs
    { pos: [-3.6, -2.42, 21.45], kind: "pool" },
    { pos: [3.8, -2.42, 21.45], kind: "pool" },
    { pos: [-3.6, -2.42, 27.5], kind: "pool" },
    { pos: [3.8, -2.42, 27.5], kind: "pool" },
    // Veranda rattan pendants (tucked cleanly under the stone arch) & pool lanterns
    { pos: [1.58, 1.12, 5.6], kind: "warm" },
    { pos: [6.75, -1.95, 21.0], kind: "warm" },
    { pos: [6.85, -1.95, 27.85], kind: "warm" },
    { pos: [-6.35, -1.95, 21.15], kind: "warm" },
    { pos: [-6.35, -1.95, 27.8], kind: "warm" },
    { pos: [4.2, 1.55, -14.3], kind: "warm" },
  ];
  const warmHalos = [];
  const poolHalos = [];
  const warmMat = new THREE.SpriteMaterial({
    map: dotTex,
    color: new THREE.Color(0xffb968),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const poolHaloMat = new THREE.SpriteMaterial({
    map: dotTex,
    color: new THREE.Color(0x3be8ff),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const haloGroup = new THREE.Group();
  for (const h of haloPositions) {
    const sp = new THREE.Sprite(h.kind === "pool" ? poolHaloMat : warmMat);
    sp.position.set(h.pos[0], h.pos[1], h.pos[2]);
    sp.scale.setScalar(h.kind === "pool" ? 1.85 : 1.15);
    sp.renderOrder = 20;
    haloGroup.add(sp);
    if (h.kind === "pool") poolHalos.push(sp);
    else warmHalos.push(sp);
  }

  return {
    stars,
    starMat,
    motes,
    moteMat,
    haloGroup,
    warmMat,
    poolHaloMat,
    update(elapsed, night, sunset, liveMotion) {
      const duskFactor = Math.max(night, sunset * 0.55);
      starMat.opacity = Math.max(0, (night - 0.15) / 0.85) * (0.78 + 0.16 * Math.sin(elapsed * 1.4));
      stars.visible = starMat.opacity > 0.01;

      // Drift breeze motes / Puglian fireflies organically
      if (liveMotion) {
        for (let i = 0; i < moteCount; i++) {
          const ph = motePhase[i * 3];
          const spd = motePhase[i * 3 + 1];
          const amp = motePhase[i * 3 + 2];
          motePos[i * 3] = moteBase[i * 3] + Math.sin(elapsed * spd * 0.55 + ph) * amp * 1.4;
          motePos[i * 3 + 1] = moteBase[i * 3 + 1] + Math.sin(elapsed * spd * 0.9 + ph * 1.7) * 0.45;
          motePos[i * 3 + 2] = moteBase[i * 3 + 2] + Math.cos(elapsed * spd * 0.48 + ph * 0.8) * amp * 1.3;
        }
        moteAttr.needsUpdate = true;
      }

      // Day: subtle sunlit pollen; Sunset/Night: warm glowing fireflies!
      moteMat.opacity = lerp(0.14, 0.78, duskFactor) * (0.85 + 0.15 * Math.sin(elapsed * 2.6));
      moteMat.size = lerp(0.28, 0.52, duskFactor);
      moteMat.color.setRGB(
        lerp(1.0, 1.0, duskFactor),
        lerp(0.95, 0.80, duskFactor),
        lerp(0.78, 0.36, duskFactor),
      );

      // Subtle warm glow on pool LEDs & garden lanterns from dusk to night
      const lightStrength = Math.max(sunset * 0.42, night);
      warmMat.opacity = lightStrength * (0.40 + 0.04 * Math.sin(elapsed * 3.1));
      poolHaloMat.opacity = lightStrength * (0.36 + 0.05 * Math.sin(elapsed * 2.1));
      haloGroup.visible = lightStrength > 0.02;
    },
    dispose() {
      starGeo.dispose();
      starMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      warmMat.dispose();
      poolHaloMat.dispose();
      dotTex.dispose();
    },
  };
}

/**
 * VillaAtmosphereEngine:
 * - Real-time Day (0.0) <-> Golden Hour Sunset (0.5) <-> Illuminated Night (1.0)
 * - Volumetric 3DGS SplatEditSdf lighting on all 1.70M RAD splats (pool, veranda, portal, windows, olives)
 * - Dynamic Mediterranean sky dome + twinkling starfield
 * - Live WebGPU TSL animated swimming pool water (ripples, caustics, Fresnel reflections, underwater LED glow)
 * - Living olive-grove breeze motes & Puglian fireflies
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

    // Dynamic sky canvas for horizonDome
    this._skyCanvas = document.createElement("canvas");
    this._skyCanvas.width = 16;
    this._skyCanvas.height = 512;
    this._skyCtx = this._skyCanvas.getContext("2d");
    this._skyTex = new THREE.CanvasTexture(this._skyCanvas);
    this._skyTex.colorSpace = renderer?.isWebGPURenderer
      ? THREE.NoColorSpace
      : THREE.SRGBColorSpace;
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

    // 2. Volumetric 3D architectural night lights (ADD_RGBA with smooth radial falloff)
    this.nightLightsEdit = new SplatEdit({
      name: "VillaArchitecturalLights",
      rgbaBlendMode: SplatEditRgbaBlendMode.ADD_RGBA,
      softEdge: 3.4,
      sdfSmooth: 1.1,
    });
    this.lightEntries = [];
    for (const def of ARCHITECTURAL_LIGHTS) {
      const sdf = new SplatEditSdf({
        type: def.type,
        radius: def.radius,
        color: { r: 0, g: 0, b: 0 },
      });
      sdf.position.set(def.pos[0], def.pos[1], def.pos[2]);
      if (def.scale) {
        sdf.scale.set(def.scale[0], def.scale[1], def.scale[2]);
      }
      this.nightLightsEdit.add(sdf);
      this.lightEntries.push({ def, sdf });
    }
    this.nightLightsEdit.visible = false;
    this.scene.add(this.nightLightsEdit);

    // 3. Living exterior group (TSL Pool Water + Stars + Breeze/Fireflies + Lantern Halos)
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = "VillaLivingAtmosphereFX";
    this.water = createAnimatedPoolWater(Boolean(renderer?.isWebGPURenderer));
    this.fxGroup.add(this.water.mesh);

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
    this.nightLightsEdit.visible = next && this.timeOfDay > 0.12;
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
    // 0.0 -> 13:00 (Giorno), 0.5 -> 18:45 (Tramonto), 1.0 -> 22:30 (Notte)
    const minutes =
      t <= 0.5
        ? Math.round(lerp(13 * 60, 18 * 60 + 45, t * 2))
        : Math.round(lerp(18 * 60 + 45, 22 * 60 + 30, (t - 0.5) * 2));
    const hh = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    const phase = t < 0.28 ? "Giorno" : t < 0.72 ? "Tramonto" : "Notte";
    return { phase, clock: `${hh}:${mm}` };
  }

  /** Computes clean RGB mood multipliers for 360° Cycles interiors & Dollhouse lighting. */
  getLightingState(t = this.timeOfDay) {
    const sunset = Math.max(0, 1 - Math.abs(t - 0.5) * 2.0);
    const night = Math.max(0, (t - 0.5) * 2.0);
    const day = Math.max(0, 1 - t * 2.0);

    // Exterior ambient multiplier on 3DGS splats
    let extMul;
    if (t <= 0.5) {
      const k = t * 2.0;
      extMul = lerpRGB([1.0, 1.0, 1.0], [1.14, 0.86, 0.64], k);
    } else {
      const k = (t - 0.5) * 2.0;
      extMul = lerpRGB([1.14, 0.86, 0.64], [0.24, 0.31, 0.48], k);
    }

    // Interior 360° subtle warm mood shift (keeps rooms readable & inviting at night!)
    let intTint;
    if (t <= 0.5) {
      intTint = lerpRGB([1.0, 1.0, 1.0], [1.04, 0.92, 0.78], t * 2.0);
    } else {
      intTint = lerpRGB([1.04, 0.92, 0.78], [0.76, 0.65, 0.54], (t - 0.5) * 2.0);
    }

    return { t, day, sunset, night, extMul, intTint };
  }

  _redrawSkyDome(t) {
    if (Math.abs(t - this._lastSkyT) < 0.008) return;
    this._lastSkyT = t;
    const ctx = this._skyCtx;
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    const fromStops = t <= 0.5 ? SKY_DAY : SKY_SUNSET;
    const toStops = t <= 0.5 ? SKY_SUNSET : SKY_NIGHT;
    const k = t <= 0.5 ? t * 2.0 : (t - 0.5) * 2.0;
    for (let i = 0; i < fromStops.length; i++) {
      const pos = fromStops[i][0];
      const col = lerpRGB(fromStops[i][1], toStops[i][1], k);
      grad.addColorStop(pos, rgbToHex(col));
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 512);
    this._skyTex.needsUpdate = true;
  }

  _applyAtmosphere(t, elapsed) {
    const { sunset, night, extMul } = this.getLightingState(t);

    // 1. Update global splat multiplier (off when pure midday so zero overhead on Day!)
    this.ambientEdit.visible = this.exteriorVisible && t > 0.004;
    this.ambientSdf.color.r = extMul[0];
    this.ambientSdf.color.g = extMul[1];
    this.ambientSdf.color.b = extMul[2];

    // 2. Update volumetric 3D night/sunset architectural light pools on the splats
    const lightPower = t <= 0.5 ? Math.pow(t * 2.0, 1.6) * 0.45 : lerp(0.45, 1.0, (t - 0.5) * 2.0);
    this.nightLightsEdit.visible = this.exteriorVisible && lightPower > 0.02;
    if (this.nightLightsEdit.visible) {
      // Subtle gentle candlelight/water shimmer modulation
      const shimmer = this.liveMotion ? 1.0 + 0.03 * Math.sin(elapsed * 2.4) : 1.0;
      for (const { def, sdf } of this.lightEntries) {
        const gain = def.id === "pool_basin" ? lightPower * shimmer : lightPower;
        sdf.color.r = def.nightColor[0] * gain;
        sdf.color.g = def.nightColor[1] * gain;
        sdf.color.b = def.nightColor[2] * gain;
      }
    }

    // 3. Dynamic sky dome + sun direction vector
    this._redrawSkyDome(t);
    const elev = lerp(0.75, 0.14, Math.min(1, t * 1.4));
    const azim = lerp(-2.3, -1.25, t);
    this._sunDir.set(
      Math.cos(elev) * Math.cos(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.sin(azim),
    ).normalize();

    // 4. Update animated WebGPU TSL pool water & stars/fireflies
    this.water.update({
      elapsed,
      night,
      sunset,
      sunDir: this._sunDir,
      liveMotion: this.liveMotion,
    });
    this.particles.update(elapsed, night, sunset, this.liveMotion);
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
    this.scene.remove(this.ambientEdit, this.nightLightsEdit, this.fxGroup);
    this.water.dispose();
    this.particles.dispose();
    this._skyTex.dispose();
  }
}
