import * as THREE from "three";
import { loadWalkSurface } from "./walkSurface.js";
import { lightWalk, loadBakedModel } from "./walk.js";

// Curated 3D room markers projected over the cutaway Dollhouse (aligned 1:1 to Three.js world space)
export const DOLLHOUSE_ROOMS = [
  { id: "piscina", label: "Piscina e veranda", category: "esterni", pos: [0.2, -0.5, 22.8], targetType: "exterior", presetId: "Hero_02_Pool_Veranda" },
  { id: "garage", label: "Garage", category: "esterni", pos: [-8.99, 2.52, 6.45], targetType: "360", nodeId: "GAR01_Soglia" },
  { id: "cucina_esterna", label: "Cucina esterna", category: "esterni", pos: [-5.0, 2.1, 8.0], targetType: "360", nodeId: "V01_Veranda_Salotto" },
  { id: "cucina", label: "Cucina", category: "giorno", pos: [-3.4, 2.4, 4.4], targetType: "360", nodeId: "CU01_Cucina_Ingresso", presetId: "Int_Cucina_01_HeroN" },
  { id: "pranzo", label: "Sala da pranzo", category: "giorno", pos: [-2.4, 2.4, 0.2], targetType: "360", nodeId: "PR02_Pranzo_Tavola", presetId: "Int_Pranzo_01_HeroSE" },
  { id: "soggiorno", label: "Soggiorno", category: "giorno", pos: [1.5, 2.4, -0.8], targetType: "360", nodeId: "S02_Soggiorno_Centro", presetId: "Int_Sogg_01_HeroDiag" },
  { id: "lavanderia", label: "Lavanderia", category: "giorno", pos: [-5.6, 2.4, -3.8], targetType: "360", nodeId: "L01_Lavanderia" },
  { id: "bagno_soggiorno", label: "Bagno del soggiorno", category: "bagni", pos: [-4.9, 2.4, -5.65], targetType: "360", nodeId: "B11_01_Bagno_Soggiorno" },
  { id: "federica", label: "Camera di Federica", category: "camere", pos: [-2.85, 2.45, -11.4], targetType: "360", nodeId: "C3_01_Ingresso", presetId: "Int_C3_01_HeroNE" },
  { id: "bagno_federica", label: "Bagno di Federica", category: "bagni", pos: [-3.6, 2.45, -8.6], targetType: "360", nodeId: "B13_01_Soglia" },
  { id: "salone", label: "Salone del camino", category: "giorno", pos: [1.85, 2.45, -14.7], targetType: "360", nodeId: "C4_02_Salone_Centro", presetId: "Int_C4_01_HeroHearth" },
  { id: "simone", label: "Camera di Simone", category: "camere", pos: [-2.55, 2.45, -15.6], targetType: "360", nodeId: "C5_01_Ingresso", presetId: "Int_C5_01_HeroSE" },
  { id: "bagno_spa", label: "Bagno di Simone", category: "bagni", pos: [-2.95, 2.45, -19.2], targetType: "360", nodeId: "B18_01_BagnoSpa_Ingr", presetId: "Int_Bath18_01_Hero" },
  { id: "giuseppe", label: "Camera di Giuseppe", category: "camere", pos: [3.15, 2.45, -21.25], targetType: "360", nodeId: "C7_02_Camera_Centro", presetId: "Int_C7_01_HeroSE" },
  { id: "bagno_giuseppe", label: "Bagno di Giuseppe", category: "bagni", pos: [3.1, 2.45, -24.75], targetType: "360", nodeId: "B24_01_BagnoOspiti_Ingr" },
  { id: "mamma_papa", label: "Camera di Mamma e Papà", category: "camere", pos: [-1.15, 2.45, -22.25], targetType: "360", nodeId: "C8_01_Ingresso", presetId: "Int_C8_01_HeroSE" },
  { id: "bagno_mamma_papa", label: "Bagno di Mamma e Papà", category: "bagni", pos: [-1.95, 2.45, -25.8], targetType: "360", nodeId: "B22_01_BagnoMaster_Ingr" },
];

