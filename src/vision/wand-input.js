/**
 * WandInput - the browser-side wand input pipeline.
 *
 * Camera -> MediaPipe HandLandmarker (VIDEO mode, 2 hands) -> two-hand gate
 * (right hand = wand, left hand = raised open palm) -> palm centre / virtual
 * wand tip -> stroke segmentation -> spell recognition -> callbacks.
 *
 * The gate exists to give every gesture an explicit start signal: nothing is
 * tracked until the left palm is raised and facing the camera. Lowering the left
 * hand cancels the stroke immediately. Pointer mode bypasses the gate.
 *
 * Coordinates handed to consumers are screen-normalised: x 0..1 left->right,
 * y 0..1 top->bottom, with x already mirrored to match the CSS-mirrored camera
 * preview. Recognition is driven by the (smoothed) wand-tip trail.
 *
 * Pointer mode draws the same strokes with mouse / trackpad / touch and feeds
 * the same recognition pipeline, so demos and QA work without a camera.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 * @typedef {import('../types.js').HandFrame} HandFrame
 * @typedef {import('../types.js').GestureResult} GestureResult
 * @typedef {import('../types.js').WandStatus} WandStatus
 */

import { SpellRecognizer } from '../recognition/recognizer.js';
import { resampleByLength } from '../recognition/path.js';
import { PointFilter, clamp } from './smoothing.js';
import { DEFAULT_ASPECT, sampleHand } from './wand-tip.js';
import {
  CAMERA_TRACKER_TUNING,
  POINTER_TRACKER_TUNING,
  StrokeTracker,
} from './gesture-tracker.js';
import { PointerInput } from './pointer-input.js';
import { analyzeSignalHand } from './hand-signal.js';
import { GATE_PHASE, WandGate } from './wand-gate.js';

/** How much wand-tip history the trail carries. */
const TRAIL_MS = 2000;
/** Frames emitted while the hand is missing (for trail fade-out). */
const NO_HAND_FRAME_INTERVAL_MS = 120;
/** Grace period before a missing hand is reported as `no-hand`. */
const HAND_LOST_MS = 350;
/** Status heartbeat period so consumers can refresh FPS. */
const STATUS_HEARTBEAT_MS = 1000;
/** Debug callback period. */
const DEBUG_INTERVAL_MS = 500;

const MESSAGE = {
  loadingCamera: '正在请求摄像头权限…',
  loadingModel: '正在加载手部识别模型…',
  ready: '魔杖已就绪 · 右手画轨迹',
  noHand: '举起双手：右手持杖，左手竖掌',
  gateIdle: '举起双手：右手持杖，左手竖掌',
  gateNeedLeft: '抬起左手，掌心朝向摄像头',
  gateLeftClosed: '左手张开，掌心朝向摄像头',
  gatePalmAway: '把掌心转向摄像头',
  gateNeedRight: '把持杖的右手举进画面',
  gateArming: '魔杖正在就绪…',
  gateArmed: '魔杖已就绪 · 右手画轨迹',
  gateDisarming: '正在暂停追踪…',
  cameraDenied: '摄像头权限被拒绝。请在浏览器地址栏允许摄像头，或使用指针模式演示。',
  noCamera: '没有找到摄像头设备，可以使用指针模式演示。',
  cameraBusy: '摄像头被其他应用占用，请关闭占用程序后重试。',
  insecure: '浏览器需要 HTTPS 或 localhost 才能访问摄像头。',
  modelError: '手部识别模型加载失败。请检查 public/models 与 public/mediapipe。',
  error: '识别引擎启动失败，请刷新页面重试。',
  pointer: '指针模式：按住鼠标左键绘制轨迹',
};

/**
 * @param {unknown} value
 * @returns {value is Function}
 */
function isFunction(value) {
  return typeof value === 'function';
}

/**
 * @param {unknown} value
 * @param {string} name
 */
function warnOnce(value, name) {
  if (typeof console !== 'undefined' && console.warn) console.warn('[WandInput] ' + name + ' callback failed', value);
}

