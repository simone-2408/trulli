import {
  GaussianSplatRenderer,
  RadStreamScheduler,
  SogStreamScheduler,
  SplatFileType,
  SplatMesh,
} from "gaussian-splat-lite";
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { interleavedGradientNoise, pass, screenCoordinate, vec4 } from "three/tsl";
import { RenderPipeline, WebGPURenderer } from "three/webgpu";

const QUALITY_PROFILES = {
  mobile: { splatBudget: 950_000, maxDpr: 1.0, maxStdDev: Math.sqrt(6), minPixelRadius: 1.2 },
  balanced: { splatBudget: 2_100_000, maxDpr: 1.5, maxStdDev: Math.sqrt(7.5), minPixelRadius: 0.85 },
  ultra: { splatBudget: 3_500_000, maxDpr: 2.0, maxStdDev: Math.sqrt(8), minPixelRadius: 0.7 },
};

function getUpAxisRotationX(upAxis) {
  switch (upAxis) {
    case "z-up":
      return -Math.PI / 2;
    case "z-down":
      return Math.PI / 2;
    case "y-down":
      return Math.PI;
    case "y-up":
    default:
      return 0;
  }
}

/**
 * Half-float blending pass matching Gaussian-Splat-Lite's reference viewer:
 * avoids 8-bit color banding across bright limestone facades & sky gradients.
 * A grain below one display step hides what is left of the bands in the evening skies.
 */
function createHalfFloatPass(renderer, scene, camera) {
  if (renderer.isWebGPURenderer) {
    const scenePass = pass(scene, camera);
    const grain = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255);
    const pipeline = new RenderPipeline(renderer, scenePass.add(vec4(grain, grain, grain, 0)));
    return {
      render: () => pipeline.render(),
      dispose: () => {
        pipeline.dispose();
        scenePass.dispose();
      },
    };
  }

  const target = Object.assign(
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType),
    }),
    { isXRRenderTarget: true },
  );
  const copy = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { map: { value: target.texture } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `uniform sampler2D map;
        void main() {
          gl_FragColor = texelFetch(map, ivec2(gl_FragCoord.xy), 0);
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          gl_FragColor.rgb += (grain - 0.5) / 255.0;
        }`,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const size = new THREE.Vector2();
  return {
    render() {
      renderer.getDrawingBufferSize(size);
      target.setSize(Math.max(size.x, 1), Math.max(size.y, 1));
      target.texture.colorSpace = renderer.outputColorSpace;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      copy.render(renderer);
    },
    dispose() {
      target.dispose();
      copy.material.dispose();
      copy.dispose();
    },
  };
}

/**
 * Creates a lightweight Mediterranean sky + Puglian hillside horizon dome
 * (CanvasTexture + MeshBasicMaterial so it works identically on WebGPU & WebGL2).
 * Prevents stark sky-blue bleed-through below the horizon line on elevated aerial views.
 */
function createMediterraneanHorizonDome() {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  // Top hemisphere (y=0..256): Nishita Golden Day Puglian azure sky
  grad.addColorStop(0.0, "#467fb9");
  grad.addColorStop(0.28, "#6a9fd0");
  grad.addColorStop(0.45, "#a6c5df");
  grad.addColorStop(0.492, "#cfdce4"); // soft aerial perspective mist at horizon
  // Bottom hemisphere (y=256..512): warm sun-baked Puglian olive hills & limestone earth
  grad.addColorStop(0.508, "#b7ba95");
  grad.addColorStop(0.56, "#9ea87a");
  grad.addColorStop(0.72, "#7f8d5e");
  grad.addColorStop(1.0, "#637048");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;

  const geo = new THREE.SphereGeometry(2200, 32, 24);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  mesh.raycast = () => {}; // never intercept double-click surface raycasting
  return mesh;
}

/**
 * Core Gaussian-Splat-Lite + Three.js engine wrapper.
 * Supports WebGPU with seamless fallback to WebGL2, plus RAD/SOG streaming and SPZ/PLY direct loading.
 */
