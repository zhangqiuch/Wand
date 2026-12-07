/**
 * Path geometry helpers for gesture recognition.
 *
 * All points are Vec2 in screen-normalized coordinates (x 0..1 left->right,
 * y 0..1 top->bottom). Recognizer paths are cleaned up in three steps:
 *   0. corner-preserving smoothing (see smoothing.js), applied by the recognizer
 *      before this module resamples the stroke,
 *   1. arc-length resampling to a fixed number of points,
 *   2. translation to the centroid and isotropic scale normalization
 *      (direction and aspect ratio are preserved, no rotation normalization),
 *   3. direction-augmented features for DTW matching.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 * @typedef {{points: Vec2[], centroid: Vec2, scale: number, rmsRadius: number}} NormalizedPath
 */

const EPSILON = 1e-9;

/**
 * Total arc length of a polyline.
 * @param {Vec2[]} points
 * @returns {number}
 */
export function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

/**
 * Legacy light 3-point moving average. Recognition now uses smoothPath() from
 * smoothing.js, which removes spikes and protects sharp corners; this helper is
 * kept for compatibility with external callers.
 * @param {Vec2[]} points
 * @param {number} [strength] neighbour weight, 0..0.5
 * @returns {Vec2[]}
 */
export function denoisePath(points, strength = 0.22) {
  if (!Array.isArray(points) || points.length < 3) return Array.isArray(points) ? points.slice() : [];
  const s = Math.max(0, Math.min(0.45, strength));
  const out = points.map((p) => ({ x: p.x, y: p.y }));
  for (let i = 1; i < points.length - 1; i++) {
    out[i].x = points[i].x * (1 - 2 * s) + points[i - 1].x * s + points[i + 1].x * s;
    out[i].y = points[i].y * (1 - 2 * s) + points[i - 1].y * s + points[i + 1].y * s;
  }
  return out;
}

/**
 * Resample a path to a fixed number of points evenly spaced along arc length.
 * Duplicate points are tolerated; a degenerate path returns its input points.
 * @param {Vec2[]} points
 * @param {number} [count]
 * @returns {Vec2[]}
 */
export function resampleByLength(points, count = 48) {
  const n = Math.max(2, Math.floor(count));
  if (!Array.isArray(points) || points.length < 2) return (points || []).slice();

  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < EPSILON) return points.slice(0, n);

  const out = [];
  let segment = 1;
  for (let i = 0; i < n; i++) {
    const target = (i / (n - 1)) * total;
    while (segment < cumulative.length - 1 && cumulative[segment] < target) segment++;
    const segLength = cumulative[segment] - cumulative[segment - 1];
    const t = segLength < EPSILON ? 0 : (target - cumulative[segment - 1]) / segLength;
    const prev = points[segment - 1];
    const next = points[segment];
    out.push({ x: prev.x + (next.x - prev.x) * t, y: prev.y + (next.y - prev.y) * t });
  }
  return out;
}

/**
 * Resample, centre and isotropically scale a path so that its RMS radius is 1.
 * Scaling is isotropic (aspect ratio kept) and no rotation is applied, because
 * up/down/left/right carry meaning for spell gestures.
 * @param {Vec2[]} points
 * @param {number} [count]
 * @returns {NormalizedPath|null} null for degenerate paths
 */
export function normalizePath(points, count = 48) {
  const resampled = resampleByLength(points, count);
  if (resampled.length < 2) return null;

  let cx = 0;
  let cy = 0;
  for (const p of resampled) {
    cx += p.x;
    cy += p.y;
  }
  cx /= resampled.length;
  cy /= resampled.length;

  let sumSquares = 0;
  for (const p of resampled) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sumSquares += dx * dx + dy * dy;
  }
  const rms = Math.sqrt(sumSquares / resampled.length);
  if (!Number.isFinite(rms) || rms < EPSILON) return null;

  const scale = 1 / rms;
  const normalized = resampled.map((p) => ({ x: (p.x - cx) * scale, y: (p.y - cy) * scale }));
  return { points: normalized, centroid: { x: cx, y: cy }, scale, rmsRadius: rms };
}

