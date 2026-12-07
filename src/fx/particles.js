/**
 * Pooled additive particle fields.
 *
 * One field = one THREE.Points draw call with a fixed capacity and a ring-buffer
 * emitter, so casting never allocates GPU buffers and repeated casts recycle the
 * same fields.
 * @module fx/particles
 */
import * as THREE from 'three';
import { clamp, lerp, rand, smoothstep } from './utils.js';

/** Particle motion modes. */
export const MODE = Object.freeze({
  FREE: 0,
  RISE: 1,
  ORBIT: 2,
  RAIN: 3,
  HOVER: 4,
});

const VERTEX = `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aCell;
attribute float aRot;
uniform float uPixelScale;
varying vec3 vColor;
varying float vAlpha;
varying float vCell;
varying float vRot;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vCell = aCell;
  vRot = aRot;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(aSize * uPixelScale, 1.0, 160.0);
}
`;

const FRAGMENT = `
uniform sampler2D uMap;
uniform float uIntensity;
varying vec3 vColor;
varying float vAlpha;
varying float vCell;
varying float vRot;

void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float s = sin(vRot);
  float c = cos(vRot);
  vec2 rp = vec2(pc.x * c - pc.y * s, pc.x * s + pc.y * c) + 0.5;
  float col = mod(vCell, 4.0);
  float row = floor(vCell / 4.0);
  vec2 uv = vec2((col + rp.x) / 4.0, (3.0 - row + rp.y) / 4.0);
  float mask = texture2D(uMap, uv).a;
  float a = mask * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * uIntensity * a, 1.0);
}
`;

const CAPACITY = 1600;

