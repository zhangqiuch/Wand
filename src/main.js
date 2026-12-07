import { SPELLS, getSpell } from './data/spells.js';
import { WandInput } from './vision/wand-input.js';
import { MagicStage } from './fx/magic-stage.js';
import { TrailRenderer } from './ui/trail.js';
import { GhostGuide } from './ui/ghost.js';
import { spellIcon } from './ui/icons.js';
import { AudioEngine } from './game/audio.js';
import { resampleByLength } from './recognition/path.js';

/** @typedef {import('./types.js').Spell} Spell */
/** @typedef {import('./types.js').HandFrame} HandFrame */
/** @typedef {import('./types.js').GestureResult} GestureResult */
/** @typedef {import('./types.js').WandStatus} WandStatus */

const $ = (sel) => document.querySelector(sel);
const TUTORIAL_SPELLS = [...SPELLS].sort((a, b) => a.order - b.order);
const TOTAL_LESSONS = TUTORIAL_SPELLS.length;

const els = {
  app: $('#app'),
  camera: $('#camera'),
  stage: $('#stage'),
  trail: $('#trail'),
  intro: $('#intro-screen'),
  game: $('#game-screen'),
  start: $('#start-btn'),
  pointer: $('#pointer-btn'),
  loading: $('#loading-screen'),
  loadingTitle: $('#loading-title'),
  loadingCopy: $('#loading-copy'),
  loadingDetail: $('#loading-detail'),
  loadingCancel: $('#loading-cancel'),
  permissionHint: $('#permission-hint'),
  error: $('#error-screen'),
  errorTitle: $('#error-title'),
  errorCopy: $('#error-copy'),
  errorRetry: $('#error-retry'),
  errorPointer: $('#error-pointer'),
  modeTutorial: $('#mode-tutorial'),
  modeFree: $('#mode-free'),
  trackingStatus: $('#tracking-status'),
  trackingLabel: $('#tracking-label'),
  soundBtn: $('#sound-btn'),
  debugBtn: $('#debug-btn'),
  helpBtn: $('#help-btn'),
  helpModal: $('#help-modal'),
  helpClose: $('#help-close'),
  recalibrateBtn: $('#recalibrate-btn'),
  calibration: $('#calibration-modal'),
  calibrationTarget: $('#calibration-target'),
  calibrationStatus: $('#calibration-status'),
  calibrationSkip: $('#calibration-skip'),
  completeModal: $('#complete-modal'),
  completeFree: $('#complete-free'),
  completeReplay: $('#complete-replay'),
  lessonRail: $('#lesson-rail'),
  lessonCount: $('#lesson-count'),
  railFill: $('#rail-progress-fill'),
  lessonList: $('#lesson-list'),
  railToggle: $('#rail-toggle'),
  skipLesson: $('#skip-lesson'),
  prompt: $('#prompt-card'),
  promptKicker: $('#prompt-kicker'),
  promptTitle: $('#prompt-title'),
  promptZh: $('#prompt-zh'),
  promptCopy: $('#prompt-copy'),
  promptGesture: $('#prompt-gesture'),
  promptProgress: $('#prompt-progress'),
  promptPips: $('#prompt-pips'),
  result: $('#result-card'),
  resultKicker: $('#result-kicker'),
  resultTitle: $('#result-title'),
  resultCopy: $('#result-copy'),
  resultZh: $('#result-zh'),
  resultNext: $('#result-next'),
  resultRetry: $('#result-retry'),
  freeCard: $('#free-card'),
  freeTitle: $('#free-title'),
  freeCopy: $('#free-copy'),
  freeGesture: $('#free-gesture'),
  freeGuide: $('#free-guide-toggle'),
  gate: $('#wand-gate'),
  gateText: $('#gate-text'),
  gateRing: $('#gate-ring'),
  parchmentBtn: $('#parchment-btn'),
  parchmentClose: $('#parchment-close'),
  noHand: $('#no-hand'),
  dock: $('#spell-dock'),
  dockMode: $('#dock-mode-label'),
  gestureLabel: $('#gesture-label'),
  toast: $('#toast'),
  tint: $('#tint'),
  ghostLayer: $('#ghost-layer'),
  ghostPath: $('#ghost-path'),
  ghostStart: $('#ghost-start'),
  ghostEnd: $('#ghost-end'),
  debugPanel: $('#debug-panel'),
  debugOutput: $('#debug-output'),
  debugClose: $('#debug-close'),
};

const trail = new TrailRenderer(els.trail);
const ghost = new GhostGuide(els.ghostLayer, els.ghostPath, els.ghostStart, els.ghostEnd);
const audio = new AudioEngine();
const stage = new MagicStage({ canvas: els.stage, video: els.camera });

/** @type {WandInput|null} */
let input = null;
let stageReady = false;
let stageInitPromise = null;
let starting = false;
let gameBooted = false;
let toastTimer = 0;
let tintTimer = 0;
let lastFrameAt = 0;
let lastLoopAt = performance.now();
let lastDebugAt = 0;
let castBannerTimer = 0;
let castFocusTimer = 0;
let gateRingTimer = 0;
let lastGateFeedbackAt = 0;

const TIP_OFFSET_KEY = 'wand-magic:tip-offset:v2';
const PARCHMENT_KEY = 'wand-magic:parchment:v1';

const GATE_LABEL = {
  idle: '举起双手：右手持杖，左手竖掌',
  'need-left': '抬起左手 · 掌心朝镜头',
  'left-closed': '左手张开 · 掌心朝镜头',
  'palm-away': '把掌心转向摄像头',
  'need-right': '把持杖右手举进画面',
  arming: '魔杖正在就绪…',
  armed: '魔杖已就绪 · 右手画轨迹',
  disarming: '左手放下 · 正在暂停',
  pointer: '鼠标轨迹模式',
};

const calibration = {
  active: false,
  phase: 'idle',
  settleStart: 0,
  sampleStart: 0,
  lastSeen: 0,
  samples: [],
};

