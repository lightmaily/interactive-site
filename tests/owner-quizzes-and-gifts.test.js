import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { createSendGiftHandler } from '../api/send-gift.js';
import { createWebhookHandler, parseLinkStartToken } from '../api/telegram-webhook.js';
import { isTelegramAdminUser } from '../api/telegram-auth.js';
import quizzesHandler from '../api/quizzes.js';
import invitesHandler, { hashToken } from '../api/invites.js';

const BOT_TOKEN = '999999:TEST_OWNER_FLOW_BOT_TOKEN';
const WEBHOOK_SECRET = 'test-webhook-secret-xyz';

function buildSignedInitData(userObj, botToken = BOT_TOKEN, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

async function callHandler(handler, { method = 'POST', body = {}, headers = {}, query = {} } = {}) {
  let statusCode = 200;
  let responseBody = null;
  const req = { method, body, headers, query };
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      responseBody = payload;
      return this;
    }
  };
  await handler(req, res);
  return { statusCode, body: responseBody };
}

describe('Gift privacy routing & per-quiz inbox (api/send-gift.js)', () => {
  test('routes user-created Telegram quiz feedback ONLY to quiz author (never to admin) and stores in inbox', async () => {
    const fetchCalls = [];
    const inboxStore = {};
    const quizzes = [
      {
        id: 'quiz-author-1',
        title: 'Квиз Алисы',
        inviteCode: 'COZY-ALIC-1111',
        ownerTokenHash: hashToken('alice-secret-token'),
        authorTelegramId: '777001',
        authorTelegramUsername: 'alice_tg'
      }
    ];

    const handler = createSendGiftHandler({
      fetchImpl: async (url, opts) => {
        fetchCalls.push({ url, body: JSON.parse(opts.body) });
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '1000001',
        RESEND_API_KEY: 're_test_key',
        GIFT_TO_EMAIL: 'admin@example.com'
      },
      getQuizzes: async () => quizzes,
      getInbox: async () => inboxStore,
      saveInbox: async (next) => Object.assign(inboxStore, next)
    });

    const res = await callHandler(handler, {
      body: {
        quizId: 'quiz-author-1',
        senderName: 'Борис',
        quizTitle: 'Квиз Алисы',
        score: '9 из 10',
        rating: 5,
        gift: '🍪 Имбирное печенье',
        message: 'Очень уютно!'
      }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.deliveredTo, 'quiz_author');
    assert.equal(res.body.channels.resend.configured, false);
    assert.equal(res.body.channels.telegram.ok, true);
    assert.equal(res.body.channels.inbox.ok, true);

    // Must ONLY call Telegram sendMessage for author 777001 — never admin 1000001 and never Resend
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].body.chat_id, '777001');
    assert.equal(inboxStore['quiz-author-1'].length, 1);
    assert.equal(inboxStore['quiz-author-1'][0].message, 'Очень уютно!');
  });

  test('saves web-only user quiz feedback to in-app inbox without notifying admin', async () => {
    const fetchCalls = [];
    const inboxStore = {};
    const quizzes = [
      {
        id: 'quiz-web-1',
        title: 'Веб-квиз',
        inviteCode: 'COZY-WEBB-2222',
        ownerTokenHash: hashToken('web-owner-token'),
        authorTelegramId: null
      }
    ];

    const handler = createSendGiftHandler({
      fetchImpl: async (url, opts) => {
        fetchCalls.push({ url, opts });
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '1000001',
        RESEND_API_KEY: 're_test_key',
        GIFT_TO_EMAIL: 'admin@example.com'
      },
      getQuizzes: async () => quizzes,
      getInbox: async () => inboxStore,
      saveInbox: async (next) => Object.assign(inboxStore, next)
    });

    const res = await callHandler(handler, {
      body: {
        quizId: 'quiz-web-1',
        senderName: 'Катя',
        quizTitle: 'Веб-квиз',
        score: '8 из 10',
        rating: 5,
        gift: '☕ Какао',
        message: 'Классный квиз!'
      }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.deliveredTo, 'inbox');
    assert.equal(res.body.channels.inbox.ok, true);
    assert.equal(fetchCalls.length, 0);
    assert.equal(inboxStore['quiz-web-1'].length, 1);

    // Owner can read inbox via ownerToken; stranger is rejected with 403
    const denied = await callHandler(handler, {
      body: { action: 'list_inbox', quizId: 'quiz-web-1', ownerToken: 'wrong-token' }
    });
    assert.equal(denied.statusCode, 403);

    const allowed = await callHandler(handler, {
      body: { action: 'list_inbox', quizId: 'quiz-web-1', ownerToken: 'web-owner-token' }
    });
    assert.equal(allowed.statusCode, 200);
    assert.equal(allowed.body.gifts.length, 1);
    assert.equal(allowed.body.gifts[0].senderName, 'Катя');
    assert.equal(allowed.body.authorTelegramLinked, false);
  });
});

