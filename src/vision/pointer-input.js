/**
 * Mouse / trackpad / touch fallback for drawing wand gestures without a camera.
 *
 * Used for demos and QA (pointer mode). It feeds the same recognition pipeline
 * as the camera path; only stroke segmentation tuning differs.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 */

/** Elements whose pointer interaction must not start a demo stroke. */
const INTERACTIVE_SELECTOR = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'label',
  '[contenteditable="true"]',
  '[data-ui]',
  '[role="button"]',
  '[role="slider"]',
  '[role="textbox"]',
].join(', ');

/**
 * @param {Element|null|undefined} target
 * @returns {boolean} true when the pointer landed on interactive UI
 */
function isInteractiveTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  try {
    return Boolean(target.closest(INTERACTIVE_SELECTOR));
  } catch {
    return false;
  }
}

/** Listens to window pointer events and reports normalised strokes. */
export class PointerInput {
  /**
   * @param {{
   *   onSample: (point: Vec2, timestampMs: number) => void,
   *   onEnd: (timestampMs: number) => void,
   *   onCancel: (reason: string) => void,
   *   ignoreExtraSelector?: string
   * }} options
   */
  constructor(options) {
    this.onSample = options.onSample;
    this.onEnd = options.onEnd;
    this.onCancel = options.onCancel;
    this.ignoreExtraSelector = options.ignoreExtraSelector || '';
    this.attached = false;
    /** @type {number|null} */
    this.activePointerId = null;
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerCancel = this._onPointerCancel.bind(this);
    this._onBlur = this._onBlur.bind(this);
  }

  attach() {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    window.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerCancel, { passive: true });
    window.addEventListener('blur', this._onBlur);
  }

  detach() {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('pointerdown', this._onPointerDown, { passive: false });
    window.removeEventListener('pointermove', this._onPointerMove, { passive: true });
    window.removeEventListener('pointerup', this._onPointerUp, { passive: true });
    window.removeEventListener('pointercancel', this._onPointerCancel, { passive: true });
    window.removeEventListener('blur', this._onBlur);
    if (this.activePointerId !== null) {
      this.activePointerId = null;
      this._notifyCancel('detached');
    }
  }

  /**
   * @param {PointerEvent} event
   * @returns {Vec2|null}
   */
  _toScreen(event) {
    if (typeof window === 'undefined' || !window.innerWidth || !window.innerHeight) return null;
    const x = event.clientX / window.innerWidth;
    const y = event.clientY / window.innerHeight;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  }

  /** @param {PointerEvent} event */
  _onPointerDown(event) {
    if (this.activePointerId !== null) return;
    if (!event.isPrimary) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (this.ignoreExtraSelector) {
      try {
        if (event.target && typeof event.target.closest === 'function' && event.target.closest(this.ignoreExtraSelector)) return;
      } catch {
        // ignore selector errors
      }
    }
    if (isInteractiveTarget(event.target)) return;
    const point = this._toScreen(event);
    if (!point) return;
    this.activePointerId = event.pointerId;
    if (event.cancelable) event.preventDefault();
    try {
      this.onSample(point, performance.now());
    } catch (error) {
      console.warn('[WandInput] pointer sample handler failed', error);
    }
  }

  /** @param {PointerEvent} event */
  _onPointerMove(event) {
    if (this.activePointerId === null || event.pointerId !== this.activePointerId) return;
    const point = this._toScreen(event);
    if (!point) return;
    try {
      this.onSample(point, performance.now());
    } catch (error) {
      console.warn('[WandInput] pointer sample handler failed', error);
    }
  }

  /** @param {PointerEvent} event */
  _onPointerUp(event) {
    if (this.activePointerId === null || event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    try {
      this.onEnd(performance.now());
    } catch (error) {
      console.warn('[WandInput] pointer end handler failed', error);
    }
  }

  /** @param {PointerEvent} event */
  _onPointerCancel(event) {
    if (this.activePointerId === null || event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this._notifyCancel('pointercancel');
  }

  /** @param {string} reason */
  _notifyCancel(reason) {
    try {
      this.onCancel(reason);
    } catch (error) {
      console.warn('[WandInput] pointer cancel handler failed', error);
    }
  }

  _onBlur() {
    if (this.activePointerId === null) return;
    this.activePointerId = null;
    this._notifyCancel('blur');
  }
}