const state = {
  started: false,
  mode: 'tutorial',
  lessonIndex: 0,
  successes: 0,
  completed: new Set(),
  freeSpellId: TUTORIAL_SPELLS[0].id,
  guideVisible: true,
  soundOn: true,
  debug: false,
  pointerMode: false,
  fps: 0,
  handDetected: false,
  trackKind: 'warn',
  lastFrame: null,
  lastGesture: null,
  debugInfo: null,
  loadingStatus: '',
  drawing: false,
  gate: { phase: 'idle', active: false, tracking: false },
  parchmentUnlocked: false,
  parchmentOpen: false,
};

const castBanner = document.createElement('div');
castBanner.className = 'cast-banner';
castBanner.hidden = true;
els.game.appendChild(castBanner);

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

input = new WandInput({
  video: els.camera,
  onFrame: onHandFrame,
  onGesture: onGesture,
  onStatus: onStatus,
  onDrawing: onDrawingChange,
  onGate: onGate,
  onDebug: (info) => { state.debugInfo = info; },
});
loadSavedTipOffset();
loadParchment();

buildDock();
buildLessonList();
wireEvents();
updateSoundButton();
setTracking('正在寻找你的手', 'warn');
requestAnimationFrame(loop);

// ---------------------------------------------------------------------------
// Start / camera
// ---------------------------------------------------------------------------

async function startCamera() {
  if (starting) return;
  starting = true;
  audio.init().catch(() => {});
  els.intro.hidden = true;
  els.error.hidden = true;
  showLoading('正在点亮魔法镜', '允许摄像头后，站到屏幕前 1.2–2 米。', '第一次加载模型可能需要几秒。');
  els.permissionHint.hidden = false;
  setTracking('正在连接摄像头', 'warn');

  try {
    await ensureStage();
    await input.start();
    // The ready status callback enters the game.
  } catch (err) {
    showError(err);
  } finally {
    starting = false;
  }
}

async function startPointer() {
  if (starting) return;
  starting = true;
  audio.init().catch(() => {});
  els.intro.hidden = true;
  els.error.hidden = true;
  showLoading('正在准备鼠标模式', '不需要摄像头，直接用鼠标或触控板画出轨迹。', '');
  els.permissionHint.hidden = true;

  try {
    await ensureStage();
    input.setPointerMode(true);
    hideLoading();
    enterGame();
    setTracking('鼠标轨迹模式', 'warn');
  } catch (err) {
    showError(err);
  } finally {
    starting = false;
  }
}

async function ensureStage() {
  if (stageReady) return;
  if (!stageInitPromise) {
    stageInitPromise = stage.init().then((ok) => {
      if (ok === false) throw new Error('WebGL 2 不可用，魔法特效无法渲染。请用 Microsoft Edge 打开。');
      stageReady = true;
      els.app.classList.add('stage-ready');
      stage.setQuality(window.innerWidth < 1400 ? 'medium' : 'high');
      stage.resize();
      applyParchment();
    }).catch((err) => {
      stageInitPromise = null;
      throw err;
    });
  }
  await stageInitPromise;
}

function enterGame() {
  els.loading.hidden = true;
  els.permissionHint.hidden = true;
  els.intro.hidden = true;
  els.error.hidden = true;
  els.game.hidden = false;
  document.body.classList.add('in-game');

  if (!gameBooted) {
    gameBooted = true;
    setMode('tutorial');
    startLesson(0);
    if (!state.pointerMode && input && input.getTipOffsetUnits && !input.getTipOffsetUnits()) {
      beginTipCalibration();
    }
  }
}

// ---------------------------------------------------------------------------
// Input callbacks
// ---------------------------------------------------------------------------

/**
 * Hide the teaching HUD while the wand is drawing so the effect has the screen.
 * The HUD comes back shortly after the stroke ends.
 * @param {boolean} active
 * @param {number} [delay]
 */
function setCastingFocus(active, delay = 0) {
  clearTimeout(castFocusTimer);
  if (active) {
    els.game.classList.add('is-casting-ui');
    return;
  }
  if (delay > 0) {
    castFocusTimer = setTimeout(() => els.game.classList.remove('is-casting-ui'), delay);
  } else {
    els.game.classList.remove('is-casting-ui');
  }
}

/** @param {boolean} drawing */
function onDrawingChange(drawing) {
  state.drawing = Boolean(drawing);
  if (state.drawing) setCastingFocus(true);
  else if (gameBooted) setCastingFocus(false, 720);
}

/** @param {string} phase @returns {string} */
function gateLabel(phase) {
  return GATE_LABEL[phase] || GATE_LABEL.idle;
}

/**
 * Two-hand gate callback from WandInput: right hand = wand, left open palm =
 * start signal. The gate fires when it arms/disarms or when the waiting reason
 * changes, not on every frame.
 * @param {any} info
 */
function onGate(info) {
  if (!info) return;
  state.gate = info;
  const pointer = state.pointerMode || info.phase === 'pointer';
  if (els.gate) {
    els.gate.hidden = pointer;
    els.gate.classList.toggle('is-armed', Boolean(info.active));
    if (!pointer) els.gateText.textContent = gateLabel(info.phase);
  }
  if (pointer) {
    setTracking('鼠标轨迹模式', 'warn');
    return;
  }
  if (info.justArmed) {
    setTracking('魔杖已就绪 · 右手画轨迹', 'ready');
    const now = performance.now();
    if (now - lastGateFeedbackAt > 900) {
      lastGateFeedbackAt = now;
      fireGateFeedback(info.leftPalm);
      audio.playWandReady();
    }
  } else if (info.justDisarmed) {
    setTracking('已暂停追踪 · 再次竖掌继续', 'warn');
  } else if (info.tracking) {
    setTracking('魔杖已就绪 · 右手画轨迹', 'ready');
  } else if (info.active) {
    setTracking('左手放下即暂停', 'warn');
  } else {
    setTracking(gateLabel(info.phase), 'warn');
  }
}