class ParticleField {
  /**
   * @param {THREE.Texture} map Shared particle atlas.
   */
  constructor(map) {
    this.capacity = CAPACITY;
    this.emitted = 0;
    this.count = 0;
    this.inUse = false;

    this.pos = new Float32Array(CAPACITY * 3);
    this.color = new Float32Array(CAPACITY * 3);
    this.size = new Float32Array(CAPACITY);
    this.alpha = new Float32Array(CAPACITY);
    this.cell = new Float32Array(CAPACITY);
    this.rot = new Float32Array(CAPACITY);

    this.velX = new Float32Array(CAPACITY);
    this.velY = new Float32Array(CAPACITY);
    this.life = new Float32Array(CAPACITY);
    this.maxLife = new Float32Array(CAPACITY);
    this.size0 = new Float32Array(CAPACITY);
    this.size1 = new Float32Array(CAPACITY);
    this.alpha0 = new Float32Array(CAPACITY);
    this.drag = new Float32Array(CAPACITY);
    this.gravity = new Float32Array(CAPACITY);
    this.buoyancy = new Float32Array(CAPACITY);
    this.mode = new Uint8Array(CAPACITY);
    this.spin = new Float32Array(CAPACITY);
    this.phase = new Float32Array(CAPACITY);
    this.orbitR = new Float32Array(CAPACITY);
    this.orbitGrowth = new Float32Array(CAPACITY);
    this.orbitSpeed = new Float32Array(CAPACITY);
    this.centerX = new Float32Array(CAPACITY);
    this.centerY = new Float32Array(CAPACITY);
    this.rise = new Float32Array(CAPACITY);
    this.wobbleAmp = new Float32Array(CAPACITY);
    this.wobbleFreq = new Float32Array(CAPACITY);
    this.flicker = new Float32Array(CAPACITY);
    this.windX = new Float32Array(CAPACITY);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aCell', new THREE.BufferAttribute(this.cell, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: map },
        uPixelScale: { value: 900 },
        uIntensity: { value: 1.6 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    this.geometry = geometry;
    this.material = material;
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.visible = false;
  }

  /** @returns {void} */
  reset() {
    this.emitted = 0;
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
    this.points.visible = true;
  }

  /**
   * Emit particles. The config object may be reused by the caller between frames.
   * @param {Object} cfg
   * @returns {void}
   */
  spawn(cfg) {
    const count = Math.min(Math.max(0, cfg.count | 0), this.capacity);
    if (count === 0) return;
    const pos = this.pos;
    const color = this.color;
    const sizeA = this.size;
    const alphaA = this.alpha;
    const cellA = this.cell;
    const rotA = this.rot;
    const mode = cfg.mode ?? MODE.FREE;
    const area = cfg.area || null;
    const colorA = cfg.colorA;
    const colorB = cfg.colorB || colorA;

    for (let n = 0; n < count; n++) {
      const i = this.emitted++ % this.capacity;
      if (this.count < this.capacity) this.count++;

      let x;
      let y;
      if (area) {
        x = rand(area.x0, area.x1);
        y = rand(area.y0, area.y1);
      } else {
        const spread = cfg.radius ?? 0;
        const a = rand(0, Math.PI * 2);
        const r = spread > 0 ? Math.sqrt(Math.random()) * spread : 0;
        x = (cfg.x ?? 0) + Math.cos(a) * r;
        y = (cfg.y ?? 0) + Math.sin(a) * r;
      }

      const angle = (cfg.angle ?? rand(0, Math.PI * 2)) + rand(-(cfg.angleSpread ?? 0), cfg.angleSpread ?? 0);
      const speed = rand(cfg.speedMin ?? 0.1, cfg.speedMax ?? 0.3);

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = 0;

      const mix = cfg.colorJitter ? Math.random() : (cfg.colorMix ?? Math.random());
      const bright = rand(0.85, 1.2);
      color[i * 3] = lerp(colorA.r, colorB.r, mix) * bright;
      color[i * 3 + 1] = lerp(colorA.g, colorB.g, mix) * bright;
      color[i * 3 + 2] = lerp(colorA.b, colorB.b, mix) * bright;

      const s0 = rand(cfg.sizeMin ?? 0.008, cfg.sizeMax ?? 0.02);
      this.size0[i] = s0;
      this.size1[i] = s0 * (cfg.sizeEnd ?? 0.4);
      sizeA[i] = s0;
      alphaA[i] = 0;
      this.alpha0[i] = cfg.alpha ?? 1;
      this.velX[i] = Math.cos(angle) * speed;
      this.velY[i] = Math.sin(angle) * speed;
      this.maxLife[i] = rand(cfg.lifeMin ?? 0.6, cfg.lifeMax ?? 1.2);
      this.life[i] = 0;
      this.drag[i] = cfg.drag ?? 1.4;
      this.gravity[i] = cfg.gravity ?? 0;
      this.buoyancy[i] = cfg.buoyancy ?? 0;
      this.mode[i] = mode;
      this.spin[i] = rand(cfg.spinMin ?? -0.6, cfg.spinMax ?? 0.6);
      this.phase[i] = rand(0, Math.PI * 2);
      this.orbitR[i] = cfg.orbitRadius ?? rand(0.05, 0.2);
      this.orbitGrowth[i] = cfg.orbitGrowth ?? 0;
      this.orbitSpeed[i] = cfg.orbitSpeed ?? rand(0.6, 1.6);
      this.centerX[i] = cfg.centerX ?? x;
      this.centerY[i] = cfg.centerY ?? y;
      this.rise[i] = cfg.rise ?? 0;
      this.wobbleAmp[i] = cfg.wobbleAmp ?? 0;
      this.wobbleFreq[i] = cfg.wobbleFreq ?? rand(1.5, 4.0);
      this.flicker[i] = cfg.flicker ?? 0;
      this.windX[i] = cfg.windX ?? 0;

      const cellMin = cfg.cellMin ?? cfg.cell ?? 0;
      const cellMax = cfg.cellMax ?? cellMin;
      cellA[i] = Math.round(rand(cellMin, cellMax));
      rotA[i] = cfg.rotation ?? rand(0, Math.PI * 2);
    }

    this.geometry.setDrawRange(0, this.count);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aCell.needsUpdate = true;
    this.geometry.attributes.aRot.needsUpdate = true;
    this.points.visible = true;
  }

  /**
   * Integrate and fade all live particles.
   * @param {number} dt
   * @returns {void}
   */
  update(dt) {
    const count = this.count;
    if (!count) return;
    const pos = this.pos;
    const sizeA = this.size;
    const alphaA = this.alpha;
    const rotA = this.rot;

    for (let i = 0; i < count; i++) {
      const life = (this.life[i] += dt);
      const maxLife = this.maxLife[i];
      const age = life / maxLife;
      if (age >= 1) {
        alphaA[i] = 0;
        sizeA[i] = 0;
        continue;
      }

      const mode = this.mode[i];
      if (mode === MODE.ORBIT) {
        this.centerY[i] += this.rise[i] * dt;
        const angle = this.phase[i] + life * this.orbitSpeed[i];
        const radius = Math.max(0, this.orbitR[i] + this.orbitGrowth[i] * life);
        pos[i * 3] = this.centerX[i] + Math.cos(angle) * radius;
        pos[i * 3 + 1] = this.centerY[i] + Math.sin(angle) * radius;
      } else if (mode === MODE.RAIN) {
        pos[i * 3] += (this.windX[i] + Math.sin(life * 2.2 + this.phase[i]) * 0.05) * dt;
        pos[i * 3 + 1] += this.velY[i] * dt;
      } else if (mode === MODE.HOVER) {
        const drift = dt * 0.06;
        pos[i * 3] += this.velX[i] * drift + Math.sin(life * 0.7 + this.phase[i]) * 0.0008;
        pos[i * 3 + 1] += this.velY[i] * drift + Math.cos(life * 0.6 + this.phase[i]) * 0.0008;
      } else {
        if (mode === MODE.RISE) {
          this.velY[i] += this.buoyancy[i] * dt;
        } else {
          this.velY[i] += this.gravity[i] * dt;
        }
        const damp = 1 / (1 + this.drag[i] * dt);
        this.velX[i] *= damp;
        this.velY[i] *= damp;
        pos[i * 3] += this.velX[i] * dt;
        pos[i * 3 + 1] += this.velY[i] * dt;
        if (this.wobbleAmp[i] > 0) {
          pos[i * 3] += Math.sin(life * this.wobbleFreq[i] + this.phase[i]) * this.wobbleAmp[i] * dt;
        }
      }

      const grow = lerp(this.size0[i], this.size1[i], Math.min(1, age * 1.4));
      sizeA[i] = grow;
      const fadeIn = Math.min(1, age / 0.1);
      const fadeOut = 1 - smoothstep(0.62, 1, age);
      let alpha = this.alpha0[i] * fadeIn * fadeOut;
      if (this.flicker[i] > 0) alpha *= 1 - this.flicker[i] * (0.5 + 0.5 * Math.sin(life * 17 + this.phase[i] * 9));
      alphaA[i] = alpha;
      rotA[i] += this.spin[i] * dt;
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aRot.needsUpdate = true;
  }

  /** @returns {void} */
  clear() {
    this.emitted = 0;
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
    this.points.visible = false;
    this.points.removeFromParent();
  }

  /** @returns {void} */
  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Recycles a small fixed set of particle fields.
 * @module fx/particles
 */
export class ParticlePool {
  /**
   * @param {THREE.Texture} map
   */
  constructor(map) {
    this.map = map;
    /** @type {ParticleField[]} */
    this.fields = [];
    /** @type {ParticleField[]} */
    this.free = [];
  }

  /** @returns {ParticleField|null} */
  acquire() {
    let field = this.free.pop();
    if (!field) {
      if (this.fields.length >= 4) return null;
      field = new ParticleField(this.map);
      this.fields.push(field);
    }
    field.inUse = true;
    field.reset();
    return field;
  }

  /** @param {ParticleField} field @returns {void} */
  release(field) {
    if (!field || !field.inUse) return;
    field.inUse = false;
    field.clear();
    this.free.push(field);
  }

  /** @param {number} scale Drawing buffer height in pixels. @returns {void} */
  setPixelScale(scale) {
    for (const field of this.fields) field.material.uniforms.uPixelScale.value = scale;
  }

  /** @returns {void} */
  dispose() {
    for (const field of this.fields) field.dispose();
    this.fields.length = 0;
    this.free.length = 0;
  }
}

export { ParticleField };
