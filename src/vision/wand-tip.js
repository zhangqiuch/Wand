/**
 * Hand landmark interpretation: mirrored screen coordinates, palm centre,
 * palm scale, index straightness and the virtual wand tip.
 *
 * First-generation wands have no markers, so the tip is an estimate:
 *  - if the index finger points, extrapolate along indexTip-indexPip by about
 *    1.8-2.1 x handScale (wrist -> middleMCP);
 *  - if the index is curled, fall back to the palm long axis (wrist -> middleMCP).
 *
 * Recognition uses the tip trail; the palm centre remains available as a
 * fallback and for debug. The shorter extrapolation deliberately trades a
 * little visual length for much lower angular wobble when the wrist rotates.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 */

/** Landmark indices from the MediaPipe hand model (21 points). */
export const HAND_LANDMARK = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  PINKY_MCP: 17,
};

/** Default aspect ratio used before the video reports its real size. */
export const DEFAULT_ASPECT = 16 / 9;

/**
 * Mirror normalised image landmarks into screen-normalised coordinates.
 * The camera preview is CSS-mirrored, so x is flipped once here and every
 * consumer can draw in plain screen space.
 * @param {{x: number, y: number, z?: number}[]} landmarks
 * @returns {Vec2[]}
 */
export function mirrorLandmarks(landmarks) {
  const out = [];
  for (const lm of landmarks) {
    out.push({ x: 1 - lm.x, y: lm.y });
  }
  return out;
}

/**
 * @param {Vec2} a
 * @param {Vec2} b
 * @returns {number}
 */
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Palm centre as a weighted average of the wrist and the four finger bases.
 * @param {Vec2[]} points mirrored landmarks
 * @returns {Vec2}
 */
export function palmCenterOf(points) {
  const ids = [HAND_LANDMARK.WRIST, HAND_LANDMARK.INDEX_MCP, HAND_LANDMARK.MIDDLE_MCP, HAND_LANDMARK.RING_MCP, HAND_LANDMARK.PINKY_MCP];
  let x = 0;
  let y = 0;
  let weightSum = 0;
  for (const id of ids) {
    const p = points[id];
    if (!p) continue;
    const weight = id === HAND_LANDMARK.WRIST ? 1.2 : 1;
    x += p.x * weight;
    y += p.y * weight;
    weightSum += weight;
  }
  return weightSum ? { x: x / weightSum, y: y / weightSum } : { x: 0.5, y: 0.5 };
}

/**
 * Palm size expressed as a fraction of screen height (wrist -> middleMCP,
 * aspect-corrected so horizontal and vertical hands give a comparable scale).
 * @param {Vec2[]} points mirrored landmarks
 * @param {number} aspect video width / height
 * @returns {number}
 */
export function palmScaleOf(points, aspect = DEFAULT_ASPECT) {
  const wrist = points[HAND_LANDMARK.WRIST];
  const middleMcp = points[HAND_LANDMARK.MIDDLE_MCP];
  if (!wrist || !middleMcp) return 0.05;
  const dx = (middleMcp.x - wrist.x) * aspect;
  const dy = middleMcp.y - wrist.y;
  const scale = Math.hypot(dx, dy);
  return Number.isFinite(scale) ? scale : 0.05;
}

/**
 * 0 = index curled, 1 = index fully extended and pointing.
 * @param {Vec2[]} points mirrored landmarks
 * @param {number} aspect
 * @returns {number}
 */
export function indexStraightness(points, aspect = DEFAULT_ASPECT) {
  const mcp = points[HAND_LANDMARK.INDEX_MCP];
  const pip = points[HAND_LANDMARK.INDEX_PIP];
  const tip = points[HAND_LANDMARK.INDEX_TIP];
  if (!mcp || !pip || !tip) return 0;
  const ax = (pip.x - mcp.x) * aspect;
  const ay = pip.y - mcp.y;
  const bx = (tip.x - pip.x) * aspect;
  const by = tip.y - pip.y;
  const aLen = Math.hypot(ax, ay);
  const bLen = Math.hypot(bx, by);
  if (aLen < 1e-6 || bLen < 1e-6) return 0;
  const cos = (ax * bx + ay * by) / (aLen * bLen);
  // Extension ratio: a bent finger folds the tip back towards the MCP.
  const reach = Math.hypot((tip.x - mcp.x) * aspect, tip.y - mcp.y) / Math.max(1e-6, aLen);
  const angleScore = Math.max(0, Math.min(1, (cos - 0.55) / 0.4));
  const reachScore = Math.max(0, Math.min(1, (reach - 1.05) / 0.5));
  return angleScore * reachScore;
}

