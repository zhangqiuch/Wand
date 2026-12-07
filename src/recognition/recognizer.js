/**
 * Spell gesture recognition.
 *
 * The recognizer turns a finished stroke (palm-centre trail in screen-normalized
 * coordinates) into a spell decision. Pipeline:
 *   - arc-length resample to 48 points,
 *   - translate to centroid + isotropic scale normalization (direction kept),
 *   - match against built-in template variants and learned personal templates
 *     with a hybrid distance: DTW (shape with local timing slack), a fixed
 *     correspondence term ($1 style, keeps the overall shape honest) and a
 *     heading/tangent term (up/down/left/right matter).
 *
 * Built-in templates come from `SPELLS[i].gesture.points` plus two start-point
 * variants (start slightly later / slightly earlier), because users rarely
 * begin exactly on the guide start.
 *
 * A gesture is accepted only when its best score clears the accept threshold AND
 * beats the runner-up by a margin, so ambiguous strokes are rejected instead of
 * being mapped to a random spell.
 *
 * @typedef {import('../types.js').Vec2} Vec2
 * @typedef {import('../types.js').Spell} Spell
 * @typedef {{spellId: string, score: number, distance: number}} ScoredSpell
 * @typedef {{
 *   spellId: string|null,
 *   confidence: number,
 *   candidates: {spellId: string, score: number}[],
 *   path: Vec2[],
 *   durationMs: number,
 *   reason?: string,
 *   assisted?: boolean,
 *   assist?: {
 *     mode: 'strict'|'soft',
 *     expectedSpellId: string,
 *     expectedRawScore: number,
 *     direction: number,
 *     bestOtherScore: number,
 *     assistedScore: number,
 *     blockedReason: string
 *   },
 *   smoothing?: {inputPoints: number, outputPoints: number, corners: number}
 * }} RecognitionResult
 */

import { SPELLS } from '../data/spells.js';
import { SMOOTHING_DEFAULTS, findCorners, smoothPath } from './smoothing.js';
import {
  buildFeatures,
  dtwDistance,
  extendPathStart,
  fixedDistance,
  normalizePath,
  resampleByLength,
  slicePath,
  tangentDistance,
} from './path.js';

/** Tunable recognition parameters. Distances are in normalized feature space. */
export const RECOGNITION_TUNING = {
  /** Number of points every path and template is resampled to. */
  resampleCount: 48,
  /** Weight of the tangent (direction) term inside the DTW feature vector. */
  featureTangentWeight: 0.45,
  /** DTW warp window, as a fraction of the sequence length. */
  dtwWindowRatio: 0.25,
  /** Hybrid distance weights (sum to 1). */
  dtwWeight: 0.65,
  fixedWeight: 0.2,
  tangentDistanceWeight: 0.15,
  /** Distance at or above which a score becomes 0. score = 1 - distance / distanceFull. */
  distanceFull: 0.87,
  /** Built-in template variants per spell (full shape, start later, start earlier). */
  variants: ['full', 'startLater', 'startEarlier'],
  /** Start-fraction trimmed for the 'startLater' variant. */
  startLaterFrac: 0.08,
  /** Lead-in fraction for the 'startEarlier' variant. */
  startEarlierFrac: 0.06,
  /** Minimum score for a normal (non tutorial) gesture. */
  acceptThreshold: 0.5,
  /** Slightly looser threshold used while the tutorial is teaching a spell. */
  relaxedAcceptThreshold: 0.4,
  /** Required score gap between best and second best. */
  margin: 0.045,
  /** Margin used together with relaxedAcceptThreshold. */
  relaxedMargin: 0.02,
  /** Optional spell id currently taught in the tutorial (enables relaxed accept). */
  relaxedSpellId: null,
  /** Number of candidates returned for UI hints / debugging. */
  candidateCount: 3,
  /** Distance bonus (in hybrid distance space) for a learned personal template. */
  personalDistanceBonus: 0.04,
  /** Maximum learned personal templates per spell. */
  personalMaxPerSpell: 8,
  /** A newly learned path closer than this to an existing one is not stored again. */
  personalDedupeDistance: 0.15,
  /** Corner-preserving wand-tip smoothing applied before resampling. */
  smoothing: { ...SMOOTHING_DEFAULTS },
  /**
   * Context assist: when the player is on a specific spell page, a
   * directionally compatible stroke is pulled towards that spell instead of
   * being allowed to fire an unrelated spell.
   */
  assist: {
    /** Expected spell raw score must reach this before it can be assisted. */
    floor: 0.26,
    /** Mean tangent disagreement (0..1) above which direction is "clearly wrong". */
    directionMax: 0.46,
    /** If another spell is this strong AND this much better, do not force the expected spell. */
    dominanceScore: 0.72,
    dominanceGap: 0.3,
    /** Score bonus for the expected spell in tutorial (strict) mode. */
    strictBonus: 0.22,
    /** Smaller bonus in free-practice (soft) mode. */
    softBonus: 0.14,
  },
};

