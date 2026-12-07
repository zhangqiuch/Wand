/**
 * Shared JSDoc contracts for the FX layer. Runtime module, no side effects.
 * @module fx/context
 */

/**
 * @typedef {Object} FxEffect
 * @property {number} duration Absolute lifetime in seconds.
 * @property {(elapsed:number, dt:number) => void} update Advance and draw one frame.
 * @property {() => void} dispose Release every resource the effect created.
 */

/**
 * @typedef {Object} FxContext
 * @property {import('three').Group} root Group the effect may add its objects to.
 * @property {import('../types.js').Spell} spell SPELL metadata for this cast.
 * @property {{x:number, y:number}} originWorld Wand tip in world space.
 * @property {{width:number, height:number}} viewport World viewport (height is 1).
 * @property {number} qualityScale 0..1 multiplier for particle budgets.
 * @property {import('./textures.js').TextureLibrary} textures Shared procedural textures.
 * @property {import('./particles.js').ParticlePool} particles Pooled additive particle fields.
 * @property {import('./ribbons.js').RibbonPool} ribbons Pooled light ribbons.
 * @property {import('./waves.js').WavePool} waves Pooled ring / shockwave quads.
 * @property {import('./grade.js').GradeAccumulator} grade Per-frame screen grade accumulator.
 * @property {(strength:number, duration:number) => void} shake Screen shake impulse.
 * @property {(strength:number) => void} float Gentle camera drift impulse.
 * @property {(x:number, y:number) => {x:number, y:number}} toWorld Normalized screen -> world helper.
 */

/**
 * @typedef {Object} FxEffectFactory
 * @property {(ctx: FxContext, origin: {x:number,y:number}) => FxEffect} create
 */

/**
 * @typedef {Object} MagicStageOptions
 * @property {HTMLCanvasElement} canvas Fullscreen WebGL canvas.
 * @property {HTMLVideoElement} [video] Camera preview used as the background.
 * @property {'low'|'medium'|'high'} [quality] Initial quality tier.
 * @property {boolean} [adaptiveQuality] Automatically downgrade quality on sustained slow frames.
 * @property {number} [maxEffects] Concurrent spell cap (default 3).
 */

export {};
