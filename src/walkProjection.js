import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { abs, asin, atan, cameraPosition, clamp, float, length, mix, positionWorld,
  smoothstep, texture, uniform, vec2, vertexColor } from "three/tsl";
import { lightWalk } from "./walk.js";

// Shared bindings for TSL and the classic WebGL2 material. Two views allow
// one camera to see behind a lamp or a chair that occludes the other view.
function slot() {
  const eye = new THREE.Vector3();
  // The samplers share their first resource, then change independently.
  // Three must not merge their bindings when the pipeline is compiled.
  const pano = texture(), depth = texture();
  pano.mergeable = depth.mergeable = false;
  return { eye, origin: uniform(eye), pano, depth,
    node: null, level: uniform(0), target: 0 };
}

function sampleView({ origin, pano, depth, level }) {
  const delta = positionWorld.sub(origin);
  const radius = length(delta).max(.001);
  const ray = delta.div(radius);
  const uv = vec2(atan(ray.x, ray.z.negate()).div(Math.PI * 2).add(.5),
    asin(clamp(ray.y, -1, 1)).div(Math.PI).add(.5));
  const metric = depth.sample(uv).rgb;
  const surface = metric.x.mul(256).add(metric.y).mul(17.85 / 257).add(.15);
  const error = abs(radius.sub(surface)).div(radius.mul(.015).add(.025));
  const travel = length(cameraPosition.sub(origin));
  // The depth's blue channel marks background pixels beside a silhouette.
  const blocked = smoothstep(.35, 1.65, error).max(metric.b);
  const confidence = float(1).sub(blocked.mul(smoothstep(.015, .19, travel)));
  const weight = level.mul(confidence).mul(float(1).sub(smoothstep(.8, 3.2, travel)));
  return { rgb: pano.sample(uv).rgb, weight };
}

function nodeMaterial(base, views, balance, tint) {
  const glass = base.transparent;
  const mat = new MeshBasicNodeMaterial({
    side: THREE.DoubleSide, toneMapped: false, transparent: glass, depthWrite: !glass,
    map: base.map,
  });
  const [a, b] = views.map(sampleView);
  // Where both captures cover a point, crossfade. Where only one sees it,
  // keep its full contribution. Use the baked light only on uncovered areas.
  const overlap = a.weight.mul(b.weight);
  const wa = a.weight.sub(overlap.mul(balance));
  const wb = b.weight.sub(overlap.mul(float(1).sub(balance)));
  const fallback = vertexColor().rgb.mul(uniform(mat.color));
  const diffuse = base.map ? fallback.mul(texture(base.map).rgb) : fallback;
  mat.colorNode = diffuse.mul(float(1).sub(wa.add(wb)))
    .add(a.rgb.mul(wa).add(b.rgb.mul(wb)).mul(uniform(tint)));
  if (glass) mat.opacityNode = mix(float(base.opacity), float(.96), wa.add(wb));
  base.dispose();
  return mat;
}