/** @param {{x:number,y:number}|null} leftPalm */
function fireGateFeedback(leftPalm) {
  if (!leftPalm || !els.gateRing) return;
  const x = Math.max(0.06, Math.min(0.94, leftPalm.x));
  const y = Math.max(0.1, Math.min(0.9, leftPalm.y));
  els.gateRing.style.setProperty('--gx', (x * 100).toFixed(2) + '%');
  els.gateRing.style.setProperty('--gy', (y * 100).toFixed(2) + '%');
  els.gateRing.classList.remove('is-firing');
  void els.gateRing.offsetWidth;
  els.gateRing.classList.add('is-firing');
  clearTimeout(gateRingTimer);
  gateRingTimer = setTimeout(() => els.gateRing.classList.remove('is-firing'), 1150);
  flashTint('rgba(255, 210, 122, 0.10)');
}

/** Re-apply the tracking-status label from the latest gate snapshot. */
function updateTrackingFromGate() {
  if (state.pointerMode) return;
  const gate = state.gate;
  if (!gate) return;
  if (gate.tracking) setTracking('魔杖已就绪 · 右手画轨迹', 'ready');
  else if (gate.active) setTracking('左手放下即暂停', 'warn');
  else setTracking(gateLabel(gate.phase), 'warn');
}

// ---------------------------------------------------------------------------
// Parchment stage
// ---------------------------------------------------------------------------

