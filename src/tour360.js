import * as THREE from "three";
import { float, texture, uniform } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";

import { prepareRooms } from "./rooms.js";

const MIN_FOV = 34;
const MAX_FOV = 88;
const rad = THREE.MathUtils.degToRad;
/** Real evening pictures of the open-air views, each from halfway to the hour before it. */
const HOURS = [["notte", 0.88], ["ora_blu", 0.63], ["tramonto", 0.25]];

/** Panoramas are stored for display; the classic renderer decodes them to linear light before it multiplies. */
const inDisplaySpace = () => THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace;

function panoramaTexture(image) {
  const map = new THREE.Texture(image);
  map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = false;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/**
 * Daylight picture of a room. `mask` tells what lies beyond its doors and windows (tools/fuori_360.py):
 * garden in red, veranda in green, sky in blue. Each keeps its own share of daylight, given by the
 * three colours of `outside`; the room takes the colour of the material.
 */
function roomMaterial(options, mask, outside) {
  if (inDisplaySpace()) {
    const material = new MeshBasicNodeMaterial(options);
    const parts = texture(mask);
    const [garden, veranda, sky] = outside.map((color) => uniform(color));
    const light = uniform(material.color).mul(float(1).sub(parts.r).sub(parts.g).sub(parts.b))
      .add(garden.mul(parts.r)).add(veranda.mul(parts.g)).add(sky.mul(parts.b));
    material.colorNode = texture(options.map).rgb.mul(light);
    return material;
  }
  const material = new THREE.MeshBasicMaterial(options);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { outsideMask: { value: mask }, outside: { value: outside } });
    shader.fragmentShader = `uniform sampler2D outsideMask;
      uniform vec3 outside[3];
      ${shader.fragmentShader.replace("#include <map_fragment>", `
        vec3 parts = texture2D(outsideMask, vMapUv).rgb;
        diffuseColor.rgb *= 1. - parts.r - parts.g - parts.b;
        diffuseColor.rgb += outside[0] * parts.r + outside[1] * parts.g + outside[2] * parts.b;
        #include <map_fragment>`)}`;
  };
  return material;
}