const ROOM_LIGHT_DEFS = [
  { pos: [0.65, 1.9, -0.45], color: 0xffd299, maxIntensity: 18, distance: 11 }, // Soggiorno
  { pos: [-1.85, 1.9, 1.0], color: 0xffc885, maxIntensity: 16, distance: 10 }, // Pranzo
  { pos: [-2.4, 1.9, 3.8], color: 0xffdda8, maxIntensity: 14, distance: 9 }, // Cucina
  { pos: [2.2, 2.0, -13.85], color: 0xffb86c, maxIntensity: 22, distance: 12 }, // Salone Camino C4
  { pos: [-1.25, 2.0, -21.85], color: 0xffcf94, maxIntensity: 18, distance: 10 }, // Camera Mamma e Papà
  { pos: [-2.5, 2.0, -11.1], color: 0xffcf94, maxIntensity: 15, distance: 9 }, // Camera Federica
  { pos: [-2.35, 2.0, -15.35], color: 0xffcf94, maxIntensity: 15, distance: 9 }, // Camera Simone
  { pos: [3.2, 2.0, -20.8], color: 0xffcf94, maxIntensity: 15, distance: 9 }, // Camera Giuseppe
  { pos: [0.3, 2.2, -4.8], color: 0xffc885, maxIntensity: 13, distance: 8 }, // Studio e ingresso
  { pos: [-4.6, 2.2, -5.6], color: 0xffe2bd, maxIntensity: 9, distance: 7 }, // Servizi
  { pos: [0.9, 2.3, -8.9], color: 0xffd299, maxIntensity: 13, distance: 9 }, // Trullo d'ingresso
  { pos: [-0.1, 2.3, -18.6], color: 0xffd299, maxIntensity: 11, distance: 8 }, // Disimpegno e bagno di Simone
  { pos: [0.46, 2.6, -24.3], color: 0xffd299, maxIntensity: 9, distance: 8 }, // Guardaroba e bagno di Mamma e Papà
  { pos: [3.1, 2.4, -24.5], color: 0xffd299, maxIntensity: 7, distance: 5 }, // Bagno di Giuseppe
  { pos: [-8.7, 2.1, 6.4], color: 0xffe8cc, maxIntensity: 14, distance: 10 }, // Garage & coupé
  { pos: [1.5, 1.8, 5.2], color: 0xffca82, maxIntensity: 13, distance: 9 }, // Veranda tavolo
  { pos: [-4.2, 1.7, 8.1], color: 0xffd299, maxIntensity: 10, distance: 7 }, // Cucina esterna
  { pos: [0.14, -3.0, 24.48], color: 0x3be8ff, maxIntensity: 30, distance: 15 }, // Piscina LED subacquei
];