function loadParchment() {
  try {
    const raw = localStorage.getItem(PARCHMENT_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    state.parchmentUnlocked = Boolean(data && data.unlocked);
    state.parchmentOpen = Boolean(state.parchmentUnlocked && data.open);
  } catch {
    state.parchmentUnlocked = false;
    state.parchmentOpen = false;
  }
}

function saveParchment() {
  try {
    localStorage.setItem(PARCHMENT_KEY, JSON.stringify({
      unlocked: state.parchmentUnlocked,
      open: state.parchmentOpen,
    }));
  } catch {
    // Storage may be unavailable; the stage still works for this session.
  }
}

function applyParchment() {
  const canShow = Boolean(state.parchmentUnlocked && state.parchmentOpen && state.mode === 'free');
  if (stageReady) stage.setParchment(canShow);
  if (els.parchmentBtn) {
    els.parchmentBtn.hidden = !(state.parchmentUnlocked && state.mode === 'free');
    els.parchmentBtn.classList.toggle('is-active', canShow);
  }
  if (els.parchmentClose) els.parchmentClose.hidden = !canShow;
  els.app.classList.toggle('parchment-open', canShow);
}

function unlockParchment() {
  state.parchmentUnlocked = true;
  state.parchmentOpen = true;
  saveParchment();
  applyParchment();
}

/** @param {boolean} open @param {boolean} [notify] */
function setParchmentOpen(open, notify = true) {
  const next = Boolean(open);
  state.parchmentOpen = next;
  if (next) state.parchmentUnlocked = true;
  saveParchment();
  applyParchment();
  if (notify) {
    audio.playUI();
    showToast(next ? '羊皮纸舞台已展开' : '已收起羊皮纸 · 回到实拍画面');
  }
}

/** @param {HandFrame} frame */
function onHandFrame(frame) {
  const hasHand = Boolean(frame) && Number(frame.confidence) > 0;
  if (hasHand) {
    state.lastFrame = frame;
    if (calibration.active) updateTipCalibration(frame, performance.now());
    state.handDetected = true;
    state.lastFrameAt = performance.now();
  }
  const spell = currentSpell();
  if (spell) trail.setColor(spell.color, spell.accent);
  trail.render(hasHand ? (frame.trail || []) : [], hasHand ? (frame.wandTip || null) : null, 1 / 30);
  if (hasHand && state.debug && frame.landmarks) trail.drawSkeleton(frame.landmarks);
  if (hasHand && !els.noHand.hidden) els.noHand.hidden = true;
  if (state.pointerMode) setTracking('鼠标轨迹模式', 'warn');
  else if (hasHand) updateTrackingFromGate();
}

/** Restore the guide only when the current mode/page still wants it. */
function restoreCurrentGhost() {
  const spell = currentSpell();
  if (!spell) return;
  if (state.mode === 'tutorial') {
    if (state.successes < 2) ghost.show(spell);
  } else if (state.guideVisible) {
    ghost.show(spell);
  }
}

/** @param {GestureResult} result */
function onGesture(result) {
  if (calibration.active) return;
  state.lastGesture = result;
  const current = currentSpell();
  if (!current) return;

  if (!result || !result.spellId) {
    if (result && result.reason === 'assist-blocked') {
      audio.playUI();
      showToast(
        state.mode === 'tutorial'
          ? '方向还差一点 · 跟着金色光轨再画一次'
          : '方向还差一点 · 想换咒语点底部图鉴',
        { duration: 2200 },
      );
    } else {
      audio.playFail();
      showToast('魔杖没有响应 · 再试一次', { error: true });
    }
    restoreCurrentGhost();
    return;
  }

  const spell = getSpell(result.spellId);
  if (!spell) return;
  if (spell.id !== current.id) {
    // Defensive: strict context assist should never let this happen, but a
    // wrong-page gesture must not fire another spell's effect.
    showToast(
      (state.mode === 'tutorial' ? '这一课要练 ' : '当前页面在练 ') +
        current.nameEn +
        ' · 想练 ' +
        spell.nameEn +
        ' 请先切换咒语',
      { error: true, duration: 2400 },
    );
    restoreCurrentGhost();
    return;
  }

  const origin = lastPoint(result.path) || state.lastFrame?.wandTip || { x: 0.5, y: 0.45 };
  ghost.hide();
  castSpell(spell, origin);

  if (state.mode === 'tutorial') {
    state.successes += 1;
    const strongEnoughToLearn =
      !result.assisted || (result.assist && result.assist.expectedRawScore >= 0.55);
    if (input && input.registerSuccess && strongEnoughToLearn) {
      input.registerSuccess(spell.id, result.path);
    }
    if (state.successes >= 2) state.completed.add(spell.id);
    updateTutorialUi();
    setTimeout(() => showTutorialResult(spell), 780);
  } else {
    audio.playSuccess();
    showCastBanner(spell);
  }
}

/** @param {WandStatus} status */
function onStatus(status) {
  state.loadingStatus = status.state;
  if (typeof status.fps === 'number' && status.fps > 0) state.fps = status.fps;
  switch (status.state) {
    case 'loading':
      if (starting) els.permissionHint.hidden = false;
      setTracking('正在唤醒魔杖', 'warn');
      if (status.message) els.loadingDetail.textContent = status.message;
      break;
    case 'ready':
      state.handDetected = status.handDetected;
      hideLoading();
      els.permissionHint.hidden = true;
      enterGame();
      if (state.gate && state.gate.phase !== 'pointer') updateTrackingFromGate();
      else setTracking(status.message || '魔杖已就绪', 'ready');
      break;
    case 'gating':
      state.handDetected = status.handDetected;
      hideLoading();
      els.permissionHint.hidden = true;
      enterGame();
      updateTrackingFromGate();
      break;
    case 'no-hand':
      state.handDetected = false;
      if (calibration.active) {
        calibration.phase = 'wait';
        calibration.samples = [];
        els.calibrationStatus.textContent = '手离开画面了，请把双手重新举进来…';
      }
      hideLoading();
      els.permissionHint.hidden = true;
      if (!gameBooted) enterGame();
      els.noHand.hidden = true;
      updateTrackingFromGate();
      break;
    case 'pointer':
      state.pointerMode = true;
      if (els.gate) els.gate.hidden = true;
      hideLoading();
      enterGame();
      setTracking('鼠标轨迹模式', 'warn');
      break;
    case 'camera-denied':
    case 'error':
      showError(status.message || '摄像头没有打开');
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Tip calibration
// ---------------------------------------------------------------------------

function loadSavedTipOffset() {
  try {
    const raw = localStorage.getItem(TIP_OFFSET_KEY);
    if (!raw) return;
    const units = JSON.parse(raw);
    if (units && Number.isFinite(units.x) && Number.isFinite(units.y) && input) {
      input.setTipOffsetUnits(units);
    }
  } catch {
    // Ignore a corrupted calibration; the user can recalibrate.
  }
}

function saveTipOffset(units) {
  try { localStorage.setItem(TIP_OFFSET_KEY, JSON.stringify(units)); } catch {}
}

function beginTipCalibration() {
  if (!input || state.pointerMode) {
    if (state.pointerMode) showToast('鼠标模式使用光标轨迹，不需要杖尖校准');
    return;
  }
  calibration.active = true;
  calibration.phase = 'wait';
  calibration.settleStart = 0;
  calibration.sampleStart = 0;
  calibration.lastSeen = 0;
  calibration.samples = [];
  els.calibration.hidden = false;
  els.calibrationStatus.textContent = '把手和魔杖举进画面，杖尖对准光点…';
  audio.playUI();
}

function updateTipCalibration(frame, now) {
  calibration.lastSeen = now;
  if (calibration.phase === 'wait') {
    calibration.phase = 'settle';
    calibration.settleStart = now;
    els.calibrationStatus.textContent = '保持住，把杖尖对准光点…';
    return;
  }
  if (calibration.phase === 'settle') {
    if (now - calibration.settleStart < 700) return;
    calibration.phase = 'sample';
    calibration.sampleStart = now;
    calibration.samples = [];
    els.calibrationStatus.textContent = '正在记录 · 保持 1.5 秒';
    return;
  }
  if (calibration.phase === 'sample') {
    calibration.samples.push({
      palm: frame.palmCenter,
      scale: Math.max(0.015, frame.handScale),
      at: now,
    });
    const remain = 1500 - (now - calibration.sampleStart);
    els.calibrationStatus.textContent = remain > 0
      ? '保持不动 · ' + Math.max(0, remain / 1000).toFixed(1) + ' 秒'
      : '正在计算杖尖位置…';
    if (remain <= 0) finishTipCalibration();
  }
}

function finishTipCalibration() {
  const samples = calibration.samples.filter((s) => s && s.palm && Number.isFinite(s.scale));
  if (samples.length < 8) {
    calibration.phase = 'wait';
    calibration.samples = [];
    els.calibrationStatus.textContent = '没有看够，请把手和杖尖重新对准光点…';
    return;
  }
  const rect = els.calibrationTarget.getBoundingClientRect();
  const targetX = (rect.left + rect.width / 2) / window.innerWidth;
  const targetY = (rect.top + rect.height / 2) / window.innerHeight;
  let sumX = 0, sumY = 0, sumScale = 0;
  for (const s of samples) {
    sumX += s.palm.x;
    sumY += s.palm.y;
    sumScale += s.scale;
  }
  const palmX = sumX / samples.length;
  const palmY = sumY / samples.length;
  const scale = Math.max(0.02, sumScale / samples.length);
  const units = {
    x: (targetX - palmX) / scale,
    y: (targetY - palmY) / scale,
  };
  const len = Math.hypot(units.x, units.y);
  if (!Number.isFinite(len) || len < 0.7 || len > 3.6) {
    calibration.phase = 'wait';
    calibration.samples = [];
    els.calibrationStatus.textContent = '杖尖位置有点偏，请把杖尖对准光点再试一次…';
    return;
  }
  input.setTipOffsetUnits(units);
  saveTipOffset(units);
  calibration.active = false;
  els.calibration.hidden = true;
  showToast('杖尖已校准 · 现在只跟踪杖尖轨迹');
  audio.playSuccess();
}

function skipTipCalibration() {
  calibration.active = false;
  els.calibration.hidden = true;
  if (input && input.clearTipOffset) input.clearTipOffset();
  try { localStorage.removeItem(TIP_OFFSET_KEY); } catch {}
  showToast('已跳过校准，使用默认杖尖估计');
}

// ---------------------------------------------------------------------------
// Casting / effects
// ---------------------------------------------------------------------------

/** @param {Spell} spell @param {{x:number,y:number}} origin */
function castSpell(spell, origin) {
  audio.playSpell(spell.id);
  flashTint(spell.effect.tint);
  if (stageReady) {
    try { stage.cast(spell.id, origin); } catch (err) { console.warn('MagicStage.cast failed', err); }
  }
}

/** @param {Spell} spell */
function showCastBanner(spell) {
  castBanner.innerHTML = '<span class="cast-kicker">咒语成立</span><b>' + spell.nameEn + '</b><span class="cast-zh">' + spell.nameZh + '</span>';
  castBanner.hidden = false;
  els.freeCard.classList.add('is-casting');
  requestAnimationFrame(() => castBanner.classList.add('is-visible'));
  clearTimeout(castBannerTimer);
  castBannerTimer = setTimeout(() => {
    castBanner.classList.remove('is-visible');
    els.freeCard.classList.remove('is-casting');
    if (state.mode === 'free' && state.guideVisible) ghost.show(currentSpell());
    setTimeout(() => { castBanner.hidden = true; }, 300);
  }, 1600);
}

function flashTint(rgba) {
  els.tint.style.background = rgba;
  els.tint.style.opacity = '1';
  clearTimeout(tintTimer);
  tintTimer = setTimeout(() => { els.tint.style.opacity = '0'; }, 160);
}

/** @param {any[]} path */
function lastPoint(path) {
  if (!path || !path.length) return null;
  return path[path.length - 1];
}

// ---------------------------------------------------------------------------
// Tutorial
// ---------------------------------------------------------------------------

/**
 * @param {number} value successes 0..2
 */
function setPromptProgress(value) {
  const count = Math.max(0, Math.min(2, Math.round(Number(value) || 0)));
  els.promptProgress.textContent = count + ' / 2';
  if (els.promptPips) {
    [...els.promptPips.children].forEach((pip, i) => pip.classList.toggle('is-on', i < count));
  }
}

function startLesson(index) {
  state.lessonIndex = Math.max(0, Math.min(TOTAL_LESSONS - 1, index));
  state.successes = 0;
  state.mode = 'tutorial';
  const spell = TUTORIAL_SPELLS[state.lessonIndex];
  state.freeSpellId = spell.id;
  els.lessonRail.classList.remove('is-hidden');
  els.freeCard.hidden = true;
  els.result.hidden = true;
  els.prompt.hidden = false;
  els.promptKicker.textContent = spell.tutorial.title;
  els.promptTitle.textContent = spell.nameEn;
  els.promptZh.textContent = spell.nameZh;
  els.promptCopy.textContent = spell.tutorial.prompt;
  els.promptGesture.textContent = spell.gesture.label;
  setPromptProgress(0);
  els.gestureLabel.textContent = '手势：' + spell.gesture.label;
  els.dockMode.textContent = '魔法课 · 当前咒语';
  trail.setColor(spell.color, spell.accent);
  ghost.show(spell);
  if (input && input.setContextSpell) input.setContextSpell(spell.id, 'strict');
  updateTutorialUi();
  updateDock();
  setModeButtons();
}

function updateTutorialUi() {
  const spell = TUTORIAL_SPELLS[state.lessonIndex];
  if (!spell) return;
  els.lessonCount.textContent = String(state.lessonIndex + 1).padStart(2, '0') + ' / ' + String(TOTAL_LESSONS).padStart(2, '0');
  els.railFill.style.width = ((state.completed.size / TOTAL_LESSONS) * 100) + '%';
  setPromptProgress(state.successes);
  [...els.lessonList.children].forEach((li, i) => {
    li.classList.toggle('is-active', i === state.lessonIndex);
    li.classList.toggle('is-done', state.completed.has(TUTORIAL_SPELLS[i].id));
    const check = li.querySelector('.li-check');
    if (check) check.textContent = state.completed.has(TUTORIAL_SPELLS[i].id) ? '✓' : '';
  });
  updateDock();
}

/** @param {Spell} spell */
function showTutorialResult(spell) {
  const complete = state.successes >= 2;
  const last = state.lessonIndex >= TOTAL_LESSONS - 1;
  els.prompt.hidden = true;
  els.result.hidden = false;
  ghost.hide();
  els.result.classList.toggle('is-reject', false);
  els.resultKicker.textContent = complete ? (last ? '魔法课完成' : '本课完成') : '咒语成立';
  els.resultTitle.textContent = spell.nameEn;
  if (els.resultZh) els.resultZh.textContent = spell.nameZh;
  els.resultCopy.textContent = complete ? spell.tutorial.success : '再画一次，让魔杖记住这个动作。';
  els.resultNext.textContent = complete ? (last ? '完成魔法课' : '下一课') : '再练一次';
  els.resultRetry.hidden = !complete;
  els.resultRetry.textContent = '留在这里';
  audio.playSuccess();
}

function nextFromResult() {
  const complete = state.successes >= 2;
  if (!complete) {
    hideResult();
    return;
  }
  if (state.lessonIndex >= TOTAL_LESSONS - 1) {
    showComplete();
    return;
  }
  startLesson(state.lessonIndex + 1);
}

function hideResult() {
  els.result.hidden = true;
  els.prompt.hidden = false;
  const spell = currentSpell();
  if (spell) ghost.show(spell);
}

function skipLesson() {
  if (state.mode !== 'tutorial') return;
  audio.playUI();
  if (state.lessonIndex >= TOTAL_LESSONS - 1) {
    showToast('最后一课已跳过，去自由练习吧');
    setMode('free');
    return;
  }
  startLesson(state.lessonIndex + 1);
}

function showComplete() {
  els.completeModal.hidden = false;
  ghost.hide();
  unlockParchment();
  audio.playSuccess();
}

// ---------------------------------------------------------------------------
// Free practice
// ---------------------------------------------------------------------------

function setMode(mode) {
  setCastingFocus(false);
  if (mode === state.mode && gameBooted && (mode === 'free' || state.started)) {
    // still refresh, but avoid resetting tutorial progress
  }
  state.mode = mode;
  state.started = true;
  setModeButtons();
  if (mode === 'tutorial') {
    els.lessonRail.classList.remove('is-hidden');
    els.freeCard.hidden = true;
    els.result.hidden = true;
    els.prompt.hidden = false;
    const spell = TUTORIAL_SPELLS[state.lessonIndex];
    if (spell) {
      els.promptKicker.textContent = spell.tutorial.title;
      els.promptTitle.textContent = spell.nameEn;
      els.promptZh.textContent = spell.nameZh;
      els.promptCopy.textContent = spell.tutorial.prompt;
      els.promptGesture.textContent = spell.gesture.label;
      setPromptProgress(state.successes);
      els.dockMode.textContent = '魔法课 · 当前咒语';
      trail.setColor(spell.color, spell.accent);
      if (input && input.setContextSpell) input.setContextSpell(spell.id, 'strict');
      if (state.successes < 2) ghost.show(spell);
      else ghost.hide();
    }
    updateTutorialUi();
  } else {
    els.lessonRail.classList.add('is-hidden');
    if (input && input.setContextSpell) input.setContextSpell(state.freeSpellId, 'strict');
    els.prompt.hidden = true;
    els.result.hidden = true;
    els.freeCard.hidden = false;
    els.dockMode.textContent = '咒语图鉴 · 点击切换';
    renderFree();
  }
  updateDock();
  applyParchment();
}

function setModeButtons() {
  els.modeTutorial.classList.toggle('is-active', state.mode === 'tutorial');
  els.modeFree.classList.toggle('is-active', state.mode === 'free');
}

function selectFreeSpell(id) {
  if (state.mode !== 'free') {
    setMode('free');
  }
  const spell = getSpell(id);
  if (!spell) return;
  state.freeSpellId = id;
  if (input && input.setContextSpell) input.setContextSpell(id, 'strict');
  audio.playUI();
  renderFree();
  updateDock();
}

function renderFree() {
  const spell = getSpell(state.freeSpellId);
  if (!spell) return;
  els.freeTitle.innerHTML = spell.nameEn + ' <span>' + spell.nameZh + '</span>';
  els.freeCopy.textContent = spell.gesture.hint;
  els.freeGesture.textContent = spell.gesture.label;
  els.gestureLabel.textContent = '手势：' + spell.gesture.label;
  els.freeGuide.textContent = state.guideVisible ? '隐藏光轨' : '显示光轨';
  trail.setColor(spell.color, spell.accent);
  if (state.guideVisible) ghost.show(spell); else ghost.hide();
}

function toggleFreeGuide() {
  state.guideVisible = !state.guideVisible;
  audio.playUI();
  renderFree();
}

// ---------------------------------------------------------------------------
// UI builders
// ---------------------------------------------------------------------------

function buildDock() {
  els.dock.innerHTML = '';
  TUTORIAL_SPELLS.forEach((spell, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'spell-btn';
    btn.dataset.spell = spell.id;
    btn.dataset.ui = '1';
    btn.style.setProperty('--c', spell.color);
    btn.title = spell.nameEn + ' · ' + spell.nameZh + ' · ' + spell.gesture.label;
    btn.innerHTML =
      '<span class="spell-index">' + String(i + 1).padStart(2, '0') + '</span>' +
      '<span class="spell-rune">' + spellIcon(spell.id) + '</span>' +
      '<span class="spell-name">' + spell.nameZh + '</span>';
    btn.addEventListener('click', () => {
      if (state.mode === 'tutorial') {
        if (spell.id === TUTORIAL_SPELLS[state.lessonIndex].id) {
          hideResult();
          return;
        }
        showToast('这一课先练 ' + TUTORIAL_SPELLS[state.lessonIndex].nameEn + ' · 也可以切到自由练习');
        return;
      }
      selectFreeSpell(spell.id);
    });
    els.dock.appendChild(btn);
  });
}

function updateDock() {
  const activeId = state.mode === 'tutorial' ? TUTORIAL_SPELLS[state.lessonIndex]?.id : state.freeSpellId;
  [...els.dock.children].forEach((btn) => {
    const id = btn.dataset.spell;
    btn.classList.toggle('is-active', id === activeId);
    btn.classList.toggle('is-locked', state.mode === 'tutorial' && id !== activeId);
  });
}

function buildLessonList() {
  els.lessonList.innerHTML = '';
  TUTORIAL_SPELLS.forEach((spell, i) => {
    const li = document.createElement('li');
    li.className = 'lesson-item';
    li.dataset.ui = '1';
    li.setAttribute('role', 'button');
    li.tabIndex = 0;
    li.innerHTML = '<span class="li-index">' + String(i + 1).padStart(2, '0') + '</span><span>' + spell.nameEn + '</span><span class="li-check"></span>';
    const activate = () => {
      if (state.mode !== 'tutorial') setMode('tutorial');
      startLesson(i);
      hideResult();
      els.lessonRail.classList.remove('is-open');
      els.railToggle.setAttribute('aria-expanded', 'false');
    };
    li.addEventListener('click', activate);
    li.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate();
      }
    });
    els.lessonList.appendChild(li);
  });
}

