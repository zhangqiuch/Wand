/**
 * Stroke segmentation for wand gestures.
 *
 * A stroke starts when the (aspect-corrected) hand speed exceeds a threshold
 * relative to palm size, and ends after a sustained low-speed pause or after a
 * hard time limit. Tiny jitter never reaches the start threshold, and quality
 * gates in WandInput discard the rest.
 *
 * All speed/length values are in "screen height" units so thresholds are
 * independent of camera distance, which is the point of using handScale.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 */

/** Tuning for the MediaPipe hand path. */
export const CAMERA_TRACKER_TUNING = {
  /** Tip speed (hand sizes per second) needed to start a stroke. */
  startSpeedScale: 1.6,
  /** Tip displacement (hand sizes) over startWindowMs needed to confirm a start. */
  startDisplacementScale: 0.2,
  startWindowMs: 100,
  /** Tip displacement over endPauseMs below which the wand is pausing. */
  endDisplacementScale: 0.55,
  /** How long the pause must persist before the stroke ends. */
  endPauseMs: 180,
  maxDurationMs: 2800,
  minDurationMs: 180,
  /** Minimum path length for recognition, in screen heights. */
  minPathLength: 0.09,
  /** Below this length + a short duration the stroke is dropped silently. */
  minPathLengthHard: 0.035,
  /** Milliseconds after a stroke ends before another can start. */
  cooldownMs: 550,
  /** Samples pulled in from before the trigger moment. */
  backfillMs: 180,
  /** Ring buffer length for backfill. */
  bufferMs: 350,
  /** Hand missing for this long cancels the stroke. */
  handLostCancelMs: 300,
  /** Speed smoothing factor for the EMA. */
  speedSmoothing: 0.4,
};

/** Tuning for the mouse/trackpad fallback path (demo and QA). */
export const POINTER_TRACKER_TUNING = {
  startSpeedScale: 1.0,
  startDisplacementScale: 0.16,
  /** Larger windows tolerate slow / jittery pointer event delivery. */
  startWindowMs: 200,
  endDisplacementScale: 0.3,
  endPauseMs: 500,
  /** Pointer demos are often slow, so allow a long drag before forcing a cut. */
  maxDurationMs: 12000,
  minDurationMs: 120,
  minPathLength: 0.05,
  minPathLengthHard: 0.02,
  cooldownMs: 400,
  backfillMs: 300,
  bufferMs: 900,
  handLostCancelMs: 1200,
  speedSmoothing: 0.4,
  /** Synthetic palm size (fraction of screen height) for the pointer. */
  pointerScale: 0.05,
};

/**
 * @param {Vec2} a
 * @param {Vec2} b
 * @param {number} aspect
 * @returns {number} aspect-corrected distance in screen-height units
 */
