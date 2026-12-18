import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _move = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, "YXZ");
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

/**
 * Unified Dual-Mode Architectural Camera Controller:
 *  - "orbit": Smooth damped OrbitControls + double-click raycast focus + floor clamp
 *  - "fly": Smooth velocity-damped 6-DOF Free-Fly (WASD/Arrows + QE + Shift + Mouse/Touch drag + Mobile joysticks)
 *  - Smooth eased camera flights between architectural presets (cancellable immediately by any input)
 */
export class VillaNavigation {
  constructor(camera, domElement, scene, { onChange, onModeChange } = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.scene = scene;
    this.onChange = onChange || (() => {});
    this.onModeChange = onModeChange || (() => {});

    this.enabled = true;
    this.mode = "orbit"; // "orbit" | "fly"
    this.flySpeed = 4.5;
    this.autoTour = false;
    this.minGroundY = -3.6;

    // OrbitControls setup (tuned for both wide estate exteriors & tight trulli interiors)
    this.orbit = new OrbitControls(camera, domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.065;
    this.orbit.rotateSpeed = 0.68;
    this.orbit.zoomSpeed = 0.9;
    this.orbit.panSpeed = 0.85;
    this.orbit.screenSpacePanning = true;
    this.orbit.minDistance = 0.35;
    this.orbit.maxDistance = 240;
    this.orbit.maxPolarAngle = Math.PI * 0.86; // Allow looking up at trulli cone vaults indoors
    this.orbit.addEventListener("change", () => this.onChange());
    this.orbit.addEventListener("start", () => {
      this.cancelFlight();
      this.setAutoTour(false);
    });

    // Free-Fly state
    this.keys = new Set();
    this.flyVel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.lookPointerId = null;
    this.lastLookX = 0;
    this.lastLookY = 0;
    this.joyMove = { x: 0, y: 0 };
    this.altInput = 0;

    // Camera flight tween state
    this.flight = null;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.walkSurface = null;
    this._bindEvents();
  }

  isInsideVilla(pos = this.camera.position) {
    // Villa Trulli v10.5 interior footprint in Three.js Y-up meters (centered at SCENE_ORIGIN)
    return (
      pos.x >= -7.0 && pos.x <= 7.0 &&
      pos.y >= -0.6 && pos.y <= 5.2 &&
      pos.z >= -29.5 && pos.z <= 8.5
    );
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      if (e.target.closest("input, select, textarea, dialog[open]")) return;
      if (document.querySelector("dialog[open]")) return;
      const code = e.code;
      if (
        code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD" ||
        code === "KeyQ" || code === "KeyE" || code === "ShiftLeft" || code === "ShiftRight" ||
        code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight" ||
        code === "Space" || code === "KeyC"
      ) {
        if (this.mode === "fly") {
          if (code === "Space" || code.startsWith("Arrow")) e.preventDefault();
          this.cancelFlight();
          this.setAutoTour(false);
          this.keys.add(code);
          this.onChange();
        }
      }
    };

    this._onBlur = () => {
      this.keys.clear();
      this.flyVel.set(0, 0, 0);
      this.lookPointerId = null;
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onPointerDown = (e) => {
      if (!this.enabled || this.mode !== "fly") return;
      if (this.lookPointerId !== null) return;
      this.cancelFlight();
      this.setAutoTour(false);
      this.lookPointerId = e.pointerId;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this.domElement.setPointerCapture?.(e.pointerId);
    };

    this._onPointerMove = (e) => {
      if (!this.enabled || this.mode !== "fly" || e.pointerId !== this.lookPointerId) return;
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      const sens = e.pointerType === "touch" ? 0.0042 : 0.0028;
      this.yaw -= dx * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -Math.PI * 0.46, Math.PI * 0.46);
      this._applyFlyOrientation();
      this.onChange();
    };

    this._onPointerUp = (e) => {
      if (e.pointerId === this.lookPointerId) {
        this.lookPointerId = null;
        this.domElement.releasePointerCapture?.(e.pointerId);
      }
    };

    this._onWheel = (e) => {
      if (!this.enabled || this.mode !== "fly") return;
      e.preventDefault();
      this.cancelFlight();
      this.camera.getWorldDirection(_forward);
      const indoorScale = this.walkSurface || this.isInsideVilla() ? 0.35 : 1.0;
      const step = -Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.012, 2.5) * indoorScale;
      if (this.walkSurface) {
        _forward.setY(0).normalize();
        this.walkSurface.move(this.camera.position, _forward, step, .1);
      } else {
        this.camera.position.addScaledVector(_forward, step);
      }
      this.camera.position.y = Math.max(this.minGroundY, this.camera.position.y);
      this.onChange();
    };