/**
 * Unit tangents along a normalized path, lightly smoothed to damp keyboard
 * jitter. Endpoints use a one-sided difference.
 * @param {Vec2[]} points
 * @returns {Vec2[]}
 */
export function pathTangents(points) {
  const n = points.length;
  const raw = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < EPSILON) {
      // Reuse the nearest valid neighbour direction instead of dropping to zero.
      dx = 0;
      dy = 0;
      for (let k = 1; k < n && Math.hypot(dx, dy) < EPSILON; k++) {
        const a = points[Math.max(0, i - k)];
        const b = points[Math.min(n - 1, i + k)];
        dx = b.x - a.x;
        dy = b.y - a.y;
      }
    }
    const len = Math.hypot(dx, dy) || 1;
    raw[i] = { x: dx / len, y: dy / len };
  }

  const smoothed = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = raw[Math.max(0, i - 1)];
    const b = raw[i];
    const c = raw[Math.min(n - 1, i + 1)];
    let x = a.x * 0.25 + b.x * 0.5 + c.x * 0.25;
    let y = a.y * 0.25 + b.y * 0.5 + c.y * 0.25;
    const len = Math.hypot(x, y);
    if (len < EPSILON) {
      x = b.x;
      y = b.y;
    } else {
      x /= len;
      y /= len;
    }
    smoothed[i] = { x, y };
  }
  return smoothed;
}

/**
 * Build a flat feature vector [x, y, w*tx, w*ty, ...] for DTW. The tangent
 * terms add direction sensitivity (for example the up-tick of Lumos versus the
 * down-tick of Alohomora) while position stays dominant.
 * @param {Vec2[]} normalizedPoints
 * @param {number} tangentWeight
 * @returns {{features: Float64Array, count: number}}
 */
export function buildFeatures(normalizedPoints, tangentWeight = 0.45) {
  const tangents = pathTangents(normalizedPoints);
  const count = normalizedPoints.length;
  const features = new Float64Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = normalizedPoints[i];
    const t = tangents[i];
    features[i * 4] = p.x;
    features[i * 4 + 1] = p.y;
    features[i * 4 + 2] = t.x * tangentWeight;
    features[i * 4 + 3] = t.y * tangentWeight;
  }
  return { features, count };
}

/**
 * Wrap-aware DTW distance between two feature vectors. Both sequences use the
 * same point count; a Sakoe-Chiba style window keeps warping local.
 * @param {Float64Array} a
 * @param {Float64Array} b
 * @param {number} [windowRatio] maximum |i-j| as a fraction of the sequence length
 * @returns {number} mean per-step cost (0 = identical)
 */
export function dtwDistance(a, b, windowRatio = 0.25) {
  const n = a.length / 4;
  const m = b.length / 4;
  if (!n || !m) return Infinity;

  const window = Math.max(4, Math.round(Math.max(n, m) * windowRatio));
  const prev = new Float64Array(m + 1);
  const curr = new Float64Array(m + 1);
  prev.fill(Infinity);
  prev[0] = 0;

  for (let i = 1; i <= n; i++) {
    curr[0] = Infinity;
    const lo = Math.max(1, i - window);
    const hi = Math.min(m, i + window);
    for (let j = 1; j <= m; j++) {
      if (j < lo || j > hi) {
        curr[j] = Infinity;
        continue;
      }
      const ai = (i - 1) * 4;
      const bj = (j - 1) * 4;
      const dx = a[ai] - b[bj];
      const dy = a[ai + 1] - b[bj + 1];
      const dtx = a[ai + 2] - b[bj + 2];
      const dty = a[ai + 3] - b[bj + 3];
      const cost = Math.sqrt(dx * dx + dy * dy + dtx * dtx + dty * dty);
      const best = Math.min(prev[j], curr[j - 1], prev[j - 1]);
      curr[j] = best === Infinity ? Infinity : cost + best;
    }
    for (let j = 0; j <= m; j++) prev[j] = curr[j];
  }

  const total = prev[m];
  if (!Number.isFinite(total)) return Infinity;
  return total / (n + m);
}