describe('My Quizzes, Telegram owner editing & web-to-Telegram linking', () => {
  let tmpDir;
  let prevEnv;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cozy-owner-test-'));
    prevEnv = {
      COZY_TMP_DIR: process.env.COZY_TMP_DIR,
      ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
      KV_REST_API_URL: process.env.KV_REST_API_URL,
      KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
      UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN
    };
    process.env.COZY_TMP_DIR = tmpDir;
    process.env.ADMIN_PASSCODE = 'admin-secret';
    process.env.TELEGRAM_BOT_TOKEN = BOT_TOKEN;
    process.env.TELEGRAM_BOT_USERNAME = 'cozy_test_bot';
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    global.__COZY_STORE__ = {};
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    global.__COZY_STORE__ = {};
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const sampleQuestions = [
    { q: 'Вопрос 1?', options: ['A', 'B'], correct: 0 },
    { q: 'Вопрос 2?', options: ['A', 'B'], correct: 1 },
    { q: 'Вопрос 3?', options: ['A', 'B'], correct: 0 }
  ];

  test('Telegram owner can list and edit quiz via initData without localStorage ownerToken', async () => {
    const gen = await callHandler(invitesHandler, {
      body: { action: 'create', passcode: 'admin-secret', maxUses: 1 }
    });
    const code = gen.body.code;

    const tgInitData = buildSignedInitData({ id: 555123, first_name: 'Иван', username: 'ivan_cozy' });
    const redeemed = await callHandler(invitesHandler, {
      body: { action: 'redeem', code, initData: tgInitData }
    });
    assert.equal(redeemed.statusCode, 200);
    const ownerToken = redeemed.body.ownerToken;

    const created = await callHandler(quizzesHandler, {
      body: {
        inviteCode: code,
        ownerToken,
        initData: tgInitData,
        quiz: {
          title: 'Квиз Ивана',
          description: 'Описание квиза',
          author: 'Иван',
          questions: sampleQuestions
        }
      }
    });
    assert.equal(created.statusCode, 200);
    const quizId = created.body.quiz.id;
    assert.equal(created.body.quiz.authorTelegramId, '555123');

    // List "my_quizzes" using ONLY Telegram initData (simulating a second device)
    const myRes = await callHandler(quizzesHandler, {
      body: { action: 'my_quizzes', initData: tgInitData, sessions: [] }
    });
    assert.equal(myRes.statusCode, 200);
    assert.equal(myRes.body.quizzes.length, 1);
    assert.equal(myRes.body.quizzes[0].id, quizId);
    assert.equal(myRes.body.quizzes[0].accessSource, 'telegram');

    // Edit quiz using ONLY Telegram initData (no ownerToken!)
    const edited = await callHandler(quizzesHandler, {
      method: 'PUT',
      body: {
        initData: tgInitData,
        quiz: {
          id: quizId,
          title: 'Квиз Ивана (обновлён)',
          description: 'Новое описание',
          author: 'Иван',
          questions: sampleQuestions
        }
      }
    });
    assert.equal(edited.statusCode, 200);
    assert.equal(edited.body.quiz.title, 'Квиз Ивана (обновлён)');

    // Another Telegram user cannot edit Ivan's quiz
    const otherTg = buildSignedInitData({ id: 888999, first_name: 'Чужой' });
    const forbidden = await callHandler(quizzesHandler, {
      method: 'PUT',
      body: {
        initData: otherTg,
        quiz: {
          id: quizId,
          title: 'Взлом',
          description: 'Не должно пройти',
          author: 'Чужой',
          questions: sampleQuestions
        }
      }
    });
    assert.equal(forbidden.statusCode, 403);
  });

  test('Web author can generate Telegram link token and bind quiz via /start link_<token> webhook', async () => {
    const gen = await callHandler(invitesHandler, {
      body: { action: 'create', passcode: 'admin-secret', maxUses: 1 }
    });
    const code = gen.body.code;

    // Web user redeems and creates quiz without Telegram initData
    const redeemed = await callHandler(invitesHandler, {
      body: { action: 'redeem', code, username: 'Веб-автор' }
    });
    const ownerToken = redeemed.body.ownerToken;

    const created = await callHandler(quizzesHandler, {
      body: {
        inviteCode: code,
        ownerToken,
        quiz: {
          title: 'Осенний веб-квиз',
          description: 'Создан на сайте',
          author: 'Веб-автор',
          questions: sampleQuestions
        }
      }
    });
    assert.equal(created.statusCode, 200);
    const quizId = created.body.quiz.id;
    assert.equal(created.body.quiz.authorTelegramId, null);

    // Request link token
    const linkRes = await callHandler(quizzesHandler, {
      body: { action: 'create_telegram_link', quizId, ownerToken }
    });
    assert.equal(linkRes.statusCode, 200);
    assert.equal(linkRes.body.ok, true);
    assert.ok(linkRes.body.deepLink.startsWith('https://t.me/cozy_test_bot?start=link_'));

    const token = linkRes.body.token;
    assert.equal(parseLinkStartToken(`/start link_${token}`), token);

    // Webhook receives /start link_<token> from Telegram user
    const botReplies = [];
    const webhook = createWebhookHandler({
      fetchImpl: async (url, opts) => {
        botReplies.push({ url, body: JSON.parse(opts.body) });
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
        TELEGRAM_BOT_USERNAME: 'cozy_test_bot',
        TELEGRAM_MINI_APP_URL: 'https://cozy.example.com'
      }
    });

    const hookRes = await callHandler(webhook, {
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 424242 },
          from: { id: 424242, first_name: 'Мария', username: 'maria_cozy' },
          text: `/start link_${token}`
        }
      }
    });

    assert.equal(hookRes.statusCode, 200);
    assert.equal(hookRes.body.linked, true);
    assert.equal(hookRes.body.quizId, quizId);
    assert.equal(botReplies.length, 1);
    assert.ok(botReplies[0].body.text.includes('Осенний веб-квиз'));

    // Now my_quizzes via Telegram initData finds the newly linked quiz!
    const mariaInitData = buildSignedInitData({ id: 424242, first_name: 'Мария', username: 'maria_cozy' });
    const myRes = await callHandler(quizzesHandler, {
      body: { action: 'my_quizzes', initData: mariaInitData, sessions: [] }
    });
    assert.equal(myRes.statusCode, 200);
    assert.equal(myRes.body.quizzes.length, 1);
    assert.equal(myRes.body.quizzes[0].id, quizId);
    assert.equal(myRes.body.quizzes[0].authorTelegramId, '424242');
    assert.equal(myRes.body.quizzes[0].authorTelegramUsername, 'maria_cozy');

    // Reusing the same link token fails gracefully (one-time token)
    const reuseRes = await callHandler(webhook, {
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 999999 },
          from: { id: 999999, first_name: 'Другой' },
          text: `/start link_${token}`
        }
      }
    });
    assert.equal(reuseRes.statusCode, 200);
    assert.equal(reuseRes.body.linked, false);
  });

  test('Admin detection by Telegram ID/username and /admin bot command privacy', async () => {
    const env = {
      TELEGRAM_BOT_TOKEN: BOT_TOKEN,
      TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
      TELEGRAM_ADMIN_CHAT_ID: '123456',
      TELEGRAM_GIFT_RECIPIENT_USERNAME: '@im_iakovan',
      TELEGRAM_MINI_APP_URL: 'https://cozy.example.com'
    };

    assert.equal(isTelegramAdminUser({ telegramId: '123456', telegramUsername: 'other' }, env), true);
    assert.equal(isTelegramAdminUser({ telegramId: '999999', telegramUsername: 'IM_IAKOVAN' }, env), true);
    assert.equal(isTelegramAdminUser({ telegramId: '999999', telegramUsername: 'stranger' }, env), false);

    const botReplies = [];
    const webhook = createWebhookHandler({
      fetchImpl: async (url, opts) => {
        botReplies.push({ url, body: JSON.parse(opts.body) });
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env
    });

    // Stranger sending /admin gets silently ignored
    const strangerRes = await callHandler(webhook, {
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 999999 },
          from: { id: 999999, username: 'stranger' },
          text: '/admin'
        }
      }
    });
    assert.equal(strangerRes.statusCode, 200);
    assert.equal(strangerRes.body.ignored, true);
    assert.equal(botReplies.length, 0);

    // Owner sending /admin receives WebApp admin button
    const ownerRes = await callHandler(webhook, {
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 777777 },
          from: { id: 777777, username: 'im_iakovan' },
          text: '/admin'
        }
      }
    });
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body.adminMenu, true);
    assert.equal(botReplies.length, 1);
    assert.equal(
      botReplies[0].body.reply_markup.inline_keyboard[0][0].web_app.url,
      'https://cozy.example.com/admin.html'
    );
  });

  test('Public GET /api/quizzes strips inviteCode & authorTelegramId while X-Admin-Passcode keeps admin fields', async () => {
    const gen = await callHandler(invitesHandler, {
      method: 'POST',
      headers: { 'x-admin-passcode': 'admin-secret' },
      body: { action: 'create', maxUses: 1 }
    });
    assert.equal(gen.statusCode, 200);
    const code = gen.body.code;

    const tgInitData = buildSignedInitData({ id: 555777, first_name: 'Олег', username: 'oleg_tg' });
    const redeemed = await callHandler(invitesHandler, {
      body: { action: 'redeem', code, initData: tgInitData }
    });
    await callHandler(quizzesHandler, {
      body: {
        inviteCode: code,
        ownerToken: redeemed.body.ownerToken,
        initData: tgInitData,
        quiz: { title: 'Приватный тест', description: 'Описание', author: 'Олег', questions: sampleQuestions }
      }
    });

    const pubRes = await callHandler(quizzesHandler, { method: 'GET' });
    assert.equal(pubRes.statusCode, 200);
    const pubQuiz = pubRes.body.quizzes.find(q => q.title === 'Приватный тест');
    assert.ok(pubQuiz);
    assert.equal(pubQuiz.inviteCode, undefined);
    assert.equal(pubQuiz.authorTelegramId, undefined);

    const adminRes = await callHandler(quizzesHandler, {
      method: 'GET',
      query: { includeHidden: '1' },
      headers: { 'x-admin-passcode': 'admin-secret' }
    });
    assert.equal(adminRes.statusCode, 200);
    const adminQuiz = adminRes.body.quizzes.find(q => q.title === 'Приватный тест');
    assert.ok(adminQuiz);
    assert.equal(adminQuiz.inviteCode, code);
    assert.equal(adminQuiz.authorTelegramId, '555777');
  });

  test('POST /api/send-gift rate-limits repeated submissions from same IP for same quiz', async () => {
    const inboxStore = {};
    const quizzes = [{ id: 'quiz-rate-1', title: 'Тест', inviteCode: 'COZY-RATE-1', authorTelegramId: null }];
    const handler = createSendGiftHandler({
      env: {},
      getQuizzes: async () => quizzes,
      getInbox: async () => inboxStore,
      saveInbox: async (next) => Object.assign(inboxStore, next),
      rateLimitMs: 10000
    });

    const first = await callHandler(handler, {
      headers: { 'x-forwarded-for': '203.0.113.42' },
      body: { quizId: 'quiz-rate-1', senderName: 'Гость', message: 'Первый отзыв' }
    });
    assert.equal(first.statusCode, 200);

    const second = await callHandler(handler, {
      headers: { 'x-forwarded-for': '203.0.113.42' },
      body: { quizId: 'quiz-rate-1', senderName: 'Гость', message: 'Спам!' }
    });
    assert.equal(second.statusCode, 429);
    assert.equal(second.body.code, 'rate_limited');
  });

  test('Preserves optional question explanation and safe https imageUrl, rejects javascript: URLs, and computes my_quizzes stats', async () => {
    const gen = await callHandler(invitesHandler, {
      method: 'POST',
      headers: { 'x-admin-passcode': 'admin-secret' },
      body: { action: 'create', maxUses: 1 }
    });
    const code = gen.body.code;
    const tgInitData = buildSignedInitData({ id: 606060, first_name: 'Лена', username: 'lena_cozy' });
    const redeemed = await callHandler(invitesHandler, {
      body: { action: 'redeem', code, initData: tgInitData }
    });

    const created = await callHandler(quizzesHandler, {
      body: {
        inviteCode: code,
        ownerToken: redeemed.body.ownerToken,
        initData: tgInitData,
        quiz: {
          title: 'Квиз с фактами и фото',
          description: 'Описание',
          author: 'Лена',
          questions: [
            {
              q: 'Вопрос с фото',
              options: ['Да', 'Нет'],
              correct: 0,
              explanation: 'Классный факт от автора!',
              imageUrl: 'https://example.com/cozy.jpg'
            },
            {
              q: 'Вопрос с плохой ссылкой',
              options: ['A', 'B'],
              correct: 1,
              imageUrl: 'javascript:alert(1)'
            },
            { q: 'Обычный вопрос', options: ['1', '2'], correct: 0 }
          ]
        }
      }
    });
    assert.equal(created.statusCode, 200);
    const savedQuiz = created.body.quiz;
    assert.equal(savedQuiz.questions[0].explanation, 'Классный факт от автора!');
    assert.equal(savedQuiz.questions[0].imageUrl, 'https://example.com/cozy.jpg');
    assert.equal(savedQuiz.questions[1].imageUrl, undefined);

    const myRes = await callHandler(quizzesHandler, {
      body: { action: 'my_quizzes', initData: tgInitData, sessions: [] }
    });
    assert.equal(myRes.statusCode, 200);
    const found = myRes.body.quizzes.find(q => q.id === savedQuiz.id);
    assert.ok(found);
    assert.equal(found.stats.playsCount, 0);
    assert.equal(found.stats.totalQuestions, 3);
  });
});
