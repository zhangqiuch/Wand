/**
 * MagicStage — fullscreen browser spell-FX layer.
 *
 * Owns the WebGL renderer, the video background, pooled particles / ribbons /
 * waves, a bloom + grade post chain, and up to three concurrent spell effects.
 *
 * Usage:
 *   const stage = new MagicStage({ canvas, video });
 *   await stage.init();
 *   stage.cast('lumos', { x: 0.5, y: 0.6 });
 *   stage.update(dt);            // every animation frame
 *
 * @module fx/magic-stage
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getSpell } from '../data/spells.js';
import { createTextures } from './textures.js';
import { ParticlePool } from './particles.js';
import { RibbonPool } from './ribbons.js';
import { WavePool } from './waves.js';
import { GradePass, GradeAccumulator } from './grade.js';
import { VideoBackground } from './background.js';
import { ParchmentBackdrop } from './parchment.js';
import { getEffectFactory } from './effects/index.js';
import { clamp, screenToWorld } from './utils.js';

/** @typedef {import('./context.js').MagicStageOptions} MagicStageOptions */
/** @typedef {import('./context.js').FxEffect} FxEffect */

/**
 * Quality tiers. DPR is capped at 2 on high and 1.25 on low.
 * @type {Record<string, {dpr:number, particle:number, bloom:number, bloomScale:number, threshold:number}>}
 */
const QUALITY = {
  high: { dpr: 2, particle: 1, bloom: 0.38, bloomScale: 1, threshold: 0.72 },
  medium: { dpr: 1.75, particle: 0.7, bloom: 0.34, bloomScale: 1, threshold: 0.74 },
  low: { dpr: 1.25, particle: 0.45, bloom: 0.28, bloomScale: 0.5, threshold: 0.76 },
};

const MAX_EFFECTS_DEFAULT = 3;

/**
 * @typedef {Object} EffectRecord
 * @property {string} id
 * @property {FxEffect} effect
 * @property {THREE.Group} root
 * @property {number} elapsed
 * @property {number} duration
 */

export class MagicStage {
  /**
   * @param {{canvas: HTMLCanvasElement, video?: HTMLVideoElement} & MagicStageOptions} options
   */
  constructor(options) {
    if (!options || !options.canvas) throw new Error('MagicStage requires a canvas');
    /** @type {HTMLCanvasElement} */
    this.canvas = options.canvas;
    /** @type {HTMLVideoElement|null} */
    this.video = options.video || null;

    this.ready = false;
    this.failed = false;
    this.disposed = false;
    this.hidden = false;
    this.contextLost = false;
    /** @type {boolean} */
    this._parchmentWanted = false;

    /** @type {'low'|'medium'|'high'} */
    this._qualityLevel = QUALITY[options.quality] ? options.quality : 'high';
    this.adaptive = options.adaptiveQuality !== false;
    this.maxEffects = Math.max(1, Math.min(4, options.maxEffects ?? MAX_EFFECTS_DEFAULT));

    /** @type {EffectRecord[]} */
    this._effects = [];
    this._time = 0;
    this._viewWidth = 1;
    this._viewHeight = 1;
    this._bufferWidth = 1;
    this._bufferHeight = 1;
    this._cssWidth = 1;
    this._cssHeight = 1;

    this._grade = new GradeAccumulator();
    this._shakeAmp = 0;
    this._shakeTime = 0;
    this._shakeDuration = 1;
    this._floatAmp = 0;
    this._floatRequest = 0;

    this._emaDt = 0.016;
    this._slowTime = 0;
    this._warmup = 0;
    this._renderWarned = false;
    this._warnedIds = new Set();
    this._bound = {};

    /** @type {THREE.WebGLRenderer|null} */
    this.renderer = null;
    /** @type {THREE.Scene|null} */
    this.scene = null;
    /** @type {THREE.OrthographicCamera|null} */
    this.camera = null;
    /** @type {THREE.Group|null} */
    this.effectsRoot = null;
    /** @type {import('./textures.js').TextureLibrary|null} */
    this.textures = null;
    /** @type {ParticlePool|null} */
    this.particles = null;
    /** @type {RibbonPool|null} */
    this.ribbons = null;
    /** @type {WavePool|null} */
    this.waves = null;
    /** @type {EffectComposer|null} */
    this.composer = null;
    /** @type {RenderPass|null} */
    this.renderPass = null;
    /** @type {UnrealBloomPass|null} */
    this.bloomPass = null;
    /** @type {GradePass|null} */
    this.gradePass = null;
    /** @type {OutputPass|null} */
    this.outputPass = null;
    /** @type {VideoBackground|null} */
    this.background = null;
    /** @type {ParchmentBackdrop|null} */
    this.parchment = null;
  }