function currentSpell() {
  return state.mode === 'tutorial' ? TUTORIAL_SPELLS[state.lessonIndex] : getSpell(state.freeSpellId);
}

// ---------------------------------------------------------------------------
// Modals / toasts / status
// ---------------------------------------------------------------------------

function showLoading(title, copy, detail) {
  els.loading.hidden = false;
  els.loadingTitle.textContent = title;
  els.loadingCopy.textContent = copy;
  els.loadingDetail.textContent = detail || '';
  els.loadingCancel.hidden = false;
}

function hideLoading() {
  els.loading.hidden = true;
  els.permissionHint.hidden = true;
}

function showError(err) {
  const message = typeof err === 'string' ? err : (err && err.message) || '未知错误';
  const denied = /permission|denied|notallowed/i.test(message);
  els.loading.hidden = true;
  els.permissionHint.hidden = true;
  els.error.hidden = false;
  els.errorTitle.textContent = denied ? '摄像头没有获得授权' : '魔法镜没有点亮';
  els.errorCopy.textContent = denied
    ? '在浏览器地址栏的权限设置里允许摄像头，然后再试一次。也可以先用鼠标模式体验。'
    : '检查浏览器是否支持 WebGL 和摄像头；如果只是没有摄像头，可以用鼠标模式体验全部咒语。';
  els.errorRetry.hidden = false;
  els.errorPointer.hidden = false;
  console.warn('Wand game error:', err);
  setTracking('连接失败', 'error');
}

