import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const APP = 'http://127.0.0.1:5190/';
const OUT = fileURLToPath(new URL('../', import.meta.url));

const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const events = [];
const consoleErrors = [];
const pageErrors = [];

ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.method + ': ' + message.error.message));
    else entry.resolve(message.result);
    return;
  }
  events.push(message);
  if (message.method === 'Runtime.consoleAPICalled') {
    const type = message.params.type;
    if (type === 'error' || type === 'warning') {
      const text = message.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (type === 'error') consoleErrors.push(text);
    }
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const details = message.params.exceptionDetails;
    pageErrors.push(details.exception?.description || details.text || 'exception');
  }
  if (message.method === 'Log.entryAdded') {
    const entry = message.params.entry;
    if (entry.level === 'error') consoleErrors.push(entry.text || entry.url || 'log error');
  }
});

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error('timeout: ' + method));
    }, 30000);
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error('evaluate failed: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
  }
  return result.result.value;
}

async function waitFor(expression, timeout = 20000, interval = 150) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    let value = false;
    try {
      value = await evaluate(expression);
    } catch {
      value = false;
    }
    if (value) return value;
    await sleep(interval);
  }
  throw new Error('waitFor timeout: ' + expression);
}

async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(OUT + name, Buffer.from(result.data, 'base64'));
  return name;
}

async function mouse(type, x, y) {
  const base = { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 };
  await send('Input.dispatchMouseEvent', base);
}

async function resetMouse() {
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1, y: 1, button: 'left', clickCount: 1, buttons: 0 });
  await sleep(80);
}

async function drawSpell(id) {
  const points = await evaluate('window.__wand.ghostPointList(' + JSON.stringify(id) + ', 44)');
  if (!points || points.length < 2) throw new Error('no ghost points for ' + id);
  const width = await evaluate('window.innerWidth');
  const height = await evaluate('window.innerHeight');
  const toPixel = (p) => ({ x: Math.max(1, Math.min(width - 2, p.x * width)), y: Math.max(1, Math.min(height - 2, p.y * height)) });
  const first = toPixel(points[0]);
  await resetMouse();
  await evaluate("window.__ev.down = 0; window.__ev.move = 0; window.__ev.up = 0; window.__ev.cancel = 0; window.__ev.target = null; window.__ev.primary = null; window.__ev.button = null; window.__ev.element = null;");
  await mouse('mouseMoved', first.x, first.y);
  await sleep(50);
  await mouse('mousePressed', first.x, first.y);
  await sleep(60);
  // Batch a few moves per frame: CDP round-trips are slow in headless Edge,
  // while a real mouse emits pointermove at 60-125 Hz.
  for (let i = 1; i < points.length; i += 3) {
    const batch = [];
    for (let k = i; k < Math.min(i + 3, points.length); k++) {
      const p = toPixel(points[k]);
      batch.push(mouse('mouseMoved', p.x, p.y));
    }
    await Promise.all(batch);
    await sleep(22);
  }
  const last = toPixel(points[points.length - 1]);
  await mouse('mouseMoved', last.x, last.y);
  await sleep(30);
  await mouse('mouseReleased', last.x, last.y);
  await sleep(150);
  return { points: points.length, events: await evaluate('window.__ev') };
}

async function focusDemo() {
  const width = await evaluate('window.innerWidth');
  const height = await evaluate('window.innerHeight');
  const cx = width * 0.38;
  const cy = height * 0.7;
  await resetMouse();
  await mouse('mouseMoved', cx, cy);
  await sleep(50);
  await mouse('mousePressed', cx, cy);
  await sleep(60);
  for (let i = 1; i <= 8; i++) {
    const angle = (i / 8) * Math.PI * 0.8;
    await mouse('mouseMoved', cx + Math.cos(angle) * width * 0.025, cy - Math.sin(angle) * height * 0.025);
    await sleep(18);
  }
  await sleep(320);
  const state = await evaluate("(() => { const g = document.querySelector('#game-screen'); const o = (s) => getComputedStyle(document.querySelector(s)).opacity; return { drawing: window.__wand.state.drawing, castingClass: g.classList.contains('is-casting-ui'), cast: o('.cast-zone'), rail: o('.lesson-rail'), dock: o('.bottom-dock') }; })()");
  await mouse('mouseReleased', cx + Math.cos(Math.PI * 0.8) * width * 0.025, cy - Math.sin(Math.PI * 0.8) * height * 0.025);
  await sleep(900);
  // The tiny focus stroke is rejected; clear its toast before the layout shot.
  await evaluate("document.querySelector('#toast').classList.remove('is-visible')");
  // Capture the focus layout after the stroke ends (no button held): the same
  // class the drawing callback toggles, so the screenshot matches live casting.
  await evaluate("document.querySelector('#game-screen').classList.add('is-casting-ui')");
  await sleep(320);
  await shot('qa/05-casting-focus.png');
  await evaluate("document.querySelector('#game-screen').classList.remove('is-casting-ui')");
  await sleep(300);
  return state;
}
await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: APP });
await waitFor("document.readyState === 'complete' && !!document.querySelector('#pointer-btn')");
await evaluate('localStorage.clear()');
await send('Page.reload', { ignoreCache: true });
await waitFor("document.readyState === 'complete' && !!document.querySelector('#pointer-btn')");
await sleep(700);
await shot('qa/01-intro.png');

