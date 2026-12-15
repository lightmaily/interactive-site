import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  verifyWebhookSecret,
  normalizeMiniAppUrl,
  normalizeBotUsername,
  parseStartCommand,
  buildStartReply,
  createWebhookHandler
} from '../api/telegram-webhook.js';
import {
  escapeHtml,
  formatResendEmail,
  formatTelegramGiftMessage,
  createSendGiftHandler
} from '../api/send-gift.js';

const TEST_WEBHOOK_SECRET = 'super-secret-webhook-token-123';
const TEST_BOT_TOKEN = '987654321:TEST_SECRET_BOT_TOKEN_VALUE';
const TEST_RESEND_KEY = 're_test_secret_api_key_999';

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

async function callHandler(handler, { method = 'POST', headers = {}, body } = {}) {
  const res = createMockRes();
  await handler({ method, headers, body }, res);
  return res;
}

describe('api/telegram-webhook.js helpers', () => {
  test('verifyWebhookSecret compares strings in constant time', () => {
    assert.equal(verifyWebhookSecret('secret-abc', 'secret-abc'), true);
    assert.equal(verifyWebhookSecret('secret-abd', 'secret-abc'), false);
    assert.equal(verifyWebhookSecret('short', 'secret-abc'), false);
    assert.equal(verifyWebhookSecret('', 'secret-abc'), false);
    assert.equal(verifyWebhookSecret('secret-abc', ''), false);
    assert.equal(verifyWebhookSecret(undefined, 'secret-abc'), false);
  });

  test('normalizeMiniAppUrl trims, validates protocol, and strips trailing slashes', () => {
    assert.equal(normalizeMiniAppUrl('  https://cozy.vercel.app///  '), 'https://cozy.vercel.app');
    assert.equal(normalizeMiniAppUrl('http://localhost:3000/'), 'http://localhost:3000');
    assert.equal(normalizeMiniAppUrl('https://cozy.vercel.app/sub/'), 'https://cozy.vercel.app/sub');
    assert.equal(normalizeMiniAppUrl('javascript:alert(1)'), null);
    assert.equal(normalizeMiniAppUrl('not a url'), null);
    assert.equal(normalizeMiniAppUrl(''), null);
  });

  test('normalizeBotUsername trims, strips @, and validates characters', () => {
    assert.equal(normalizeBotUsername('  @cozy_quiz_bot  '), 'cozy_quiz_bot');
    assert.equal(normalizeBotUsername('my_bot'), 'my_bot');
    assert.equal(normalizeBotUsername('@@double_at'), 'double_at');
    assert.equal(normalizeBotUsername('bad name!'), null);
    assert.equal(normalizeBotUsername(''), null);
  });

  test('parseStartCommand handles /start, bot mention, quiz_ prefix, and non-start text', () => {
    assert.deepEqual(parseStartCommand('/start'), { isStart: true, quizId: null });
    assert.deepEqual(parseStartCommand('  /start@cozy_bot  '), { isStart: true, quizId: null });
    assert.deepEqual(parseStartCommand('/start winter-2026'), { isStart: true, quizId: 'winter-2026' });
    assert.deepEqual(parseStartCommand('/start@cozy_bot quiz_autumn-1'), { isStart: true, quizId: 'autumn-1' });
    assert.deepEqual(parseStartCommand('/start quiz_'), { isStart: true, quizId: null });
    assert.deepEqual(parseStartCommand('/starter foo'), { isStart: false, quizId: null });
    assert.deepEqual(parseStartCommand('Привет!'), { isStart: false, quizId: null });
    assert.deepEqual(parseStartCommand(null), { isStart: false, quizId: null });
  });

  test('buildStartReply builds primary web_app button, t.me fallback, or plain text', () => {
    const withUrl = buildStartReply({
      quizId: 'new year/1',
      miniAppUrl: 'https://cozy.vercel.app/',
      botUsername: '@cozy_bot'
    });
    assert.deepEqual(withUrl.reply_markup, {
      inline_keyboard: [[{
        text: '✨ Открыть интерактив',
        web_app: { url: 'https://cozy.vercel.app/quiz/new%20year%2F1' }
      }]]
    });

    const fallbackBot = buildStartReply({
      quizId: 'quiz-42',
      miniAppUrl: '',
      botUsername: '@cozy_bot'
    });
    assert.deepEqual(fallbackBot.reply_markup, {
      inline_keyboard: [[{
        text: '✨ Открыть интерактив',
        url: 'https://t.me/cozy_bot?startapp=quiz-42'
      }]]
    });

    const noConfig = buildStartReply({ quizId: null, miniAppUrl: '', botUsername: '' });
    assert.equal(noConfig.reply_markup, undefined);
    assert.ok(noConfig.text.length > 0);
  });
});

