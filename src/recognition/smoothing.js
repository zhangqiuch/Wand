/**
 * Corner-preserving trajectory smoothing.
 *
 * Wand-tip strokes arrive at 30-120 Hz with tracker jitter and occasional
 * single-frame spikes. A plain moving average removes the noise but also rounds
 * the sharp vertices that distinguish a triangle (Incendio), a Z
 * (Meteolojinx), a V (Wingardium Leviosa) and an M (Arresto Momentum).
 *
 * This module applies an arc-length Gaussian weighted average with two
 * safeguards:
 *   1. Macro corners are detected by fitting a direction to a window of
 *      samples on each side of a vertex. Fitting averages jitter out, so a
 *      one-frame spike cannot be mistaken for a corner.
 *   2. The average never reaches across a detected corner, and corner vertices
 *      plus stroke endpoints are pinned. Each straight segment is smoothed on
 *      its own, so the vertex stays sharp.
 *
 * The cleaned path is then resampled and fed to the DTW recognizer.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 */

const EPSILON = 1e-9;

/** Default parameters. Distances are in normalised screen units. */
export const SMOOTHING_DEFAULTS = {
  /** Heading change (radians) at which a vertex counts as a corner. */
  cornerAngle: 1.25,
  /** Median-filter radius applied before corner detection (removes spikes). */
  cornerPrefilterRadius: 2,
  /** Direction-fitting window on each side, as a fraction of the path bounding-box diagonal. */
  cornerWindowRatio: 0.16,
  /** Absolute bounds for that window, in screen units. */
  cornerWindowMin: 0.018,
  cornerWindowMax: 0.08,
  /** Corners closer than this (arc length) are merged. */
  cornerMergeRatio: 0.7,
  /** Gaussian support half-width, as a fraction of path length. */
  kernelRatio: 0.055,
  kernelMin: 0.008,
  kernelMax: 0.045,
  /** Number of smoothing passes. */
  passes: 2,
  /** Keep the first/last sample untouched. */
  preserveEndpoints: true,
};

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * Drop non-finite and near-duplicate consecutive samples.
 * @param {Vec2[]} points
 * @returns {Vec2[]}
 */
export function dedupePoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const prev = out[out.length - 1];
    if (prev) {
      const dx = point.x - prev.x;
      const dy = point.y - prev.y;
      if (dx * dx + dy * dy < 1e-10) continue;
    }
    out.push({ x: point.x, y: point.y });
  }
  return out;
}

/**
 * Remove isolated one-sample spikes. A spike is a point whose two neighbours
 * nearly coincide (the stroke doubles back on itself), which is never true for
 * a real gesture corner. Replacing the spike with the neighbour midpoint keeps
 * the rest of the stroke intact.
 * @param {Vec2[]} points
 * @param {{passes?: number, ratio?: number}} [options]
 * @returns {Vec2[]}
 */
export function despikePoints(points, options = {}) {
  const passes = Math.max(1, Math.min(3, Math.round(options.passes ?? 2)));
  const ratioLimit = options.ratio ?? 0.22;
  let current = points.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    const out = current.map((p) => ({ x: p.x, y: p.y }));
    for (let i = 1; i < current.length - 1; i++) {
      const a = current[i - 1];
      const b = current[i];
      const c = current[i + 1];
      const arm1 = Math.hypot(b.x - a.x, b.y - a.y);
      const arm2 = Math.hypot(c.x - b.x, c.y - b.y);
      const base = Math.hypot(c.x - a.x, c.y - a.y);
      if (arm1 < EPSILON || arm2 < EPSILON) continue;
      if (base / (arm1 + arm2) > ratioLimit) continue;
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      const deviation = Math.hypot(b.x - mid.x, b.y - mid.y);
      if (deviation < Math.max(0.012, Math.min(arm1, arm2) * 0.7)) continue;
      out[i] = mid;
      changed = true;
    }
    current = out;
    if (!changed) break;
  }
  return current;
}

/**
 * Median filter over a small index window. Used for corner detection only:
 * a median ignores a single-frame spike and damps jitter while keeping a step
 * (corner) in roughly the same place.
 * @param {Vec2[]} points
 * @param {number} radius
 * @returns {Vec2[]}
 */
function medianFilter(points, radius) {
  const r = Math.max(0, Math.round(radius));
  if (r <= 0 || points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const out = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const xs = [];
    const ys = [];
    for (let j = Math.max(0, i - r); j <= Math.min(points.length - 1, i + r); j++) {
      xs.push(points[j].x);
      ys.push(points[j].y);
    }
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    out[i] = { x: xs[xs.length >> 1], y: ys[ys.length >> 1] };
  }
  return out;
}

