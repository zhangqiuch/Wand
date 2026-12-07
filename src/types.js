/**
 * Shared data contracts for the wand game.
 * Coordinates are normalized screen coordinates: x 0..1 left->right, y 0..1 top->bottom.
 * The camera preview is mirrored, so the wand input already mirrors x for us.
 *
 * @typedef {{x: number, y: number}} Vec2
 * @typedef {{x: number, y: number, z?: number}} Vec3
 *
 * @typedef {Object} HandFrame
 * @property {Vec2} palmCenter       Stable palm centre, screen-normalized.
 * @property {Vec2} wandTip          Estimated wand tip, screen-normalized.
 * @property {Vec2} indexTip         Raw index fingertip, screen-normalized.
 * @property {number} handScale      Palm size as a fraction of screen height.
 * @property {number} confidence     0..1 tracking confidence.
 * @property {Vec2[]} landmarks      Raw 21 landmarks in screen-normalized coords (for debug).
 * @property {number} timestamp      performance.now()
 * @property {{phase:string, active:boolean, tracking:boolean, leftPalm:Vec2|null}} [gate] Two-hand gate snapshot.
 *
 * @typedef {Object} GestureCandidate
 * @property {string} spellId
 * @property {number} score          0..1, higher is better.
 *
 * @typedef {Object} GestureResult
 * @property {string|null} spellId    Accepted spell, or null when rejected.
 * @property {number} confidence     0..1 confidence of accepted spell.
 * @property {GestureCandidate[]} candidates  Top candidates for debug / hints.
 * @property {Vec2[]} path            Normalized input path (screen coords), for debug.
 * @property {number} durationMs
 *
 * @typedef {Object} WandStatus
 * @property {'loading'|'ready'|'no-hand'|'gating'|'camera-denied'|'error'|'pointer'} state
 * @property {string} message
 * @property {boolean} handDetected
 * @property {number} fps
 * @property {{phase:string, active:boolean, tracking:boolean, leftOpen:boolean, leftFacing:boolean, leftPalm:Vec2|null, rightPalm:Vec2|null}} [gate]
 *
 * @typedef {Object} Spell
 * @property {string} id
 * @property {number} order
 * @property {string} nameEn
 * @property {string} nameZh
 * @property {string} incantation
 * @property {string} pronunciation
 * @property {string} difficulty
 * @property {string} color
 * @property {string} accent
 * @property {string} element
 * @property {{label: string, hint: string, points: Vec2[]}} gesture
 * @property {{summary: string, duration: number, tint: string}} effect
 * @property {{title: string, prompt: string, success: string}} tutorial
 */
export {};