describe('POST /api/telegram-webhook handler', () => {
  test('enforces POST (405), configured secret (503), valid secret header (401), and valid JSON (400)', async () => {
    const handlerUnconfigured = createWebhookHandler({ env: {} });
    assert.equal((await callHandler(handlerUnconfigured, { method: 'GET' })).statusCode, 405);
    assert.equal((await callHandler(handlerUnconfigured, { method: 'POST', body: {} })).statusCode, 503);

    const handler = createWebhookHandler({
      env: { TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET, TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN }
    });
    assert.equal((await callHandler(handler, { body: {} })).statusCode, 401);
    assert.equal(
      (await callHandler(handler, {
        headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret' },
        body: {}
      })).statusCode,
      401
    );
    assert.equal(
      (await callHandler(handler, {
        headers: { 'X-Telegram-Bot-Api-Secret-Token': TEST_WEBHOOK_SECRET },
        body: '{invalid-json'
      })).statusCode,
      400
    );
  });

  test('replies to /start with web_app button pointing to TELEGRAM_MINI_APP_URL', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
    };

    const handler = createWebhookHandler({
      fetchImpl,
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_MINI_APP_URL: 'https://cozy.example.com/'
      }
    });

    const res = await callHandler(handler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 55501 }, text: '/start' } }
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, replied: true, quizId: null });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://api.telegram.org/bot${TEST_BOT_TOKEN}/sendMessage`);

    const sent = JSON.parse(calls[0].opts.body);
    assert.equal(sent.chat_id, 55501);
    assert.deepEqual(sent.reply_markup.inline_keyboard[0][0], {
      text: '✨ Открыть интерактивы',
      web_app: { url: 'https://cozy.example.com' }
    });
  });

  test('replies to /start <quizId> and /start@bot quiz_<quizId> with quiz web_app URL', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const handler = createWebhookHandler({
      fetchImpl,
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_MINI_APP_URL: 'https://cozy.example.com'
      }
    });

    const res = await callHandler(handler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 777 }, text: '/start@cozy_bot quiz_winter-2026' } }
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, replied: true, quizId: 'winter-2026' });
    const sent = JSON.parse(calls[0].opts.body);
    assert.deepEqual(sent.reply_markup.inline_keyboard[0][0], {
      text: '✨ Открыть интерактив',
      web_app: { url: 'https://cozy.example.com/quiz/winter-2026' }
    });
  });

  test('falls back to t.me/<bot>?startapp=<quizId> when TELEGRAM_MINI_APP_URL is unset', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const handler = createWebhookHandler({
      fetchImpl,
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_BOT_USERNAME: '@cozy_quiz_bot'
      }
    });

    const res = await callHandler(handler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 888 }, text: '/start cocoa-night' } }
    });

    assert.equal(res.statusCode, 200);
    const sent = JSON.parse(calls[0].opts.body);
    assert.deepEqual(sent.reply_markup.inline_keyboard[0][0], {
      text: '✨ Открыть интерактив',
      url: 'https://t.me/cozy_quiz_bot?startapp=cocoa-night'
    });
  });

  test('sends greeting without inline button when neither URL nor bot username is configured', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const handler = createWebhookHandler({
      fetchImpl,
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN
      }
    });

    const res = await callHandler(handler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 999 }, text: '/start' } }
    });

    assert.equal(res.statusCode, 200);
    const sent = JSON.parse(calls[0].opts.body);
    assert.equal(sent.reply_markup, undefined);
    assert.ok(sent.text.includes('Уютные интерактивы'));
  });

  test('returns 200 ignored for non-/start messages and non-message updates without calling fetch', async () => {
    let fetchCalls = 0;
    const handler = createWebhookHandler({
      fetchImpl: async () => {
        fetchCalls += 1;
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN
      }
    });

    const headers = { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET };
    const updates = [
      { message: { chat: { id: 1 }, text: '/help' } },
      { message: { chat: { id: 1 }, text: 'Просто сообщение' } },
      { edited_message: { chat: { id: 1 }, text: '/start' } },
      { callback_query: { id: 'cb1', data: 'foo' } },
      { message: { text: '/start' } }
    ];

    for (const update of updates) {
      const res = await callHandler(handler, { headers, body: update });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body, { ok: true, ignored: true });
    }
    assert.equal(fetchCalls, 0);
  });

  test('returns 503 if TELEGRAM_BOT_TOKEN is missing and 502 on Telegram failure without leaking token', async () => {
    const noTokenHandler = createWebhookHandler({
      env: { TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET }
    });
    const noTokenRes = await callHandler(noTokenHandler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 1 }, text: '/start' } }
    });
    assert.equal(noTokenRes.statusCode, 503);

    const apiErrHandler = createWebhookHandler({
      fetchImpl: async () => ({
        ok: false,
        status: 500,
        json: async () => ({ ok: false, description: `Error for ${TEST_BOT_TOKEN}` })
      }),
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN
      }
    });
    const apiErrRes = await callHandler(apiErrHandler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 1 }, text: '/start' } }
    });
    assert.equal(apiErrRes.statusCode, 502);
    assert.ok(!JSON.stringify(apiErrRes.body).includes(TEST_BOT_TOKEN));

    const netErrHandler = createWebhookHandler({
      fetchImpl: async () => {
        throw new Error(`fetch failed for https://api.telegram.org/bot${TEST_BOT_TOKEN}/sendMessage`);
      },
      env: {
        TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN
      }
    });
    const netErrRes = await callHandler(netErrHandler, {
      headers: { 'x-telegram-bot-api-secret-token': TEST_WEBHOOK_SECRET },
      body: { message: { chat: { id: 1 }, text: '/start' } }
    });
    assert.equal(netErrRes.statusCode, 502);
    assert.ok(!JSON.stringify(netErrRes.body).includes(TEST_BOT_TOKEN));
  });
});

