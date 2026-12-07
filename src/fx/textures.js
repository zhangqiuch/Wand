/**
 * Runtime-generated CanvasTextures for the FX layer. No external image assets.
 * @module fx/textures
 */
import * as THREE from 'three';
import { TAU, rand } from './utils.js';
import { createParchmentTexture } from './parchment.js';

/** Atlas cell indices, 4x4 grid. */
export const CELL = Object.freeze({
  GLOW: 0,
  SPARK: 1,
  DUST: 2,
  FLAME: 3,
  DROP: 4,
  FEATHER: 5,
  ICE: 6,
  STAR: 7,
  RING: 8,
  HEX: 9,
  SMOKE: 10,
  STREAK: 11,
  RAIN: 12,
  BOKEH: 13,
  DIAMOND: 14,
  CORE: 15,
});

const ATLAS_SIZE = 512;
const GRID = 4;
const CELL_SIZE = ATLAS_SIZE / GRID;

/**
 * @typedef {Object} TextureLibrary
 * @property {THREE.CanvasTexture} atlas Particle sprite atlas (4x4).
 * @property {THREE.CanvasTexture} glow Soft radial glow.
 * @property {THREE.CanvasTexture} beam Volumetric light rays.
 * @property {THREE.CanvasTexture} cloud Soft cloud puff.
 * @property {THREE.CanvasTexture} book Book silhouette.
 * @property {THREE.CanvasTexture} teacup Teacup silhouette.
 * @property {THREE.CanvasTexture} candle Candlestick silhouette.
 * @property {THREE.CanvasTexture} parchment Opaque aged-parchment stage backdrop.
 * @property {() => void} dispose Release every texture.
 */

