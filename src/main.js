import * as THREE from "three";
import { VillaAtmosphereEngine } from "./atmosphere.js";
import skyStops from "./sky-stops.json";
import { VillaCinemaEngine } from "./cinema.js";
import { VillaDollhouseEngine } from "./dollhouse.js";
import { VillaNavigation } from "./navigation.js";
import { createWalkProjection } from "./walkProjection.js";
import { setupRoomNav } from "./roomNav.js";
import { VillaTour360Engine } from "./tour360.js";
import { VillaSplatEngine } from "./viewer.js";

// Curated preset metadata: Italian architectural labels, zone categories, and linked 8K Cycles photos
const PRESET_META = {
  // Esterni
  Hero_01_East_Overview: { label: "Hero Est", category: "esterni", photoId: "07_Esterno_Coni_Trulli_NE" },
  Hero_02_Pool_Veranda: { label: "Piscina & Veranda", category: "esterni", photoId: "04_Esterno_Piscina_Bordo_Vasca" },
  Hero_03_East_Front: { label: "Prospetto Est", category: "esterni", photoId: "01_Esterno_Facciata_Est_Trulli" },
  Hero_04_Garden_Open: { label: "Giardino Aperto", category: "esterni", photoId: "03_Esterno_Piscina_e_Veranda_SE" },
  Hero_05_Trulli_Arch: { label: "Coni & Portale", category: "esterni", photoId: "02_Esterno_Portale_Trulli_Dettaglio" },
  Hero_06_Olive_Path: { label: "Sentiero Ulivi", category: "esterni", photoId: "01_Esterno_Facciata_Est_Trulli" },
  Hero_07_Gate_Road: { label: "Viale & Cancello", category: "esterni", photoId: "08_Esterno_Facciata_Ovest_Giardino" },
  Salotto_Ulivo: { label: "Salotto Ulivo", category: "esterni", photoId: "08_Esterno_Facciata_Ovest_Giardino" },
  Aerial_Panorama: { label: "Drone Aereo", category: "esterni", photoId: "09_Drone_Panoramica_Aerea_Villa" },
  // Portali (ponte esterno ↔ interno)
  Link_VerandaSogg_Thr02: { label: "Soglia Veranda → Soggiorno", category: "portali", photoId: "05_Esterno_Veranda_Arcate_Limoni" },
  Link_PortC4_Thr02: { label: "Portale Est → Salone C4", category: "portali", photoId: "02_Esterno_Portale_Trulli_Dettaglio" },
  // Zona Giorno (Interni)
  Int_Sogg_01_HeroDiag: { label: "Soggiorno", category: "giorno", photoId: "11_Interno_Soggiorno_Lino" },
  Int_Pranzo_01_HeroSE: { label: "Sala da pranzo", category: "giorno", photoId: "12_Interno_Sala_Pranzo_Tavola" },
  Int_Cucina_01_HeroN: { label: "Cucina", category: "giorno", photoId: "13_Interno_Cucina_Isola" },
  Int_Ingr_01_HeroN: { label: "Ingresso dei trulli", category: "giorno", photoId: "14_Interno_Ingresso_Trulli" },
  Int_C4_01_HeroHearth: { label: "Salone del camino", category: "giorno", photoId: "15_Interno_Salone_Camino_Trulli_C4" },
  // Camere & Guardaroba (Interni)
  Int_C8_01_HeroSE: { label: "Camera di Mamma e Papà", category: "camere", photoId: "16_Camera_Master_Suite_C8" },
  Int_Guard_01_Entry: { label: "Guardaroba Mamma e Papà", category: "camere", photoId: "20_Guardaroba_Master_R23" },
  Int_C3_01_HeroNE: { label: "Camera di Federica", category: "camere", photoId: "17_Camera_Matrimoniale_C3" },
  Int_C5_01_HeroSE: { label: "Camera di Simone", category: "camere", photoId: "18_Camera_Matrimoniale_C5" },
  Int_C7_01_HeroSE: { label: "Camera di Giuseppe", category: "camere", photoId: "19_Camera_Matrimoniale_C7" },
  // Bagni (Interni)
  Int_Bath18_01_Hero: { label: "Bagno di Simone", category: "bagni", photoId: "21_Bagno_Spa_Principale_720" },
  Int_Bath22_01_Hero: { label: "Bagno Mamma e Papà", category: "bagni", photoId: "23_Bagno_Master_Suite_690" },
  Int_Bath13_01_Hero: { label: "Bagno di Federica", category: "bagni", photoId: "22_Bagno_EnSuite_483" },
  Int_Bath24_01_Hero: { label: "Bagno di Giuseppe", category: "bagni", photoId: "24_Bagno_Ospiti_WC_497" },
};

// Multi-shot 8K photo sets grouped by room/zone for quick switching inside the contextual 8K card
const ROOM_PHOTO_SETS = [
  {
    groupKey: "suite_mamma_papa",
    shots: [
      { id: "16_Camera_Master_Suite_C8", short: "Suite" },
      { id: "20_Guardaroba_Master_R23", short: "Guardaroba" },
      { id: "23_Bagno_Master_Suite_690", short: "Bagno" },
    ],
  },
  {
    groupKey: "camera_federica",
    shots: [
      { id: "17_Camera_Matrimoniale_C3", short: "Camera" },
      { id: "22_Bagno_EnSuite_483", short: "Bagno" },
    ],
  },
  {
    groupKey: "camera_giuseppe",
    shots: [
      { id: "19_Camera_Matrimoniale_C7", short: "Camera" },
      { id: "24_Bagno_Ospiti_WC_497", short: "Bagno" },
    ],
  },
  {
    groupKey: "piscina_veranda",
    shots: [
      { id: "04_Esterno_Piscina_Bordo_Vasca", short: "Bordo Vasca" },
      { id: "03_Esterno_Piscina_e_Veranda_SE", short: "Vista SE" },
      { id: "06_Esterno_Piscina_e_Loggia_SW", short: "Loggia SW" },
      { id: "05_Esterno_Veranda_Arcate_Limoni", short: "Arcate" },
    ],
  },
  {
    groupKey: "trulli_facciata",
    shots: [
      { id: "07_Esterno_Coni_Trulli_NE", short: "Coni NE" },
      { id: "01_Esterno_Facciata_Est_Trulli", short: "Facciata Est" },
      { id: "02_Esterno_Portale_Trulli_Dettaglio", short: "Portale" },
    ],
  },
  {
    groupKey: "drone_aereo",
    shots: [
      { id: "09_Drone_Panoramica_Aerea_Villa", short: "Panoramica" },
      { id: "10_Drone_Vista_DallAlto_Completa", short: "Zenitale" },
    ],
  },
];

const photoGroup = (p) => (p.groupLabel || p.group || "Villa Trulli") + (p.archive ? " · Versione precedente" : "");

function getPhotoSetForId(photoId) {
  if (!photoId) return null;
  const match = ROOM_PHOTO_SETS.find((set) => set.shots.some((s) => s.id === photoId));
  if (match) return match;
  return { groupKey: photoId, shots: [{ id: photoId, short: null }] };
}

const PRESET_CATEGORIES = [
  { id: "tutti", label: "Tutti" },
  { id: "esterni", label: "Esterni" },
  { id: "portali", label: "Portali" },
  { id: "giorno", label: "Zona Giorno" },
  { id: "camere", label: "Camere" },
  { id: "bagni", label: "Bagni" },
];

const PHOTO_CATEGORIES = [
  { id: "tutti", label: "Tutte" },
  { id: "esterni", label: "Esterni" },
  { id: "giorno", label: "Zona Giorno" },
  { id: "camere", label: "Camere" },
  { id: "bagni", label: "Bagni" },
];

const DOT_CLASS_BY_CAT = {
  esterni: "is-esterno",
  portali: "is-portale",
  giorno: "is-giorno",
  camere: "is-camere",
  bagni: "is-bagni",
};

const DEFAULT_VILLA_PRESETS = [
  { id: "Hero_01_East_Overview", label: "Hero Est", category: "esterni", photoId: "07_Esterno_Coni_Trulli_NE", position: [51.0, 11.5, -21.4], target: [2.0, 1.7, -1.7] },
  { id: "Hero_02_Pool_Veranda", label: "Piscina & Veranda", category: "esterni", photoId: "04_Esterno_Piscina_Bordo_Vasca", position: [-5.0, 8.2, 43.8], target: [-0.25, 0.05, 19.4] },
  { id: "Hero_03_East_Front", label: "Prospetto Est", category: "esterni", photoId: "01_Esterno_Facciata_Est_Trulli", position: [43.0, 5.15, -4.2], target: [3.8, 2.1, -6.4] },
  { id: "Hero_04_Garden_Open", label: "Giardino Aperto", category: "esterni", photoId: "03_Esterno_Piscina_e_Veranda_SE", position: [30.5, 4.6, 23.5], target: [4.1, 1.4, -1.4] },
  { id: "Hero_05_Trulli_Arch", label: "Coni & Portale", category: "esterni", photoId: "02_Esterno_Portale_Trulli_Dettaglio", position: [19.95, 2.65, -31.5], target: [3.4, 2.71, -17.2] },
  { id: "Aerial_Panorama", label: "Drone Aereo", category: "esterni", photoId: "09_Drone_Panoramica_Aerea_Villa", position: [46.0, 24.0, 29.0], target: [-0.5, 1.8, 0.0] },
];