/** The wand input engine. Create once per page, then call start(). */
export class WandInput {
  /**
   * @param {{
   *   video?: HTMLVideoElement|null,
   *   onFrame?: (frame: HandFrame & {trail: Vec2[], drawing: boolean}) => void,
   *   onGesture?: (result: GestureResult) => void,
   *   onStatus?: (status: WandStatus) => void,
   *   onDrawing?: (drawing: boolean) => void,
   *   onGate?: (gate: Record<string, unknown>) => void,
   *   gateOptions?: {armMs?: number, disarmMs?: number},
   *   onDebug?: (debug: Record<string, unknown>) => void,
   *   recognizer?: SpellRecognizer,
   *   recognizerOptions?: object,
   *   pointerIgnoreSelector?: string
   * }} [options]
   */
  constructor(options = {}) {
    this.video = options.video || null;
    this.onFrame = isFunction(options.onFrame) ? options.onFrame : null;
    this.onGesture = isFunction(options.onGesture) ? options.onGesture : null;
    this.onStatus = isFunction(options.onStatus) ? options.onStatus : null;
    this.onDrawing = isFunction(options.onDrawing) ? options.onDrawing : null;
    this.onGate = isFunction(options.onGate) ? options.onGate : null;
    this.onDebug = isFunction(options.onDebug) ? options.onDebug : null;
    this._gate = new WandGate(options.gateOptions || {});
    this.pointerIgnoreSelector = options.pointerIgnoreSelector || '';
    this.recognizer =
      options.recognizer instanceof SpellRecognizer
        ? options.recognizer
        : new SpellRecognizer(options.recognizerOptions || {});

    this.running = false;
    this.pointerMode = false;

    /** @type {WandStatus} */
    this.status = { state: 'loading', message: MESSAGE.loadingCamera, handDetected: false, fps: 0 };

    // Normalised coordinates move at ~0.1/frame, so beta is larger than the
    // classic pixel-tuned values; higher cutoffs keep wand swings lag-free while
    // still damping landmark jitter.
    this._palmFilter = new PointFilter({ minCutoff: 2.4, beta: 1.0, derivativeCutoff: 2.2 });
    // Tip is "palm position + slowly adapting offset". Translation (the gesture
    // shape) is immediate; wrist rotation, which makes the raw extrapolation
    // jump, is low-passed. This is the core fix for an unmarked first-gen wand.
    this._tipOffsetFilter = new PointFilter({ minCutoff: 0.35, beta: 0.03, derivativeCutoff: 0.3 });
    this._tipFilter = new PointFilter({ minCutoff: 2.0, beta: 1.2, derivativeCutoff: 2.0 });
    /** @type {{x: number, y: number}} offset in hand-size units */
    this._tipOffsetUnits = { x: 0, y: 2.0 };
    this._tipOffsetFrames = 0;
    this._tipCalibrated = false;
    /** @type {{x: number, y: number, t: number}[]} */
    this._trail = [];
    /** @type {(HandFrame & {trail: Vec2[], drawing: boolean})|null} */
    this._lastHandFrame = null;
    this._lastHandTime = 0;
    this._lastNoHandFrameAt = 0;
    this._lastVideoTime = -1;
    this._lastTimestamp = 0;
    this._lastDetectionAt = 0;
    this._fps = 0;
    this._statusTime = 0;
    this._debugTime = 0;
    this._inferenceErrors = 0;
    this._tutorialSpellId = null;
    this._contextSpellId = null;
    this._contextAssist = 'off';
    this._lastResult = null;
    this._lastDebug = {};
    this._drawing = false;
    this._trackingActive = false;
    this._trackingWasActive = false;
    this._signalOpenScore = 0;
    this._signalFacingScore = 0;
    this._lastGate = { phase: GATE_PHASE.IDLE, active: false, tracking: false };
    this._lastGateKey = '';

    this._landmarker = null;
    this._landmarkerDelegate = null;
    this._stream = null;
    this._cameraError = null;
    this._rafId = 0;
    this._playRetryHandler = null;
    this._pointerFrameScheduled = false;
    this._pointerAspectValue = DEFAULT_ASPECT;

    this._cameraTracker = new StrokeTracker({
      mode: 'camera',
      onStrokeStart: () => this._emitDrawing(true),
      onStroke: (stroke) => {
        this._handleStroke(stroke);
        this._emitDrawing(false);
      },
      onStrokeCancel: (reason) => {
        this._lastDebug.strokeCancelReason = reason;
        this._emitDrawing(false);
      },
    });
    this._pointerTracker = new StrokeTracker({
      mode: 'pointer',
      onStrokeStart: () => this._emitDrawing(true),
      onStroke: (stroke) => {
        this._handleStroke(stroke);
        this._emitDrawing(false);
      },
      onStrokeCancel: (reason) => {
        this._lastDebug.strokeCancelReason = reason;
        this._emitDrawing(false);
      },
    });

    this._pointerInput = new PointerInput({
      onSample: (point, timestamp) => this._handlePointerSample(point, timestamp),
      onEnd: (timestamp) => this._pointerTracker.finish(performance.now()),
      onCancel: () => this._pointerTracker.cancel(),
      ignoreExtraSelector: this.pointerIgnoreSelector,
    });

    this._loop = this._loop.bind(this);
    this._onVisibilityChange = this._onVisibilityChange.bind(this);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }

