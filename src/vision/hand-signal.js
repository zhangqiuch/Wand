/**
 * Pure geometric analysis of the "signal hand": the left hand raised with an
 * open palm facing the camera.
 *
 * MediaPipe gives 21 landmarks with x/y normalised to the image and z in roughly
 * image-width units (smaller = closer to the camera). We use:
 *   - finger straightness + reach to decide whether the hand is open,
 *   - the palm-plane normal and the fingertip/wrist depth difference to decide
 *     whether the palm (not the back of the hand) faces the camera.
 *
 * The module is deliberately DOM-free so it can be unit tested and tuned.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 * @typedef {{x:number,y:number,z?:number}} Landmark
 */

import { HAND_LANDMARK } from './wand-tip.js';

const EPSILON = 1e-9;

/** Finger chains used for the open-palm test. */
const FINGERS = [
  { name: 'index', mcp: HAND_LANDMARK.INDEX_MCP, pip: HAND_LANDMARK.INDEX_PIP, tip: HAND_LANDMARK.INDEX_TIP },
  { name: 'middle', mcp: HAND_LANDMARK.MIDDLE_MCP, pip: HAND_LANDMARK.MIDDLE_PIP, tip: HAND_LANDMARK.MIDDLE_TIP },
  { name: 'ring', mcp: 13, pip: 14, tip: 16 },
  { name: 'pinky', mcp: HAND_LANDMARK.PINKY_MCP, pip: 18, tip: 20 },
];

/** Tunable thresholds. Kept in one place so camera conditions can be adjusted. */
export const SIGNAL_TUNING = {
  /** Minimum angle at the PIP for a straight finger, radians. */
  fingerAngle: 2.35,
  /** Minimum wrist->tip / wrist->PIP reach ratio for an extended finger. */
  fingerReach: 1.08,
  /** Fraction of the four non-thumb fingers that must be extended. */
  openScore: 0.75,
  /** Facing score above which the palm is considered camera-facing. */
  facingScore: 0.12,
  /** Weight of the palm-normal term in the facing score. */
  normalWeight: 0.9,
  /** Weight of the fingertip-depth term in the facing score. */
  depthWeight: 0.35,
};

/**
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Aspect-corrected 2D distance (x is stretched by the video aspect).
 * @param {Landmark} a
 * @param {Landmark} b
 * @param {number} aspect
 * @returns {number}
 */
function distance2D(a, b, aspect) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * Angle at b between b->a and b->c, aspect-corrected.
 * @param {Landmark} a
 * @param {Landmark} b
 * @param {Landmark} c
 * @param {number} aspect
 * @returns {number} radians, 0..PI
 */
function angleAt(a, b, c, aspect) {
  const ax = (a.x - b.x) * aspect;
  const ay = a.y - b.y;
  const cx = (c.x - b.x) * aspect;
  const cy = c.y - b.y;
  const la = Math.hypot(ax, ay);
  const lc = Math.hypot(cx, cy);
  if (la < EPSILON || lc < EPSILON) return 0;
  return Math.acos(clamp((ax * cx + ay * cy) / (la * lc), -1, 1));
}

/**
 * @param {Landmark[]} landmarks
 * @param {{mcp:number,pip:number,tip:number}} finger
 * @param {number} aspect
 * @returns {{extended: boolean, angle: number, reach: number}}
 */
function inspectFinger(landmarks, finger, aspect) {
  const wrist = landmarks[HAND_LANDMARK.WRIST];
  const mcp = landmarks[finger.mcp];
  const pip = landmarks[finger.pip];
  const tip = landmarks[finger.tip];
  if (!wrist || !mcp || !pip || !tip) return { extended: false, angle: 0, reach: 0 };
  const angle = angleAt(mcp, pip, tip, aspect);
  const reach = distance2D(wrist, tip, aspect) / Math.max(EPSILON, distance2D(wrist, pip, aspect));
  return {
    extended: angle >= SIGNAL_TUNING.fingerAngle && reach >= SIGNAL_TUNING.fingerReach,
    angle,
    reach,
  };
}

/**
 * @param {Landmark[]} landmarks
 * @param {number} aspect
 * @returns {boolean}
 */