function motionDistance(a, b, aspect) {
  const dx = (a.x - b.x) * aspect;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/** Segments pointer / palm motion into strokes. */
export class StrokeTracker {
  /**
   * @param {{
   *   mode?: 'camera'|'pointer',
   *   tuning?: Partial<typeof CAMERA_TRACKER_TUNING>,
   *   onStroke: (stroke: {path: {x: number, y: number, t: number}[], durationMs: number, pathLength: number, mode: string}) => void,
   *   onStrokeStart?: () => void,
   *   onStrokeCancel?: (reason: string) => void
   * }} options
   */
  constructor(options) {
    this.mode = options.mode || 'camera';
    this.onStrokeStart = options.onStrokeStart || (() => {});
    this.tuning = { ...(this.mode === 'pointer' ? POINTER_TRACKER_TUNING : CAMERA_TRACKER_TUNING), ...(options.tuning || {}) };
    this.onStroke = options.onStroke;
    this.onStrokeCancel = options.onStrokeCancel || (() => {});
    this.aspect = 16 / 9;

    /** @type {{x: number, y: number, t: number, scale: number}[]} */
    this.buffer = [];
    this.drawing = false;
    /** @type {{x: number, y: number, t: number}[]} */
    this.path = [];
    this.startTime = 0;
    this.lastSampleTime = 0;
    this.speed = 0;
    this.lowSpeedSince = null;
    this.cooldownUntil = 0;
    /** @type {{x: number, y: number}|null} */
    this.lastPoint = null;
    this.lastScale = 0.05;
    this.lastTimestamp = 0;
  }

  /** @param {number} aspect */
  setAspect(aspect) {
    if (Number.isFinite(aspect) && aspect > 0.2 && aspect < 5) this.aspect = aspect;
  }

  /** @param {number} durationMs */
  setCooldown(durationMs) {
    this.cooldownUntil = Math.max(this.cooldownUntil, this.lastTimestamp + durationMs);
  }

  /**
   * Push one tracked point.
   * @param {Vec2} point screen-normalised coordinates
   * @param {number} timestampMs
   * @param {number} [scale] palm size in screen heights
   */
  pushSample(point, timestampMs, scale) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    const now = Number.isFinite(timestampMs) ? timestampMs : performance.now();
    const palmScale = Number.isFinite(scale) && scale > 1e-4 ? scale : this.lastScale;
    this.lastScale = palmScale;
    this.lastSampleTime = now;

    const dt = Math.max(1e-3, Math.min(0.25, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;

    if (this.lastPoint) {
      const instantSpeed = motionDistance(this.lastPoint, point, this.aspect) / dt;
      if (Number.isFinite(instantSpeed)) {
        this.speed = this.speed * (1 - this.tuning.speedSmoothing) + instantSpeed * this.tuning.speedSmoothing;
      }
    }
    this.lastPoint = { x: point.x, y: point.y };

    this.buffer.push({ x: point.x, y: point.y, t: now, scale: palmScale });
    const cutoff = now - this.tuning.bufferMs;
    while (this.buffer.length > 1 && this.buffer[0].t < cutoff) this.buffer.shift();

    if (!this.drawing) {
      if (now < this.cooldownUntil) return;
      if (!this._shouldStart(now, point, palmScale)) return;
      this._begin(now);
      return;
    }

    // Drawing.
    this.path.push({ x: point.x, y: point.y, t: now });

    // Ending is detected from displacement over the pause window, not from the
    // smoothed speed: the speed EMA decays slowly and would stretch strokes.
    const pauseWindowStart = now - this.tuning.endPauseMs;
    let pauseReference = this.buffer[0] || null;
    for (const sample of this.buffer) {
      if (sample.t >= pauseWindowStart) {
        pauseReference = sample;
        break;
      }
    }
    const pauseDisplacement = pauseReference ? motionDistance(pauseReference, point, this.aspect) : 0;
    if (pauseDisplacement < this.tuning.endDisplacementScale * palmScale) {
      if (this.lowSpeedSince === null) this.lowSpeedSince = now;
    } else {
      this.lowSpeedSince = null;
    }

    if (this.lowSpeedSince !== null && now - this.lowSpeedSince >= this.tuning.endPauseMs) {
      this._finalize(now);
    } else if (now - this.startTime >= this.tuning.maxDurationMs) {
      this._finalize(now);
    }
  }

  /**
   * @private
   * @param {number} now
   * @param {Vec2} point
   * @param {number} palmScale
   * @returns {boolean}
   */
  _shouldStart(now, point, palmScale) {
    if (this.speed < this.tuning.startSpeedScale * palmScale) return false;
    const windowStart = now - this.tuning.startWindowMs;
    let reference = null;
    for (const sample of this.buffer) {
      if (sample.t >= windowStart) {
        reference = sample;
        break;
      }
    }
    if (!reference) reference = this.buffer[0] || null;
    if (!reference) return false;
    const displacement = motionDistance(reference, point, this.aspect);
    return displacement >= this.tuning.startDisplacementScale * palmScale;
  }

  /**
   * @private
   * @param {number} now
   */
  _begin(now) {
    this.drawing = true;
    try {
      this.onStrokeStart();
    } catch {
      // ignore consumer errors
    }
    this.startTime = now;
    this.lowSpeedSince = null;
    const cutoff = now - this.tuning.backfillMs;
    let first = this.buffer[0];
    for (const sample of this.buffer) {
      if (sample.t >= cutoff) {
        first = sample;
        break;
      }
    }
    this.startTime = first ? first.t : now;
    this.path = this.buffer
      .filter((sample) => sample.t >= this.startTime)
      .map((sample) => ({ x: sample.x, y: sample.y, t: sample.t }));
    if (!this.path.length) {
      this.path = [{ x: this.lastPoint ? this.lastPoint.x : 0.5, y: this.lastPoint ? this.lastPoint.y : 0.5, t: now }];
    }
  }

  /**
   * End the current stroke now (used on pointerup).
   * @param {number} [timestampMs]
   */
  finish(timestampMs) {
    if (!this.drawing) return;
    const now = Number.isFinite(timestampMs) ? timestampMs : this.lastSampleTime;
    this._finalize(now);
  }

  /**
   * @private
   * @param {number} now
   */
  _finalize(now) {
    const path = this.path;
    const startTime = this.startTime;
    this.drawing = false;
    this.path = [];
    this.lowSpeedSince = null;
    this.cooldownUntil = now + this.tuning.cooldownMs;
    // Pointer strokes start at a fresh pointerdown; keeping old samples would
    // let a fast second stroke backfill the tail of the previous one.
    if (this.mode === 'pointer') this.buffer = [];

    let pathLength = 0;
    for (let i = 1; i < path.length; i++) {
      pathLength += motionDistance(path[i - 1], path[i], this.aspect);
    }
    const durationMs = Math.max(0, now - startTime);
    if (path.length < 2) return;

    try {
      this.onStroke({ path, durationMs, pathLength, mode: this.mode });
    } catch (error) {
      // A consumer exception must not break the tracking loop.
      if (typeof console !== 'undefined' && console.warn) console.warn('[WandInput] onGesture handler failed', error);
    }
  }

  /**
   * Call when the hand has not been seen for a while.
   * @param {number} timestampMs
   */
  handLost(timestampMs) {
    const now = Number.isFinite(timestampMs) ? timestampMs : this.lastSampleTime;
    if (!this.drawing) {
      // A stale buffer from before the hand disappeared would cause a phantom
      // stroke when the hand reappears at a different spot; drop it.
      if (now - this.lastSampleTime > this.tuning.handLostCancelMs) {
        this.buffer = [];
        this.lastPoint = null;
        this.speed = 0;
        this.lowSpeedSince = null;
        this.cooldownUntil = 0;
      }
      return;
    }
    if (now - this.lastSampleTime > this.tuning.handLostCancelMs) {
      this.drawing = false;
      this.path = [];
      this.lowSpeedSince = null;
      this.cooldownUntil = now + this.tuning.cooldownMs;
      try {
        this.onStrokeCancel('hand-lost');
      } catch {
        // ignore consumer errors
      }
    }
  }

  /** Cancel the in-flight stroke without emitting a gesture. */
  cancel() {
    if (!this.drawing) return;
    this.drawing = false;
    this.path = [];
    this.lowSpeedSince = null;
    if (this.mode === 'pointer') this.buffer = [];
    try {
      this.onStrokeCancel('cancelled');
    } catch {
      // ignore consumer errors
    }
  }

  /** Forget all temporal state (keeps learned templates elsewhere). */
  reset() {
    this.buffer = [];
    this.path = [];
    this.drawing = false;
    this.speed = 0;
    this.lowSpeedSince = null;
    this.cooldownUntil = 0;
    this.lastPoint = null;
    this.lastTimestamp = 0;
    this.startTime = 0;
    this.lastSampleTime = 0;
  }
}