/**
 * Move a detected corner to the sharpest original sample nearby. The median
 * prefilter can shift a vertex by a sample or two; pinning the real apex keeps
 * the final smoothed path sharp.
 * @param {Vec2[]} points
 * @param {number} index
 * @param {number} radius
 * @returns {number}
 */
function refineCornerIndex(points, index, radius) {
  const lo = Math.max(1, index - radius);
  const hi = Math.min(points.length - 2, index + radius);
  let best = index;
  let bestTurn = -1;
  for (let i = lo; i <= hi; i++) {
    const ax = points[i].x - points[i - 1].x;
    const ay = points[i].y - points[i - 1].y;
    const bx = points[i + 1].x - points[i].x;
    const by = points[i + 1].y - points[i].y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < EPSILON || lb < EPSILON) continue;
    const turn = Math.acos(clamp((ax * bx + ay * by) / (la * lb), -1, 1));
    if (turn > bestTurn) {
      bestTurn = turn;
      best = i;
    }
  }
  return best;
}

/**
 * Cumulative arc length for a polyline.
 * @param {Vec2[]} points
 * @returns {number[]}
 */
function cumulativeLengths(points) {
  const cumulative = new Array(points.length);
  cumulative[0] = 0;
  for (let i = 1; i < points.length; i++) {
    cumulative[i] = cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return cumulative;
}

/**
 * Point at a given arc length along a polyline.
 * @param {Vec2[]} points
 * @param {number[]} cumulative
 * @param {number} distance
 * @returns {Vec2|null}
 */
function pointAtArc(points, cumulative, distance) {
  const total = cumulative[cumulative.length - 1];
  if (!Number.isFinite(total) || total < EPSILON) return null;
  const target = clamp(distance, 0, total);
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const index = Math.max(1, lo);
  const prev = points[index - 1];
  const next = points[index];
  const span = cumulative[index] - cumulative[index - 1];
  const t = span < EPSILON ? 0 : (target - cumulative[index - 1]) / span;
  return { x: prev.x + (next.x - prev.x) * t, y: prev.y + (next.y - prev.y) * t };
}

/**
 * Direction fitted to every sample whose arc position lies in [from, to].
 * A principle-axis fit is far less sensitive to per-sample jitter than a single
 * chord. The sign is aligned with the direction of travel.
 * @param {Vec2[]} points
 * @param {number[]} cumulative
 * @param {number} from
 * @param {number} to
 * @returns {Vec2|null}
 */
function fittedDirection(points, cumulative, from, to) {
  const total = cumulative[cumulative.length - 1];
  const startArc = Math.max(0, Math.min(total, from));
  const endArc = Math.max(startArc, Math.min(total, to));
  // Find the first sample at or after startArc.
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < startArc) lo = mid + 1;
    else hi = mid;
  }
  let first = lo;
  while (first > 0 && cumulative[first] > startArc) first--;
  const selected = [];
  for (let i = first; i < points.length && cumulative[i] <= endArc + EPSILON; i++) {
    if (cumulative[i] >= startArc - EPSILON) selected.push(points[i]);
  }
  if (selected.length < 2) return null;

  let meanX = 0;
  let meanY = 0;
  for (const p of selected) {
    meanX += p.x;
    meanY += p.y;
  }
  meanX /= selected.length;
  meanY /= selected.length;

  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const p of selected) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  const travelX = selected[selected.length - 1].x - selected[0].x;
  const travelY = selected[selected.length - 1].y - selected[0].y;
  if (dx * travelX + dy * travelY < 0) {
    dx = -dx;
    dy = -dy;
  }
  return { x: dx, y: dy };
}

/**
 * Find macro corners along a polyline.
 * @param {Vec2[]} points already de-duplicated, length >= 3
 * @param {Partial<typeof SMOOTHING_DEFAULTS>} [options]
 * @returns {number[]} sorted corner indices
 */
