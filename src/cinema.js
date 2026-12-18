import * as THREE from "three";

function easeInOutSine(t) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Curated 8-chapter guided architectural film across Exterior 3DGS (Catmull-Rom spline),
 * Cutaway 3D Dollhouse, 6K Cycles 360° Interiors, and an Illuminated Night Pool Finale.
 */
export const CINEMA_CHAPTERS = [
  {
    id: "tenuta",
    mode: "exterior",
    durationSec: 7.5,
    kicker: "CAPITOLO 01 · LA TENUTA",
    title: "Villa Trulli tra gli Ulivi Secolari",
    caption: "Coni in chiancarelle pugliesi, calce bianca e giardini mediterranei nella luce di mezzogiorno.",
    timeStart: 0.0,
    timeEnd: 0.04,
    posPoints: [
      [56.0, 15.5, -26.0],
      [48.5, 11.2, -14.0],
      [41.5, 7.6, -2.5],
    ],
    targetPoints: [
      [2.5, 1.8, -6.0],
      [3.0, 1.9, -4.0],
      [3.2, 1.6, -2.0],
    ],
  },
  {
    id: "piscina",
    mode: "exterior",
    durationSec: 7.5,
    kicker: "CAPITOLO 02 · PISCINA & VERANDA",
    title: "Acqua Viva, Pergola e Arcate in Pietra",
    caption: "Piscina a sfioro con bagnasciuga in travertino, lettini immersi e veranda con volte a stella.",
    timeStart: 0.04,
    timeEnd: 0.24,
    posPoints: [
      [24.0, 5.4, 29.0],
      [6.5, 6.2, 41.5],
      [-7.5, 7.2, 42.5],
    ],
    targetPoints: [
      [0.2, -0.5, 22.0],
      [0.1, -0.8, 22.5],
      [-0.4, 0.2, 17.5],
    ],
  },
  {
    id: "coni_tramonto",
    mode: "exterior",
    durationSec: 7.5,
    kicker: "CAPITOLO 03 · GOLDEN HOUR",
    title: "I Coni dei Trulli al Tramonto",
    caption: "La pietra calcarea si accende d'ambra mentre si illuminano il portale centrale e le finestre ad arco.",
    timeStart: 0.26,
    timeEnd: 0.56,
    posPoints: [
      [28.5, 4.4, -15.0],
      [21.0, 3.0, -28.0],
      [17.5, 3.6, -34.5],
    ],
    targetPoints: [
      [3.6, 2.3, -12.0],
      [3.4, 2.6, -16.5],
      [2.8, 2.5, -19.0],
    ],
  },
  {
    id: "dollhouse",
    mode: "dollhouse",
    durationSec: 7.0,
    kicker: "CAPITOLO 04 · SPACCATO ARCHITETTONICO",
    title: "Dollhouse 3D — Tutti gli Ambienti",
    caption: "Uno sguardo dall'alto sulla distribuzione completa: zona giorno, salone del camino e le 4 camere di famiglia.",
    timeStart: 0.12,
    timeEnd: 0.48,
    orbitStartDeg: 38,
    orbitEndDeg: 118,
    radius: 36,
    height: 24.5,
    target: [-0.8, 0.2, 1.5],
  },
  {
    id: "soggiorno",
    mode: "360",
    durationSec: 6.5,
    nodeId: "S02_Soggiorno_Centro",
    kicker: "CAPITOLO 05 · ZONA GIORNO",
    title: "Soggiorno di Lino & Volte in Pietra",
    caption: "Luce naturale sulle superfici a calce, infissi verde salvia e affaccio diretto sulla veranda.",
    timeStart: 0.0,
    timeEnd: 0.0,
    yawStartDeg: 95,
    yawEndDeg: 155,
    pitchDeg: -2,
  },
  {
    id: "salone",
    mode: "360",
    durationSec: 6.5,
    nodeId: "C4_02_Salone_Centro",
    kicker: "CAPITOLO 06 · CUORE DEI TRULLI",
    title: "Salone Centrale del Camino C4",
    caption: "Il grande focolare in pietra viva al centro della dimora, ponte tra la zona giorno e le camere.",
    timeStart: 0.35,
    timeEnd: 0.45,
    yawStartDeg: -78,
    yawEndDeg: -20,
    pitchDeg: -1,
  },
  {
    id: "mamma_papa",
    mode: "360",
    durationSec: 6.5,
    nodeId: "C8_01_Ingresso",
    kicker: "CAPITOLO 07 · ZONA NOTTE",
    title: "Camera di Mamma e Papà",
    caption: "La suite padronale con accenti verde oliva, cabina armadio dedicata e bagno privato in travertino.",
    timeStart: 0.0,
    timeEnd: 0.08,
    yawStartDeg: -74,
    yawEndDeg: -28,
    pitchDeg: -2,
  },
  {
    id: "notte_piscina",
    mode: "exterior",
    durationSec: 8.5,
    kicker: "CAPITOLO 08 · SERA PUGLIESE",
    title: "La Villa Illuminata sotto le Stelle",
    caption: "LED subacquei turchesi, lanterne in veranda e lucciole tra gli ulivi nella notte mediterranea.",
    timeStart: 0.58,
    timeEnd: 1.0,
    posPoints: [
      [18.0, 7.2, 34.0],
      [-2.5, 7.6, 43.2],
      [-12.5, 5.4, 34.5],
    ],
    targetPoints: [
      [0.2, -0.6, 22.0],
      [0.1, -0.6, 21.0],
      [0.2, -0.8, 22.5],
    ],
  },
];

