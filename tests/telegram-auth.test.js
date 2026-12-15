import { test, describe, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import telegramAuthHandler, {
  formatTelegramDisplayName,
  verifyTelegramInitData
} from '../api/telegram-auth.js';
import leaderboardHandler from '../api/leaderboard.js';
import {
  getData,
  setData,
  getLeaderboardFieldKey
} from '../api/_storage.js';

const TMP_DIR = path.join('/tmp', `cozy-interactive-store-tg-test-${process.pid}`);
const TEST_BOT_TOKEN = '123456789:TEST_BOT_TOKEN_SECRET_VALUE';
const ENV_KEYS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_BOT_USERNAME',
  'COZY_TMP_DIR'
];

const originalEnv = {};
for (const key of ENV_KEYS) originalEnv[key] = process.env[key];
const originalFetch = global.fetch;

function isolate() {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.COZY_TMP_DIR = TMP_DIR;
  global.fetch = originalFetch;
  const store = global.__COZY_STORE__;
  if (store) {
    for (const k of Object.keys(store)) delete store[k];
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

function restoreAll() {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
}

function buildSignedInitData({
  user = { id: 100500, first_name: 'Аня', last_name: 'Зимина', username: 'anya_z' },
  authDate = Math.floor(Date.now() / 1000),
  botToken = TEST_BOT_TOKEN,
  extra = {}
} = {}) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  if (user !== undefined) {
    params.set('user', typeof user === 'string' ? user : JSON.stringify(user));
  }
  for (const [k, v] of Object.entries(extra)) {
    params.set(k, String(v));
  }

  const pairs = [];
  for (const [k, v] of params.entries()) {
    pairs.push([k, v]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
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

async function callHandler(handler, method, { query, body } = {}) {
  const res = createMockRes();
  await handler({ method, query, body }, res);
  return res;
}

beforeEach(isolate);
afterEach(isolate);
after(() => {
  isolate();
  restoreAll();
});

describe('formatTelegramDisplayName', () => {
  test('combines first_name and last_name and truncates to 24 chars', () => {
    assert.equal(
      formatTelegramDisplayName({ first_name: 'Аня', last_name: 'Зимина', username: 'anya' }),
      'Аня Зимина'
    );
    const longName = formatTelegramDisplayName({
      first_name: 'Александра',
      last_name: 'Константинопольская'
    });
    assert.equal(longName.length, 24);
    assert.equal(longName, 'Александра Константинопо');
  });

  test('falls back to @username then Гость', () => {
    assert.equal(formatTelegramDisplayName({ username: 'cozy_user' }), '@cozy_user');
    assert.equal(formatTelegramDisplayName({ username: '@already_at' }), '@already_at');
    assert.equal(formatTelegramDisplayName({}), 'Гость');
    assert.equal(formatTelegramDisplayName(null), 'Гость');
  });
});

describe('verifyTelegramInitData & POST /api/telegram-auth', () => {
  test('verifies valid initData and returns normalized user without secrets', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const initData = buildSignedInitData({
      user: { id: 777123, first_name: 'Иван', last_name: 'Снежный', username: 'ivan_snow' }
    });

    const res = await callHandler(telegramAuthHandler, 'POST', { body: { initData } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.deepEqual(res.body, {
      ok: true,
      botUsername: null,
      user: {
        telegramId: '777123',
        telegramUsername: 'ivan_snow',
        displayName: 'Иван Снежный'
      }
    });
    const serialized = JSON.stringify(res.body);
    assert.ok(!serialized.includes(TEST_BOT_TOKEN));
    assert.ok(!serialized.includes(initData));
  });

  test('falls back to @username and Гость via HTTP endpoint', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;

    const r1 = await callHandler(telegramAuthHandler, 'POST', {
      body: { initData: buildSignedInitData({ user: { id: 11, username: 'winter_fox' } }) }
    });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.user.displayName, '@winter_fox');

    const r2 = await callHandler(telegramAuthHandler, 'POST', {
      body: { initData: buildSignedInitData({ user: { id: 12 } }) }
    });
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.body.user.displayName, 'Гость');
  });

  test('rejects tampered hash, tampered user payload, and missing hash', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const valid = buildSignedInitData();

    const badHashParams = new URLSearchParams(valid);
    const origHash = badHashParams.get('hash');
    badHashParams.set('hash', (origHash[0] === 'a' ? 'b' : 'a') + origHash.slice(1));
    assert.equal(
      (await callHandler(telegramAuthHandler, 'POST', { body: { initData: badHashParams.toString() } })).statusCode,
      401
    );

    const tamperedUserParams = new URLSearchParams(valid);
    tamperedUserParams.set('user', JSON.stringify({ id: 999999, first_name: 'Hacker' }));
    assert.equal(
      (await callHandler(telegramAuthHandler, 'POST', { body: { initData: tamperedUserParams.toString() } })).statusCode,
      401
    );

    const noHashParams = new URLSearchParams(valid);
    noHashParams.delete('hash');
    assert.equal(
      (await callHandler(telegramAuthHandler, 'POST', { body: { initData: noHashParams.toString() } })).statusCode,
      401
    );
  });

  test('rejects expired auth_date (> 86400s) and far-future auth_date', () => {
    const nowSec = 1_750_000_000;
    const expiredInitData = buildSignedInitData({ authDate: nowSec - 86401 });
    const expiredRes = verifyTelegramInitData(expiredInitData, { botToken: TEST_BOT_TOKEN, nowSec });
    assert.equal(expiredRes.ok, false);
    assert.equal(expiredRes.code, 'AUTH_DATE_EXPIRED');

    const futureInitData = buildSignedInitData({ authDate: nowSec + 120 });
    const futureRes = verifyTelegramInitData(futureInitData, { botToken: TEST_BOT_TOKEN, nowSec });
    assert.equal(futureRes.ok, false);
    assert.equal(futureRes.code, 'AUTH_DATE_FUTURE');

    const freshInitData = buildSignedInitData({ authDate: nowSec - 86400 });
    const freshRes = verifyTelegramInitData(freshInitData, { botToken: TEST_BOT_TOKEN, nowSec });
    assert.equal(freshRes.ok, true);
  });

  test('returns 503 when TELEGRAM_BOT_TOKEN is unset', async () => {
    const initData = buildSignedInitData();
    const res = await callHandler(telegramAuthHandler, 'POST', { body: { initData } });
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.ok, false);
  });

  test('rejects non-POST (405), missing initData (400), and malformed JSON (400)', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    assert.equal((await callHandler(telegramAuthHandler, 'GET')).statusCode, 405);
    assert.equal((await callHandler(telegramAuthHandler, 'POST', { body: {} })).statusCode, 400);
    assert.equal((await callHandler(telegramAuthHandler, 'POST', { body: '{bad json' })).statusCode, 400);
  });
});

