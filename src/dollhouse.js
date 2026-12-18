import * as THREE from "three";
import { loadWalkSurface } from "./walkSurface.js";
import { addMissingUVs, lightWalk, loadWalkModel } from "./walk.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Curated 3D room markers projected over the cutaway Dollhouse (aligned 1:1 to Three.js world space)
export const DOLLHOUSE_ROOMS = [
  { id: "piscina", label: "Piscina & Veranda", category: "esterni", pos: [0.2, -0.5, 22.8], targetType: "exterior", presetId: "Hero_02_Pool_Veranda" },
  { id: "garage", label: "Garage", category: "esterni", pos: [-8.99, 2.52, 6.45], targetType: "360", nodeId: "GAR01_Soglia" },
  { id: "cucina", label: "Cucina Isola", category: "giorno", pos: [-3.4, 2.4, 4.4], targetType: "360", nodeId: "CU01_Cucina_Ingresso", presetId: "Int_Cucina_01_HeroN" },
  { id: "pranzo", label: "Sala da Pranzo", category: "giorno", pos: [-2.4, 2.4, 0.2], targetType: "360", nodeId: "PR02_Pranzo_Tavola", presetId: "Int_Pranzo_01_HeroSE" },
  { id: "soggiorno", label: "Soggiorno Lino", category: "giorno", pos: [1.5, 2.4, -0.8], targetType: "360", nodeId: "S02_Soggiorno_Centro", presetId: "Int_Sogg_01_HeroDiag" },
  { id: "federica", label: "Camera di Federica", category: "camere", pos: [-3.0, 2.55, -10.8], targetType: "360", nodeId: "C3_01_Ingresso", presetId: "Int_C3_01_HeroNE" },
  { id: "salone", label: "Salone Camino C4", category: "giorno", pos: [2.8, 2.5, -13.8], targetType: "360", nodeId: "C4_02_Salone_Centro", presetId: "Int_C4_01_HeroHearth" },
  { id: "simone", label: "Camera di Simone", category: "camere", pos: [-3.0, 2.55, -15.4], targetType: "360", nodeId: "C5_01_Ingresso", presetId: "Int_C5_01_HeroSE" },
  { id: "bagno_spa", label: "Bagno Spa", category: "bagni", pos: [-3.0, 2.5, -19.2], targetType: "360", nodeId: "B18_01_BagnoSpa_Ingr", presetId: "Int_Bath18_01_Hero" },
  { id: "giuseppe", label: "Camera di Giuseppe", category: "camere", pos: [3.6, 2.55, -21.2], targetType: "360", nodeId: "C7_02_Camera_Centro", presetId: "Int_C7_01_HeroSE" },
  { id: "mamma_papa", label: "Camera di Mamma e Papà", category: "camere", pos: [-1.4, 2.6, -23.0], targetType: "360", nodeId: "C8_01_Ingresso", presetId: "Int_C8_01_HeroSE" },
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
  { pos: [-8.7, 2.1, 6.4], color: 0xffe8cc, maxIntensity: 14, distance: 10 }, // Garage & coupé
  { pos: [1.5, 1.8, 5.2], color: 0xffca82, maxIntensity: 13, distance: 9 }, // Veranda tavolo
  { pos: [0.14, -1.65, 24.48], color: 0x3be8ff, maxIntensity: 28, distance: 15 }, // Piscina LED subacquei
];

