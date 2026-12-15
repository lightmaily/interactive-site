import { test, describe, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import leaderboardHandler from '../api/leaderboard.js';
import {
  getData,
  setData,
  getStorageStatus,
  verifyAdminPasscode
} from '../api/_storage.js';

const TMP_DIR = path.join('/tmp', 'cozy-interactive-store');
const ENV_KEYS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'ADMIN_PASSCODE',
  'ADMIN_PASSWORD'
];

const originalEnv = {};
for (const key of ENV_KEYS) originalEnv[key] = process.env[key];

function isolate() {
  for (const key of ENV_KEYS) delete process.env[key];
  const store = global.__COZY_STORE__;
  if (store) {
    for (const k of Object.keys(store)) delete store[k];
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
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

async function call(method, { query, body } = {}) {
  const res = createMockRes();
  await leaderboardHandler({ method, query, body }, res);
  return res;
}

const post = (body) => call('POST', { body });

beforeEach(isolate);
afterEach(isolate);
after(() => {
  isolate();
  restoreEnv();
});

describe('api/leaderboard.js GET', () => {
  test('empty leaderboard by quizId and full map', async () => {
    const one = await call('GET', { query: { quizId: 'q1' } });
    assert.equal(one.statusCode, 200);
    assert.deepEqual(one.body, { leaderboard: [] });
    assert.equal(one.headers['Cache-Control'], 'no-store');

    const all = await call('GET', { query: {} });
    assert.equal(all.statusCode, 200);
    assert.deepEqual(all.body, { leaderboards: {} });
  });

  test('populated leaderboard is sorted', async () => {
    await post({ quizId: 'q1', name: 'A', score: 3 });
    await post({ quizId: 'q1', name: 'B', score: 8 });
    await post({ quizId: 'q2', name: 'C', score: 5 });

    const one = await call('GET', { query: { quizId: 'q1' } });
    assert.deepEqual(one.body.leaderboard.map(e => e.name), ['B', 'A']);

    const all = await call('GET', {});
    assert.deepEqual(Object.keys(all.body.leaderboards).sort(), ['q1', 'q2']);
    assert.deepEqual(all.body.leaderboards.q1.map(e => e.name), ['B', 'A']);
  });
});

describe('api/leaderboard.js POST sorting', () => {
  test('score then durationSec tie-break, timed ahead of untimed', async () => {
    await post({ quizId: 'q', name: 'Slow', score: 5, durationSec: 30 });
    await post({ quizId: 'q', name: 'NoTime', score: 5 });
    await post({ quizId: 'q', name: 'Fast', score: 5, durationSec: 10 });
    const res = await post({ quizId: 'q', name: 'Top', score: 9, durationSec: 99 });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.leaderboard.map(e => e.name), ['Top', 'Fast', 'Slow', 'NoTime']);
  });
});

describe('api/leaderboard.js reruns', () => {
  test('higher score replaces', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 3 });
    const res = await post({ quizId: 'q', name: 'Аня', score: 7 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].score, 7);
  });

  test('equal score with faster time replaces', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 5, durationSec: 20 });
    const res = await post({ quizId: 'q', name: 'Аня', score: 5, durationSec: 12 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].durationSec, 12);
    assert.equal(res.body.leaderboard[0].mode, 'speed');
  });

  test('equal score with time replaces entry without time', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 5 });
    const res = await post({ quizId: 'q', name: 'Аня', score: 5, durationSec: 15 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].durationSec, 15);
  });

  test('lower score preserves best', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 8, durationSec: 10 });
    const res = await post({ quizId: 'q', name: 'Аня', score: 2, durationSec: 5 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].score, 8);
    assert.equal(res.body.leaderboard[0].durationSec, 10);
  });

  test('equal score with slower or equal time preserves best', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 6, durationSec: 10 });
    await post({ quizId: 'q', name: 'Аня', score: 6, durationSec: 25 });
    const res = await post({ quizId: 'q', name: 'Аня', score: 6, durationSec: 10 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].durationSec, 10);
  });

  test('player names match case-insensitively without duplicates', async () => {
    await post({ quizId: 'q', name: 'Аня', score: 2 });
    await post({ quizId: 'q', name: 'аня', score: 4 });
    const res = await post({ quizId: 'q', name: 'АНЯ', score: 6 });
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].score, 6);
  });
});

