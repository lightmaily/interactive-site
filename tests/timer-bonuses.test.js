import { describe, test, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import '../js/quiz-scoring-model.js';
import leaderboardHandler from '../api/leaderboard.js';
import { setData } from '../api/_storage.js';

const Scoring = globalThis.QuizScoringModel;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCORING_MODEL_PATH = path.resolve(__dirname, '../js/quiz-scoring-model.js');
const TMP_DIR = path.join('/tmp', 'cozy-interactive-store');

const ENV_KEYS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'TELEGRAM_BOT_TOKEN'
];
const originalEnv = {};
for (const k of ENV_KEYS) originalEnv[k] = process.env[k];

function isolate() {
  for (const k of ENV_KEYS) delete process.env[k];
  const store = global.__COZY_STORE__;
  if (store) {
    for (const k of Object.keys(store)) delete store[k];
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

function restoreEnv() {
  for (const k of ENV_KEYS) {
    if (originalEnv[k] === undefined) delete process.env[k];
    else process.env[k] = originalEnv[k];
  }
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

function buildSignedInitData(userObj, botToken) {
  const authDate = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));
  const pairs = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(pairs).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

beforeEach(isolate);
afterEach(isolate);
after(() => {
  isolate();
  restoreEnv();
});

describe('QuizScoringModel timer & bonuses', () => {
  test('normalizeTimerSeconds clamps valid bounds and treats invalid/non-positive as 0', () => {
    assert.equal(Scoring.normalizeTimerSeconds(0), 0);
    assert.equal(Scoring.normalizeTimerSeconds(-10), 0);
    assert.equal(Scoring.normalizeTimerSeconds(''), 0);
    assert.equal(Scoring.normalizeTimerSeconds(null), 0);
    assert.equal(Scoring.normalizeTimerSeconds(2), 5);
    assert.equal(Scoring.normalizeTimerSeconds(20.8), 20);
    assert.equal(Scoring.normalizeTimerSeconds(999), 180);
  });

  test('getTimerUrgency reports off, normal, warn, and urgent thresholds', () => {
    assert.equal(Scoring.getTimerUrgency(10, 0), 'off');
    assert.equal(Scoring.getTimerUrgency(18, 20), 'normal');
    assert.equal(Scoring.getTimerUrgency(9, 20), 'warn');
    assert.equal(Scoring.getTimerUrgency(4.5, 20), 'urgent');
    assert.equal(Scoring.getTimerUrgency(0, 20), 'urgent');
  });

  test('computeSpeedBonus respects floor 0 and cap MAX_SPEED_BONUS', () => {
    assert.equal(Scoring.computeSpeedBonus(0, 20), 50);
    assert.equal(Scoring.computeSpeedBonus(10, 20), 25);
    assert.equal(Scoring.computeSpeedBonus(20, 20), 0);
    assert.equal(Scoring.computeSpeedBonus(35, 20), 0);
    assert.equal(Scoring.computeSpeedBonus(3, 0), 40); // default 15s window -> (12/15)*50 = 40
    assert.equal(Scoring.computeSpeedBonus(null, 20), 0);
  });

  test('computeStreakBonus grows cleanly from streak 2 and caps at MAX_STREAK_BONUS', () => {
    assert.equal(Scoring.computeStreakBonus(0), 0);
    assert.equal(Scoring.computeStreakBonus(1), 0);
    assert.equal(Scoring.computeStreakBonus(2), 20);
    assert.equal(Scoring.computeStreakBonus(3), 40);
    assert.equal(Scoring.computeStreakBonus(6), 100);
    assert.equal(Scoring.computeStreakBonus(12), 100);
  });

  test('applyAnswerToScoreState builds streaks, resets on wrong/timeout, and enforces timer expiry', () => {
    let state = Scoring.createRunScoreState(20);
    state = Scoring.applyAnswerToScoreState(state, { isCorrect: true, timeSpentSec: 4 });
    assert.equal(state.correctCount, 1);
    assert.equal(state.currentStreak, 1);
    assert.equal(state.basePoints, 100);
    assert.equal(state.speedBonus, 40);
    assert.equal(state.streakBonus, 0);

    state = Scoring.applyAnswerToScoreState(state, { isCorrect: true, timeSpentSec: 10 });
    assert.equal(state.currentStreak, 2);
    assert.equal(state.streakBonus, 20);
    assert.equal(state.totalPoints, 200 + 40 + 25 + 20);

    // Exceeding timerSeconds + grace is treated as timedOut even if isCorrect is true
    state = Scoring.applyAnswerToScoreState(state, { isCorrect: true, timeSpentSec: 25 });
    assert.equal(state.timedOutCount, 1);
    assert.equal(state.currentStreak, 0);
    assert.equal(state.maxStreak, 2);
    assert.equal(state.lastAnswer.timedOut, true);
    assert.equal(state.lastAnswer.isCorrect, false);
  });

  test('executes cleanly in a classic browser VM context', () => {
    const code = fs.readFileSync(SCORING_MODEL_PATH, 'utf8');
    const sandbox = { window: {} };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);
    assert.equal(typeof sandbox.QuizScoringModel.evaluateQuizSubmission, 'function');
  });
});

describe('api/leaderboard.js server-side score & bonus validation', () => {
  const sampleQuiz = {
    id: 'quiz-timer-1',
    title: 'Таймерный квиз',
    timerSeconds: 20,
    questions: [
      { q: 'Q1', options: ['A', 'B'], correct: 0 },
      { q: 'Q2', options: ['A', 'B'], correct: 1 },
      { q: 'Q3', options: ['A', 'B'], correct: 0 },
      { q: 'Q4', options: ['A', 'B'], correct: 1 }
    ]
  };

  async function postLeaderboard(body) {
    const res = createMockRes();
    await leaderboardHandler({ method: 'POST', body }, res);
    return res;
  }

  test('computes authoritative score and bonuses on server and ignores client tampering', async () => {
    await setData('quizzes', [sampleQuiz]);

    const res = await postLeaderboard({
      quizId: sampleQuiz.id,
      name: 'Аня',
      score: 99,
      points: 999999,
      speedBonus: 9999,
      streakBonus: 9999,
      total: 4,
      mode: 'speed',
      durationSec: 22.5,
      answers: [
        { questionIndex: 0, selectedIndex: 0, timeSpentSec: 4, timedOut: false }, // +100 base, +40 speed, streak 1 (+0)
        { questionIndex: 1, selectedIndex: 1, timeSpentSec: 10, timedOut: false }, // +100 base, +25 speed, streak 2 (+20)
        { questionIndex: 2, selectedIndex: 0, timeSpentSec: 25, timedOut: false }, // exceeds 20+0.5 -> timedOut! streak resets
        { questionIndex: 3, selectedIndex: 1, timeSpentSec: 0, timedOut: false }, // +100 base, +50 speed, streak 1 (+0)
        { questionIndex: 0, selectedIndex: 0, timeSpentSec: 0, timedOut: false }  // duplicate ignored
      ]
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.verifiedResult.correctCount, 3);
    assert.equal(res.body.verifiedResult.basePoints, 300);
    assert.equal(res.body.verifiedResult.speedBonus, 115);
    assert.equal(res.body.verifiedResult.streakBonus, 20);
    assert.equal(res.body.verifiedResult.totalPoints, 435);
    assert.equal(res.body.verifiedResult.maxStreak, 2);
    assert.equal(res.body.verifiedResult.timedOutCount, 1);

    const entry = res.body.leaderboard[0];
    assert.equal(entry.score, 3);
    assert.equal(entry.points, 435);
    assert.equal(entry.speedBonus, 115);
    assert.equal(entry.streakBonus, 20);
  });

  test('ranks equal correctCount by higher server-verified bonus points and upgrades Telegram tg:<id> rerun', async () => {
    const botToken = '123456:TEST_BOT_TOKEN';
    process.env.TELEGRAM_BOT_TOKEN = botToken;
    await setData('quizzes', [sampleQuiz]);

    const tgInit = buildSignedInitData({ id: 777001, first_name: 'Илья', username: 'ilya' }, botToken);

    // Slow run: 2 correct (Q1, Q3 -> no streak, slow)
    const slowRes = await postLeaderboard({
      quizId: sampleQuiz.id,
      name: 'Илья',
      initData: tgInit,
      answers: [
        { questionIndex: 0, selectedIndex: 0, timeSpentSec: 18, timedOut: false },
        { questionIndex: 1, selectedIndex: 0, timeSpentSec: 18, timedOut: false },
        { questionIndex: 2, selectedIndex: 0, timeSpentSec: 18, timedOut: false },
        { questionIndex: 3, selectedIndex: 0, timeSpentSec: 18, timedOut: false }
      ]
    });
    assert.equal(slowRes.body.leaderboard.length, 1);
    const slowPoints = slowRes.body.leaderboard[0].points;
    assert.equal(slowRes.body.leaderboard[0].score, 2);

    // Faster streak run: 2 correct in a row (Q1, Q2) -> higher points replaces tg:777001 entry without duplicating
    const fastRes = await postLeaderboard({
      quizId: sampleQuiz.id,
      name: 'Илья Обновлённый',
      initData: tgInit,
      answers: [
        { questionIndex: 0, selectedIndex: 0, timeSpentSec: 2, timedOut: false },
        { questionIndex: 1, selectedIndex: 1, timeSpentSec: 2, timedOut: false },
        { questionIndex: 2, selectedIndex: 1, timeSpentSec: 5, timedOut: false },
        { questionIndex: 3, selectedIndex: 0, timeSpentSec: 5, timedOut: false }
      ]
    });
    assert.equal(fastRes.body.leaderboard.length, 1);
    assert.equal(fastRes.body.leaderboard[0].telegramId, '777001');
    assert.equal(fastRes.body.leaderboard[0].name, 'Илья Обновлённый');
    assert.ok(fastRes.body.leaderboard[0].points > slowPoints);
  });

  test('ignores spoofed points when answers array is omitted', async () => {
    await setData('quizzes', [sampleQuiz]);
    const res = await postLeaderboard({
      quizId: sampleQuiz.id,
      name: 'Хакер',
      score: 99,
      points: 999999
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.leaderboard[0].score, 4); // clamped to quiz.questions.length
    assert.equal(res.body.leaderboard[0].points, undefined);
  });
});
