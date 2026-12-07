import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSignalHand } from '../src/vision/hand-signal.js';

/**
 * Build a synthetic 21-landmark hand. The geometry assumes a camera image with
 * x growing to the right; flipping x mirrors the anatomical side or the
 * palm/back orientation.
 */
function makeHand({ side = 'left', open = true, palmFacing = true } = {}) {
  const pts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const flip = (side === 'right') !== (!palmFacing);
  const x = (value) => (flip ? 1 - value : value);
  pts[0] = { x: x(0.5), y: 0.78, z: palmFacing ? 0.01 : -0.01 };
  pts[1] = { x: x(0.43), y: 0.7, z: 0 };
  pts[2] = { x: x(0.41), y: 0.66, z: 0 };
  pts[3] = { x: x(0.39), y: 0.62, z: 0 };
  pts[4] = { x: x(0.37), y: 0.58, z: 0 };
  const xs = {
    5: 0.46, 6: 0.46, 7: 0.46, 8: 0.46,
    9: 0.49, 10: 0.49, 11: 0.49, 12: 0.49,
    13: 0.52, 14: 0.52, 15: 0.52, 16: 0.52,
    17: 0.55, 18: 0.55, 19: 0.55, 20: 0.55,
  };
  const tipZ = palmFacing ? -0.03 : 0.04;
  for (const key of Object.keys(xs)) {
    const index = Number(key);
    const y = index === 5 || index === 9 || index === 13 || index === 17
      ? 0.68
      : index === 6 || index === 10 || index === 14 || index === 18
        ? 0.59
        : index === 7 || index === 11 || index === 15 || index === 19
          ? 0.51
          : 0.44;
    pts[index] = { x: x(xs[key]), y, z: y < 0.6 ? tipZ : 0 };
  }
  if (!open) {
    for (const index of [8, 12, 16, 20]) {
      pts[index].y = 0.62;
      pts[index].z = 0;
    }
    for (const index of [7, 11, 15, 19]) pts[index].y = 0.6;
    for (const index of [6, 10, 14, 18]) pts[index].y = 0.61;
  }
  return pts;
}

test('open left palm facing the camera is accepted', () => {
  const result = analyzeSignalHand(makeHand({ side: 'left', open: true, palmFacing: true }), 16 / 9, 'left');
  assert.equal(result.open, true);
  assert.equal(result.facing, true);
  assert.equal(result.extendedCount, 4);
  assert.ok(result.facingScore > 0.12);
});

test('back of the left hand is rejected', () => {
  const result = analyzeSignalHand(makeHand({ side: 'left', open: true, palmFacing: false }), 16 / 9, 'left');
  assert.equal(result.open, true);
  assert.equal(result.facing, false);
  assert.ok(result.normalScore < 0);
});

test('closed left fist is rejected', () => {
  const result = analyzeSignalHand(makeHand({ side: 'left', open: false, palmFacing: true }), 16 / 9, 'left');
  assert.equal(result.open, false);
  assert.equal(result.facing, false);
  assert.ok(result.extendedCount < 4);
});

test('right palm facing the camera is accepted (mirrored anatomy)', () => {
  const result = analyzeSignalHand(makeHand({ side: 'right', open: true, palmFacing: true }), 16 / 9, 'right');
  assert.equal(result.open, true);
  assert.equal(result.facing, true);
  assert.ok(result.normalScore > 0);
});

test('malformed landmarks fail closed', () => {
  const result = analyzeSignalHand([], 16 / 9, 'left');
  assert.equal(result.open, false);
  assert.equal(result.facing, false);
});
