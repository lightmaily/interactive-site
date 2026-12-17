(function initQuizBuilderModel(root) {
  'use strict';

  const MIN_QUESTIONS = 3;
  const MAX_QUESTIONS = 30;
  const DEFAULT_QUESTIONS = 10;

  const MIN_OPTIONS = 2;
  const MAX_OPTIONS = 6;
  const DEFAULT_OPTIONS = 4;

  const OPTION_LETTERS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F']);

  function parseInteger(value) {
    if (
      value === null ||
      value === undefined ||
      typeof value === 'boolean' ||
      typeof value === 'symbol'
    ) {
      return null;
    }
    if (typeof value === 'string' && value.trim() === '') {
      return null;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return null;
    }
    return Math.floor(numeric);
  }

  function clampInt(value, min, max, fallback) {
    const parsed = parseInteger(value);
    if (parsed === null) return fallback;
    if (parsed < min) return min;
    if (parsed > max) return max;
    return parsed;
  }

  function normalizeQuestionCount(value, fallback = DEFAULT_QUESTIONS) {
    const safeFallback = clampInt(fallback, MIN_QUESTIONS, MAX_QUESTIONS, DEFAULT_QUESTIONS);
    return clampInt(value, MIN_QUESTIONS, MAX_QUESTIONS, safeFallback);
  }

  function normalizeOptionCount(value, fallback = DEFAULT_OPTIONS) {
    const safeFallback = clampInt(fallback, MIN_OPTIONS, MAX_OPTIONS, DEFAULT_OPTIONS);
    return clampInt(value, MIN_OPTIONS, MAX_OPTIONS, safeFallback);
  }

  function createEmptyQuestion(optionCount = DEFAULT_OPTIONS) {
    const count = normalizeOptionCount(optionCount, DEFAULT_OPTIONS);
    return {
      q: '',
      options: Array.from({ length: count }, () => ''),
      correct: 0
    };
  }

  function cloneQuestion(question, defaultOptionCount = DEFAULT_OPTIONS) {
    const fallbackOptCount = normalizeOptionCount(defaultOptionCount, DEFAULT_OPTIONS);
    if (!question || typeof question !== 'object') {
      return createEmptyQuestion(fallbackOptCount);
    }

    const q = typeof question.q === 'string' ? question.q : String(question.q ?? '');
    let options;
    if (Array.isArray(question.options) && question.options.length > 0) {
      options = question.options.slice(0, MAX_OPTIONS).map(opt => (typeof opt === 'string' ? opt : String(opt ?? '')));
      while (options.length < MIN_OPTIONS) {
        options.push('');
      }
    } else {
      options = Array.from({ length: fallbackOptCount }, () => '');
    }

    const rawCorrect = parseInteger(question.correct);
    const correct = rawCorrect === null
      ? 0
      : Math.min(Math.max(0, rawCorrect), options.length - 1);

    const out = { q, options, correct };
    if (typeof question.explanation === 'string' && question.explanation.length > 0) {
      out.explanation = question.explanation;
    }
    if (typeof question.imageUrl === 'string' && question.imageUrl.length > 0) {
      out.imageUrl = question.imageUrl;
    }
    return out;
  }

  function cloneQuestionList(questions, defaultOptionCount = DEFAULT_OPTIONS) {
    if (!Array.isArray(questions)) return [];
    return questions.map(item => cloneQuestion(item, defaultOptionCount));
  }

  function resizeQuestionList(questions, targetCount, defaultOptionCount = DEFAULT_OPTIONS) {
    const count = normalizeQuestionCount(targetCount, DEFAULT_QUESTIONS);
    const optCount = normalizeOptionCount(defaultOptionCount, DEFAULT_OPTIONS);
    const source = Array.isArray(questions) ? questions : [];
    const result = [];

    const keepCount = Math.min(source.length, count);
    for (let i = 0; i < keepCount; i += 1) {
      result.push(cloneQuestion(source[i], optCount));
    }
    for (let i = keepCount; i < count; i += 1) {
      result.push(createEmptyQuestion(optCount));
    }

    return result;
  }

  function resizeQuestionOptions(question, targetOptionCount) {
    const target = normalizeOptionCount(targetOptionCount, DEFAULT_OPTIONS);
    const base = cloneQuestion(question, target);
    const nextOptions = base.options.slice(0, target);
    while (nextOptions.length < target) {
      nextOptions.push('');
    }
    const nextCorrect = Math.min(Math.max(0, base.correct), target - 1);
    return {
      ...base,
      options: nextOptions,
      correct: nextCorrect
    };
  }

  function applyBulkOptionCount(questions, targetOptionCount) {
    const target = normalizeOptionCount(targetOptionCount, DEFAULT_OPTIONS);
    if (!Array.isArray(questions)) return [];
    return questions.map(item => resizeQuestionOptions(item, target));
  }

  function removeQuestionAt(questions, index, minCount = MIN_QUESTIONS) {
    const list = cloneQuestionList(questions);
    const min = normalizeQuestionCount(minCount, MIN_QUESTIONS);
    if (list.length <= min || !Number.isInteger(index) || index < 0 || index >= list.length) {
      return { questions: list, removed: false };
    }
    list.splice(index, 1);
    return { questions: list, removed: true };
  }

  function removeOptionAt(question, optionIndex, minOptions = MIN_OPTIONS) {
    const item = cloneQuestion(question);
    const min = normalizeOptionCount(minOptions, MIN_OPTIONS);
    if (
      item.options.length <= min ||
      !Number.isInteger(optionIndex) ||
      optionIndex < 0 ||
      optionIndex >= item.options.length
    ) {
      return { question: item, removed: false };
    }

    item.options.splice(optionIndex, 1);
    if (item.correct === optionIndex) {
      item.correct = 0;
    } else if (item.correct > optionIndex) {
      item.correct -= 1;
    }
    return { question: item, removed: true };
  }

  function inferCommonOptionCount(questions, fallback = null) {
    if (!Array.isArray(questions) || questions.length === 0) {
      return fallback;
    }
    const firstLen = Array.isArray(questions[0]?.options) ? questions[0].options.length : null;
    if (firstLen === null) return fallback;
    const allMatch = questions.every(
      item => Array.isArray(item?.options) && item.options.length === firstLen
    );
    return allMatch ? normalizeOptionCount(firstLen, DEFAULT_OPTIONS) : fallback;
  }

  function hasNonEmptyContent(question) {
    if (!question || typeof question !== 'object') return false;
    if (typeof question.q === 'string' && question.q.trim().length > 0) return true;
    if (Array.isArray(question.options)) {
      return question.options.some(opt => typeof opt === 'string' && opt.trim().length > 0);
    }
    return false;
  }

  function countTrimmedNonEmptyOptions(questions, targetOptionCount) {
    const target = normalizeOptionCount(targetOptionCount, DEFAULT_OPTIONS);
    if (!Array.isArray(questions)) return 0;
    let count = 0;
    for (const item of questions) {
      if (!Array.isArray(item?.options)) continue;
      for (let i = target; i < item.options.length; i += 1) {
        if (typeof item.options[i] === 'string' && item.options[i].trim().length > 0) {
          count += 1;
        }
      }
    }
    return count;
  }

  const QuizBuilderModel = Object.freeze({
    MIN_QUESTIONS,
    MAX_QUESTIONS,
    DEFAULT_QUESTIONS,
    MIN_OPTIONS,
    MAX_OPTIONS,
    DEFAULT_OPTIONS,
    OPTION_LETTERS,
    normalizeQuestionCount,
    normalizeOptionCount,
    createEmptyQuestion,
    cloneQuestion,
    cloneQuestionList,
    resizeQuestionList,
    resizeQuestionOptions,
    applyBulkOptionCount,
    removeQuestionAt,
    removeOptionAt,
    inferCommonOptionCount,
    hasNonEmptyContent,
    countTrimmedNonEmptyOptions
  });

  if (root && typeof root === 'object') {
    root.QuizBuilderModel = QuizBuilderModel;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