describe('POST /api/send-gift parallel Resend + Telegram delivery', () => {
  test('enforces POST (405) and valid JSON (400)', async () => {
    const handler = createSendGiftHandler({ env: {} });
    assert.equal((await callHandler(handler, { method: 'GET' })).statusCode, 405);
    assert.equal((await callHandler(handler, { body: '{bad json' })).statusCode, 400);
  });

  test('returns simulated 200 when neither Resend nor Telegram is configured', async () => {
    let fetchCalls = 0;
    const handler = createSendGiftHandler({
      fetchImpl: async () => {
        fetchCalls += 1;
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {}
    });

    const res = await callHandler(handler, {
      body: { senderName: 'Аня', quizTitle: 'Зимний квиз', score: '8 из 10', rating: 5 }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.simulated, true);
    assert.equal(fetchCalls, 0);
  });

  test('sends only Resend when only Resend is configured', async () => {
    const calls = [];
    const handler = createSendGiftHandler({
      fetchImpl: async (url, opts) => {
        calls.push({ url, opts });
        return { ok: true, json: async () => ({ id: 'email_1' }) };
      },
      env: {
        RESEND_API_KEY: TEST_RESEND_KEY,
        GIFT_TO_EMAIL: 'author@example.com'
      }
    });

    const res = await callHandler(handler, {
      body: { senderName: 'Аня', quizTitle: 'Уютный квиз', score: '9/10', rating: 5, gift: '☕ Какао' }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.channels.resend.configured, true);
    assert.equal(res.body.channels.resend.ok, true);
    assert.equal(res.body.channels.telegram.configured, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
  });

  test('sends only Telegram HTML message when only Telegram is configured', async () => {
    const calls = [];
    const handler = createSendGiftHandler({
      fetchImpl: async (url, opts) => {
        calls.push({ url, opts });
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '12345678'
      }
    });

    const res = await callHandler(handler, {
      body: { senderName: 'Борис', quizTitle: 'Плед и чай', score: '7/10', rating: 5, gift: '🧣 Шарф', message: 'Супер!' }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.channels.resend.configured, false);
    assert.equal(res.body.channels.telegram.configured, true);
    assert.equal(res.body.channels.telegram.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://api.telegram.org/bot${TEST_BOT_TOKEN}/sendMessage`);

    const tgPayload = JSON.parse(calls[0].opts.body);
    assert.equal(tgPayload.chat_id, '12345678');
    assert.equal(tgPayload.parse_mode, 'HTML');
    assert.equal(tgPayload.disable_web_page_preview, true);
    assert.ok(tgPayload.text.includes('Борис'));
    assert.ok(tgPayload.text.includes('Плед и чай'));
  });

  test('sends to both Resend and Telegram in parallel when both are configured', async () => {
    const urls = [];
    const handler = createSendGiftHandler({
      fetchImpl: async (url) => {
        urls.push(url);
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        RESEND_API_KEY: TEST_RESEND_KEY,
        ADMIN_EMAIL: 'admin@example.com',
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '-100999'
      }
    });

    const res = await callHandler(handler, { body: { senderName: 'Катя' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.channels.resend.ok, true);
    assert.equal(res.body.channels.telegram.ok, true);
    assert.equal(urls.length, 2);
    assert.ok(urls.includes('https://api.resend.com/emails'));
    assert.ok(urls.includes(`https://api.telegram.org/bot${TEST_BOT_TOKEN}/sendMessage`));
  });

  test('returns 200 on partial success when one configured channel fails and the other succeeds', async () => {
    const handlerResendFails = createSendGiftHandler({
      fetchImpl: async (url) => {
        if (url.includes('resend.com')) {
          return { ok: false, status: 500, json: async () => ({ message: 'Resend down' }) };
        }
        return { ok: true, json: async () => ({ ok: true }) };
      },
      env: {
        RESEND_API_KEY: TEST_RESEND_KEY,
        GIFT_TO_EMAIL: 'author@example.com',
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '12345'
      }
    });

    const r1 = await callHandler(handlerResendFails, { body: { senderName: 'Аня' } });
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.ok, true);
    assert.equal(r1.body.channels.resend.ok, false);
    assert.equal(r1.body.channels.telegram.ok, true);

    const handlerTelegramFails = createSendGiftHandler({
      fetchImpl: async (url) => {
        if (url.includes('api.telegram.org')) {
          throw new Error(`network fail ${TEST_BOT_TOKEN}`);
        }
        return { ok: true, json: async () => ({ id: 'ok' }) };
      },
      env: {
        RESEND_API_KEY: TEST_RESEND_KEY,
        GIFT_TO_EMAIL: 'author@example.com',
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '12345'
      }
    });

    const r2 = await callHandler(handlerTelegramFails, { body: { senderName: 'Аня' } });
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.body.ok, true);
    assert.equal(r2.body.channels.resend.ok, true);
    assert.equal(r2.body.channels.telegram.ok, false);
    assert.ok(!JSON.stringify(r2.body).includes(TEST_BOT_TOKEN));
  });

  test('returns 502 when all configured channels fail without leaking secrets', async () => {
    const handler = createSendGiftHandler({
      fetchImpl: async (url) => {
        throw new Error(`failed calling ${url} with ${TEST_RESEND_KEY} and ${TEST_BOT_TOKEN}`);
      },
      env: {
        RESEND_API_KEY: TEST_RESEND_KEY,
        GIFT_TO_EMAIL: 'author@example.com',
        TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
        TELEGRAM_ADMIN_CHAT_ID: '12345'
      }
    });

    const res = await callHandler(handler, { body: { senderName: 'Аня' } });
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.channels.resend.ok, false);
    assert.equal(res.body.channels.telegram.ok, false);
    const serialized = JSON.stringify(res.body);
    assert.ok(!serialized.includes(TEST_RESEND_KEY));
    assert.ok(!serialized.includes(TEST_BOT_TOKEN));
  });

  test('escapes HTML special characters in both Resend HTML and Telegram HTML payloads', () => {
    assert.equal(
      escapeHtml(`<script>alert("x" & 'y')</script>`),
      '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
    );

    const payload = {
      senderName: '<script>alert(1)</script>',
      quizTitle: 'A & B "Quotes" \'Single\'',
      score: '<b>10/10</b>',
      rating: '5 & <5>',
      gift: '☕ <img src=x>',
      message: 'Привет & "тест" \'1\' <script>bad()</script>'
    };

    const email = formatResendEmail(payload, {
      fromEmail: 'Cozy <onboarding@resend.dev>',
      toEmail: 'author@example.com'
    });
    assert.ok(!email.html.includes('<script>'));
    assert.ok(!email.html.includes('<img'));
    assert.ok(email.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(email.html.includes('A &amp; B &quot;Quotes&quot; &#39;Single&#39;'));

    const tgText = formatTelegramGiftMessage(payload);
    assert.ok(!tgText.includes('<script>'));
    assert.ok(!tgText.includes('<img'));
    assert.ok(tgText.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(tgText.includes('A &amp; B &quot;Quotes&quot; &#39;Single&#39;'));
    assert.ok(tgText.includes('&lt;b&gt;10/10&lt;/b&gt;'));
  });
});
