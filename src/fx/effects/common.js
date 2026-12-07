/**
 * Small object factories shared by spell effects.
 * @module fx/effects/common
 */
import * as THREE from 'three';

export const QUAD_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Additive sprite from a procedural texture. Caller owns the material.
 * @param {THREE.Texture} map
 * @param {string|number|THREE.Color} color
 * @param {number} [opacity]
 * @param {{intensity?:number, blending?:THREE.Blending, renderOrder?:number}} [options]
 * @returns {THREE.Sprite}
 */
export function createSprite(map, color, opacity = 1, options = {}) {
  const material = new THREE.SpriteMaterial({
    map,
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
    blending: options.blending ?? THREE.AdditiveBlending,
    toneMapped: false,
  });
  material.color.multiplyScalar((options.intensity ?? 1) * 0.7);
  const sprite = new THREE.Sprite(material);
  sprite.frustumCulled = false;
  sprite.renderOrder = options.renderOrder ?? 6;
  return sprite;
}

/**
 * @param {THREE.Sprite} sprite
 * @param {number} x
 * @param {number} y
 * @param {number} scale
 * @param {number} opacity
 * @returns {void}
 */
export function placeSprite(sprite, x, y, scale, opacity) {
  sprite.position.set(x, y, 0);
  sprite.scale.set(scale, scale, 1);
  sprite.material.opacity = opacity;
}

/**
 * @param {THREE.Sprite|null} sprite
 * @returns {void}
 */
export function disposeSprite(sprite) {
  if (!sprite) return;
  sprite.removeFromParent();
  sprite.material.dispose();
}

/**
 * Fullscreen-ish quad with a custom fragment shader, used for keyholes, clock
 * faces, light curtains, etc.
 * @param {string} fragmentShader
 * @param {Object<string, {value: any}>} uniforms
 * @param {{blending?:THREE.Blending, renderOrder?:number}} [options]
 * @returns {THREE.Mesh}
 */
export function createShaderPlane(fragmentShader, uniforms, options = {}) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: QUAD_VERTEX,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: options.blending ?? THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = options.renderOrder ?? 7;
  return mesh;
}

/**
 * @param {THREE.Mesh|null} mesh
 * @returns {void}
 */
export function disposeMesh(mesh) {
  if (!mesh) return;
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
}