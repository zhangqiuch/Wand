import test from 'node:test';
import assert from 'node:assert/strict';
import { GATE_PHASE, WandGate } from '../src/vision/wand-gate.js';

const good = { rightPresent: true, leftPresent: true, leftOpen: true, leftFacing: true };

test('gate waits for the left palm and debounces arming', () => {
  const gate = new WandGate({ armMs: 200, disarmMs: 300 });
  let result = gate.update(0, {});
  assert.equal(result.phase, GATE_PHASE.IDLE);
  assert.equal(result.tracking, false);

  result = gate.update(100, { rightPresent: true });
  assert.equal(result.phase, GATE_PHASE.NEED_LEFT);

  result = gate.update(200, { rightPresent: true, leftPresent: true, leftOpen: false, leftFacing: false });
  assert.equal(result.phase, GATE_PHASE.LEFT_CLOSED);

  result = gate.update(300, { rightPresent: true, leftPresent: true, leftOpen: true, leftFacing: false });
  assert.equal(result.phase, GATE_PHASE.PALM_AWAY);

  result = gate.update(400, good);
  assert.equal(result.phase, GATE_PHASE.ARMING);
  assert.equal(result.armed, false);
  assert.equal(result.tracking, false);

  result = gate.update(599, good);
  assert.equal(result.phase, GATE_PHASE.ARMING);

  result = gate.update(600, good);
  assert.equal(result.phase, GATE_PHASE.ARMED);
  assert.equal(result.armed, true);
  assert.equal(result.tracking, true);
  assert.equal(result.justArmed, true);

  result = gate.update(700, good);
  assert.equal(result.phase, GATE_PHASE.ARMED);
  assert.equal(result.justArmed, false);
});

test('lowering the left hand stops tracking immediately and disarms after grace', () => {
  const gate = new WandGate({ armMs: 0, disarmMs: 300 });
  let result = gate.update(0, good);
  assert.equal(result.armed, true);
  assert.equal(result.tracking, true);

  const lost = { rightPresent: true, leftPresent: true, leftOpen: false, leftFacing: false };
  result = gate.update(100, lost);
  assert.equal(result.tracking, false);
  assert.equal(result.armed, true);
  assert.equal(result.phase, GATE_PHASE.DISARMING);

  result = gate.update(399, lost);
  assert.equal(result.armed, true);
  assert.equal(result.justDisarmed, false);

  result = gate.update(400, lost);
  assert.equal(result.armed, false);
  assert.equal(result.justDisarmed, true);
  assert.equal(result.phase, GATE_PHASE.LEFT_CLOSED);
});

test('a brief flicker does not disarm an armed gate', () => {
  const gate = new WandGate({ armMs: 0, disarmMs: 300 });
  let result = gate.update(0, good);
  assert.equal(result.armed, true);

  result = gate.update(100, { rightPresent: true, leftPresent: false });
  assert.equal(result.tracking, false);
  assert.equal(result.armed, true);

  result = gate.update(200, good);
  assert.equal(result.armed, true);
  assert.equal(result.tracking, true);
  assert.equal(result.justArmed, false);
});

test('left palm without the wand hand does not arm', () => {
  const gate = new WandGate({ armMs: 0, disarmMs: 300 });
  let result = gate.update(0, { rightPresent: false, leftPresent: true, leftOpen: true, leftFacing: true });
  assert.equal(result.phase, GATE_PHASE.NEED_RIGHT);
  assert.equal(result.armed, false);
  assert.equal(result.tracking, false);
});

test('pointer mode bypasses the gate', () => {
  const gate = new WandGate();
  gate.setPointerMode(true);
  assert.equal(gate.phase, GATE_PHASE.POINTER);
  assert.equal(gate.armed, false);
  assert.equal(gate.tracking, false);
});