    this._emitStatus('loading', MESSAGE.loadingCamera, { force: true });
  }

  /**
   * Start the camera and the hand tracking loop. Safe to call twice.
   * In pointer mode this only attaches the pointer listeners.
   * @returns {Promise<void>}
   */
  async start() {
    if (this.running) return;
    if (this.pointerMode) {
      this._pointerInput.attach();
      this._gate.setPointerMode(true);
      this._lastGateKey = '';
      this._emitGatePhase(GATE_PHASE.POINTER);
      this._emitStatus('pointer', MESSAGE.pointer, { force: true });
      return;
    }
    if (!this.video) {
      this._emitStatus('error', MESSAGE.error, { force: true });
      return;
    }

    this.running = true;
    this._cameraError = null;
    this._emitStatus('loading', MESSAGE.loadingCamera, { force: true });

    try {
      await this._openCamera();
    } catch (error) {
      this.running = false;
      this._handleCameraError(error);
      return;
    }
    if (!this.running) return;

    this._emitStatus('loading', MESSAGE.loadingModel, { force: true });
    try {
      await this._ensureLandmarker();
    } catch (error) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[WandInput] model init failed', error);
      await this._releaseCamera();
      this.running = false;
      this._emitStatus('error', MESSAGE.modelError, { force: true });
      return;
    }
    if (!this.running) return;

    this._lastVideoTime = -1;
    this._gate.reset();
    this._lastGateKey = '';
    this._emitGatePhase(GATE_PHASE.IDLE);
    this._startLoop();
    this._emitStatus('no-hand', MESSAGE.gateIdle, { force: true, handDetected: false });
  }

  /**
   * Stop the loop and release the camera / MediaPipe resources.
   * @returns {Promise<void>}
   */
  async stop() {
    this.running = false;
    if (this._rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    this._pointerInput.detach();
    this._cameraTracker.cancel();
    this._pointerTracker.cancel();
    this._emitDrawing(false);
    this._gate.reset();
    this._trackingActive = false;
    this._signalOpenScore = 0;
    this._signalFacingScore = 0;
    this._palmFilter.reset();
    this._tipFilter.reset();
    this._tipOffsetFilter.reset();
    this._tipOffsetFrames = 0;
    this._trail = [];
    this._lastHandFrame = null;
    this._lastVideoTime = -1;
    this._disarmPlayRetry();

    const landmarker = this._landmarker;
    this._landmarker = null;
    this._landmarkerDelegate = null;
    if (landmarker && typeof landmarker.close === 'function') {
      try {
        landmarker.close();
      } catch {
        // closing an already-closed landmarker is harmless
      }
    }
    await this._releaseCamera();
  }

  /**
   * Toggle the mouse / trackpad fallback path. Works with or without a camera.
   * @param {boolean} enabled
   */
  setPointerMode(enabled) {
    const next = Boolean(enabled);
    if (next === this.pointerMode) return;
    this.pointerMode = next;
    if (next) {
      this._cameraTracker.cancel();
      this._pointerTracker.reset();
      this._emitDrawing(false);
      this._trail = [];
      this._gate.setPointerMode(true);
      this._trackingActive = false;
      this._lastGateKey = '';
      this._emitGatePhase(GATE_PHASE.POINTER);
      this._pointerInput.attach();
      this._emitStatus('pointer', MESSAGE.pointer, { force: true, handDetected: false });
    } else {
      this._pointerInput.detach();
      this._pointerTracker.cancel();
      this._emitDrawing(false);
      this._trail = [];
      this._gate.setPointerMode(false);
      this._gate.reset();
      this._trackingActive = false;
      this._lastGateKey = '';
      this._emitGatePhase(GATE_PHASE.IDLE);
      if (this.running && this._landmarker) {
        this._emitStatus('no-hand', MESSAGE.gateIdle, { force: true, handDetected: false });
      } else if (this._cameraError) {
        this._emitStatus('camera-denied', MESSAGE.cameraDenied, { force: true, handDetected: false });
      } else {
        this._emitStatus('loading', MESSAGE.loadingCamera, { force: true, handDetected: false });
      }
    }
  }

  /** Clear the in-flight stroke and visual trail (keeps learned templates). */
  reset() {
    this._cameraTracker.reset();
    this._pointerTracker.reset();
    this._emitDrawing(false);
    this._palmFilter.reset();
    this._tipFilter.reset();
    this._tipOffsetFilter.reset();
    this._tipOffsetFrames = 0;
    this._trail = [];
    this._lastResult = null;
    this._lastHandFrame = null;
    this._lastVideoTime = -1;
    this._gate.reset();
    this._trackingActive = false;
    this._signalOpenScore = 0;
    this._signalFacingScore = 0;
    this._lastGateKey = '';
    this._emitGatePhase(GATE_PHASE.IDLE);
  }

  /**
   * Memorise a successful personal trajectory for a spell.
   * @param {string} spellId
   * @param {Vec2[]} path screen-normalised stroke path
   * @returns {boolean} true when the template was stored
   */
  registerSuccess(spellId, path) {
    return this.recognizer.registerSuccess(spellId, path);
  }

  /**
   * Set the spell page that recognition should assist towards.
   * @param {string|null} spellId
   * @param {'strict'|'soft'} [assistMode] strict = never fire another spell on this page
   * @returns {void}
   */
  setContextSpell(spellId, assistMode = 'strict') {
    this._contextSpellId = spellId || null;
    this._contextAssist = this._contextSpellId ? (assistMode === 'soft' ? 'soft' : 'strict') : 'off';
  }

  /**
   * Let the tutorial loosen the accept threshold for one spell.
   * @param {string|null} spellId
   */
  setTutorialSpell(spellId) {
    this._tutorialSpellId = spellId || null;
  }

  /**
   * Use a calibrated palm->tip offset (in hand-size units). This is the
   * "stable mode": the tip is translated with the palm and no longer swings
   * when the wrist changes angle.
   * @param {{x:number,y:number}} units
   * @returns {void}
   */
  setTipOffsetUnits(units) {
    if (!units || !Number.isFinite(units.x) || !Number.isFinite(units.y)) return;
    const len = Math.hypot(units.x, units.y);
    if (len < 0.35 || len > 4) return;
    this._tipOffsetUnits = { x: units.x, y: units.y };
    this._tipOffsetFilter.reset();
    this._tipOffsetFrames = 4;
    this._tipCalibrated = true;
  }

  /** @returns {{x:number,y:number}|null} */
  getTipOffsetUnits() {
    return this._tipCalibrated ? { x: this._tipOffsetUnits.x, y: this._tipOffsetUnits.y } : null;
  }

  /** Revert to the uncalibrated, orientation-adaptive tip. @returns {void} */
  clearTipOffset() {
    this._tipCalibrated = false;
    this._tipOffsetUnits = { x: 0, y: 2.0 };
    this._tipOffsetFilter.reset();
    this._tipOffsetFrames = 0;
  }

  /** @returns {GestureResult|null} the most recent recognition result */
  getLastResult() {
    return this._lastResult;
  }

  /**
   * Read the last emitted hand frame (useful for canvases that only need a
   * snapshot). @returns {object|null}
   */
  getLastHandFrame() {
    return this._lastHandFrame;
  }

  // --- camera plumbing -----------------------------------------------------

  /** @private @returns {Promise<void>} */
  async _openCamera() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const error = new Error(MESSAGE.insecure);
      error.name = 'NotSupportedError';
      throw error;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
    });
    this._stream = stream;
    const video = this.video;
    if (!video) {
      this._releaseCamera();
      const error = new Error(MESSAGE.noCamera);
      error.name = 'NotFoundError';
      throw error;
    }
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    try {
      await video.play();
    } catch (error) {
      // Autoplay may be blocked until the first user gesture; retry on click.
      if (error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
        this._armPlayRetry();
      } else {
        throw error;
      }
    }
  }

  /** @private */
  _armPlayRetry() {
    if (this._playRetryHandler || typeof window === 'undefined') return;
    this._playRetryHandler = () => {
      this._disarmPlayRetry();
      if (this.video && typeof this.video.play === 'function') {
        this.video.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', this._playRetryHandler, { once: true });
  }

  /** @private */
  _disarmPlayRetry() {
    if (!this._playRetryHandler || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this._playRetryHandler);
    this._playRetryHandler = null;
  }

  /** @private @returns {Promise<void>} */
  async _releaseCamera() {
    const stream = this._stream;
    this._stream = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (this.video) {
      try {
        this.video.pause();
      } catch {
        // ignore
      }
      try {
        this.video.srcObject = null;
      } catch {
        // ignore
      }
    }
  }

  /**
   * @private
   * @param {unknown} error
   */
  _handleCameraError(error) {
    this._cameraError = error;
    const name = (error && typeof error === 'object' && 'name' in error && String(error.name)) || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      this._emitStatus('camera-denied', MESSAGE.cameraDenied, { force: true, handDetected: false });
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      this._emitStatus('error', MESSAGE.noCamera, { force: true, handDetected: false });
    } else if (name === 'NotReadableError' || name === 'TrackStartError') {
      this._emitStatus('error', MESSAGE.cameraBusy, { force: true, handDetected: false });
    } else if (name === 'NotSupportedError') {
      this._emitStatus('error', MESSAGE.insecure, { force: true, handDetected: false });
    } else {
      this._emitStatus('error', MESSAGE.error, { force: true, handDetected: false });
    }
  }

  /** @private @returns {Promise<void>} */
  async _ensureLandmarker() {
    if (this._landmarker) return;
    const vision = await import('@mediapipe/tasks-vision');
    const { FilesetResolver, HandLandmarker } = vision;
    if (!FilesetResolver || !HandLandmarker) throw new Error('MediaPipe tasks-vision 不可用');
    const base = this._assetBase();
    const wasmFileset = await FilesetResolver.forVisionTasks(base + 'mediapipe');
    const options = (delegate) => ({
      baseOptions: {
        modelAssetPath: base + 'models/hand_landmarker.task',
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this._landmarker = await HandLandmarker.createFromOptions(wasmFileset, options('GPU'));
      this._landmarkerDelegate = 'GPU';
    } catch (gpuError) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[WandInput] GPU delegate failed, retrying CPU', gpuError);
      }
      this._landmarker = await HandLandmarker.createFromOptions(wasmFileset, options('CPU'));
      this._landmarkerDelegate = 'CPU';
    }
  }

  /** @private @returns {string} */
  _assetBase() {
    let base = './';
    try {
      const env = import.meta && import.meta.env;
      if (env && typeof env.BASE_URL === 'string' && env.BASE_URL) base = env.BASE_URL;
    } catch {
      // import.meta.env is only present under Vite
    }
    if (!base.endsWith('/')) base += '/';
    return base;
  }

  // --- main loop -----------------------------------------------------------

  /** @private */
  _startLoop() {
    if (this._rafId) return;
    if (typeof requestAnimationFrame !== 'function') return;
    this._rafId = requestAnimationFrame(this._loop);
  }

  /** @private */
  _loop() {
    if (!this.running) return;
    this._rafId = requestAnimationFrame(this._loop);
    if (this.pointerMode) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const video = this.video;
    if (!video || !this._landmarker) return;
    if (video.readyState < 2 || !video.videoWidth) return;
    if (video.currentTime === this._lastVideoTime) return;
    this._lastVideoTime = video.currentTime;

    const now = performance.now();
    const timestamp = Math.max(this._lastTimestamp + 1, Math.round(now));
    this._lastTimestamp = timestamp;
    let result = null;
    try {
      result = this._landmarker.detectForVideo(video, timestamp);
    } catch (error) {
      this._inferenceErrors += 1;
      if (this._inferenceErrors <= 3 && typeof console !== 'undefined' && console.warn) {
        console.warn('[WandInput] detectForVideo failed', error);
      }
      return;
    }
    this._trackFps(performance.now());
    this._processResult(result, performance.now());
    this._emitStatus(this.status.state, this.status.message);
    this._emitDebug(performance.now());
  }

  /**
   * @private
   * @param {number} now
   */
  _trackFps(now) {
    if (this._lastDetectionAt > 0) {
      const delta = now - this._lastDetectionAt;
      if (delta > 0 && delta < 500) {
        const instant = 1000 / delta;
        this._fps = this._fps ? this._fps * 0.9 + instant * 0.1 : instant;
      }
    }
    this._lastDetectionAt = now;
  }

  // --- MediaPipe result handling ------------------------------------------

  /**
   * @private
   * @param {object|null} result
   * @param {number} now
   */
  _processResult(result, now) {
    const aspect = this._aspect();
    const hands = this._collectHands(result, aspect);
    /** @type {any} */
    let left = null;
    /** @type {any} */
    let right = null;

    if (hands.length === 1) {
      const hand = hands[0];
      if (hand.screenX < 0.48) left = hand;
      else if (hand.screenX > 0.52) right = hand;
      else if (hand.correctedLabel === 'Left') left = hand;
      else right = hand;
    } else if (hands.length >= 2) {
      // Mirror-view positions: the left palm is on the screen-left, the wand
      // hand on the screen-right. This is more reliable than MediaPipe's
      // handedness label, which assumes a mirrored input image.
      left = hands[0];
      right = hands[hands.length - 1];
    }

    // Left hand = the explicit "start tracking" signal. Smooth the open/facing
    // scores so a single noisy frame cannot flicker the gate.
    const analysis = left ? analyzeSignalHand(left.raw, aspect, 'left') : null;
    const signalSmoothing = left ? 0.4 : 0.18;
    this._signalOpenScore += ((analysis ? analysis.openScore : 0) - this._signalOpenScore) * signalSmoothing;
    this._signalFacingScore += ((analysis ? analysis.facingScore : 0) - this._signalFacingScore) * signalSmoothing;
    const leftOpen = Boolean(left) && this._signalOpenScore >= 0.72;
    const leftFacing = leftOpen && this._signalFacingScore > 0.12;

    const gate = this._gate.update(now, {
      rightPresent: Boolean(right),
      leftPresent: Boolean(left),
      leftOpen,
      leftFacing,
    });
    this._emitGate(gate, left, right, analysis);

    const tracking = gate.tracking;
    const wasTracking = this._trackingActive;
    this._trackingActive = tracking;
    if (wasTracking && !tracking) {
      this._cameraTracker.cancel();
      this._trail = [];
    } else if (!wasTracking && tracking) {
      // A new tracking session starts with a clean stroke, even if the gate was
      // re-armed after a brief one-frame flicker.
      this._cameraTracker.reset();
      this._trail = [];
    }

    if (right) {
      const sample = right.sample;
      const confidence = right.confidence;
      const palmCenter = this._palmFilter.filter(sample.palmCenter, now);
      const handScale = Math.max(0.015, sample.handScale);

      // Calibrated mode: the tip is a fixed offset from the palm in hand-size
      // units. Palm translation draws the stroke; hand/wand angle no longer
      // changes the estimated tip. Uncalibrated fallback uses the index-finger
      // extrapolation, but only as a slowly adapting offset.
      if (!this._tipCalibrated) {
        const rawOffsetX = (sample.wandTip.x - sample.palmCenter.x) / handScale;
        const rawOffsetY = (sample.wandTip.y - sample.palmCenter.y) / handScale;
        const maxOffsetUnits = 3.2;
        const rawOffsetLen = Math.hypot(rawOffsetX, rawOffsetY) || 1;
        const offsetScale = rawOffsetLen > maxOffsetUnits ? maxOffsetUnits / rawOffsetLen : 1;

        this._tipOffsetFrames += 1;
        if (this._tipOffsetFrames < 4) {
          this._tipOffsetUnits.x = this._tipOffsetUnits.x * 0.6 + rawOffsetX * offsetScale * 0.4;
          this._tipOffsetUnits.y = this._tipOffsetUnits.y * 0.6 + rawOffsetY * offsetScale * 0.4;
        } else {
          const filteredOffset = this._tipOffsetFilter.filter(
            { x: rawOffsetX * offsetScale, y: rawOffsetY * offsetScale },
            now,
          );
          this._tipOffsetUnits = { x: filteredOffset.x, y: filteredOffset.y };
        }
      }

      const desiredTip = {
        x: palmCenter.x + this._tipOffsetUnits.x * handScale,
        y: palmCenter.y + this._tipOffsetUnits.y * handScale,
      };
      const smoothedTip = this._tipFilter.filter(desiredTip, now);
      const wandTip = {
        x: clamp(smoothedTip.x, -0.2, 1.2),
        y: clamp(smoothedTip.y, -0.2, 1.2),
      };

      this._lastHandTime = now;
      if (tracking) {
        this._pushTrail(wandTip, now);
        this._cameraTracker.setAspect(aspect);
        // Tip-only path: this is what the user actually draws with the wand.
        this._cameraTracker.pushSample(wandTip, now, handScale);
      }

      const frame = {
        palmCenter,
        wandTip,
        indexTip: sample.indexTip,
        handScale: sample.handScale,
        confidence,
        landmarks: sample.landmarks,
        timestamp: now,
        trail: tracking ? this._currentTrail(now) : [],
        drawing: tracking && this._cameraTracker.drawing,
        gate: this._lastGate,
      };
      this._lastHandFrame = frame;
      this._lastDebug = {
        ...this._lastDebug,
        confidence,
        handScale,
        straightness: sample.straightness,
        wandMode: sample.wandMode,
        trackPoint: 'tip',
        tipOffset: { x: Number(this._tipOffsetUnits.x.toFixed(2)), y: Number(this._tipOffsetUnits.y.toFixed(2)) },
        aspect,
        delegate: this._landmarkerDelegate,
        leftHand: left ? left.correctedLabel || 'left' : '',
        rightHand: right.correctedLabel || 'right',
        leftOpenScore: Number(this._signalOpenScore.toFixed(2)),
        leftFacingScore: Number(this._signalFacingScore.toFixed(2)),
        gate: this._lastGate,
      };
      this._emitFrame(frame);
      this._emitStatus(tracking ? 'ready' : 'gating', this._gateMessage(gate.phase), { handDetected: true });
      return;
    }

    // No wand hand.
    this._palmFilter.reset();
    this._tipFilter.reset();
    this._tipOffsetFilter.reset();
    this._tipOffsetFrames = 0;
    if (wasTracking) {
      this._cameraTracker.cancel();
      this._trail = [];
    }
    this._cameraTracker.handLost(now);

    const hasAnyHand = Boolean(left);
    if (!hasAnyHand) {
      const recentlyLost = this._lastHandFrame && now - this._lastHandTime < HAND_LOST_MS;
      if (recentlyLost) {
        const previous = this._lastHandFrame;
        this._emitFrame({
          palmCenter: previous.palmCenter,
          wandTip: previous.wandTip,
          indexTip: previous.indexTip,
          handScale: previous.handScale,
          confidence: 0,
          landmarks: previous.landmarks,
          timestamp: now,
          trail: [],
          drawing: false,
          gate: this._lastGate,
        });
      } else if (now - this._lastNoHandFrameAt >= NO_HAND_FRAME_INTERVAL_MS) {
        this._lastNoHandFrameAt = now;
        const fallback = this._lastHandFrame || {
          palmCenter: { x: 0.5, y: 0.5 },
          wandTip: { x: 0.5, y: 0.5 },
          indexTip: { x: 0.5, y: 0.5 },
          handScale: 0.06,
          landmarks: [],
        };
        this._emitFrame({
          palmCenter: fallback.palmCenter,
          wandTip: fallback.wandTip,
          indexTip: fallback.indexTip,
          handScale: fallback.handScale,
          confidence: 0,
          landmarks: fallback.landmarks,
          timestamp: now,
          trail: [],
          drawing: false,
          gate: this._lastGate,
        });
      }
    }
    this._emitStatus(hasAnyHand ? 'gating' : 'no-hand', this._gateMessage(gate.phase), { handDetected: hasAnyHand });
    this._emitDebug(now);
  }

  /**
   * Collect all detected hands, sampled and sorted left-to-right in screen space.
   * @private
   * @param {object|null} result
   * @param {number} aspect
   * @returns {{raw: object[], sample: any, modelLabel: string, correctedLabel: string, confidence: number, screenX: number}[]}
   */
  _collectHands(result, aspect) {
    const landmarksList = (result && (result.landmarks || result.multiHandLandmarks)) || [];
    const handednessList = (result && (result.handedness || result.handednesses)) || [];
    const hands = [];
    for (let i = 0; i < landmarksList.length; i++) {
      const raw = landmarksList[i];
      if (!raw || raw.length < 18) continue;
      const sample = sampleHand(raw, aspect);
      const category = handednessList[i] && handednessList[i][0];
      const modelLabel = category && category.label ? String(category.label) : '';
      // MediaPipe's label assumes a mirrored (selfie) image. The video element is
      // a raw non-mirrored feed, so swap for display/debug. Gate assignment uses
      // screen position, not this label.
      const correctedLabel = modelLabel === 'Left' ? 'Right' : modelLabel === 'Right' ? 'Left' : '';
      const confidence = category && Number.isFinite(category.score) ? clamp(category.score, 0, 1) : 0.8;
      hands.push({
        raw,
        sample,
        modelLabel,
        correctedLabel,
        confidence,
        screenX: sample.palmCenter.x,
      });
    }
    hands.sort((a, b) => a.screenX - b.screenX);
    return hands;
  }

  /**
   * @private
   * @param {string} phase
   * @returns {string}
   */
  _gateMessage(phase) {
    switch (phase) {
      case GATE_PHASE.NEED_LEFT: return MESSAGE.gateNeedLeft;
      case GATE_PHASE.LEFT_CLOSED: return MESSAGE.gateLeftClosed;
      case GATE_PHASE.PALM_AWAY: return MESSAGE.gatePalmAway;
      case GATE_PHASE.NEED_RIGHT: return MESSAGE.gateNeedRight;
      case GATE_PHASE.ARMING: return MESSAGE.gateArming;
      case GATE_PHASE.ARMED: return MESSAGE.gateArmed;
      case GATE_PHASE.DISARMING: return MESSAGE.gateDisarming;
      case GATE_PHASE.POINTER: return MESSAGE.pointer;
      case GATE_PHASE.IDLE: return MESSAGE.gateIdle;
      default: return MESSAGE.noHand;
    }
  }

  /**
   * Emit a gate snapshot only when something meaningful changes.
   * @private
   * @param {object} gate
   * @param {any} left
   * @param {any} right
   * @param {any} analysis
   */
  _emitGate(gate, left, right, analysis) {
    const payload = {
      phase: gate.phase,
      active: Boolean(gate.armed),
      tracking: Boolean(gate.tracking),
      conditions: Boolean(gate.conditions),
      justArmed: Boolean(gate.justArmed),
      justDisarmed: Boolean(gate.justDisarmed),
      leftPresent: Boolean(gate.leftPresent),
      rightPresent: Boolean(gate.rightPresent),
      leftOpen: Boolean(gate.leftOpen),
      leftFacing: Boolean(gate.leftFacing),
      leftPalm: left ? left.sample.palmCenter : null,
      rightPalm: right ? right.sample.palmCenter : null,
      openScore: Number(this._signalOpenScore.toFixed(2)),
      facingScore: Number(this._signalFacingScore.toFixed(2)),
      leftLabel: left ? left.correctedLabel : '',
      rightLabel: right ? right.correctedLabel : '',
      leftExtended: analysis ? analysis.extendedCount : 0,
    };
    this._lastGate = payload;
    const key = [
      payload.phase,
      payload.active,
      payload.tracking,
      payload.leftPresent,
      payload.rightPresent,
      payload.leftOpen,
      payload.leftFacing,
      payload.justArmed,
      payload.justDisarmed,
    ].join('|');
    if (key === this._lastGateKey) return;
    this._lastGateKey = key;
    if (this.onGate) {
      try {
        this.onGate(payload);
      } catch (error) {
        warnOnce(error, 'onGate');
      }
    }
  }

  /**
   * Emit a one-off gate phase (pointer / reset).
   * @private
   * @param {string} phase
   */
  _emitGatePhase(phase) {
    this._emitGate(
      {
        phase,
        armed: phase === GATE_PHASE.ARMED,
        tracking: phase === GATE_PHASE.ARMED,
        conditions: false,
        justArmed: false,
        justDisarmed: false,
        leftPresent: false,
        rightPresent: false,
        leftOpen: false,
        leftFacing: false,
      },
      null,
      null,
      null,
    );
  }

  /** @private @returns {number} */
  _aspect() {
    const video = this.video;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      return video.videoWidth / video.videoHeight;
    }
    return DEFAULT_ASPECT;
  }

  // --- pointer path --------------------------------------------------------

  /**
   * @private
   * @param {Vec2} point
   * @param {number} now
   */
  _handlePointerSample(point, now) {
    if (!this.pointerMode) return;
    this._pointerAspectValue = typeof window !== 'undefined' && window.innerHeight ? window.innerWidth / window.innerHeight : DEFAULT_ASPECT;
    this._pointerTracker.setAspect(this._pointerAspectValue);
    this._pointerTracker.pushSample(point, now, POINTER_TRACKER_TUNING.pointerScale);
    this._pushTrail(point, now);
    this._schedulePointerFrame();
  }

  /** @private */
  _schedulePointerFrame() {
    if (this._pointerFrameScheduled) return;
    if (typeof requestAnimationFrame !== 'function') return;
    this._pointerFrameScheduled = true;
    requestAnimationFrame(() => {
      this._pointerFrameScheduled = false;
      if (!this.pointerMode) return;
      const now = performance.now();
      const trail = this._currentTrail(now);
      const point = trail.length ? trail[trail.length - 1] : { x: 0.5, y: 0.5 };
      this._emitFrame({
        palmCenter: point,
        wandTip: point,
        indexTip: point,
        handScale: POINTER_TRACKER_TUNING.pointerScale,
        confidence: 1,
        landmarks: [],
        timestamp: now,
        trail,
        drawing: this._pointerTracker.drawing,
      });
    });
  }

  // --- stroke / recognition ------------------------------------------------

  /**
   * @private
   * @param {{path: {x: number, y: number, t: number}[], durationMs: number, pathLength: number, mode: string}} stroke
   */
  _handleStroke(stroke) {
    const pointer = stroke.mode === 'pointer';
    const tuning = pointer ? POINTER_TRACKER_TUNING : CAMERA_TRACKER_TUNING;
    const tooShort = stroke.durationMs < tuning.minDurationMs || stroke.pathLength < tuning.minPathLength;
    if (tooShort) {
      const hopeless = stroke.durationMs < 160 || stroke.pathLength < tuning.minPathLengthHard;
      this._lastDebug.rejectReason = tooShort ? 'too-short' : '';
      if (hopeless) return;
    }

    /** @type {GestureResult} */
    let result;
    if (tooShort) {
      result = {
        spellId: null,
        confidence: 0,
        candidates: [],
        path: resampleByLength(stroke.path, this.recognizer.tuning.resampleCount),
        durationMs: stroke.durationMs,
        reason: 'too-short',
      };
    } else {
      result = this.recognizer.recognize(stroke.path, {
        durationMs: stroke.durationMs,
        tutorialSpellId:
          this._contextAssist === 'strict' && this._contextSpellId
            ? this._contextSpellId
            : this._tutorialSpellId,
        expectedSpellId: this._contextSpellId,
        assistMode: this._contextAssist,
      });
    }

    this._lastResult = result;
    this._lastDebug.lastGesture = {
      spellId: result.spellId,
      confidence: Number(result.confidence.toFixed(3)),
      durationMs: Math.round(stroke.durationMs),
      pathLength: Number(stroke.pathLength.toFixed(3)),
      mode: stroke.mode,
      assisted: Boolean(result.assisted),
      assistReason: result.reason,
      assist: result.assist
        ? {
            expectedSpellId: result.assist.expectedSpellId,
            expectedRawScore: Number(result.assist.expectedRawScore.toFixed(3)),
            direction: Number(result.assist.direction.toFixed(3)),
            bestOtherScore: Number(result.assist.bestOtherScore.toFixed(3)),
            blockedReason: result.assist.blockedReason,
          }
        : null,
    };
    if (this.onGesture) {
      try {
        this.onGesture(result);
      } catch (error) {
        warnOnce(error, 'onGesture');
      }
    }
  }

  // --- trail / frame / status helpers -------------------------------------

  /**
   * @private
   * @param {Vec2} point
   * @param {number} now
   */
  _pushTrail(point, now) {
    this._trail.push({ x: point.x, y: point.y, t: now });
    const cutoff = now - TRAIL_MS;
    while (this._trail.length > 2 && this._trail[0].t < cutoff) this._trail.shift();
  }

  /**
   * @private
   * @param {number} now
   * @returns {Vec2[]}
   */
  _currentTrail(now) {
    const cutoff = now - TRAIL_MS;
    while (this._trail.length && this._trail[0].t < cutoff) this._trail.shift();
    return this._trail.map((p) => ({ x: p.x, y: p.y }));
  }

  /**
   * Report stroke start / end so the UI can hide itself while casting.
   * @private
   * @param {boolean} drawing
   */
  _emitDrawing(drawing) {
    const next = Boolean(drawing);
    if (next === this._drawing) return;
    this._drawing = next;
    if (!this.onDrawing) return;
    try {
      this.onDrawing(next);
    } catch (error) {
      warnOnce(error, 'onDrawing');
    }
  }

  /**
   * @private
   * @param {object} frame
   */
  _emitFrame(frame) {
    if (!this.onFrame) return;
    try {
      this.onFrame(frame);
    } catch (error) {
      warnOnce(error, 'onFrame');
    }
  }

  /**
   * @private
   * @param {WandStatus['state']} state
   * @param {string} message
   * @param {{handDetected?: boolean, force?: boolean}} [options]
   */
  _emitStatus(state, message, options = {}) {
    const now = performance.now();
    const handDetected = options.handDetected === undefined ? this.status.handDetected : options.handDetected;
    const gate = this._lastGate;
    const gateKey = gate ? gate.phase + ':' + gate.active + ':' + gate.tracking : '';
    const changed = this.status.state !== state || this.status.message !== message || this.status.handDetected !== handDetected || this.status.gateKey !== gateKey;
    if (!changed && !options.force && now - this._statusTime < STATUS_HEARTBEAT_MS) return;
    this.status = { state, message, handDetected, fps: Math.round(this._fps), gate: gate ? { ...gate } : null, gateKey };
    this._statusTime = now;
    if (this.onStatus) {
      try {
        this.onStatus({ ...this.status });
      } catch (error) {
        warnOnce(error, 'onStatus');
      }
    }
  }

  /**
   * @private
   * @param {number} now
   */
  _emitDebug(now) {
    if (!this.onDebug || now - this._debugTime < DEBUG_INTERVAL_MS) return;
    this._debugTime = now;
    try {
      this.onDebug({
        fps: Number(this._fps.toFixed(1)),
        handDetected: this.status.handDetected,
        drawing: this._cameraTracker.drawing || this._pointerTracker.drawing,
        trailLength: this._trail.length,
        pointerMode: this.pointerMode,
        delegate: this._landmarkerDelegate,
        tracking: this._trackingActive,
        gate: this._lastGate,
        signalOpen: Number(this._signalOpenScore.toFixed(2)),
        signalFacing: Number(this._signalFacingScore.toFixed(2)),
        lastResult: this._lastResult
          ? {
              spellId: this._lastResult.spellId,
              confidence: Number(this._lastResult.confidence.toFixed(3)),
              candidates: this._lastResult.candidates.map((c) => ({ spellId: c.spellId, score: Number(c.score.toFixed(3)) })),
              reason: this._lastResult.reason,
              assisted: Boolean(this._lastResult.assisted),
              assist: this._lastResult.assist,
            }
          : null,
        ...this._lastDebug,
      });
    } catch (error) {
      warnOnce(error, 'onDebug');
    }
  }

  /** @private */
  _onVisibilityChange() {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this._cameraTracker.cancel();
      this._pointerTracker.cancel();
      this._gate.reset();
      this._trackingActive = false;
      this._lastGateKey = '';
      this._emitGatePhase(GATE_PHASE.IDLE);
      this._palmFilter.reset();
      this._tipFilter.reset();
    } else {
      this._lastVideoTime = -1;
    }
  }
}

export default WandInput;