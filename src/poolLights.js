import * as THREE from "three";
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";

/** Drawn right after the water (15) and before the lit windows (16). */
const RENDER_ORDER = 15.5;
const FLOOR = 1.2; // metres of water over the bottom

/**
 * The nine lamps set in the walls of the pool, the same that light it in the Cycles pictures
 * (led_della_piscina in tools/luci_splat.py). `x`, `z`: metres from the centre of the pool;
 * `dx`, `dz`: where they point; `depth`: metres below the surface.
 */
export const POOL_LAMPS = [
  ...[-0.12, 0.14, 0.38].flatMap((along) => [-1, 1].map((side) => ({
    x: 11.94 * along, z: side * 2.95, dx: 0, dz: -side, depth: 0.5, power: 1,
  }))),
  { x: 5.81, z: 0, dx: -1, dz: 0, depth: 0.5, power: 1 },
  // the shallow ledge with the loungers
  ...[-1, 1].map((side) => ({ x: -11.94 * 0.37, z: side * 2.95, dx: 0, dz: -side, depth: 0.14, power: 0.4 })),
];

/**
 * Light of the underwater lamps, added over the water: the lamps themselves, the fan each one opens
 * on walls and bottom, the bright web the waves draw there. The line of sight bends at the surface,
 * so everything stays under water while the camera moves, and a lamp in the near wall stays hidden.
 */
function nodeMaterial(center, half, uTime, uPower) {
  // Three waves at 120 degrees leave dark cells with bright borders; bending them makes no two alike.
  const web = Fn(([point]) => {
    const t = uTime.mul(0.5);
    const a = point.mul(11).toVar();
    a.addAssign(vec2(sin(a.y.mul(0.31).add(t)), cos(a.x.mul(0.27).sub(t.mul(0.8)))).mul(1.7));
    a.addAssign(vec2(sin(a.y.mul(0.83).sub(t.mul(1.3))), cos(a.x.mul(0.71).add(t.mul(1.1)))).mul(0.8));
    const u = a.x.mul(0.5), v = a.y.mul(0.866);
    return pow(float(3).sub(cos(a.x)).sub(cos(v.sub(u))).sub(cos(v.add(u))).div(4.5), 5);
  });

  const light = Fn(() => {
    const p = positionWorld.xz.sub(vec2(center.x, center.z)).toVar();
    const toCamera = cameraPosition.sub(positionWorld);
    const view = normalize(toCamera).toVar();
    const slope = vec2(
      sin(p.x.mul(5.1).add(p.y.mul(2.3)).add(uTime.mul(1.6))).add(sin(p.x.mul(2.2).sub(p.y.mul(3.9)).sub(uTime.mul(1.1)))),
      cos(p.y.mul(6).sub(p.x.mul(1.7)).sub(uTime.mul(1.9))).add(cos(p.y.mul(2.7).add(p.x.mul(3.1)).add(uTime.mul(1.3)))),
    ).mul(0.03);
    const side = view.xz.div(1.33).toVar();
    const drift = slope.sub(side).div(sqrt(float(1).sub(dot(side, side)))).toVar();
    const edge = vec2(half.x, half.y);
    const bottom = clamp(p.add(drift.mul(FLOOR)), edge.negate(), edge).toVar();
    const far = dot(toCamera, toCamera).toVar();
    const spread = far.mul(1.2e-6);
    const glint = mix(web(bottom), 0.22, smoothstep(400, 3600, far)); // too fine to draw from afar

    const fan = float(0).toVar();
    const lamp = float(0).toVar();
    for (const { x, z, dx, dz, depth, power } of POOL_LAMPS) {
      const q = bottom.sub(vec2(x, z)).toVar();
      const ahead = dot(q, vec2(dx, dz)).toVar();
      const aside = dot(q, vec2(-dz, dx));
      const width = max(ahead, 0).mul(0.55).add(0.4).toVar();
      fan.addAssign(exp(abs(ahead).mul(-0.75).sub(aside.mul(aside).div(width.mul(width).mul(2)))).mul(sqrt(float(0.4).div(width))).mul(power));
      const c = p.add(drift.mul(depth)).sub(vec2(x, z)).toVar();
      const d = dot(c, c).negate().toVar();
      lamp.addAssign(exp(d.div(spread.add(0.007))).mul(1.25).add(exp(d.div(0.09)).mul(0.32)).mul(power));
    }
    const through = float(1).sub(pow(float(1).sub(clamp(view.y, 0, 1)), 4).mul(0.85));
    const rim = smoothstep(0, 0.05, edge.sub(abs(p)));
    const color = vec3(0.08, 0.62, 0.66).mul(fan.add(0.16)).mul(glint.mul(0.8).add(0.3)).add(vec3(0.8, 1, 0.98).mul(lamp));
    return vec4(color.mul(through).mul(rim.x).mul(rim.y).mul(uPower), 1);
  });

  const material = new MeshBasicNodeMaterial();
  material.colorNode = light();
  return material;
}

