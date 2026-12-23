import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { abs, asin, atan, attribute, cameraPosition, clamp, float, frontFacing, length, mix, positionWorld,
  select, smoothstep, texture, uniform, varying, vec2, vec3, vertexColor } from "three/tsl";
import { BRIGHTEST, EVENING, ROOFS, lightWalk } from "./walk.js";

// The open-air views have no window mask.
const unmasked = new THREE.DataTexture(new Uint8Array(4), 1, 1);
unmasked.needsUpdate = true;

// Shared bindings for TSL and the classic WebGL2 material. Two views allow
// one camera to see behind a lamp or a chair that occludes the other view.
function slot() {
  const eye = new THREE.Vector3();
  // The samplers share their first resource, then change independently.
  // Three must not merge their bindings when the pipeline is compiled.
  const pano = texture(), depth = texture(), mask = texture(unmasked);
  pano.mergeable = depth.mergeable = mask.mergeable = false;
  // `evening`: the picture was taken at the hour of the walk, so it needs no other light.
  return { eye, origin: uniform(eye), pano, depth, mask, evening: uniform(0),
    node: null, key: null, level: uniform(0), target: 0 };
}

// Window panes show the garden and the sky of the daylight pictures: there the
// light is the one of the hour (`beyond`), as in the 360° views of the rooms.
function sampleView({ origin, pano, depth, mask, evening, level }, tint, beyond) {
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
  let light = tint;
  if (beyond) {
    const parts = mask.sample(uv);
    light = tint.mul(float(1).sub(parts.r).sub(parts.b)).add(beyond.garden.mul(parts.r)).add(beyond.sky.mul(parts.b));
  }
  return { rgb: pano.sample(uv).rgb.mul(mix(light, vec3(1), evening)), weight };
}

// Light of each point in the open air. The vaults have it only on their back:
// from the courtyard it stands for the cones and the roofs, by day too.
function hourLight(hours, roofs) {
  const shares = uniform(hours);
  const share = name => attribute(name, "vec4").rgb.pow(2).mul(BRIGHTEST);
  const [sunset, blueHour, night] = EVENING.map(share);
  const day = roofs ? share(ROOFS) : vec3(1);
  return varying(day.mul(float(1).sub(shares.x).sub(shares.y).sub(shares.z))
    .add(sunset.mul(shares.x)).add(blueHour.mul(shares.y)).add(night.mul(shares.z)));
}

function nodeMaterial(base, views, balance, tint, [garden, , sky], hours, vault) {
  const glass = base.transparent;
  const mat = new MeshBasicNodeMaterial({
    side: THREE.DoubleSide, toneMapped: false, transparent: glass, depthWrite: !glass,
    map: base.map,
  });
  const beyond = glass && { garden: uniform(garden), sky: uniform(sky) };
  const facing = back => vault ? select(frontFacing, uniform(tint), back) : back;
  const light = facing(hours ? hourLight(hours) : uniform(tint));
  const [a, b] = views.map(view => sampleView(view, light, beyond));
  // Where both captures cover a point, crossfade. Where only one sees it,
  // keep its full contribution. Use the baked light only on uncovered areas.
  const overlap = a.weight.mul(b.weight);
  const wa = a.weight.sub(overlap.mul(balance));
  const wb = b.weight.sub(overlap.mul(float(1).sub(balance)));
  const own = vertexColor().rgb.mul(uniform(mat.color));
  const fallback = hours ? own.mul(vault ? facing(hourLight(hours, true)) : light) : own;
  const diffuse = base.map ? fallback.mul(texture(base.map).rgb) : fallback;
  const rest = float(1).sub(wa.add(wb)), seen = a.rgb.mul(wa).add(b.rgb.mul(wb));
  if (glass) {
    // The pane is a thin veil, the picture on it is not: each colour counts for what it covers.
    const cover = mix(float(.96), float(base.opacity), rest);
    mat.colorNode = diffuse.mul(rest.mul(base.opacity)).add(seen.mul(.96)).div(cover);
    mat.opacityNode = cover;
  } else {
    mat.colorNode = diffuse.mul(rest).add(seen);
  }
  base.dispose();
  return mat;
}

