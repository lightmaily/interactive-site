(function initQuizScoringModel(root) {
  'use strict';

  const BASE_POINTS_PER_CORRECT = 100;
  const MAX_SPEED_BONUS = 50;
  const DEFAULT_SPEED_WINDOW_SEC = 15;
  const STREAK_STEP_BONUS = 20;
  const MAX_STREAK_BONUS = 100;
  const MIN_TIMER_SECONDS = 5;
  const MAX_TIMER_SECONDS = 180;
  const TIMER_GRACE_SEC = 0.5;

  function normalizeTimerSeconds(value) {
    if (
      value === null ||
      value === undefined ||
      value === '' ||
      typeof value === 'boolean' ||
      typeof value === 'symbol'
    ) {
      return 0;
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    const floored = Math.floor(num);
    if (floored < MIN_TIMER_SECONDS) return MIN_TIMER_SECONDS;
    if (floored > MAX_TIMER_SECONDS) return MAX_TIMER_SECONDS;
    return floored;
  }

  function sanitizeTimeSpentSec(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num * 10) / 10;
  }

  function getTimerUrgency(remainingSec, timerSeconds) {
    const total = normalizeTimerSeconds(timerSeconds);
    if (total <= 0) return 'off';
    const rem = Math.max(0, Number(remainingSec) || 0);
    const ratio = rem / total;
    if (rem <= 5 || ratio <= 0.25) return 'urgent';
    if (ratio <= 0.5) return 'warn';
    return 'normal';
  }

  function computeSpeedBonus(timeSpentSec, timerSeconds = 0) {
    const cleanTime = sanitizeTimeSpentSec(timeSpentSec);
    if (cleanTime === null) return 0;
    const limit = normalizeTimerSeconds(timerSeconds);
    const windowSec = limit > 0 ? limit : DEFAULT_SPEED_WINDOW_SEC;
    if (cleanTime >= windowSec) return 0;
    const ratio = Math.max(0, Math.min(1, (windowSec - cleanTime) / windowSec));
    const bonus = Math.round(ratio * MAX_SPEED_BONUS);
    return Math.max(0, Math.min(MAX_SPEED_BONUS, bonus));
  }

  function computeStreakBonus(streak) {
    const count = Math.max(0, Math.floor(Number(streak) || 0));
    if (count < 2) return 0;
    return Math.min(MAX_STREAK_BONUS, (count - 1) * STREAK_STEP_BONUS);
  }

  function createRunScoreState(timerSeconds = 0) {
    return {
      timerSeconds: normalizeTimerSeconds(timerSeconds),
      correctCount: 0,
      mistakesCount: 0,
      timedOutCount: 0,
      basePoints: 0,
      speedBonus: 0,
      streakBonus: 0,
      totalBonus: 0,
      totalPoints: 0,
      currentStreak: 0,
      maxStreak: 0,
      lastAnswer: null
    };
  }

  function applyAnswerToScoreState(state, { isCorrect = false, timeSpentSec = null, timedOut = false } = {}) {
    const base = state && typeof state === 'object' ? state : createRunScoreState(0);
    const timerSeconds = normalizeTimerSeconds(base.timerSeconds);
    const cleanTime = sanitizeTimeSpentSec(timeSpentSec);
    const effectiveTimedOut = Boolean(
      timedOut || (timerSeconds > 0 && cleanTime !== null && cleanTime > timerSeconds + TIMER_GRACE_SEC)
    );
    const effectiveCorrect = Boolean(isCorrect) && !effectiveTimedOut;

    let baseAward = 0;
    let speedAward = 0;
    let streakAward = 0;
    let nextStreak = 0;

    if (effectiveCorrect) {
      baseAward = BASE_POINTS_PER_CORRECT;
      nextStreak = (Number(base.currentStreak) || 0) + 1;
      speedAward = computeSpeedBonus(cleanTime, timerSeconds);
      streakAward = computeStreakBonus(nextStreak);
    } else {
      nextStreak = 0;
    }

    const nextBasePoints = (Number(base.basePoints) || 0) + baseAward;
    const nextSpeedBonus = (Number(base.speedBonus) || 0) + speedAward;
    const nextStreakBonus = (Number(base.streakBonus) || 0) + streakAward;
    const nextTotalBonus = nextSpeedBonus + nextStreakBonus;
    const nextTotalPoints = nextBasePoints + nextTotalBonus;
    const nextMaxStreak = Math.max(Number(base.maxStreak) || 0, nextStreak);

    return {
      timerSeconds,
      correctCount: (Number(base.correctCount) || 0) + (effectiveCorrect ? 1 : 0),
      mistakesCount: (Number(base.mistakesCount) || 0) + (effectiveCorrect ? 0 : 1),
      timedOutCount: (Number(base.timedOutCount) || 0) + (effectiveTimedOut ? 1 : 0),
      basePoints: nextBasePoints,
      speedBonus: nextSpeedBonus,
      streakBonus: nextStreakBonus,
      totalBonus: nextTotalBonus,
      totalPoints: nextTotalPoints,
      currentStreak: nextStreak,
      maxStreak: nextMaxStreak,
      lastAnswer: {
        isCorrect: effectiveCorrect,
        timedOut: effectiveTimedOut,
        timeSpentSec: cleanTime,
        basePoints: baseAward,
        speedBonus: speedAward,
        streakBonus: streakAward,
        totalPoints: baseAward + speedAward + streakAward,
        streak: nextStreak
      }
    };
  }

  function evaluateQuizSubmission(quiz, rawAnswers) {
    const questions = Array.isArray(quiz?.questions) ? quiz.questions : [];
    const timerSeconds = normalizeTimerSeconds(quiz?.timerSeconds);
    const byIndex = new Map();

    if (Array.isArray(rawAnswers)) {
      for (let i = 0; i < rawAnswers.length; i += 1) {
        const entry = rawAnswers[i];
        if (!entry || typeof entry !== 'object') continue;
        const qIdx = Number.isInteger(entry.questionIndex) ? entry.questionIndex : i;
        if (qIdx < 0 || qIdx >= questions.length) continue;
        if (byIndex.has(qIdx)) continue;
        byIndex.set(qIdx, entry);
      }
    }

    let state = createRunScoreState(timerSeconds);
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i] || {};
      const answer = byIndex.get(i);
      if (!answer) {
        state = applyAnswerToScoreState(state, {
          isCorrect: false,
          timeSpentSec: null,
          timedOut: false
        });
        continue;
      }

      const selectedIndex = Number.isInteger(answer.selectedIndex) ? answer.selectedIndex : -1;
      const timedOut = Boolean(answer.timedOut);
      const timeSpentSec = sanitizeTimeSpentSec(answer.timeSpentSec);
      const isCorrect = !timedOut && selectedIndex === Number(q.correct);

      state = applyAnswerToScoreState(state, {
        isCorrect,
        timeSpentSec,
        timedOut
      });
    }

    return {
      total: questions.length,
      timerSeconds,
      correctCount: state.correctCount,
      mistakesCount: state.mistakesCount,
      timedOutCount: state.timedOutCount,
      basePoints: state.basePoints,
      speedBonus: state.speedBonus,
      streakBonus: state.streakBonus,
      totalBonus: state.totalBonus,
      totalPoints: state.totalPoints,
      maxStreak: state.maxStreak
    };
  }

  const QuizScoringModel = Object.freeze({
    BASE_POINTS_PER_CORRECT,
    MAX_SPEED_BONUS,
    DEFAULT_SPEED_WINDOW_SEC,
    STREAK_STEP_BONUS,
    MAX_STREAK_BONUS,
    MIN_TIMER_SECONDS,
    MAX_TIMER_SECONDS,
    TIMER_GRACE_SEC,
    normalizeTimerSeconds,
    sanitizeTimeSpentSec,
    getTimerUrgency,
    computeSpeedBonus,
    computeStreakBonus,
    createRunScoreState,
    applyAnswerToScoreState,
    evaluateQuizSubmission
  });

  if (root && typeof root === 'object') {
    root.QuizScoringModel = QuizScoringModel;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
