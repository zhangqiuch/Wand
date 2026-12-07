/**
 * Small allocation-free math helpers shared by the browser FX layer.
 * @module fx/utils
 */
import * as THREE from 'three';

export const TAU = Math.PI * 2;

/**
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Hermite smoothstep.
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} x
 * @returns {number}
 */
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/** @param {number} t @returns {number} */
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
/** @param {number} t @returns {number} */
export const easeInCubic = (t) => t * t * t;
/** @param {number} t @returns {number} */
export const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
/** @param {number} t @returns {number} */
export const easeInOutSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));

/**
 * Random float in [min, max).
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function rand(min, max) {
  return min + Math.random() * (max - min);
}

/** @returns {number} */
export function randomSign() {
  return Math.random() < 0.5 ? -1 : 1;
}

/**
 * Deterministic hash in [0, 1); useful for per-index pseudo-random values.
 * @param {number} n
 * @returns {number}
 */
export function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * @param {string|number|THREE.Color} value
 * @returns {THREE.Color}
 */
export function makeColor(value) {
  return value instanceof THREE.Color ? value.clone() : new THREE.Color(value);
}

/**
 * Convert normalized screen coordinates (x 0..1 left->right, y 0..1 top->bottom)
 * into world coordinates of the stage. World height is always 1 unit.
 * @param {number} x
 * @param {number} y
 * @param {number} worldWidth
 * @returns {{x:number, y:number}}
 */
export function screenToWorld(x, y, worldWidth) {
  return { x: (x - 0.5) * worldWidth, y: 0.5 - y };
}

/**
 * Normalized progress of a phase inside a 0..1 timeline.
 * @param {number} p
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
export function phase(p, start, end) {
  return smoothstep(start, end, p);
}

/**
 * Envelope that eases in, sustains, and eases out.
 * @param {number} p 0..1
 * @param {number} inStart
 * @param {number} inEnd
 * @param {number} outStart
 * @param {number} outEnd
 * @returns {number}
 */
export function envelope(p, inStart, inEnd, outStart, outEnd) {
  return smoothstep(inStart, inEnd, p) * (1 - smoothstep(outStart, outEnd, p));
}

/**
 * Write a cubic bezier point into a reusable target object.
 * @param {{x:number,y:number}} p0
 * @param {{x:number,y:number}} p1
 * @param {{x:number,y:number}} p2
 * @param {{x:number,y:number}} p3
 * @param {number} t
 * @param {{x:number,y:number}} out
 * @returns {{x:number,y:number}}
 */
export function cubicPoint(p0, p1, p2, p3, t, out) {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  out.x = a * p0.x + b * p1.x + c * p2.x + d * p3.x;
  out.y = a * p0.y + b * p1.y + c * p2.y + d * p3.y;
  return out;
}

/**
 * Cheap 1D value noise, used for wobble / flicker.
 * @param {number} x
 * @param {number} seed
 * @returns {number}
 */
export function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash01(i + seed * 57.0), hash01(i + 1 + seed * 57.0), u);
}
