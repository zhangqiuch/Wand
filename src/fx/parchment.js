/**
 * Parchment stage backdrop.
 *
 * After the tutorial is complete the camera feed can be replaced with an opaque,
 * aged-parchment sheet. The spell FX still render in the same WebGL scene, so
 * light, ink-like trails and particles appear *on* the parchment instead of on
 * the camera image.
 *
 * The texture is generated at runtime (no external assets): mottled paper,
 * fibres, stains, an arcane sigil, constellations and ink flourishes.
 *
 * @module fx/parchment
 */
import * as THREE from 'three';

const TEXTURE_WIDTH = 1920;
const TEXTURE_HEIGHT = 1200;

/**
 * @param {number} seed
 * @returns {() => number}
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} min @param {number} max @param {() => number} random */
function between(min, max, random) {
  return min + random() * (max - min);
}

/** @param {number} v @param {number} min @param {number} max */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {Array<[number, string]>} stops
 */
function radialFill(ctx, x, y, radius, stops) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, radius));
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawBase(ctx, width, height, random) {
  const base = ctx.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, '#cdb27f');
  base.addColorStop(0.32, '#b6935c');
  base.addColorStop(0.68, '#946c40');
  base.addColorStop(1, '#5e4026');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Broad warm/cool mottling.
  const tones = [
    'rgba(255,246,214,0.15)',
    'rgba(118,82,45,0.13)',
    'rgba(154,116,66,0.10)',
    'rgba(78,56,31,0.12)',
    'rgba(244,226,185,0.08)',
  ];
  for (let i = 0; i < 110; i++) {
    const x = between(-0.1, 1.1, random) * width;
    const y = between(-0.1, 1.1, random) * height;
    const radius = between(70, 480, random);
    radialFill(ctx, x, y, radius, [
      [0, tones[Math.floor(random() * tones.length)]],
      [0.55, tones[Math.floor(random() * tones.length)]],
      [1, 'rgba(0,0,0,0)'],
    ]);
  }

  // A soft central pool of light where spells are cast.
  radialFill(ctx, width * 0.5, height * 0.46, Math.min(width, height) * 0.58, [
    [0, 'rgba(255,247,218,0.09)'],
    [0.55, 'rgba(255,245,210,0.03)'],
    [1, 'rgba(255,245,210,0)'],
  ]);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawFibers(ctx, width, height, random) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = random() * width;
    const y = random() * height;
    const length = between(8, 150, random);
    const alpha = between(0.018, 0.075, random);
    const light = random() > 0.72;
    ctx.strokeStyle = light
      ? 'rgba(255,248,224,' + alpha.toFixed(3) + ')'
      : 'rgba(75,52,28,' + alpha.toFixed(3) + ')';
    ctx.lineWidth = between(0.35, 1.15, random);
    const angle = between(-0.12, 0.12, random) + (random() > 0.94 ? between(-0.8, 0.8, random) : 0);
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx * 0.5 + between(-2, 2, random), y + dy * 0.5 + between(-2, 2, random), x + dx, y + dy);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawStains(ctx, width, height, random) {
  ctx.save();
  for (let i = 0; i < 26; i++) {
    const x = between(0, width, random);
    const y = between(0, height, random);
    const radius = between(28, 190, random);
    const dark = random() > 0.35;
    const color = dark ? '86,58,30' : '180,139,84';
    const alpha = between(0.025, 0.10, random);
    for (let j = 0; j < 5; j++) {
      radialFill(
        ctx,
        x + between(-radius * 0.25, radius * 0.25, random),
        y + between(-radius * 0.25, radius * 0.25, random),
        radius * between(0.3, 0.8, random),
        [
          [0, 'rgba(' + color + ',' + alpha.toFixed(3) + ')'],
          [0.72, 'rgba(' + color + ',' + (alpha * 0.35).toFixed(3) + ')'],
          [1, 'rgba(' + color + ',0)'],
        ],
      );
    }
    // A thin dried edge around some stains.
    if (random() > 0.55) {
      ctx.strokeStyle = 'rgba(76,49,24,' + (alpha * 0.55).toFixed(3) + ')';
      ctx.lineWidth = between(0.5, 1.3, random);
      ctx.beginPath();
      ctx.ellipse(x, y, radius * 0.78, radius * 0.55, between(0, Math.PI, random), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawSpeckles(ctx, width, height, random) {
  ctx.save();
  for (let i = 0; i < 2200; i++) {
    const x = random() * width;
    const y = random() * height;
    const radius = between(0.25, 2.1, random);
    const light = random() > 0.55;
    ctx.fillStyle = light
      ? 'rgba(255,247,222,' + between(0.025, 0.10, random).toFixed(3) + ')'
      : 'rgba(70,47,25,' + between(0.025, 0.12, random).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawArcaneCircle(ctx, width, height) {
  const cx = width * 0.5;
  const cy = height * 0.49;
  const radius = Math.min(width, height) * 0.315;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer rings.
  const rings = [
    { r: radius, width: 1.8, alpha: 0.25, dash: [] },
    { r: radius * 0.985, width: 0.9, alpha: 0.16, dash: [5, 9] },
    { r: radius * 0.84, width: 1.2, alpha: 0.18, dash: [] },
    { r: radius * 0.53, width: 1.0, alpha: 0.15, dash: [2, 7] },
  ];
  for (const ring of rings) {
    ctx.strokeStyle = 'rgba(92,63,33,' + ring.alpha + ')';
    ctx.lineWidth = ring.width;
    ctx.setLineDash(ring.dash);
    ctx.beginPath();
    ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Rune ticks and symbols on the main ring.
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2;
    const inner = radius * (i % 4 === 0 ? 0.9 : 0.95);
    const outer = radius * 0.975;
    ctx.strokeStyle = 'rgba(88,60,31,' + (i % 4 === 0 ? 0.26 : 0.14) + ')';
    ctx.lineWidth = i % 4 === 0 ? 1.4 : 0.8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
    ctx.stroke();
  }

  // Seven-pointed sigil.
  const points = 7;
  ctx.strokeStyle = 'rgba(103,72,38,0.17)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let i = 0; i <= points * 3; i++) {
    const index = (i * 3) % points;
    const angle = (index / points) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * radius * 0.73;
    const y = Math.sin(angle) * radius * 0.73;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Tiny triangles and diamonds in the band.
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + 0.1;
    const r = radius * 0.69;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(105,73,38,0.20)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    if (i % 2 === 0) {
      ctx.moveTo(0, -6);
      ctx.lineTo(5, 5);
      ctx.lineTo(-5, 5);
      ctx.closePath();
    } else {
      ctx.moveTo(0, -6);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-5, 0);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawConstellations(ctx, width, height, random) {
  ctx.save();
  const clusters = [
    { x: width * 0.13, y: height * 0.18, spread: width * 0.16, stars: 12 },
    { x: width * 0.84, y: height * 0.23, spread: width * 0.14, stars: 10 },
    { x: width * 0.18, y: height * 0.76, spread: width * 0.15, stars: 9 },
    { x: width * 0.76, y: height * 0.78, spread: width * 0.13, stars: 8 },
  ];
  for (const cluster of clusters) {
    const stars = [];
    for (let i = 0; i < cluster.stars; i++) {
      stars.push({
        x: cluster.x + between(-cluster.spread, cluster.spread, random),
        y: cluster.y + between(-cluster.spread * 0.55, cluster.spread * 0.55, random),
        r: between(0.9, 2.2, random),
      });
    }
    ctx.strokeStyle = 'rgba(89,61,33,0.16)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < stars.length; i++) {
      if (random() > 0.45) {
        ctx.beginPath();
        ctx.moveTo(stars[i - 1].x, stars[i - 1].y);
        ctx.lineTo(stars[i].x, stars[i].y);
        ctx.stroke();
      }
    }
    for (const star of stars) {
      ctx.fillStyle = 'rgba(91,62,32,0.30)';
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
      if (star.r > 1.6) {
        ctx.strokeStyle = 'rgba(91,62,32,0.22)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(star.x - 5, star.y);
        ctx.lineTo(star.x + 5, star.y);
        ctx.moveTo(star.x, star.y - 5);
        ctx.lineTo(star.x, star.y + 5);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/**
 * Soft fold creases: a real sheet is never perfectly flat.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawFolds(ctx, width, height, random) {
  ctx.save();
  const verticals = [width * 0.335, width * 0.665];
  for (const x of verticals) {
    const gradient = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
    gradient.addColorStop(0, 'rgba(64,43,23,0)');
    gradient.addColorStop(0.4, 'rgba(64,43,23,0.055)');
    gradient.addColorStop(0.48, 'rgba(255,248,224,0.10)');
    gradient.addColorStop(0.51, 'rgba(64,43,23,0.10)');
    gradient.addColorStop(0.6, 'rgba(64,43,23,0.035)');
    gradient.addColorStop(1, 'rgba(64,43,23,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - 30, 0, 60, height);
    ctx.strokeStyle = 'rgba(63,42,22,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 0; y <= height; y += 18) {
      const jitter = random() * 1.2 - 0.6;
      if (y === 0) ctx.moveTo(x + jitter, y);
      else ctx.lineTo(x + jitter, y);
    }
    ctx.stroke();
  }

  const horizontalY = height * 0.58;
  const horizontal = ctx.createLinearGradient(0, horizontalY - 24, 0, horizontalY + 24);
  horizontal.addColorStop(0, 'rgba(64,43,23,0)');
  horizontal.addColorStop(0.46, 'rgba(255,248,224,0.06)');
  horizontal.addColorStop(0.5, 'rgba(64,43,23,0.07)');
  horizontal.addColorStop(0.56, 'rgba(64,43,23,0.025)');
  horizontal.addColorStop(1, 'rgba(64,43,23,0)');
  ctx.fillStyle = horizontal;
  ctx.fillRect(0, horizontalY - 24, width, 48);
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 */
function drawEdge(ctx, width, height) {
  ctx.save();
  const vignette = ctx.createRadialGradient(width * 0.5, height * 0.46, Math.min(width, height) * 0.28, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
  vignette.addColorStop(0, 'rgba(44,28,12,0)');
  vignette.addColorStop(0.7, 'rgba(44,28,12,0.16)');
  vignette.addColorStop(1, 'rgba(30,18,7,0.68)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // Burnished edge bands.
  for (let i = 0; i < 10; i++) {
    const inset = 10 + i * 8;
    const alpha = 0.30 - i * 0.024;
    ctx.strokeStyle = 'rgba(64,41,20,' + Math.max(0.02, alpha).toFixed(3) + ')';
    ctx.lineWidth = 10 - i * 0.8;
    ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
  }

  // Fine inner border.
  ctx.strokeStyle = 'rgba(118,82,43,0.42)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.strokeStyle = 'rgba(93,63,32,0.28)';
  ctx.lineWidth = 0.7;
  ctx.strokeRect(46, 46, width - 92, height - 92);
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawFlourishes(ctx, width, height, random) {
  ctx.save();
  ctx.strokeStyle = 'rgba(122,86,44,0.32)';
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  const corners = [
    { x: 74, y: 74, sx: 1, sy: 1 },
    { x: width - 74, y: 74, sx: -1, sy: 1 },
    { x: 74, y: height - 74, sx: 1, sy: -1 },
    { x: width - 74, y: height - 74, sx: -1, sy: -1 },
  ];
  for (const corner of corners) {
    ctx.save();
    ctx.translate(corner.x, corner.y);
    ctx.scale(corner.sx, corner.sy);
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.bezierCurveTo(4, 30, 22, 8, 64, 0);
    ctx.bezierCurveTo(38, 4, 20, 18, 14, 42);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, 86);
    ctx.bezierCurveTo(20, 48, 48, 20, 86, 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(30, 52);
    ctx.bezierCurveTo(36, 40, 46, 34, 56, 32);
    ctx.moveTo(32, 60);
    ctx.bezierCurveTo(40, 48, 50, 42, 62, 40);
    ctx.stroke();
    ctx.fillStyle = 'rgba(130,92,47,0.34)';
    ctx.beginPath();
    ctx.moveTo(18, 18);
    ctx.lineTo(26, 22);
    ctx.lineTo(18, 26);
    ctx.lineTo(14, 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 */
function drawGrain(ctx, width, height, random) {
  const tileSize = 256;
  const tile = document.createElement('canvas');
  tile.width = tileSize;
  tile.height = tileSize;
  const tileCtx = tile.getContext('2d');
  if (!tileCtx) return;
  const image = tileCtx.createImageData(tileSize, tileSize);
  for (let i = 0; i < image.data.length; i += 4) {
    const value = Math.floor(random() * 255);
    image.data[i] = value;
    image.data[i + 1] = value;
    image.data[i + 2] = value;
    image.data[i + 3] = Math.floor(14 + random() * 24);
  }
  tileCtx.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Build the full parchment canvas.
 * @returns {HTMLCanvasElement}
 */
export function buildParchmentCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_WIDTH;
  canvas.height = TEXTURE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable for parchment');
  const random = mulberry32(0x5eed1a7e);
  drawBase(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawFibers(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawStains(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawSpeckles(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawArcaneCircle(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT);
  drawConstellations(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawFlourishes(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawFolds(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  drawEdge(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT);
  drawGrain(ctx, TEXTURE_WIDTH, TEXTURE_HEIGHT, random);
  return canvas;
}

/** @returns {THREE.CanvasTexture} */
export function createParchmentTexture() {
  const texture = new THREE.CanvasTexture(buildParchmentCanvas());
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** A full-screen plane that replaces the camera background. */
export class ParchmentBackdrop {
  /** @param {THREE.Texture} texture */
  constructor(texture) {
    this.texture = texture;
    const image = texture.image;
    this.textureAspect = image && image.width && image.height ? image.width / image.height : 1.6;
    this.material = new THREE.MeshBasicMaterial({
      map: texture,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -50;
    this.mesh.position.z = -1.5;
    this.mesh.visible = false;
  }

  /** @param {boolean} visible */
  setVisible(visible) {
    this.mesh.visible = Boolean(visible);
  }

  /**
   * Cover-fit the sheet over the viewport without distorting the paper.
   * @param {number} width
   * @param {number} height
   */
  resize(width, height) {
    const screenAspect = width / Math.max(0.0001, height);
    let sx;
    let sy;
    if (screenAspect > this.textureAspect) {
      sx = width;
      sy = width / this.textureAspect;
    } else {
      sy = height;
      sx = height * this.textureAspect;
    }
    // A tiny overscan hides any sub-pixel edge.
    this.mesh.scale.set(sx * 1.012, sy * 1.012, 1);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}