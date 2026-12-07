/**
 * Pooled ring / ripple quads used for impact shockwaves and water ripples.
 * @module fx/waves
 */
import * as THREE from 'three';
import { clamp } from './utils.js';

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = `
uniform vec3 uColor;
uniform float uProgress;
uniform float uThickness;
uniform float uFill;
uniform float uIntensity;
uniform float uStyle;
varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float radius = uProgress * 0.94;
  float d = abs(r - radius);
  float ring = smoothstep(uThickness, 0.0, d);
  float halo = exp(-(d * d) / max(0.00001, uThickness * uThickness * 0.3)) * 0.35;
  float ring2 = 0.0;
  if (uStyle > 0.5) ring2 = smoothstep(uThickness * 0.6, 0.0, abs(r - radius * 0.72)) * 0.55;
  float inner = smoothstep(radius, 0.0, r) * uFill * (1.0 - uProgress);
  float fade = 1.0 - smoothstep(0.5, 1.0, uProgress);
  float a = (ring + halo + ring2 + inner) * fade * uIntensity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

class Wave {
  constructor() {
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffffff) },
        uProgress: { value: 0 },
        uThickness: { value: 0.06 },
        uFill: { value: 0.12 },
        uIntensity: { value: 1 },
        uStyle: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
    this.duration = 1;
    this.elapsed = 0;
    this.active = false;
    this.inUse = false;
  }

  /**
   * @param {{x:number, y:number, size:number, duration:number, color:THREE.Color, thickness?:number, fill?:number, intensity?:number, style?:number}} opts
   * @returns {void}
   */
  reset(opts) {
    this.duration = Math.max(0.05, opts.duration);
    this.elapsed = 0;
    this.active = true;
    this.mesh.position.set(opts.x, opts.y, 0);
    this.mesh.scale.set(opts.size, opts.size, 1);
    this.mesh.visible = true;
    const u = this.material.uniforms;
    u.uColor.value.copy(opts.color);
    u.uProgress.value = 0;
    u.uThickness.value = opts.thickness ?? 0.06;
    u.uFill.value = opts.fill ?? 0.12;
    u.uIntensity.value = opts.intensity ?? 1;
    u.uStyle.value = opts.style ?? 0;
  }

  /** @param {number} dt @returns {boolean} true while alive */
  update(dt) {
    if (!this.active) return false;
    this.elapsed += dt;
    const progress = clamp(this.elapsed / this.duration, 0, 1);
    this.material.uniforms.uProgress.value = progress;
    if (progress >= 1) {
      this.active = false;
      this.mesh.visible = false;
      return false;
    }
    return true;
  }

  /** @returns {void} */
  clear() {
    this.active = false;
    this.mesh.visible = false;
    this.mesh.removeFromParent();
    this.inUse = false;
  }

  /** @returns {void} */
  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** @module fx/waves */
export class WavePool {
  constructor() {
    /** @type {Wave[]} */
    this.waves = [];
    /** @type {Wave[]} */
    this.free = [];
  }

  /** @returns {Wave|null} */
  acquire() {
    let wave = this.free.pop();
    if (!wave) {
      if (this.waves.length >= 12) return null;
      wave = new Wave();
      this.waves.push(wave);
    }
    wave.inUse = true;
    return wave;
  }

  /** @param {Wave} wave @returns {void} */
  release(wave) {
    if (!wave || !wave.inUse) return;
    wave.inUse = false;
    wave.clear();
    this.free.push(wave);
  }

  /** @returns {void} */
  dispose() {
    for (const wave of this.waves) wave.dispose();
    this.waves.length = 0;
    this.free.length = 0;
  }
}

export { Wave };
