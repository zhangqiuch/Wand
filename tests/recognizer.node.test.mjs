import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells.js';
import { SpellRecognizer, RECOGNITION_TUNING } from '../src/recognition/recognizer.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}
function perturb(points, random, scaleJitter = 0.12, noise = 0.014) {
  let cx = 0, cy = 0;
  for (const p of points) { cx += p.x; cy += p.y; }
  cx /= points.length; cy /= points.length;
  const s = 1 + (random() * 2 - 1) * scaleJitter;
  const dx = (random() * 2 - 1) * 0.06;
  const dy = (random() * 2 - 1) * 0.06;
  return points.map((p) => ({
    x: cx + (p.x - cx) * s + dx + gauss(random) * noise,
    y: cy + (p.y - cy) * s + dy + gauss(random) * noise,
  }));
}

test('all 8 gestures are recognized from noisy, scaled, translated paths', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (let i = 0; i < SPELLS.length; i++) {
    const spell = SPELLS[i];
    for (let attempt = 0; attempt < 8; attempt++) {
      const random = rng(1000 + i * 131 + attempt * 17);
      const result = recognizer.recognize(perturb(spell.gesture.points, random), { durationMs: 900 });
      assert.equal(result.spellId, spell.id, spell.id + ' attempt ' + attempt + ' got ' + result.spellId);
      assert.equal(result.candidates[0].spellId, spell.id);
      assert.ok(result.confidence > RECOGNITION_TUNING.acceptThreshold);
    }
  }
});

test('random scribbles are rejected', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (let attempt = 0; attempt < 30; attempt++) {
    const random = rng(90000 + attempt);
    const path = Array.from({ length: 48 }, () => ({ x: random(), y: random() }));
    const result = recognizer.recognize(path, { durationMs: 900 });
    assert.equal(result.spellId, null);
  }
});

test('personal templates persist and stay capped', () => {
  const map = new Map();
  const storage = {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => map.delete(k),
    setItem: (k, v) => map.set(k, String(v)),
  };
  const recognizer = new SpellRecognizer({ storage });
  const spell = SPELLS[2];
  for (let i = 0; i < 10; i++) {
    recognizer.registerSuccess(spell.id, perturb(spell.gesture.points, rng(200 + i), 0.04, 0.01 + i * 0.002));
  }
  assert.ok(recognizer.getPersonalTemplateCount(spell.id) <= RECOGNITION_TUNING.personalMaxPerSpell);
  const reloaded = new SpellRecognizer({ storage });
  assert.equal(reloaded.getPersonalTemplateCount(spell.id), recognizer.getPersonalTemplateCount(spell.id));
});