const els = {
  viewport: document.getElementById("scene-canvas-host"),
  loadingOverlay: document.getElementById("loading-overlay"),
  loadingMessage: document.getElementById("loading-message"),
  loadingProgress: document.getElementById("loading-progress"),
  dropOverlay: document.getElementById("drop-overlay"),
  subtitle: document.getElementById("model-subtitle"),
  statsPill: document.getElementById("stats-pill"),
  statBackend: document.getElementById("stat-backend"),
  statFps: document.getElementById("stat-fps"),
  statSplats: document.getElementById("stat-splats"),
  toolbar: document.getElementById("main-toolbar"),
  btnViewExterior: document.getElementById("btn-view-exterior"),
  btnViewDollhouse: document.getElementById("btn-view-dollhouse"),
  btnViewInterior360: document.getElementById("btn-view-interior360"),
  sepNavMode: document.getElementById("sep-nav-mode"),
  navModeGroup: document.getElementById("nav-mode-group"),
  btnOrbit: document.getElementById("btn-mode-orbit"),
  btnFly: document.getElementById("btn-mode-fly"),
  btnAtmosphere: document.getElementById("btn-atmosphere"),
  atmosphereBtnLabel: document.getElementById("atmosphere-btn-label"),
  atmospherePopover: document.getElementById("atmosphere-popover"),
  rangeTimeOfDay: document.getElementById("range-time-of-day"),
  timeOfDayVal: document.getElementById("time-of-day-val"),
  chkLiveFx: document.getElementById("chk-live-fx"),
  btnSplitCompare: document.getElementById("btn-split-compare"),
  splitCompare: document.getElementById("split-compare"),
  splitDayImg: document.getElementById("split-day-img"),
  splitRange: document.getElementById("split-range"),
  btnSplitClose: document.getElementById("btn-split-close"),
  dollhouseLabels: document.getElementById("dollhouse-labels"),
  dollhouseBar: document.getElementById("dollhouse-bar"),
  btnDhCutaway: document.getElementById("btn-dh-cutaway"),
  btnDhWalk: document.getElementById("btn-dh-walk"),
  btnDhEnter360: document.getElementById("btn-dh-enter360"),
  presetsDock: document.getElementById("presets-dock"),
  cinemaHud: document.getElementById("cinema-hud"),
  cinemaKicker: document.getElementById("cinema-kicker"),
  cinemaTitle: document.getElementById("cinema-title"),
  cinemaCaption: document.getElementById("cinema-caption"),
  cinemaProgressFill: document.getElementById("cinema-progress-fill"),
  btnCinemaPrev: document.getElementById("btn-cinema-prev"),
  btnCinemaPlay: document.getElementById("btn-cinema-play"),
  cinemaPlayLabel: document.getElementById("cinema-play-label"),
  btnCinemaNext: document.getElementById("btn-cinema-next"),
  btnCinemaExit: document.getElementById("btn-cinema-exit"),
  btnFloorplan: document.getElementById("btn-floorplan"),
  btnGallery: document.getElementById("btn-gallery"),
  galleryCountBadge: document.getElementById("gallery-count-badge"),
  btnTour: document.getElementById("btn-tour"),
  btnReset: document.getElementById("btn-reset"),
  btnFullscreen: document.getElementById("btn-fullscreen"),
  btnSettings: document.getElementById("btn-settings"),
  settingsPopover: document.getElementById("settings-popover"),
  selectQuality: document.getElementById("select-quality"),
  selectFormat: document.getElementById("select-format"),
  rangeFlySpeed: document.getElementById("range-fly-speed"),
  flySpeedVal: document.getElementById("fly-speed-val"),
  rangeInteriorBright: document.getElementById("range-interior-bright"),
  interiorBrightVal: document.getElementById("interior-bright-val"),
  chkHalfFloat: document.getElementById("chk-halffloat"),
  chkStats: document.getElementById("chk-stats"),
  inputLocalFile: document.getElementById("input-local-file"),
  tour360Tooltip: document.getElementById("tour360-tooltip"),
  portalEnterPill: document.getElementById("portal-enter-pill"),
  portalEnterLabel: document.getElementById("portal-enter-label"),
  // Contextual 8K Room Photo Spotlight Card & minimized pill
  roomPhotoCard: document.getElementById("room-photo-card"),
  btnRpcPreview: document.getElementById("btn-rpc-preview"),
  rpcImg: document.getElementById("rpc-img"),
  rpcKicker: document.getElementById("rpc-kicker"),
  rpcTitle: document.getElementById("rpc-title"),
  rpcShots: document.getElementById("rpc-shots"),
  btnRpcOpen: document.getElementById("btn-rpc-open"),
  btnRpcAll: document.getElementById("btn-rpc-all"),
  btnRpcClose: document.getElementById("btn-rpc-close"),
  roomPhotoPill: document.getElementById("room-photo-pill"),
  rppThumb: document.getElementById("rpp-thumb"),
  rppLabel: document.getElementById("rpp-label"),
  floorplanPanel: document.getElementById("floorplan-panel"),
  fpActiveRoom: document.getElementById("fp-active-room"),
  btnFpExpand: document.getElementById("btn-fp-expand"),
  btnFpClose: document.getElementById("btn-fp-close"),
  fpImg: document.getElementById("fp-img"),
  fpSvg: document.getElementById("floorplan-svg"),
  fpStatusText: document.getElementById("fp-status-text"),
  btnFpExitExt: document.getElementById("btn-fp-exit-ext"),
  categoryTabs: document.getElementById("category-tabs"),
  presetsStrip: document.getElementById("presets-strip"),
  touchJoysticks: document.getElementById("touch-joysticks"),
  joyMove: document.getElementById("joy-move"),
  btnAltUp: document.getElementById("btn-alt-up"),
  btnAltDown: document.getElementById("btn-alt-down"),
  liveStatus: document.getElementById("live-status"),
  // Photo 8K Modal Dialog elements
  photoDialog: document.getElementById("photo-dialog"),
  btnPhotoClose: document.getElementById("btn-photo-close"),
  btnViewSingle: document.getElementById("btn-view-single"),
  btnViewGrid: document.getElementById("btn-view-grid"),
  photoSingleView: document.getElementById("photo-single-view"),
  photoGridView: document.getElementById("photo-grid-view"),
  photoStage: document.getElementById("photo-stage"),
  photoImg: document.getElementById("photo-img"),
  btnPhotoPrev: document.getElementById("btn-photo-prev"),
  btnPhotoNext: document.getElementById("btn-photo-next"),
  btnPhotoZoom: document.getElementById("btn-photo-zoom"),
  photoZoomLabel: document.getElementById("photo-zoom-label"),
  photoCounter: document.getElementById("photo-counter"),
  photoCatBadge: document.getElementById("photo-cat-badge"),
  photoCaptionTitle: document.getElementById("photo-caption-title"),
  photoMetaLine: document.getElementById("photo-meta-line"),
  btnPhotoGoto3D: document.getElementById("btn-photo-goto3d"),
  linkPhotoDrive: document.getElementById("link-photo-drive"),
  photoFilmstrip: document.getElementById("photo-filmstrip"),
  galleryFilterTabs: document.getElementById("gallery-filter-tabs"),
  photoGrid: document.getElementById("photo-grid"),
};

let toastTimer = null;
function showToast(msg) {
  els.liveStatus.textContent = msg;
  els.liveStatus.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.liveStatus.classList.remove("is-visible"), 3400);
}

function formatSplats(n) {
  if (!n) return "-- splat";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M splat`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K splat`;
  return `${n} splat`;
}

function enrichPreset(p) {
  const meta = PRESET_META[p.id] || {};
  let inferredCategory = meta.category || p.category;
  if (!inferredCategory) {
    if (p.id.startsWith("Link_")) inferredCategory = "portali";
    else if (p.id.startsWith("Int_Bath")) inferredCategory = "bagni";
    else if (/^Int_(C3|C5|C7|C8|Guard)/.test(p.id)) inferredCategory = "camere";
    else if (p.id.startsWith("Int_")) inferredCategory = "giorno";
    else inferredCategory = "esterni";
  }
  return {
    ...p,
    label: meta.label || p.label || p.id,
    category: inferredCategory,
    photoId: meta.photoId || p.photoId || null,
  };
}

// Progressive enhancement: roving-tabindex fallback ONLY when native focusgroup is unsupported
function setupToolbarKeyboardFallback(bar) {
  if ("focusGroup" in HTMLElement.prototype) return;
  const items = Array.from(bar.querySelectorAll("button"));
  if (!items.length) return;
  items.forEach((btn, i) => {
    btn.tabIndex = i === 0 ? 0 : -1;
  });
  bar.addEventListener("focusin", ({ target }) => {
    if (items.includes(target)) {
      items.forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    }
  });
  bar.addEventListener("keydown", (e) => {
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next].focus();
    }
  });
}

// WAI-ARIA tablist keyboard support (Left/Right/Home/End + roving tabindex)
function setupTablistKeyboard(tablist) {
  const getTabs = () => Array.from(tablist.querySelectorAll('[role="tab"]'));
  const syncTabIndex = () => {
    const tabs = getTabs();
    const selected = tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0];
    tabs.forEach((t) => {
      t.tabIndex = t === selected ? 0 : -1;
    });
  };
  tablist.addEventListener("keydown", (e) => {
    const tabs = getTabs();
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0 || !tabs.length) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next >= 0) {
      e.preventDefault();
      tabs[next].focus();
      tabs[next].click();
      syncTabIndex();
    }
  });
  tablist.addEventListener("click", () => queueMicrotask(syncTabIndex));
  return syncTabIndex;
}

// Runtime probe for discrete display transitions (Modern Web Guidance top-layer exit fallback)
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
}

async function closeTopLayerDialog(dialog) {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute("data-closing", "");
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 320)),
      ]);
    }
    if (!dialog.hasAttribute("data-closing")) return;
    dialog.removeAttribute("data-closing");
  }
  dialog.close();
}

// Light-dismiss fallback for <dialog closedby="any"> on browsers without closedBy (e.g. Safari)
function setupDialogLightDismissFallback(dialog) {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener("pointerup", (e) => {
    if (pressedOutside && isOutside(e)) closeTopLayerDialog(dialog);
    pressedOutside = false;
  });
}

// Virtual touch joystick for mobile Free-Fly mode
function setupTouchJoysticks(nav) {
  const knob = els.joyMove.querySelector(".joystick-knob");
  let activeId = null;
  let cx = 0;
  let cy = 0;
  const maxR = 34;

  els.joyMove.addEventListener("pointerdown", (e) => {
    if (activeId !== null) return;
    activeId = e.pointerId;
    const rect = els.joyMove.getBoundingClientRect();
    cx = rect.left + rect.width / 2;
    cy = rect.top + rect.height / 2;
    els.joyMove.setPointerCapture?.(e.pointerId);
    updateStick(e.clientX, e.clientY);
  });

  const updateStick = (clientX, clientY) => {
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const ang = Math.atan2(dy, dx);
    const ox = Math.cos(ang) * clamped;
    const oy = Math.sin(ang) * clamped;
    knob.style.transform = `translate(${ox}px, ${oy}px)`;
    nav.joyMove.x = ox / maxR;
    nav.joyMove.y = oy / maxR;
  };

  els.joyMove.addEventListener("pointermove", (e) => {
    if (e.pointerId === activeId) updateStick(e.clientX, e.clientY);
  });

  const releaseStick = (e) => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    knob.style.transform = "translate(0px, 0px)";
    nav.joyMove.x = 0;
    nav.joyMove.y = 0;
  };
  els.joyMove.addEventListener("pointerup", releaseStick);
  els.joyMove.addEventListener("pointercancel", releaseStick);

  const bindAlt = (btn, dir) => {
    btn.addEventListener("pointerdown", () => {
      nav.altInput = dir;
    });
    const stop = () => {
      if (nav.altInput === dir) nav.altInput = 0;
    };
    btn.addEventListener("pointerup", stop);
    btn.addEventListener("pointercancel", stop);
    btn.addEventListener("pointerleave", stop);
  };
  bindAlt(els.btnAltUp, 1);
  bindAlt(els.btnAltDown, -1);
}

