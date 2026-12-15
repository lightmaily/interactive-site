import crypto from 'crypto';
import { getData, setData } from './_storage.js';
import { resolveTelegramGiftByKey, resolveGiftRecipientForQuiz } from './_telegram-gifts.js';

const MAX_STORED_ORDERS = 200;

function formatRecipientShort(recipient) {
  if (!recipient) return '';
  if (recipient.username) return `@${recipient.username}`;
  return recipient.displayName || `tg:${recipient.telegramId}`;
}

function sanitizeInvoiceText(value, maxLen, fallback = '') {
  const clean = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  return (clean || fallback).slice(0, maxLen);
}

function createGiftInvoiceHandler({
  fetchImpl = fetch,
  env = process.env,
  getQuizzes = () => getData('quizzes', []),
  getOrders = () => getData('gift_orders', {}),
  saveOrders = (orders) => setData('gift_orders', orders)
} = {}) {
  return async function telegramGiftInvoiceHandler(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    }

    let body = req.body ?? {};
    if (typeof body === 'string') {
      try {
        body = body.trim() ? JSON.parse(body) : {};
      } catch {
        return res.status(400).json({ ok: false, error: 'Некорректный формат запроса' });
      }
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ ok: false, error: 'Некорректный формат запроса' });
    }

    const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
    if (!botToken) {
      return res.status(400).json({
        ok: false,
        code: 'missing_bot_token',
        error: 'Не настроен TELEGRAM_BOT_TOKEN для создания счёта Telegram Stars.'
      });
    }

    const requestedKey = String(body.giftKey || '').trim();
    const resolvedGift = resolveTelegramGiftByKey(requestedKey, env);
    if (!resolvedGift.found || !resolvedGift.giftId) {
      return res.status(400).json({
        ok: false,
        code: 'invalid_gift',
        error: 'Выбранный подарок Telegram не найден или не настроен на сервере.'
      });
    }

    const stars = Number(resolvedGift.gift.stars);
    if (!Number.isInteger(stars) || stars <= 0) {
      return res.status(400).json({
        ok: false,
        code: 'missing_gift_stars',
        error: 'Для этого подарка не указана цена в звёздах (поле stars в TELEGRAM_GIFTS_JSON).'
      });
    }

    const quizId = String(body.quizId || '').trim();
    let targetQuiz = null;
    if (quizId) {
      const quizzes = await getQuizzes();
      targetQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === quizId) || null : null;
    }

    const recipient = resolveGiftRecipientForQuiz(targetQuiz, env);
    if (!recipient) {
      const code = targetQuiz?.inviteCode ? 'recipient_not_linked' : 'missing_recipient_id';
      return res.status(400).json({
        ok: false,
        code,
        error: targetQuiz?.inviteCode
          ? 'У автора этого интерактива не привязан аккаунт Telegram.'
          : 'Не указан получатель подарка Telegram.'
      });
    }

    const senderName = sanitizeInvoiceText(body.senderName, 30, 'Гость');
    const quizTitle = sanitizeInvoiceText(body.quizTitle || targetQuiz?.title, 100, 'Интерактив');
    const message = sanitizeInvoiceText(body.message, 500, 'Без дополнительного текста, но с теплом!');
    const score = sanitizeInvoiceText(body.score, 120, '-');
    const rating = sanitizeInvoiceText(body.rating, 10, '5');

    const orderId = `gf_${crypto.randomBytes(6).toString('hex')}`;
    const order = {
      orderId,
      status: 'pending',
      createdAt: new Date().toISOString(),
      quizId,
      giftKey: resolvedGift.gift.key,
      giftId: resolvedGift.giftId,
      giftLabel: resolvedGift.gift.label,
      stars,
      recipient,
      senderName,
      quizTitle,
      score,
      rating,
      message
    };

    const invoiceTitle = sanitizeInvoiceText(resolvedGift.gift.label, 32, 'Подарок в Telegram');
    const invoiceDescription = sanitizeInvoiceText(
      `Подарок для ${formatRecipientShort(recipient)} (${quizTitle})`,
      255,
      'Подарок автору интерактива в Telegram'
    );

    try {
      const tgResponse = await fetchImpl(`https://api.telegram.org/bot${botToken}/createInvoiceLink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: invoiceTitle,
          description: invoiceDescription,
          payload: orderId,
          currency: 'XTR',
          prices: [
            {
              label: invoiceTitle,
              amount: stars
            }
          ]
        })
      });

      const tgData = await tgResponse.json().catch(() => null);
      if (!tgResponse.ok || !tgData?.ok || typeof tgData.result !== 'string') {
        return res.status(502).json({
          ok: false,
          code: 'invoice_creation_failed',
          error: 'Не удалось создать счёт на оплату звёздами в Telegram. Попробуйте позже.'
        });
      }

      const existingOrders = (await getOrders()) || {};
      const nextOrders = { ...existingOrders, [orderId]: order };
      const keys = Object.keys(nextOrders);
      if (keys.length > MAX_STORED_ORDERS) {
        const sorted = keys.sort((a, b) =>
          String(nextOrders[a]?.createdAt || '').localeCompare(String(nextOrders[b]?.createdAt || ''))
        );
        for (let i = 0; i < sorted.length - MAX_STORED_ORDERS; i += 1) {
          delete nextOrders[sorted[i]];
        }
      }
      await saveOrders(nextOrders);

      return res.status(200).json({
        ok: true,
        orderId,
        invoiceUrl: tgData.result,
        stars,
        gift: resolvedGift.gift.label,
        recipient
      });
    } catch {
      return res.status(502).json({
        ok: false,
        code: 'network_error',
        error: 'Не удалось связаться с Telegram Bot API для создания счёта.'
      });
    }
  };
}

const handler = createGiftInvoiceHandler();

export default handler;
export { createGiftInvoiceHandler };
