(function initGarlandModel(root) {
  'use strict';

  const MIN_BULBS = 3;
  const MAX_BULBS = 30;

  const BULB_STATES = Object.freeze({
    LIT: 'lit',
    CURRENT: 'current',
    UNLIT: 'unlit'
  });

  function normalizeBulbCount(totalBulbs) {
    if (
      totalBulbs === null ||
      totalBulbs === undefined ||
      typeof totalBulbs === 'boolean' ||
      typeof totalBulbs === 'symbol'
    ) {
      return MIN_BULBS;
    }
    if (typeof totalBulbs === 'string' && totalBulbs.trim() === '') {
      return MIN_BULBS;
    }

    const numeric = Number(totalBulbs);
    if (!Number.isFinite(numeric)) {
      return MIN_BULBS;
    }

    const floored = Math.floor(numeric);
    if (floored < MIN_BULBS) return MIN_BULBS;
    if (floored > MAX_BULBS) return MAX_BULBS;
    return floored;
  }

  function clampInt(value, min, max) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return min;
    const floored = Math.floor(numeric);
    if (floored < min) return min;
    if (floored > max) return max;
    return floored;
  }

  function buildBulbs(totalBulbs, litCount, activeIndex, isComplete) {
    const bulbs = new Array(totalBulbs);
    for (let index = 0; index < totalBulbs; index += 1) {
      let state = BULB_STATES.UNLIT;
      if (index < litCount) {
        state = BULB_STATES.LIT;
      } else if (!isComplete && index === activeIndex) {
        state = BULB_STATES.CURRENT;
      }
      bulbs[index] = Object.freeze({ index, state });
    }
    return Object.freeze(bulbs);
  }

  function normalizeStateSnapshot(state) {
    const source = state && typeof state === 'object' ? state : {};
    const totalBulbs = normalizeBulbCount(source.totalBulbs);
    const litCount = clampInt(source.litCount, 0, totalBulbs);
    const hasAnswered =
      source.answeredCount !== undefined && source.answeredCount !== null;
    const hasMistakes =
      source.mistakesCount !== undefined && source.mistakesCount !== null;
    const rawMistakes = hasMistakes ? clampInt(source.mistakesCount, 0, totalBulbs) : 0;
    const answeredCount = hasAnswered
      ? clampInt(source.answeredCount, litCount, totalBulbs)
      : clampInt(litCount + rawMistakes, litCount, totalBulbs);
    const mistakesCount = hasMistakes
      ? rawMistakes
      : Math.max(0, answeredCount - litCount);
    const unlitCount = totalBulbs - litCount;
    const isComplete = Boolean(source.isComplete) || answeredCount >= totalBulbs;
    const activeIndex = isComplete ? null : (litCount < totalBulbs ? litCount : null);
    const lastOutcome =
      source.lastOutcome === 'correct' || source.lastOutcome === 'wrong'
        ? source.lastOutcome
        : null;

    return {
      totalBulbs,
      answeredCount,
      litCount,
      mistakesCount,
      unlitCount,
      activeIndex,
      isComplete,
      lastOutcome
    };
  }

  function getGarlandBulbs(state) {
    const normalized = normalizeStateSnapshot(state);
    return buildBulbs(
      normalized.totalBulbs,
      normalized.litCount,
      normalized.activeIndex,
      normalized.isComplete
    );
  }

  function getGarlandProgress(state) {
    const normalized = normalizeStateSnapshot(state);
    const ratio = normalized.litCount / normalized.totalBulbs;
    const percent = Math.round(ratio * 100);

    return Object.freeze({
      litCount: normalized.litCount,
      unlitCount: normalized.unlitCount,
      mistakesCount: normalized.mistakesCount,
      answeredCount: normalized.answeredCount,
      totalBulbs: normalized.totalBulbs,
      ratio,
      percent,
      isComplete: normalized.isComplete
    });
  }

  function createGarlandState(totalBulbs) {
    const total = normalizeBulbCount(totalBulbs);
    const bulbs = buildBulbs(total, 0, 0, false);

    return Object.freeze({
      totalBulbs: total,
      answeredCount: 0,
      litCount: 0,
      mistakesCount: 0,
      unlitCount: total,
      activeIndex: 0,
      isComplete: false,
      lastOutcome: null,
      bulbs
    });
  }

  function applyGarlandAnswer(state, isCorrect) {
    const baseState =
      state && typeof state === 'object' ? state : createGarlandState(MIN_BULBS);
    const normalized = normalizeStateSnapshot(baseState);

    if (normalized.isComplete) {
      return baseState;
    }

    const correct = Boolean(isCorrect);
    const answeredCount = normalized.answeredCount + 1;
    const litCount = correct
      ? Math.min(normalized.totalBulbs, normalized.litCount + 1)
      : normalized.litCount;
    const mistakesCount = correct
      ? normalized.mistakesCount
      : normalized.mistakesCount + 1;
    const unlitCount = normalized.totalBulbs - litCount;
    const isComplete = answeredCount >= normalized.totalBulbs;
    const activeIndex = isComplete ? null : litCount;
    const lastOutcome = correct ? 'correct' : 'wrong';
    const bulbs = buildBulbs(normalized.totalBulbs, litCount, activeIndex, isComplete);

    return Object.freeze({
      totalBulbs: normalized.totalBulbs,
      answeredCount,
      litCount,
      mistakesCount,
      unlitCount,
      activeIndex,
      isComplete,
      lastOutcome,
      bulbs
    });
  }

  function deriveGarlandState(totalBulbs, answers) {
    let state = createGarlandState(totalBulbs);
    if (
      answers === null ||
      answers === undefined ||
      typeof answers === 'string' ||
      typeof answers[Symbol.iterator] !== 'function'
    ) {
      return state;
    }

    for (const answer of answers) {
      if (state.isComplete) {
        break;
      }
      state = applyGarlandAnswer(state, Boolean(answer));
    }

    return state;
  }

  function pluralizeRu(count, one, few, many) {
    const numeric = Number(count);
    const safeCount = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
    const m10 = safeCount % 10;
    const m100 = safeCount % 100;

    if (m10 === 1 && m100 !== 11) {
      return `${safeCount} ${one}`;
    }
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) {
      return `${safeCount} ${few}`;
    }
    return `${safeCount} ${many}`;
  }

  function formatBulbsCount(count) {
    return pluralizeRu(count, 'лампочка', 'лампочки', 'лампочек');
  }

  function formatMistakesCount(count) {
    return pluralizeRu(count, 'ошибка', 'ошибки', 'ошибок');
  }

  function getGarlandResultSummary(state) {
    const progress = getGarlandProgress(state);
    const { litCount, unlitCount, mistakesCount, totalBulbs, percent } = progress;
    const litLabel = formatBulbsCount(litCount);
    const mistakesLabel = formatMistakesCount(mistakesCount);

    let emoji = '🍂';
    let conclusion = '';

    if (litCount === 0) {
      emoji = '❄️';
      conclusion = `Ни одна из ${totalBulbs} лампочек пока не загорелась (${mistakesLabel}) — зато гирлянда готова к реваншу за чашкой горячего какао! ☕❄️`;
    } else if (mistakesCount === 0 && litCount === totalBulbs) {
      emoji = '🎄';
      conclusion = `Абсолютная точность: зажжены все ${litLabel} из ${totalBulbs} и ни одной ошибки (${mistakesLabel}). Гирлянда сияет во всю мощь — браво! 🎄✨`;
    } else if (litCount > mistakesCount && mistakesCount <= 2) {
      emoji = '🕯️';
      conclusion = `Почти безупречное сияние: ${litLabel} из ${totalBulbs} и всего ${mistakesLabel}. Тёплый огонёк почти не дрогнул! 🕯️✨`;
    } else if (litCount > mistakesCount) {
      emoji = '🍂';
      conclusion = `Уверенный тёплый свет: зажжено ${litLabel} из ${totalBulbs}, при этом ${mistakesLabel}. Гирлянда сияет ярко и уютно! 🍂🕯️`;
    } else if (litCount === mistakesCount) {
      emoji = '⚖️';
      conclusion = `Идеальное равновесие: ровно ${litLabel} и ${mistakesLabel}. Половина гирлянды уже светится тёплым светом! ⚖️🧣`;
    } else if (litCount >= 2 && litCount < mistakesCount) {
      emoji = '🧣';
      conclusion = `Непростой вечер, но огоньки не сдаются: зажжено ${litLabel} из ${totalBulbs} (${mistakesLabel}). Каждый верный ответ добавил тепла! 🧣✨`;
    } else {
      emoji = '🌨️';
      conclusion = `Редкий тёплый огонёк среди метели: горит ${litLabel} из ${totalBulbs} (${mistakesLabel}). Отличный повод перевести дух и сыграть ещё раз! 🌨️☕`;
    }

    return Object.freeze({
      litCount,
      unlitCount,
      mistakesCount,
      totalBulbs,
      percent,
      emoji,
      conclusion,
      litLabel,
      mistakesLabel
    });
  }

  const GarlandModel = Object.freeze({
    MIN_BULBS,
    MAX_BULBS,
    BULB_STATES,
    normalizeBulbCount,
    getGarlandBulbs,
    getGarlandProgress,
    createGarlandState,
    applyGarlandAnswer,
    deriveGarlandState,
    formatBulbsCount,
    formatMistakesCount,
    getGarlandResultSummary
  });

  if (root && typeof root === 'object') {
    root.GarlandModel = GarlandModel;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