/** Local storage key used to persist learned templates. */
export const PERSONAL_TEMPLATES_STORAGE_KEY = 'wand-magic:personal-templates:v1';

/**
 * Convert a hybrid distance into a 0..1 score.
 * @param {number} distance
 * @param {number} [distanceFull]
 * @returns {number}
 */
export function distanceToScore(distance, distanceFull = RECOGNITION_TUNING.distanceFull) {
  if (!Number.isFinite(distance)) return 0;
  const score = 1 - distance / distanceFull;
  return score < 0 ? 0 : score > 1 ? 1 : score;
}

/**
 * Build the template variants for one spell.
 * @param {Vec2[]} points
 * @param {string[]} variants
 * @param {number} count
 * @param {number} startLaterFrac
 * @param {number} startEarlierFrac
 * @returns {Vec2[][]}
 */
function buildVariantPaths(points, variants, count, startLaterFrac, startEarlierFrac) {
  const base = resampleByLength(points, count);
  const list = [];
  for (const variant of variants) {
    if (variant === 'startLater') {
      list.push(resampleByLength(slicePath(points, startLaterFrac, 1), count));
    } else if (variant === 'startEarlier') {
      list.push(resampleByLength(extendPathStart(points, startEarlierFrac), count));
    } else {
      list.push(base);
    }
  }
  return list;
}

/**
 * Build normalized points + direction-augmented features for a raw path.
 * @param {Vec2[]} points
 * @param {number} count
 * @param {number} tangentWeight
 * @returns {{features: Float64Array, count: number, normalized: Vec2[], resampled: Vec2[]}|null}
 */
export function preparePathFeatures(points, count, tangentWeight) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const normalized = normalizePath(points, count);
  if (!normalized) return null;
  const { features } = buildFeatures(normalized.points, tangentWeight);
  return {
    features,
    count: normalized.points.length,
    normalized: normalized.points,
    resampled: resampleByLength(points, count),
  };
}

/**
 * @returns {Storage|null}
 */
function detectStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      const probe = '__wand_recognition_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch {
    // Privacy mode / SSR - fall back to in-memory storage.
  }
  return null;
}