/** The same light for the classic WebGL2 renderer. */
function shaderMaterial(center, half, uTime, uPower) {
  const n = (value) => value.toFixed(4);
  const lamps = POOL_LAMPS.map(({ x, z, dx, dz, depth, power }) =>
    `addLamp(vec2(${n(x)}, ${n(z)}), vec2(${n(dx)}, ${n(dz)}), ${n(depth)}, ${n(power)});`).join("\n        ");
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uPower },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime, uPower;
      varying vec3 vWorldPos;
      const vec2 HALF = vec2(${n(half.x)}, ${n(half.y)});
      vec2 p, drift, bottom;
      float spread, fan = 0.0, lamp = 0.0;

      float web(vec2 point) {
        float t = uTime * 0.5;
        vec2 a = point * 11.0;
        a += 1.7 * vec2(sin(a.y * 0.31 + t), cos(a.x * 0.27 - t * 0.8));
        a += 0.8 * vec2(sin(a.y * 0.83 - t * 1.3), cos(a.x * 0.71 + t * 1.1));
        float u = a.x * 0.5, v = a.y * 0.866;
        return pow((3.0 - cos(a.x) - cos(v - u) - cos(v + u)) / 4.5, 5.0);
      }

      void addLamp(vec2 at, vec2 to, float depth, float power) {
        vec2 q = bottom - at;
        float ahead = dot(q, to);
        float aside = dot(q, vec2(-to.y, to.x));
        float width = max(ahead, 0.0) * 0.55 + 0.4;
        fan += power * exp(-0.75 * abs(ahead) - aside * aside / (2.0 * width * width)) * sqrt(0.4 / width);
        vec2 c = p + drift * depth - at;
        float d = -dot(c, c);
        lamp += power * (1.25 * exp(d / (spread + 0.007)) + 0.32 * exp(d / 0.09));
      }

      void main() {
        p = vWorldPos.xz - vec2(${n(center.x)}, ${n(center.z)});
        vec3 toCamera = cameraPosition - vWorldPos;
        vec3 view = normalize(toCamera);
        vec2 slope = 0.03 * vec2(
          sin(p.x * 5.1 + p.y * 2.3 + uTime * 1.6) + sin(p.x * 2.2 - p.y * 3.9 - uTime * 1.1),
          cos(p.y * 6.0 - p.x * 1.7 - uTime * 1.9) + cos(p.y * 2.7 + p.x * 3.1 + uTime * 1.3));
        vec2 side = view.xz / 1.33;
        drift = (slope - side) / sqrt(1.0 - dot(side, side));
        bottom = clamp(p + drift * ${n(FLOOR)}, -HALF, HALF);
        float far = dot(toCamera, toCamera);
        spread = far * 1.2e-6;
        float glint = mix(web(bottom), 0.22, smoothstep(400.0, 3600.0, far));
        ${lamps}
        float through = 1.0 - 0.85 * pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);
        vec2 rim = smoothstep(0.0, 0.05, HALF - abs(p));
        vec3 color = vec3(0.08, 0.62, 0.66) * (fan + 0.16) * (0.3 + 0.8 * glint) + vec3(0.8, 1.0, 0.98) * lamp;
        gl_FragColor = vec4(color * through * rim.x * rim.y * uPower, 1.0);
      }
    `,
  });
}

export function createPoolLights(isNodeRenderer, center, size) {
  const half = new THREE.Vector2(size.width / 2, size.depth / 2);
  const uTime = isNodeRenderer ? uniform(0) : { value: 0 };
  const uPower = isNodeRenderer ? uniform(0) : { value: 0 };
  const material = (isNodeRenderer ? nodeMaterial : shaderMaterial)(center, half, uTime, uPower);
  Object.assign(material, {
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  });
  const geometry = new THREE.PlaneGeometry(size.width, size.depth).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "VillaPoolLights";
  mesh.position.copy(center);
  mesh.renderOrder = RENDER_ORDER;
  mesh.raycast = () => {};
  return {
    mesh,
    update(power, elapsed, liveMotion) {
      mesh.visible = power > 0.01;
      uPower.value = power;
      if (liveMotion) uTime.value = elapsed;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