export class VillaSplatEngine {
  constructor(container, { onProgress, onStats, onStatus } = {}) {
    this.container = container;
    this.onProgress = onProgress || (() => {});
    this.onStats = onStats || (() => {});
    this.onStatus = onStatus || (() => {});

    this.scene = new THREE.Scene();
    this.horizonDome = createMediterraneanHorizonDome();
    this.scene.add(this.horizonDome);
    // Near plane 0.06m prevents clipping doorframes and bathroom vanities during interior walkthroughs
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.06, 4500);
    this.camera.position.set(42, 11.5, -21);

    this.renderer = null;
    this.splatRenderer = null;
    this.halfFloat = null;
    this.halfFloatEnabled = true;
    this.backendName = "WebGL2";
    this.qualityKey = "balanced";

    this.activeSplat = null;
    this.activeStream = null;
    this.exteriorStream = null;
    this.interiorStream = null;
    // Mix of the measured lights stored in the splats, shared by every batch of the model
    this.lightMix = new THREE.Color(1, 1, 1);
    this.hasMeasuredLight = false;
    this.layerMode = "auto";
    this.splatVisible = true;
    this.viewMode = "3dgs";
    this._dualStateKey = "";
    this.needsRender = true;
    this._lastVisibleSplats = -1;
    this._keepAliveUntil = 0;