/** @returns {Storage} */
function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key) {
      map.delete(key);
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

/**
 * @param {Vec2[]} points
 * @returns {number[]}
 */
function flattenPath(points) {
  const out = [];
  for (const p of points) out.push(Math.round(p.x * 10000) / 10000, Math.round(p.y * 10000) / 10000);
  return out;
}

/**
 * @param {unknown} raw
 * @param {number} count
 * @returns {Vec2[]|null}
 */
function unflattenPath(raw, count) {
  if (!Array.isArray(raw) || raw.length !== count * 2) return null;
  const points = [];
  for (let i = 0; i < count; i++) {
    const x = raw[i * 2];
    const y = raw[i * 2 + 1];
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    points.push({ x, y });
  }
  return points;
}

/**
 * Recognizes spell gestures and learns personal templates.
 */
export class SpellRecognizer {
  /**
   * @param {{
   *   spells?: Spell[],
   *   tuning?: Partial<typeof RECOGNITION_TUNING>,
   *   storage?: Storage|null,
   *   persist?: boolean
   * }} [options]
   */
  constructor(options = {}) {
    this.spells = options.spells || SPELLS;
    this.tuning = { ...RECOGNITION_TUNING, ...(options.tuning || {}) };
    this.tuning.smoothing = { ...SMOOTHING_DEFAULTS, ...((options.tuning && options.tuning.smoothing) || {}) };
    this.persist = options.persist !== false;
    this.storage = options.storage !== undefined ? options.storage : this.persist ? detectStorage() : null;
    this.memoryStorage = createMemoryStorage();
    if (!this.storage) this.storage = this.memoryStorage;

    /** @type {Map<string, {points: Vec2[], features: Float64Array}[]>} */
    this.builtinTemplates = new Map();
    /** @type {Map<string, {points: Vec2[], features: Float64Array, addedAt: number}[]>} */
    this.personalTemplates = new Map();

    this._buildBuiltinTemplates();
    this._loadPersonalTemplates();
  }

  /** @private */
  _buildBuiltinTemplates() {
    const { resampleCount, featureTangentWeight, variants, startLaterFrac, startEarlierFrac } = this.tuning;
    for (const spell of this.spells) {
      if (!spell || !spell.gesture || !Array.isArray(spell.gesture.points)) continue;
      const variantPaths = buildVariantPaths(spell.gesture.points, variants, resampleCount, startLaterFrac, startEarlierFrac);
      const templates = [];
      for (const points of variantPaths) {
        const prepared = preparePathFeatures(points, resampleCount, featureTangentWeight);
        if (!prepared) continue;
        templates.push({ points: prepared.normalized, features: prepared.features });
      }
      if (templates.length) this.builtinTemplates.set(spell.id, templates);
    }
  }

  /** @private */
  _loadPersonalTemplates() {
    this.personalTemplates.clear();
    let raw = null;
    try {
      raw = this.storage.getItem(PERSONAL_TEMPLATES_STORAGE_KEY);
    } catch {
      raw = null;
    }
    if (!raw) return;
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.spells || typeof parsed.spells !== 'object') return;
    const { resampleCount, featureTangentWeight, personalMaxPerSpell } = this.tuning;
    const validIds = new Set(this.spells.map((spell) => spell.id));
    for (const [spellId, entries] of Object.entries(parsed.spells)) {
      if (!validIds.has(spellId) || !Array.isArray(entries)) continue;
      const list = [];
      for (const entry of entries) {
        if (!entry) continue;
        const points = unflattenPath(entry.points, resampleCount);
        if (!points) continue;
        const { features } = buildFeatures(points, featureTangentWeight);
        list.push({ points, features, addedAt: Number(entry.addedAt) || 0 });
        if (list.length >= personalMaxPerSpell) break;
      }
      if (list.length) this.personalTemplates.set(spellId, list);
    }
  }

  /** @private */
  _savePersonalTemplates() {
    /** @type {Record<string, {points: number[], addedAt: number}[]>} */
    const spells = {};
    for (const [spellId, list] of this.personalTemplates) {
      if (!list.length) continue;
      spells[spellId] = list.map((entry) => ({ points: flattenPath(entry.points), addedAt: entry.addedAt }));
    }
    try {
      this.storage.setItem(PERSONAL_TEMPLATES_STORAGE_KEY, JSON.stringify({ version: 1, spells }));
    } catch {
      // Storage may be full or unavailable; recognition keeps working in memory.
    }
  }

  /**
   * Hybrid distance between a prepared stroke and one template.
   * @private
   * @param {{features: Float64Array, normalized: Vec2[]}} prepared
   * @param {{features: Float64Array, points: Vec2[]}} template
   * @returns {number}
   */
  _templateDistance(prepared, template) {
    const { dtwWeight, fixedWeight, tangentDistanceWeight, dtwWindowRatio } = this.tuning;
    const dtw = dtwDistance(prepared.features, template.features, dtwWindowRatio);
    const fixed = fixedDistance(prepared.features, template.features);
    const tangent = tangentDistance(prepared.normalized, template.points);
    return dtwWeight * dtw + fixedWeight * fixed + tangentDistanceWeight * tangent;
  }

  /**
   * Clean up raw wand-tip samples before any resampling happens.
   * @private
   * @param {Vec2[]} path
   * @returns {Vec2[]}
   */
  _smooth(path) {
    return smoothPath(path, this.tuning.smoothing);
  }

  /**
   * Score a finished stroke against every spell.
   * @param {Vec2[]} path raw stroke path (screen-normalized coordinates)
   * @returns {ScoredSpell[]} sorted best-first
   */
  scorePath(path) {
    return this._scoreSmoothed(this._smooth(path));
  }

  /**
   * @private
   * @param {Vec2[]} smoothedPath
   * @returns {ScoredSpell[]} sorted best-first
   */
  _scoreSmoothed(smoothedPath) {
    const { resampleCount, featureTangentWeight } = this.tuning;
    const prepared = preparePathFeatures(smoothedPath, resampleCount, featureTangentWeight);
    if (!prepared) return [];
    return this._scorePrepared(prepared);
  }

  /**
   * @private
   * @param {{features: Float64Array, normalized: Vec2[], resampled: Vec2[]}} prepared
   * @returns {ScoredSpell[]} sorted best-first
   */
  _scorePrepared(prepared) {
    const { personalDistanceBonus } = this.tuning;
    const scored = [];
    for (const spell of this.spells) {
      const builtin = this.builtinTemplates.get(spell.id);
      if (!builtin || !builtin.length) continue;

      let best = Infinity;
      for (const template of builtin) {
        const distance = this._templateDistance(prepared, template);
        if (distance < best) best = distance;
      }

      const personal = this.personalTemplates.get(spell.id);
      if (personal && personal.length) {
        let bestPersonal = Infinity;
        for (const template of personal) {
          const distance = this._templateDistance(prepared, template);
          if (distance < bestPersonal) bestPersonal = distance;
        }
        if (Number.isFinite(bestPersonal)) {
          best = Math.min(best, Math.max(0, bestPersonal - personalDistanceBonus));
        }
      }

      if (!Number.isFinite(best)) continue;
      scored.push({ spellId: spell.id, distance: best, score: distanceToScore(best, this.tuning.distanceFull) });
    }

    scored.sort((a, b) => b.score - a.score || a.distance - b.distance);
    return scored;
  }

  /**
   * Find the best template for one spell, keeping its normalized points for
   * the direction compatibility check.
   * @private
   * @param {{features: Float64Array, normalized: Vec2[], resampled: Vec2[]}} prepared
   * @param {string} spellId
   * @returns {{distance: number, points: Vec2[]}|null}
   */
  _bestMatchForSpell(prepared, spellId) {
    const { personalDistanceBonus } = this.tuning;
    let best = null;
    const consider = (template, bonus) => {
      const raw = this._templateDistance(prepared, template);
      const distance = Math.max(0, raw - bonus);
      if (!best || distance < best.distance) best = { distance, points: template.points };
    };
    for (const template of this.builtinTemplates.get(spellId) || []) consider(template, 0);
    for (const template of this.personalTemplates.get(spellId) || []) consider(template, personalDistanceBonus);
    return best;
  }

  /**
   * Context prior for the spell page the player is currently on.
   * @private
   * @param {{features: Float64Array, normalized: Vec2[], resampled: Vec2[]}} prepared
   * @param {string} expectedSpellId
   * @param {ScoredSpell[]} scored
   * @param {'strict'|'soft'} mode
   * @returns {{
   *   compatible: boolean,
   *   mode: 'strict'|'soft',
   *   expectedSpellId: string,
   *   expectedRawScore: number,
   *   direction: number,
   *   bestOtherScore: number,
   *   assistedScore: number,
   *   blockedReason: string
   * }}
   */
  _assistContext(prepared, expectedSpellId, scored, mode) {
    const assist = this.tuning.assist;
    const expected = scored.find((item) => item.spellId === expectedSpellId);
    const match = this._bestMatchForSpell(prepared, expectedSpellId);
    if (!expected || !match) {
      return {
        compatible: false,
        mode,
        expectedSpellId,
        expectedRawScore: 0,
        direction: 1,
        bestOtherScore: 0,
        assistedScore: 0,
        blockedReason: 'no-expected',
      };
    }

    const expectedRawScore = distanceToScore(match.distance, this.tuning.distanceFull);
    const direction = tangentDistance(prepared.normalized, match.points);
    const bestOther = scored.find((item) => item.spellId !== expectedSpellId) || { score: 0 };
    const shapeOk = expectedRawScore >= assist.floor;
    const directionOk = direction <= assist.directionMax;
    const dominated =
      bestOther.score > assist.dominanceScore &&
      bestOther.score - expectedRawScore > assist.dominanceGap;
    const compatible = shapeOk && directionOk && !dominated;
    const bonus = mode === 'strict' ? assist.strictBonus : assist.softBonus;
    const assistedScore = Math.min(1, Math.max(expectedRawScore, expectedRawScore + bonus * (1 - expectedRawScore)));
    const blockedReason = !shapeOk ? 'shape' : !directionOk ? 'direction' : dominated ? 'dominated' : '';
    return {
      compatible,
      mode,
      expectedSpellId,
      expectedRawScore,
      direction,
      bestOtherScore: bestOther.score,
      assistedScore,
      blockedReason,
    };
  }

  /**
   * Recognize a finished stroke.
   * @param {Vec2[]} path raw stroke path (screen-normalized coordinates)
   * @param {{durationMs?: number, tutorialSpellId?: string|null, relaxed?: boolean}} [options]
   * @returns {RecognitionResult}
   */
  recognize(path, options = {}) {
    const durationMs = Number.isFinite(options.durationMs) ? options.durationMs : 0;
    const smoothed = this._smooth(path || []);
    const corners = smoothed.length >= 3 ? findCorners(smoothed, this.tuning.smoothing).length : 0;
    const { resampleCount, featureTangentWeight } = this.tuning;
    const prepared = preparePathFeatures(smoothed, resampleCount, featureTangentWeight);
    const resampled = smoothed.length >= 2 ? resampleByLength(smoothed, this.tuning.resampleCount) : [];
    const scored = prepared ? this._scorePrepared(prepared) : [];
    const smoothing = {
      inputPoints: Array.isArray(path) ? path.length : 0,
      outputPoints: smoothed.length,
      corners,
    };

    if (!scored.length) {
      return { spellId: null, confidence: 0, candidates: [], path: resampled, durationMs, reason: 'no-templates', smoothing };
    }

    const candidateCount = this.tuning.candidateCount;
    const candidates = scored.slice(0, candidateCount).map(({ spellId, score }) => ({ spellId, score }));
    const expectedSpellId =
      typeof options.expectedSpellId === 'string' && options.expectedSpellId ? options.expectedSpellId : null;
    const assistMode =
      options.assistMode === 'strict' || options.assistMode === 'soft' ? options.assistMode : 'off';
    const assist =
      prepared && expectedSpellId && assistMode !== 'off'
        ? this._assistContext(prepared, expectedSpellId, scored, assistMode)
        : null;

    // The current spell page acts as a prior. A directionally compatible stroke
    // is accepted as that spell even when it is not the raw top candidate.
    if (assist && assist.compatible) {
      const expectedCandidate = { spellId: assist.expectedSpellId, score: assist.assistedScore };
      const rest = candidates.filter((candidate) => candidate.spellId !== assist.expectedSpellId);
      return {
        spellId: assist.expectedSpellId,
        confidence: assist.assistedScore,
        candidates: [expectedCandidate, ...rest].slice(0, candidateCount),
        path: resampled,
        durationMs,
        reason: 'assisted',
        assisted: true,
        assist,
        smoothing,
      };
    }

    // Tutorial (strict) mode never lets an unrelated spell fire. If the current
    // spell is not directionally compatible, reject and let the UI coach instead.
    if (assist && !assist.compatible && assistMode === 'strict') {
      return {
        spellId: null,
        confidence: scored[0].score,
        candidates,
        path: resampled,
        durationMs,
        reason: 'assist-blocked',
        assisted: false,
        assist,
        smoothing,
      };
    }

    const tutorialSpellId = options.tutorialSpellId ?? this.tuning.relaxedSpellId;
    const relaxed =
      options.relaxed === true ||
      (Boolean(tutorialSpellId) && scored.length > 0 && scored[0].spellId === tutorialSpellId);

    const acceptThreshold = relaxed ? this.tuning.relaxedAcceptThreshold : this.tuning.acceptThreshold;
    const margin = relaxed ? this.tuning.relaxedMargin : this.tuning.margin;
    const best = scored[0];
    const second = scored[1] || { score: 0 };
    const gap = best.score - second.score;
    const accepted = best.score >= acceptThreshold && gap >= margin;

    return {
      spellId: accepted ? best.spellId : null,
      confidence: best.score,
      candidates,
      path: resampled,
      durationMs,
      reason: accepted ? 'accepted' : best.score < acceptThreshold ? 'low-score' : 'ambiguous',
      assisted: false,
      assist: assist || null,
      smoothing,
    };
  }

  /**
   * Learn a successful personal trajectory for a spell. Persists to storage
   * (localStorage in the browser) and keeps at most 8 templates per spell.
   * @param {string} spellId
   * @param {Vec2[]} path raw stroke path (screen-normalized coordinates)
   * @returns {boolean} true when a new template was stored
   */
  registerSuccess(spellId, path) {
    if (!spellId || !this.builtinTemplates.has(spellId)) return false;
    const { resampleCount, featureTangentWeight, personalMaxPerSpell, personalDedupeDistance } = this.tuning;
    const prepared = preparePathFeatures(this._smooth(path), resampleCount, featureTangentWeight);
    if (!prepared) return false;

    let list = this.personalTemplates.get(spellId);
    if (!list) {
      list = [];
      this.personalTemplates.set(spellId, list);
    }

    // Do not memorize near-duplicates; repeated identical strokes add nothing.
    for (const existing of list) {
      const distance = this._templateDistance(prepared, existing);
      if (distance < personalDedupeDistance) return false;
    }

    list.push({ points: prepared.normalized, features: prepared.features, addedAt: Date.now() });
    while (list.length > personalMaxPerSpell) list.shift();
    this._savePersonalTemplates();
    return true;
  }

  /**
   * Forget every learned personal template (built-in templates stay).
   * @returns {void}
   */
  clearPersonalTemplates() {
    this.personalTemplates.clear();
    this._savePersonalTemplates();
  }

  /**
   * @param {string} spellId
   * @returns {number}
   */
  getPersonalTemplateCount(spellId) {
    const list = this.personalTemplates.get(spellId);
    return list ? list.length : 0;
  }

  /** @returns {Record<string, number>} */
  getPersonalTemplateCounts() {
    /** @type {Record<string, number>} */
    const counts = {};
    for (const [spellId, list] of this.personalTemplates) counts[spellId] = list.length;
    return counts;
  }

  /** Re-read personal templates from storage (for example after another tab wrote them). */
  reloadPersonalTemplates() {
    this._loadPersonalTemplates();
  }
}