function thumbExtended(landmarks, aspect) {
  const mcp = landmarks[HAND_LANDMARK.THUMB_MCP];
  const ip = landmarks[HAND_LANDMARK.THUMB_IP];
  const tip = landmarks[HAND_LANDMARK.THUMB_TIP];
  if (!mcp || !ip || !tip) return false;
  const angle = angleAt(mcp, ip, tip, aspect);
  return angle >= 2.1;
}

/**
 * Analyse the signal hand.
 * @param {Landmark[]} landmarks raw MediaPipe landmarks (not mirrored)
 * @param {number} aspect video width / height
 * @param {'left'|'right'} [side] anatomical side; the caller knows it from position
 * @returns {{
 *   open: boolean,
 *   facing: boolean,
 *   openScore: number,
 *   facingScore: number,
 *   normalScore: number,
 *   depthScore: number,
 *   extendedCount: number,
 *   thumb: boolean,
 *   fingers: Record<string, {extended:boolean, angle:number, reach:number}>
 * }}
 */
export function analyzeSignalHand(landmarks, aspect = 16 / 9, side = 'left') {
  const emptyFingers = Object.fromEntries(FINGERS.map((finger) => [finger.name, { extended: false, angle: 0, reach: 0 }]));
  if (!Array.isArray(landmarks) || landmarks.length < 21) {
    return {
      open: false,
      facing: false,
      openScore: 0,
      facingScore: 0,
      normalScore: 0,
      depthScore: 0,
      extendedCount: 0,
      thumb: false,
      fingers: emptyFingers,
    };
  }

  const fingers = {};
  let extendedCount = 0;
  for (const finger of FINGERS) {
    const result = inspectFinger(landmarks, finger, aspect);
    fingers[finger.name] = result;
    if (result.extended) extendedCount += 1;
  }
  const thumb = thumbExtended(landmarks, aspect);
  const openScore = extendedCount / FINGERS.length;

  const wrist = landmarks[HAND_LANDMARK.WRIST];
  const indexMcp = landmarks[HAND_LANDMARK.INDEX_MCP];
  const middleMcp = landmarks[HAND_LANDMARK.MIDDLE_MCP];
  const pinkyMcp = landmarks[HAND_LANDMARK.PINKY_MCP];
  const indexTip = landmarks[HAND_LANDMARK.INDEX_TIP];
  const middleTip = landmarks[HAND_LANDMARK.MIDDLE_TIP];

  let normalScore = 0;
  let depthScore = 0;
  if (wrist && indexMcp && middleMcp && pinkyMcp && indexTip && middleTip) {
    const v1 = {
      x: (indexMcp.x - wrist.x) * aspect,
      y: indexMcp.y - wrist.y,
      z: (indexMcp.z || 0) - (wrist.z || 0),
    };
    const v2 = {
      x: (pinkyMcp.x - wrist.x) * aspect,
      y: pinkyMcp.y - wrist.y,
      z: (pinkyMcp.z || 0) - (wrist.z || 0),
    };
    const nx = v1.y * v2.z - v1.z * v2.y;
    const ny = v1.z * v2.x - v1.x * v2.z;
    const nz = v1.x * v2.y - v1.y * v2.x;
    const normalLength = Math.hypot(nx, ny, nz);
    const palmScale = Math.max(0.012, distance2D(wrist, middleMcp, aspect));
    if (normalLength > EPSILON) {
      // In image space, a left palm facing the camera has a positive normal z;
      // a right palm is mirrored, so the sign flips.
      const rawNormal = nz / normalLength;
      normalScore = side === 'left' ? rawNormal : -rawNormal;
    }
    const tipZ = ((indexTip.z || 0) + (middleTip.z || 0)) / 2;
    depthScore = clamp(((wrist.z || 0) - tipZ) / Math.max(0.015, palmScale * 0.6), -3, 3);
  }

  const facingScore = normalScore * SIGNAL_TUNING.normalWeight + depthScore * SIGNAL_TUNING.depthWeight;
  return {
    open: openScore >= SIGNAL_TUNING.openScore,
    facing: openScore >= SIGNAL_TUNING.openScore && facingScore > SIGNAL_TUNING.facingScore,
    openScore,
    facingScore,
    normalScore,
    depthScore,
    extendedCount,
    thumb,
    fingers,
  };
}
