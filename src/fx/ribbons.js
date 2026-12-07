/**
 * Pooled additive light ribbons built from a dynamic triangle strip.
 * @module fx/ribbons
 */
import * as THREE from 'three';
import { clamp, lerp } from './utils.js';

const MAX_SEGMENTS = 48;
const MAX_POINTS = MAX_SEGMENTS + 1;

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uOpacity;
uniform float uIntensity;
uniform float uTime;
uniform float uFlow;
uniform float uFlowFreq;
uniform float uSoftness;
varying vec2 vUv;

void main() {
  float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
  across = pow(clamp(across, 0.0, 1.0), uSoftness);
  float along = smoothstep(0.0, 0.03, vUv.y) * (1.0 - smoothstep(0.97, 1.0, vUv.y));
  float flow = 1.0;
  if (uFlow > 0.0) flow = 0.62 + 0.38 * sin(vUv.y * uFlowFreq - uTime * uFlow);
  vec3 col = mix(uColorA, uColorB, vUv.y);
  float a = across * along * flow * uOpacity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col * uIntensity * a, 1.0);
}
`;

class Ribbon {
  /** @param {THREE.Color} colorA @param {THREE.Color} colorB */
  constructor() {
    this.width = 0.02;
    this.widthStart = 1;
    this.widthEnd = 1;
    this.tipFade = 0.1;
    this.positions = new Float32Array(MAX_POINTS * 2 * 3);
    this.uvs = new Float32Array(MAX_POINTS * 2 * 2);
    const indices = new Uint16Array(MAX_SEGMENTS * 6);
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices[i * 6] = a;
      indices[i * 6 + 1] = b;
      indices[i * 6 + 2] = c;
      indices[i * 6 + 3] = b;
      indices[i * 6 + 4] = d;
      indices[i * 6 + 5] = c;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColorA: { value: new THREE.Color(0xffffff) },
        uColorB: { value: new THREE.Color(0xffffff) },
        uOpacity: { value: 1 },
        uIntensity: { value: 1.5 },
        uTime: { value: 0 },
        uFlow: { value: 0 },
        uFlowFreq: { value: 28 },
        uSoftness: { value: 1.4 },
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
    this.mesh.renderOrder = 9;
    this.inUse = false;
    this.livePoints = 0;
  }

  /**
   * @param {{colorA:THREE.Color, colorB:THREE.Color, width:number, widthStart?:number, widthEnd?:number, tipFade?:number, opacity:number, intensity:number, flow?:number, flowFreq?:number, softness?:number}} style
   * @returns {void}
   */
  configure(style) {
    const uniforms = this.material.uniforms;
    uniforms.uColorA.value.copy(style.colorA);
    uniforms.uColorB.value.copy(style.colorB || style.colorA);
    uniforms.uOpacity.value = style.opacity;
    uniforms.uIntensity.value = style.intensity;
    uniforms.uFlow.value = style.flow ?? 0;
    uniforms.uFlowFreq.value = style.flowFreq ?? 28;
    uniforms.uSoftness.value = style.softness ?? 1.4;
    this.width = style.width;
    this.widthStart = style.widthStart ?? 1;
    this.widthEnd = style.widthEnd ?? 1;
    this.tipFade = style.tipFade ?? 0.08;
  }

  /**
   * @param {Float32Array|number[]} px
   * @param {Float32Array|number[]} py
   * @param {number} count
   * @returns {void}
   */
  setPath(px, py, count) {
    const n = clamp(count | 0, 2, MAX_POINTS);
    const pos = this.positions;
    const uvs = this.uvs;
    for (let i = 0; i < n; i++) {
      const prev = i > 0 ? i - 1 : 0;
      const next = i < n - 1 ? i + 1 : n - 1;
      let dx = px[next] - px[prev];
      let dy = py[next] - py[prev];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const t = n === 1 ? 0 : i / (n - 1);
      let half = this.width * lerp(this.widthStart, this.widthEnd, t);
      if (this.tipFade > 0) {
        half *= Math.min(1, Math.min(t, 1 - t) / this.tipFade);
      }
      const nx = -dy * half;
      const ny = dx * half;
      const a = i * 6;
      const b = a + 3;
      pos[a] = px[i] - nx;
      pos[a + 1] = py[i] - ny;
      pos[a + 2] = 0;
      pos[b] = px[i] + nx;
      pos[b + 1] = py[i] + ny;
      pos[b + 2] = 0;
      const uv = i * 4;
      uvs[uv] = 0;
      uvs[uv + 1] = t;
      uvs[uv + 2] = 1;
      uvs[uv + 3] = t;
    }
    this.livePoints = n;
    this.geometry.setDrawRange(0, (n - 1) * 6);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.uv.needsUpdate = true;
    this.mesh.visible = true;
  }

  /** @param {number} dt @returns {void} */
  advance(dt) {
    this.material.uniforms.uTime.value += dt;
  }

  /** @returns {void} */
  reset() {
    this.livePoints = 0;
    this.geometry.setDrawRange(0, 0);
    this.material.uniforms.uTime.value = 0;
    this.mesh.visible = false;
  }

  /** @returns {void} */
  clear() {
    this.geometry.setDrawRange(0, 0);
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

/** @module fx/ribbons */
export class RibbonPool {
  constructor() {
    /** @type {Ribbon[]} */
    this.ribbons = [];
    /** @type {Ribbon[]} */
    this.free = [];
  }

  /** @returns {Ribbon|null} */
  acquire() {
    let ribbon = this.free.pop();
    if (!ribbon) {
      if (this.ribbons.length >= 16) return null;
      ribbon = new Ribbon();
      this.ribbons.push(ribbon);
    }
    ribbon.inUse = true;
    ribbon.reset();
    return ribbon;
  }

  /** @param {Ribbon} ribbon @returns {void} */
  release(ribbon) {
    if (!ribbon || !ribbon.inUse) return;
    ribbon.inUse = false;
    ribbon.clear();
    this.free.push(ribbon);
  }

  /** @returns {void} */
  dispose() {
    for (const ribbon of this.ribbons) ribbon.dispose();
    this.ribbons.length = 0;
    this.free.length = 0;
  }
}

export { Ribbon };