function framing(dom, node) {
  const aspect = (dom.clientWidth || innerWidth) / Math.max(dom.clientHeight || innerHeight, 1);
  // Preserve the verticals at wide aspect ratios. Keep the furniture in frame on a phone.
  const close = /^(C[3578]_|B24_|GAR)/.test(node?.id);
  const halfWidth = close ? 1.16 : .94;
  const fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / aspect)), 45, 80);
  const yaw = aspect < 0.86 ? node?.portraitYaw : node?.yaw;
  return { yaw: yaw ?? node?.defaultYawDeg ?? 0, pitch: node?.pitch ?? -6, fov };
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function loadImage(url, { priority } = {}) {
  return new Promise((resolve, reject) => {
    // Use fetch with priority hint when prefetching (Modern Web Guidance: deprioritize background fetches)
    if (priority === "low" && typeof fetch === "function") {
      fetch(url, { priority: "low" })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
          return res.blob();
        })
        .then((blob) => {
          const objUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(objUrl);
            resolve(img);
          };
          img.onerror = (e) => {
            URL.revokeObjectURL(objUrl);
            reject(e);
          };
          img.src = objUrl;
        })
        .catch(reject);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Impossibile caricare ${url}`));
    img.src = url;
  });
}

/**
 * Decodes an RG16 depth PNG (R=high byte, G=low byte, linear in [depthMin, depthMax])
 * into a Float32Array of exact metric radial distances (meters).
 */
function decodeRg16Depth(img, depthMin, depthMax) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  const span = depthMax - depthMin;
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const q16 = (data[p] << 8) | data[p + 1];
    out[i] = depthMin + (q16 / 65535.0) * span;
  }
  return { data: out, width: w, height: h };
}

// The depth PNG is for visibility tests, not texture projection. Displacing a
// coarse sphere bends straight architectural lines across depth discontinuities.
// A sphere facing inwards, U=0.5 -> -Z, U=0.75 -> +X, matches Blender Cycles.
function panoramaGeometry() {
  const geometry = new THREE.SphereGeometry(5, 288, 144);
  geometry.scale(-1, 1, 1);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

/**
 * Matterport-style 3D Floor Ring hotspot disc (subtle translucent architectural ring + inner dot).
 */
function createFloorRingMesh({ isExit = false } = {}) {
  const group = new THREE.Group();
  const baseColor = isExit ? 0xe09a5b : 0xf4eee6;
  const accentColor = isExit ? 0xf5c08a : 0xd9975b;

  // Soft dark contrast halo underneath so ring pops subtly on sunlit travertine floors
  const shadowGeo = new THREE.RingGeometry(0.135, 0.206, 56);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0e1216,
    transparent: true,
    opacity: 0.30,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.renderOrder = 18;
  group.add(shadow);

  // Outer sleek architectural ring
  const outerGeo = new THREE.RingGeometry(0.149, 0.186, 56);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: isExit ? 0.88 : 0.72,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);
  outer.renderOrder = 20;
  group.add(outer);

  // Soft interior fill disc (also serves as generous raycast click target!)
  const fillGeo = new THREE.CircleGeometry(0.22, 36);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: isExit ? 0.24 : 0.12,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.renderOrder = 19;
  group.add(fill);

  // Inner crisp center dot
  const dotGeo = new THREE.CircleGeometry(0.042, 24);
  dotGeo.rotateX(-Math.PI / 2);
  const dotMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.90,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const dot = new THREE.Mesh(dotGeo, dotMat);
  dot.renderOrder = 21;
  group.add(dot);

  group.userData = { outerMat, fillMat, dotMat, isExit, baseOpacity: outerMat.opacity };
  return group;
}

export class VillaTour360Engine {
  constructor(scene, camera, domElement, { onNodeChange, onExitToExterior, onStatus, onDirty, onHover } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.dom = domElement;
    this.onNodeChange = onNodeChange || (() => {});
    this.onExitToExterior = onExitToExterior || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onDirty = onDirty || (() => {});
    this.onHover = onHover || (() => {});

    this.manifest = null;
    this.nodes = [];
    this.nodesById = new Map();
    this.active = false;
    this.currentNode = null;
    this.hoveredTarget = null;

    // Three.js scene sub-groups (completely isolated from Exterior 3DGS!)
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = "VillaTrulli_Tour360_Matterport";
    this.rootGroup.visible = false;
    this.scene.add(this.rootGroup);

    this.spheresGroup = new THREE.Group();
    this.hotspotsGroup = new THREE.Group();
    this.rootGroup.add(this.spheresGroup);
    this.rootGroup.add(this.hotspotsGroup);

    // LRU cache of loaded node resources: id -> { mesh, material, texture, geometry, depthBuf, lastUsed }
    this.nodeCache = new Map();
    this.geometry = panoramaGeometry();
    this.cacheLimit = matchMedia("(pointer: coarse)").matches ? 3 : 5;
    this.requestId = 0;
    this.pendingId = null;
    this.projectionKeys = [];
    this.reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    this.loadingPromises = new Map();
    this.renderedFilter = null; // null = all 38 nodes ready; Set<id> = partial local preview subset
    this.brightness = 1.0;
    this.moodTint = [1.0, 1.0, 1.0]; // Day / Sunset / Night warm interior mood multiplier
    this.outsideTint = [[1, 1, 1], [1, 1, 1], [1, 1, 1]]; // daylight left on garden, veranda and sky
    this.outside = this.outsideTint.map(() => new THREE.Color(1, 1, 1));
    this.hour = null; // name in HOURS, null by day
    this.currentEntry = null;

    // Camera look state (Euler yaw around +Y from -Z toward +X; pitch in [-1.32, +1.32])
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.fov = framing(this.dom).fov;
    this.targetFov = this.fov;

    // A transition keeps both captures centred on the optical axis.
    this._morph = null;
    this._hotspotMeshes = [];

    // Pointer / touch drag & click state
    this._pointerDown = false;
    this._pointerId = null;
    this._downX = 0;
    this._downY = 0;
    this._lastX = 0;
    this._lastY = 0;
    this._dragMoved = 0;
    this._pinchDist = 0;
    this._pointers = new Map();
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this.rooms = [];

    this._bindEvents();
  }

  async loadManifest(url = "./tour_360/tour_360_manifest.json") {
    const resp = await fetch(url, { cache: "no-cache" });
    if (!resp.ok) throw new Error(`Manifest 360 non trovato (${resp.status})`);
    this.manifest = await resp.json();
    this.nodes = Array.isArray(this.manifest.nodes) ? this.manifest.nodes : [];
    this.nodesById = new Map(this.nodes.map((n) => [n.id, n]));
    if (Array.isArray(this.manifest.availableNodes) && this.manifest.availableNodes.length > 0) {
      this.renderedFilter = new Set(this.manifest.availableNodes);
    } else {
      this.renderedFilter = null;
    }
    this.rooms = prepareRooms(this.nodes.filter(n => this.isNodeRendered(n.id)));
    return this.manifest;
  }

  isNodeRendered(nodeId) {
    if (!this.renderedFilter) return true;
    return this.renderedFilter.has(nodeId);
  }

  getFirstRenderedNode() {
    if (!this.renderedFilter) {
      return this.nodesById.get(this.manifest?.startNodeId) || this.nodes[0] || null;
    }
    const start = this.nodesById.get(this.manifest?.startNodeId);
    if (start && this.renderedFilter.has(start.id)) return start;
    return this.nodes.find((n) => this.renderedFilter.has(n.id)) || this.nodes[0] || null;
  }

  /** Find best 360° node matching a preset ID (e.g. "Int_Sogg_01_HeroDiag" -> "S02_Soggiorno_Centro"). */
  findNodeForPreset(presetId) {
    if (!presetId) return null;
    const direct = this.nodes.find((n) => n.linkedPresetId === presetId);
    if (direct) return direct;
    // Fallback map for portals
    if (presetId === "Link_VerandaSogg_Thr02") return this.nodesById.get("S01_Soglia_Veranda") || null;
    if (presetId === "Link_PortC4_Thr02") return this.nodesById.get("C4_03_Portale_Est") || null;
    return null;
  }

  /** Find closest 360° node to any Three.js world position. */
  findNearestNode(posVec, maxDist = Infinity) {
    let best = null;
    let bestD = maxDist;
    for (const n of this.nodes) {
      if (!this.isNodeRendered(n.id)) continue;
      const dx = n.posThree[0] - posVec.x;
      const dy = n.posThree[1] - posVec.y;
      const dz = n.posThree[2] - posVec.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  // A floor step preserves the visitor's heading. Selecting a room or a map
  // point opens its composed view. Explicit cinema angles always take precedence.
  async enter(nodeId, { preserveOrientation = false, yawDeg, pitchDeg, instant = false, dissolveMs } = {}) {
    const node = this.nodesById.get(nodeId);
    if (!node || !this.isNodeRendered(node.id)) return false;
    const request = ++this.requestId;
    this.pendingId = node.id;
    clearTimeout(this.prefetchTimer);
    this.onLoading?.(node);
    let next;
    try {
      // The hour may change while the picture is on its way.
      do next = await this._loadNodeAsset(node);
      while (next && request === this.requestId && next.id !== this._picture(node).key);
    } catch {
      if (request === this.requestId) {
        this.pendingId = null;
        this.onLoading?.(null, node);
      }
      return false;
    }
    if (!next || request !== this.requestId) return false;
    this.pendingId = null;
    this.onLoading?.(null);
    const previous = this.active && this.currentEntry;
    const from = this.camera.position.clone();
    const to = new THREE.Vector3(...node.posThree);
    const oldRotation = this.camera.quaternion.clone();
    const shot = framing(this.dom, node);
    if (preserveOrientation && previous) {
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    } else if (preserveOrientation) {
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      this.yaw = this.targetYaw = Math.atan2(dir.x, -dir.z);
      this.pitch = this.targetPitch = Math.asin(clamp(dir.y, -0.95, 0.95));
    } else {
      this.yaw = this.targetYaw = rad(yawDeg ?? shot.yaw);
      this.pitch = this.targetPitch = rad(pitchDeg ?? shot.pitch);
    }
    this.defaultFov = shot.fov;
    const endFov = preserveOrientation && previous ? this.fov : shot.fov;
    this.fov = this.targetFov = this.camera.fov = endFov;
    this.camera.updateProjectionMatrix();
    this._applyCameraLook();

    this._hideAllSpheres();
    this._morph = null;
    this.active = this.rootGroup.visible = true;
    next.mesh.quaternion.identity();
    next.mesh.visible = true;
    next.material.opacity = 1;
    next.mesh.renderOrder = 1;
    if (previous && previous !== next && !instant && !this.reducedMotion.matches) {
      // Retain the exact framing of the old room during the dissolve. Rotating
      // the camera through 180° here would cause an unwanted spinning effect.
      previous.mesh.quaternion.copy(this.camera.quaternion).multiply(oldRotation.invert());
      previous.mesh.visible = true;
      previous.mesh.renderOrder = 1;
      previous.material.opacity = 1;
      next.mesh.renderOrder = 2;
      next.material.opacity = 0;
      this._morph = {
        fromEntry: previous, toEntry: next, fromPos: from, toPos: to,
        durationMs: dissolveMs ?? (preserveOrientation ? 480 : 350), startMs: performance.now(),
      };
    } else {
      this.camera.position.copy(to);
    }
    next.mesh.position.copy(this.camera.position);
    this.currentNode = node;
    this.currentEntry = next;
    this._applyCameraLook();
    this._rebuildHotspots();
    this.hoveredTarget = null;
    this.onHover(null);
    this.dom.style.cursor = "grab";
    this._evictLruCache();
    this._prefetchNeighbors(node);
    this.onNodeChange(node);
    this.onDirty();
    return true;
  }

  resize() {
    if (!this.active) return;
    const next = framing(this.dom, this.currentNode).fov;
    this.targetFov = clamp(this.targetFov * next / this.defaultFov, MIN_FOV, MAX_FOV);
    this.defaultFov = next;
    this.onDirty();
  }

  cancelPending() {
    ++this.requestId;
    clearTimeout(this.prefetchTimer);
    this.pendingId = null;
    this.onLoading?.(null);
  }

  exit() {
    this.cancelPending();
    if (!this.active) return;
    this._pointers.clear();
    this._pointerId = null;
    this._pointerDown = false;
    this.dom.style.cursor = "";
    this.active = this.rootGroup.visible = false;
    this._morph = null;
    this._hideAllSpheres();
    this.hoveredTarget = null;
    this.onHover(null);
    this.camera.clearViewOffset();
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.onDirty();
  }

  /** The open-air views have their own picture for each hour; the others keep daylight under a tint. */
  setTimeOfDay(t) {
    const hour = HOURS.find(([, from]) => t >= from)?.[0] ?? null;
    if (hour === this.hour) return;
    this.hour = hour;
    if (!this.active || this.pendingId || this._picture(this.currentNode).key === this.currentEntry?.id) return;
    void this.enter(this.currentNode.id, { preserveOrientation: true, dissolveMs: 900 });
  }

  _picture(node) {
    const hour = this.hour;
    const url = hour && node.hours?.[hour];
    return url ? { key: `${node.id}@${hour}`, url, hour } : { key: node.id, url: node.panoUrl, hour: null };
  }

  /** Name of the picture a view shows at the current hour. */
  pictureKey(node) {
    return this._picture(node).key;
  }

  walkToNode(id) {
    return this.enter(id, { preserveOrientation: true });
  }

  /** Walk toward the neighbor best aligned with the current camera heading (+1 forward, -1 backward). */
  stepAlongView(sign = 1) {
    if (!this.active || !this.currentNode) return false;
    const fwd = new THREE.Vector3(Math.sin(this.yaw) * sign, 0, -Math.cos(this.yaw) * sign).normalize();
    const cur = this.currentNode.posThree;
    let bestId = null;
    let bestScore = 0.35; // require within ~70 deg cone
    for (const nbId of this.currentNode.neighbors || []) {
      const nb = this.nodesById.get(nbId);
      if (!nb || !this.isNodeRendered(nb.id)) continue;
      const dx = nb.posThree[0] - cur[0];
      const dz = nb.posThree[2] - cur[2];
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const dot = (dx * fwd.x + dz * fwd.z) / len;
      if (dot > bestScore) {
        bestScore = dot;
        bestId = nbId;
      }
    }
    if (bestId) {
      this.walkToNode(bestId);
      return true;
    }
    return false;
  }

  async projectionAsset(node) {
    // GPU samples interpolate both packed bytes linearly in the shader.
    const entry = await this._loadNodeAsset(node).catch(() => null);
    if (entry && !entry.depthTexture) {
      const precise = await loadImage("./models/walk_depth/" + node.id + ".png").catch(() => entry.depthImage);
      if (!precise || this.nodeCache.get(entry.id) !== entry) return null;
      entry.depthTexture = panoramaTexture(precise);
    }
    return entry;
  }

  async _loadNodeAsset(node, { priority = "high", picture = this._picture(node) } = {}) {
    const { key, url, hour } = picture;
    const cached = this.nodeCache.get(key);
    if (cached) {
      cached.lastUsed = performance.now();
      return cached;
    }
    if (this.loadingPromises.has(key)) {
      return this.loadingPromises.get(key);
    }

    const promise = (async () => {
      const [depthMin, depthMax] = this.manifest?.depthRangeM || [0.15, 18.0];
      // Load panorama RGB (try WebP first, fallback to PNG if present) + RG16 depth map in parallel!
      const panoPromise = loadImage(url, { priority }).catch(() => {
        if (hour) {
          delete node.hours[hour]; // daylight under a tint, as in the other views
          return null;
        }
        if (node.panoMasterFile) {
          return loadImage(`./tour_360/panos/${node.panoMasterFile}`, { priority });
        }
        throw new Error(`Panorama mancante per ${node.id}`);
      });
      const depthPromise = loadImage(node.depthUrl, { priority }).catch(() => null);
      const maskPromise = !hour && node.outside ? loadImage(node.outside, { priority }).catch(() => null) : null;

      const [panoImg, depthImg, maskImg] = await Promise.all([panoPromise, depthPromise, maskPromise]);
      if (!panoImg) return this._loadNodeAsset(node, { priority });
      const depthBuf = depthImg ? decodeRg16Depth(depthImg, depthMin, depthMax) : null;

      const map = panoramaTexture(panoImg);
      // CRITICAL WebGPU fix: when workingColorSpace is already SRGBColorSpace (Gaussian-Splat-Lite WebGPU),
      // setting texture.colorSpace = SRGBColorSpace causes hardware sRGB->Linear decode (pow 2.2) without
      // Linear->sRGB output encoding, darkening every panorama by ~50%! Use NoColorSpace pass-through on WebGPU.
      map.colorSpace = inDisplaySpace() ? THREE.NoColorSpace : THREE.SRGBColorSpace;

      if (this.disposed) return null;
      const geometry = this.geometry;
      const options = {
        map,
        transparent: true,
        opacity: 1.0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.FrontSide,
      };
      const mask = maskImg && panoramaTexture(maskImg);
      const material = mask ? roomMaterial(options, mask, this.outside) : new THREE.MeshBasicMaterial(options);

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `Pano360_${key}`;
      mesh.position.set(node.posThree[0], node.posThree[1], node.posThree[2]);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.spheresGroup.add(mesh);

      const entry = { id: key, hour, mesh, material, texture: map, mask, geometry, depthBuf, depthImage: depthImg, lastUsed: performance.now() };
      this._tint(entry);
      this.nodeCache.set(key, entry);
      this._evictLruCache();
      return entry;
    })();

    this.loadingPromises.set(key, promise);
    try {
      return await promise;
    } finally {
      this.loadingPromises.delete(key);
    }
  }

  _evictLruCache() {
    if (this.nodeCache.size <= this.cacheLimit) return;
    const pending = this.pendingId && this._picture(this.nodesById.get(this.pendingId)).key;
    const pinned = new Set([...this.projectionKeys, pending, this.active && this.currentEntry?.id, this._morph?.fromEntry?.id, this._morph?.toEntry?.id]);
    const candidates = [...this.nodeCache.values()]
      .filter((e) => !pinned.has(e.id))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    while (this.nodeCache.size > this.cacheLimit && candidates.length > 0) {
      const victim = candidates.shift();
      this.spheresGroup.remove(victim.mesh);
      victim.material.dispose();
      victim.texture.dispose();
      victim.mask?.dispose();
      victim.depthTexture?.dispose();
      this.nodeCache.delete(victim.id);
    }
  }

  _prefetchNeighbors(node) {
    if (!node?.neighbors || navigator.connection?.saveData) return;
    this.prefetchTimer = setTimeout(async () => {
      const limit = this.cacheLimit === 3 ? 1 : 2;
      const targets = this._hotspotMeshes.map(m => m.userData.targetNode?.id).filter(Boolean);
      for (const id of [...new Set([...targets, ...node.neighbors])].slice(0, limit)) {
        if (!this.active || node !== this.currentNode || this.pendingId) return;
        const nb = this.nodesById.get(id);
        if (nb && this.isNodeRendered(id) && !this.nodeCache.has(this._picture(nb).key)) {
          await this._loadNodeAsset(nb, { priority: "low" }).catch(() => {});
        }
      }
    }, 850);
  }

  _hideAllSpheres() {
    for (const entry of this.nodeCache.values()) {
      entry.mesh.visible = false;
    }
  }

  _clearHotspots() {
    for (const ring of this._hotspotMeshes) {
      this.hotspotsGroup.remove(ring);
      for (const part of ring.children) {
        part.geometry.dispose();
        part.material.dispose();
      }
    }
    this._hotspotMeshes.length = 0;
  }

  _rebuildHotspots() {
    this._clearHotspots();
    const cur = this.currentNode;
    const depth = this.currentEntry?.depthBuf;
    if (!depth) return; // A missing depth map should never create see-through links.
    const eye = new THREE.Vector3(...cur.posThree);
    const clear = point => {
      const delta = point.clone().sub(eye);
      const distance = delta.length();
      const u = 0.5 + Math.atan2(delta.x, -delta.z) / (Math.PI * 2);
      const v = 0.5 - Math.asin(delta.y / distance) / Math.PI;
      const col = Math.floor(depth.width * u) % depth.width;
      const row = clamp(Math.floor(depth.height * v), 0, depth.height - 1);
      const surface = depth.data[row * depth.width + col];
      return distance <= surface + 0.1 + 0.013 * distance;
    };
    const place = (pos, data) => {
      // Check the whole footprint: even the edge should not spill onto a bed
      // or through a doorway. The room navigator remains usable from any angle.
      const radius = clamp(pos.distanceTo(eye) * 0.047, 0.10, 0.19);
      if (!clear(pos)) return;
      for (const [x, z] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (!clear(pos.clone().add(new THREE.Vector3(x * radius, 0, z * radius)))) return;
      }
      const ring = createFloorRingMesh({ isExit: data.kind === "exit" });
      ring.position.copy(pos);
      ring.scale.setScalar(radius / 0.22);
      Object.assign(ring.userData, data, { scale: ring.scale.x });
      this.hotspotsGroup.add(ring);
      this._hotspotMeshes.push(ring);
    };
    for (const nbId of cur.neighbors || []) {
      const nb = this.nodesById.get(nbId);
      if (!nb) continue;
      const ready = this.isNodeRendered(nb.id);
      if (!ready && this.renderedFilter) continue; // Only place clickable floor rings for rendered panoramas
      place(new THREE.Vector3(nb.posThree[0], nb.floorYThree + 0.025, nb.posThree[2]),
        { kind: "node", targetNode: nb });
    }
    if (cur.isPortal && !this._hotspotMeshes.some(m => m.userData.targetNode?.isPortal)) {
      const veranda = cur.id === "P01_Veranda_Est" || cur.id === "S01_Soglia_Veranda" || cur.id.startsWith("V0");
      const pos = new THREE.Vector3(...cur.posThree);
      pos.y = cur.floorYThree + 0.03;
      pos[veranda ? "z" : "x"] += cur.id === "V04_Solarium_Piscina" ? 1.55 : 1.85;
      place(pos, {
        kind: "exit",
        exitPreset: veranda ? "Hero_02_Pool_Veranda" : "Hero_05_Trulli_Arch",
        exitLabel: veranda ? "Esci verso la piscina 3D" : "Esci nella corte est",
      });
    }
    this.hotspotsGroup.visible = !this._morph && !this.clean;
  }

  setClean(clean) {
    this.clean = Boolean(clean);
    this.hotspotsGroup.visible = !this._morph && !this.clean;
    this.hoveredTarget = null;
    this.onHover(null);
    this.onDirty();
  }

  getLookDirection() {
    return new THREE.Vector3(
      Math.cos(this.pitch) * Math.sin(this.yaw), Math.sin(this.pitch),
      -Math.cos(this.pitch) * Math.cos(this.yaw),
    );
  }

  _applyCameraLook() {
    // Shift the lens for the first few degrees of looking down. This keeps
    // door jambs and verticals upright in composed views. At steep angles
    // progressively hand control back to normal pitch rotation.
    const shift = clamp(this.pitch, -.19, .19) *
      (1 - THREE.MathUtils.smoothstep(Math.abs(this.pitch), .22, .78));
    const offset = -Math.tan(shift) / (2 * Math.tan(rad(this.fov * .5)));
    const aspect = this.camera.aspect;
    if (!this.camera.view?.enabled || this.camera.view.offsetY !== offset || this.camera.view.fullWidth !== aspect) {
      this.camera.setViewOffset(aspect, 1, 0, offset, aspect, 1);
    }
    this.camera.rotation.set(this.pitch - shift, -this.yaw, 0, "YXZ");
    this.camera.updateMatrixWorld(true);
  }

  update(dt, nowMs) {
    if (!this.active) return false;
    let moved = false;

    // Smooth look-around & zoom damping
    const damp = 1 - Math.exp(-14 * dt);
    if (Math.abs(this.targetYaw - this.yaw) > 1e-4 || Math.abs(this.targetPitch - this.pitch) > 1e-4) {
      this.yaw += (this.targetYaw - this.yaw) * damp;
      this.pitch += (this.targetPitch - this.pitch) * damp;
      moved = true;
    }
    if (Math.abs(this.targetFov - this.fov) > 0.02) {
      this.fov += (this.targetFov - this.fov) * damp;
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
      moved = true;
    }

    // Dissolve with an opaque backdrop. No exterior or black frame at midpoint.
    if (this._morph) {
      const m = this._morph;
      const rawT = clamp((nowMs - m.startMs) / m.durationMs, 0, 1);
      const t = easeInOutCubic(rawT);

      this.camera.position.lerpVectors(m.fromPos, m.toPos, t);
      m.fromEntry.mesh.position.copy(this.camera.position);
      m.toEntry.mesh.position.copy(this.camera.position);
      m.toEntry.material.opacity = t;
      moved = true;

      if (rawT >= 1.0) {
        m.fromEntry.mesh.visible = false;
        m.fromEntry.material.opacity = 1.0;
        m.toEntry.material.opacity = 1.0;
        m.toEntry.mesh.renderOrder = 1;
        this.camera.position.copy(m.toPos);
        this._morph = null;
        this.hotspotsGroup.visible = !this.clean;
      }
    }

    // Subtle hover animation on floor rings
    for (const ring of this._hotspotMeshes) {
      const isHov = this.hoveredTarget === ring;
      const targetScale = ring.userData.scale * (isHov ? 1.14 : 1);
      const s = ring.scale.x + (targetScale - ring.scale.x) * damp;
      if (Math.abs(s - ring.scale.x) > 1e-3) {
        ring.scale.setScalar(s);
        moved = true;
      }
      ring.userData.outerMat.opacity = isHov ? 0.98 : ring.userData.baseOpacity;
      ring.userData.fillMat.opacity = isHov ? 0.36 : ring.userData.isExit ? 0.24 : 0.14;
    }

    if (moved) {
      this._applyCameraLook();
      this.onDirty();
    }
    return moved;
  }

  _updateRaycast(clientX, clientY) {
    if (!this.active || !this.hotspotsGroup.visible || !this.currentNode) return null;
    const rect = this.dom.getBoundingClientRect();
    this._ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._ndc, this.camera);

    // 1. Direct hit test on floor rings (generous 0.24m radius disc!)
    const hits = this._raycaster.intersectObjects(this._hotspotMeshes, true);
    let found = null;
    if (hits.length > 0) {
      let obj = hits[0].object;
      while (obj && obj.parent !== this.hotspotsGroup) obj = obj.parent;
      if (obj) found = obj;
    }

    // A small screen-space hit area also works for distant, foreshortened rings on touch.
    if (!found) {
      let nearest = this.cacheLimit === 3 ? 23 : 12;
      for (const ring of this._hotspotMeshes) {
        const p = ring.position.clone().project(this.camera);
        if (p.z > 1 || p.z < 0) continue;
        const d = Math.hypot((p.x - this._ndc.x) * rect.width, (p.y - this._ndc.y) * rect.height) / 2;
        if (d < nearest) {
          found = ring;
          nearest = d;
        }
      }
    }

    if (found !== this.hoveredTarget) {
      this.hoveredTarget = found;
      this.dom.style.cursor = found ? "pointer" : this._pointerDown ? "grabbing" : "grab";
      if (found) {
        const label = found.userData.kind === "exit"
          ? found.userData.exitLabel
          : found.userData.targetNode?.label;
        this.onHover({ label, x: clientX, y: clientY, isExit: found.userData.kind === "exit" });
      } else {
        this.onHover(null);
      }
      this.onDirty();
    } else if (found) {
      const label = found.userData.kind === "exit"
        ? found.userData.exitLabel
        : found.userData.targetNode?.label;
      this.onHover({ label, x: clientX, y: clientY, isExit: found.userData.kind === "exit" });
    }
    return found;
  }

  _handleFloorClick(clientX, clientY) {
    const hitRing = this._updateRaycast(clientX, clientY);
    if (hitRing) {
      if (hitRing.userData.kind === "exit") {
        this.onExitToExterior(hitRing.userData.exitPreset, this.currentNode);
      } else if (hitRing.userData.targetNode) {
        this.walkToNode(hitRing.userData.targetNode.id);
      }
      return;
    }
  }

  _bindEvents() {
    this._onPointerDown = (e) => {
      if (!this.active || e.button === 2) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 2) {
        this._dragMoved = Infinity;
        const pts = [...this._pointers.values()];
        this._pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        return;
      }
      if (this._pointers.size > 2) return;
      this._pointerDown = true;
      this._pointerId = e.pointerId;
      this._downX = this._lastX = e.clientX;
      this._downY = this._lastY = e.clientY;
      this._dragMoved = 0;
      this.dom.setPointerCapture?.(e.pointerId);
      this.dom.style.cursor = "grabbing";
    };

    this._onPointerMove = (e) => {
      if (!this.active) return;
      if (this._pointers.has(e.pointerId)) {
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (this._pointers.size === 2) {
        this._dragMoved = Infinity;
        const pts = [...this._pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this._pinchDist > 0) {
          this.targetFov = clamp(this.targetFov - (d - this._pinchDist) * 0.12, MIN_FOV, MAX_FOV);
          this.onDirty();
        }
        this._pinchDist = d;
        return;
      }
      if (this._pointerDown && e.pointerId === this._pointerId) {
        const dx = e.clientX - this._lastX;
        const dy = e.clientY - this._lastY;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        this._dragMoved += Math.hypot(dx, dy);
        // Natural drag-the-scene-to-look sensitivity scaled by FOV
        const sens = (this.fov / 60) * (e.pointerType === "touch" ? 0.003 : 0.0019);
        this.targetYaw -= dx * sens;
        this.targetPitch = clamp(this.targetPitch + dy * sens, -1.28, 1.28);
        this.onHover(null);
        this.onDirty();
      } else {
        if (e.target !== this.dom) {
          if (this.hoveredTarget) {
            this.hoveredTarget = null;
            this.dom.style.cursor = "grab";
            this.onHover(null);
            this.onDirty();
          }
          return;
        }
        this._updateRaycast(e.clientX, e.clientY);
      }
    };

    this._onPointerUp = (e) => {
      if (!this.active) return;
      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchDist = 0;
      if (e.pointerId === this._pointerId) {
        const wasClick = e.type === "pointerup" && this._dragMoved < 7;
        this._pointerDown = false;
        this._pointerId = null;
        this.dom.style.cursor = "grab";
        if (wasClick) {
          this._handleFloorClick(e.clientX, e.clientY);
        }
      }
    };

    this._onWheel = (e) => {
      if (!this.active) return;
      e.preventDefault();
      this.targetFov = clamp(this.targetFov + e.deltaY * 0.03, MIN_FOV, MAX_FOV);
      this.onDirty();
    };

    this.dom.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
    this.dom.addEventListener("wheel", this._onWheel, { passive: false });
  }

  /** A real evening picture already has its light: only the daylight ones take the tint. */
  _tint(entry) {
    this._light(entry.material.color, entry.hour ? [1, 1, 1] : this.moodTint);
  }

  /** `rgb` and the brightness of the panel are meant for display values, whatever space the renderer works in. */
  _light(color, rgb) {
    const power = inDisplaySpace() ? 1 : 2.2;
    color.setRGB(...rgb.map((v) => (this.brightness * v) ** power), THREE.NoColorSpace);
  }

  _applyTintToCache() {
    for (const entry of this.nodeCache.values()) this._tint(entry);
    this.outside.forEach((color, i) => this._light(color, this.outsideTint[i]));
    this.onDirty();
  }

  setBrightness(mult) {
    this.brightness = clamp(Number(mult) || 1.0, 0.75, 1.45);
    this._applyTintToCache();
  }

  /** Light of the rooms and, seen from there, of garden, veranda and sky (`outside` in atmosphere.js). */
  setMoodTint(tint, outside) {
    const now = [this.moodTint, ...this.outsideTint].flat();
    if ([tint, ...outside].flat().every((v, i) => Math.abs(v - now[i]) < 0.004)) return;
    this.moodTint = tint;
    this.outsideTint = outside;
    this._applyTintToCache();
  }

  getYawDeg() {
    return (this.yaw * 180) / Math.PI;
  }

  setLookDeg(yawDeg, pitchDeg = 0) {
    const yawRad = THREE.MathUtils.degToRad(Number(yawDeg) || 0);
    const pitchRad = clamp(THREE.MathUtils.degToRad(Number(pitchDeg) || 0), -1.32, 1.32);
    this.yaw = this.targetYaw = yawRad;
    this.pitch = this.targetPitch = pitchRad;
    this._applyCameraLook();
    this.onDirty();
  }

  dispose() {
    this.disposed = true;
    this.exit();
    this.geometry.dispose();
    this._clearHotspots();
    this.dom.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.dom.removeEventListener("wheel", this._onWheel);
    for (const entry of this.nodeCache.values()) {
      entry.material.dispose();
      entry.texture.dispose();
      entry.mask?.dispose();
      entry.depthTexture?.dispose();
    }
    this.nodeCache.clear();
    this.scene.remove(this.rootGroup);
  }
}
