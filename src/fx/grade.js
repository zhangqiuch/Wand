/**
 * Post-bloom screen grade pass: tint, flash, desaturation, vignette, grain,
 * chromatic aberration and heat-haze distortion. Runs before OutputPass so
 * ACES tone mapping stays authoritative.
 * @module fx/grade
 */
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = `
uniform sampler2D tDiffuse;
uniform vec3 uTint;
uniform vec3 uFlash;
uniform float uDesat;
uniform float uDarken;
uniform float uVignette;
uniform float uGrain;
uniform float uAberration;
uniform float uHeat;
uniform float uTime;
uniform float uExposure;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = vUv;
  if (uHeat > 0.001) {
    float w = uHeat * 0.0032;
    uv.x += sin(uv.y * 42.0 + uTime * 11.0) * w;
    uv.y += cos(uv.x * 34.0 - uTime * 9.0) * w * 0.6;
  }

  vec2 dir = uv - 0.5;
  vec3 col;
  if (uAberration > 0.001) {
    vec2 off = dir * uAberration * 0.014;
    col.r = texture2D(tDiffuse, uv + off).r;
    col.g = texture2D(tDiffuse, uv).g;
    col.b = texture2D(tDiffuse, uv - off).b;
  } else {
    col = texture2D(tDiffuse, uv).rgb;
  }

  col *= uExposure;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(luma), uDesat);
  col *= 1.0 - uDarken * 0.62;
  col += uTint;
  col += uFlash;

  float r = length(dir);
  col *= 1.0 - smoothstep(0.36, 0.86, r) * uVignette;
  col += (hash(gl_FragCoord.xy + vec2(uTime * 37.0, uTime * 17.0)) - 0.5) * uGrain;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

/** @module fx/grade */
const GradeShader = {
  name: 'FxGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Color(0, 0, 0) },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uDesat: { value: 0 },
    uDarken: { value: 0 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.014 },
    uAberration: { value: 0 },
    uHeat: { value: 0 },
    uTime: { value: 0 },
    uExposure: { value: 1 },
  },
  vertexShader: VERTEX,
  fragmentShader: FRAGMENT,
};

/** ShaderPass wrapper that keeps the uniform names stable. */
export class GradePass extends ShaderPass {
  constructor() {
    super(GradeShader);
    this.enabled = true;
  }
}

/**
 * Per-frame accumulator. Effects push values with addX / raiseX calls; the stage
 * applies the totals to the GradePass once per frame. No allocations per frame.
 */
export class GradeAccumulator {
  constructor() {
    this.tint = new THREE.Color(0, 0, 0);
    this.flash = new THREE.Color(0, 0, 0);
    this.desat = 0;
    this.darken = 0;
    this.vignette = 0.28;
    this.grain = 0.014;
    this.aberration = 0;
    this.heat = 0;
    this.exposure = 1;
    this.bloom = 0;
  }

  /** @returns {void} */
  reset() {
    this.tint.setRGB(0, 0, 0);
    this.flash.setRGB(0, 0, 0);
    this.desat = 0;
    this.darken = 0;
    this.vignette = 0.28;
    this.grain = 0.014;
    this.aberration = 0;
    this.heat = 0;
    this.exposure = 1;
    this.bloom = 0;
  }

  /**
   * @param {THREE.Color} color
   * @param {number} amount
   * @returns {void}
   */
  addTint(color, amount) {
    this.tint.r += color.r * amount;
    this.tint.g += color.g * amount;
    this.tint.b += color.b * amount;
  }

  /**
   * @param {THREE.Color} color
   * @param {number} amount
   * @returns {void}
   */
  addFlash(color, amount) {
    this.flash.r += color.r * amount;
    this.flash.g += color.g * amount;
    this.flash.b += color.b * amount;
  }

  /** @param {number} value @returns {void} */
  raiseDesat(value) {
    if (value > this.desat) this.desat = value;
  }

  /** @param {number} value @returns {void} */
  raiseDarken(value) {
    if (value > this.darken) this.darken = value;
  }

  /** @param {number} value @returns {void} */
  raiseVignette(value) {
    if (value > this.vignette) this.vignette = value;
  }

  /** @param {number} value @returns {void} */
  raiseAberration(value) {
    if (value > this.aberration) this.aberration = value;
  }

  /** @param {number} value @returns {void} */
  raiseHeat(value) {
    if (value > this.heat) this.heat = value;
  }

  /** @param {number} value @returns {void} */
  raiseExposure(value) {
    if (value > this.exposure) this.exposure = value;
  }

  /** @param {number} value @returns {void} */
  raiseBloom(value) {
    if (value > this.bloom) this.bloom = value;
  }

  /**
   * @param {GradePass} pass
   * @param {number} time
   * @returns {void}
   */
  applyTo(pass, time) {
    const u = pass.uniforms;
    u.uTint.value.copy(this.tint);
    u.uFlash.value.copy(this.flash).multiplyScalar(0.42);
    u.uDesat.value = this.desat;
    u.uDarken.value = this.darken;
    u.uVignette.value = this.vignette;
    u.uGrain.value = this.grain;
    u.uAberration.value = this.aberration;
    u.uHeat.value = this.heat;
    u.uTime.value = time;
    u.uExposure.value = this.exposure;
  }
}