function glMaterial(base, [a, b], balance, tint, [garden, , sky], hours, vault) {
  const glass = base.transparent;
  const share = name => `(${name}.rgb * ${name}.rgb * ${BRIGHTEST.toFixed(1)})`;
  const [sunset, blueHour, night] = EVENING.map(share);
  base.customProgramCacheKey = () => [glass ? base.opacity : "walk", Boolean(hours), vault].join();
  base.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      shotA: a.pano, depthA: a.depth, maskA: a.mask, eyeA: a.origin, gainA: a.level, eveningA: a.evening,
      shotB: b.pano, depthB: b.depth, maskB: b.mask, eyeB: b.origin, gainB: b.level, eveningB: b.evening,
      balance, lightTint: { value: tint }, garden: { value: garden }, sky: { value: sky },
    });
    if (hours) shader.uniforms.hours = { value: hours };
    shader.vertexShader = `varying vec3 walkWorld, walkLight, roofLight;
      uniform vec3 lightTint;
      ${hours ? `uniform vec3 hours; attribute vec4 ${EVENING.join(", ")};` : ""}
      ${vault ? `attribute vec4 ${ROOFS};` : ""}
    ` + shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      walkWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
      walkLight = lightTint;
      ${hours ? `walkLight = ${sunset} * hours.x + ${blueHour} * hours.y + ${night} * hours.z;
      float day = 1. - hours.x - hours.y - hours.z;
      roofLight = walkLight + day * ${vault ? share(ROOFS) : "1."};
      walkLight += day;
      walkLight *= walkLight; // shares of display values, as the tint
      roofLight *= roofLight;` : ""}
    `);
    shader.fragmentShader = `varying vec3 walkWorld, walkLight, roofLight;
      uniform sampler2D shotA, depthA, maskA, shotB, depthB, maskB;
      uniform vec3 eyeA, eyeB, garden, sky, lightTint;
      uniform float gainA, gainB, eveningA, eveningB, balance;
      vec3 light;
      vec4 sampleView(sampler2D imageMap, sampler2D ranges, sampler2D mask, vec3 eye, float gain, float evening) {
        vec3 shown = light;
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
        ${glass ? `vec4 parts = texture2D(mask, coords);
        shown = shown * (1. - parts.r - parts.b) + garden * parts.r + sky * parts.b;` : ""}
        return vec4(texture2D(imageMap, coords).rgb * mix(shown, vec3(1.), evening), weight);
      }
    ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
      light = ${vault ? "gl_FrontFacing ? lightTint : walkLight" : "walkLight"};
      vec4 a = sampleView(shotA, depthA, maskA, eyeA, gainA, eveningA);
      vec4 b = sampleView(shotB, depthB, maskB, eyeB, gainB, eveningB);
      float wa = a.a * (1. - b.a * balance);
      float wb = b.a * (1. - a.a * (1. - balance));
      float rest = 1. - wa - wb;
      vec3 seen = a.rgb * wa + b.rgb * wb;
      ${hours ? `outgoingLight *= ${vault ? "gl_FrontFacing ? lightTint : roofLight" : "light"};` : ""}
      ${glass ? `diffuseColor.a = mix(.96, ${base.opacity.toFixed(2)}, rest);
      outgoingLight = (outgoingLight * rest * ${base.opacity.toFixed(2)} + seen * .96) / diffuseColor.a;`
      : "outgoingLight = outgoingLight * rest + seen;"}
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
    view.key = entry.id;
    view.evening.value = entry.hour ? 1 : 0;
    view.target = 1;
    view.eye.fromArray(node.posThree);
    view.pano.value = entry.texture;
    view.depth.value = entry.depthTexture;
    view.mask.value = entry.mask ?? unmasked;
    const other = views[1 - index];
    if (!other.node) {
      // Both samplers must have a valid resource even before the next room loads.
      other.pano.value = entry.texture;
      other.depth.value = entry.depthTexture;
      other.eye.copy(view.eye);
    }
    tour.projectionKeys = views.map(v => v.key);
    if (!initialized) {
      const build = THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? nodeMaterial : glMaterial;
      const hours = model.userData.hours = new THREE.Vector3();
      model.traverse(mesh => {
        if (!mesh.isMesh) return;
        const tint = mesh.userData.lightTint = new THREE.Color();
        const evening = Boolean(mesh.geometry.attributes._notte);
        mesh.material = build(mesh.material, views, balance, tint, tour.outside, evening && hours, Boolean(mesh.geometry.attributes[ROOFS]));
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

  // At another hour the open-air views have other pictures: the old ones fade out and free their place.
  function leaveOldHour() {
    const old = views.filter(v => v.node && v.key !== tour.pictureKey(v.node));
    for (const view of old) {
      view.target = 0;
      if (view.level.value === 0) view.node = view.key = null;
    }
    return old.length > 0;
  }

  function choose(candidate, model, position) {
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
  }

  function update(model, position, dt) {
    const candidate = tour.findNearestNode(position);
    if (!candidate) return;
    if (!leaveOldHour()) choose(candidate, model, position);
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
    tour.projectionKeys = [];
    retryAt = primary = balance.value = 0;
    for (const view of views) {
      view.node = view.key = null;
      view.level.value = view.target = 0;
    }
  }
  return { update, stop };
}