/**
 * @param {ConstructorParameters<typeof SpellRecognizer>[0]} [options]
 * @returns {SpellRecognizer}
 */
export function createRecognizer(options) {
  return new SpellRecognizer(options);
}

/** Lazily created recognizer used by {@link recognizeGesture}. */
let defaultRecognizer = null;

/**
 * Convenience wrapper around the shared recognizer.
 * @param {Vec2[]} path
 * @param {Parameters<SpellRecognizer['recognize']>[1]} [options]
 * @returns {RecognitionResult}
 */
export function recognizeGesture(path, options) {
  if (!defaultRecognizer) defaultRecognizer = new SpellRecognizer();
  return defaultRecognizer.recognize(path, options);
}

/**
 * Learn a personal template on the shared recognizer.
 * @param {string} spellId
 * @param {Vec2[]} path
 * @returns {boolean}
 */
export function registerPersonalSuccess(spellId, path) {
  if (!defaultRecognizer) defaultRecognizer = new SpellRecognizer();
  return defaultRecognizer.registerSuccess(spellId, path);
}

/** @returns {SpellRecognizer} */
export function getDefaultRecognizer() {
  if (!defaultRecognizer) defaultRecognizer = new SpellRecognizer();
  return defaultRecognizer;
}

export { RECOGNITION_TUNING as TUNING };