describe('POST /api/leaderboard with Telegram tg:<id> identity', () => {
  test('creates verified Telegram entry with additive fields and supports rerun score/time updates', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const initData = buildSignedInitData({
      user: { id: 4242, first_name: 'Маша', username: 'masha_tg' }
    });

    const r1 = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-tg', score: 6, total: 10, mode: 'speed', durationSec: 25, initData }
    });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.leaderboard.length, 1);
    assert.equal(r1.body.leaderboard[0].name, 'Маша');
    assert.equal(r1.body.leaderboard[0].telegramId, '4242');
    assert.equal(r1.body.leaderboard[0].telegramUsername, 'masha_tg');
    assert.equal(r1.body.leaderboard[0].source, 'telegram');

    // Equal score + faster durationSec updates duration without duplicating
    const r2 = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-tg', name: 'Маша', score: 6, total: 10, mode: 'speed', durationSec: 14.5, initData }
    });
    assert.equal(r2.body.leaderboard.length, 1);
    assert.equal(r2.body.leaderboard[0].durationSec, 14.5);

    // Higher score updates score without duplicating
    const r3 = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-tg', name: 'Маша', score: 9, total: 10, mode: 'speed', durationSec: 18, initData }
    });
    assert.equal(r3.body.leaderboard.length, 1);
    assert.equal(r3.body.leaderboard[0].score, 9);
    assert.equal(r3.body.leaderboard[0].durationSec, 18);
  });

  test('renaming on lower-score rerun updates display name while preserving best score/duration and no duplicates', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const initData1 = buildSignedInitData({
      user: { id: 5555, first_name: 'Старое Имя', username: 'old_handle' }
    });
    await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-rename', name: 'Старое Имя', score: 9, total: 10, mode: 'speed', durationSec: 12.3, initData: initData1 }
    });

    const initData2 = buildSignedInitData({
      user: { id: 5555, first_name: 'Новое Имя', username: 'new_handle' }
    });
    const res = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-rename', name: 'Кастомное Имя', score: 3, total: 10, mode: 'speed', durationSec: 40, initData: initData2 }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.leaderboard.length, 1);
    const entry = res.body.leaderboard[0];
    assert.equal(entry.telegramId, '5555');
    assert.equal(entry.name, 'Кастомное Имя');
    assert.equal(entry.telegramUsername, 'new_handle');
    assert.equal(entry.score, 9);
    assert.equal(entry.durationSec, 12.3);
    assert.equal(entry.source, 'telegram');
  });

  test('ignores raw spoofed telegramId/source without valid initData', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const res = await callHandler(leaderboardHandler, 'POST', {
      body: {
        quizId: 'q-spoof',
        name: 'Гость',
        score: 7,
        total: 10,
        telegramId: '9999',
        source: 'telegram'
      }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.leaderboard.length, 1);
    assert.equal(res.body.leaderboard[0].telegramId, undefined);
    assert.equal(res.body.leaderboard[0].source, undefined);
  });

  test('legacy web entries coexist with tg:<id> entries and web guest cannot overwrite Telegram entry with same name', async () => {
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    const initData = buildSignedInitData({
      user: { id: 8888, first_name: 'Аня', username: 'anya_tg' }
    });

    // Verified Telegram player "Аня" scores 8
    await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-mix', name: 'Аня', score: 8, total: 10, initData }
    });

    // Regular web guest also named "Аня" scores 10 — must NOT overwrite tg:8888
    const rWeb = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-mix', name: 'Аня', score: 10, total: 10 }
    });

    assert.equal(rWeb.statusCode, 200);
    assert.equal(rWeb.body.leaderboard.length, 2);
    assert.equal(rWeb.body.leaderboard[0].name, 'Аня');
    assert.equal(rWeb.body.leaderboard[0].score, 10);
    assert.equal(rWeb.body.leaderboard[0].telegramId, undefined);
    assert.equal(rWeb.body.leaderboard[1].name, 'Аня');
    assert.equal(rWeb.body.leaderboard[1].score, 8);
    assert.equal(rWeb.body.leaderboard[1].telegramId, '8888');

    // Legacy web guest rerun still updates only the web entry
    const rWebRerun = await callHandler(leaderboardHandler, 'POST', {
      body: { quizId: 'q-mix', name: 'аня', score: 10, total: 10, mode: 'speed', durationSec: 11 }
    });
    assert.equal(rWebRerun.body.leaderboard.length, 2);
    assert.equal(rWebRerun.body.leaderboard[0].durationSec, 11);
    assert.equal(rWebRerun.body.leaderboard[0].telegramId, undefined);
  });
});

