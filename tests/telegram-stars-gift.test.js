import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { createGiftInvoiceHandler } from '../api/telegram-gift-invoice.js';
import { createWebhookHandler } from '../api/telegram-webhook.js';

const BOT_TOKEN = '123456:STARS_TEST_TOKEN';
const WEBHOOK_SECRET = 'stars-webhook-secret';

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

describe('Telegram Stars Gift Invoice & Webhook Fulfillment', () => {
  const baseEnv = {
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
    TELEGRAM_GIFT_RECIPIENT_ID: '199753386',
    TELEGRAM_GIFT_RECIPIENT_NAME: 'Iakov',
    TELEGRAM_GIFT_RECIPIENT_USERNAME: '@im_iakovan',
    TELEGRAM_GIFTS_JSON: JSON.stringify([
      { key: 'bear', label: '🧸 Мишка', giftId: '5170233102089322756', stars: 15 },
      { key: 'nostars', label: '🎁 Без цены', giftId: '5170250947678437525' }
    ])
  };

  test('creates XTR invoice link, approves pre_checkout_query, and fulfills sendGift idempotently', async () => {
    let storedOrders = {};
    const fetchCalls = [];

    const mockFetch = async (url, init) => {
      const payload = JSON.parse(init.body);
      fetchCalls.push({ url, payload });
      if (url.endsWith('/createInvoiceLink')) {
        return { ok: true, status: 200, async json() { return { ok: true, result: 'https://t.me/$test_invoice_123' }; } };
      }
      return { ok: true, status: 200, async json() { return { ok: true, result: true }; } };
    };

    const invoiceHandler = createGiftInvoiceHandler({
      fetchImpl: mockFetch,
      env: baseEnv,
      getQuizzes: async () => [],
      getOrders: async () => storedOrders,
      saveOrders: async (next) => { storedOrders = next; }
    });

    // 1. Create Stars invoice
    const invRes = createMockRes();
    await invoiceHandler({
      method: 'POST',
      body: {
        giftKey: 'bear',
        senderName: 'Аня',
        quizTitle: 'Зимний вечер',
        message: 'Спасибо за квиз!'
      }
    }, invRes);

    assert.equal(invRes.statusCode, 200);
    assert.equal(invRes.body.ok, true);
    assert.equal(invRes.body.invoiceUrl, 'https://t.me/$test_invoice_123');
    assert.equal(invRes.body.stars, 15);
    assert.equal(invRes.body.recipient.telegramId, '199753386');
    const orderId = invRes.body.orderId;
    assert.ok(orderId.startsWith('gf_'));
    assert.equal(fetchCalls[0].payload.currency, 'XTR');
    assert.equal(fetchCalls[0].payload.prices[0].amount, 15);

    const webhookHandler = createWebhookHandler({
      fetchImpl: mockFetch,
      env: baseEnv,
      getOrders: async () => storedOrders,
      saveOrders: async (next) => { storedOrders = next; }
    });

    // 2. Approve pre_checkout_query
    const preRes = createMockRes();
    await webhookHandler({
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        pre_checkout_query: {
          id: 'pcq_1',
          currency: 'XTR',
          total_amount: 15,
          invoice_payload: orderId
        }
      }
    }, preRes);
    assert.equal(preRes.statusCode, 200);
    assert.equal(preRes.body.preCheckoutApproved, true);
    assert.equal(fetchCalls[1].url, `https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`);
    assert.equal(fetchCalls[1].payload.ok, true);

    // 3. Fulfill successful_payment -> sendGift + confirmation sendMessage
    const payRes = createMockRes();
    await webhookHandler({
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 888999 },
          from: { id: 888999 },
          successful_payment: {
            currency: 'XTR',
            total_amount: 15,
            invoice_payload: orderId,
            telegram_payment_charge_id: 'chg_abc123'
          }
        }
      }
    }, payRes);
    assert.equal(payRes.statusCode, 200);
    assert.equal(payRes.body.fulfilled, true);
    assert.equal(storedOrders[orderId].status, 'fulfilled');

    const sendGiftCall = fetchCalls.find(c => c.url.endsWith('/sendGift'));
    assert.ok(sendGiftCall);
    assert.equal(sendGiftCall.payload.user_id, 199753386);
    assert.equal(sendGiftCall.payload.gift_id, '5170233102089322756');

    // 4. Duplicate webhook does NOT double-send
    const prevCallCount = fetchCalls.length;
    const dupRes = createMockRes();
    await webhookHandler({
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 888999 },
          from: { id: 888999 },
          successful_payment: {
            currency: 'XTR',
            total_amount: 15,
            invoice_payload: orderId,
            telegram_payment_charge_id: 'chg_abc123'
          }
        }
      }
    }, dupRes);
    assert.equal(dupRes.body.alreadyFulfilled, true);
    assert.equal(fetchCalls.length, prevCallCount);
  });

  test('automatically refunds Stars via refundStarPayment if sendGift fails after payment', async () => {
    const orderId = 'gf_failtest01';
    let storedOrders = {
      [orderId]: {
        orderId,
        status: 'pending',
        giftKey: 'bear',
        giftId: '5170233102089322756',
        giftLabel: '🧸 Мишка',
        stars: 15,
        recipient: { telegramId: '199753386', username: 'im_iakovan', displayName: 'Iakov' },
        senderName: 'Аня',
        quizTitle: 'Зимний вечер',
        message: 'Привет!'
      }
    };
    const fetchCalls = [];

    const mockFetch = async (url, init) => {
      const payload = JSON.parse(init.body);
      fetchCalls.push({ url, payload });
      if (url.endsWith('/sendGift')) {
        return {
          ok: false,
          status: 403,
          async json() {
            return { ok: false, description: 'Forbidden: USER_PRIVACY_RESTRICTED' };
          }
        };
      }
      return { ok: true, status: 200, async json() { return { ok: true, result: true }; } };
    };

    const webhookHandler = createWebhookHandler({
      fetchImpl: mockFetch,
      env: baseEnv,
      getOrders: async () => storedOrders,
      saveOrders: async (next) => { storedOrders = next; }
    });

    const res = createMockRes();
    await webhookHandler({
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': WEBHOOK_SECRET },
      body: {
        message: {
          chat: { id: 777666 },
          from: { id: 777666 },
          successful_payment: {
            currency: 'XTR',
            total_amount: 15,
            invoice_payload: orderId,
            telegram_payment_charge_id: 'chg_refund_1'
          }
        }
      }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.fulfilled, false);
    assert.equal(res.body.refunded, true);
    assert.equal(storedOrders[orderId].status, 'refunded');

    const refundCall = fetchCalls.find(c => c.url.endsWith('/refundStarPayment'));
    assert.ok(refundCall);
    assert.equal(refundCall.payload.user_id, 777666);
    assert.equal(refundCall.payload.telegram_payment_charge_id, 'chg_refund_1');
  });

  test('rejects invoice creation for missing stars or unlinked web author', async () => {
    const invoiceHandler = createGiftInvoiceHandler({
      env: baseEnv,
      getQuizzes: async () => [{ id: 'q-web', inviteCode: 'COZY-1', authorTelegramId: null }]
    });

    const noStarsRes = createMockRes();
    await invoiceHandler({ method: 'POST', body: { giftKey: 'nostars' } }, noStarsRes);
    assert.equal(noStarsRes.statusCode, 400);
    assert.equal(noStarsRes.body.code, 'missing_gift_stars');

    const unlinkedRes = createMockRes();
    await invoiceHandler({ method: 'POST', body: { giftKey: 'bear', quizId: 'q-web' } }, unlinkedRes);
    assert.equal(unlinkedRes.statusCode, 400);
    assert.equal(unlinkedRes.body.code, 'recipient_not_linked');
  });
});
