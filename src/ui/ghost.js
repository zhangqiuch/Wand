/** @typedef {import('../types.js').Vec2} Vec2 */
/** @typedef {import('../types.js').Spell} Spell */

/**
 * Animated SVG stroke guide. Coordinates are the spell's normalized 0..1 points,
 * mapped to a 0..100 viewBox which is stretched over the viewport.
 */
const GHOST_SCALE = 0.55;
const GHOST_CX = 0.5;
const GHOST_CY = 0.6;
const GHOST_SRC_CY = 0.48;

export class GhostGuide {
  constructor(layer, path, start, end) {
    this.layer = layer;
    this.path = path;
    this.start = start;
    this.end = end;
    this.visible = false;
    this.gradientStops = layer.querySelectorAll('#ghost-gradient stop');
  }

  /** @param {Spell} spell @param {{solid?: boolean}} [opts] */
  show(spell, opts = {}) {
    if (!spell) return;
    const pts = spell.gesture.points;
    if (!pts || pts.length < 2) return;
    const d = this.toPath(pts);
    this.path.setAttribute('d', d);
    this.path.style.stroke = 'url(#ghost-gradient)';
    this.path.classList.toggle('is-solid', !!opts.solid);
    const firstMapped = this.mapPoint(pts[0]);
    const lastMapped = this.mapPoint(pts[pts.length - 1]);
    this.start.setAttribute('cx', String(firstMapped.x * 100));
    this.start.setAttribute('cy', String(firstMapped.y * 100));
    this.end.setAttribute('cx', String(lastMapped.x * 100));
    this.end.setAttribute('cy', String(lastMapped.y * 100));
    if (this.gradientStops.length >= 3) {
      this.gradientStops[0].setAttribute('stop-color', spell.color);
      this.gradientStops[1].setAttribute('stop-color', spell.accent || spell.color);
      this.gradientStops[2].setAttribute('stop-color', spell.color);
    }
    this.layer.classList.add('is-visible');
    this.visible = true;
  }

  hide() {
    this.layer.classList.remove('is-visible');
    this.visible = false;
  }

  /** @param {Vec2} p @returns {Vec2} */
  mapPoint(p) {
    return {
      x: GHOST_CX + (p.x - 0.5) * GHOST_SCALE,
      y: GHOST_CY + (p.y - GHOST_SRC_CY) * GHOST_SCALE,
    };
  }

  /** @param {Vec2[]} pts */
  toPath(pts) {
    const mapped = pts.map((p) => this.mapPoint(p));
    const p = (v) => (v.x * 100).toFixed(2) + ' ' + (v.y * 100).toFixed(2);
    let d = 'M' + p(mapped[0]);
    for (let i = 1; i < mapped.length - 1; i++) {
      const mid = { x: (mapped[i].x + mapped[i + 1].x) / 2, y: (mapped[i].y + mapped[i + 1].y) / 2 };
      d += ' Q' + p(mapped[i]) + ' ' + p(mid);
    }
    d += ' L' + p(mapped[mapped.length - 1]);
    return d;
  }
}