function showToast(message, { error = false, duration = 1800 } = {}) {
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', error);
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), duration);
}

function setTracking(label, kind) {
  state.trackKind = kind;
  els.trackingLabel.textContent = label;
  els.trackingStatus.classList.remove('is-ready', 'is-warn', 'is-error');
  els.trackingStatus.classList.add(kind === 'ready' ? 'is-ready' : kind === 'error' ? 'is-error' : 'is-warn');
}

function updateSoundButton() {
  els.soundBtn.classList.toggle('is-muted', !state.soundOn);
  els.soundBtn.setAttribute('aria-label', state.soundOn ? '关闭声音' : '打开声音');
  els.soundBtn.title = state.soundOn ? '声音：开' : '声音：关';
}

function toggleSound() {
  state.soundOn = !state.soundOn;
  audio.setMuted(!state.soundOn);
  updateSoundButton();
  if (state.soundOn) audio.playUI();
}

// ---------------------------------------------------------------------------
// Events / loop
// ---------------------------------------------------------------------------

function wireEvents() {
  els.start.addEventListener('click', startCamera);
  els.pointer.addEventListener('click', startPointer);
  els.errorRetry.addEventListener('click', () => { els.error.hidden = true; startCamera(); });
  els.errorPointer.addEventListener('click', () => { els.error.hidden = true; startPointer(); });
  els.loadingCancel.addEventListener('click', () => {
    if (input) input.stop();
    els.loading.hidden = true;
    els.permissionHint.hidden = true;
    els.intro.hidden = false;
    starting = false;
  });

  els.modeTutorial.addEventListener('click', () => setMode('tutorial'));
  els.modeFree.addEventListener('click', () => setMode('free'));
  els.soundBtn.addEventListener('click', toggleSound);
  els.debugBtn.addEventListener('click', toggleDebug);
  els.helpBtn.addEventListener('click', () => { els.helpModal.hidden = false; audio.playUI(); });
  els.helpClose.addEventListener('click', () => { els.helpModal.hidden = true; });
  els.calibrationSkip.addEventListener('click', skipTipCalibration);
  els.recalibrateBtn.addEventListener('click', () => {
    els.helpModal.hidden = true;
    beginTipCalibration();
  });
  els.helpModal.addEventListener('click', (e) => { if (e.target === els.helpModal) els.helpModal.hidden = true; });
  els.debugClose.addEventListener('click', toggleDebug);
  els.railToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = els.lessonRail.classList.toggle('is-open');
    els.railToggle.setAttribute('aria-expanded', String(open));
    audio.playUI();
  });
  document.addEventListener('click', (event) => {
    if (els.lessonRail.contains(event.target)) return;
    if (!els.lessonRail.classList.contains('is-open')) return;
    els.lessonRail.classList.remove('is-open');
    els.railToggle.setAttribute('aria-expanded', 'false');
  });
  els.skipLesson.addEventListener('click', skipLesson);
  els.resultNext.addEventListener('click', nextFromResult);
  els.resultRetry.addEventListener('click', () => {
    hideResult();
    ghost.show(currentSpell());
  });
  els.freeGuide.addEventListener('click', toggleFreeGuide);
  els.parchmentBtn.addEventListener('click', () => setParchmentOpen(!state.parchmentOpen));
  els.parchmentClose.addEventListener('click', () => setParchmentOpen(false));
  els.completeFree.addEventListener('click', () => {
    els.completeModal.hidden = true;
    setMode('free');
    if (state.parchmentUnlocked && state.parchmentOpen) {
      showToast('羊皮纸舞台已展开 · 右上角可收起');
    }
  });
  els.completeReplay.addEventListener('click', () => {
    els.completeModal.hidden = true;
    state.completed.clear();
    setMode('tutorial');
    startLesson(0);
  });

  document.querySelector('.brand').addEventListener('click', (e) => {
    e.preventDefault();
    showToast('魔杖觉醒 · Beta 0.1');
  });

  window.addEventListener('resize', () => {
    trail.resize();
    if (stageReady) stage.resize();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      els.helpModal.hidden = true;
      els.completeModal.hidden = true;
      els.lessonRail.classList.remove('is-open');
      els.railToggle.setAttribute('aria-expanded', 'false');
      if (state.debug) toggleDebug();
    }
    if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey) els.helpModal.hidden = false;
    if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) toggleSound();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && input) {
      // Let the vision module handle camera suspension if it chooses.
    }
  });
  window.addEventListener('beforeunload', cleanup);
}