const webgl2 = await evaluate("!!document.createElement('canvas').getContext('webgl2')");
const title = await evaluate('document.title');

await evaluate("document.querySelector('#pointer-btn').click()");
await waitFor("!document.querySelector('#game-screen').hidden && document.querySelector('#app').classList.contains('stage-ready')", 25000);
await sleep(900);
const pointerGate = await evaluate("({ hidden: document.querySelector('#wand-gate').hidden, phase: window.__wand.gateInfo() && window.__wand.gateInfo().phase })");
await evaluate(`window.__ev = { down: 0, move: 0, up: 0, cancel: 0, target: null, primary: null, button: null };
['pointerdown','pointermove','pointerup','pointercancel'].forEach(t => window.addEventListener(t, e => {
  const k = t.slice(7);
  window.__ev[k] += 1;
  if (k === 'down') {
    window.__ev.target = (e.target.id || e.target.className || e.target.tagName) + ' @' + Math.round(e.clientX) + ',' + Math.round(e.clientY);
    window.__ev.primary = e.isPrimary;
    window.__ev.button = e.button;
    window.__ev.element = (document.elementFromPoint(e.clientX, e.clientY)?.id || document.elementFromPoint(e.clientX, e.clientY)?.className || 'none');
  }
}, true));`);
await evaluate("window.__wand.setMode('tutorial')");
await sleep(400);
await shot('qa/02-tutorial-hud.png');

const hudMetrics = await evaluate(`(() => {
  const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), opacity: getComputedStyle(el).opacity }; };
  return { viewport: { w: innerWidth, h: innerHeight }, cast: box('.cast-zone'), rail: box('.lesson-rail'), dock: box('.bottom-dock') };
})()`);

await evaluate("document.querySelector('#rail-toggle').click()");
await sleep(450);
await shot('qa/03-rail-open.png');
const railSelection = await evaluate(`(() => {
  const items = document.querySelectorAll('.lesson-item');
  items[1].click();
  const open = document.querySelector('#lesson-rail').classList.contains('is-open');
  const title = document.querySelector('#prompt-title').textContent;
  items[0].click();
  return { closedAfterSelect: !open, title };
})()`);
await sleep(250);

await evaluate("window.__wand.setMode('free')");
await sleep(250);
await evaluate("document.querySelector('[data-spell=\"meteolojinx\"]').click()");
await sleep(550);
await shot('qa/04-free-hud.png');

await evaluate("document.querySelector('#gate-ring').style.animationDuration='4s'");
await evaluate("window.__wand.gateDemo()");
await sleep(320);
const gateDemo = await evaluate("({ pillHidden: document.querySelector('#wand-gate').hidden, armed: document.querySelector('#wand-gate').classList.contains('is-armed'), ringFiring: document.querySelector('#gate-ring').classList.contains('is-firing'), text: document.querySelector('#gate-text').textContent })");
await shot('qa/15-gate-ready.png');
await evaluate("document.querySelector('#gate-ring').style.animationDuration=''");
await evaluate("window.__wand.gateReset()");
await sleep(300);

const focusMid = await focusDemo();
const z = await drawSpell('meteolojinx');
await sleep(650);
await shot('qa/06-effect-z.png');
const zGesture = await evaluate('window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, confidence: window.__wand.state.lastGesture.confidence, smoothing: window.__wand.state.lastGesture.smoothing }');
const zPointer = await evaluate('window.__wand.pointerState()');
await sleep(1050);
await shot('qa/07-free-after-cast.png');