describe('api/_storage.js Redis Hash keying for tg:<id> and legacy web entries', () => {
  test('getLeaderboardFieldKey keys Telegram entries by tg:<id> and web entries by lowercase name', () => {
    assert.equal(getLeaderboardFieldKey({ name: 'Аня', telegramId: '12345' }, 0), 'tg:12345');
    assert.equal(getLeaderboardFieldKey({ name: 'Аня' }, 0), 'аня');
    assert.equal(getLeaderboardFieldKey({}, 3), 'player_3');
  });

  test('writeLeaderboardsToRedis and readLeaderboardsFromRedis round-trip tg:<id> and legacy entries via mocked fetch', async () => {
    process.env.KV_REST_API_URL = 'https://mock-redis.local';
    process.env.KV_REST_API_TOKEN = 'mock-token';

    const hashes = new Map();
    const commands = [];

    global.fetch = async (_url, opts) => {
      const args = JSON.parse(opts.body);
      commands.push(args);
      const [cmd, ...rest] = args;

      if (cmd === 'DEL') {
        hashes.delete(rest[0]);
        return { ok: true, json: async () => ({ result: 1 }) };
      }
      if (cmd === 'HSET') {
        const [key, ...kv] = rest;
        const map = hashes.get(key) || {};
        for (let i = 0; i < kv.length; i += 2) {
          map[kv[i]] = kv[i + 1];
        }
        hashes.set(key, map);
        return { ok: true, json: async () => ({ result: kv.length / 2 }) };
      }
      if (cmd === 'KEYS') {
        const prefix = rest[0].replace(/\*$/, '');
        const matched = [...hashes.keys()].filter(k => k.startsWith(prefix));
        return { ok: true, json: async () => ({ result: matched }) };
      }
      if (cmd === 'HGETALL') {
        const map = hashes.get(rest[0]) || {};
        const flat = [];
        for (const [k, v] of Object.entries(map)) {
          flat.push(k, v);
        }
        return { ok: true, json: async () => ({ result: flat }) };
      }
      return { ok: false, json: async () => ({}) };
    };

    const payload = {
      'quiz-1': [
        { name: 'Аня', score: 9, total: 10, mode: 'speed', durationSec: 15, telegramId: '1001', telegramUsername: 'anya', source: 'telegram' },
        { name: 'Борис', score: 7, total: 10, mode: 'relaxed', durationSec: null }
      ]
    };

    const writeRes = await setData('leaderboards', payload);
    assert.deepEqual(writeRes, { persistent: true, driver: 'redis-kv' });

    const hsetCmd = commands.find(c => c[0] === 'HSET');
    assert.ok(hsetCmd);
    assert.equal(hsetCmd[1], 'interactive_site:lb:v2:quiz-1');
    assert.equal(hsetCmd[2], 'tg:1001');
    assert.equal(hsetCmd[4], 'борис');

    // Clear in-memory cache to force Redis read
    for (const k of Object.keys(global.__COZY_STORE__)) delete global.__COZY_STORE__[k];

    const readBack = await getData('leaderboards', {});
    assert.equal(readBack['quiz-1'].length, 2);

    const tgEntry = readBack['quiz-1'].find(e => e.telegramId === '1001');
    const webEntry = readBack['quiz-1'].find(e => !e.telegramId);
    assert.ok(tgEntry);
    assert.equal(tgEntry.name, 'Аня');
    assert.equal(tgEntry.telegramUsername, 'anya');
    assert.equal(tgEntry.source, 'telegram');
    assert.equal(tgEntry.score, 9);
    assert.equal(tgEntry.durationSec, 15);

    assert.ok(webEntry);
    assert.equal(webEntry.name, 'Борис');
    assert.equal(webEntry.score, 7);
  });
});