function toggleDebug() {
  state.debug = !state.debug;
  els.debugPanel.hidden = !state.debug;
  els.debugBtn.classList.toggle('is-active', state.debug);
  if (state.debug) updateDebug(true);
}

function updateDebug(force = false) {
  if (!state.debug) return;
  const now = performance.now();
  if (!force && now - lastDebugAt < 260) return;
  lastDebugAt = now;
  const f = state.lastFrame;
  const g = state.lastGesture;
  const lines = [
    'mode       ' + state.mode + '  lesson ' + (state.lessonIndex + 1) + '/' + TOTAL_LESSONS,
    'track      ' + state.trackKind + '  fps ' + state.fps.toFixed(0),
    'gate       ' + (state.gate ? state.gate.phase + (state.gate.active ? '  armed' : '') + '  L' + (state.gate.leftOpen ? 'o' : '-') + (state.gate.leftFacing ? 'f' : '-') + '  R' + (state.gate.rightPresent ? '+' : '-') : '-'),
    'hand       ' + (f ? 'yes  scale ' + (f.handScale * 100).toFixed(1) + '%' : 'no'),
    f ? 'tip        ' + f.wandTip.x.toFixed(3) + ', ' + f.wandTip.y.toFixed(3) : 'tip        -',
    g ? 'gesture    ' + (g.spellId || 'rejected') + '  ' + (g.confidence * 100).toFixed(0) + '%' : 'gesture    -',
  ];
  if (g && g.smoothing) {
    lines.push('smooth     ' + g.smoothing.inputPoints + '→' + g.smoothing.outputPoints + ' points · ' + g.smoothing.corners + ' corners');
  }
  if (g && g.assist) {
    lines.push(
      'assist     ' +
        g.assist.mode +
        ' ' +
        g.assist.expectedSpellId +
        '  raw ' +
        g.assist.expectedRawScore.toFixed(2) +
        '  dir ' +
        g.assist.direction.toFixed(2) +
        '  other ' +
        g.assist.bestOtherScore.toFixed(2) +
        (g.assisted ? '  → 已辅助' : '  → 拦截:' + g.assist.blockedReason),
    );
  }
  if (g && g.candidates && g.candidates.length) {
    lines.push('candidates ' + g.candidates.slice(0, 3).map((c) => c.spellId + ':' + (c.score * 100).toFixed(0)).join('  '));
  }
  if (state.debugInfo) {
    lines.push('vision     ' + JSON.stringify(state.debugInfo).slice(0, 260));
  }
  els.debugOutput.textContent = lines.join('\n');
}

