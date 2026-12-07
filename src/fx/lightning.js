/**
 * Procedural lightning bolt: a jagged polyline rendered through the ribbon pool
 * (a wide soft glow ribbon + a thin hot core ribbon) plus a shorter branch.
 * @module fx/lightning
 */
import * as THREE from 'three';
import { rand } from './utils.js';

const MAX_MAIN = 48;
const MAX_BRANCH = 16;

/**
 * @param {Float32Array} ax
 * @param {Float32Array} ay
 * @param {Float32Array} tx
 * @param {Float32Array} ty
 * @param {number} sx
 * @param {number} sy
 * @param {number} ex
 * @param {number} ey
 * @param {number} iterations
 * @returns {number} point count
 */
function buildJagged(ax, ay, tx, ty, sx, sy, ex, ey, iterations) {
  ax[0] = sx;
  ay[0] = sy;
  ax[1] = ex;
  ay[1] = ey;
  let count = 2;
  let srcX = ax;
  let srcY = ay;
  let dstX = tx;
  let dstY = ty;
  for (let iter = 0; iter < iterations; iter++) {
    const segments = count - 1;
    const newCount = segments * 2 + 1;
    for (let i = 0; i < segments; i++) {
      const i0 = i * 2;
      const i1 = i0 + 2;
      dstX[i0] = srcX[i];
      dstY[i0] = srcY[i];
      const mx = (srcX[i] + srcX[i + 1]) * 0.5;
      const my = (srcY[i] + srcY[i + 1]) * 0.5;
      let dx = srcX[i + 1] - srcX[i];
      let dy = srcY[i + 1] - srcY[i];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const amp = len * 0.26 * Math.pow(0.56, iter);
      const off = rand(-amp, amp);
      dstX[i0 + 1] = mx - dy * off;
      dstY[i0 + 1] = my + dx * off;
    }
    dstX[newCount - 1] = srcX[count - 1];
    dstY[newCount - 1] = srcY[count - 1];
    count = newCount;
    const swapX = srcX;
    const swapY = srcY;
    srcX = dstX;
    srcY = dstY;
    dstX = swapX;
    dstY = swapY;
    if (count >= MAX_MAIN) break;
  }
  if (srcX !== ax) {
    for (let i = 0; i < count; i++) {
      ax[i] = srcX[i];
      ay[i] = srcY[i];
    }
  }
  return count;
}

export class LightningBolt {
  /** @param {import('./ribbons.js').RibbonPool} ribbonPool */
  constructor(ribbonPool) {
    this.glow = ribbonPool.acquire();
    this.core = ribbonPool.acquire();
    this.branch = ribbonPool.acquire();
    this.active = false;
    this.life = 0;
    this.duration = 0;
    this.regen = 0;
    this.mainX = new Float32Array(MAX_MAIN);
    this.mainY = new Float32Array(MAX_MAIN);
    this.mainCount = 0;
    this.tmpX = new Float32Array(MAX_MAIN);
    this.tmpY = new Float32Array(MAX_MAIN);
    this.branchX = new Float32Array(MAX_BRANCH);
    this.branchY = new Float32Array(MAX_BRANCH);
    this.branchTmpX = new Float32Array(MAX_BRANCH);
    this.branchTmpY = new Float32Array(MAX_BRANCH);
    this.branchCount = 0;
    this.startX = 0;
    this.startY = 0;
    this.endX = 0;
    this.endY = 0;
    this.flicker = 1;

    this.glowColor = new THREE.Color(0x9fd4ff);
    this.coreColor = new THREE.Color(0xffffff);
    this.branchColor = new THREE.Color(0xbfe6ff);

    if (this.glow) {
      this.glow.configure({
        colorA: this.glowColor,
        colorB: this.branchColor,
        width: 0.022,
        widthStart: 1,
        widthEnd: 0.3,
        tipFade: 0.12,
        opacity: 0.75,
        intensity: 1.8,
        flow: 0,
        softness: 1.1,
      });
    }
    if (this.core) {
      this.core.configure({
        colorA: this.coreColor,
        colorB: this.coreColor,
        width: 0.006,
        widthStart: 1,
        widthEnd: 0.4,
        tipFade: 0.1,
        opacity: 1,
        intensity: 4.5,
        flow: 0,
        softness: 1,
      });
    }
    if (this.branch) {
      this.branch.configure({
        colorA: this.branchColor,
        colorB: this.glowColor,
        width: 0.012,
        widthStart: 0.9,
        widthEnd: 0.2,
        tipFade: 0.1,
        opacity: 0.45,
        intensity: 1.4,
        softness: 1.1,
      });
    }
  }

