/**
 * Fullscreen camera-feed background: cover-fit, horizontally mirrored (the page
 * preview is a mirror), dimmed and desaturated. Falls back to a procedural
 * deep-space gradient with stars while the video is not ready.
 * @module fx/background
 */
import * as THREE from 'three';

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = `
uniform sampler2D uVideo;
uniform float uHasVideo;
uniform float uVideoAspect;
uniform float uScreenAspect;
uniform float uTime;
uniform float uDim;
uniform float uDesat;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 fallback(vec2 uv) {
  vec2 p = uv - 0.5;
  vec3 top = vec3(0.012, 0.017, 0.042);
  vec3 bottom = vec3(0.004, 0.005, 0.013);
  vec3 col = mix(bottom, top, uv.y);
  float neb = exp(-dot(p * vec2(1.4, 2.2), p * vec2(1.4, 2.2)) * 3.5);
  col += vec3(0.052, 0.028, 0.105) * neb * (0.7 + 0.3 * sin(uTime * 0.2 + uv.x * 4.0));

  vec2 g1 = uv * vec2(uScreenAspect, 1.0) * vec2(110.0, 70.0);
  vec2 c1 = floor(g1);
  vec2 f1 = fract(g1) - 0.5;
  float h1 = hash21(c1);
  float star1 = smoothstep(0.055, 0.0, length(f1)) * step(0.985, h1);
  star1 *= 0.5 + 0.5 * sin(uTime * (1.2 + h1 * 2.0) + h1 * 40.0);

  vec2 g2 = uv * vec2(uScreenAspect, 1.0) * vec2(46.0, 30.0) + 17.0;
  vec2 c2 = floor(g2);
  vec2 f2 = fract(g2) - 0.5;
  float h2 = hash21(c2);
  float star2 = smoothstep(0.09, 0.0, length(f2)) * step(0.972, h2);

  col += vec3(0.7, 0.82, 1.0) * star1 * 0.9;
  col += vec3(1.0, 0.9, 0.75) * star2 * 0.5;
  return col;
}

void main() {
  vec3 col = fallback(vUv);
  if (uHasVideo > 0.001) {
    vec2 uv = vUv;
    float va = uVideoAspect;
    float sa = uScreenAspect;
    if (va > sa) uv.x = (uv.x - 0.5) / (va / sa) + 0.5;
    else uv.y = (uv.y - 0.5) / (sa / va) + 0.5;
    uv.x = 1.0 - uv.x;
    uv = clamp(uv, 0.001, 0.999);
    vec3 video = texture2D(uVideo, uv).rgb;
    float luma = dot(video, vec3(0.2126, 0.7152, 0.0722));
    video = mix(video, vec3(luma), uDesat);
    video *= uDim;
    video = pow(video, vec3(1.12));
    col = mix(col, video, uHasVideo);
  }
  float grain = hash21(gl_FragCoord.xy + fract(uTime) * vec2(37.0, 17.0));
  col += (grain - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** @module fx/background */
export class VideoBackground {
  /**
   * @param {HTMLVideoElement|null} video
   */
  constructor(video) {
    this.video = video || null;
    this.texture = null;
    this.videoWeight = 0;
    this.time = 0;
    this.videoAspect = 16 / 9;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uVideo: { value: null },
        uHasVideo: { value: 0 },
        uVideoAspect: { value: 16 / 9 },
        uScreenAspect: { value: 16 / 9 },
        uTime: { value: 0 },
        uDim: { value: 0.36 },
        uDesat: { value: 0.5 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      toneMapped: false,
    });
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.mesh.position.z = -2;

    if (video) this.attachVideo(video);
  }

  /**
   * @param {HTMLVideoElement} video
   * @returns {void}
   */
  attachVideo(video) {
    this.detachVideo();
    this.video = video;
    try {
      const texture = new THREE.VideoTexture(video);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      this.texture = texture;
      this.material.uniforms.uVideo.value = texture;
    } catch (error) {
      console.warn('[MagicStage] unable to create video texture', error);
    }
  }

  /** @returns {void} */
  detachVideo() {
    if (this.texture) {
      this.material.uniforms.uVideo.value = null;
      this.texture.dispose();
      this.texture = null;
    }
  }

  /**
   * @param {number} width World width (height is always 1)
   * @param {number} height World height
   * @returns {void}
   */
  resize(width, height) {
    this.material.uniforms.uScreenAspect.value = width / Math.max(0.0001, height);
    this.mesh.scale.set(width * 1.3, height * 1.3, 1);
  }

  /**
   * @param {number} dt
   * @returns {void}
   */
  update(dt) {
    this.time += dt;
    const uniforms = this.material.uniforms;
    uniforms.uTime.value = this.time;
    const video = this.video;
    const ready = !!video && video.readyState >= 2 && video.videoWidth > 0;
    if (ready) {
      this.videoAspect = video.videoWidth / video.videoHeight;
      uniforms.uVideoAspect.value = this.videoAspect;
    }
    const target = ready ? 1 : 0;
    this.videoWeight += (target - this.videoWeight) * Math.min(1, dt * 4);
    uniforms.uHasVideo.value = this.videoWeight;
  }

  /** @returns {void} */
  dispose() {
    this.detachVideo();
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}
