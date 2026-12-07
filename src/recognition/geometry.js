/** @typedef {import('../types.js').Vec2} Vec2 */

/** @param {Vec2} a @param {Vec2} b @returns {number} */
export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** @param {Vec2} v @returns {number} */
export function vectorLength(v) {
  return Math.hypot(v.x, v.y);
}

/** @param {Vec2} v @returns {Vec2} */
export function normalize(v) {
  const len = vectorLength(v) || 1;
  return { x: v.x / len, y: v.y / len };
}

/** @param {Vec2} a @param {Vec2} b @returns {number} */
export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

/** @param {Vec2} v @returns {Vec2} */
export function perpendicular(v) {
  return { x: -v.y, y: v.x };
}

/** @param {Vec2[]} points @returns {Vec2} */
export function centroid(points) {
  if (!points.length) return { x: 0, y: 0 };
  let x = 0, y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

/** @param {number} v @param {number} min @param {number} max @returns {number} */
export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** @param {number} a @param {number} b @param {number} t @returns {number} */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}