async function boot() {
  setupToolbarKeyboardFallback(els.toolbar);
  setupDialogLightDismissFallback(els.photoDialog);
  const syncCategoryTabs = setupTablistKeyboard(els.categoryTabs);
  const syncGalleryTabs = setupTablistKeyboard(els.galleryFilterTabs);

  // Sync popover aria-expanded cleanly on native toggle events
  els.settingsPopover.addEventListener("toggle", (ev) => {
    els.btnSettings.setAttribute("aria-expanded", String(ev.newState === "open"));
  });
  els.atmospherePopover?.addEventListener("toggle", (ev) => {
    els.btnAtmosphere?.setAttribute("aria-expanded", String(ev.newState === "open"));
  });

  const engine = new VillaSplatEngine(els.viewport, {
    onProgress: (pct, msg) => {
      els.loadingProgress.value = pct;
      els.loadingMessage.textContent = msg;
      if (pct >= 100) {
        els.loadingOverlay.classList.add("is-hidden");
      }
    },
    onStats: ({ backend, fps, splats, mode }) => {
      els.statBackend.textContent = backend;
      els.statFps.textContent = `${fps} FPS`;
      els.statSplats.textContent =
        { "360": "360° Cycles", dollhouse: "Dollhouse 3D", walk: "Passeggiata 3D" }[mode] ?? formatSplats(splats);
    },
    onStatus: (msg) => showToast(msg),
  });

  const { backend } = await engine.init();
  els.statBackend.textContent = backend;
  els.selectQuality.value = engine.qualityKey;

  // Time of day: measured lights of the splats, real skies, pool water, lit windows and lamps
  const atmosphere = new VillaAtmosphereEngine(engine.scene, engine.renderer, engine.horizonDome, {
    onChange: () => engine.requestRender(),
    lightMix: engine.lightMix,
    hasMeasuredLight: () => engine.hasMeasuredLight,
    skyStops,
  });
  if (els.chkLiveFx) {
    els.chkLiveFx.checked = atmosphere.liveMotion;
  }

  let activePresets = DEFAULT_VILLA_PRESETS.map(enrichPreset);
  let activeManifest = null;
  let activeCategory = "tutti";
  let activePresetId = activePresets[0]?.id || null;
  let exteriorSubtitle = "Esterni 3DGS v10.12 · Interni 360° Cycles";
  let viewRequest = 0;
  let roomFlight;
  let nearestPortalTarget = null;
  let lastWalkKeyMs = 0;
  let activeViewMode = "exterior"; // "exterior" | "dollhouse" | "360"
  let splitCompareActive = false;
  let splitSavedTimeOfDay = 0;
  let splitCompareSeq = 0;

  // 8K Cycles photo portfolio & contextual room spotlight state
  let photos = [];
  let photosById = new Map();
  let currentPhotoIdx = 0;
  let activeGalleryCat = "tutti";
  let photoZoom = 1;
  let panX = 0;
  let panY = 0;
  let activeRoomPhotoId = null;
  let lastRoomPhotoKey = null;
  let roomPhotoExpanded = false;

  const isTouch = window.matchMedia("(pointer: coarse)").matches;

  const nav = new VillaNavigation(engine.camera, engine.renderer.domElement, engine.scene, {
    onChange: () => engine.requestRender(),
    onModeChange: (mode) => {
      els.btnOrbit.setAttribute("aria-pressed", String(mode === "orbit"));
      els.btnFly.setAttribute("aria-pressed", String(mode === "fly"));
      els.touchJoysticks.hidden = !(mode === "fly" && isTouch && !tour360.active);
      if (dollhouse.active) {
        dollhouse.setWalkMode(mode === "fly");
        els.btnDhCutaway?.setAttribute("aria-pressed", String(mode !== "fly"));
        els.btnDhWalk?.setAttribute("aria-pressed", String(mode === "fly"));
      }
      if (!cinema.active && !dollhouse.active) {
        showToast(mode === "fly" ? "Modalità Volo Libero (WASD + Q/E + mouse)" : "Modalità Orbita");
      }
    },
  });
  setupTouchJoysticks(nav);

  // v2.0 Cutaway 3D Architectural Dollhouse Engine
  const dollhouse = new VillaDollhouseEngine(engine.scene, engine.camera, els.dollhouseLabels, {
    onDirty: () => engine.requestRender(),
    onStatus: (msg) => showToast(msg),
    onSelectRoom: async (room) => {
      if (cinema.active) cinema.stop();
      if (room.targetType === "exterior") {
        enterExteriorMode();
        if (room.presetId) selectPresetById(room.presetId, { fly: true, durationMs: 900 });
        return;
      }
      clearTimeout(roomFlight);
      const [rx, ry, rz] = room.pos;
      nav.flyTo([rx + 4.5, ry + 4.2, rz + 4.5], [rx, ry - 0.8, rz], 360);
      roomFlight = setTimeout(() => {
        if (dollhouse.active && room.nodeId) enterInterior360(room.nodeId);
      }, 340);
    },
  });

  // Sync atmosphere controls (toolbar label, popover chips, slider, 360° tint & Dollhouse lights)
  function syncAtmosphereUI(t = atmosphere.targetTimeOfDay) {
    const { phase, clock } = atmosphere.getClockLabel(t);
    const pct = Math.round(t * 100);
    if (els.atmosphereBtnLabel) els.atmosphereBtnLabel.textContent = phase;
    if (els.timeOfDayVal) els.timeOfDayVal.textContent = `${phase} · ${clock}`;
    if (els.rangeTimeOfDay) {
      els.rangeTimeOfDay.value = String(pct);
      els.rangeTimeOfDay.setAttribute("aria-valuetext", `${phase}, ${clock}`);
    }
    els.atmospherePopover?.querySelectorAll(".atmo-chip").forEach((chip) => {
      chip.setAttribute("aria-pressed", String(chip.textContent.trim() === phase));
    });
  }

  function applyAtmosphereToAllModes(t = atmosphere.timeOfDay) {
    const { intTint, outside } = atmosphere.getLightingState(t);
    tour360.setMoodTint(intTint, outside);
    tour360.setTimeOfDay(atmosphere.targetTimeOfDay); // the hour asked for, not the ones crossed on the way
    dollhouse.setTimeOfDay(t);
  }

  function setTimeOfDay(t, { instant = false, announce = false } = {}) {
    if (splitCompareActive) {
      setSplitCompare(false, { restoreTime: false });
    }
    atmosphere.setTimeOfDay(t, { instant });
    syncAtmosphereUI(atmosphere.targetTimeOfDay);
    applyAtmosphereToAllModes(atmosphere.timeOfDay);
    engine.requestRender();
    if (announce) {
      const { phase, clock } = atmosphere.getClockLabel(atmosphere.targetTimeOfDay);
      showToast(`Luce: ${phase} · ${clock}`);
    }
  }

  // Wait 2 animation frames so WebGPU/WebGL2 flushes the exact light mix before canvas capture
  function waitFrames(n = 2) {
    return new Promise((resolve) => {
      let left = n;
      const tick = () => {
        engine.requestRender();
        left -= 1;
        if (left <= 0) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  async function setSplitCompare(enabled, { restoreTime = true } = {}) {
    const next = Boolean(enabled);
    splitCompareSeq += 1;
    const seq = splitCompareSeq;

    if (!next) {
      if (!splitCompareActive) return;
      splitCompareActive = false;
      els.splitCompare.hidden = true;
      els.btnSplitCompare?.setAttribute("aria-pressed", "false");
      syncHybridChrome(activeViewMode);
      if (activeViewMode !== "dollhouse" && !cinema.active) {
        updateActivePhotoCTA(null, { autoExpand: false });
      }
      if (restoreTime) {
        atmosphere.setTimeOfDay(splitSavedTimeOfDay, { instant: false });
        syncAtmosphereUI(splitSavedTimeOfDay);
        applyAtmosphereToAllModes(splitSavedTimeOfDay);
      }
      engine.requestRender();
      return;
    }

    if (activeViewMode === "360") {
      showToast("Confronto Giorno / Notte disponibile in Esterno 3D o Dollhouse 3D");
      return;
    }
    if (cinema.active) cinema.stop();
    try {
      els.atmospherePopover?.hidePopover?.();
    } catch {}

    splitSavedTimeOfDay = atmosphere.targetTimeOfDay;
    splitCompareActive = true;
    els.btnSplitCompare?.setAttribute("aria-pressed", "true");
    els.splitDayImg.classList.add("is-refreshing");

    // 1. Snap to pure Day (13:00) and capture it once the model is as sharp as the live half will be
    atmosphere.setTimeOfDay(0, { instant: true });
    applyAtmosphereToAllModes(0);
    const slow = setTimeout(() => showToast("Preparo il confronto…"), 500);
    await engine.whenSharp();
    clearTimeout(slow);
    await waitFrames(2);
    if (seq !== splitCompareSeq || !splitCompareActive) return;

    const dayUrl = engine.captureSnapshot();
    if (!dayUrl) {
      splitCompareActive = false;
      els.btnSplitCompare?.setAttribute("aria-pressed", "false");
      showToast("Impossibile catturare confronto sul browser corrente");
      return;
    }
    els.splitDayImg.src = dayUrl;
    els.splitDayImg.classList.remove("is-refreshing");

    // 2. Switch live canvas underneath to illuminated Night (22:30) with living water & fireflies!
    atmosphere.setTimeOfDay(1, { instant: true });
    syncAtmosphereUI(1);
    applyAtmosphereToAllModes(1);
    els.splitRange.value = "50";
    els.splitCompare.style.setProperty("--split", "50%");
    els.splitRange.setAttribute("aria-valuetext", "50% Giorno, 50% Notte");
    els.splitCompare.hidden = false;
    setRoomPhotoCardExpanded(false);
    els.roomPhotoCard.hidden = true;
    els.roomPhotoPill.hidden = true;
    if (els.presetsDock) els.presetsDock.hidden = true;
    if (els.dollhouseBar) els.dollhouseBar.hidden = true;
    engine.requestRender();
    showToast("Confronto Giorno / Notte attivo · trascina la tendina");
  }

  // Planimetria e panorami Cycles
  let fpFovConeEl = null;
  let fpNodeEls = new Map();

  function nodeToSvgCoords(node) {
    const b = tour360.manifest?.floorplan?.boundsBlender;
    if (!b || !node?.blenderPos) return { x: 210, y: 555 };
    const w = tour360.manifest.floorplan.width || 420;
    const h = tour360.manifest.floorplan.height || 1110;
    const u = (node.blenderPos[0] - b.xmin) / (b.xmax - b.xmin);
    const v = (b.ymax - node.blenderPos[1]) / (b.ymax - b.ymin);
    return { x: u * w, y: v * h };
  }

  function updateFloorplanLiveFov() {
    if (!fpFovConeEl) return;
    if (!tour360.active || !tour360.currentNode) {
      fpFovConeEl.setAttribute("d", "");
      return;
    }
    const { x, y } = nodeToSvgCoords(tour360.currentNode);
    const halfRad = Math.atan(Math.tan(THREE.MathUtils.degToRad(tour360.fov / 2)) * engine.camera.aspect);
    const yaw = tour360.yaw || 0;
    const r = 68;
    const x1 = x + Math.sin(yaw - halfRad) * r;
    const y1 = y - Math.cos(yaw - halfRad) * r;
    const x2 = x + Math.sin(yaw + halfRad) * r;
    const y2 = y - Math.cos(yaw + halfRad) * r;
    fpFovConeEl.setAttribute(
      "d",
      `M ${x.toFixed(1)} ${y.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`,
    );
  }

  let fpHoveredId = null;
  let fpNodesGeom = [];
  let fpPointerDown = null;
  let fpSvgEventsBound = false;

  function restoreFloorplanLabel() {
    const cur = tour360.active ? tour360.currentNode : null;
    els.fpActiveRoom.textContent = cur ? (cur.title || cur.label) : "Scegli una stanza";
  }

  function setFloorplanHover(entry) {
    const nextId = entry ? entry.node.id : null;
    if (nextId !== fpHoveredId) {
      if (fpHoveredId) fpNodeEls.get(fpHoveredId)?.classList.remove("is-hovered");
      fpHoveredId = nextId;
      if (nextId) fpNodeEls.get(nextId)?.classList.add("is-hovered");
      els.fpSvg?.classList.toggle("has-hover", Boolean(nextId));
    }
    if (entry) {
      const n = entry.node;
      els.fpActiveRoom.textContent = n.title ? `${n.title} · ${n.detail}` : n.label;
    } else {
      restoreFloorplanLabel();
    }
  }

  function findNearestFloorplanNode(clientX, clientY, maxScreenPx = 18) {
    if (!els.fpSvg || !fpNodesGeom.length) return null;
    const ctm = els.fpSvg.getScreenCTM?.();
    if (!ctm) return null;
    let inv;
    try {
      inv = ctm.inverse();
    } catch {
      return null;
    }
    const sx = inv.a * clientX + inv.c * clientY + inv.e;
    const sy = inv.b * clientX + inv.d * clientY + inv.f;
    const pxPerSvg = Math.hypot(ctm.a, ctm.b) || 1;
    let best = null;
    let bestDistPx = maxScreenPx;
    for (const entry of fpNodesGeom) {
      const distPx = Math.hypot(entry.x - sx, entry.y - sy) * pxPerSvg;
      if (distPx <= bestDistPx) {
        bestDistPx = distPx;
        best = entry;
      }
    }
    return best;
  }

  function activateFloorplanNode(entry) {
    if (!entry) return;
    const n = entry.node;
    setFloorplanHover(null);
    if (entry.isReady) {
      syncFloorplanActiveNode(n);
      enterInterior360(n.id);
      if (innerWidth < 760) setFloorplanOpen(false);
    } else {
      showToast(`Panorama 6K "${n.label}" pronto dopo il render su Colab L4`);
      if (n.photoId && photosById.has(n.photoId)) {
        updateActivePhotoCTA(n, { autoExpand: true });
      }
    }
  }

  function syncFloorplanActiveNode(node) {
    for (const [id, g] of fpNodeEls.entries()) {
      g.classList.toggle("is-active", Boolean(node && id === node.id));
    }
    if (!fpHoveredId) {
      els.fpActiveRoom.textContent = node?.title || node?.label || "Scegli una stanza";
    }
    updateFloorplanLiveFov();
    centerFloorplan("smooth");
  }

  // The enlarged plan is taller than its panel: keep the current room in view.
  function centerFloorplan(behavior = "instant") {
    const wrap = els.fpSvg?.closest(".fp-canvas-wrap");
    const node = tour360.active ? tour360.currentNode : null;
    if (!wrap || !node) return;
    const scale = els.fpSvg.clientHeight / tour360.manifest.floorplan.height;
    wrap.scrollTo({ top: nodeToSvgCoords(node).y * scale - wrap.clientHeight / 2, behavior });
  }

  function setFloorplanOpen(open) {
    const next = Boolean(open);
    if (next && tour360.active && tour360.clean) roomNav.setFocus(false);
    els.floorplanPanel.hidden = !next;
    els.btnFloorplan.setAttribute("aria-pressed", String(next));
    if (!next) {
      fpPointerDown = null;
      setFloorplanHover(null);
    } else {
      restoreFloorplanLabel();
      updateFloorplanLiveFov();
      centerFloorplan();
    }
  }

  function bindFloorplanSvgEvents() {
    if (fpSvgEventsBound || !els.fpSvg) return;
    fpSvgEventsBound = true;

    els.fpSvg.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const hit = findNearestFloorplanNode(e.clientX, e.clientY, 18);
      setFloorplanHover(hit);
    });

    els.fpSvg.addEventListener("pointerleave", () => {
      fpPointerDown = null;
      setFloorplanHover(null);
    });

    els.fpSvg.addEventListener("pointerdown", (e) => {
      if (e.button === 2) return;
      e.stopPropagation();
      const maxPx = e.pointerType === "touch" ? 26 : 18;
      const hit = findNearestFloorplanNode(e.clientX, e.clientY, maxPx);
      fpPointerDown = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
        entry: hit,
      };
      if (hit) setFloorplanHover(hit);
    });

    els.fpSvg.addEventListener("pointerup", (e) => {
      if (!fpPointerDown || e.pointerId !== fpPointerDown.id) return;
      const down = fpPointerDown;
      fpPointerDown = null;
      e.stopPropagation();
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved > 12) {
        setFloorplanHover(null);
        return;
      }
      const maxPx = down.pointerType === "touch" ? 26 : 18;
      const hit = findNearestFloorplanNode(e.clientX, e.clientY, maxPx) || down.entry;
      if (hit) activateFloorplanNode(hit);
      else setFloorplanHover(null);
    });

    els.fpSvg.addEventListener("pointercancel", () => {
      fpPointerDown = null;
      setFloorplanHover(null);
    });

    // Support programmatic/accessibility clicks directly on a <g class="fp-node"> (e.g. keyboard or screen reader)
    els.fpSvg.addEventListener("click", (e) => {
      if (e.detail !== 0) return; // Real mouse/touch clicks already handled cleanly in pointerup
      const g = e.target.closest?.(".fp-node");
      const entry = g ? fpNodesGeom.find((item) => item.node.id === g.dataset.nodeId) : null;
      if (entry) activateFloorplanNode(entry);
    });
  }

  function renderFloorplanSvg() {
    if (!tour360.manifest || !els.fpSvg) return;
    bindFloorplanSvgEvents();
    const svgNS = "http://www.w3.org/2000/svg";
    els.fpSvg.replaceChildren();
    fpNodeEls.clear();
    fpNodesGeom = [];
    fpHoveredId = null;

    const fp = tour360.manifest.floorplan;
    if (fp?.width && fp?.height) {
      els.fpSvg.setAttribute("viewBox", `0 0 ${fp.width} ${fp.height}`);
      if (els.fpSvg.parentElement) {
        els.fpSvg.parentElement.style.aspectRatio = `${fp.width} / ${fp.height}`;
      }
    }
    if (fp?.image && els.fpImg) {
      els.fpImg.src = `./tour_360/${fp.image}`;
    }

    // 1. Subtle architectural path lines connecting neighboring nodes
    const edgesGroup = document.createElementNS(svgNS, "g");
    const seenEdges = new Set();
    for (const n of tour360.nodes) {
      const p1 = nodeToSvgCoords(n);
      for (const nbId of n.neighbors || []) {
        const key = n.id < nbId ? `${n.id}|${nbId}` : `${nbId}|${n.id}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        const nb = tour360.nodesById.get(nbId);
        if (!nb) continue;
        const p2 = nodeToSvgCoords(nb);
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("class", "fp-edge");
        line.setAttribute("x1", p1.x.toFixed(1));
        line.setAttribute("y1", p1.y.toFixed(1));
        line.setAttribute("x2", p2.x.toFixed(1));
        line.setAttribute("y2", p2.y.toFixed(1));
        edgesGroup.appendChild(line);
      }
    }
    els.fpSvg.appendChild(edgesGroup);

    // 2. Room names, readable once the plan is expanded
    const namesGroup = document.createElementNS(svgNS, "g");
    namesGroup.setAttribute("class", "fp-labels");
    namesGroup.setAttribute("aria-hidden", "true");
    for (const [name, x, y] of fp?.rooms || []) {
      const label = document.createElementNS(svgNS, "text");
      label.setAttribute("x", x);
      label.setAttribute("y", y);
      label.textContent = name;
      namesGroup.appendChild(label);
    }
    els.fpSvg.appendChild(namesGroup);

    // 3. Live FOV cone layer
    fpFovConeEl = document.createElementNS(svgNS, "path");
    fpFovConeEl.setAttribute("class", "fp-fov-cone");
    els.fpSvg.appendChild(fpFovConeEl);

    // 4. Interactive clickable node circles across Villa, Veranda, Solarium & Pool
    const nodesGroup = document.createElementNS(svgNS, "g");
    for (const n of tour360.nodes) {
      const { x, y } = nodeToSvgCoords(n);
      const isReady = tour360.isNodeRendered(n.id);
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", `fp-node cat-${n.category || "giorno"}${isReady ? "" : " is-pending"}`);
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      g.setAttribute("aria-label", isReady ? `Vai a ${n.title || n.label}` : `${n.label} (in attesa render 6K Colab L4)`);
      g.dataset.nodeId = n.id;

      const title = document.createElementNS(svgNS, "title");
      title.textContent = n.title ? `${n.title} · ${n.detail}` : n.label;
      g.appendChild(title);

      const halo = document.createElementNS(svgNS, "circle");
      halo.setAttribute("class", "fp-node-halo");
      halo.setAttribute("cx", x.toFixed(1));
      halo.setAttribute("cy", y.toFixed(1));
      halo.setAttribute("r", "18");
      g.appendChild(halo);

      const hit = document.createElementNS(svgNS, "circle");
      hit.setAttribute("class", "fp-node-hit");
      hit.setAttribute("cx", x.toFixed(1));
      hit.setAttribute("cy", y.toFixed(1));
      hit.setAttribute("r", "20");
      g.appendChild(hit);

      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("class", "fp-node-dot");
      dot.setAttribute("cx", x.toFixed(1));
      dot.setAttribute("cy", y.toFixed(1));
      dot.setAttribute("r", isReady ? "10" : "7.5");
      g.appendChild(dot);

      const entry = { node: n, g, x, y, isReady };
      g.addEventListener("focus", () => setFloorplanHover(entry));
      g.addEventListener("blur", () => {
        if (fpHoveredId === n.id) setFloorplanHover(null);
      });
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activateFloorplanNode(entry);
        }
      });

      nodesGroup.appendChild(g);
      fpNodeEls.set(n.id, g);
      fpNodesGeom.push(entry);
    }
    els.fpSvg.appendChild(nodesGroup);

    const readyCount = tour360.renderedFilter ? tour360.renderedFilter.size : tour360.nodes.length;
    els.fpStatusText.textContent =
      readyCount < tour360.nodes.length
        ? `${readyCount}/${tour360.nodes.length} anteprima`
        : `${tour360.nodes.length} viste`;
    syncFloorplanActiveNode(tour360.active ? tour360.currentNode : null);
  }

  function syncHybridChrome(mode) {
    activeViewMode = mode;
    nav.walkSurface = dollhouse.walkMode ? dollhouse.surface : null;
    if (!dollhouse.walkMode) projection.stop();
    document.body.dataset.view = mode;
    const isExt = mode === "exterior";
    const isDh = mode === "dollhouse";
    const is360 = mode === "360";

    els.btnViewExterior.setAttribute("aria-pressed", String(isExt));
    els.btnViewDollhouse?.setAttribute("aria-pressed", String(isDh));
    els.btnViewInterior360.setAttribute("aria-pressed", String(is360));
    els.navModeGroup.hidden = !isExt;
    els.sepNavMode.hidden = !isExt;
    els.btnFpExitExt.hidden = !is360;
    if (!dollhouse.walkMode && !is360 && engine.camera.fov !== 50) {
      engine.camera.fov = 50;
      engine.camera.updateProjectionMatrix();
    }
    if (els.dollhouseBar) els.dollhouseBar.hidden = !isDh || cinema.active || splitCompareActive;
    if (els.presetsDock) els.presetsDock.hidden = !isExt || cinema.active || splitCompareActive;
    roomNav.show(is360 && !cinema.active && !splitCompareActive);

    if (is360) {
      els.liveStatus.classList.remove("is-visible");
      els.touchJoysticks.hidden = true;
      els.portalEnterPill.hidden = true;
    } else if (isDh) {
      els.touchJoysticks.hidden = !(nav.mode === "fly" && isTouch);
      els.portalEnterPill.hidden = true;
      els.tour360Tooltip.hidden = true;
      els.subtitle.textContent = dollhouse.walkMode ? "Passeggiata 3D" : "Spaccato della villa";
      syncFloorplanActiveNode(null);
      els.roomPhotoCard.hidden = true;
      els.roomPhotoPill.hidden = true;
    } else {
      els.touchJoysticks.hidden = !(nav.mode === "fly" && isTouch);
      els.subtitle.textContent = exteriorSubtitle;
      els.tour360Tooltip.hidden = true;
      syncFloorplanActiveNode(null);
    }
  }

  const tour360 = new VillaTour360Engine(engine.scene, engine.camera, engine.renderer.domElement, {
    onDirty: () => engine.requestRender(),
    onStatus: (msg) => showToast(msg),
    onHover: (info) => {
      if (!info || !info.label) {
        els.tour360Tooltip.hidden = true;
        return;
      }
      els.tour360Tooltip.textContent = info.isExit ? info.label : `Vai a · ${info.label}`;
      els.tour360Tooltip.classList.toggle("is-exit", Boolean(info.isExit));
      els.tour360Tooltip.hidden = false;
      const margin = els.tour360Tooltip.offsetWidth * .5 + 10;
      els.tour360Tooltip.style.left = Math.round(THREE.MathUtils.clamp(info.x, margin, innerWidth - margin)) + "px";
      els.tour360Tooltip.style.top = Math.round(Math.max(info.y, 100)) + "px";
    },
    onNodeChange: (node) => {
      els.subtitle.textContent = "Interni · 360°";
      syncFloorplanActiveNode(node);
      const room = tour360.rooms.find(r => r.points.includes(node));
      activePresetId = node.linkedPresetId || room?.points.find(p => p.linkedPresetId)?.linkedPresetId || null;
      activeRoomPhotoId = roomPhoto(node)?.id || null;
      roomPhotoExpanded = false;
      els.roomPhotoCard.hidden = els.roomPhotoPill.hidden = true;
      roomNav.update(node);
    },
    onExitToExterior: (exitPresetId) => {
      const targetPreset =
        activePresets.find((p) => p.id === exitPresetId) ||
        activePresets.find((p) => p.category === "esterni");
      exitInterior360({ flyToPreset: targetPreset });
      showToast("Uscito all'Esterno 3D");
    },
  });

  function roomPhoto(node) {
    // Archived stills show the rooms before the corrections to the DWG plan.
    const photo = photosById.get(node.id === "PR01_Pranzo_Est" ? "11_Interno_Soggiorno_Lino" : node.photoId);
    return photo?.archive ? null : photo;
  }
  const projection = createWalkProjection(tour360);
  const roomNav = setupRoomNav(tour360, {
    go: enterInterior360,
    photoFor: roomPhoto,
    openPhoto: photoId => openPhotoDialog({ photoId, mode: "single" }),
    closeMap: () => setFloorplanOpen(false),
  });

  async function enterInterior360(nodeId, opts = {}) {
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    if (!tour360.nodes.length) {
      showToast("Manifest tour 360° non disponibile");
      return false;
    }
    const desired =
      tour360.nodesById.get(nodeId) ||
      tour360.getFirstRenderedNode();
    if (!desired) return false;

    const request = ++viewRequest;
    clearTimeout(roomFlight);
    // Keep the last complete scene visible until the next panorama can be drawn.
    const { intTint, outside } = atmosphere.getLightingState();
    tour360.setMoodTint(intTint, outside);
    tour360.setTimeOfDay(atmosphere.targetTimeOfDay);
    const ok = await tour360.enter(desired.id, opts);
    if (!ok || request !== viewRequest) return false;
    if (dollhouse.active) dollhouse.exit();
    engine.scene.background = null;
    atmosphere.setExteriorVisible(false);
    nav.setEnabled(false);
    engine.setSplatVisible(false, { mode: "360", showHorizon: false });
    syncHybridChrome("360");
    engine.requestRender();
    return true;
  }

  function enterExteriorMode({ flyToPreset = null, instant = false } = {}) {
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    ++viewRequest;
    clearTimeout(roomFlight);
    tour360.exit();
    if (dollhouse.active) {
      dollhouse.exit();
    }
    engine.scene.background = null;
    atmosphere.setExteriorVisible(true);
    engine.setSplatVisible(true, { mode: "3dgs", showHorizon: true });
    nav.setEnabled(true);
    syncHybridChrome("exterior");
    if (activeCategory !== "tutti" && activeCategory !== "esterni") setCategoryFilter("esterni");
    setFloorplanOpen(false);
    if (flyToPreset) {
      activePresetId = flyToPreset.id;
      if (instant) {
        nav.setCameraPose(flyToPreset.position, flyToPreset.target);
      } else {
        nav.flyTo(flyToPreset.position, flyToPreset.target, 850);
      }
      els.presetsStrip.querySelectorAll(".preset-chip").forEach((c) => {
        const isMatch = c.dataset.presetId === flyToPreset.id;
        c.setAttribute("aria-pressed", String(isMatch));
        if (isMatch) c.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      if (!cinema.active) {
        updateActivePhotoCTA(null, { autoExpand: !instant });
      }
    } else if (!cinema.active) {
      updateActivePhotoCTA(null, { autoExpand: false });
    }
    engine.requestRender();
  }

  function exitInterior360(opts = {}) {
    enterExteriorMode(opts);
  }

  async function enterDollhouseMode({ walk = false, keepPose = false } = {}) {
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    const request = ++viewRequest;
    clearTimeout(roomFlight);
    tour360.cancelPending();
    setFloorplanOpen(false);
    const origin = tour360.active ? tour360.currentNode : null;
    const direction = origin ? tour360.getLookDirection() : engine.camera.getWorldDirection(new THREE.Vector3());
    if (walk && !dollhouse.walkModel) showToast("Carico gli interni per la passeggiata…");
    try {
      await dollhouse.ensureLoaded();
      if (request !== viewRequest) return false;
      if (walk) await dollhouse.ensureWalk();
      if (request !== viewRequest) return false;
      tour360.exit();
      dollhouse.enter({ walk });
    } catch (err) {
      if (request !== viewRequest) return false;
      console.error("[VillaViewer] Dollhouse load failed:", err);
      showToast("Impossibile caricare il modello. Riprova tra poco.");
      return false;
    }
    atmosphere.setExteriorVisible(false);
    engine.setSplatVisible(false, { mode: walk ? "walk" : "dollhouse", showHorizon: walk });

    dollhouse.setTimeOfDay(atmosphere.timeOfDay);
    nav.setEnabled(true);
    if (walk) {
      nav.setMode("fly");
      if (origin) {
        const pos = new THREE.Vector3(...origin.posThree);
        dollhouse.surface.place(pos);
        nav.setCameraPose(pos.toArray(), pos.addScaledVector(direction, 2).toArray());
      } else if (!keepPose) {
        const pos = new THREE.Vector3(1.15, 1.13, 1.45);
        dollhouse.surface.place(pos);
        nav.setCameraPose(pos.toArray(), [1.90, .60, -2.35]);
      }
      engine.camera.fov = engine.camera.aspect < .85 ? 78 : 61;
      engine.camera.updateProjectionMatrix();
      showToast(isTouch ? "Trascina per guardarti intorno" : "Muoviti con WASD o le frecce");
    } else {
      nav.setMode("orbit");
      if (!keepPose) {
        engine.camera.fov = 50;
        engine.camera.updateProjectionMatrix();
        const pose = dollhouse.heroPose();
        nav.setCameraPose(pose.position, pose.target);
      }
    }
    els.btnDhCutaway?.setAttribute("aria-pressed", String(!walk));
    els.btnDhWalk?.setAttribute("aria-pressed", String(walk));
    syncHybridChrome("dollhouse");
    dollhouse.updateLabels(els.viewport.clientWidth, els.viewport.clientHeight);
    engine.requestRender();
    return true;
  }

  // v2.0 Guided Architectural Cinema Engine (Exterior 3DGS -> Golden Hour -> Dollhouse -> 360° -> Night Pool)
  const cinema = new VillaCinemaEngine({
    onSwitchMode: async (ch) => {
      if (ch.mode === "exterior") {
        enterExteriorMode({ instant: true });
      } else if (ch.mode === "dollhouse") {
        if (!await enterDollhouseMode({ walk: false, keepPose: true })) return false;
      } else if (ch.mode === "360" && ch.nodeId) {
        if (!await enterInterior360(ch.nodeId, { yawDeg: ch.yawStartDeg, instant: true })) return false;
        setFloorplanOpen(false);
        els.roomPhotoCard.hidden = true;
        els.roomPhotoPill.hidden = true;
      }
    },
    onPose: (pos, target) => {
      nav.setCameraPose(pos, target);
      engine.requestRender();
    },
    on360Look: (yawDeg, pitchDeg) => {
      tour360.setLookDeg(yawDeg, pitchDeg);
    },
    onTimeOfDay: (tod) => {
      atmosphere.setTimeOfDay(tod, { instant: true });
      syncAtmosphereUI(tod);
      applyAtmosphereToAllModes(tod);
    },
    onChapterChange: (ch, idx, total, paused) => {
      if (els.cinemaKicker) els.cinemaKicker.textContent = `${ch.kicker} (${idx + 1}/${total})`;
      if (els.cinemaTitle) els.cinemaTitle.textContent = ch.title;
      if (els.cinemaCaption) els.cinemaCaption.textContent = ch.caption;
      if (els.cinemaPlayLabel) els.cinemaPlayLabel.textContent = paused ? "Riprendi" : "Pausa";
      els.btnCinemaPlay?.setAttribute("aria-pressed", String(paused));
    },
    onProgress: (_u, totalProgress) => {
      if (els.cinemaProgressFill) {
        els.cinemaProgressFill.style.width = `${(totalProgress * 100).toFixed(1)}%`;
      }
    },
    onStop: (silent) => {
      ++viewRequest;
      if (tour360.pendingId) tour360.cancelPending();
      els.cinemaHud.hidden = true;
      els.btnTour.setAttribute("aria-pressed", "false");
      syncHybridChrome(activeViewMode);
      if (activeViewMode !== "dollhouse") {
        updateActivePhotoCTA(null, { autoExpand: false });
      }
      if (!silent) showToast("Modalità Cinema terminata");
    },
  });

  async function toggleCinema() {
    if (cinema.active) {
      cinema.stop();
      return;
    }
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    setFloorplanOpen(false);
    setRoomPhotoCardExpanded(false);
    els.roomPhotoPill.hidden = true;
    els.btnTour.setAttribute("aria-pressed", "true");
    els.cinemaHud.hidden = false;
    roomNav.show(false);
    if (els.presetsDock) els.presetsDock.hidden = true;
    if (els.dollhouseBar) els.dollhouseBar.hidden = true;
    await cinema.start(0);
  }

  // Render & toggle contextual "Scheda Foto 8K" (auto-opens when exploring a room/zone)
  function setRoomPhotoCardExpanded(expanded, { animate = false } = {}) {
    roomPhotoExpanded = Boolean(expanded) && Boolean(activeRoomPhotoId);
    if (!activeRoomPhotoId || activeViewMode === "dollhouse" || cinema.active || splitCompareActive) {
      els.roomPhotoCard.hidden = true;
      els.roomPhotoPill.hidden = true;
      return;
    }
    els.roomPhotoCard.hidden = !roomPhotoExpanded;
    els.roomPhotoPill.hidden = roomPhotoExpanded;
    if (roomPhotoExpanded && animate) {
      els.roomPhotoCard.classList.remove("is-entering");
      void els.roomPhotoCard.offsetWidth;
      els.roomPhotoCard.classList.add("is-entering");
    }
  }

  function renderRoomPhotoCardContents(photoId, customTitle = null) {
    const p = photoId ? photosById.get(photoId) : null;
    if (!p) {
      activeRoomPhotoId = null;
      els.roomPhotoCard.hidden = true;
      els.roomPhotoPill.hidden = true;
      return;
    }
    activeRoomPhotoId = p.id;
    const displayTitle = customTitle || p.label;
    const groupTag = photoGroup(p).toUpperCase();
    const resStr = Array.isArray(p.sourceResolution) ? `${p.sourceResolution[0]}×${p.sourceResolution[1]}` : "7680×4320";

    els.rpcImg.src = p.thumbUrl;
    els.rpcImg.alt = `${displayTitle} — Anteprima render 8K Cycles`;
    els.rpcKicker.textContent = `${groupTag} · ${resStr}`;
    els.rpcTitle.textContent = displayTitle;
    els.rppThumb.src = p.thumbUrl;
    els.rppLabel.textContent = displayTitle;
    els.btnRpcPreview.setAttribute("aria-label", `Apri foto 8K di ${displayTitle}`);
    els.btnRpcOpen.setAttribute("aria-label", `Vedi foto 8K di ${displayTitle}`);

    // Populate related multi-shot tabs when the room/zone has 2+ linked 8K photos
    const set = getPhotoSetForId(p.id);
    const validShots = (set?.shots || []).filter((s) => photosById.has(s.id));
    els.rpcShots.replaceChildren();
    if (validShots.length > 1) {
      validShots.forEach((s) => {
        const sp = photosById.get(s.id);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "rpc-shot-chip";
        btn.textContent = s.short || sp.label;
        btn.setAttribute("aria-pressed", String(s.id === p.id));
        btn.addEventListener("click", () => {
          renderRoomPhotoCardContents(s.id, sp.label);
        });
        els.rpcShots.appendChild(btn);
      });
      els.rpcShots.hidden = false;
    } else {
      els.rpcShots.hidden = true;
    }
  }

  function updateActivePhotoCTA(nodeOverride = null, { autoExpand = false, forceExpand = false } = {}) {
    if (tour360.active && !forceExpand) {
      roomNav.update(tour360.currentNode);
      activeRoomPhotoId = roomPhoto(tour360.currentNode)?.id || null;
      return;
    }
    const preset = activePresets.find((p) => p.id === activePresetId);
    const photoKey = nodeOverride?.photoId || (tour360.active ? tour360.currentNode?.photoId : null) || preset?.photoId;
    const linked = photoKey ? photosById.get(photoKey) : null;
    if (!linked) {
      activeRoomPhotoId = null;
      els.roomPhotoCard.hidden = true;
      els.roomPhotoPill.hidden = true;
      return;
    }

    const roomChanged = linked.id !== lastRoomPhotoKey;
    lastRoomPhotoKey = linked.id;

    // Prefer clean curated photo title (family room names, etc.)
    const rawLabel = nodeOverride?.label || (tour360.active ? tour360.currentNode?.label : null) || preset?.label;
    const cleanTitle = linked.label || rawLabel;
    renderRoomPhotoCardContents(linked.id, cleanTitle);

    // Auto-open the spotlight card whenever entering a new room/zone (respects dismiss while staying in same room)
    const isMobileExpandedFp = window.innerWidth <= 720 && !els.floorplanPanel.hidden && els.floorplanPanel.classList.contains("is-expanded");
    if (forceExpand || (autoExpand && roomChanged && !isMobileExpandedFp)) {
      setRoomPhotoCardExpanded(true, { animate: true });
    } else {
      setRoomPhotoCardExpanded(roomPhotoExpanded && !isMobileExpandedFp, { animate: false });
    }
  }

  async function selectPreset(preset, { fly = true, durationMs = 950 } = {}) {
    if (!preset) return;
    if (cinema.active) cinema.stop({ silent: true });
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    els.btnTour.setAttribute("aria-pressed", "false");

    // Interior & Portal presets seamlessly activate Matterport 360° Cycles mode!
    if (preset.category !== "esterni" && tour360.nodes.length > 0) {
      const node = tour360.findNodeForPreset(preset.id);
      if (node && tour360.isNodeRendered(node.id)) {
        await enterInterior360(node.id);
        return;
      } else if (node) {
        // Node not yet rendered in local preview -> highlight Foto 8K Cycles & explain cleanly
        els.presetsStrip.querySelectorAll(".preset-chip").forEach((c) => {
          c.setAttribute("aria-pressed", String(c.dataset.presetId === preset.id));
        });
        updateActivePhotoCTA({ photoId: preset.photoId || node.photoId, label: preset.label }, { forceExpand: true });
        showToast(`Panorama 6K "${preset.label}" pronto dopo Colab L4 · apri Foto 8K o esplora Soggiorno/Pranzo/Salone C4`);
        return;
      }
    }

    activePresetId = preset.id;
    ++viewRequest;
    if (tour360.pendingId) tour360.cancelPending();
    // Exterior preset
    if (tour360.active || dollhouse.active) {
      enterExteriorMode({ flyToPreset: preset, instant: !fly });
      if (fly) showToast(`Esterno 3D: ${preset.label}`);
      return;
    }

    nav.setAutoTour(false);
    if (fly) {
      nav.flyTo(preset.position, preset.target, durationMs);
    } else {
      nav.setCameraPose(preset.position, preset.target);
    }
    els.presetsStrip.querySelectorAll(".preset-chip").forEach((c) => {
      const isMatch = c.dataset.presetId === preset.id;
      c.setAttribute("aria-pressed", String(isMatch));
      if (isMatch) {
        c.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
    updateActivePhotoCTA(null, { autoExpand: fly });
    if (fly) {
      showToast(`Vista: ${preset.label}`);
    }
  }

  function selectPresetById(id, opts) {
    const preset = activePresets.find((p) => p.id === id);
    if (!preset) return false;
    // Switch category tab if preset is not visible in current filter
    if (activeCategory !== "tutti" && preset.category !== activeCategory) {
      setCategoryFilter(preset.category);
    }
    selectPreset(preset, opts);
    return true;
  }

  // Render category tabs above bottom presets strip
  function renderCategoryTabs() {
    els.categoryTabs.replaceChildren();
    const counts = { tutti: activePresets.length };
    for (const p of activePresets) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }

    const visibleCats = PRESET_CATEGORIES.filter((c) => c.id === "tutti" || (counts[c.id] || 0) > 0);
    visibleCats.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.className = "cat-tab";
      btn.dataset.category = cat.id;
      btn.textContent = `${cat.label} (${counts[cat.id] || 0})`;
      btn.setAttribute("aria-selected", String(cat.id === activeCategory));
      btn.addEventListener("click", () => {
        setCategoryFilter(cat.id);
        btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      els.categoryTabs.appendChild(btn);
    });
    syncCategoryTabs();
  }

  function setCategoryFilter(catId) {
    activeCategory = catId;
    els.categoryTabs.querySelectorAll(".cat-tab").forEach((t) => {
      t.setAttribute("aria-selected", String(t.dataset.category === catId));
    });
    renderPresetButtons();
  }

  // Render filtered presets strip
  function renderPresetButtons() {
    els.presetsStrip.replaceChildren();
    const list =
      activeCategory === "tutti"
        ? activePresets
        : activePresets.filter((p) => p.category === activeCategory);

    list.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-chip";
      btn.dataset.presetId = p.id;
      btn.setAttribute("aria-pressed", String(p.id === activePresetId));

      const dot = document.createElement("span");
      dot.className = `preset-dot ${DOT_CLASS_BY_CAT[p.category] || "is-esterno"}`;
      dot.setAttribute("aria-hidden", "true");

      const lbl = document.createElement("span");
      lbl.textContent = p.label;

      btn.append(dot, lbl);
      btn.addEventListener("click", () => selectPreset(p));
      els.presetsStrip.appendChild(btn);
    });
  }

  // --- 8K CYCLES PHOTO LIGHTBOX & PORTFOLIO LOGIC (Smooth Zoom + Drag Pan) ---
  function clampPhotoPan() {
    if (photoZoom <= 1) {
      panX = 0;
      panY = 0;
      return;
    }
    const stageRect = els.photoStage.getBoundingClientRect();
    const imgW = els.photoImg.offsetWidth || stageRect.width;
    const imgH = els.photoImg.offsetHeight || stageRect.height;
    const maxX = Math.max(0, (imgW * photoZoom - stageRect.width) * 0.5 + 24);
    const maxY = Math.max(0, (imgH * photoZoom - stageRect.height) * 0.5 + 24);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  }

  function applyPhotoTransform() {
    clampPhotoPan();
    const zoomed = photoZoom > 1.01;
    els.photoStage.classList.toggle("is-zoomed", zoomed);
    els.btnPhotoZoom.setAttribute("aria-pressed", String(zoomed));
    if (els.photoZoomLabel) {
      els.photoZoomLabel.textContent = `Zoom ${Number.isInteger(photoZoom) ? photoZoom : photoZoom.toFixed(1)}×`;
    }
    els.photoImg.style.setProperty("--zoom", photoZoom.toFixed(3));
    els.photoImg.style.setProperty("--pan-x", `${panX.toFixed(1)}px`);
    els.photoImg.style.setProperty("--pan-y", `${panY.toFixed(1)}px`);
  }

  function setPhotoZoom(level, anchorClient = null) {
    const prevZoom = photoZoom;
    const nextZoom = Math.max(1, Math.min(3.5, Number(level) || 1));
    if (nextZoom <= 1.02) {
      photoZoom = 1;
      panX = 0;
      panY = 0;
    } else {
      if (anchorClient && prevZoom !== nextZoom) {
        const rect = els.photoStage.getBoundingClientRect();
        const cx = anchorClient.x - (rect.left + rect.width / 2);
        const cy = anchorClient.y - (rect.top + rect.height / 2);
        const ratio = nextZoom / prevZoom;
        panX = cx - (cx - panX) * ratio;
        panY = cy - (cy - panY) * ratio;
      }
      photoZoom = nextZoom;
    }
    applyPhotoTransform();
  }

  function cyclePhotoZoom() {
    if (photoZoom < 1.5) setPhotoZoom(2);
    else if (photoZoom < 2.6) setPhotoZoom(3);
    else setPhotoZoom(1);
  }

  function setDialogMode(mode) {
    const isSingle = mode === "single";
    els.photoSingleView.hidden = !isSingle;
    els.photoGridView.hidden = isSingle;
    els.btnViewSingle.setAttribute("aria-pressed", String(isSingle));
    els.btnViewGrid.setAttribute("aria-pressed", String(!isSingle));
    if (isSingle) {
      renderCurrentPhoto();
    } else {
      setPhotoZoom(1);
    }
  }

  function renderCurrentPhoto() {
    if (!photos.length) return;
    const p = photos[currentPhotoIdx];
    if (!p) return;
    setPhotoZoom(1);

    els.photoImg.src = p.fullUrl;
    els.photoImg.alt = `${p.label} — Render 8K Cycles Villa Trulli`;
    els.photoCounter.textContent = `${String(currentPhotoIdx + 1).padStart(2, "0")} / ${String(photos.length).padStart(2, "0")}`;
    els.photoCatBadge.textContent = photoGroup(p);
    els.photoCaptionTitle.textContent = p.label;

    const resStr = Array.isArray(p.sourceResolution) ? `${p.sourceResolution[0]}×${p.sourceResolution[1]}` : "7680×4320";
    const sppStr = p.samples ? ` · ${p.samples} spp` : "";
    const mbStr = p.sourceSizeMB ? ` · Master ${p.sourceSizeMB} MB` : "";
    els.photoMetaLine.textContent = `${resStr} · ${p.bitDepth || 16}-bit PNG · Cycles OptiX${sppStr}${mbStr}`;

    els.linkPhotoDrive.href = p.driveUrl || "#";
    els.linkPhotoDrive.hidden = !p.driveUrl;
    const linkedPreset = p.presetId ? activePresets.find((pr) => pr.id === p.presetId) : null;
    els.btnPhotoGoto3D.hidden = !linkedPreset;
    const gotoLabel = els.btnPhotoGoto3D.querySelector("span");
    if (gotoLabel && linkedPreset) {
      gotoLabel.textContent = linkedPreset.category === "esterni" ? "Esplora in 3D" : "Esplora Stanza 360°";
    }

    // Sync filmstrip active state
    els.photoFilmstrip.querySelectorAll(".film-thumb").forEach((thumb, idx) => {
      const isCur = idx === currentPhotoIdx;
      thumb.setAttribute("aria-current", isCur ? "true" : "false");
      if (isCur) {
        thumb.scrollIntoView({ block: "nearest", inline: "center" });
      }
    });
  }

  function renderPhotoFilmstrip() {
    els.photoFilmstrip.replaceChildren();
    photos.forEach((p, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "film-thumb";
      btn.setAttribute("aria-label", `${idx + 1}. ${p.label}`);
      btn.setAttribute("aria-current", idx === currentPhotoIdx ? "true" : "false");
      const img = document.createElement("img");
      img.src = p.thumbUrl;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      btn.appendChild(img);
      btn.addEventListener("click", () => {
        currentPhotoIdx = idx;
        renderCurrentPhoto();
      });
      els.photoFilmstrip.appendChild(btn);
    });
  }

  function renderGalleryFilterTabs() {
    els.galleryFilterTabs.replaceChildren();
    const counts = { tutti: photos.length };
    for (const p of photos) {
      counts[p.group] = (counts[p.group] || 0) + 1;
    }
    PHOTO_CATEGORIES.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.className = "cat-tab";
      btn.dataset.category = cat.id;
      btn.textContent = `${cat.label} (${counts[cat.id] || 0})`;
      btn.setAttribute("aria-selected", String(cat.id === activeGalleryCat));
      btn.addEventListener("click", () => {
        activeGalleryCat = cat.id;
        els.galleryFilterTabs.querySelectorAll(".cat-tab").forEach((t) => {
          t.setAttribute("aria-selected", String(t.dataset.category === cat.id));
        });
        renderPhotoGrid();
      });
      els.galleryFilterTabs.appendChild(btn);
    });
    syncGalleryTabs();
  }

  function renderPhotoGrid() {
    els.photoGrid.replaceChildren();
    const filtered =
      activeGalleryCat === "tutti"
        ? photos
        : photos.filter((p) => p.group === activeGalleryCat);

    filtered.forEach((p) => {
      const globalIdx = photos.indexOf(p);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "photo-card";
      card.addEventListener("click", () => {
        currentPhotoIdx = globalIdx;
        setDialogMode("single");
      });

      const media = document.createElement("div");
      media.className = "photo-card-media";
      const img = document.createElement("img");
      img.src = p.thumbUrl;
      img.alt = p.label;
      img.loading = "lazy";
      img.decoding = "async";
      const idxBadge = document.createElement("span");
      idxBadge.className = "photo-card-index";
      idxBadge.textContent = String(p.index).padStart(2, "0");
      media.append(img, idxBadge);

      const body = document.createElement("div");
      body.className = "photo-card-body";
      const cat = document.createElement("span");
      cat.className = "photo-card-cat";
      cat.textContent = photoGroup(p);
      const title = document.createElement("span");
      title.className = "photo-card-title";
      title.textContent = p.label;
      body.append(cat, title);

      card.append(media, body);
      els.photoGrid.appendChild(card);
    });
  }

  function openPhotoDialog({ photoId = null, mode = "single" } = {}) {
    if (!photos.length) {
      showToast("Portfolio fotografico 8K non ancora disponibile");
      return;
    }
    if (photoId) {
      const idx = photos.findIndex((p) => p.id === photoId);
      if (idx >= 0) currentPhotoIdx = idx;
    }
    if (!els.photoDialog.open) {
      els.photoDialog.showModal();
    }
    setDialogMode(mode);
    if (mode === "single") {
      requestAnimationFrame(() => {
        const activeThumb = els.photoFilmstrip.querySelector('.film-thumb[aria-current="true"]');
        activeThumb?.scrollIntoView({ block: "nearest", inline: "center" });
      });
    }
  }

  function stepPhoto(delta) {
    if (!photos.length) return;
    currentPhotoIdx = (currentPhotoIdx + delta + photos.length) % photos.length;
    renderCurrentPhoto();
  }

  els.btnGallery.addEventListener("click", () => {
    const preset = activePresets.find((p) => p.id === activePresetId);
    openPhotoDialog({ photoId: activeRoomPhotoId || preset?.photoId || null, mode: "grid" });
  });

  // Contextual 8K Room Photo Spotlight Card events
  els.btnRpcPreview.addEventListener("click", () => {
    openPhotoDialog({ photoId: activeRoomPhotoId, mode: "single" });
  });
  els.btnRpcOpen.addEventListener("click", () => {
    openPhotoDialog({ photoId: activeRoomPhotoId, mode: "single" });
  });
  els.btnRpcAll.addEventListener("click", () => {
    openPhotoDialog({ photoId: activeRoomPhotoId, mode: "grid" });
  });
  els.btnRpcClose.addEventListener("click", () => {
    setRoomPhotoCardExpanded(false);
  });
  els.roomPhotoPill.addEventListener("click", () => {
    setRoomPhotoCardExpanded(true, { animate: true });
  });

  els.btnPhotoClose.addEventListener("click", () => closeTopLayerDialog(els.photoDialog));
  els.btnViewSingle.addEventListener("click", () => setDialogMode("single"));
  els.btnViewGrid.addEventListener("click", () => setDialogMode("grid"));
  els.btnPhotoPrev.addEventListener("click", () => stepPhoto(-1));
  els.btnPhotoNext.addEventListener("click", () => stepPhoto(1));
  els.btnPhotoZoom.addEventListener("click", () => cyclePhotoZoom());

  // Interactive smooth pan & click-to-zoom on 8K photo stage
  let stageDragId = null;
  let stageStartX = 0;
  let stageStartY = 0;
  let stageOrigPanX = 0;
  let stageOrigPanY = 0;
  let stageMoved = false;

  els.photoImg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    stageDragId = e.pointerId;
    stageStartX = e.clientX;
    stageStartY = e.clientY;
    stageOrigPanX = panX;
    stageOrigPanY = panY;
    stageMoved = false;
    if (photoZoom > 1.01) {
      els.photoImg.classList.add("is-panning");
      els.photoImg.setPointerCapture?.(e.pointerId);
    }
  });

  els.photoImg.addEventListener("pointermove", (e) => {
    if (e.pointerId !== stageDragId || photoZoom <= 1.01) return;
    const dx = e.clientX - stageStartX;
    const dy = e.clientY - stageStartY;
    if (Math.hypot(dx, dy) > 5) stageMoved = true;
    panX = stageOrigPanX + dx;
    panY = stageOrigPanY + dy;
    applyPhotoTransform();
  });

  const endStageDrag = (e) => {
    if (e.pointerId !== stageDragId) return;
    const wasClick = !stageMoved;
    stageDragId = null;
    els.photoImg.classList.remove("is-panning");
    if (wasClick && e.type === "pointerup") {
      setPhotoZoom(photoZoom > 1.01 ? 1 : 2.2, { x: e.clientX, y: e.clientY });
    }
  };
  els.photoImg.addEventListener("pointerup", endStageDrag);
  els.photoImg.addEventListener("pointercancel", endStageDrag);

  els.photoStage.addEventListener(
    "wheel",
    (e) => {
      if (!els.photoDialog.open || els.photoSingleView.hidden) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setPhotoZoom(photoZoom * factor, { x: e.clientX, y: e.clientY });
    },
    { passive: false },
  );

  els.btnPhotoGoto3D.addEventListener("click", () => {
    const p = photos[currentPhotoIdx];
    closeTopLayerDialog(els.photoDialog);
    if (p?.presetId) {
      selectPresetById(p.presetId, { fly: true, durationMs: 950 });
    }
  });

  els.photoDialog.addEventListener("cancel", (e) => {
    if (!supportsTopLayerExit()) {
      e.preventDefault();
      closeTopLayerDialog(els.photoDialog);
    }
  });

  els.photoDialog.addEventListener("close", () => {
    els.photoDialog.returnValue = "";
    setPhotoZoom(1);
  });

  // Wire primary Hybrid Mode & v2.0 UI controls
  els.btnViewExterior.addEventListener("click", () => {
    if (cinema.active) cinema.stop({ silent: true });
    if (activeViewMode !== "exterior" || tour360.pendingId) {
      const extPreset =
        activePresets.find((p) => p.id === activePresetId && p.category === "esterni") ||
        activePresets.find((p) => p.category === "esterni") ||
        activePresets[0];
      enterExteriorMode({ flyToPreset: extPreset });
    } else {
      ++viewRequest;
      tour360.exit();
    }
  });

  els.btnViewDollhouse?.addEventListener("click", async () => {
    if (cinema.active) cinema.stop({ silent: true });
    if (tour360.pendingId) tour360.cancelPending();
    if (!dollhouse.active) {
      const ok = await enterDollhouseMode({ walk: false });
      if (ok) showToast("Dollhouse 3D · clicca una stanza per tuffarti nel 360°");
    }
  });

  els.btnViewInterior360.addEventListener("click", () => {
    if (cinema.active) cinema.stop({ silent: true });
    if (tour360.active) {
      ++viewRequest;
      roomNav.browse();
    } else {
      const startNode = (dollhouse.walkMode && tour360.findNearestNode(engine.camera.position))
        || tour360.getFirstRenderedNode();
      if (startNode) {
        enterInterior360(startNode.id);
      } else {
        showToast("Tour 360° non disponibile");
      }
    }
  });

  // Dollhouse 3D sub-controls (Cutaway Orbit vs Free 3D Walk inside villa vs Dive into nearest 360°)
  els.btnDhCutaway?.addEventListener("click", () => {
    if (dollhouse.active) enterDollhouseMode();
  });

  els.btnDhWalk?.addEventListener("click", () => {
    if (dollhouse.active && !dollhouse.walkMode) enterDollhouseMode({ walk: true });
  });
  document.getElementById("room-walk").addEventListener("click", () => {
    if (tour360.active) enterDollhouseMode({ walk: true });
  });

  els.btnDhEnter360?.addEventListener("click", () => {
    if (!tour360.nodes.length) return;
    const refPos = dollhouse.walkMode ? engine.camera.position : nav.orbit.target;
    const bestNode = tour360.findNearestNode(refPos) || tour360.getFirstRenderedNode();
    if (bestNode) enterInterior360(bestNode.id, { preserveOrientation: dollhouse.walkMode });
  });

  // Atmosphere controls (Giorno / Tramonto / Ora blu / Notte + WebGPU water/fireflies + Split Compare)
  els.atmospherePopover?.querySelectorAll(".atmo-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (cinema.active) cinema.stop({ silent: true });
      setTimeOfDay(Number(chip.dataset.tod), { instant: false, announce: true });
    });
  });

  els.rangeTimeOfDay?.addEventListener("input", () => {
    if (cinema.active) cinema.stop({ silent: true });
    const t = Number(els.rangeTimeOfDay.value) / 100;
    setTimeOfDay(t, { instant: true, announce: false });
  });

  els.chkLiveFx?.addEventListener("change", () => {
    atmosphere.setLiveMotion(els.chkLiveFx.checked);
    engine.requestRender();
    showToast(
      els.chkLiveFx.checked
        ? "Acqua Piscina WebGPU e Brezza Ulivi attive"
        : "Animazioni acqua e brezza in pausa",
    );
  });

  els.btnSplitCompare?.addEventListener("click", () => {
    setSplitCompare(!splitCompareActive);
  });

  els.splitRange?.addEventListener("input", () => {
    const val = Number(els.splitRange.value);
    els.splitCompare.style.setProperty("--split", `${val}%`);
    els.splitRange.setAttribute("aria-valuetext", `${val}% Giorno, ${100 - val}% Notte`);
  });

  els.btnSplitClose?.addEventListener("click", () => {
    setSplitCompare(false);
  });

  // Cinema Guided Tour controls
  els.btnTour.addEventListener("click", () => {
    void toggleCinema();
  });
  els.btnCinemaPrev?.addEventListener("click", () => void cinema.stepChapter(-1));
  els.btnCinemaNext?.addEventListener("click", () => void cinema.stepChapter(1));
  els.btnCinemaPlay?.addEventListener("click", () => cinema.togglePause());
  els.btnCinemaExit?.addEventListener("click", () => cinema.stop());

  // Gently pause Cinema when user directly interacts with the 3D canvas
  engine.renderer.domElement.addEventListener("pointerdown", () => {
    if (cinema.active && !cinema.paused) {
      cinema.setPaused(true);
      showToast("Cinema in pausa · esplora liberamente o premi Riprendi");
    }
  });

  els.btnFloorplan.addEventListener("click", () => {
    setFloorplanOpen(els.floorplanPanel.hidden);
  });

  els.btnFpClose.addEventListener("click", () => setFloorplanOpen(false));
  els.btnFpExpand.addEventListener("click", () => {
    const next = !els.floorplanPanel.classList.contains("is-expanded");
    els.floorplanPanel.classList.toggle("is-expanded", next);
    els.btnFpExpand.setAttribute("aria-pressed", String(next));
    centerFloorplan();
    if (next && window.innerWidth <= 720) {
      setRoomPhotoCardExpanded(false);
    }
  });
  els.btnFpExitExt.addEventListener("click", () => {
    const extPreset = activePresets.find((p) => p.category === "esterni") || activePresets[0];
    enterExteriorMode({ flyToPreset: extPreset });
  });

  els.portalEnterPill.addEventListener("click", () => {
    if (nearestPortalTarget) {
      enterInterior360(nearestPortalTarget.nodeId, { preserveOrientation: true });
    }
  });

  els.btnOrbit.addEventListener("click", () => {
    if (dollhouse.active) els.btnDhCutaway?.click();
    else nav.setMode("orbit");
  });
  els.btnFly.addEventListener("click", () => {
    // On mobile where btnOrbit is hidden, tapping Volo toggles between Fly and Orbit cleanly
    if (dollhouse.active) {
      (dollhouse.walkMode ? els.btnDhCutaway : els.btnDhWalk)?.click();
    } else if (window.innerWidth <= 720 && nav.mode === "fly") {
      nav.setMode("orbit");
    } else {
      nav.setMode("fly");
    }
  });

  els.btnReset.addEventListener("click", () => {
    if (cinema.active) cinema.stop({ silent: true });
    if (splitCompareActive) setSplitCompare(false, { restoreTime: false });
    if (tour360.active) {
      enterInterior360(tour360.currentNode.id);
      return;
    }
    const hero = activePresets.find((p) => p.category === "esterni") || activePresets[0];
    if (hero) {
      setCategoryFilter("tutti");
      selectPreset(hero, { fly: true, durationMs: 850 });
      showToast("Vista iniziale ripristinata");
    }
  });

  els.btnFullscreen.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast("Schermo intero non supportato dal browser");
    }
  });
  document.addEventListener("fullscreenchange", () => {
    els.btnFullscreen.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
    engine.resize();
  });

  els.selectQuality.addEventListener("change", () => {
    engine.setQuality(els.selectQuality.value);
    showToast(`Qualità: ${els.selectQuality.selectedOptions[0].textContent}`);
  });

  els.rangeFlySpeed.addEventListener("input", () => {
    nav.flySpeed = Number(els.rangeFlySpeed.value);
    els.flySpeedVal.textContent = `${nav.flySpeed.toFixed(1)} m/s`;
  });

  els.rangeInteriorBright?.addEventListener("input", () => {
    const val = Number(els.rangeInteriorBright.value);
    tour360.setBrightness(val);
    if (els.interiorBrightVal) {
      els.interiorBrightVal.textContent = `${Math.round(val * 100)}%`;
    }
  });

  els.chkHalfFloat.addEventListener("change", () => {
    engine.setHalfFloat(els.chkHalfFloat.checked);
  });

  els.chkStats.addEventListener("change", () => {
    els.statsPill.hidden = !els.chkStats.checked;
  });

  // Keyboard shortcuts (paused when <dialog> is open; Left/Right navigate lightbox photos)
  window.addEventListener("keydown", (e) => {
    if (els.photoDialog.open) {
      if (!els.photoSingleView.hidden) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          stepPhoto(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          stepPhoto(1);
        }
      }
      return;
    }
    if (e.target.closest("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (roomNav.handleKey(e)) return;
    if (e.key === "Escape" && !els.floorplanPanel.hidden) {
      setFloorplanOpen(false);
      els.btnFloorplan.focus();
      return;
    }
    if (nav.enabled && nav.mode === "fly" && ["d", "c"].includes(e.key.toLowerCase())) return;
    if (e.key === "d" || e.key === "D") {
      if (dollhouse.active) els.btnViewExterior.click();
      else els.btnViewDollhouse?.click();
      return;
    }
    if (e.key === "l" || e.key === "L") {
      try {
        els.atmospherePopover?.togglePopover?.();
      } catch {}
      return;
    }
    if (e.key === "g" || e.key === "G") {
      void toggleCinema();
      return;
    }
    if (e.key === "c" || e.key === "C") {
      void setSplitCompare(!splitCompareActive);
      return;
    }
    if (e.key === "m" || e.key === "M") {
      setFloorplanOpen(els.floorplanPanel.hidden);
      return;
    }
    if (e.key === "i" || e.key === "I") {
      if (tour360.active) {
        els.btnViewExterior.click();
      } else {
        els.btnViewInterior360.click();
      }
      return;
    }
    if (e.key === "Escape") {
      if (cinema.active) {
        cinema.stop();
        return;
      }
      if (splitCompareActive) {
        setSplitCompare(false);
        return;
      }
      if (tour360.active || dollhouse.active) {
        els.btnViewExterior.click();
        return;
      }
    }
    if (tour360.active) {
      const now = performance.now();
      if ((e.key === "w" || e.key === "W" || e.key === "ArrowUp") && now - lastWalkKeyMs > 420) {
        e.preventDefault();
        lastWalkKeyMs = now;
        tour360.stepAlongView(1);
        return;
      }
      if ((e.key === "s" || e.key === "S" || e.key === "ArrowDown") && now - lastWalkKeyMs > 420) {
        e.preventDefault();
        lastWalkKeyMs = now;
        tour360.stepAlongView(-1);
        return;
      }
    }
    if (e.key >= "1" && e.key <= "9" && !tour360.active) {
      const idx = Number(e.key) - 1;
      const chip = els.presetsStrip.children[idx];
      if (chip) chip.click();
    } else if ((e.key === "v" || e.key === "V") && !tour360.active) {
      if (dollhouse.active) (dollhouse.walkMode ? els.btnDhCutaway : els.btnDhWalk)?.click();
      else nav.setMode(nav.mode === "orbit" ? "fly" : "orbit");
    } else if (e.key === "r" || e.key === "R") {
      els.btnReset.click();
    } else if (e.key === "p" || e.key === "P") {
      const photoId = activeRoomPhotoId || activePresets.find((p) => p.id === activePresetId)?.photoId || null;
      openPhotoDialog({ photoId, mode: "single" });
    }
  });

  // Load arbitrary local .ply / .spz / .sog / .rad file (file picker + drag & drop)
  async function openLocalFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const primary =
      files.find((f) => /\.(spz|sog|rad|ply)$/i.test(f.name)) || files[0];
    els.loadingOverlay.classList.remove("is-hidden");
    try {
      const upAxis = primary.name.toLowerCase().endsWith(".spz") ? "y-up" : "z-up";
      const res = await engine.loadSource({
        file: primary,
        fileName: primary.name,
        upAxis,
      });
      els.subtitle.textContent = `${primary.name} · ${formatSplats(res.numSplats)}`;
      if (!res.bounds.isEmpty()) {
        const center = res.bounds.getCenter(new THREE.Vector3());
        const size = res.bounds.getSize(new THREE.Vector3());
        const radius = Math.max(size.length() * 0.5, 2.0);
        const pos = center.clone().add(new THREE.Vector3(radius * 0.9, radius * 0.45, radius * 0.9));
        nav.setCameraPose([pos.x, pos.y, pos.z], [center.x, center.y, center.z]);
      }
      showToast(`Aperto ${primary.name}`);
    } catch (err) {
      els.loadingMessage.textContent = `Errore caricamento: ${err.message || err}`;
      showToast(`Errore: ${err.message || err}`);
    }
  }

  els.inputLocalFile.addEventListener("change", () => openLocalFiles(els.inputLocalFile.files));

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropOverlay.hidden = false;
  });
  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null) els.dropOverlay.hidden = true;
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropOverlay.hidden = true;
    openLocalFiles(e.dataTransfer?.files);
  });

  // Resize handling
  window.addEventListener("resize", () => {
    engine.resize();
    tour360.resize();
    if (dollhouse.walkMode) {
      engine.camera.fov = engine.camera.aspect < .85 ? 78 : 61;
      engine.camera.updateProjectionMatrix();
    }
    updateFloorplanLiveFov();
  });

  // Proximity portals in Exterior 3DGS (Veranda -> Soggiorno, Corte Est -> Salone C4)
  const EXTERIOR_PORTALS = [
    { nodeId: "S01_Soglia_Veranda", label: "Entra negli Interni 360° · Soggiorno", pos: new THREE.Vector3(1.15, 1.2, 2.2) },
    { nodeId: "C4_02_Salone_Centro", label: "Entra negli Interni 360° · Salone C4", pos: new THREE.Vector3(4.2, 1.4, -14.3) },
  ];

  // Main animation loop (Exterior 3DGS + WebGPU TSL Water/Atmosphere + Dollhouse 3D + 360° + Cinema)
  let lastTime = performance.now();
  let lastAppliedAtmoT = -1;
  engine.renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (cinema.active) {
      cinema.update(dt);
    }

    const atmoDirty = atmosphere.update(dt, now);
    if (atmoDirty) {
      if (Math.abs(atmosphere.timeOfDay - lastAppliedAtmoT) > 0.002) {
        lastAppliedAtmoT = atmosphere.timeOfDay;
        applyAtmosphereToAllModes(atmosphere.timeOfDay);
      }
      engine.requestRender();
    }

    if (tour360.active) {
      const moved360 = tour360.update(dt, now);
      if (moved360 && !els.floorplanPanel.hidden) {
        updateFloorplanLiveFov();
      }
    } else {
      if (!cinema.active || cinema.paused) {
        nav.update(dt, now);
      }
      if (dollhouse.active) {
        if (dollhouse.walkMode) projection.update(dollhouse.walkModel, engine.camera.position, dt);
        else dollhouse.updateLabels(els.viewport.clientWidth, els.viewport.clientHeight);
      } else if (tour360.nodes.length > 0 && !cinema.active) {
        // Show subtle Portal CTA when flying/orbiting close to Veranda or Corte Est entrance
        let hitPortal = null;
        for (const p of EXTERIOR_PORTALS) {
          if (!tour360.isNodeRendered(p.nodeId)) continue;
          if (engine.camera.position.distanceTo(p.pos) < 5.5) {
            hitPortal = p;
            break;
          }
        }
        if (hitPortal !== nearestPortalTarget) {
          nearestPortalTarget = hitPortal;
          if (hitPortal) {
            els.portalEnterLabel.textContent = hitPortal.label;
            els.portalEnterPill.hidden = false;
          } else {
            els.portalEnterPill.hidden = true;
          }
        }
      }
    }
    engine.render(now);
  });

  // Load 360° Matterport manifest asynchronously (non-blocking)
  async function loadTour360Manifest() {
    try {
      await tour360.loadManifest("./tour_360/tour_360_manifest.json");
      els.btnViewInterior360.disabled = false;
      els.btnFloorplan.disabled = false;
      renderFloorplanSvg();
      if (window.__villaViewer) {
        window.__villaViewer.tour360 = tour360;
      }
    } catch (err) {
      console.warn("[VillaViewer] Tour 360 manifest unavailable:", err);
      els.btnViewInterior360.hidden = true;
      els.btnFloorplan.hidden = true;
    }
  }

  // Load 8K Cycles photos manifest asynchronously (non-blocking)
  async function loadPhotosManifest() {
    try {
      const resp = await fetch("./photos_8k/photos-manifest.json", { cache: "no-cache" });
      if (!resp.ok) {
        els.btnGallery.hidden = true;
        return;
      }
      const data = await resp.json();
      photos = Array.isArray(data.photos) ? data.photos : [];
      photosById = new Map(photos.map((p) => [p.id, p]));
      els.galleryCountBadge.textContent = String(photos.length);
      els.btnViewGrid.textContent = `Griglia (${photos.length})`;
      if (els.btnRpcAll) els.btnRpcAll.textContent = `Tutte (${photos.length})`;
      renderPhotoFilmstrip();
      renderGalleryFilterTabs();
      renderPhotoGrid();
      updateActivePhotoCTA();
      if (window.__villaViewer) {
        window.__villaViewer.photos = photos;
      }
    } catch (err) {
      console.warn("[VillaViewer] Photos manifest unavailable:", err);
      els.btnGallery.hidden = true;
    }
  }

  // Load model-manifest.json (supports Dual-Layer Three.js RAD composition + single-model fallback)
  async function loadManifestFormat(manifest, formatKey, resetPose = true) {
    const fmt = manifest.formats?.[formatKey];
    if (!fmt) return;
    if (resetPose && activePresets[0]) {
      nav.setCameraPose(activePresets[0].position, activePresets[0].target);
    }
    els.loadingOverlay.classList.remove("is-hidden");
    let res;
    if (fmt.type === "dual-rad-stream" && fmt.exteriorUrl && fmt.interiorUrl) {
      if (els.layerModeSection) els.layerModeSection.hidden = false;
      res = await engine.loadDualLayers({
        exteriorUrl: fmt.exteriorUrl,
        interiorUrl: fmt.interiorUrl,
        upAxis: manifest.upAxis || "z-up",
        gslParams: manifest.recommendedGslParams,
      });
    } else {
      if (els.layerModeSection) els.layerModeSection.hidden = true;
      res = await engine.loadSource({
        type: fmt.type,
        url: fmt.url,
        upAxis: manifest.upAxis || "z-up",
        gslParams: manifest.recommendedGslParams,
        lightStates: fmt.lightStates,
      });
    }
    const sizeLabel = fmt.totalMB ? `${fmt.totalMB} MB` : "";
    const shortName = fmt.label || "Esterni 3DGS HD · Interni 360° 6K";
    exteriorSubtitle = `${shortName} · ${sizeLabel}`;
    if (!tour360.active && !dollhouse.active) {
      els.subtitle.textContent = exteriorSubtitle;
    }
    return res;
  }

  const photosPromise = loadPhotosManifest();
  const tour360Promise = loadTour360Manifest();

  try {
    const resp = await fetch("./models/model-manifest.json", { cache: "no-cache" });
    if (resp.ok) {
      activeManifest = await resp.json();
      if (Array.isArray(activeManifest.presets) && activeManifest.presets.length > 0) {
        activePresets = activeManifest.presets.map(enrichPreset);
        activePresetId = activePresets[0].id;
      }
      window.__villaViewer = {
        engine,
        nav,
        tour360,
        atmosphere,
        dollhouse,
        cinema,
        presets: activePresets,
        photos,
        selectPresetById,
        enterExteriorMode,
        enterDollhouseMode,
        enterInterior360,
        exitInterior360,
        setTimeOfDay,
        setSplitCompare,
        toggleCinema,
        setFloorplanOpen,
        openPhotoById: (id, mode = "single") => openPhotoDialog({ photoId: id, mode }),
      };
      renderCategoryTabs();
      renderPresetButtons();
      updateActivePhotoCTA();

      // Populate format switcher from manifest
      els.selectFormat.replaceChildren();
      for (const [key, fmt] of Object.entries(activeManifest.formats || {})) {
        const opt = document.createElement("option");
        opt.value = key;
        const name = fmt.label
          ? fmt.label
          : fmt.type === "sog-stream"
            ? "SOG v3 Stream LOD"
            : fmt.type === "rad-stream"
              ? "RAD Stream LOD · Esterni"
              : fmt.type.toUpperCase();
        opt.textContent = `${name} (${fmt.totalMB} MB)`;
        if (key === activeManifest.defaultFormat) opt.selected = true;
        els.selectFormat.appendChild(opt);
      }
      els.selectFormat.addEventListener("change", () => {
        loadManifestFormat(activeManifest, els.selectFormat.value, false);
      });

      await loadManifestFormat(activeManifest, activeManifest.defaultFormat || Object.keys(activeManifest.formats)[0]);
      await Promise.all([photosPromise, tour360Promise]);
      // The visitor is looking around by now: fetch the other skies before they are asked for.
      setTimeout(() => atmosphere.preloadSkies(), 2500);

      // A room link can open the tour directly. Respect a manual selection
      // made while the exterior and gallery were still loading.
      const roomId = new URLSearchParams(location.search).get("interni");
      if (roomId !== null && viewRequest === 0 && !cinema.active) {
        const point = roomId ? tour360.nodesById.get(roomId) : tour360.getFirstRenderedNode();
        if (point) await enterInterior360(point.id, { instant: true });
      }
    } else {
      renderCategoryTabs();
      renderPresetButtons();
      els.loadingMessage.textContent =
        "Nessun modello 3DGS convertito trovato in public/models/. Esegui il training Colab L4 oppure trascina un file .ply / .spz / .sog / .rad qui.";
      els.loadingProgress.value = 0;
    }
  } catch (err) {
    console.error("[VillaViewer] Boot error:", err);
    renderCategoryTabs();
    renderPresetButtons();
    els.loadingMessage.textContent = `Errore inizializzazione scena: ${err.message || err}`;
  }
}

boot();
