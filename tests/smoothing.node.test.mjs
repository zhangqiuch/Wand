import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells.js';
import { smoothPath, findCorners } from '../src/recognition/smoothing.js';
import { SpellRecognizer } from '../src/recognition/recognizer.js';
import { resampleByLength } from '../src/recognition/path.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gauss(random) {
  return Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
}

function jitter(points, random, amplitude = 0.01) {
  return points.map((p) => ({ x: p.x + gauss(random) * amplitude, y: p.y + gauss(random) * amplitude }));
}

/** Polyline through vertices, steps per segment, no duplicate joins. */
function polyline(vertices, steps = 12) {
  const out = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  out.push(vertices[vertices.length - 1]);
  return out;
}

/** Turning angle at one sample, using its immediate neighbours. */
function turnAt(points, index) {
  const a = points[index - 1];
  const b = points[index];
  const c = points[index + 1];
  if (!a || !b || !c) return 0;
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const bx = c.x - b.x;
  const by = c.y - b.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-9 || lb < 1e-9) return 0;
  const dot = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
  return Math.acos(dot);
}

function maxPerpendicularDeviation(points, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let max = 0;
  for (const p of points) {
    const deviation = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
    if (deviation > max) max = deviation;
  }
  return max;
}

test('smoothing keeps a triangle apex sharp', () => {
  const vertices = [
    { x: 0.28, y: 0.7 },
    { x: 0.5, y: 0.24 },
    { x: 0.72, y: 0.7 },
    { x: 0.28, y: 0.7 },
  ];
  const raw = polyline(vertices, 14);
  const noisy = jitter(raw, rng(11), 0.011);
  const smoothed = smoothPath(noisy);

  let apex = 0;
  let best = Infinity;
  for (let i = 1; i < smoothed.length - 1; i++) {
    const d = Math.hypot(smoothed[i].x - 0.5, smoothed[i].y - 0.24);
    if (d < best) {
      best = d;
      apex = i;
    }
  }
  assert.ok(turnAt(smoothed, apex) > 1.6, 'apex turn should stay above ~92 degrees, got ' + turnAt(smoothed, apex).toFixed(2));
});

test('smoothing keeps both Z corners sharp', () => {
  const vertices = [
    { x: 0.26, y: 0.25 },
    { x: 0.74, y: 0.25 },
    { x: 0.28, y: 0.7 },
    { x: 0.76, y: 0.7 },
  ];
  const raw = polyline(vertices, 14);
  const noisy = jitter(raw, rng(29), 0.011);
  const smoothed = smoothPath(noisy);
  const corners = findCorners(noisy);
  assert.ok(corners.length >= 2, 'both Z corners should be detected');
  for (const [x, y] of [[0.74, 0.25], [0.28, 0.7]]) {
    let nearest = 0;
    let best = Infinity;
    for (let i = 1; i < smoothed.length - 1; i++) {
      const d = Math.hypot(smoothed[i].x - x, smoothed[i].y - y);
      if (d < best) {
        best = d;
        nearest = i;
      }
    }
    assert.ok(turnAt(smoothed, nearest) > 1.45, 'Z vertex should stay sharp');
  }
});

test('smoothing suppresses jitter and a single-sample spike', () => {
  const a = { x: 0.2, y: 0.5 };
  const b = { x: 0.8, y: 0.7 };
  const line = polyline([a, b], 40);
  const noisy = jitter(line, rng(7), 0.012);
  const smoothed = smoothPath(noisy);
  const before = maxPerpendicularDeviation(noisy, a, b);
  const after = maxPerpendicularDeviation(smoothed, a, b);
  assert.ok(after < before * 0.8, 'jitter should shrink: ' + before.toFixed(4) + ' -> ' + after.toFixed(4));

  const spiked = noisy.map((p) => ({ ...p }));
  spiked[20] = { x: spiked[20].x + 0.12, y: spiked[20].y - 0.12 };
  const despiked = smoothPath(spiked);
  const spikeDeviation = maxPerpendicularDeviation(despiked, a, b);
  assert.ok(spikeDeviation < 0.05, 'a single outlier should be filtered out, got ' + spikeDeviation.toFixed(4));
});

test('recognition tolerates jitter and spikes after smoothing', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (let i = 0; i < SPELLS.length; i++) {
    const spell = SPELLS[i];
    for (let attempt = 0; attempt < 5; attempt++) {
      const random = rng(7000 + i * 97 + attempt * 19);
      let cx = 0;
      let cy = 0;
      for (const p of spell.gesture.points) {
        cx += p.x;
        cy += p.y;
      }
      cx /= spell.gesture.points.length;
      cy /= spell.gesture.points.length;
      const path = spell.gesture.points.map((p) => ({
        x: cx + (p.x - cx) * (1 + (random() * 2 - 1) * 0.08) + (random() * 2 - 1) * 0.04 + gauss(random) * 0.016,
        y: cy + (p.y - cy) * (1 + (random() * 2 - 1) * 0.08) + (random() * 2 - 1) * 0.04 + gauss(random) * 0.016,
      }));
      const spikeIndex = 1 + Math.floor(random() * (path.length - 2));
      path[spikeIndex] = { x: path[spikeIndex].x + 0.07, y: path[spikeIndex].y - 0.07 };
      const result = recognizer.recognize(path, { durationMs: 900 });
      assert.equal(result.spellId, spell.id, spell.id + ' attempt ' + attempt + ' got ' + result.spellId);
    }
  }
});
test('recognition works across sampling densities', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (const count of [18, 30, 60]) {
    for (let i = 0; i < SPELLS.length; i++) {
      const spell = SPELLS[i];
      const basePoints = resampleByLength(spell.gesture.points, count);
      const random = rng(8100 + count * 7 + i * 31);
      const path = basePoints.map((p) => ({
        x: p.x + gauss(random) * 0.012,
        y: p.y + gauss(random) * 0.012,
      }));
      const result = recognizer.recognize(path, { durationMs: 900 });
      assert.equal(result.spellId, spell.id, count + ' samples: ' + spell.id + ' got ' + result.spellId);
    }
  }
});