/**
 * Estimate the virtual wand tip.
 * @param {Vec2[]} points mirrored landmarks
 * @param {Vec2} palmCenter
 * @param {number} handScale fraction of screen height
 * @param {number} [aspect]
 * @returns {{wandTip: Vec2, straightness: number, mode: 'index'|'palm', direction: Vec2}}
 */
export function estimateWandTip(points, palmCenter, handScale, aspect = DEFAULT_ASPECT) {
  const wrist = points[HAND_LANDMARK.WRIST] || palmCenter;
  const indexMcp = points[HAND_LANDMARK.INDEX_MCP] || palmCenter;
  const indexPip = points[HAND_LANDMARK.INDEX_PIP] || indexMcp;
  const indexTip = points[HAND_LANDMARK.INDEX_TIP] || indexPip;
  const middleMcp = points[HAND_LANDMARK.MIDDLE_MCP] || indexMcp;

  const straightness = indexStraightness(points, aspect);

  // Direction in aspect-corrected space so a horizontal wand is not shortened.
  let ix = (indexTip.x - indexPip.x) * aspect;
  let iy = indexTip.y - indexPip.y;
  let iLen = Math.hypot(ix, iy);
  if (iLen < 1e-6) {
    ix = (indexTip.x - indexMcp.x) * aspect;
    iy = indexTip.y - indexMcp.y;
    iLen = Math.hypot(ix, iy) || 1;
  }
  const indexDir = { x: ix / iLen, y: iy / iLen };

  let px = (middleMcp.x - wrist.x) * aspect;
  let py = middleMcp.y - wrist.y;
  const pLen = Math.hypot(px, py) || 1;
  const palmDir = { x: px / pLen, y: py / pLen };

  // Blend towards the palm axis when the index is curled, avoiding pops.
  const palmWeight = 0.85 * (1 - straightness);
  const dir = {
    x: indexDir.x * (1 - palmWeight) + palmDir.x * palmWeight,
    y: indexDir.y * (1 - palmWeight) + palmDir.y * palmWeight,
  };
  const dirLength = Math.hypot(dir.x, dir.y) || 1;
  dir.x /= dirLength;
  dir.y /= dirLength;

  const baseWeight = 1 - 0.85 * (1 - straightness);
  const baseX = palmCenter.x * (1 - baseWeight) + indexTip.x * baseWeight;
  const baseY = palmCenter.y * (1 - baseWeight) + indexTip.y * baseWeight;

  // Wand length: 1.8 (curled) .. 2.1 (extended) palm sizes past the index tip.
  // Shorter than the physical wand on purpose: angular error is amplified by
  // the extrapolation length, and recognition is scale-invariant anyway.
  const tipLength = handScale * (1.8 + 0.3 * straightness);
  const tipAspectX = baseX * aspect + dir.x * tipLength;
  const tipAspectY = baseY + dir.y * tipLength;
  const wandTip = {
    x: tipAspectX / aspect,
    y: tipAspectY,
  };

  return { wandTip, straightness, mode: straightness >= 0.5 ? 'index' : 'palm', direction: dir };
}

/**
 * Convert a normalised landmark result into the visual hand sample (no
 * smoothing). Callers add confidence and temporal smoothing.
 * @param {{x: number, y: number, z?: number}[]} landmarks raw MediaPipe normalised landmarks
 * @param {number} [aspect]
 * @returns {{palmCenter: Vec2, indexTip: Vec2, handScale: number, straightness: number, wandTip: Vec2, wandMode: 'index'|'palm', landmarks: Vec2[]}}
 */
export function sampleHand(landmarks, aspect = DEFAULT_ASPECT) {
  const points = mirrorLandmarks(landmarks);
  const palmCenter = palmCenterOf(points);
  const handScale = palmScaleOf(points, aspect);
  const { wandTip, straightness, mode } = estimateWandTip(points, palmCenter, handScale, aspect);
  return {
    palmCenter,
    indexTip: points[HAND_LANDMARK.INDEX_TIP] || palmCenter,
    handScale,
    straightness,
    wandTip,
    wandMode: mode,
    landmarks: points,
  };
}