    this._onDblClick = (e) => {
      if (!this.enabled || this.mode !== "orbit") return;
      const rect = this.domElement.getBoundingClientRect();
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      _raycaster.setFromCamera(_ndc, this.camera);
      const hits = _raycaster.intersectObjects(this.scene.children, true);
      const hit = hits.find((h) => h.distance > 0.35 && h.distance < 180);
      if (hit) {
        const currentDist = this.camera.position.distanceTo(this.orbit.target);
        const dir = this.camera.position.clone().sub(hit.point).normalize();
        const minDist = this.isInsideVilla(hit.point) ? 0.9 : 3.0;
        const nextDist = THREE.MathUtils.clamp(Math.min(currentDist * 0.72, hit.distance * 0.72), minDist, 45.0);
        const nextPos = hit.point.clone().addScaledVector(dir, nextDist);
        nextPos.y = Math.max(this.minGroundY + 0.8, nextPos.y);
        this.flyTo(nextPos, hit.point, 720);
      }
    };

    window.addEventListener("blur", this._onBlur);
    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    this.domElement.addEventListener("pointerdown", this._onPointerDown);
    this.domElement.addEventListener("pointermove", this._onPointerMove);
    this.domElement.addEventListener("pointerup", this._onPointerUp);
    this.domElement.addEventListener("pointercancel", this._onPointerUp);
    this.domElement.addEventListener("wheel", this._onWheel, { passive: false });
    this.domElement.addEventListener("dblclick", this._onDblClick);
  }

  _syncAnglesFromCamera() {
    _euler.setFromQuaternion(this.camera.quaternion, "YXZ");
    this.yaw = _euler.y;
    this.pitch = THREE.MathUtils.clamp(_euler.x, -Math.PI * 0.46, Math.PI * 0.46);
  }

  _applyFlyOrientation() {
    _euler.set(this.pitch, this.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(_euler);
  }

  setEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.enabled === next) return;
    this.enabled = next;
    this.cancelFlight();
    this.keys.clear();
    this.flyVel.set(0, 0, 0);
    this.lookPointerId = null;
    if (!next) {
      this.autoTour = false;
      this.orbit.autoRotate = false;
      this.orbit.enabled = false;
    } else {
      this.orbit.enabled = this.mode === "orbit";
      this._syncAnglesFromCamera();
      if (this.mode === "orbit") {
        this.orbit.update();
      }
    }
  }

  setMode(newMode) {
    if (newMode === this.mode) return;
    this.cancelFlight();
    this.keys.clear();
    this.flyVel.set(0, 0, 0);
    this.lookPointerId = null;

    if (newMode === "fly") {
      this.orbit.enabled = false;
      this.setAutoTour(false);
      this._syncAnglesFromCamera();
    } else {
      // Place orbit target close indoors (2.6m) so room orbiting stays inside walls, or 14m outdoors
      const targetDist = this.isInsideVilla() ? 2.6 : 14.0;
      this.camera.getWorldDirection(_forward);
      this.orbit.target.copy(this.camera.position).addScaledVector(_forward, targetDist);
      this.orbit.enabled = true;
      this.orbit.update();
    }
    this.mode = newMode;
    this.onModeChange(newMode);
    this.onChange();
  }

  setAutoTour(enabled) {
    this.autoTour = Boolean(enabled);
    if (this.autoTour && this.mode === "fly") {
      this.setMode("orbit");
    }
    this.orbit.autoRotate = this.autoTour;
    this.orbit.autoRotateSpeed = 0.55;
    this.onChange();
  }

  setCameraPose(posArr, targetArr) {
    this.cancelFlight();
    this.camera.position.set(posArr[0], posArr[1], posArr[2]);
    this.orbit.target.set(targetArr[0], targetArr[1], targetArr[2]);
    this.camera.lookAt(this.orbit.target);
    this.camera.updateMatrixWorld(true);
    this._syncAnglesFromCamera();
    this.orbit.update();
    this.camera.updateMatrixWorld(true);
    this.onChange();
  }

  flyTo(posVecOrArr, targetVecOrArr, durationMs = 1050) {
    const endPos = Array.isArray(posVecOrArr)
      ? new THREE.Vector3(...posVecOrArr)
      : posVecOrArr.clone();
    const endTarget = Array.isArray(targetVecOrArr)
      ? new THREE.Vector3(...targetVecOrArr)
      : targetVecOrArr.clone();

    if (this.reducedMotion || durationMs <= 0) {
      this.setCameraPose([endPos.x, endPos.y, endPos.z], [endTarget.x, endTarget.y, endTarget.z]);
      return;
    }

    const startTarget =
      this.mode === "orbit"
        ? this.orbit.target.clone()
        : this.camera.position.clone().addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()), 14.0);

    this.flight = {
      startTime: performance.now(),
      duration: durationMs,
      startPos: this.camera.position.clone(),
      endPos,
      startTarget,
      endTarget,
    };
    this.onChange();
  }

  cancelFlight() {
    this.flight = null;
  }

  update(dtSec, nowMs) {
    if (!this.enabled) return false;
    let moved = false;

    // 1. Active preset flight tween
    if (this.flight) {
      const t = Math.min(1, (nowMs - this.flight.startTime) / this.flight.duration);
      // Cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(this.flight.startPos, this.flight.endPos, ease);
      this.orbit.target.lerpVectors(this.flight.startTarget, this.flight.endTarget, ease);
      this.camera.lookAt(this.orbit.target);
      this._syncAnglesFromCamera();
      if (t >= 1) {
        this.flight = null;
      }
      moved = true;
    } else if (this.mode === "orbit") {
      if (this.orbit.update()) moved = true;
      if (this.autoTour) moved = true;
      if (this.camera.position.y < this.minGroundY) {
        this.camera.position.y = this.minGroundY;
      }
    } else if (this.mode === "fly") {
      // 2. Smooth velocity-damped Free-Fly
      this.camera.getWorldDirection(_forward);
      if (this.walkSurface) _forward.setY(0).normalize();
      _right.crossVectors(_forward, _up).normalize();
      _move.set(0, 0, 0);

      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) _move.add(_forward);
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) _move.sub(_forward);
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) _move.add(_right);
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) _move.sub(_right);
      if (this.keys.has("KeyE") || this.keys.has("Space")) _move.y += 1;
      if (this.keys.has("KeyQ") || this.keys.has("KeyC")) _move.y -= 1;

      // Mobile virtual joystick input
      if (Math.abs(this.joyMove.x) > 0.04 || Math.abs(this.joyMove.y) > 0.04) {
        _move.addScaledVector(_right, this.joyMove.x);
        _move.addScaledVector(_forward, -this.joyMove.y);
      }
      if (this.altInput !== 0) {
        _move.y += this.altInput;
      }

      // The garage lies beyond the old exterior bounding box. Keep one
      // walking pace across the threshold (1.44 m/s at the default speed).
      const indoorFactor = this.walkSurface ? .32 : this.isInsideVilla() ? .45 : 1.0;
      const boost = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 2.4 : 1.0;
      if (_move.lengthSq() > 1e-4) {
        _move.normalize().multiplyScalar(this.flySpeed * indoorFactor * boost);
      }

      const damp = 1 - Math.exp(-9.5 * dtSec);
      this.flyVel.lerp(_move, damp);

      if (this.flyVel.lengthSq() > 1e-5) {
        if (this.walkSurface) this.walkSurface.move(this.camera.position, this.flyVel, dtSec, dtSec);
        else this.camera.position.addScaledVector(this.flyVel, dtSec);
        this.camera.position.y = Math.max(this.minGroundY, this.camera.position.y);
        moved = true;
      }
    }

    if (moved) this.onChange();
    return moved;
  }

  dispose() {
    window.removeEventListener("blur", this._onBlur);
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    this.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.domElement.removeEventListener("pointermove", this._onPointerMove);
    this.domElement.removeEventListener("pointerup", this._onPointerUp);
    this.domElement.removeEventListener("pointercancel", this._onPointerUp);
    this.domElement.removeEventListener("wheel", this._onWheel);
    this.domElement.removeEventListener("dblclick", this._onDblClick);
    this.orbit.dispose();
  }
}