    // Frame timing for FPS telemetry
    this._frames = 0;
    this._lastFpsMark = performance.now();
    this._fps = 0;
  }

  async init() {
    const rendererParams = {
      antialias: false,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
      reversedDepthBuffer: true,
    };

    // Prefer native WebGPU with expanded adapter limits; gracefully fall back to WebGL2
    let useWebGpuRenderer = false;
    if (typeof navigator !== "undefined" && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter({
          powerPreference: "high-performance",
          featureLevel: "compatibility",
          xrCompatible: false,
        });
        if (adapter) {
          this.renderer = new WebGPURenderer({
            ...rendererParams,
            requiredLimits: {
              maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
              maxBufferSize: adapter.limits.maxBufferSize,
            },
          });
          await this.renderer.init();
          if (this.renderer.backend?.isWebGPUBackend) {
            useWebGpuRenderer = true;
            this.backendName = "WebGPU";
          } else {
            // WebGPURenderer fell back internally to WebGL2 node backend
            this.backendName = "WebGL2";
          }
        }
      } catch (err) {
        console.warn("[VillaViewer] WebGPU init failed, falling back to classic WebGL2:", err);
        this.renderer?.dispose?.();
        this.renderer = null;
      }
    }

    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer(rendererParams);
      this.backendName = "WebGL2";
    }

    // Match Gaussian-Splat-Lite reference color space setup exactly!
    const isNodeRenderer = Boolean(this.renderer.isWebGPURenderer);
    THREE.ColorManagement.workingColorSpace = isNodeRenderer
      ? THREE.SRGBColorSpace
      : THREE.LinearSRGBColorSpace;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x8cb4d6, 0);
    // Keep Mediterranean sky dome sRGB-accurate on WebGPURenderer (no double gamma!)
    if (this.horizonDome?.material?.map) {
      this.horizonDome.material.map.colorSpace = isNodeRenderer
        ? THREE.NoColorSpace
        : THREE.SRGBColorSpace;
      this.horizonDome.material.map.needsUpdate = true;
    }

    this.container.appendChild(this.renderer.domElement);

    this.splatRenderer = new GaussianSplatRenderer({
      renderer: this.renderer,
      onDirty: () => this.requestRender(),
      // Default to antialiased Splatfacto settings (updated per manifest)
      preBlurAmount: 0.0,
      blurAmount: 0.3,
    });
    this.scene.add(this.splatRenderer);

    // Choose mobile quality automatically on touch / narrow screens
    const isMobile = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches;
    this.setQuality(isMobile ? "mobile" : "balanced");
    this.resize();
    this.onStatus(`Motore ${this.backendName} pronto`);
    return { backend: this.backendName, isWebGPU: useWebGpuRenderer };
  }

  requestRender() {
    this.needsRender = true;
  }

  setQuality(key) {
    const profile = QUALITY_PROFILES[key] || QUALITY_PROFILES.balanced;
    this.qualityKey = key;
    if (this.splatRenderer) {
      this.splatRenderer.maxStdDev = profile.maxStdDev;
      this.splatRenderer.minPixelRadius = profile.minPixelRadius;
    }
    if (this.exteriorStream && this.interiorStream) {
      this._updateDualLayerState(performance.now(), true);
    } else if (this.activeStream) {
      this.activeStream.splatBudget = profile.splatBudget;
    }
    this.resize();
    this.requestRender();
  }

  setLayerMode(mode) {
    this.layerMode = mode || "auto";
    this._updateDualLayerState(performance.now(), true);
    this.requestRender();
  }

  /**
   * Cleanly pauses/hides the Exterior 3DGS layer + horizon dome while Matterport 360°
   * interiors are active so WebGPU/WebGL2 runs at locked 60 FPS with zero splat overhead.
   */
  setSplatVisible(visible, { mode = null, showHorizon = null } = {}) {
    const next = Boolean(visible);
    const nextMode = mode || (next ? "3dgs" : "360");
    const nextHorizon = showHorizon !== null ? Boolean(showHorizon) : next;
    this.splatVisible = next;
    const modeChanged = this.viewMode !== nextMode;
    this.viewMode = nextMode;
    if (modeChanged) this.resize();
    if (this.horizonDome) this.horizonDome.visible = nextHorizon;
    if (this.splatRenderer) this.splatRenderer.visible = next;
    if (this.exteriorStream) this.exteriorStream.group.visible = next;
    if (this.interiorStream) this.interiorStream.group.visible = false;
    if (this.activeSplat) this.activeSplat.visible = next;
    if (next) {
      this.splatRenderer?.setDirty?.();
      this._lastVisibleSplats = -1;
      this._keepAliveUntil = Math.max(this._keepAliveUntil || 0, performance.now() + 1800);
    } else {
      this.onStats({
        backend: this.backendName,
        fps: this._fps,
        splats: 0,
        mode: nextMode,
      });
    }
    this.requestRender();
  }

  /** Waits until the visible splat layers have finished refining for this view, or for the timeout. */
  async whenSharp(timeoutMs = 6000) {
    const sharp = (stream) => {
      if (!stream?.group?.visible) return true;
      const { loadProgress = 1, loadingChunks = 0 } = stream.stats ?? {};
      return loadProgress >= 1 && !loadingChunks;
    };
    const end = performance.now() + timeoutMs;
    for (let still = 0; still < 3 && performance.now() < end; ) {
      this.requestRender();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const streams = [this.exteriorStream, this.interiorStream, this.activeStream];
      still = !this.splatVisible || streams.every(sharp) ? still + 1 : 0;
    }
  }

  /** Renders one immediate frame and returns a JPEG data URL (used by Day/Night Split Comparison). */
  captureSnapshot() {
    if (!this.renderer) return null;
    if (this.horizonDome?.visible) {
      this.horizonDome.position.copy(this.camera.position);
    }
    if (this.splatVisible && this.halfFloatEnabled) {
      try {
        this.halfFloat ??= createHalfFloatPass(this.renderer, this.scene, this.camera);
        this.halfFloat.render();
      } catch {
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    try {
      return this.renderer.domElement.toDataURL("image/jpeg", 0.9);
    } catch {
      return null;
    }
  }

  setHalfFloat(enabled) {
    this.halfFloatEnabled = Boolean(enabled);
    if (!this.halfFloatEnabled && this.halfFloat) {
      this.halfFloat.dispose();
      this.halfFloat = null;
    }
    this.requestRender();
  }

  applyGslRenderParams(params = {}) {
    if (!this.splatRenderer) return;
    if (typeof params.preBlurAmount === "number") {
      this.splatRenderer.preBlurAmount = params.preBlurAmount;
    }
    if (typeof params.blurAmount === "number") {
      this.splatRenderer.blurAmount = params.blurAmount;
    }
    this.requestRender();
  }

  resize() {
    if (!this.renderer) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    // The full-resolution panorama can use the phone's dense display even
    // when the heavier Gaussian exterior is running on its mobile profile.
    const profile = QUALITY_PROFILES[this.qualityKey] || QUALITY_PROFILES.balanced;
    // The cutaway has thin edges and no multisampling: up to 2 samples per side keep them clean.
    // The walk redraws at every step and puts fluency first.
    const mesh = { dollhouse: 2, walk: 1.5 }[this.viewMode];
    const maxDpr = mesh ?? (this.viewMode === "360" ? Math.min(2, Math.max(1, 2000 / width)) : profile.maxDpr);
    const ratio = Math.min(Math.max(window.devicePixelRatio || 1, mesh ? 1.5 : 0), maxDpr);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.exteriorStream instanceof RadStreamScheduler) {
      this.exteriorStream.setResolutionFromRenderer(this.camera, this.renderer);
    }
    if (this.interiorStream instanceof RadStreamScheduler) {
      this.interiorStream.setResolutionFromRenderer(this.camera, this.renderer);
    } else if (this.activeStream instanceof RadStreamScheduler && this.activeStream !== this.exteriorStream) {
      this.activeStream.setResolutionFromRenderer(this.camera, this.renderer);
    }
    this.requestRender();
  }

  clearModel() {
    if (this.exteriorStream) {
      this.scene.remove(this.exteriorStream.group);
      this.exteriorStream.dispose();
      this.exteriorStream = null;
    }
    if (this.interiorStream) {
      this.scene.remove(this.interiorStream.group);
      this.interiorStream.dispose();
      this.interiorStream = null;
    }
    if (this.activeSplat && !this.exteriorStream) {
      this.scene.remove(this.activeSplat);
    }
    if (this.activeStream) {
      this.activeStream.dispose();
      this.activeStream = null;
    } else if (this.activeSplat) {
      this.activeSplat.dispose?.();
    }
    this.activeSplat = null;
    this._dualStateKey = "";
    this.requestRender();
  }

  /**
   * Composes two separate RAD multi-LOD layers inside the same Three.js scene:
   *  - Layer 1: Untouched crisp Exterior v10.5 (trulli cones, facades, pool, garden, hills)
   *  - Layer 2: Exact Blender-BVH clipped Interior HD v10.6c (15 rooms + 4 bathrooms)
   * Automatically shifts visibility & LOD budget in real time based on camera position
   * so outdoors stays 100% pure v10.5 and portal/interior walkthroughs stay razor-sharp.
   */
  async loadDualLayers({ exteriorUrl, interiorUrl, upAxis = "z-up", gslParams }) {
    this.clearModel();
    if (gslParams) this.applyGslRenderParams(gslParams);

    const profile = QUALITY_PROFILES[this.qualityKey] || QUALITY_PROFILES.balanced;
    const rotX = getUpAxisRotationX(upAxis);

    this.onProgress(15, "Caricamento Layer 1 Three.js · Esterni v10.5…");
    const extStream = new RadStreamScheduler({
      splatBudget: profile.splatBudget,
      fadeDurationMs: 220,
      onChange: () => this.requestRender(),
      onError: (err, chunkUrl) => {
        console.error("[RAD Exterior]", chunkUrl, err);
        this.onStatus(`Errore streaming Esterni: ${err?.message || err}`);
      },
    });
    extStream.group.name = "VillaTrulli_Exterior_v105";
    extStream.group.rotation.set(rotX, 0, 0);
    this.scene.add(extStream.group);
    extStream.setCamera(this.camera);
    extStream.setResolutionFromRenderer(this.camera, this.renderer);
    this.exteriorStream = extStream;
    this.activeSplat = extStream.group;

    const intStream = new RadStreamScheduler({
      splatBudget: Math.round(profile.splatBudget * 0.78),
      fadeDurationMs: 220,
      onChange: () => this.requestRender(),
      onError: (err, chunkUrl) => {
        console.error("[RAD Interior]", chunkUrl, err);
        this.onStatus(`Errore streaming Interni: ${err?.message || err}`);
      },
    });
    intStream.group.name = "VillaTrulli_Interior_v106_HD";
    intStream.group.rotation.set(rotX, 0, 0);
    intStream.group.visible = false;
    this.scene.add(intStream.group);
    intStream.setCamera(this.camera);
    intStream.setResolutionFromRenderer(this.camera, this.renderer);
    this.interiorStream = intStream;

    await extStream.addSource({ url: exteriorUrl });
    this.onProgress(50, "Streaming Esterni v10.5…");
    this.requestRender();
    await extStream.firstRenderable;

    this.onProgress(78, "Aggancio Layer 2 Three.js · Interni HD v10.6c…");
    await intStream.addSource({ url: interiorUrl });

    this._lastVisibleSplats = -1;
    this._updateDualLayerState(performance.now(), true);
    this._keepAliveUntil = performance.now() + 3500;
    this.onProgress(100, "Scena Dual-Layer Three.js pronta");
    this.requestRender();
    return { kind: "dual-rad-stream", bounds: this.getWorldBounds() };
  }

  _updateDualLayerState(nowMs, force = false) {
    if (!this.exteriorStream || !this.interiorStream) return;
    const profile = QUALITY_PROFILES[this.qualityKey] || QUALITY_PROFILES.balanced;

    // Convert Three.js Y-up camera coords back to Blender Z-up centered meters (rotX = -PI/2)
    const x = this.camera.position.x;
    const y = -this.camera.position.z;
    const z = this.camera.position.y;

    const inRoom =
      x >= -6.8 && x <= 5.4 &&
      y >= -6.8 && y <= 27.8 &&
      z >= -0.6 && z <= 4.4 &&
      !(y < -2.0 && x > -1.0) &&
      !(x > 4.05 && y < 18.5);
    const nearPortal =
      !inRoom &&
      x >= -10.0 && x <= 9.0 &&
      y >= -10.5 && y <= 31.0 &&
      z >= -1.2 && z <= 4.2;
    const zone = inRoom ? "inside" : nearPortal ? "portal" : "outside";

    let showExt = true;
    let showInt = false;
    let extFrac = 1.0;
    let intFrac = 0.0;

    if (this.layerMode === "exterior") {
      showExt = true; showInt = false; extFrac = 1.0; intFrac = 0.0;
    } else if (this.layerMode === "interior") {
      showExt = false; showInt = true; extFrac = 0.0; intFrac = 1.0;
    } else if (this.layerMode === "both") {
      showExt = true; showInt = true; extFrac = 0.45; intFrac = 0.55;
    } else {
      // Automatico: 100% pure untouched v10.5 outdoors; seamless Dual-Layer near portals & indoors!
      if (zone === "outside") {
        showExt = true; showInt = false; extFrac = 1.0; intFrac = 0.0;
      } else if (zone === "portal") {
        showExt = true; showInt = true; extFrac = 0.45; intFrac = 0.55;
      } else {
        showExt = true; showInt = true; extFrac = 0.18; intFrac = 0.82;
      }
    }

    const key = `${this.layerMode}|${zone}|${this.qualityKey}|${showExt}|${showInt}`;
    if (!force && key === this._dualStateKey) return;
    this._dualStateKey = key;

    const prevExtVis = this.exteriorStream.group.visible;
    const prevIntVis = this.interiorStream.group.visible;
    this.exteriorStream.group.visible = showExt;
    this.interiorStream.group.visible = showInt;

    if (showExt) {
      this.exteriorStream.splatBudget = Math.max(200_000, Math.round(profile.splatBudget * extFrac));
    }
    if (showInt) {
      this.interiorStream.splatBudget = Math.max(250_000, Math.round(profile.splatBudget * intFrac));
    }

    if (force || prevExtVis !== showExt || prevIntVis !== showInt) {
      this.splatRenderer?.setDirty?.();
      this._keepAliveUntil = Math.max(this._keepAliveUntil || 0, nowMs + 2800);
      this.needsRender = true;
    }
  }

  /**
   * Loads a Gaussian-Splat-Lite scene (sog-stream, rad-stream, or single ply/spz/sog/rad).
   */
  async loadSource({ type, url, file, fileName, upAxis = "z-up", gslParams, lightStates = false }) {
    this.clearModel();
    this.hasMeasuredLight = Boolean(lightStates);
    if (gslParams) this.applyGslRenderParams(gslParams);

    const profile = QUALITY_PROFILES[this.qualityKey] || QUALITY_PROFILES.balanced;
    const rotX = getUpAxisRotationX(upAxis);

    if (type === "sog-stream") {
      this.onProgress(15, "Caricamento indice LOD SOG v3…");
      const stream = new SogStreamScheduler({
        splatBudget: profile.splatBudget,
        fadeDurationMs: 220,
        onChange: () => this.requestRender(),
        onError: (err, chunkUrl) => {
          console.error("[SOG Stream]", chunkUrl, err);
          this.onStatus(`Errore streaming chunk: ${err?.message || err}`);
        },
      });
      stream.group.rotation.set(rotX, 0, 0);
      this.scene.add(stream.group);
      stream.setCamera(this.camera);
      this.activeStream = stream;
      this.activeSplat = stream.group;

      await stream.addSource({ url });
      this.onProgress(55, "Streaming primi dettagli della villa…");
      this.requestRender();
      await stream.firstRenderable;
      this.onProgress(100, "Scena SOG v3 pronta");
      this._lastVisibleSplats = -1;
      this._keepAliveUntil = performance.now() + 3500;
      this.requestRender();
      return { kind: "sog-stream", bounds: this.getWorldBounds() };
    }

    if (type === "rad-stream") {
      this.onProgress(15, "Caricamento indice LOD RAD…");
      const stream = new RadStreamScheduler({
        splatBudget: profile.splatBudget,
        fadeDurationMs: 220,
        onChange: () => this.requestRender(),
        onError: (err, chunkUrl) => {
          console.error("[RAD Stream]", chunkUrl, err);
          this.onStatus(`Errore streaming RAD: ${err?.message || err}`);
        },
      });
      if (lightStates) {
        // Batches appear while the model streams: each one mixes its lights from its first frame.
        const add = stream.group.add;
        stream.group.add = (...batches) => {
          for (const batch of batches) {
            batch.lightStates = true;
            batch.recolor = this.lightMix;
          }
          return add.apply(stream.group, batches);
        };
      }
      stream.group.rotation.set(rotX, 0, 0);
      this.scene.add(stream.group);
      stream.setCamera(this.camera);
      stream.setResolutionFromRenderer(this.camera, this.renderer);
      this.activeStream = stream;
      this.activeSplat = stream.group;

      // Fetch external .radc chunks via Blob so CDN gzip Content-Encoding (e.g. GitHub Pages)
      // never trips gaussian-splat-lite's wire Content-Length byte-limit check.
      const baseRadUrl = new URL(url, document.baseURI);
      const resolveFile = async (filename, signal) => {
        const chunkUrl = new URL(filename, baseRadUrl).href;
        const resp = await fetch(chunkUrl, { signal, credentials: "same-origin" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${chunkUrl}`);
        return await resp.blob();
      };

      await stream.addSource({ url, resolveFile });
      this.onProgress(55, "Streaming livelli di dettaglio RAD…");
      this.requestRender();
      await stream.firstRenderable;
      this.onProgress(100, "Scena RAD pronta");
      this._lastVisibleSplats = -1;
      this._keepAliveUntil = performance.now() + 3500;
      this.requestRender();
      return { kind: "rad-stream", bounds: this.getWorldBounds() };
    }

    // Single-file SPZ / PLY / SOG / RAD via SplatMesh
    this.onProgress(10, `Caricamento ${fileName || url || "modello"}…`);
    const opts = {
      onProgress: (ev) => {
        const pct = ev.total > 0 ? Math.min(95, Math.round((ev.loaded / ev.total) * 100)) : 50;
        const label = ev.stage === "download" ? "Download modello…" : "Decodifica Gaussian Splats…";
        this.onProgress(pct, label);
      },
    };
    if (file) {
      opts.file = file;
      opts.fileName = fileName || file.name;
    } else {
      opts.url = url;
      if (type && Object.values(SplatFileType).includes(type)) {
        opts.fileType = type;
      }
    }

    const mesh = new SplatMesh(opts);
    mesh.rotation.set(rotX, 0, 0);
    this.scene.add(mesh);
    this.activeSplat = mesh;
    await mesh.initialized;
    this.onProgress(100, "Modello pronto");
    this.requestRender();
    return { kind: "splat-mesh", numSplats: mesh.numSplats, bounds: this.getWorldBounds() };
  }

  getWorldBounds() {
    if (this.exteriorStream) {
      this.exteriorStream.group.updateMatrixWorld(true);
      return this.exteriorStream.getBoundingBox().clone().applyMatrix4(this.exteriorStream.group.matrixWorld);
    }
    if (!this.activeSplat) return new THREE.Box3();
    this.activeSplat.updateMatrixWorld(true);
    const box = this.activeStream
      ? this.activeStream.getBoundingBox().clone()
      : this.activeSplat.getBoundingBox().clone();
    return box.applyMatrix4(this.activeSplat.matrixWorld);
  }

  getVisibleSplatCount() {
    if (this.exteriorStream || this.interiorStream) {
      let total = 0;
      if (this.exteriorStream?.group.visible && this.exteriorStream.stats) {
        total += this.exteriorStream.stats.visibleSplats ?? this.exteriorStream.stats.renderedSplats ?? 0;
      }
      if (this.interiorStream?.group.visible && this.interiorStream.stats) {
        total += this.interiorStream.stats.visibleSplats ?? this.interiorStream.stats.renderedSplats ?? 0;
      }
      return total;
    }
    if (this.activeStream?.stats) {
      return this.activeStream.stats.visibleSplats ?? this.activeStream.stats.renderedSplats ?? 0;
    }
    return this.activeSplat?.numSplats ?? 0;
  }

  render(nowMs) {
    if (!this.renderer) return;
    if (this.horizonDome?.visible) {
      this.horizonDome.position.copy(this.camera.position);
    }

    const activeStreams = [];
    if (this.splatVisible) {
      if (this.exteriorStream && this.interiorStream) {
        this._updateDualLayerState(nowMs);
        if (this.exteriorStream.group.visible) {
          this.exteriorStream.update();
          activeStreams.push(this.exteriorStream);
        }
        if (this.interiorStream.group.visible) {
          this.interiorStream.update();
          activeStreams.push(this.interiorStream);
        }
      } else if (this.activeStream) {
        this.activeStream.update();
        activeStreams.push(this.activeStream);
      }
    }

    if (activeStreams.length > 0) {
      const visibleNow = this.getVisibleSplatCount();
      if (visibleNow !== this._lastVisibleSplats) {
        this._lastVisibleSplats = visibleNow;
        this._keepAliveUntil = Math.max(this._keepAliveUntil || 0, nowMs + 800);
        this.needsRender = true;
      }
      for (const stream of activeStreams) {
        const st = stream.stats;
        if (st && (st.loadingChunks > 0 || st.pendingChunks > 0 || st.inFlight > 0)) {
          this._keepAliveUntil = Math.max(this._keepAliveUntil || 0, nowMs + 500);
          this.needsRender = true;
          break;
        }
      }
    }
    if (this.splatVisible && this._keepAliveUntil && nowMs < this._keepAliveUntil) {
      this.needsRender = true;
    }
    if (!this.needsRender) return;
    this.needsRender = false;

    if (this.splatVisible && this.halfFloatEnabled) {
      try {
        this.halfFloat ??= createHalfFloatPass(this.renderer, this.scene, this.camera);
        this.halfFloat.render();
      } catch {
        this.halfFloatEnabled = false;
        this.halfFloat?.dispose?.();
        this.halfFloat = null;
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Update FPS telemetry twice per second (ignore single idle on-demand frames so FPS never flashes 0-4 FPS)
    this._frames += 1;
    const elapsed = nowMs - this._lastFpsMark;
    if (elapsed >= 500) {
      if (this._frames >= 4) {
        this._fps = Math.round((this._frames * 1000) / elapsed);
      }
      this._frames = 0;
      this._lastFpsMark = nowMs;
      this.onStats({
        backend: this.backendName,
        fps: this._fps,
        splats: this.splatVisible ? this.getVisibleSplatCount() : 0,
        mode: this.splatVisible ? "3dgs" : this.viewMode,
      });
    }
  }

  dispose() {
    this.clearModel();
    this.halfFloat?.dispose();
    this.splatRenderer?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement?.remove();
  }
}
