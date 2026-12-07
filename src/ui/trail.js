/** @typedef {import('../types.js').Vec2} Vec2 */

/**
 * Lightweight 2D trail on top of the WebGL stage. Drawn every animation frame.
 */
export class TrailRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 1;
    this.h = 1;
    this.color = '#ffd27a';
    this.accent = '#fff3c4';
    this.points = [];
    this.alpha = 0;
    this.lastPoint = null;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
  }

  /** @param {string} color @param {string} accent */
  setColor(color, accent) {
    this.color = color;
    this.accent = accent || color;
  }

  clear() {
    this.points.length = 0;
    this.alpha = 0;
    this.lastPoint = null;
  }

  /**
   * @param {Vec2[]} trail
   * @param {Vec2|null} tip
   * @param {number} dt
   */
  render(trail, tip, dt = 1 / 60) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    if (trail && trail.length > 1) {
      this.points = trail.slice(-38);
      this.lastPoint = tip || trail[trail.length - 1];
      this.alpha = Math.min(1, this.alpha + dt * 7);
    } else {
      this.alpha = Math.max(0, this.alpha - dt * 3.5);
      if (this.alpha <= 0.01) {
        this.points.length = 0;
        this.lastPoint = null;
        return;
      }
    }

    if (this.points.length < 2) return;

    const pts = this.points;
    const n = pts.length;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // wide halo
    this.strokePath(ctx, pts, n, 17, this.color, 0.055 * this.alpha, 20);
    this.strokePath(ctx, pts, n, 8, this.color, 0.12 * this.alpha, 14);
    this.strokePath(ctx, pts, n, 3.4, this.accent, 0.36 * this.alpha, 8);
    this.strokePath(ctx, pts, n, 1.25, '#fffdf2', 0.9 * this.alpha, 4);

    // tip glow
    if (this.lastPoint) {
      const x = this.lastPoint.x * this.w;
      const y = this.lastPoint.y * this.h;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 34);
      g.addColorStop(0, 'rgba(255, 250, 226,' + (0.95 * this.alpha) + ')');
      g.addColorStop(0.18, this.hexToRgba(this.color, 0.6 * this.alpha));
      g.addColorStop(0.5, this.hexToRgba(this.color, 0.14 * this.alpha));
      g.addColorStop(1, this.hexToRgba(this.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 34, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,244,' + (0.95 * this.alpha) + ')';
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** @param {CanvasRenderingContext2D} ctx @param {Vec2[]} pts @param {number} n @param {number} width @param {string} color @param {number} alpha @param {number} blur */
  strokePath(ctx, pts, n, width, color, alpha, blur) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x * this.w, pts[0].y * this.h);
    for (let i = 1; i < n - 1; i++) {
      const midX = ((pts[i].x + pts[i + 1].x) / 2) * this.w;
      const midY = ((pts[i].y + pts[i + 1].y) / 2) * this.h;
      ctx.quadraticCurveTo(pts[i].x * this.w, pts[i].y * this.h, midX, midY);
    }
    const last = pts[n - 1];
    ctx.lineTo(last.x * this.w, last.y * this.h);
    ctx.strokeStyle = this.hexToRgba(color, alpha);
    ctx.lineWidth = width;
    ctx.shadowBlur = blur;
    ctx.shadowColor = this.hexToRgba(color, Math.min(1, alpha * 2.2));
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  /** @param {string} hex @param {number} a */
  hexToRgba(hex, a) {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  /**
   * Debug skeleton; only used when debug is on.
   * @param {Vec2[]} landmarks
   */
  drawSkeleton(landmarks) {
    if (!landmarks || landmarks.length < 21) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const edges = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(120,255,190,.55)';
    ctx.lineWidth = 1;
    for (const [a, b] of edges) {
      ctx.beginPath();
      ctx.moveTo(landmarks[a].x * this.w, landmarks[a].y * this.h);
      ctx.lineTo(landmarks[b].x * this.w, landmarks[b].y * this.h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(180,255,212,.85)';
    for (const p of landmarks) {
      ctx.beginPath();
      ctx.arc(p.x * this.w, p.y * this.h, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