/**
 * VillaCinemaEngine:
 * Smooth, interruptible multi-mode guided spline tour (Exterior 3DGS -> Dollhouse -> 360° -> Night Finale).
 */
export class VillaCinemaEngine {
  constructor({ onSwitchMode, onPose, on360Look, onTimeOfDay, onChapterChange, onProgress, onStop } = {}) {
    this.onSwitchMode = onSwitchMode || (async () => {});
    this.onPose = onPose || (() => {});
    this.on360Look = on360Look || (() => {});
    this.onTimeOfDay = onTimeOfDay || (() => {});
    this.onChapterChange = onChapterChange || (() => {});
    this.onProgress = onProgress || (() => {});
    this.onStop = onStop || (() => {});

    this.active = false;
    this.paused = false;
    this.chapterIdx = 0;
    this.elapsedInChapter = 0;
    this._switching = false;
    this._change = 0;
    this._curves = new Map();
    this._tmpPos = new THREE.Vector3();
    this._tmpTarget = new THREE.Vector3();

    // Pre-build Catmull-Rom splines for all exterior chapters
    for (const ch of CINEMA_CHAPTERS) {
      if (ch.posPoints && ch.targetPoints) {
        this._curves.set(ch.id, {
          pos: new THREE.CatmullRomCurve3(ch.posPoints.map((p) => new THREE.Vector3(...p))),
          target: new THREE.CatmullRomCurve3(ch.targetPoints.map((p) => new THREE.Vector3(...p))),
        });
      }
    }
  }

  async start(startIdx = 0) {
    this.active = true;
    this.paused = false;
    await this.goToChapter(startIdx);
  }

  stop({ silent = false } = {}) {
    if (!this.active) return;
    this.active = false;
    this.paused = false;
    this._switching = false;
    this._change++;
    this.onStop(silent);
  }

  setPaused(paused) {
    if (!this.active) return;
    this.paused = Boolean(paused);
    this.onChapterChange(CINEMA_CHAPTERS[this.chapterIdx], this.chapterIdx, CINEMA_CHAPTERS.length, this.paused);
  }

  togglePause() {
    this.setPaused(!this.paused);
  }

  async stepChapter(delta) {
    if (!this.active) return;
    const next = (this.chapterIdx + delta + CINEMA_CHAPTERS.length) % CINEMA_CHAPTERS.length;
    await this.goToChapter(next);
  }

  async goToChapter(idx) {
    if (!this.active) return;
    const safeIdx = ((idx % CINEMA_CHAPTERS.length) + CINEMA_CHAPTERS.length) % CINEMA_CHAPTERS.length;
    this.chapterIdx = safeIdx;
    this.elapsedInChapter = 0;
    const ch = CINEMA_CHAPTERS[safeIdx];
    const change = ++this._change;
    this._switching = true;
    this.onChapterChange(ch, safeIdx, CINEMA_CHAPTERS.length, this.paused);
    try {
      const switched = await this.onSwitchMode(ch);
      if (!this.active || change !== this._change) return;
      if (switched === false) {
        this.stop({ silent: true });
        return;
      }
      this._applyFrame(ch, 0);
    } finally {
      if (change === this._change) this._switching = false;
    }
  }

  _applyFrame(ch, u) {
    const k = easeInOutSine(Math.max(0, Math.min(1, u)));
    const tod = lerp(ch.timeStart ?? 0, ch.timeEnd ?? 0, k);
    this.onTimeOfDay(tod);

    if (ch.mode === "exterior") {
      const curves = this._curves.get(ch.id);
      if (curves) {
        curves.pos.getPoint(k, this._tmpPos);
        curves.target.getPoint(k, this._tmpTarget);
        this.onPose(
          [this._tmpPos.x, this._tmpPos.y, this._tmpPos.z],
          [this._tmpTarget.x, this._tmpTarget.y, this._tmpTarget.z],
        );
      }
    } else if (ch.mode === "dollhouse") {
      const ang = THREE.MathUtils.degToRad(lerp(ch.orbitStartDeg, ch.orbitEndDeg, k));
      const [tx, ty, tz] = ch.target;
      const px = tx + Math.cos(ang) * ch.radius;
      const pz = tz + Math.sin(ang) * ch.radius;
      this.onPose([px, ch.height, pz], [tx, ty, tz]);
    } else if (ch.mode === "360") {
      const yawDeg = lerp(ch.yawStartDeg, ch.yawEndDeg, k);
      this.on360Look(yawDeg, ch.pitchDeg ?? -2);
    }

    const totalProgress = (this.chapterIdx + u) / CINEMA_CHAPTERS.length;
    this.onProgress(u, totalProgress);
  }

  update(dt) {
    if (!this.active || this.paused || this._switching) return false;
    const ch = CINEMA_CHAPTERS[this.chapterIdx];
    if (!ch) return false;
    this.elapsedInChapter += dt;
    const u = Math.min(1, this.elapsedInChapter / ch.durationSec);
    this._applyFrame(ch, u);
    if (u >= 1) {
      void this.goToChapter(this.chapterIdx + 1);
    }
    return true;
  }
}