/** @param {number} size @returns {{canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D}} */
function createCanvas(size, height = size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

/** @param {HTMLCanvasElement} canvas @returns {THREE.CanvasTexture} */
function makeTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} r @param {Array<[number,string]>} stops */
function radial(ctx, x, y, r, stops) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
  for (const [pos, color] of stops) g.addColorStop(pos, color);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawGlow(ctx, size) {
  const c = size / 2;
  radial(ctx, c, c, c * 0.98, [
    [0, 'rgba(255,255,255,1)'],
    [0.18, 'rgba(255,255,255,0.85)'],
    [0.45, 'rgba(255,255,255,0.28)'],
    [0.75, 'rgba(255,255,255,0.06)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawSpark(ctx, size) {
  const c = size / 2;
  drawGlow(ctx, size);
  ctx.save();
  ctx.translate(c, c);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    ctx.rotate(TAU / 4);
    const g = ctx.createLinearGradient(0, 0, 0, -c);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-2.4, 0);
    ctx.lineTo(0, -c * 0.96);
    ctx.lineTo(2.4, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawDust(ctx, size) {
  const c = size / 2;
  radial(ctx, c, c, c * 0.55, [
    [0, 'rgba(255,255,255,1)'],
    [0.4, 'rgba(255,255,255,0.55)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawFlame(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.scale(0.72, 1.18);
  radial(ctx, 0, 0, c * 0.92, [
    [0, 'rgba(255,255,255,1)'],
    [0.28, 'rgba(255,255,255,0.8)'],
    [0.6, 'rgba(255,255,255,0.25)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const a = rand(0, TAU);
    const r = rand(0, c * 0.42);
    radial(ctx, c + Math.cos(a) * r, c + Math.sin(a) * r, c * 0.28, [
      [0, 'rgba(255,255,255,0.28)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawDrop(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.beginPath();
  ctx.moveTo(0, -c * 0.85);
  ctx.bezierCurveTo(c * 0.5, -c * 0.15, c * 0.46, c * 0.5, 0, c * 0.62);
  ctx.bezierCurveTo(-c * 0.46, c * 0.5, -c * 0.5, -c * 0.15, 0, -c * 0.85);
  const g = ctx.createRadialGradient(0, c * 0.16, 0, 0, 0, c * 0.8);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0.05)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawFeather(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-0.5);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2.6;
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(0, -c * 0.85);
  ctx.quadraticCurveTo(c * 0.08, 0, 0, c * 0.85);
  ctx.stroke();
  ctx.lineWidth = 1.8;
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    const y = -c * 0.72 + t * c * 1.44;
    const len = c * 0.42 * Math.sin(t * Math.PI) + 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(len * 0.6, y + len * 0.35, len, y + len * 0.55);
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(-len * 0.6, y + len * 0.35, -len, y + len * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawIce(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 7;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    ctx.rotate(TAU / 6);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -c * 0.82);
    ctx.moveTo(0, -c * 0.34);
    ctx.lineTo(c * 0.15, -c * 0.5);
    ctx.moveTo(0, -c * 0.34);
    ctx.lineTo(-c * 0.15, -c * 0.5);
    ctx.moveTo(0, -c * 0.6);
    ctx.lineTo(c * 0.12, -c * 0.74);
    ctx.moveTo(0, -c * 0.6);
    ctx.lineTo(-c * 0.12, -c * 0.74);
    ctx.stroke();
  }
  radial(ctx, 0, 0, c * 0.3, [
    [0, 'rgba(255,255,255,0.7)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawStar(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2;
    const r = i % 2 === 0 ? c * 0.92 : c * 0.16;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, c);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawRing(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 5;
  ctx.shadowColor = 'rgba(255,255,255,1)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.66, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawHex(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 4;
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU - Math.PI / 2;
    const x = Math.cos(a) * c * 0.7;
    const y = Math.sin(a) * c * 0.7;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawSmoke(ctx, size) {
  const c = size / 2;
  for (let i = 0; i < 7; i++) {
    const a = rand(0, TAU);
    const r = rand(0, c * 0.4);
    radial(ctx, c + Math.cos(a) * r, c + Math.sin(a) * r, c * rand(0.28, 0.5), [
      [0, 'rgba(255,255,255,0.34)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
  }
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawStreak(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  const g = ctx.createLinearGradient(-c * 0.95, 0, c * 0.95, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 10;
  ctx.fillRect(-c * 0.95, -c * 0.05, c * 1.9, c * 0.1);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawRain(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  const g = ctx.createLinearGradient(0, -c * 0.9, 0, c * 0.9);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 5;
  ctx.fillRect(-c * 0.035, -c * 0.9, c * 0.07, c * 1.8);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawBokeh(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(255,255,255,0.7)';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.6, 0, TAU);
  ctx.stroke();
  radial(ctx, c, c, c * 0.58, [
    [0, 'rgba(255,255,255,0.14)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawDiamond(ctx, size) {
  const c = size / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.shadowColor = 'rgba(255,255,255,1)';
  ctx.shadowBlur = 12;
  ctx.fillRect(-c * 0.28, -c * 0.28, c * 0.56, c * 0.56);
  ctx.restore();
}

/** @param {CanvasRenderingContext2D} ctx @param {number} size */
function drawCore(ctx, size) {
  const c = size / 2;
  radial(ctx, c, c, c * 0.7, [
    [0, 'rgba(255,255,255,1)'],
    [0.35, 'rgba(255,255,255,1)'],
    [0.7, 'rgba(255,255,255,0.4)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
}

const CELL_PAINTERS = [
  drawGlow,
  drawSpark,
  drawDust,
  drawFlame,
  drawDrop,
  drawFeather,
  drawIce,
  drawStar,
  drawRing,
  drawHex,
  drawSmoke,
  drawStreak,
  drawRain,
  drawBokeh,
  drawDiamond,
  drawCore,
];

/** @returns {HTMLCanvasElement} */
function buildAtlasCanvas() {
  const { canvas, ctx } = createCanvas(ATLAS_SIZE);
  for (let index = 0; index < CELL_PAINTERS.length; index++) {
    const col = index % GRID;
    const row = Math.floor(index / GRID);
    ctx.save();
    ctx.translate(col * CELL_SIZE, row * CELL_SIZE);
    ctx.beginPath();
    ctx.rect(0, 0, CELL_SIZE, CELL_SIZE);
    ctx.clip();
    CELL_PAINTERS[index](ctx, CELL_SIZE);
    ctx.restore();
  }
  return canvas;
}

/** @returns {HTMLCanvasElement} */
function buildGlowCanvas() {
  const { canvas, ctx } = createCanvas(256);
  drawGlow(ctx, 256);
  return canvas;
}

/** @returns {HTMLCanvasElement} */
function buildBeamCanvas() {
  const { canvas, ctx } = createCanvas(512);
  const c = 256;
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(c, c);
  for (let i = 0; i < 30; i++) {
    const angle = rand(0, TAU);
    const len = rand(120, 250);
    const width = rand(1.5, 6);
    const alpha = rand(0.05, 0.2);
    ctx.save();
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
    g.addColorStop(0.55, 'rgba(255,255,255,' + alpha * 0.55 + ')');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-width, 0);
    ctx.lineTo(0, -len);
    ctx.lineTo(width, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  radial(ctx, c, c, c * 0.55, [
    [0, 'rgba(255,255,255,0.9)'],
    [0.25, 'rgba(255,255,255,0.45)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  return canvas;
}

/** @returns {HTMLCanvasElement} */
function buildCloudCanvas() {
  const { canvas, ctx } = createCanvas(256);
  ctx.globalCompositeOperation = 'source-over';
  const blobs = [
    [128, 148, 92],
    [72, 160, 62],
    [186, 158, 68],
    [110, 118, 58],
    [164, 120, 52],
    [40, 146, 40],
    [218, 146, 40],
  ];
  for (const [x, y, r] of blobs) {
    radial(ctx, x, y, r, [
      [0, 'rgba(255,255,255,0.9)'],
      [0.6, 'rgba(255,255,255,0.45)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
  }
  return canvas;
}

/**
 * @param {Array<[number,number]>} points
 * @returns {HTMLCanvasElement}
 */
function buildGlyphCanvas(draw) {
  const { canvas, ctx } = createCanvas(128);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 9;
  draw(ctx);
  return canvas;
}

/** @returns {HTMLCanvasElement} */
function buildBookCanvas() {
  return buildGlyphCanvas((ctx) => {
    ctx.beginPath();
    ctx.moveTo(22, 40);
    ctx.lineTo(88, 34);
    ctx.quadraticCurveTo(100, 48, 96, 92);
    ctx.lineTo(30, 98);
    ctx.quadraticCurveTo(14, 78, 18, 48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(30, 48);
    ctx.quadraticCurveTo(56, 42, 88, 44);
    ctx.moveTo(30, 62);
    ctx.quadraticCurveTo(56, 56, 92, 58);
    ctx.moveTo(30, 76);
    ctx.quadraticCurveTo(56, 70, 91, 72);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(30, 48);
    ctx.lineTo(34, 94);
    ctx.stroke();
  });
}

/** @returns {HTMLCanvasElement} */
function buildTeacupCanvas() {
  return buildGlyphCanvas((ctx) => {
    ctx.beginPath();
    ctx.moveTo(24, 44);
    ctx.quadraticCurveTo(28, 84, 62, 86);
    ctx.quadraticCurveTo(92, 84, 96, 44);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(98, 58, 18, -1.2, 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, 96);
    ctx.quadraticCurveTo(60, 108, 102, 96);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(42, 26);
    ctx.quadraticCurveTo(52, 16, 46, 8);
    ctx.moveTo(64, 26);
    ctx.quadraticCurveTo(74, 16, 68, 8);
    ctx.stroke();
  });
}

/** @returns {HTMLCanvasElement} */
function buildCandleCanvas() {
  return buildGlyphCanvas((ctx) => {
    ctx.beginPath();
    ctx.ellipse(64, 104, 34, 10, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(58, 100);
    ctx.lineTo(58, 56);
    ctx.lineTo(70, 56);
    ctx.lineTo(70, 100);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(54, 26, 20, 34, 3) : ctx.rect(54, 26, 20, 34);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.quadraticCurveTo(72, 14, 64, 6);
    ctx.quadraticCurveTo(56, 14, 64, 24);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(38, 56);
    ctx.quadraticCurveTo(64, 46, 90, 56);
    ctx.stroke();
  });
}

/** @returns {TextureLibrary} */
export function createTextures() {
  const atlas = makeTexture(buildAtlasCanvas());
  const glow = makeTexture(buildGlowCanvas());
  const beam = makeTexture(buildBeamCanvas());
  const cloud = makeTexture(buildCloudCanvas());
  const book = makeTexture(buildBookCanvas());
  const teacup = makeTexture(buildTeacupCanvas());
  const candle = makeTexture(buildCandleCanvas());
  const parchment = createParchmentTexture();
  const list = [atlas, glow, beam, cloud, book, teacup, candle, parchment];
  return {
    atlas,
    glow,
    beam,
    cloud,
    book,
    teacup,
    candle,
    parchment,
    dispose() {
      for (const texture of list) texture.dispose();
    },
  };
}