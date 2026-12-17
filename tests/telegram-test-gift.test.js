import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveTestGiftRecipientId,
  classifyTelegramGiftError,
  formatTelegramTestGiftText,
  createSendGiftHandler
} from '../api/send-gift.js';
import {
  getPublicTelegramGifts,
  resolveTelegramGiftByKey
} from '../api/_telegram-gifts.js';
import { createTelegramGiftsHandler } from '../api/telegram-gifts.js';

const TEST_BOT_TOKEN = '987654321:SECRET_TEST_TOKEN_XYZ';
const TEST_ADMIN_PASS = 'admin-gift-test-pass';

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

async function callSendGift(handler, body, headers = {}) {
  const res = createMockRes();
  await handler({ method: 'POST', body, headers }, res);
  return res;
}

describe('api/send-gift.js real Telegram test gift helpers', () => {
  test('resolveTestGiftRecipientId prefers TELEGRAM_TEST_GIFT_RECIPIENT_ID and rejects negative group IDs', () => {
    assert.equal(resolveTestGiftRecipientId({ TELEGRAM_TEST_GIFT_RECIPIENT_ID: 'tg:123456' }), '123456');
    assert.equal(resolveTestGiftRecipientId({ TELEGRAM_ADMIN_CHAT_ID: '987654' }), '987654');
    assert.equal(resolveTestGiftRecipientId({ TELEGRAM_ADMIN_CHAT_ID: '-100123456789' }), '');
    assert.equal(resolveTestGiftRecipientId({}), '');
  });

  test('classifyTelegramGiftError maps Telegram errors and redacts bot token', () => {
    assert.equal(classifyTelegramGiftError('Bad Request: STARS_BALANCE_TOO_LOW').code, 'balance_too_low');
    assert.equal(classifyTelegramGiftError('Bad Request: GIFT_ID_INVALID').code, 'invalid_gift_id');
    assert.equal(classifyTelegramGiftError('Forbidden: USER_PRIVACY_RESTRICTED').code, 'privacy_restricted');
    assert.equal(classifyTelegramGiftError('Bad Request: USER_ID_INVALID').code, 'invalid_recipient');
    assert.equal(classifyTelegramGiftError('Bad Request: STARGIFT_USAGE_LIMITED').code, 'gift_unavailable');

    const redacted = classifyTelegramGiftError(`Error calling bot${TEST_BOT_TOKEN}/sendGift`, TEST_BOT_TOKEN);
    assert.equal(redacted.code, 'telegram_rejected');
    assert.ok(!redacted.message.includes(TEST_BOT_TOKEN));
  });

  test('formatTelegramTestGiftText caps gift caption at 128 characters and omits quizTitle', () => {
    const text = formatTelegramTestGiftText({
      senderName: 'Аня',
      quizTitle: 'Очень длинное название интерактива',
      message: 'x'.repeat(300)
    });
    assert.ok(text.length <= 128);
    assert.ok(text.includes('Аня'));
    assert.ok(!text.includes('Очень длинное название интерактива'));
  });
});

