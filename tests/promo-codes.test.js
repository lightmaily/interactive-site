import { test, describe, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import invitesHandler, {
  normalizeTelegramBinding,
  normalizeMaxUses,
  normalizeInviteRecord
} from '../api/invites.js';
import quizzesHandler from '../api/quizzes.js';
import { getData, setData } from '../api/_storage.js';

const TMP_DIR = path.join('/tmp', `cozy-interactive-store-promo-test-${process.pid}`);
const TEST_BOT_TOKEN = '987654321:PROMO_TEST_BOT_TOKEN_SECRET';
const ADMIN_PASS = 'test-admin-pass-2026';

const ENV_KEYS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'ADMIN_PASSCODE',
  'ADMIN_PASSWORD',
  'TELEGRAM_BOT_TOKEN',
  'COZY_TMP_DIR'
];

const originalEnv = {};
for (const key of ENV_KEYS) originalEnv[key] = process.env[key];

function isolate() {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.COZY_TMP_DIR = TMP_DIR;
  process.env.ADMIN_PASSCODE = ADMIN_PASS;
  process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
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

async function callInvites(method, { query, body } = {}) {
  const res = createMockRes();
  await invitesHandler({ method, query, body }, res);
  return res;
}

async function callQuizzes(method, { query, body } = {}) {
  const res = createMockRes();
  await quizzesHandler({ method, query, body }, res);
  return res;
}

function buildSignedInitData({
  user = { id: 100500, first_name: 'Аня', username: 'anya_tg' },
  authDate = Math.floor(Date.now() / 1000),
  botToken = TEST_BOT_TOKEN
} = {}) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('user', JSON.stringify(user));

  const pairs = [];
  for (const [k, v] of params.entries()) pairs.push([k, v]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

function sampleQuizPayload(title = 'Тестовый квиз') {
  return {
    title,
    badge: '🍂 Осенний вечер',
    author: 'Аня',
    description: 'Уютный тестовый интерактив',
    questions: [
      { q: 'Вопрос 1', options: ['Да', 'Нет'], correct: 0 },
      { q: 'Вопрос 2', options: ['Один', 'Два', 'Три'], correct: 1 },
      { q: 'Вопрос 3', options: ['Чай', 'Какао'], correct: 1 }
    ]
  };
}

beforeEach(isolate);
afterEach(isolate);
after(() => {
  isolate();
  restoreEnv();
});

describe('Promo code helpers', () => {
  test('normalizeTelegramBinding accepts numeric IDs and tg:<id> and rejects invalid values', () => {
    assert.deepEqual(normalizeTelegramBinding(''), { ok: true, value: null });
    assert.deepEqual(normalizeTelegramBinding(null), { ok: true, value: null });
    assert.deepEqual(normalizeTelegramBinding(100500), { ok: true, value: 'tg:100500' });
    assert.deepEqual(normalizeTelegramBinding('100500'), { ok: true, value: 'tg:100500' });
    assert.deepEqual(normalizeTelegramBinding('tg:100500'), { ok: true, value: 'tg:100500' });
    assert.deepEqual(normalizeTelegramBinding('TG:987654321'), { ok: true, value: 'tg:987654321' });

    assert.equal(normalizeTelegramBinding('@anya').ok, false);
    assert.equal(normalizeTelegramBinding('0').ok, false);
    assert.equal(normalizeTelegramBinding('-42').ok, false);
    assert.equal(normalizeTelegramBinding('tg:abc').ok, false);
  });

  test('normalizeMaxUses validates positive integers', () => {
    assert.deepEqual(normalizeMaxUses(undefined), { ok: true, value: 1 });
    assert.deepEqual(normalizeMaxUses('5'), { ok: true, value: 5 });
    assert.deepEqual(normalizeMaxUses(1000), { ok: true, value: 1000 });

    assert.equal(normalizeMaxUses(0).ok, false);
    assert.equal(normalizeMaxUses(-3).ok, false);
    assert.equal(normalizeMaxUses(2.5).ok, false);
    assert.equal(normalizeMaxUses(1001).ok, false);
    assert.equal(normalizeMaxUses(true).ok, false);
  });

  test('normalizeInviteRecord stays backward-compatible with legacy 1-use records', () => {
    const legacy = {
      code: 'COZY-OLD1-OLD2',
      note: 'Legacy',
      status: 'completed',
      revoked: false,
      quizId: 'quiz-1',
      quizTitle: 'Старый квиз',
      ownerTokenHash: 'abc123'
    };
    const norm = normalizeInviteRecord(legacy);
    assert.equal(norm.maxUses, 1);
    assert.equal(norm.usedCount, 1);
    assert.equal(norm.remainingUses, 0);
    assert.equal(norm.boundTelegramId, null);
    assert.equal(norm.claims.length, 1);
    assert.equal(norm.claims[0].quizId, 'quiz-1');
  });
});

describe('Usage-limited promo codes & race safety', () => {
  test('enforces maxUses sequentially and tracks usedCount/remainingUses cleanly', async () => {
    const createRes = await callInvites('POST', {
      body: { action: 'create', passcode: ADMIN_PASS, note: 'Для 2 друзей', maxUses: 2 }
    });
    assert.equal(createRes.statusCode, 200);
    const code = createRes.body.code;
    assert.equal(createRes.body.invite.maxUses, 2);
    assert.equal(createRes.body.invite.usedCount, 0);
    assert.equal(createRes.body.invite.remainingUses, 2);
    assert.equal('ownerTokenHash' in createRes.body.invite, false);

    const r1 = await callInvites('POST', { body: { action: 'redeem', code, username: 'Игрок 1' } });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.usedCount, 1);
    assert.equal(r1.body.remainingUses, 1);
    assert.ok(r1.body.ownerToken);

    const r2 = await callInvites('POST', { body: { action: 'redeem', code, username: 'Игрок 2' } });
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.body.usedCount, 2);
    assert.equal(r2.body.remainingUses, 0);
    assert.notEqual(r2.body.ownerToken, r1.body.ownerToken);

    const r3 = await callInvites('POST', { body: { action: 'redeem', code, username: 'Игрок 3' } });
    assert.equal(r3.statusCode, 403);
    assert.equal(r3.body.code, 'PROMO_EXHAUSTED');
    assert.equal(r3.body.remainingUses, 0);

    // Each redeemed claim can create and edit its own quiz independently
    const q1 = await callQuizzes('POST', {
      body: { inviteCode: code, ownerToken: r1.body.ownerToken, quiz: sampleQuizPayload('Квиз 1') }
    });
    assert.equal(q1.statusCode, 200);

    const q2 = await callQuizzes('POST', {
      body: { inviteCode: code, ownerToken: r2.body.ownerToken, quiz: sampleQuizPayload('Квиз 2') }
    });
    assert.equal(q2.statusCode, 200);

    // Reusing the first claim to create a second quiz is rejected
    const q1Again = await callQuizzes('POST', {
      body: { inviteCode: code, ownerToken: r1.body.ownerToken, quiz: sampleQuizPayload('Квиз 1 дубль') }
    });
    assert.equal(q1Again.statusCode, 403);

    // Admin GET returns enriched usage without exposing ownerTokenHash
    const listRes = await callInvites('GET', { query: { passcode: ADMIN_PASS } });
    assert.equal(listRes.statusCode, 200);
    const inv = listRes.body.invites.find(i => i.code === code);
    assert.equal(inv.usedCount, 2);
    assert.equal(inv.remainingUses, 0);
    assert.equal(inv.status, 'completed');
    assert.equal(inv.claims.length, 2);
    assert.equal('ownerTokenHash' in inv, false);
    assert.equal('ownerTokenHash' in inv.claims[0], false);
  });

  test('concurrent redemptions cannot exceed maxUses', async () => {
    const createRes = await callInvites('POST', {
      body: { action: 'create', passcode: ADMIN_PASS, note: 'Гонка', maxUses: 3 }
    });
    const code = createRes.body.code;

    const attempts = Array.from({ length: 8 }, (_, idx) =>
      callInvites('POST', {
        body: { action: 'redeem', code, username: `User-${idx + 1}` }
      })
    );
    const results = await Promise.all(attempts);

    const succeeded = results.filter(r => r.statusCode === 200);
    const exhausted = results.filter(r => r.statusCode === 403 && r.body?.code === 'PROMO_EXHAUSTED');

    assert.equal(succeeded.length, 3, 'exactly maxUses claims should succeed');
    assert.equal(exhausted.length, 5, 'remaining concurrent claims must be rejected');

    const stored = await getData('invites', []);
    const inv = stored.find(i => i.code === code);
    assert.equal(inv.usedCount, 3);
    assert.equal(inv.remainingUses, 0);
    assert.equal(inv.claims.length, 3);
  });
});