describe('api/leaderboard.js validation', () => {
  test('missing or blank quizId returns 400', async () => {
    assert.equal((await post({ name: 'A', score: 1 })).statusCode, 400);
    assert.equal((await post({ quizId: '   ', score: 1 })).statusCode, 400);
  });

  test('malformed JSON body returns 400', async () => {
    const res = await post('{not json');
    assert.equal(res.statusCode, 400);
  });

  test('unsupported method returns 405', async () => {
    const res = await call('PUT', { body: {} });
    assert.equal(res.statusCode, 405);
  });
});

describe('api/leaderboard.js admin DELETE', () => {
  test('401 without valid passcode, board untouched', async () => {
    process.env.ADMIN_PASSCODE = 'secret';
    await post({ quizId: 'q', name: 'A', score: 3 });

    assert.equal((await call('DELETE', { body: { quizId: 'q' } })).statusCode, 401);
    assert.equal((await call('DELETE', { body: { quizId: 'q', passcode: 'wrong' } })).statusCode, 401);

    const res = await call('GET', { query: { quizId: 'q' } });
    assert.equal(res.body.leaderboard.length, 1);
  });

  test('200 with valid passcode clears leaderboard', async () => {
    process.env.ADMIN_PASSCODE = 'secret';
    await post({ quizId: 'q', name: 'A', score: 3 });

    const del = await call('DELETE', { body: { quizId: 'q', passcode: 'secret' } });
    assert.equal(del.statusCode, 200);
    assert.deepEqual(del.body, { ok: true, leaderboard: [] });

    const res = await call('GET', { query: { quizId: 'q' } });
    assert.deepEqual(res.body, { leaderboard: [] });
  });
});

describe('api/_storage.js local fallback', () => {
  test('getStorageStatus reports non-persistent driver', () => {
    const status = getStorageStatus();
    assert.equal(status.persistent, false);
    assert.match(status.driver, /Memory|tmp/i);
  });

  test('getData returns default when absent', async () => {
    assert.deepEqual(await getData('things', { a: 1 }), { a: 1 });
  });

  test('setData/getData round-trip and /tmp recovery', async () => {
    const result = await setData('things', { x: [1, 2] });
    assert.deepEqual(result, { persistent: false, driver: 'tmp-memory' });
    assert.deepEqual(await getData('things', null), { x: [1, 2] });

    // Drop the in-memory copy; data must be recovered from the /tmp file.
    for (const k of Object.keys(global.__COZY_STORE__)) delete global.__COZY_STORE__[k];
    assert.deepEqual(await getData('things', null), { x: [1, 2] });
  });
});

describe('api/_storage.js verifyAdminPasscode', () => {
  test('exact match with ADMIN_PASSCODE', () => {
    process.env.ADMIN_PASSCODE = 'secret';
    assert.equal(verifyAdminPasscode('secret'), true);
  });

  test('falls back to ADMIN_PASSWORD', () => {
    process.env.ADMIN_PASSWORD = 'pw';
    assert.equal(verifyAdminPasscode('pw'), true);
  });

  test('strips outer quotes on env and input', () => {
    process.env.ADMIN_PASSCODE = '"secret"';
    assert.equal(verifyAdminPasscode('secret'), true);
    assert.equal(verifyAdminPasscode("'secret'"), true);
    process.env.ADMIN_PASSCODE = "'abc'";
    assert.equal(verifyAdminPasscode('"abc"'), true);
  });

  test('rejects wrong or empty passcode', () => {
    process.env.ADMIN_PASSCODE = 'secret';
    assert.equal(verifyAdminPasscode('nope'), false);
    assert.equal(verifyAdminPasscode(''), false);
    assert.equal(verifyAdminPasscode(undefined), false);
  });

  test('rejects when env var missing', () => {
    assert.equal(verifyAdminPasscode('secret'), false);
    assert.equal(verifyAdminPasscode(''), false);
  });
});