  /** @param {THREE.Object3D} root @returns {void} */
  addTo(root) {
    if (this.glow) root.add(this.glow.mesh);
    if (this.core) root.add(this.core.mesh);
    if (this.branch) root.add(this.branch.mesh);
  }

  /**
   * @param {number} sx
   * @param {number} sy
   * @param {number} ex
   * @param {number} ey
   * @param {number} [duration]
   * @returns {void}
   */
  strike(sx, sy, ex, ey, duration = 0.22) {
    this.startX = sx;
    this.startY = sy;
    this.endX = ex;
    this.endY = ey;
    this.duration = duration;
    this.life = duration;
    this.active = true;
    this.regen = 0;
    this.rebuild();
  }

  /** @returns {void} */
  rebuild() {
    this.mainCount = buildJagged(
      this.mainX,
      this.mainY,
      this.tmpX,
      this.tmpY,
      this.startX,
      this.startY,
      this.endX,
      this.endY,
      5,
    );
    if (this.glow) this.glow.setPath(this.mainX, this.mainY, this.mainCount);
    if (this.core) this.core.setPath(this.mainX, this.mainY, this.mainCount);

    const anchor = 2 + ((Math.random() * (this.mainCount - 4)) | 0);
    const bx = this.mainX[anchor];
    const by = this.mainY[anchor];
    const side = Math.random() < 0.5 ? -1 : 1;
    const bend = rand(0.04, 0.12) * side;
    const drop = rand(0.05, 0.16);
    this.branchCount = buildJagged(
      this.branchX,
      this.branchY,
      this.branchTmpX,
      this.branchTmpY,
      bx,
      by,
      bx + bend,
      by - drop,
      3,
    );
    if (this.branch) this.branch.setPath(this.branchX, this.branchY, this.branchCount);

    this.flicker = rand(0.55, 1);
  }

  /** @param {number} dt @returns {void} */
  update(dt) {
    if (!this.active) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.hide();
      return;
    }
    this.regen -= dt;
    if (this.regen <= 0) {
      this.regen = rand(0.035, 0.07);
      this.rebuild();
    }
    const fade = Math.min(1, this.life / (this.duration * 0.5));
    if (this.glow) {
      this.glow.mesh.visible = true;
      this.glow.material.uniforms.uOpacity.value = 0.75 * fade * this.flicker;
      this.glow.advance(dt);
    }
    if (this.core) {
      this.core.mesh.visible = true;
      this.core.material.uniforms.uOpacity.value = fade * (0.7 + 0.3 * this.flicker);
    }
    if (this.branch) {
      this.branch.mesh.visible = true;
      this.branch.material.uniforms.uOpacity.value = 0.45 * fade * this.flicker;
    }
  }

  /** @returns {void} */
  hide() {
    this.active = false;
    if (this.glow) this.glow.mesh.visible = false;
    if (this.core) this.core.mesh.visible = false;
    if (this.branch) this.branch.mesh.visible = false;
  }

  /**
   * @param {import('./ribbons.js').RibbonPool} ribbonPool
   * @returns {void}
   */
  dispose(ribbonPool) {
    this.active = false;
    if (this.glow) ribbonPool.release(this.glow);
    if (this.core) ribbonPool.release(this.core);
    if (this.branch) ribbonPool.release(this.branch);
    this.glow = null;
    this.core = null;
    this.branch = null;
  }
}