// Broadside 3/4 axonometric framing so all rooms + veranda + pool spread cleanly across the screen
export const DOLLHOUSE_HERO_POSE = {
  position: [19, 41.5, 4.5],
  target: [-1.85, 0.1, 2.1],
  portrait: { position: [-1.25, 69, 21.5], target: [-2.32, .1, 4] },
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * VillaDollhouseEngine:
 * - Lazily loads the Draco-compressed cutaway 3D architectural model (villa_dollhouse.glb)
 * - Real-time Three.js Sun + Hemisphere + 9 warm interior/pool PointLights synced with Day/Sunset/Night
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
    this.hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x8e7c63, 1.55);
    this.rootGroup.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 2.4);
    this.sunLight.position.set(22, 34, 18);
    this.rootGroup.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0x9ec0e6, 0.65);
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
    this.diffuseMaps = [];
    this.poolWaterMaterials = [];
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

  async ensureLoaded(glbUrl = "./models/villa_dollhouse.glb") {
    if (this.loaded) return true;
    if (this.loadingPromise) return this.loadingPromise;

    this.onStatus("Caricamento Dollhouse 3D (4,8 MB)…");
    this.loadingPromise = new Promise((resolve, reject) => {
      const draco = new DRACOLoader();
      draco.setDecoderPath("./draco/");
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);

      loader.load(
        glbUrl,
        (gltf) => {
          this.modelGroup = gltf.scene;

          // Collect authentic photographic limestone/travertine/plaster textures already inside the GLB
          // so we can replace Blender's packed RGB data-mask maps (Pietra corsi 20 cm, Chianche 44 cm)
          let texTravertine = null;
          let texChiancheClean = null;
          let texPlaster = null;
          this.modelGroup.traverse((obj) => {
            if (!obj.isMesh || !obj.material) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              const mapName = m.map?.name || "";
              if (m.map && !this.diffuseMaps.includes(m.map)) this.diffuseMaps.push(m.map);
              if (!texTravertine && /Travertine009.*Color/i.test(mapName)) texTravertine = m.map;
              if (!texChiancheClean && /Tiles143.*Color/i.test(mapName)) texChiancheClean = m.map;
              if (!texPlaster && /Plaster003.*Color/i.test(mapName)) texPlaster = m.map;
            }
          });

          this.poolWaterMaterials = [];
          const processedMats = new Set();
          this.modelGroup.traverse((obj) => {
            if (!obj.isMesh || !obj.material) return;
            addMissingUVs(obj.geometry);
            const { uv, uv1 } = obj.geometry.attributes;
            if (uv && !uv1) obj.geometry.setAttribute("uv1", uv);
            const meshName = (obj.name || "").toLowerCase();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (processedMats.has(m)) continue;
              processedMats.add(m);

              m.side = THREE.DoubleSide;
              const name = (m.name || "").toLowerCase();
              const mapName = (m.map?.name || "").toLowerCase();

              // 1. Pool water surface -> crisp translucent Mediterranean turquoise (glows softly at night)
              if (meshName.includes("pool_water") || name.includes("acqua") || name.includes("water")) {
                m.map = null;
                m.normalMap = null;
                m.color.setHex(0x1f9cb4);
                m.roughness = 0.14;
                m.metalness = 0.06;
                m.transparent = true;
                m.opacity = 0.78;
                m.emissive = new THREE.Color(0x0b4c5e);
                m.emissiveIntensity = 0.12;
                m.needsUpdate = true;
                this.poolWaterMaterials.push(m);
                continue;
              }

              // 2. Replace Blender RGB data-mask maps (rainbow bricks/tiles) with warm Puglian limestone
              if (
                mapName.includes("pietra") ||
                mapName.includes("chianche") ||
                name.includes("pietra_pugliese") ||
                name.includes("chianche_paving")
              ) {
                m.map = name.includes("paving") || mapName.includes("chianche")
                  ? (texChiancheClean || texTravertine || null)
                  : (texTravertine || texPlaster || null);
                m.color.setHex(name.includes("paving") ? 0xe5dcd0 : 0xdfd5c5);
                m.roughness = 0.86;
                m.metalness = 0.0;
                m.needsUpdate = true;
              } else if (
                name.includes("pietra_locale") ||
                name.includes("pietra_esposta") ||
                name.includes("pietra_arch") ||
                mapName.includes("rock_01") ||
                name.includes("calce")
              ) {
                // Brighten dark raw diffuse stone/lime maps to warm Ostuni limestone tones
                if (name.includes("calce")) {
                  m.map = texPlaster || null;
                  m.color.setHex(0xefeae1);
                } else {
                  m.map = texTravertine || m.map;
                  m.color.setHex(0xdcd2c2);
                }
                m.roughness = 0.84;
                m.metalness = 0.0;
                m.needsUpdate = true;
              } else if (mapName.includes("rough_linen") || name.includes("pergola_cannicciato") || name.includes("lino")) {
                // Fix bluish untinted rough_linen_diff_2k on loungers, sofas, cushions & cane pergola
                m.map = null;
                if (name.includes("cannicciato") || name.includes("pergola")) {
                  m.color.setHex(0xcab086);
                } else if (name.includes("terracotta") || name.includes("siena") || name.includes("rust")) {
                  m.color.setHex(0xb86646);
                } else if (name.includes("olive") || name.includes("salvia")) {
                  m.color.setHex(0x6c7a58);
                } else {
                  m.color.setHex(0xe8e0d2);
                }
                m.roughness = 0.9;
                m.metalness = 0.0;
                m.needsUpdate = true;
              } else if (name.includes("piscina_rivestimento")) {
                m.color.setHex(0x68b9c6);
                m.roughness = 0.45;
                m.needsUpdate = true;
              }

              if (typeof m.roughness === "number" && m.roughness < 0.08) {
                m.roughness = 0.14;
              }
            }
          });
          this.rootGroup.add(this.modelGroup);
          draco.dispose();
          this.loaded = true;
          this.onDirty();
          resolve(true);
        },
        undefined,
        (err) => {
          draco.dispose();
          this.loadingPromise = null;
          reject(err);
        },
      );
    });
    return this.loadingPromise;
  }

  async ensureWalk() {
    if (this.walkModel) return;
    if (!this.walkLoading) {
      this.walkLoading = Promise.all([loadWalkModel(this.diffuseMaps), loadWalkSurface()]).then(([model, surface]) => {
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

    if (t <= 0.5) {
      const k = t * 2.0;
      this.sunLight.intensity = lerp(2.5, 2.15, k);
      this.sunLight.color.setRGB(1.0, lerp(0.96, 0.70, k), lerp(0.89, 0.42, k));
      this.hemiLight.intensity = lerp(1.55, 0.78, k);
      this.hemiLight.color.setRGB(lerp(0.85, 0.44, k), lerp(0.92, 0.48, k), lerp(1.0, 0.74, k));
      this.fillLight.intensity = lerp(0.65, 0.34, k);
    } else {
      const k = (t - 0.5) * 2.0;
      this.sunLight.intensity = lerp(2.15, 0.34, k);
      this.sunLight.color.setRGB(lerp(1.0, 0.42, k), lerp(0.70, 0.56, k), lerp(0.42, 0.90, k));
      this.hemiLight.intensity = lerp(0.78, 0.24, k);
      this.hemiLight.color.setRGB(lerp(0.44, 0.16, k), lerp(0.48, 0.24, k), lerp(0.74, 0.48, k));
      this.fillLight.intensity = lerp(0.34, 0.15, k);
    }

    // Turn on warm interior lamps & turquoise pool light from Golden Hour into Night!
    const lampGain = Math.max(sunset * 0.42, night * 1.15);
    for (const { def, light } of this.roomLights) {
      light.intensity = def.maxIntensity * lampGain;
    }

    // Luminous pool water glow & architectural dark studio backdrop shift
    for (const wm of this.poolWaterMaterials) {
      wm.emissive.setRGB(lerp(0.04, 0.07, night), lerp(0.28, 0.72, night), lerp(0.35, 0.88, night));
      wm.emissiveIntensity = lerp(0.12, 1.05, Math.min(1, lampGain));
    }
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

    const visibleItems = [];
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
        visibleItems.push({ btn, x: sx, y: sy, w: estW, h: estH });
      }
    }

    // 4-pass 2D anti-collision nudge so room pills stay cleanly readable without piling up
    visibleItems.sort((a, b) => a.y - b.y);
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 0; i < visibleItems.length; i++) {
        for (let j = i + 1; j < visibleItems.length; j++) {
          const a = visibleItems[i];
          const b = visibleItems[j];
          const overlapX = (a.w + b.w) * 0.5 + 6 - Math.abs(a.x - b.x);
          const overlapY = (a.h + b.h) * 0.5 + 4 - Math.abs(a.y - b.y);
          if (overlapX > 0 && overlapY > 0) {
            const push = overlapY * 0.52;
            a.y = Math.max(minY, a.y - push);
            b.y = Math.min(maxY, b.y + push);
          }
        }
      }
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
