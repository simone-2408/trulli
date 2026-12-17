import * as THREE from "three";

const SPHERE_SEG_U = 112;
const SPHERE_SEG_V = 56;
const WALK_DURATION_MS = 740;
const MIN_FOV = 36;
const MAX_FOV = 88;
const DEFAULT_FOV_DESKTOP = 66;
const DEFAULT_FOV_PORTRAIT = 78;
const MAX_CACHE_NODES = 8;

function getDefaultFovForViewport(dom) {
  const w = dom?.clientWidth || window.innerWidth || 1440;
  const h = dom?.clientHeight || window.innerHeight || 900;
  return w / Math.max(h, 1) < 0.85 ? DEFAULT_FOV_PORTRAIT : DEFAULT_FOV_DESKTOP;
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

/**
 * Builds an inward-facing, exact Blender-Cycles-aligned equirectangular 3D sphere mesh
 * whose vertices are displaced radially by the exact metric BVH depth map!
 *
 * Orientation matches Blender Cycles EQUIRECTANGULAR with rotation_euler=(pi/2, 0, 0)
 * in Three.js Y-up space (rotX = -pi/2 from Blender Z-up):
 *   u = 0.50 -> Three.js -Z (Blender +Y North)
 *   u = 0.75 -> Three.js +X (Blender +X East)
 *   u = 0.25 -> Three.js -X (Blender -X West)
 *   u = 0/1  -> Three.js +Z (Blender -Y South)
 *   v = 1.00 -> Three.js +Y (Blender +Z Up)
 *   v = 0.00 -> Three.js -Y (Blender -Z Down)
 */
function buildDepthDisplacedSphere(depthBuf, segU = SPHERE_SEG_U, segV = SPHERE_SEG_V) {
  const cols = segU + 1;
  const rows = segV + 1;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const dw = depthBuf ? depthBuf.width : 0;
  const dh = depthBuf ? depthBuf.height : 0;
  const dd = depthBuf ? depthBuf.data : null;

  let vi = 0;
  let ui = 0;
  for (let iy = 0; iy < rows; iy++) {
    // v in [0..1]: 0 = South pole (-Y), 1 = North pole (+Y)
    const v = iy / segV;
    const theta = (v - 0.5) * Math.PI;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Canvas row 0 is top of image (v = 1)
    const dRow = dd ? clamp(Math.round((1.0 - v) * (dh - 1)), 0, dh - 1) : 0;

    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segU;
      const phi = (u - 0.5) * Math.PI * 2.0;

      const dx = cosT * Math.sin(phi);
      const dy = sinT;
      const dz = -cosT * Math.cos(phi);

      let radius = 4.0;
      if (dd) {
        const dCol = clamp(Math.floor(u * dw) % dw, 0, dw - 1);
        // Clamp softly so depth-morph never spikes or clips near plane
        radius = clamp(dd[dRow * dw + dCol], 0.42, 16.0);
      }

      positions[vi++] = dx * radius;
      positions[vi++] = dy * radius;
      positions[vi++] = dz * radius;
      uvs[ui++] = u;
      uvs[ui++] = v;
    }
  }

  // Inward-facing triangle indices so FrontSide renders cleanly from inside the room!
  const indices = new Uint32Array(segU * segV * 6);
  let ii = 0;
  for (let iy = 0; iy < segV; iy++) {
    for (let ix = 0; ix < segU; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      // Viewing from origin toward -Z: +u goes right (+X), +v goes up (+Y).
      // CCW when viewed from inside (origin) is (a, b, c) and (b, d, c),
      // whose cross product (b-a)x(c-a) = (+X)x(+Y) = +Z points INWARD toward the camera!
      indices[ii++] = a;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = d;
      indices[ii++] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/**
 * Matterport-style 3D Floor Ring hotspot disc (subtle translucent architectural ring + inner dot).
 */
function createFloorRingMesh({ isExit = false } = {}) {
  const group = new THREE.Group();
  const baseColor = isExit ? 0xe09a5b : 0xf4eee6;
  const accentColor = isExit ? 0xf5c08a : 0xd9975b;

  // Soft dark contrast halo underneath so ring pops subtly on sunlit travertine floors
  const shadowGeo = new THREE.RingGeometry(0.13, 0.215, 40);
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
  const outerGeo = new THREE.RingGeometry(0.145, 0.195, 40);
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

/**
 * Matterport-grade 360° Cycles 6K + Metric RG16 Depth-Morph engine integrated into Three.js.
 * Works identically on WebGPURenderer and WebGL2Renderer at locked 60 FPS.
 */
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
    this.loadingPromises = new Map();
    this.availablePanos = new Set();
    this.renderedFilter = null; // null = all 38 nodes ready; Set<id> = partial local preview subset
    this.brightness = 1.04; // exact Cycles sRGB + subtle 4% architectural lift (adjustable in Settings)
    this.moodTint = [1.0, 1.0, 1.0]; // Day / Sunset / Night warm interior mood multiplier

    // Camera look state (Euler yaw around +Y from -Z toward +X; pitch in [-1.32, +1.32])
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.fov = getDefaultFovForViewport(domElement);
    this.targetFov = this.fov;

    // Active 3D depth-morph transition state
    this._morph = null;
    this._activeMesh = null;
    this._hotspotMeshes = [];

    // Floor cursor hover ring (glides on the real floor plane like Matterport!)
    this.cursorRing = createFloorRingMesh({ isExit: false });
    this.cursorRing.scale.setScalar(0.75);
    this.cursorRing.visible = false;
    this.hotspotsGroup.add(this.cursorRing);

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
    this._floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._hitPt = new THREE.Vector3();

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

  /** Enter 360° Matterport interior mode at the requested node ID, optionally preserving current look direction. */
  async enter(nodeId, { preserveOrientation = false, yawDeg = null, pitchDeg = 0 } = {}) {
    const node = this.nodesById.get(nodeId) || this.nodesById.get(this.manifest?.startNodeId) || this.nodes[0];
    if (!node) return false;

    const wasActive = this.active;
    let initYaw = (yawDeg !== null ? yawDeg : node.defaultYawDeg ?? 0) * (Math.PI / 180);
    let initPitch = (pitchDeg || 0) * (Math.PI / 180);

    if (preserveOrientation) {
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      initYaw = Math.atan2(fwd.x, -fwd.z);
      initPitch = clamp(Math.asin(clamp(fwd.y, -0.98, 0.98)), -1.15, 1.15);
    }

    if (wasActive && this.currentNode && this.currentNode.id !== node.id) {
      // Smooth 3D Depth-Morph walk between nodes!
      return await this.walkToNode(node.id, { targetYaw: yawDeg !== null ? initYaw : null });
    }

    if (!this.isNodeRendered(node.id)) {
      this.onStatus(`Panorama 6K "${node.label}" in attesa del render Colab L4`);
      return false;
    }

    let entry;
    try {
      entry = await this._loadNodeAsset(node, { priority: "high" });
    } catch (err) {
      this.onStatus(`Panorama 360° "${node.label}" non ancora disponibile`);
      return false;
    }
    if (!entry) return false;

    // Hide all other meshes and activate this depth-displaced sphere
    this._hideAllSpheres();
    entry.material.opacity = 1.0;
    entry.mesh.visible = true;
    entry.mesh.renderOrder = 1;
    this._activeMesh = entry.mesh;

    this.active = true;
    this.rootGroup.visible = true;
    this.currentNode = node;
    this._morph = null;

    this.yaw = this.targetYaw = initYaw;
    this.pitch = this.targetPitch = initPitch;
    this.fov = this.targetFov = getDefaultFovForViewport(this.dom);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(node.posThree[0], node.posThree[1], node.posThree[2]);
    this._applyCameraLook();

    this._rebuildHotspots();
    this.hoveredTarget = null;
    this.cursorRing.visible = false;
    this.onHover(null);
    this._prefetchNeighbors(node);
    this.onNodeChange(node, { mode: "enter" });
    this.onStatus(`Interni 360° · ${node.label}`);
    this.onDirty();
    return true;
  }

  /** Leave 360° mode and return seamlessly to Exterior 3DGS at the exact current orientation. */
  exit() {
    if (!this.active) return;
    this.active = false;
    this._morph = null;
    this.rootGroup.visible = false;
    this._hideAllSpheres();
    this.hoveredTarget = null;
    this.onHover(null);
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.onDirty();
  }

  /**
   * Perform a silky Matterport 3D Depth-Morph transition from currentNode -> targetNode!
   * Both depth-displaced spheres render at their real 3D metric coordinates while the camera
   * glides from posA -> posB and cross-fades opacity A(1->0) / B(0->1).
   */
  async walkToNode(targetId, { targetYaw = null } = {}) {
    const targetNode = this.nodesById.get(targetId);
    if (!targetNode) return false;
    if (this.currentNode && this.currentNode.id === targetNode.id && !this._morph) return true;

    const fromNode = this.currentNode;
    const fromEntry = fromNode ? this.nodeCache.get(fromNode.id) : null;

    if (!this.isNodeRendered(targetNode.id)) {
      this.onStatus(`Panorama 6K "${targetNode.label}" in attesa del render Colab L4`);
      return false;
    }

    let toEntry;
    try {
      toEntry = await this._loadNodeAsset(targetNode, { priority: "high" });
    } catch (err) {
      this.onStatus(`Panorama "${targetNode.label}" non ancora renderizzato`);
      return false;
    }
    if (!toEntry) return false;

    // If no previous active node or >14m jump (e.g. clicking far room on minimap), do a fast clean crossfade
    const fromPos = fromNode
      ? new THREE.Vector3(fromNode.posThree[0], fromNode.posThree[1], fromNode.posThree[2])
      : new THREE.Vector3(targetNode.posThree[0], targetNode.posThree[1], targetNode.posThree[2]);
    const toPos = new THREE.Vector3(targetNode.posThree[0], targetNode.posThree[1], targetNode.posThree[2]);
    const walkDist = fromPos.distanceTo(toPos);

    this._hideAllSpheres();
    if (fromEntry && walkDist > 0.05 && walkDist < 9.0) {
      // True Matterport 3D Depth-Morph parallax glide!
      fromEntry.mesh.visible = true;
      fromEntry.mesh.renderOrder = 1;
      fromEntry.material.opacity = 1.0;

      toEntry.mesh.visible = true;
      toEntry.mesh.renderOrder = 2;
      toEntry.material.opacity = 0.0;

      const dur = clamp(480 + walkDist * 110, 540, 920);
      this._morph = {
        fromEntry,
        toEntry,
        fromPos,
        toPos,
        targetNode,
        startMs: performance.now(),
        durationMs: dur,
      };
    } else if (fromEntry) {
      // Long-distance teleport via minimap/preset: clean 360ms crossfade directly at destination
      fromEntry.mesh.visible = true;
      fromEntry.mesh.renderOrder = 1;
      fromEntry.material.opacity = 1.0;

      toEntry.mesh.visible = true;
      toEntry.mesh.renderOrder = 2;
      toEntry.material.opacity = 0.0;
      this.camera.position.copy(toPos);

      this._morph = {
        fromEntry,
        toEntry,
        fromPos: toPos.clone(),
        toPos,
        targetNode,
        startMs: performance.now(),
        durationMs: 380,
      };
    } else {
      toEntry.mesh.visible = true;
      toEntry.mesh.renderOrder = 1;
      toEntry.material.opacity = 1.0;
      this.camera.position.copy(toPos);
      this._morph = null;
    }

    if (targetYaw !== null && Number.isFinite(targetYaw)) {
      // Shortest angular path
      let diff = ((targetYaw - this.targetYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.targetYaw = this.targetYaw + diff;
      this.targetPitch = 0;
    }

    this.currentNode = targetNode;
    this._activeMesh = toEntry.mesh;
    this._rebuildHotspots();
    this.hoveredTarget = null;
    this.cursorRing.visible = false;
    this.onHover(null);
    this._prefetchNeighbors(targetNode);
    this.onNodeChange(targetNode, { mode: "walk" });
    this.onDirty();
    return true;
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
      if (!nb) continue;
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

  async _loadNodeAsset(node, { priority = "high" } = {}) {
    const cached = this.nodeCache.get(node.id);
    if (cached) {
      cached.lastUsed = performance.now();
      return cached;
    }
    if (this.loadingPromises.has(node.id)) {
      return this.loadingPromises.get(node.id);
    }

    const promise = (async () => {
      const [depthMin, depthMax] = this.manifest?.depthRangeM || [0.15, 18.0];
      // Load panorama RGB (try WebP first, fallback to PNG if present) + RG16 depth map in parallel!
      const panoPromise = loadImage(node.panoUrl, { priority }).catch(() => {
        if (node.panoMasterFile) {
          return loadImage(`./tour_360/panos/${node.panoMasterFile}`, { priority });
        }
        throw new Error(`Panorama mancante per ${node.id}`);
      });
      const depthPromise = loadImage(node.depthUrl, { priority }).catch(() => null);

      const [panoImg, depthImg] = await Promise.all([panoPromise, depthPromise]);
      const depthBuf = depthImg ? decodeRg16Depth(depthImg, depthMin, depthMax) : null;

      const texture = new THREE.Texture(panoImg);
      // CRITICAL WebGPU fix: when workingColorSpace is already SRGBColorSpace (Gaussian-Splat-Lite WebGPU),
      // setting texture.colorSpace = SRGBColorSpace causes hardware sRGB->Linear decode (pow 2.2) without
      // Linear->sRGB output encoding, darkening every panorama by ~50%! Use NoColorSpace pass-through on WebGPU.
      texture.colorSpace =
        THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace
          ? THREE.NoColorSpace
          : THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;

      const geometry = buildDepthDisplacedSphere(depthBuf);
      const tint = new THREE.Color().setRGB(
        this.brightness * this.moodTint[0],
        this.brightness * this.moodTint[1],
        this.brightness * this.moodTint[2],
        THREE.NoColorSpace,
      );
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        color: tint,
        transparent: true,
        opacity: 1.0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.FrontSide,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `Pano360_${node.id}`;
      mesh.position.set(node.posThree[0], node.posThree[1], node.posThree[2]);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.spheresGroup.add(mesh);

      const entry = { id: node.id, mesh, material, texture, geometry, depthBuf, lastUsed: performance.now() };
      this.nodeCache.set(node.id, entry);
      this.availablePanos.add(node.id);
      this._evictLruCache();
      return entry;
    })();

    this.loadingPromises.set(node.id, promise);
    try {
      return await promise;
    } finally {
      this.loadingPromises.delete(node.id);
    }
  }

  _evictLruCache() {
    if (this.nodeCache.size <= MAX_CACHE_NODES) return;
    const pinned = new Set([this.currentNode?.id, this._morph?.fromEntry?.id, this._morph?.toEntry?.id]);
    const candidates = [...this.nodeCache.values()]
      .filter((e) => !pinned.has(e.id))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    while (this.nodeCache.size > MAX_CACHE_NODES && candidates.length > 0) {
      const victim = candidates.shift();
      this.spheresGroup.remove(victim.mesh);
      victim.geometry.dispose();
      victim.material.dispose();
      victim.texture.dispose();
      this.nodeCache.delete(victim.id);
    }
  }

  _prefetchNeighbors(node) {
    if (!node?.neighbors) return;
    // Deprioritized background prefetching so active interaction stays instantaneous!
    for (const nbId of node.neighbors.slice(0, 4)) {
      const nb = this.nodesById.get(nbId);
      if (nb && this.isNodeRendered(nb.id) && !this.nodeCache.has(nb.id) && !this.loadingPromises.has(nb.id)) {
        this._loadNodeAsset(nb, { priority: "low" }).catch(() => {});
      }
    }
  }

  _hideAllSpheres() {
    for (const entry of this.nodeCache.values()) {
      entry.mesh.visible = false;
    }
  }

  _rebuildHotspots() {
    // Dispose old neighbor floor rings (keep cursorRing!)
    for (const m of this._hotspotMeshes) {
      this.hotspotsGroup.remove(m);
    }
    this._hotspotMeshes = [];
    if (!this.currentNode) return;

    const cur = this.currentNode;
    this._floorPlane.set(new THREE.Vector3(0, 1, 0), -cur.floorYThree);

    for (const nbId of cur.neighbors || []) {
      const nb = this.nodesById.get(nbId);
      if (!nb) continue;
      const ready = this.isNodeRendered(nb.id);
      if (!ready && this.renderedFilter) continue; // Only place clickable floor rings for rendered panoramas
      const ring = createFloorRingMesh({ isExit: false });
      ring.position.set(nb.posThree[0], nb.floorYThree + 0.04, nb.posThree[2]);
      ring.userData.targetNode = nb;
      ring.userData.kind = "node";
      this.hotspotsGroup.add(ring);
      this._hotspotMeshes.push(ring);
    }

    // Add a warm-amber "Esci all'Esterno 3D" floor ring on portal nodes & doorway thresholds!
    if (cur.isPortal || cur.id === "S01_Soglia_Veranda" || cur.id === "C4_03_Portale_Est") {
      const exitRing = createFloorRingMesh({ isExit: true });
      if (cur.id === "P01_Veranda_Est" || cur.id === "S01_Soglia_Veranda") {
        // Out toward Veranda & Pool (South = Three.js +Z)
        exitRing.position.set(cur.posThree[0], cur.floorYThree + 0.03, cur.posThree[2] + 1.85);
        exitRing.userData.exitPreset = "Hero_02_Pool_Veranda";
        exitRing.userData.exitLabel = "Esci sulla Veranda & Piscina (3D)";
      } else {
        // Out toward Corte Est & Trulli (East = Three.js +X)
        exitRing.position.set(cur.posThree[0] + 1.85, cur.floorYThree + 0.03, cur.posThree[2]);
        exitRing.userData.exitPreset = "Hero_05_Trulli_Arch";
        exitRing.userData.exitLabel = "Esci in Corte Est & Trulli (3D)";
      }
      exitRing.userData.kind = "exit";
      this.hotspotsGroup.add(exitRing);
      this._hotspotMeshes.push(exitRing);
    }
  }

  _applyCameraLook() {
    const dir = new THREE.Vector3(
      Math.cos(this.pitch) * Math.sin(this.yaw),
      Math.sin(this.pitch),
      -Math.cos(this.pitch) * Math.cos(this.yaw),
    );
    const target = this.camera.position.clone().add(dir);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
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

    // Active 3D Depth-Morph glide
    if (this._morph) {
      const m = this._morph;
      const rawT = clamp((nowMs - m.startMs) / m.durationMs, 0, 1);
      const t = easeInOutCubic(rawT);

      this.camera.position.lerpVectors(m.fromPos, m.toPos, t);
      // Smooth S-curve crossfade centered right at midpoint of glide
      const fadeIn = easeInOutCubic(clamp((rawT - 0.12) / 0.76, 0, 1));
      m.fromEntry.material.opacity = 1.0 - fadeIn;
      m.toEntry.material.opacity = fadeIn;
      moved = true;

      if (rawT >= 1.0) {
        m.fromEntry.mesh.visible = false;
        m.fromEntry.material.opacity = 1.0;
        m.toEntry.material.opacity = 1.0;
        m.toEntry.mesh.renderOrder = 1;
        this.camera.position.copy(m.toPos);
        this._morph = null;
      }
    }

    // Subtle hover animation on floor rings
    for (const ring of this._hotspotMeshes) {
      const isHov = this.hoveredTarget === ring;
      const targetScale = isHov ? 1.22 : 1.0;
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
    if (!this.active || !this.currentNode) return null;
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

    // 2. If not hovering a ring directly, project onto the real room floor plane for Matterport floor cursor!
    if (!found && this._raycaster.ray.intersectPlane(this._floorPlane, this._hitPt)) {
      const curPos = this.camera.position;
      const distFloor = this._hitPt.distanceTo(curPos);
      if (distFloor > 0.65 && distFloor < 8.5) {
        // Snap cursor smoothly onto nearest reachable floor ring within 1.15m
        let bestRing = null;
        let bestD = 1.15;
        for (const ring of this._hotspotMeshes) {
          const d = Math.hypot(ring.position.x - this._hitPt.x, ring.position.z - this._hitPt.z);
          if (d < bestD) {
            bestD = d;
            bestRing = ring;
          }
        }
        if (bestRing) {
          found = bestRing;
          this.cursorRing.visible = false;
        } else {
          this.cursorRing.position.set(this._hitPt.x, this.currentNode.floorYThree + 0.02, this._hitPt.z);
          this.cursorRing.visible = true;
        }
      } else {
        this.cursorRing.visible = false;
      }
    } else {
      this.cursorRing.visible = false;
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
    // Matterport-style click anywhere on floor -> walk to closest neighbor in clicked direction!
    if (this._raycaster.ray.intersectPlane(this._floorPlane, this._hitPt)) {
      let bestRing = null;
      let bestD = 3.2;
      for (const ring of this._hotspotMeshes) {
        if (ring.userData.kind !== "node") continue;
        const d = Math.hypot(ring.position.x - this._hitPt.x, ring.position.z - this._hitPt.z);
        if (d < bestD) {
          bestD = d;
          bestRing = ring;
        }
      }
      if (bestRing?.userData.targetNode) {
        this.walkToNode(bestRing.userData.targetNode.id);
      }
    }
  }

  _bindEvents() {
    this._onPointerDown = (e) => {
      if (!this.active || e.button === 2) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 2) {
        const pts = [...this._pointers.values()];
        this._pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        return;
      }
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
        const sens = (this.fov / DEFAULT_FOV_DESKTOP) * 0.0028;
        this.targetYaw -= dx * sens;
        this.targetPitch = clamp(this.targetPitch + dy * sens, -1.28, 1.28);
        this.onHover(null);
        this.onDirty();
      } else {
        if (e.target !== this.dom) {
          if (this.hoveredTarget || this.cursorRing.visible) {
            this.hoveredTarget = null;
            this.cursorRing.visible = false;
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
        const wasClick = this._dragMoved < 7;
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

  _applyTintToCache() {
    const r = this.brightness * this.moodTint[0];
    const g = this.brightness * this.moodTint[1];
    const b = this.brightness * this.moodTint[2];
    for (const entry of this.nodeCache.values()) {
      entry.material.color.setRGB(r, g, b, THREE.NoColorSpace);
      entry.material.needsUpdate = true;
    }
    this.onDirty();
  }

  setBrightness(mult) {
    this.brightness = clamp(Number(mult) || 1.0, 0.75, 1.45);
    this._applyTintToCache();
  }

  setMoodTint(r, g, b) {
    if (
      Math.abs(this.moodTint[0] - r) < 0.004 &&
      Math.abs(this.moodTint[1] - g) < 0.004 &&
      Math.abs(this.moodTint[2] - b) < 0.004
    ) {
      return;
    }
    this.moodTint = [r, g, b];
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
    this.dom.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.dom.removeEventListener("wheel", this._onWheel);
    for (const entry of this.nodeCache.values()) {
      entry.geometry.dispose();
      entry.material.dispose();
      entry.texture.dispose();
    }
    this.nodeCache.clear();
    this.scene.remove(this.rootGroup);
  }
}
