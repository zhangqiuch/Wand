import test from 'node:test';
import assert from 'node:assert/strict';
import { WandInput } from '../src/vision/wand-input.js';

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

function shift(hand, dx, dy = 0) {
  return hand.map((point) => ({ ...point, x: point.x + dx, y: point.y + dy }));
}

test('camera frames arm only with a right wand hand and an open facing left palm', () => {
  const gateEvents = [];
  const frames = [];
  const gestures = [];
  const input = new WandInput({
    onGate: (info) => gateEvents.push(info),
    onFrame: (frame) => frames.push(frame),
    onGesture: (result) => gestures.push(result),
  });

  const left = shift(makeHand({ side: 'left', open: true, palmFacing: true }), 0.28);
  const rightBase = shift(makeHand({ side: 'right', open: true, palmFacing: true }), -0.28);
  let now = 1000;

  // No hands -> idle.
  input._processResult({ landmarks: [] }, now);
  assert.equal(input._gate.phase, 'idle');

  // Right wand hand alone -> need the left palm.
  for (let i = 0; i < 4; i++) {
    input._processResult({ landmarks: [rightBase] }, now);
    now += 40;
  }
  assert.equal(input._gate.phase, 'need-left');
  assert.equal(input._trackingActive, false);

  // Both hands, left palm open/facing -> arm after the debounce.
  for (let i = 0; i < 24 && !input._trackingActive; i++) {
    input._processResult({ landmarks: [rightBase, left] }, now);
    now += 40;
  }
  assert.equal(input._trackingActive, true);
  assert.ok(gateEvents.some((event) => event.justArmed), 'gate should emit justArmed');
  assert.ok(gateEvents.some((event) => event.phase === 'armed'));
  assert.ok(frames.some((frame) => frame.confidence > 0));

  // Move the wand hand: the stroke tracker should start a stroke.
  const beforeDraw = frames.length;
  for (let i = 0; i < 16; i++) {
    const right = shift(rightBase, i * 0.012, -i * 0.006);
    input._processResult({ landmarks: [right, left] }, now);
    now += 35;
  }
  assert.ok(frames.slice(beforeDraw).some((frame) => frame.drawing), 'a tracked stroke should start');

  // Lower / close the left palm: tracking stops immediately, stroke cancels.
  const leftDown = shift(makeHand({ side: 'left', open: false, palmFacing: false }), 0.28);
  input._processResult({ landmarks: [rightBase, leftDown] }, now);
  now += 40;
  assert.equal(input._trackingActive, false);
  assert.equal(gestures.length, 0, 'lowering the left hand must not cast a spell');

  // The gate remains armed for its grace period, then disarms.
  input._processResult({ landmarks: [rightBase, leftDown] }, now + 500);
  assert.equal(input._gate.phase, 'left-closed');
  assert.equal(input._gate.armed, false);
});
