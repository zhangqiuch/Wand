/**
 * Two-hand "wand gate" state machine.
 *
 * The camera path arms only while:
 *   - the right hand (wand hand) is visible, and
 *   - the left hand is raised with an open palm facing the camera.
 *
 * Arming is debounced so a single noisy frame cannot start a stroke.
 * Once armed, losing the signal hand stops tracking immediately (the stroke is
 * cancelled); the gate stays armed for a short grace period so a one-frame
 * flicker does not replay the ready feedback.
 *
 * Pure state, no DOM: easy to unit test.
 *
 * @typedef {{
 *   rightPresent?: boolean,
 *   leftPresent?: boolean,
 *   leftOpen?: boolean,
 *   leftFacing?: boolean
 * }} GateObservation
 */

/** Stable phase names used by the HUD. */
export const GATE_PHASE = Object.freeze({
  IDLE: 'idle',
  NEED_LEFT: 'need-left',
  LEFT_CLOSED: 'left-closed',
  PALM_AWAY: 'palm-away',
  NEED_RIGHT: 'need-right',
  ARMING: 'arming',
  ARMED: 'armed',
  DISARMING: 'disarming',
  POINTER: 'pointer',
});

export class WandGate {
  /**
   * @param {{armMs?: number, disarmMs?: number}} [options]
   */
  constructor(options = {}) {
    this.armMs = Number.isFinite(options.armMs) ? Math.max(0, options.armMs) : 240;
    this.disarmMs = Number.isFinite(options.disarmMs) ? Math.max(0, options.disarmMs) : 380;
    /** @type {boolean} */
    this.armed = false;
    /** @type {number} */
    this._readySince = 0;
    /** @type {number} */
    this._lostSince = 0;
    /** @type {string} */
    this.phase = GATE_PHASE.IDLE;
    /** @type {GateObservation} */
    this.observation = {};
    /** @type {boolean} */
    this.tracking = false;
    /** @type {boolean} */
    this.pointer = false;
  }

  reset() {
    this.armed = false;
    this.tracking = false;
    this.pointer = false;
    this._readySince = 0;
    this._lostSince = 0;
    this.phase = GATE_PHASE.IDLE;
    this.observation = {};
  }

  /** @param {GateObservation} info @returns {string} */
  _waitPhase(info) {
    if (!info.leftPresent && !info.rightPresent) return GATE_PHASE.IDLE;
    if (!info.leftPresent) return GATE_PHASE.NEED_LEFT;
    if (!info.leftOpen) return GATE_PHASE.LEFT_CLOSED;
    if (!info.leftFacing) return GATE_PHASE.PALM_AWAY;
    if (!info.rightPresent) return GATE_PHASE.NEED_RIGHT;
    return GATE_PHASE.IDLE;
  }

  /**
   * Advance the gate.
   * @param {number} now performance.now-style timestamp in ms
   * @param {GateObservation} info
   * @returns {{
   *   phase: string,
   *   armed: boolean,
   *   tracking: boolean,
   *   conditions: boolean,
   *   justArmed: boolean,
   *   justDisarmed: boolean,
   *   leftPresent: boolean,
   *   rightPresent: boolean,
   *   leftOpen: boolean,
   *   leftFacing: boolean
   * }}
   */
  update(now, info = {}) {
    const timestamp = Number.isFinite(now) ? now : 0;
    const rightPresent = Boolean(info.rightPresent);
    const leftPresent = Boolean(info.leftPresent);
    const leftOpen = leftPresent && Boolean(info.leftOpen);
    const leftFacing = leftOpen && Boolean(info.leftFacing);
    const conditions = rightPresent && leftOpen && leftFacing;

    let phase = this.phase;
    let justArmed = false;
    let justDisarmed = false;

    if (conditions) {
      this._lostSince = 0;
      if (!this.armed) {
        if (!this._readySince) this._readySince = timestamp;
        if (timestamp - this._readySince >= this.armMs) {
          this.armed = true;
          this._readySince = 0;
          justArmed = true;
          phase = GATE_PHASE.ARMED;
        } else {
          phase = GATE_PHASE.ARMING;
        }
      } else {
        phase = GATE_PHASE.ARMED;
      }
    } else {
      this._readySince = 0;
      if (this.armed) {
        if (!this._lostSince) this._lostSince = timestamp;
        if (timestamp - this._lostSince >= this.disarmMs) {
          this.armed = false;
          this._lostSince = 0;
          justDisarmed = true;
          phase = this._waitPhase(info);
        } else {
          phase = GATE_PHASE.DISARMING;
        }
      } else {
        phase = this._waitPhase(info);
      }
    }

    this.phase = phase;
    this.tracking = this.armed && conditions;
    this.observation = {
      rightPresent,
      leftPresent,
      leftOpen,
      leftFacing,
    };
    return {
      phase,
      armed: this.armed,
      tracking: this.tracking,
      conditions,
      justArmed,
      justDisarmed,
      ...this.observation,
    };
  }

  /** Enter/leave the pointer fallback (mouse mode bypasses the gate). */
  setPointerMode(enabled) {
    this.pointer = Boolean(enabled);
    if (this.pointer) {
      this.armed = false;
      this.tracking = false;
      this._readySince = 0;
      this._lostSince = 0;
      this.phase = GATE_PHASE.POINTER;
    } else if (this.phase === GATE_PHASE.POINTER) {
      this.phase = GATE_PHASE.IDLE;
    }
  }
}