function glMaterial(base, [a, b], balance, tint) {
  const glass = base.transparent;
  base.customProgramCacheKey = () => glass ? "glassWalk" + base.opacity : "opaqueWalk";
  base.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      shotA: a.pano, depthA: a.depth, eyeA: a.origin, gainA: a.level,
      shotB: b.pano, depthB: b.depth, eyeB: b.origin, gainB: b.level,
      balance, lightTint: { value: tint },
    });
    shader.vertexShader = "varying vec3 walkWorld;\n" + shader.vertexShader.replace(
      "#include <project_vertex>", "#include <project_vertex>\nwalkWorld = (modelMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = `varying vec3 walkWorld;
      uniform sampler2D shotA, depthA, shotB, depthB;
      uniform vec3 eyeA, eyeB, lightTint;
      uniform float gainA, gainB, balance;
      vec4 sampleView(sampler2D imageMap, sampler2D ranges, vec3 eye, float gain) {
        vec3 delta = walkWorld - eye;
        float radius = max(.001, length(delta));
        vec3 ray = delta / radius;
        vec2 coords = vec2(atan(ray.x, -ray.z) / 6.283185307, asin(clamp(ray.y, -1., 1.)) / 3.141592654) + .5;
        vec3 metric = texture2D(ranges, coords).rgb;
        float depthM = .15 + dot(metric.rg, vec2(256., 1.)) * (17.85 / 257.);
        float error = abs(radius - depthM) / (.025 + radius * .015);
        float travel = length(cameraPosition - eye);
        float confidence = 1. - max(smoothstep(.35, 1.65, error), metric.b) * smoothstep(.015, .19, travel);
        float weight = gain * confidence * (1. - smoothstep(.8, 3.2, travel));
        return vec4(texture2D(imageMap, coords).rgb, weight);
      }
    ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
      vec4 a = sampleView(shotA, depthA, eyeA, gainA);
      vec4 b = sampleView(shotB, depthB, eyeB, gainB);
      float wa = a.a * (1. - b.a * balance);
      float wb = b.a * (1. - a.a * (1. - balance));
      outgoingLight = outgoingLight * (1. - wa - wb) + (a.rgb * wa + b.rgb * wb) * lightTint;
      ${glass ? `diffuseColor.a = mix(${base.opacity.toFixed(2)}, .96, wa + wb);` : ""}
      #include <opaque_fragment>
    `);
  };
  base.needsUpdate = true;
  return base;
}

export function createWalkProjection(tour) {
  const views = [slot(), slot()];
  const balance = uniform(0);
  const temp = new THREE.Vector3();
  let primary = 0, pending = null, generation = 0, retryAt = 0;
  let initialized = false;

  function assign(index, node, entry, model) {
    const view = views[index];
    view.node = node;
    view.target = 1;
    view.eye.fromArray(node.posThree);
    view.pano.value = entry.texture;
    view.depth.value = entry.depthTexture;
    const other = views[1 - index];
    if (!other.node) {
      // Both samplers must have a valid resource even before the next room loads.
      other.pano.value = entry.texture;
      other.depth.value = entry.depthTexture;
      other.eye.copy(view.eye);
    }
    tour.projectionIds = views.map(v => v.node?.id);
    if (!initialized) {
      const build = THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? nodeMaterial : glMaterial;
      model.traverse(mesh => {
        if (!mesh.isMesh) return;
        const tint = mesh.userData.lightTint = new THREE.Color();
        mesh.material = build(mesh.material, views, balance, tint);
      });
      lightWalk(model, model.userData.timeOfDay);
      initialized = true;
    }
  }

  function request(node, model, index) {
    const token = generation;
    pending = node;
    tour.projectionAsset(node).then(entry => {
      if (token !== generation) return;
      pending = null;
      if (entry?.depthTexture) {
        assign(index, node, entry, model);
        tour.onDirty();
      } else {
        retryAt = performance.now() + 3000;
      }
    });
  }

  function update(model, position, dt) {
    const candidate = tour.findNearestNode(position);
    if (!candidate) return;
    const current = views[primary], other = views[1 - primary];
    const canLoad = !pending && performance.now() > retryAt;
    if (!current.node) {
      if (canLoad) request(candidate, model, primary);
      return;
    }
    const distance = position.distanceTo(current.eye);
    const changed = candidate !== current.node && position.distanceTo(temp.fromArray(candidate.posThree)) + .18 < distance;
    if (changed && candidate === other.node) {
      primary = 1 - primary;
      other.target = 1;
    } else if (changed && canLoad && balance.value === primary) {
      other.target = 0;
      if (other.level.value === 0) request(candidate, model, 1 - primary);
    } else if (!changed && other.node) {
      other.target = 1;
    } else if (canLoad && !other.node && distance > .24 && !navigator.connection?.saveData) {
      const room = tour.rooms.find(r => r.points.includes(current.node));
      const adjacent = room?.points
        .filter(n => n !== current.node && current.node.neighbors.includes(n.id))
        .sort((a, b) => position.distanceToSquared(temp.fromArray(a.posThree)) -
          position.distanceToSquared(temp.fromArray(b.posThree)))[0];
      if (adjacent) request(adjacent, model, 1 - primary);
    }
    const step = (u, goal) => {
      if (u.value === goal) return;
      u.value += THREE.MathUtils.clamp(goal - u.value, -dt * 5, dt * 5);
      tour.onDirty();
    };
    step(balance, primary);
    for (const v of views) step(v.level, v.target);
  }

  function stop() {
    generation++;
    pending = null;
    tour.projectionIds = [];
    retryAt = primary = balance.value = 0;
    for (const view of views) {
      view.node = null;
      view.level.value = view.target = 0;
    }
  }
  return { update, stop };
}