describe('Telegram-user-bound promo codes', () => {
  test('enforces tg:<id> binding on redeem, verify, and quiz creation/editing', async () => {
    const createRes = await callInvites('POST', {
      body: {
        action: 'create',
        passcode: ADMIN_PASS,
        note: 'Личный код для Ани',
        maxUses: 2,
        boundTelegramId: '100500'
      }
    });
    assert.equal(createRes.statusCode, 200);
    const code = createRes.body.code;
    assert.equal(createRes.body.invite.boundTelegramId, 'tg:100500');

    // 1. Non-Telegram web attempt -> 403 TELEGRAM_REQUIRED
    const webAttempt = await callInvites('POST', {
      body: { action: 'redeem', code, username: 'Веб-гость' }
    });
    assert.equal(webAttempt.statusCode, 403);
    assert.equal(webAttempt.body.code, 'TELEGRAM_REQUIRED');

    // 2. Tampered initData -> 401
    const badInitData = buildSignedInitData({ user: { id: 100500, first_name: 'Аня' } }) + 'tamper';
    const tamperedAttempt = await callInvites('POST', {
      body: { action: 'redeem', code, initData: badInitData }
    });
    assert.equal(tamperedAttempt.statusCode, 401);

    // 3. Wrong Telegram user -> 403 TELEGRAM_USER_MISMATCH
    const otherUserInitData = buildSignedInitData({ user: { id: 999999, first_name: 'Чужой' } });
    const wrongUserAttempt = await callInvites('POST', {
      body: { action: 'redeem', code, initData: otherUserInitData }
    });
    assert.equal(wrongUserAttempt.statusCode, 403);
    assert.equal(wrongUserAttempt.body.code, 'TELEGRAM_USER_MISMATCH');

    // Ensure failed attempts did not consume any uses
    const storedAfterFails = await getData('invites', []);
    assert.equal(storedAfterFails.find(i => i.code === code).usedCount, 0);

    // 4. Correct Telegram user -> 200 OK
    const ownerInitData = buildSignedInitData({ user: { id: 100500, first_name: 'Аня', username: 'anya_tg' } });
    const okRedeem = await callInvites('POST', {
      body: { action: 'redeem', code, initData: ownerInitData }
    });
    assert.equal(okRedeem.statusCode, 200);
    assert.equal(okRedeem.body.usedCount, 1);
    assert.equal(okRedeem.body.remainingUses, 1);
    assert.equal(okRedeem.body.boundTelegramId, 'tg:100500');
    const ownerToken = okRedeem.body.ownerToken;

    // 5. Verify fails without initData or with wrong user, succeeds with bound user
    const verifyNoTg = await callInvites('POST', {
      body: { action: 'verify', code, ownerToken }
    });
    assert.equal(verifyNoTg.body.valid, false);
    assert.equal(verifyNoTg.body.reason, 'telegram_required');

    const verifyWrongTg = await callInvites('POST', {
      body: { action: 'verify', code, ownerToken, initData: otherUserInitData }
    });
    assert.equal(verifyWrongTg.body.valid, false);
    assert.equal(verifyWrongTg.body.reason, 'telegram_user_mismatch');

    const verifyOk = await callInvites('POST', {
      body: { action: 'verify', code, ownerToken, initData: ownerInitData }
    });
    assert.equal(verifyOk.body.valid, true);
    assert.equal(verifyOk.body.boundTelegramId, 'tg:100500');

    // 6. Creating quiz with bound promo code requires matching Telegram initData
    const createQuizWrongUser = await callQuizzes('POST', {
      body: {
        inviteCode: code,
        ownerToken,
        initData: otherUserInitData,
        quiz: sampleQuizPayload('Чужой квиз')
      }
    });
    assert.equal(createQuizWrongUser.statusCode, 403);

    const createQuizOk = await callQuizzes('POST', {
      body: {
        inviteCode: code,
        ownerToken,
        initData: ownerInitData,
        quiz: sampleQuizPayload('Анин квиз')
      }
    });
    assert.equal(createQuizOk.statusCode, 200);
    const quizId = createQuizOk.body.quiz.id;

    // 7. Editing quiz also enforces Telegram binding
    const editWrongUser = await callQuizzes('PUT', {
      body: {
        ownerToken,
        initData: otherUserInitData,
        quiz: { id: quizId, ...sampleQuizPayload('Подмена') }
      }
    });
    assert.equal(editWrongUser.statusCode, 403);

    const editOk = await callQuizzes('PUT', {
      body: {
        ownerToken,
        initData: ownerInitData,
        quiz: { id: quizId, ...sampleQuizPayload('Анин квиз обновлён') }
      }
    });
    assert.equal(editOk.statusCode, 200);
    assert.equal(editOk.body.quiz.title, 'Анин квиз обновлён');
  });

  test('rejects invalid boundTelegramId or maxUses on admin create', async () => {
    const badTg = await callInvites('POST', {
      body: { action: 'create', passcode: ADMIN_PASS, boundTelegramId: '@not_numeric' }
    });
    assert.equal(badTg.statusCode, 400);

    const badUses = await callInvites('POST', {
      body: { action: 'create', passcode: ADMIN_PASS, maxUses: 0 }
    });
    assert.equal(badUses.statusCode, 400);
  });

  test('legacy invite without maxUses/claims still redeems once cleanly', async () => {
    await setData('invites', [
      {
        code: 'COZY-LEG1-LEG2',
        note: 'Legacy code',
        status: 'active',
        revoked: false,
        createdAt: new Date().toISOString(),
        ownerTokenHash: null,
        quizId: null
      }
    ]);

    const r1 = await callInvites('POST', { body: { action: 'redeem', code: 'COZY-LEG1-LEG2', username: 'Гость' } });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.maxUses, 1);
    assert.equal(r1.body.usedCount, 1);
    assert.equal(r1.body.remainingUses, 0);

    const r2 = await callInvites('POST', { body: { action: 'redeem', code: 'COZY-LEG1-LEG2', username: 'Второй' } });
    assert.equal(r2.statusCode, 403);
    assert.equal(r2.body.code, 'PROMO_EXHAUSTED');
  });
});