const preTriPointer = await evaluate('window.__wand.pointerState()');
const freeBlockedDraw = await drawSpell('incendio');
await sleep(300);
const freeBlocked = await evaluate("({ last: window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, reason: window.__wand.state.lastGesture.reason, assist: window.__wand.state.lastGesture.assist }, effects: window.__wand.stageInfo().activeEffects })");
await shot('qa/16-assist-blocked.png');
await evaluate("document.querySelector('[data-spell=\"incendio\"]').click()");
await sleep(350);
const tri = await drawSpell('incendio');
const triLastImmediate = await evaluate('window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, confidence: window.__wand.state.lastGesture.confidence, smoothing: window.__wand.state.lastGesture.smoothing }');
const triPointer = await evaluate('window.__wand.pointerState()');
await sleep(500);
await shot('qa/08-effect-triangle.png');
const triGesture = await evaluate('window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, confidence: window.__wand.state.lastGesture.confidence, smoothing: window.__wand.state.lastGesture.smoothing }');

await evaluate("window.__wand.unlockParchment()");
await sleep(800);
await waitFor("window.__wand.stageInfo() && window.__wand.stageInfo().activeEffects.length === 0", 12000);
await evaluate("window.__wand.clearStage()");
await sleep(250);
const parchmentOpen = await evaluate("({ stage: window.__wand.stageInfo(), closeHidden: document.querySelector('#parchment-close').hidden, btnHidden: document.querySelector('#parchment-btn').hidden, btnActive: document.querySelector('#parchment-btn').classList.contains('is-active'), mode: window.__wand.state.mode })");
await shot('qa/11-parchment.png');
await evaluate("document.querySelector('[data-spell=\"meteolojinx\"]').click()");
await sleep(300);
const parchmentDraw = await drawSpell('meteolojinx');
await sleep(650);
await shot('qa/12-parchment-spell.png');
const parchmentGesture = await evaluate('window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, confidence: window.__wand.state.lastGesture.confidence }');
await evaluate("document.querySelector('#parchment-close').click()");
await sleep(550);
const parchmentClosed = await evaluate("({ stage: window.__wand.stageInfo(), closeHidden: document.querySelector('#parchment-close').hidden, btnHidden: document.querySelector('#parchment-btn').hidden, btnActive: document.querySelector('#parchment-btn').classList.contains('is-active') })");
await shot('qa/13-parchment-closed.png');
await evaluate("document.querySelector('#parchment-btn').click()");
await sleep(550);
const parchmentReopened = await evaluate("({ stage: window.__wand.stageInfo(), closeHidden: document.querySelector('#parchment-close').hidden, btnActive: document.querySelector('#parchment-btn').classList.contains('is-active') })");
await shot('qa/14-parchment-reopened.png');
await evaluate("document.querySelector('#parchment-close').click()");
await sleep(400);
await evaluate("window.__wand.clearStage()");

await evaluate("window.__wand.setMode('tutorial')");
await sleep(400);
const tutorialBlockedDraw = await drawSpell('incendio');
await sleep(300);
const tutorialBlocked = await evaluate("({ last: window.__wand.state.lastGesture && { spellId: window.__wand.state.lastGesture.spellId, reason: window.__wand.state.lastGesture.reason, assist: window.__wand.state.lastGesture.assist }, effects: window.__wand.stageInfo().activeEffects, successes: window.__wand.state.successes, resultVisible: !document.querySelector('#result-card').hidden })");
await shot('qa/17-assist-tutorial-blocked.png');
await sleep(500);
const lumos1 = await drawSpell('lumos');
await sleep(1050);
const firstResult = await evaluate("({ visible: !document.querySelector('#result-card').hidden, kicker: document.querySelector('#result-kicker').textContent, title: document.querySelector('#result-title').textContent, next: document.querySelector('#result-next').textContent })");
await shot('qa/09-tutorial-result.png');
await evaluate("document.querySelector('#result-next').click()");
await sleep(350);
const lumos2 = await drawSpell('lumos');
await sleep(1050);
const secondResult = await evaluate("({ visible: !document.querySelector('#result-card').hidden, kicker: document.querySelector('#result-kicker').textContent, title: document.querySelector('#result-title').textContent, next: document.querySelector('#result-next').textContent })");
await shot('qa/10-tutorial-complete.png');

const summary = {
  title,
  webgl2,
  hudMetrics,
  railSelection,
  pointerGate,
  gateDemo,
  focusMid,
  zGesture,
  zEvents: z.events,
  zPointer,
  preTriPointer,
  triEvents: tri.events,
  freeBlocked,
  triLastImmediate,
  triPointer,
  triGesture,
  parchmentOpen,
  parchmentGesture,
  parchmentClosed,
  parchmentReopened,
  firstResult,
  tutorialBlocked,
  secondResult,
  consoleErrors,
  pageErrors,
};
console.log(JSON.stringify(summary, null, 2));
ws.close();