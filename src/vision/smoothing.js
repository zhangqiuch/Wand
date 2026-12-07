/**
 * Adaptive low-latency smoothing filters used for hand tracking.
 *
 * One Euro filter (Casiez et al. 2012): a first-order low-pass filter whose
 * cutoff rises with the estimated speed, which keeps slow movement steady while
 * letting fast wand swings through without visible lag.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 */

const TWO_PI = Math.PI * 2;

/**
 * @param {number} cutoff cutoff frequency in Hz
 * @param {number} deltaSeconds time since the previous sample in seconds
 * @returns {number} low-pass alpha in 0..1
 */
function smoothingAlpha(cutoff, deltaSeconds) {
  const tau = 1 / (TWO_PI * cutoff);
  return 1 / (1 + tau / Math.max(1e-6, deltaSeconds));
}

/** First-order low-pass filter with time-aware alpha. */
class LowPassFilter {
  constructor() {
    /** @type {number|null} */
    this.y = null;
  }

  /** @param {number} value @param {number} alpha @returns {number} */
  filter(value, alpha) {
    this.y = this.y === null ? value : alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  reset() {
    this.y = null;
  }
}

/** One Euro filter for a scalar signal. */
export class OneEuroFilter {
  /**
   * @param {{minCutoff?: number, beta?: number, derivativeCutoff?: number}} [options]
   */
  constructor(options = {}) {
    this.minCutoff = options.minCutoff ?? 1.5;
    this.beta = options.beta ?? 0.5;
    this.derivativeCutoff = options.derivativeCutoff ?? 1.2;
    this.xFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
    /** @type {number|null} */
    this.lastValue = null;
    /** @type {number|null} */
    this.lastTimestamp = null;
  }

  /**
   * @param {number} value
   * @param {number} timestampMs performance.now() style timestamp
   * @returns {number} smoothed value
   */
  filter(value, timestampMs) {
    const timestamp = Number.isFinite(timestampMs) ? timestampMs : performance.now();
    if (this.lastTimestamp === null || this.lastValue === null) {
      this.lastTimestamp = timestamp;
      this.lastValue = value;
      this.dxFilter.y = 0;
      this.xFilter.y = value;
      return value;
    }

    const dtSeconds = Math.max(1e-3, (timestamp - this.lastTimestamp) / 1000);
    // Ignore absurd frame gaps (tab hidden, debugger paused): restart the filter.
    if (dtSeconds > 0.5) {
      this.lastTimestamp = timestamp;
      this.lastValue = value;
      this.xFilter.y = value;
      this.dxFilter.y = 0;
      return value;
    }

    const derivative = (value - this.lastValue) / dtSeconds;
    const smoothedDerivative = this.dxFilter.filter(derivative, smoothingAlpha(this.derivativeCutoff, dtSeconds));
    const cutoff = this.minCutoff + this.beta * Math.abs(smoothedDerivative);
    const smoothed = this.xFilter.filter(value, smoothingAlpha(cutoff, dtSeconds));

    this.lastValue = value;
    this.lastTimestamp = timestamp;
    return smoothed;
  }

  reset() {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastValue = null;
    this.lastTimestamp = null;
  }
}

/** One Euro filter for 2D points. */
export class PointFilter {
  /**
   * @param {{minCutoff?: number, beta?: number, derivativeCutoff?: number}} [options]
   */
  constructor(options = {}) {
    this.x = new OneEuroFilter(options);
    this.y = new OneEuroFilter(options);
  }

  /**
   * @param {Vec2} point
   * @param {number} timestampMs
   * @returns {Vec2}
   */
  filter(point, timestampMs) {
    return { x: this.x.filter(point.x, timestampMs), y: this.y.filter(point.y, timestampMs) };
  }

  reset() {
    this.x.reset();
    this.y.reset();
  }
}

/**
 * Clamp a value into a range.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}