/**
 * Mean per-point distance with fixed arc-length correspondence ("$1 style").
 * Complements DTW: DTW tolerates repacing, this term keeps the overall shape
 * honest so a wandering path cannot be warped into a template for free.
 * @param {Float64Array} a feature vector from buildFeatures
 * @param {Float64Array} b feature vector from buildFeatures
 * @returns {number}
 */
export function fixedDistance(a, b) {
  const count = Math.min(a.length, b.length) / 4;
  if (!count) return Infinity;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const ai = i * 4;
    const dx = a[ai] - b[ai];
    const dy = a[ai + 1] - b[ai + 1];
    const dtx = a[ai + 2] - b[ai + 2];
    const dty = a[ai + 3] - b[ai + 3];
    sum += Math.sqrt(dx * dx + dy * dy + dtx * dtx + dty * dty);
  }
  return sum / count;
}

/**
 * Mean turning disagreement between two paths, in 0..1 (0 = same headings,
 * 1 = opposite headings at every sample). Direction is meaningful for wand
 * gestures, so this term separates e.g. a circle finished with an upward flick
 * from the same circle finished downward.
 * @param {Vec2[]} a normalized path points
 * @param {Vec2[]} b normalized path points
 * @returns {number}
 */
export function tangentDistance(a, b) {
  const count = Math.min(a.length, b.length);
  if (!count) return 1;
  const ta = pathTangents(a);
  const tb = pathTangents(b);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const dotProduct = ta[i].x * tb[i].x + ta[i].y * tb[i].y;
    sum += Math.acos(Math.max(-1, Math.min(1, dotProduct))) / Math.PI;
  }
  return sum / count;
}

/**
 * Extract a sub-path by normalized arc-length fraction [startFrac, endFrac].
 * @param {Vec2[]} points
 * @param {number} startFrac
 * @param {number} endFrac
 * @returns {Vec2[]}
 */
export function slicePath(points, startFrac, endFrac) {
  const length = pathLength(points);
  if (length < EPSILON) return points.slice();
  const from = Math.max(0, Math.min(1, startFrac)) * length;
  const to = Math.max(from + EPSILON, Math.max(0, Math.min(1, endFrac)) * length);
  const out = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const segLength = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    const segStart = walked;
    const segEnd = walked + segLength;
    if (segEnd >= from && segStart <= to) {
      const localFrom = Math.max(from, segStart);
      const localTo = Math.min(to, segEnd);
      const t0 = segLength < EPSILON ? 0 : (localFrom - segStart) / segLength;
      const t1 = segLength < EPSILON ? 0 : (localTo - segStart) / segLength;
      const pt = points[i - 1];
      const nt = points[i];
      if (!out.length) {
        out.push({ x: pt.x + (nt.x - pt.x) * t0, y: pt.y + (nt.y - pt.y) * t0 });
      }
      out.push({ x: pt.x + (nt.x - pt.x) * t1, y: pt.y + (nt.y - pt.y) * t1 });
    }
    walked = segEnd;
  }
  return out.length >= 2 ? out : points.slice();
}

/**
 * Prepend a short lead-in along the initial direction, simulating a stroke
 * whose start point sits slightly earlier than the template.
 * @param {Vec2[]} points
 * @param {number} [fraction] lead-in length as a fraction of total path length
 * @returns {Vec2[]}
 */
export function extendPathStart(points, fraction = 0.06) {
  if (points.length < 2) return points.slice();
  const length = pathLength(points);
  if (length < EPSILON) return points.slice();
  const first = points[0];
  const next = points[1];
  const dx = first.x - next.x;
  const dy = first.y - next.y;
  const len = Math.hypot(dx, dy) || 1;
  const step = length * fraction;
  const out = [
    { x: first.x + (dx / len) * step, y: first.y + (dy / len) * step },
    { x: first.x + (dx / len) * step * 0.5, y: first.y + (dy / len) * step * 0.5 },
  ];
  return out.concat(points);
}

/**
 * Clamp helper local to this module.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clampNumber(v, min, max) {
  return Math.max(min, Math.min(max, v));
}