function loop(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastLoopAt) / 1000));
  lastLoopAt = now;
  if (stageReady) {
    try { stage.update(dt); } catch (err) { console.warn('MagicStage.update failed', err); }
  }
  if (!state.lastFrameAt || now - state.lastFrameAt > 380) {
    trail.render([], null, dt);
  }
  updateDebug();
  requestAnimationFrame(loop);
}

function cleanup() {
  try { if (input) input.stop(); } catch {}
  try { stage.dispose(); } catch {}
  try { audio.dispose(); } catch {}
}

// Expose a tiny debug API for automated QA / screenshots. Not referenced by UI.
window.__wand = {
  spells: SPELLS,
  ghostPoint(id, index) {
    const spell = getSpell(id);
    if (!spell || !spell.gesture.points.length) return null;
    const pts = spell.gesture.points;
    const p = pts[Math.max(0, Math.min(pts.length - 1, index))];
    return { x: 0.5 + (p.x - 0.5) * 0.55, y: 0.6 + (p.y - 0.48) * 0.55 };
  },
  ghostPointList(id, count = 48) {
    const spell = getSpell(id);
    if (!spell || !spell.gesture.points.length) return null;
    const n = Math.max(2, Math.min(160, Math.round(count) || 48));
    return resampleByLength(spell.gesture.points, n).map((p) => ({
      x: 0.5 + (p.x - 0.5) * 0.55,
      y: 0.6 + (p.y - 0.48) * 0.55,
    }));
  },
  cast(id) {
    const spell = getSpell(id);
    if (!spell) return false;
    castSpell(spell, { x: 0.5, y: 0.4 });
    if (state.mode === 'free') showCastBanner(spell);
    return true;
  },
  state,
  setMode,
  unlockParchment() { unlockParchment(); return true; },
  gateDemo() {
    const info = {
      phase: 'armed', active: true, tracking: true, conditions: true,
      justArmed: true, justDisarmed: false,
      leftPresent: true, rightPresent: true, leftOpen: true, leftFacing: true,
      leftPalm: { x: 0.22, y: 0.56 }, rightPalm: { x: 0.78, y: 0.56 },
      openScore: 1, facingScore: 1, leftLabel: 'Left', rightLabel: 'Right', leftExtended: 4,
    };
    state.gate = info;
    if (els.gate) {
      els.gate.hidden = false;
      els.gate.classList.add('is-armed');
      els.gateText.textContent = gateLabel('armed');
    }
    fireGateFeedback(info.leftPalm);
    audio.playWandReady();
    setTracking('魔杖已就绪 · 右手画轨迹', 'ready');
    return true;
  },
  gateReset() {
    state.gate = { phase: 'idle', active: false, tracking: false };
    if (els.gate) {
      els.gate.hidden = state.pointerMode;
      els.gate.classList.remove('is-armed');
      els.gateText.textContent = gateLabel('idle');
    }
    if (els.gateRing) els.gateRing.classList.remove('is-firing');
    if (state.pointerMode) setTracking('鼠标轨迹模式', 'warn');
    return true;
  },
  setParchmentOpen(open) { setParchmentOpen(Boolean(open), false); return state.parchmentOpen; },
  stageInfo() { return stageReady ? stage.getDebugInfo() : null; },
  clearStage() { if (stageReady) stage.clearEffects(); return true; },
  gateInfo() { return state.gate; },
  pointerState() {
    if (!input) return null;
    return {
      pointerMode: Boolean(input.pointerMode),
      cameraDrawing: Boolean(input._cameraTracker && input._cameraTracker.drawing),
      pointerDrawing: Boolean(input._pointerTracker && input._pointerTracker.drawing),
      activePointerId: input._pointerInput ? input._pointerInput.activePointerId : null,
      lastReason: input._lastResult ? input._lastResult.reason : null,
      cancelReason: input._lastDebug ? input._lastDebug.strokeCancelReason : null,
      rejectReason: input._lastDebug ? input._lastDebug.rejectReason : null,
      tracker: (() => {
        const t = input._pointerTracker;
        if (!t) return null;
        return {
          drawing: t.drawing,
          cooldownUntil: Math.round(t.cooldownUntil),
          lastSampleTime: Math.round(t.lastSampleTime),
          startTime: Math.round(t.startTime),
          pathPoints: t.path.length,
          bufferPoints: t.buffer.length,
          speed: Number(t.speed.toFixed(3)),
        };
      })(),
    };
  },
};