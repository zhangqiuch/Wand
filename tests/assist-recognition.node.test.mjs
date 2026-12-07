import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells.js';
import { SpellRecognizer } from '../src/recognition/recognizer.js';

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

function jitter(points, seed, amplitude = 0.018) {
  const random = rng(seed);
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;
  return points.map((p) => ({
    x: cx + (p.x - cx) + gauss(random) * amplitude,
    y: cy + (p.y - cy) + gauss(random) * amplitude,
  }));
}

function rotate(points, degrees) {
  const angle = (degrees * Math.PI) / 180;
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;
  return points.map((p) => ({
    x: cx + (p.x - cx) * Math.cos(angle) - (p.y - cy) * Math.sin(angle),
    y: cy + (p.x - cx) * Math.sin(angle) + (p.y - cy) * Math.cos(angle),
  }));
}

function partial(points, fraction) {
  return points.slice(0, Math.max(2, Math.floor(points.length * fraction)));
}

function strict(recognizer, path, expectedSpellId) {
  return recognizer.recognize(path, {
    durationMs: 900,
    expectedSpellId,
    assistMode: 'strict',
  });
}

test('strict assist accepts correct, rotated and partial gestures on the current page', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (const spell of SPELLS) {
    const correct = strict(recognizer, jitter(spell.gesture.points, 100 + spell.order), spell.id);
    assert.equal(correct.spellId, spell.id, 'correct ' + spell.id);
    assert.equal(correct.assisted, true);
    assert.equal(correct.reason, 'assisted');

    const rotated = strict(
      recognizer,
      rotate(jitter(spell.gesture.points, 200 + spell.order, 0.01), 14),
      spell.id,
    );
    assert.equal(rotated.spellId, spell.id, 'rotated ' + spell.id);

    // A partial stroke still has the right direction; it should be fitted to
    // the current page instead of being rejected or firing another spell.
    const partly = strict(
      recognizer,
      jitter(partial(spell.gesture.points, 0.72), 300 + spell.order, 0.012),
      spell.id,
    );
    assert.equal(partly.spellId, spell.id, 'partial ' + spell.id);
  }
});

test('strict assist never fires a different spell on the current page', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (const expected of SPELLS) {
    for (const other of SPELLS) {
      if (other.id === expected.id) continue;
      const result = strict(recognizer, other.gesture.points, expected.id);
      assert.notEqual(result.spellId, other.id, 'wrong spell fired: ' + other.id + ' on ' + expected.id);
      assert.equal(result.spellId, null, 'unrelated gesture should be blocked on ' + expected.id);
      assert.equal(result.reason, 'assist-blocked');
      assert.ok(result.assist, 'assist metadata should be present');
      assert.ok(result.assist.blockedReason, 'blocked reason should be present');
    }
  }
});

test('reversed and random strokes are not forced onto the current page', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  for (const spell of SPELLS) {
    const result = strict(recognizer, spell.gesture.points.slice().reverse(), spell.id);
    assert.equal(result.spellId, null, 'reversed ' + spell.id);
    assert.equal(result.reason, 'assist-blocked');
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    const random = rng(90000 + attempt);
    const path = Array.from({ length: 48 }, () => ({ x: random(), y: random() }));
    const result = strict(recognizer, path, SPELLS[attempt % SPELLS.length].id);
    assert.equal(result.spellId, null, 'random scribble ' + attempt);
  }
});

test('soft assist still lets a clearly different spell through in free practice', () => {
  const recognizer = new SpellRecognizer({ storage: null });
  const expected = SPELLS[0]; // Lumos
  const other = SPELLS[1]; // Incendio

  const correct = recognizer.recognize(jitter(expected.gesture.points, 77), {
    durationMs: 900,
    expectedSpellId: expected.id,
    assistMode: 'soft',
  });
  assert.equal(correct.spellId, expected.id);
  assert.equal(correct.assisted, true);

  const different = recognizer.recognize(other.gesture.points, {
    durationMs: 900,
    expectedSpellId: expected.id,
    assistMode: 'soft',
  });
  assert.notEqual(different.spellId, expected.id);
  assert.equal(different.spellId, other.id);
});