export function findCorners(points, options = {}) {
  const settings = { ...SMOOTHING_DEFAULTS, ...options };
  if (!Array.isArray(points) || points.length < 3) return [];
  const probe = medianFilter(despikePoints(points), settings.cornerPrefilterRadius ?? 2);
  const cumulative = cumulativeLengths(probe);
  const total = cumulative[cumulative.length - 1];
  if (total < EPSILON) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of probe) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const span = Math.hypot(maxX - minX, maxY - minY);
  const window = clamp(span * settings.cornerWindowRatio, settings.cornerWindowMin, settings.cornerWindowMax);
  const mergeDistance = window * settings.cornerMergeRatio;

  /** @type {{index: number, turn: number}[]} */
  const candidates = [];
  for (let i = 1; i < points.length - 1; i++) {
    const before = fittedDirection(probe, cumulative, cumulative[i] - window, cumulative[i]);
    const after = fittedDirection(probe, cumulative, cumulative[i], cumulative[i] + window);
    if (!before || !after) continue;
    const dot = clamp(before.x * after.x + before.y * after.y, -1, 1);
    const turn = Math.acos(dot);
    if (turn >= settings.cornerAngle) {
      const refined = refineCornerIndex(points, i, Math.max(1, Math.round(settings.cornerPrefilterRadius ?? 2)));
      candidates.push({ index: refined, turn });
    }
  }
  candidates.sort((a, b) => b.turn - a.turn);
  const originalCumulative = cumulativeLengths(points);

  const accepted = [];
  for (const candidate of candidates) {
    const distance = originalCumulative[candidate.index];
    let tooClose = false;
    for (const index of accepted) {
      if (Math.abs(originalCumulative[index] - distance) < mergeDistance) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) accepted.push(candidate.index);
  }
  accepted.sort((a, b) => a - b);
  return accepted;
}

/**
 * One weighted-average pass that cannot cross a pinned corner.
 * @param {Vec2[]} points
 * @param {number[]} cumulative
 * @param {Set<number>} cornerSet
 * @param {number} radius
 * @param {boolean} preserveEndpoints
 * @returns {Vec2[]}
 */
function smoothOnce(points, cumulative, cornerSet, radius, preserveEndpoints) {
  const n = points.length;
  const out = points.map((p) => ({ x: p.x, y: p.y }));
  const sigma = Math.max(1e-4, radius * 0.55);
  const inv2Sigma2 = 1 / (2 * sigma * sigma);

  for (let i = 0; i < n; i++) {
    if (cornerSet.has(i)) continue;
    if (preserveEndpoints && (i === 0 || i === n - 1)) continue;

    let sumX = 0;
    let sumY = 0;
    let sumW = 0;

    // Walk left, stopping before a corner so the two sides stay independent.
    for (let j = i; j >= 0; j--) {
      if (j !== i && cornerSet.has(j)) break;
      const distance = cumulative[i] - cumulative[j];
      if (distance > radius) break;
      const weight = Math.exp(-distance * distance * inv2Sigma2);
      sumX += points[j].x * weight;
      sumY += points[j].y * weight;
      sumW += weight;
    }
    // Walk right.
    for (let j = i + 1; j < n; j++) {
      if (cornerSet.has(j)) break;
      const distance = cumulative[j] - cumulative[i];
      if (distance > radius) break;
      const weight = Math.exp(-distance * distance * inv2Sigma2);
      sumX += points[j].x * weight;
      sumY += points[j].y * weight;
      sumW += weight;
    }

    if (sumW > EPSILON) out[i] = { x: sumX / sumW, y: sumY / sumW };
  }
  return out;
}

/**
 * Smooth a wand-tip stroke while keeping the sharp vertices that identify
 * spell gestures. The input is never mutated.
 * @param {Vec2[]} path raw stroke samples in screen-normalised coordinates
 * @param {Partial<typeof SMOOTHING_DEFAULTS>} [options]
 * @returns {Vec2[]} smoothed path (same endpoints)
 */
export function smoothPath(path, options = {}) {
  const settings = { ...SMOOTHING_DEFAULTS, ...options };
  const points = despikePoints(dedupePoints(path));
  if (points.length < 3) return points;

  const total = cumulativeLengths(points)[points.length - 1];
  if (!Number.isFinite(total) || total < EPSILON) return points;

  const corners = findCorners(points, settings);
  const cornerSet = new Set(corners);
  const radius = clamp(total * settings.kernelRatio, settings.kernelMin, settings.kernelMax);
  const passes = Math.max(1, Math.min(4, Math.round(settings.passes)));

  let current = points;
  let cumulative = cumulativeLengths(current);
  for (let pass = 0; pass < passes; pass++) {
    current = smoothOnce(current, cumulative, cornerSet, radius, settings.preserveEndpoints);
    cumulative = cumulativeLengths(current);
  }
  return current;
}