describe('POST /api/send-gift single real Telegram test gift flow', () => {
  test('blocks unauthenticated direct sendGift calls with 403 payment_required', async () => {
    const handler = createSendGiftHandler({
      env: {
        ADMIN_PASSCODE: TEST_ADMIN_PASS,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
        TELEGRAM_TEST_GIFT_RECIPIENT_ID: '445566'
      }
    });
    const blocked = await callSendGift(handler, { giftType: 'telegram_gift', giftKey: 'default_gift' });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.body.code, 'payment_required');
  });

  test('returns clear 400 errors when required Telegram test gift env vars are missing', async () => {
    const noToken = createSendGiftHandler({ env: { ADMIN_PASSCODE: TEST_ADMIN_PASS } });
    const r1 = await callSendGift(noToken, { giftType: 'telegram_test_gift', passcode: TEST_ADMIN_PASS });
    assert.equal(r1.statusCode, 400);
    assert.equal(r1.body.code, 'missing_bot_token');

    const noGiftId = createSendGiftHandler({ env: { ADMIN_PASSCODE: TEST_ADMIN_PASS, TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN } });
    const r2 = await callSendGift(noGiftId, { giftType: 'telegram_test_gift', passcode: TEST_ADMIN_PASS });
    assert.equal(r2.statusCode, 400);
    assert.equal(r2.body.code, 'missing_gift_id');

    const noRecipient = createSendGiftHandler({
      env: {
        ADMIN_PASSCODE: TEST_ADMIN_PASS,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
        TELEGRAM_ADMIN_CHAT_ID: '-100555666'
      }
    });
    const r3 = await callSendGift(noRecipient, { giftType: 'telegram_test_gift', passcode: TEST_ADMIN_PASS });
    assert.equal(r3.statusCode, 400);
    assert.equal(r3.body.code, 'missing_recipient_id');
  });

  test('calls Telegram sendGift API with server-configured recipient & gift_id and returns 200 on success', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        async json() {
          return { ok: true, result: true };
        }
      };
    };

    const handler = createSendGiftHandler({
      fetchImpl: mockFetch,
      env: {
        ADMIN_PASSCODE: TEST_ADMIN_PASS,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
        TELEGRAM_TEST_GIFT_RECIPIENT_ID: 'tg:445566'
      }
    });

    const res = await callSendGift(handler, {
      passcode: TEST_ADMIN_PASS,
      senderName: 'Аня',
      quizTitle: 'Зимний вечер',
      gift: '🎁 Тестовый подарок Telegram',
      giftType: 'telegram_test_gift',
      user_id: 999999999, // spoofed user_id must be ignored
      message: 'Тестируем реальный подарок!'
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.giftType, 'telegram_test_gift');
    assert.equal(res.body.telegramGift.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://api.telegram.org/bot${TEST_BOT_TOKEN}/sendGift`);
    assert.equal(calls[0].body.user_id, 445566);
    assert.equal(calls[0].body.gift_id, '5170145012310081615');
  });

  test('returns 502 with clear classified error when Telegram rejects sendGift (balance / privacy)', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 400,
      async json() {
        return { ok: false, error_code: 400, description: 'Bad Request: STARS_BALANCE_TOO_LOW' };
      }
    });

    const handler = createSendGiftHandler({
      fetchImpl: mockFetch,
      env: {
        ADMIN_PASSCODE: TEST_ADMIN_PASS,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
        TELEGRAM_TEST_GIFT_RECIPIENT_ID: '445566'
      }
    });

    const res = await callSendGift(handler, { giftType: 'telegram_test_gift', passcode: TEST_ADMIN_PASS });
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.code, 'balance_too_low');
    assert.match(res.body.error, /Stars/i);
    assert.ok(!JSON.stringify(res.body).includes(TEST_BOT_TOKEN));
  });

  test('supports extensible TELEGRAM_GIFTS_JSON catalog via GET /api/telegram-gifts and POST /api/send-gift', async () => {
    const env = {
      ADMIN_PASSCODE: TEST_ADMIN_PASS,
      TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
      TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
      TELEGRAM_TEST_GIFT_RECIPIENT_ID: '445566',
      TELEGRAM_GIFTS_JSON: JSON.stringify([
        { key: 'bear', label: '🧸 Мишка', giftId: '5170233102089322756', stars: 15, description: 'Уютный мишка' },
        { key: 'rose', label: '🌹 Роза', giftId: '5170250947678437525', stars: 25 }
      ])
    };

    // Public catalog exposes metadata without leaking raw giftId (only configured gifts, no test gift)
    const catalogHandler = createTelegramGiftsHandler({ env });
    const catRes = createMockRes();
    await catalogHandler({ method: 'GET' }, catRes);
    assert.equal(catRes.statusCode, 200);
    assert.equal(catRes.body.available, true);
    assert.equal(catRes.body.gifts.length, 2);
    assert.deepEqual(catRes.body.gifts.map(g => g.key), ['bear', 'rose']);
    assert.equal(catRes.body.gifts[0].giftId, undefined);
    assert.equal(catRes.body.gifts[0].stars, 15);

    // Unknown key rejected with 400
    const sendHandler = createSendGiftHandler({
      env,
      fetchImpl: async (url, init) => ({
        ok: true,
        status: 200,
        async json() {
          return { ok: true, result: true, sent: JSON.parse(init.body) };
        }
      })
    });
    const unknownRes = await callSendGift(sendHandler, { giftType: 'telegram_gift', giftKey: 'nonexistent', passcode: TEST_ADMIN_PASS });
    assert.equal(unknownRes.statusCode, 400);
    assert.equal(unknownRes.body.code, 'unknown_gift_key');

    // Valid custom key resolves exact server-side giftId
    const resolved = resolveTelegramGiftByKey('bear', env);
    assert.equal(resolved.found, true);
    assert.equal(resolved.giftId, '5170233102089322756');

    const okRes = await callSendGift(sendHandler, {
      passcode: TEST_ADMIN_PASS,
      giftType: 'telegram_gift',
      giftKey: 'bear',
      gift: '🧸 Мишка',
      senderName: 'Аня'
    });
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.telegramGift.giftKey, 'bear');
    assert.equal(okRes.body.telegramGift.giftId, '5170233102089322756');

    // When no gifts are configured in env, catalog is empty (UI hides Telegram gift section)
    assert.deepEqual(getPublicTelegramGifts({}), []);
    // When single TELEGRAM_GIFT_ID is configured, catalog exposes 1 clean gift
    const singleGifts = getPublicTelegramGifts({ TELEGRAM_GIFT_ID: '5170145012310081615', TELEGRAM_GIFT_STARS: '15' });
    assert.equal(singleGifts.length, 1);
    assert.equal(singleGifts[0].key, 'default_gift');
    assert.equal(singleGifts[0].stars, 15);
  });

  test('verifies Telegram recipient linking per quiz and hides gifts when recipient is not linked', async () => {
    const quizzes = [
      {
        id: 'quiz-tg-author',
        title: 'Квиз автора с ТГ',
        author: 'Аня',
        inviteCode: 'COZY-1111',
        authorTelegramId: '555111',
        authorTelegramUsername: 'anya_cozy',
        authorTelegramName: 'Аня К.'
      },
      {
        id: 'quiz-web-author',
        title: 'Квиз автора без ТГ',
        author: 'Гость Веб',
        inviteCode: 'COZY-2222',
        authorTelegramId: null
      },
      {
        id: 'quiz-owner-admin',
        title: 'Квиз админа',
        author: 'Iakov',
        inviteCode: null
      }
    ];

    const envWithServerDefault = {
      ADMIN_PASSCODE: TEST_ADMIN_PASS,
      TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
      TELEGRAM_TEST_GIFT_ID: '5170145012310081615',
      TELEGRAM_TEST_GIFT_RECIPIENT_ID: '445566',
      TELEGRAM_TEST_GIFT_RECIPIENT_USERNAME: '@im_iakovan',
      TELEGRAM_TEST_GIFT_RECIPIENT_NAME: 'Iakov'
    };

    const catalogHandler = createTelegramGiftsHandler({
      env: envWithServerDefault,
      getQuizzes: async () => quizzes
    });

    // 1. Quiz with Telegram-linked author -> available=true, recipient is the quiz author
    const tgAuthorRes = createMockRes();
    await catalogHandler({ method: 'GET', query: { quizId: 'quiz-tg-author' } }, tgAuthorRes);
    assert.equal(tgAuthorRes.statusCode, 200);
    assert.equal(tgAuthorRes.body.available, true);
    assert.equal(tgAuthorRes.body.recipient.telegramId, '555111');
    assert.equal(tgAuthorRes.body.recipient.username, 'anya_cozy');
    assert.equal(tgAuthorRes.body.recipient.source, 'quiz_author');

    // 2. User-created quiz WITHOUT Telegram linked -> available=false, recipient=null, gifts=[] (UI hides option)
    const webAuthorRes = createMockRes();
    await catalogHandler({ method: 'GET', query: { quizId: 'quiz-web-author' } }, webAuthorRes);
    assert.equal(webAuthorRes.statusCode, 200);
    assert.equal(webAuthorRes.body.available, false);
    assert.equal(webAuthorRes.body.recipient, null);
    assert.deepEqual(webAuthorRes.body.gifts, []);

    // 3. Owner quiz with server default -> available=true, recipient is server default
    const ownerRes = createMockRes();
    await catalogHandler({ method: 'GET', query: { quizId: 'quiz-owner-admin' } }, ownerRes);
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body.available, true);
    assert.equal(ownerRes.body.recipient.telegramId, '445566');
    assert.equal(ownerRes.body.recipient.username, 'im_iakovan');

    // 4. Owner quiz WITHOUT server recipient configured -> available=false (UI hides option)
    const noRecipientCatalog = createTelegramGiftsHandler({
      env: { TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN },
      getQuizzes: async () => quizzes
    });
    const hiddenOwnerRes = createMockRes();
    await noRecipientCatalog({ method: 'GET', query: { quizId: 'quiz-owner-admin' } }, hiddenOwnerRes);
    assert.equal(hiddenOwnerRes.body.available, false);
    assert.equal(hiddenOwnerRes.body.recipient, null);

    // 5. POST /api/send-gift enforces the same rule: sends to quiz author's TG ID, rejects unlinked web author
    const sentPayloads = [];
    const sendHandler = createSendGiftHandler({
      env: envWithServerDefault,
      getQuizzes: async () => quizzes,
      fetchImpl: async (_url, init) => {
        sentPayloads.push(JSON.parse(init.body));
        return { ok: true, status: 200, async json() { return { ok: true, result: true }; } };
      }
    });

    const unlinkedSend = await callSendGift(sendHandler, {
      passcode: TEST_ADMIN_PASS,
      quizId: 'quiz-web-author',
      giftType: 'telegram_test_gift',
      giftKey: 'test_gift'
    });
    assert.equal(unlinkedSend.statusCode, 400);
    assert.equal(unlinkedSend.body.code, 'recipient_not_linked');

    const linkedSend = await callSendGift(sendHandler, {
      passcode: TEST_ADMIN_PASS,
      quizId: 'quiz-tg-author',
      giftType: 'telegram_test_gift',
      giftKey: 'test_gift'
    });
    assert.equal(linkedSend.statusCode, 200);
    assert.equal(sentPayloads[0].user_id, 555111);
    assert.equal(linkedSend.body.telegramGift.recipient.username, 'anya_cozy');
  });
});