// Opening views: from the courtyard with the villa across the screen, or from the pool with the villa upright.
const HERO_DIRECTIONS = [new THREE.Vector3(.45, .89, .05).normalize(), new THREE.Vector3(.02, .97, .25).normalize()];
// Share of the window left free by the toolbar and the room labels.
const HERO_FRAME = { x: .92, y: .78 };
// Light bounced by the floors: open rooms are bright at noon, warmer and darker from sunset on.
const DAY_BOUNCE = new THREE.Color(0xb5a58c);
const DUSK_BOUNCE = new THREE.Color(0x8e7c63);
/** Light over the cutaway at the hours of the menu: early afternoon, sunset, blue hour, moonlight. */
const SECTION_LIGHT = [
  { t: 0, sun: 1.3, sunColor: [1, 0.96, 0.89], sky: 2.6, skyColor: [0.85, 0.92, 1], fill: 0.5 },
  { t: 0.5, sun: 2.15, sunColor: [1, 0.7, 0.42], sky: 0.78, skyColor: [0.44, 0.48, 0.74], fill: 0.34 },
  { t: 0.76, sun: 0.4, sunColor: [0.72, 0.68, 0.9], sky: 1.75, skyColor: [0.36, 0.48, 0.88], fill: 0.45 },
  { t: 1, sun: 1.05, sunColor: [0.42, 0.56, 0.9], sky: 0.9, skyColor: [0.2, 0.3, 0.58], fill: 0.24 },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * VillaDollhouseEngine:
 * - Lazily loads the cutaway model (villa_dollhouse.glb), with the light of the 360° views in its vertices
 * - Real-time Three.js Sun + Hemisphere + warm interior/pool PointLights synced with Day/Sunset/Night
 * - Projects interactive 3D Room Pins cleanly to HTML overlay so clicking any room dives straight in!
 */
export class VillaDollhouseEngine {
  constructor(scene, camera, labelsContainer, { onSelectRoom, onStatus, onDirty } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.labelsContainer = labelsContainer;
    this.onSelectRoom = onSelectRoom || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onDirty = onDirty || (() => {});

    this.active = false;
    this.loaded = false;
    this.loadingPromise = null;
    this.walkMode = false;
    this._projVec = new THREE.Vector3();

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = "VillaTrulli_Dollhouse3D";
    this.rootGroup.visible = false;
    this.scene.add(this.rootGroup);

    // Subtle dark-slate architectural plinth under the cutaway villa
    const plinthGeo = new THREE.BoxGeometry(24, 0.35, 62);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x1e2227),
      roughness: 0.92,
      metalness: 0.04,
    });
    this.plinth = new THREE.Mesh(plinthGeo, plinthMat);
    this.plinth.position.set(-1.5, -2.92, 2.5);
    this.rootGroup.add(this.plinth);

    // Real-time architectural lighting rig (Day <-> Sunset <-> Night)
    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0xb5a58c, 2.6);
    this.rootGroup.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.3);
    this.sunLight.position.set(22, 34, 18);
    this.rootGroup.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0x9ec0e6, 0.5);
    this.fillLight.position.set(-24, 18, -16);
    this.rootGroup.add(this.fillLight);

    this.roomLights = [];
    for (const def of ROOM_LIGHT_DEFS) {
      const pt = new THREE.PointLight(def.color, 0, def.distance, 1.6);
      pt.position.set(def.pos[0], def.pos[1], def.pos[2]);
      this.rootGroup.add(pt);
      this.roomLights.push({ def, light: pt });
    }

    this.modelGroup = null;
    this.walkModel = null;
    this.walkLoading = null;
    this.studioBg = new THREE.Color(0x181e27);
    this.labelButtons = [];
    this._buildRoomLabelButtons();
  }

  _buildRoomLabelButtons() {
    if (!this.labelsContainer) return;
    this.labelsContainer.replaceChildren();
    this.labelButtons = DOLLHOUSE_ROOMS.map((room) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `dh-pin cat-${room.category}`;
      btn.setAttribute("aria-label", `Entra in ${room.label}`);
      btn.title = room.label;

      const dot = document.createElement("span");
      dot.className = "dh-pin-dot";
      dot.setAttribute("aria-hidden", "true");

      const lbl = document.createElement("span");
      lbl.className = "dh-pin-label";
      lbl.textContent = room.label;

      btn.append(dot, lbl);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onSelectRoom(room);
      });
      this.labelsContainer.appendChild(btn);
      return { room, btn };
    });
  }

  async ensureLoaded() {
    this.loadingPromise ??= (async () => {
      this.onStatus("Caricamento dello spaccato 3D…");
      this.modelGroup = await loadBakedModel("./models/villa_dollhouse.glb", { lit: true });
      this.water = this.modelGroup.getObjectByName("water")?.material;
      this.lamps = this.modelGroup.getObjectByName("light")?.material;
      this.caps = this.modelGroup.getObjectByName("section")?.material;
      this.water?.emissive.setHex(0x0b4c5e);
      this.rootGroup.add(this.modelGroup);
      this.loaded = true;
      this.onDirty();
      return true;
    })().catch(error => {
      this.loadingPromise = null;
      throw error;
    });
    return this.loadingPromise;
  }

  async ensureWalk() {
    if (this.walkModel) return;
    if (!this.walkLoading) {
      this.walkLoading = Promise.all([loadBakedModel("./models/villa_walk.glb"), loadWalkSurface()]).then(([model, surface]) => {
        this.surface = surface;
        model.visible = false;
        this.rootGroup.add(model);
        this.walkModel = model;
      }).finally(() => { this.walkLoading = null; });
    }
    await this.walkLoading;
  }

  enter({ walk = false } = {}) {
    this.active = this.rootGroup.visible = true;
    this.setWalkMode(walk);
  }

  setWalkMode(walk) {
    this.walkMode = Boolean(walk && this.walkModel);
    this.modelGroup.visible = this.plinth.visible = !this.walkMode;
    if (this.walkModel) this.walkModel.visible = this.walkMode;
    this.setTimeOfDay(this.timeOfDay || 0);
    if (this.labelsContainer && this.active) {
      this.labelsContainer.hidden = this.walkMode;
    }
    this.onDirty();
  }

  /** Opening pose: of the two views, the one that shows the whole villa at the largest size. */
  heroPose() {
    const box = new THREE.Box3().setFromObject(this.modelGroup);
    const corners = [];
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const spread = [tanY * this.camera.aspect * HERO_FRAME.x, tanY * HERO_FRAME.y];
    const poses = HERO_DIRECTIONS.map(direction => {
      const axes = [new THREE.Vector3().crossVectors(THREE.Object3D.DEFAULT_UP, direction).normalize()];
      axes.push(new THREE.Vector3().crossVectors(direction, axes[0]));
      const target = box.getCenter(new THREE.Vector3());
      let distance = 0;
      // Widening the frame and centring the villa in it settle together in a few rounds.
      for (let round = 0; round < 6; round++) {
        const seen = corners.map(corner => corner.clone().sub(target));
        distance = Math.max(...seen.flatMap(p => axes.map((axis, i) => p.dot(direction) + Math.abs(p.dot(axis)) / spread[i])));
        for (const axis of axes) {
          const slopes = seen.map(p => p.dot(axis) / (distance - p.dot(direction)));
          target.addScaledVector(axis, (Math.max(...slopes) + Math.min(...slopes)) / 2 * distance);
        }
      }
      return { distance, target: target.toArray(), position: target.clone().addScaledVector(direction, distance).toArray() };
    });
    return poses.reduce((a, b) => (a.distance <= b.distance ? a : b));
  }

  exit() {
    this.active = false;
    this.walkMode = false;
    this.rootGroup.visible = false;
    if (this.labelsContainer) {
      this.labelsContainer.hidden = true;
    }
    this.onDirty();
  }

  /** Updates real-time sun angle, colors, and interior room lamps to match Day/Sunset/Night slider. */
  setTimeOfDay(t) {
    this.timeOfDay = t;
    if (this.walkMode && this.walkModel) lightWalk(this.walkModel, t);
    const sunset = Math.max(0, 1 - Math.abs(t - 0.5) * 2.0);
    const night = Math.max(0, (t - 0.5) * 2.0);

    // Sun position sweeps smoothly from high noon -> low golden west -> faint moonlight
    const elev = lerp(0.95, 0.22, Math.min(1, t * 1.35));
    const azim = lerp(0.68, -0.92, t);
    const dist = 42;
    this.sunLight.position.set(
      Math.cos(elev) * Math.cos(azim) * dist,
      Math.sin(elev) * dist,
      Math.cos(elev) * Math.sin(azim) * dist,
    );
    // The colours of the model already hold the daylight of the panoramas: the sun only models the shapes.
    const next = Math.max(1, SECTION_LIGHT.findIndex((key) => t <= key.t));
    const from = SECTION_LIGHT[next - 1];
    const to = SECTION_LIGHT[next];
    const k = (t - from.t) / (to.t - from.t);
    this.sunLight.intensity = lerp(from.sun, to.sun, k);
    this.sunLight.color.setRGB(...from.sunColor.map((c, n) => lerp(c, to.sunColor[n], k)));
    this.hemiLight.intensity = lerp(from.sky, to.sky, k);
    this.hemiLight.color.setRGB(...from.skyColor.map((c, n) => lerp(c, to.skyColor[n], k)));
    this.hemiLight.groundColor.lerpColors(DAY_BOUNCE, DUSK_BOUNCE, Math.min(1, t * 2.0));
    this.fillLight.intensity = lerp(from.fill, to.fill, k);

    // Turn on warm interior lamps & turquoise pool light from Golden Hour into Night!
    const lampGain = Math.max(sunset * 0.42, night * 0.78);
    for (const { def, light } of this.roomLights) {
      light.intensity = def.maxIntensity * lampGain;
    }

    // Luminous pool water glow & architectural dark studio backdrop shift
    if (this.water) {
      this.water.emissive.setRGB(lerp(0.04, 0.07, night), lerp(0.28, 0.72, night), lerp(0.35, 0.88, night));
      this.water.emissiveIntensity = lerp(0.12, 1.05, Math.min(1, lampGain));
    }
    this.lamps?.color.setScalar(lerp(0.92, 1.35, Math.min(1, lampGain)));
    // The cut walls read like the solid lines of a drawing at every hour.
    this.caps?.color.setRGB(1 - sunset * .10 - night * .56, 1 - sunset * .21 - night * .54, 1 - sunset * .34 - night * .46);
    if (this.active) {
      if (t <= 0.5) {
        const k = t * 2.0;
        this.studioBg.setRGB(lerp(0.098, 0.088, k), lerp(0.122, 0.082, k), lerp(0.157, 0.118, k));
      } else {
        const k = (t - 0.5) * 2.0;
        this.studioBg.setRGB(lerp(0.088, 0.022, k), lerp(0.082, 0.032, k), lerp(0.118, 0.058, k));
      }
      if (this.walkMode) {
        this.studioBg.setRGB(.86 - night * .74, .88 - sunset * .15 - night * .72, .87 - sunset * .3 - night * .65);
      }
      this.scene.background = this.studioBg;
    }
  }

  /** Projects 3D room markers cleanly to screen pixels with lightweight 2D anti-overlap spacing. */
  updateLabels(viewportW, viewportH) {
    if (!this.active || this.walkMode || !this.labelsContainer) return;
    const isMobile = viewportW <= 720;
    const padX = isMobile ? 54 : 84;
    const minY = isMobile ? 66 : 84;
    const maxY = viewportH - (isMobile ? 104 : 116);

    const visibleItems = [], baths = [];
    for (const { room, btn } of this.labelButtons) {
      this._projVec.set(room.pos[0], room.pos[1], room.pos[2]);
      this._projVec.project(this.camera);
      const inFront = this._projVec.z >= -1 && this._projVec.z <= 1;
      const sx = (this._projVec.x * 0.5 + 0.5) * viewportW;
      // Keep the car visible below the garage label in both orientations.
      const offset = room.id === "garage" ? (isMobile ? 48 : 36) : 0;
      const sy = (-this._projVec.y * 0.5 + 0.5) * viewportH - offset;
      const onScreen = inFront && sx >= padX && sx <= viewportW - padX && sy >= minY && sy <= maxY;
      btn.hidden = !onScreen;
      if (onScreen) {
        const estW = Math.max(92, room.label.length * (isMobile ? 6.2 : 7.0) + 26);
        const estH = isMobile ? 28 : 32;
        (room.category === "bagni" ? baths : visibleItems).push({ btn, x: sx, y: sy, w: estW, h: estH });
      }
    }

    // 2D anti-collision nudge so room pills stay cleanly readable without piling up
    visibleItems.sort((a, b) => a.y - b.y);
    for (let iter = 0, moved = true; moved && iter < 12; iter++) {
      moved = false;
      for (let i = 0; i < visibleItems.length; i++) {
        for (let j = i + 1; j < visibleItems.length; j++) {
          const a = visibleItems[i];
          const b = visibleItems[j];
          const overlapX = (a.w + b.w) * 0.5 + 6 - Math.abs(a.x - b.x);
          const overlapY = (a.h + b.h) * 0.5 + 4 - Math.abs(a.y - b.y);
          if (overlapX > 0 && overlapY > 0) {
            const push = overlapY * 0.52;
            moved = true;
            a.y = Math.max(minY, a.y - push);
            b.y = Math.min(maxY, b.y + push);
          }
        }
      }
    }

    // Bathrooms take the space left by the rooms: a full pill close to its place, else only the dot.
    const free = (x, y, w, h) => visibleItems.every(p =>
      Math.abs(p.x - x) >= (p.w + w) / 2 + 4 || Math.abs(p.y - y) >= (p.h + h) / 2 + 2);
    const nearest = (item, w, reachX, reachY) => {
      let best = null;
      for (let dy = -reachY; dy <= reachY; dy += item.h / 4) {
        const y = item.y + dy;
        if (y < minY || y > maxY) continue;
        for (let dx = -reachX; dx <= reachX; dx += reachX / 4) {
          const x = item.x + dx, away = Math.hypot(dx, dy * 1.4);
          if (x < w / 2 + 8 || x > viewportW - w / 2 - 8) continue;
          if ((!best || away < best.away) && free(x, y, w, item.h)) best = { x, y, away };
        }
      }
      return best;
    };
    for (const item of baths) {
      let place = nearest(item, item.w, item.w * .5, item.h * 1.25);
      const compact = !place;
      if (compact) place = nearest(item, item.w = item.h, item.h, item.h);
      item.btn.classList.toggle("compact", compact);
      item.btn.hidden = !place;
      if (place) visibleItems.push(Object.assign(item, { x: place.x, y: place.y }));
    }

    for (const item of visibleItems) {
      item.btn.style.transform = `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0) translate(-50%, -50%)`;
    }
  }

  dispose() {
    this.scene.remove(this.rootGroup);
    this.plinth.geometry.dispose();
    this.plinth.material.dispose();
    this.walkModel?.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    });
  }
}