  /** @returns {number} Currently playing effect count. */
  get activeCount() {
    return this._effects.length;
  }

  /**
   * Build the renderer, textures, pools and post-processing chain.
   * Safe to call more than once; returns false when WebGL is unavailable.
   * @returns {Promise<boolean>}
   */
  async init() {
    if (this.ready) return true;
    if (this.disposed || this.failed) return false;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        alpha: false,
        stencil: false,
        depth: false,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      this.failed = true;
      console.warn('[MagicStage] WebGL is unavailable; FX layer disabled.', error);
      return false;
    }

    const renderer = this.renderer;
    renderer.setClearColor(0x04050a, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 50);
    this.camera.position.set(0, 0, 10);
    this.effectsRoot = new THREE.Group();
    this.scene.add(this.effectsRoot);

    try {
      this.textures = createTextures();
    } catch (error) {
      this.failed = true;
      console.warn('[MagicStage] failed to generate procedural textures.', error);
      this._cleanupAfterFailedInit();
      return false;
    }

    this.background = new VideoBackground(this.video);
    this.scene.add(this.background.mesh);

    this.parchment = new ParchmentBackdrop(this.textures.parchment);
    this.scene.add(this.parchment.mesh);

    this.particles = new ParticlePool(this.textures.atlas);
    this.ribbons = new RibbonPool();
    this.waves = new WavePool();

    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(256, 256),
      QUALITY[this._qualityLevel].bloom,
      0.7,
      QUALITY[this._qualityLevel].threshold,
    );
    this.gradePass = new GradePass();
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.outputPass);

    this.resize();
    this.ready = true;
    this.setParchment(this._parchmentWanted);
    this._attachEvents();
    return true;
  }

  /**
   * Resize render targets, camera frustum and pooled uniforms from the canvas
   * CSS size and the current quality tier. Safe before init (no-op).
   * @returns {void}
   */
  resize() {
    if (!this.renderer || !this.camera || !this.composer) return;
    const hasWindow = typeof window !== 'undefined';
    let width = this.canvas.clientWidth || (hasWindow ? window.innerWidth : 0) || 1280;
    let height = this.canvas.clientHeight || (hasWindow ? window.innerHeight : 0) || 720;
    width = Math.max(1, width);
    height = Math.max(1, height);

    const dpr = Math.min(hasWindow ? window.devicePixelRatio || 1 : 1, QUALITY[this._qualityLevel].dpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);

    this._cssWidth = width;
    this._cssHeight = height;
    this._viewWidth = width / height;
    this._viewHeight = 1;
    this._bufferWidth = width * dpr;
    this._bufferHeight = height * dpr;

    this.camera.left = -this._viewWidth * 0.5;
    this.camera.right = this._viewWidth * 0.5;
    this.camera.top = 0.5;
    this.camera.bottom = -0.5;
    this.camera.updateProjectionMatrix();

    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const tier = QUALITY[this._qualityLevel];
    this.bloomPass.threshold = tier.threshold;
    if (tier.bloomScale !== 1) {
      this.bloomPass.setSize(this._bufferWidth * tier.bloomScale, this._bufferHeight * tier.bloomScale);
    }

    this.background.resize(this._viewWidth, this._viewHeight);
    if (this.parchment) this.parchment.resize(this._viewWidth, this._viewHeight);
    this.particles.setPixelScale(this._bufferHeight);
  }

  /**
   * Switch quality tier. Affects DPR, bloom resolution and the particle budget of
   * newly cast effects.
   * @param {'low'|'medium'|'high'|number} level
   * @returns {void}
   */
  setQuality(level) {
    if (this.disposed) return;
    let next = level;
    if (typeof level === 'number') next = level <= 0 ? 'low' : level === 1 ? 'medium' : 'high';
    if (!QUALITY[next]) {
      console.warn('[MagicStage] unknown quality level: ' + String(level));
      return;
    }
    this._qualityLevel = next;
    if (this.ready) this.resize();
  }

  /**
   * Replace the camera background with the opaque parchment sheet (or restore
   * the camera). Effects keep rendering in the same scene, so they appear on the
   * parchment. Safe before init: the choice is applied once the stage is ready.
   * @param {boolean} enabled
   * @returns {void}
   */
  setParchment(enabled) {
    this._parchmentWanted = Boolean(enabled);
    if (!this.ready) return;
    if (this.parchment) this.parchment.setVisible(this._parchmentWanted);
    if (this.background) this.background.mesh.visible = !this._parchmentWanted;
  }

  /** @returns {boolean} */
  get parchmentVisible() {
    return this._parchmentWanted;
  }

  /** Stop every active effect immediately (QA / scene reset). */
  clearEffects() {
    while (this._effects.length > 0) this._disposeEffectAt(this._effects.length - 1);
  }

  /**
   * Trigger a spell. Unknown ids, uninitialised stages and invalid origins are
   * ignored safely. Casting beyond the concurrent cap recycles the oldest effect.
   * @param {string} spellId
   * @param {{x:number, y:number}} [origin] Normalized screen coords (x mirrored).
   * @returns {boolean} true when an effect was spawned.
   */
  cast(spellId, origin) {
    if (!this.ready || this.disposed || this.contextLost || !this.scene) return false;
    const spell = getSpell(spellId);
    if (!spell) {
      if (!this._warnedIds.has(spellId)) {
        this._warnedIds.add(spellId);
        console.warn('[MagicStage] ignoring unknown spell id: ' + String(spellId));
      }
      return false;
    }
    const factory = getEffectFactory(spellId);
    if (!factory) {
      console.warn('[MagicStage] no FX factory for spell: ' + spellId);
      return false;
    }

    const ox = origin && Number.isFinite(origin.x) ? clamp(origin.x, 0, 1) : 0.5;
    const oy = origin && Number.isFinite(origin.y) ? clamp(origin.y, 0, 1) : 0.5;

    while (this._effects.length >= this.maxEffects) {
      this._disposeEffectAt(0);
    }

    const root = new THREE.Group();
    this.effectsRoot.add(root);
    const ctx = {
      root,
      spell,
      originWorld: screenToWorld(ox, oy, this._viewWidth),
      viewport: { width: this._viewWidth, height: this._viewHeight },
      qualityScale: QUALITY[this._qualityLevel].particle,
      textures: this.textures,
      particles: this.particles,
      ribbons: this.ribbons,
      waves: this.waves,
      grade: this._grade,
      shake: (strength, duration) => this._addShake(strength, duration),
      float: (strength) => this._addFloat(strength),
      toWorld: (x, y) => screenToWorld(x, y, this._viewWidth),
    };

    let effect = null;
    try {
      effect = factory(ctx, { x: ox, y: oy });
    } catch (error) {
      console.warn('[MagicStage] failed to create effect: ' + spellId, error);
      root.removeFromParent();
      return false;
    }
    if (!effect || typeof effect.update !== 'function') {
      console.warn('[MagicStage] factory returned an invalid effect: ' + spellId);
      root.removeFromParent();
      return false;
    }

    const record = {
      id: spellId,
      effect,
      root,
      elapsed: 0,
      duration: Math.max(0.5, effect.duration || spell.effect.duration || 4),
    };
    this._effects.push(record);
    try {
      effect.update(0, 0);
    } catch (error) {
      console.warn('[MagicStage] effect update failed on spawn: ' + spellId, error);
    }
    return true;
  }

  /**
   * Advance effects and render one frame. Call from the app's animation loop.
   * @param {number} dt Delta seconds.
   * @returns {void}
   */
  update(dt) {
    if (!this.ready || this.disposed || this.hidden || this.contextLost) return;
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 0.05);
    this._time += step;
    this._grade.reset();
    this._floatRequest = 0;

    for (let i = this._effects.length - 1; i >= 0; i--) {
      const record = this._effects[i];
      record.elapsed += step;
      try {
        record.effect.update(record.elapsed, step);
      } catch (error) {
        console.warn('[MagicStage] effect update failed: ' + record.id, error);
        this._disposeEffectAt(i);
        continue;
      }
      if (record.elapsed >= record.duration) this._disposeEffectAt(i);
    }

    this.background.update(step);
    this._grade.applyTo(this.gradePass, this._time);
    this.bloomPass.strength = Math.min(0.95, QUALITY[this._qualityLevel].bloom + this._grade.bloom * 0.5);
    this._updateCamera(step);
    this._updateAdaptive(step);

    try {
      this.composer.render(step);
    } catch (error) {
      if (!this._renderWarned) {
        this._renderWarned = true;
        console.warn('[MagicStage] render failed; FX layer paused.', error);
      }
    }
  }

  /**
   * Debug snapshot for host UI / tests.
   * @returns {{ready:boolean, quality:string, activeEffects:string[], particles:number, ribbons:number, waves:number, buffer:{width:number,height:number}}}
   */
  getDebugInfo() {
    return {
      ready: this.ready,
      quality: this._qualityLevel,
      activeEffects: this._effects.map((record) => record.id),
      parchment: Boolean(this._parchmentWanted),
      particles: this.particles ? this.particles.fields.length - this.particles.free.length : 0,
      ribbons: this.ribbons ? this.ribbons.ribbons.length - this.ribbons.free.length : 0,
      waves: this.waves ? this.waves.waves.length - this.waves.free.length : 0,
      buffer: { width: Math.round(this._bufferWidth), height: Math.round(this._bufferHeight) },
    };
  }

  /** Release every GPU resource. Idempotent. @returns {void} */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    this._detachEvents();

    for (let i = this._effects.length - 1; i >= 0; i--) this._disposeEffectAt(i);

    if (this.composer) {
      try {
        this.composer.dispose();
      } catch (error) {
        console.warn('[MagicStage] composer dispose failed', error);
      }
      this.composer = null;
    }
    if (this.background) {
      this.background.dispose();
      this.background = null;
    }
    if (this.parchment) {
      this.parchment.dispose();
      this.parchment = null;
    }
    if (this.particles) {
      this.particles.dispose();
      this.particles = null;
    }
    if (this.ribbons) {
      this.ribbons.dispose();
      this.ribbons = null;
    }
    if (this.waves) {
      this.waves.dispose();
      this.waves = null;
    }
    if (this.textures) {
      this.textures.dispose();
      this.textures = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.gradePass = null;
    this.outputPass = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.scene = null;
    this.camera = null;
    this.effectsRoot = null;
  }

  /** @param {number} index @returns {void} */
  _disposeEffectAt(index) {
    const record = this._effects[index];
    if (!record) return;
    this._effects.splice(index, 1);
    try {
      record.effect.dispose();
    } catch (error) {
      console.warn('[MagicStage] effect dispose failed: ' + record.id, error);
    }
    while (record.root.children.length > 0) record.root.remove(record.root.children[0]);
    record.root.removeFromParent();
  }

  /** @param {number} strength @param {number} duration @returns {void} */
  _addShake(strength, duration) {
    if (strength >= this._shakeAmp || this._shakeTime <= 0) {
      this._shakeAmp = strength;
      this._shakeTime = duration;
      this._shakeDuration = Math.max(0.001, duration);
    }
  }

  /** @param {number} strength @returns {void} */
  _addFloat(strength) {
    if (strength > this._floatRequest) this._floatRequest = strength;
  }

  /** @param {number} dt @returns {void} */
  _updateCamera(dt) {
    this._floatAmp += (this._floatRequest - this._floatAmp) * Math.min(1, dt * 6);
    let shakeX = 0;
    let shakeY = 0;
    let roll = 0;
    if (this._shakeTime > 0) {
      this._shakeTime -= dt;
      const k = Math.max(0, this._shakeTime / this._shakeDuration);
      const amp = this._shakeAmp * k * k;
      shakeX = Math.sin(this._time * 97.0) * amp;
      shakeY = Math.sin(this._time * 71.0 + 1.3) * amp * 0.7;
      roll = Math.sin(this._time * 61.0) * amp * 0.8;
      if (this._shakeTime <= 0) this._shakeAmp = 0;
    }
    this.camera.position.x = shakeX;
    this.camera.position.y = shakeY + Math.sin(this._time * 1.2) * this._floatAmp * 2.5;
    this.camera.rotation.z = roll;
  }

  /** @param {number} dt @returns {void} */
  _updateAdaptive(dt) {
    if (!this.adaptive || this._qualityLevel === 'low') return;
    this._warmup += dt;
    if (this._warmup < 2) return;
    this._emaDt = this._emaDt * 0.92 + dt * 0.08;
    if (this._emaDt > 1 / 42) this._slowTime += dt;
    else this._slowTime = Math.max(0, this._slowTime - dt * 1.2);
    if (this._slowTime > 3) {
      const next = this._qualityLevel === 'high' ? 'medium' : 'low';
      console.warn('[MagicStage] sustained slow frames, quality -> ' + next);
      this.setQuality(next);
      this._slowTime = 0;
      this._emaDt = 0.016;
      this._warmup = 0;
    }
  }

  /** @returns {void} */
  _attachEvents() {
    if (typeof window !== 'undefined') {
      this._bound.resize = () => this.resize();
      window.addEventListener('resize', this._bound.resize, { passive: true });
      this._bound.orientation = () => this.resize();
      window.addEventListener('orientationchange', this._bound.orientation, { passive: true });
    }
    if (typeof document !== 'undefined') {
      this._bound.visibility = () => {
        this.hidden = document.visibilityState === 'hidden';
        if (!this.hidden) {
          this._slowTime = 0;
          this._emaDt = 0.016;
          this._warmup = 0;
        }
      };
      document.addEventListener('visibilitychange', this._bound.visibility);
    }
    this._bound.contextLost = (event) => {
      event.preventDefault();
      this.contextLost = true;
      console.warn('[MagicStage] WebGL context lost.');
    };
    this._bound.contextRestored = () => {
      this.contextLost = false;
      this._renderWarned = false;
      console.info('[MagicStage] WebGL context restored.');
    };
    this.canvas.addEventListener('webglcontextlost', this._bound.contextLost);
    this.canvas.addEventListener('webglcontextrestored', this._bound.contextRestored);
    if (this.video) {
      this._bound.videoMeta = () => this.resize();
      this.video.addEventListener('loadedmetadata', this._bound.videoMeta);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this._bound.resizeObserver = new ResizeObserver(() => this.resize());
      this._bound.resizeObserver.observe(this.canvas);
    }
  }

  /** @returns {void} */
  _detachEvents() {
    if (typeof window !== 'undefined' && this._bound.resize) {
      window.removeEventListener('resize', this._bound.resize);
      window.removeEventListener('orientationchange', this._bound.orientation);
    }
    if (typeof document !== 'undefined' && this._bound.visibility) {
      document.removeEventListener('visibilitychange', this._bound.visibility);
    }
    if (this._bound.contextLost) this.canvas.removeEventListener('webglcontextlost', this._bound.contextLost);
    if (this._bound.contextRestored) this.canvas.removeEventListener('webglcontextrestored', this._bound.contextRestored);
    if (this.video && this._bound.videoMeta) this.video.removeEventListener('loadedmetadata', this._bound.videoMeta);
    if (this._bound.resizeObserver) this._bound.resizeObserver.disconnect();
    this._bound = {};
  }

  /** @returns {void} */
  _cleanupAfterFailedInit() {
    if (this.textures) {
      this.textures.dispose();
      this.textures = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

export default MagicStage;