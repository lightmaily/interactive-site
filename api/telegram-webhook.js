import crypto from 'crypto';
import { getData, setData } from './_storage.js';
import { classifyTelegramGiftError, formatTelegramTestGiftText } from './send-gift.js';
import { normalizeTelegramUsername } from './_telegram-gifts.js';
import { isTelegramAdminUser } from './telegram-auth.js';

function verifyWebhookSecret(headerValue, expectedSecret) {
  if (typeof headerValue !== 'string' || typeof expectedSecret !== 'string') {
    return false;
  }
  const actual = headerValue;
  const expected = expectedSecret;
  if (!actual || !expected) {
    return false;
  }
  const actualBuf = Buffer.from(actual, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function normalizeMiniAppUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return parsed.toString().replace(/\/+$/, '');
}

function normalizeBotUsername(rawUsername) {
  if (typeof rawUsername !== 'string') return null;
  const cleaned = rawUsername.trim().replace(/^@+/, '');
  if (!cleaned || !/^[A-Za-z0-9_]{1,64}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function parseStartCommand(text) {
  if (typeof text !== 'string') {
    return { isStart: false, quizId: null };
  }
  const trimmed = text.trim();
  const match = trimmed.match(/^\/start(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]+))?$/i);
  if (!match) {
    return { isStart: false, quizId: null };
  }

  const rawArg = (match[1] || '').trim();
  if (!rawArg) {
    return { isStart: true, quizId: null };
  }

  const firstToken = rawArg.split(/\s+/)[0] || '';
  let decoded = firstToken;
  try {
    decoded = decodeURIComponent(firstToken);
  } catch {
    decoded = firstToken;
  }

  const normalized = decoded.trim().replace(/^quiz_/i, '').trim();
  return {
    isStart: true,
    quizId: normalized || null
  };
}

function parseLinkStartToken(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  const match = trimmed.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+link_([A-Za-z0-9_-]{8,64})(?:\s|$)/i);
  return match ? match[1] : null;
}

function buildStartReply({ quizId = null, miniAppUrl = '', botUsername = '' } = {}) {
  const normalizedUrl = normalizeMiniAppUrl(miniAppUrl);
  const normalizedBot = normalizeBotUsername(botUsername);
  const cleanQuizId = typeof quizId === 'string' && quizId.trim() ? quizId.trim() : null;

  let button = null;
  if (normalizedUrl) {
    button = cleanQuizId
      ? {
          text: '✨ Открыть интерактив',
          web_app: { url: `${normalizedUrl}/quiz/${encodeURIComponent(cleanQuizId)}` }
        }
      : {
          text: '✨ Открыть интерактивы',
          web_app: { url: normalizedUrl }
        };
  } else if (normalizedBot) {
    button = cleanQuizId
      ? {
          text: '✨ Открыть интерактив',
          url: `https://t.me/${normalizedBot}?startapp=${encodeURIComponent(cleanQuizId)}`
        }
      : {
          text: '✨ Открыть интерактивы',
          url: `https://t.me/${normalizedBot}`
        };
  }

  let text;
  if (button) {
    text = cleanQuizId
      ? 'Привет! ✨ Нажми на кнопку ниже, чтобы открыть этот уютный интерактив и зажечь гирлянду.'
      : 'Привет! 🍂 Добро пожаловать в «Уютные интерактивы»! Нажми на кнопку ниже, чтобы выбрать квиз и зажечь праздничную гирлянду.';
  } else {
    text = cleanQuizId
      ? 'Привет! ✨ Добро пожаловать в «Уютные интерактивы»!'
      : 'Привет! 🍂 Добро пожаловать в «Уютные интерактивы»!';
  }

  const reply = { text };
  if (button) {
    reply.reply_markup = {
      inline_keyboard: [[button]]
    };
  }
  return reply;
}

function getHeaderCaseInsensitive(headers, targetName) {
  if (!headers || typeof headers !== 'object') return undefined;
  const lower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

function formatRecipientSummary(recipient) {
  if (!recipient) return '';
  const name = String(recipient.displayName || '').trim();
  const handle = recipient.username ? `@${String(recipient.username).replace(/^@+/, '')}` : '';
  if (name && handle && name !== handle) return `${name} (${handle})`;
  return handle || name || `tg:${recipient.telegramId}`;
}

function createWebhookHandler({
  fetchImpl = fetch,
  env = process.env,
  getOrders = () => getData('gift_orders', {}),
  saveOrders = (orders) => setData('gift_orders', orders),
  getLinkTokens = () => getData('telegram_link_tokens', {}),
  saveLinkTokens = (tokens) => setData('telegram_link_tokens', tokens),
  getQuizzes = () => getData('quizzes', []),
  saveQuizzes = (quizzes) => setData('quizzes', quizzes)
} = {}) {
  return async function telegramWebhookHandler(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    }

    const expectedSecret = String(env?.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!expectedSecret) {
      return res.status(503).json({ ok: false, error: 'Telegram webhook не настроен на сервере' });
    }

    const headerSecret = getHeaderCaseInsensitive(req.headers, 'x-telegram-bot-api-secret-token');
    if (!verifyWebhookSecret(headerSecret, expectedSecret)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    let update = req.body;
    if (typeof update === 'string') {
      try {
        update = update.trim() ? JSON.parse(update) : {};
      } catch {
        return res.status(400).json({ ok: false, error: 'Некорректный формат запроса' });
      }
    }

    if (!update || typeof update !== 'object' || Array.isArray(update)) {
      return res.status(400).json({ ok: false, error: 'Некорректный формат запроса' });
    }

    const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();

    // 1. Handle Telegram Stars pre_checkout_query (must answer within 10s)
    if (update.pre_checkout_query && typeof update.pre_checkout_query === 'object') {
      if (!botToken) {
        return res.status(503).json({ ok: false, error: 'Telegram бот не настроен на сервере' });
      }
      const query = update.pre_checkout_query;
      const orderId = String(query.invoice_payload || '').trim();
      const orders = (await getOrders()) || {};
      const order = orderId ? orders[orderId] : null;

      const isValidOrder = Boolean(
        order &&
        order.status === 'pending' &&
        order.giftId &&
        order.recipient?.telegramId &&
        query.currency === 'XTR' &&
        Number(query.total_amount) === Number(order.stars)
      );

      try {
        await fetchImpl(`https://api.telegram.org/bot${botToken}/answerPreCheckoutQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            isValidOrder
              ? { pre_checkout_query_id: query.id, ok: true }
              : {
                  pre_checkout_query_id: query.id,
                  ok: false,
                  error_message: 'Счёт на подарок устарел или уже оплачен. Попробуйте открыть его заново.'
                }
          )
        });
        return res.status(200).json({ ok: true, preCheckoutApproved: isValidOrder, orderId });
      } catch {
        return res.status(502).json({ ok: false, error: 'Не удалось ответить на pre_checkout_query' });
      }
    }

    const message = update.message;

    // 2. Handle Telegram Stars successful_payment -> sendGift (with auto-refund on failure)
    if (message?.successful_payment && typeof message.successful_payment === 'object') {
      if (!botToken) {
        return res.status(503).json({ ok: false, error: 'Telegram бот не настроен на сервере' });
      }
      const payment = message.successful_payment;
      const orderId = String(payment.invoice_payload || '').trim();
      const chargeId = String(payment.telegram_payment_charge_id || '').trim();
      const payerId = message.from?.id;
      const payerChatId = message.chat?.id ?? payerId;

      const orders = (await getOrders()) || {};
      const order = orderId ? orders[orderId] : null;

      if (!order) {
        return res.status(200).json({ ok: true, ignored: true, reason: 'unknown_order' });
      }

      if (order.status === 'fulfilled') {
        return res.status(200).json({ ok: true, alreadyFulfilled: true, orderId });
      }

      const recipientLabel = formatRecipientSummary(order.recipient);

      let giftDelivered = false;
      let failureReason = '';
      try {
        const giftRes = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendGift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: Number(order.recipient.telegramId),
            gift_id: order.giftId,
            text: formatTelegramTestGiftText({
              senderName: order.senderName,
              quizTitle: order.quizTitle,
              message: order.message
            })
          })
        });
        const giftData = await giftRes.json().catch(() => null);
        if (giftRes.ok && (!giftData || giftData.ok !== false)) {
          giftDelivered = true;
        } else {
          failureReason = classifyTelegramGiftError(giftData?.description || `HTTP ${giftRes.status}`, botToken).message;
        }
      } catch {
        failureReason = 'Не удалось связаться с Telegram Bot API при отправке подарка.';
      }

      if (giftDelivered) {
        orders[orderId] = {
          ...order,
          status: 'fulfilled',
          chargeId,
          fulfilledAt: new Date().toISOString()
        };
        await saveOrders(orders);

        if (payerChatId) {
          await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: payerChatId,
              text: `🎁 Подарок «${order.giftLabel}» успешно доставлен получателю ${recipientLabel}! Спасибо за тепло ✨`
            })
          }).catch(() => {});
        }

        return res.status(200).json({ ok: true, fulfilled: true, orderId });
      }

      // Automatic refund if sendGift failed after Stars payment
      let refunded = false;
      if (payerId && chargeId) {
        try {
          const refundRes = await fetchImpl(`https://api.telegram.org/bot${botToken}/refundStarPayment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_id: Number(payerId),
              telegram_payment_charge_id: chargeId
            })
          });
          const refundData = await refundRes.json().catch(() => null);
          refunded = Boolean(refundRes.ok && (!refundData || refundData.ok !== false));
        } catch {
          refunded = false;
        }
      }

      orders[orderId] = {
        ...order,
        status: refunded ? 'refunded' : 'failed',
        chargeId,
        error: failureReason,
        updatedAt: new Date().toISOString()
      };
      await saveOrders(orders);

      if (payerChatId) {
        const refundNote = refunded
          ? `Звёзды (${order.stars} ⭐) автоматически возвращены на ваш баланс.`
          : 'Напишите автору бота для возврата звёзд.';
        await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: payerChatId,
            text: `⚠️ Не удалось доставить подарок «${order.giftLabel}»: ${failureReason} ${refundNote}`
          })
        }).catch(() => {});
      }

      return res.status(200).json({ ok: true, fulfilled: false, refunded, orderId });
    }

    const chatId = message?.chat?.id;
    const text = message?.text;

    if (chatId === undefined || chatId === null || typeof text !== 'string') {
      return res.status(200).json({ ok: true, ignored: true });
    }

    // 3. Handle /start link_<token> to bind a web-created quiz to the author's Telegram account
    const linkToken = parseLinkStartToken(text);
    if (linkToken) {
      if (!botToken) {
        return res.status(503).json({ ok: false, error: 'Telegram бот не настроен на сервере' });
      }

      const fromUser = message?.from || {};
      const telegramId = fromUser?.id ? String(fromUser.id) : '';
      const telegramUsername = normalizeTelegramUsername(fromUser?.username);
      const displayName = [fromUser?.first_name, fromUser?.last_name]
        .filter(Boolean)
        .join(' ')
        .trim()
        .slice(0, 60) || (telegramUsername ? `@${telegramUsername}` : null);

      const tokens = (await getLinkTokens()) || {};
      const record = tokens[linkToken];
      const now = Date.now();

      let replyPayload;
      let linked = false;
      let linkedQuizId = null;

      if (!record || !record.quizId || Number(record.expiresAt) <= now || !telegramId) {
        replyPayload = {
          text: '⏳ Ссылка для привязки устарела или уже использована. Откройте вкладку «Мои квизы» на сайте и нажмите «Подключить Telegram» ещё раз.'
        };
      } else {
        const quizzes = (await getQuizzes()) || [];
        const qIdx = Array.isArray(quizzes) ? quizzes.findIndex(q => q && q.id === record.quizId) : -1;
        if (qIdx === -1) {
          delete tokens[linkToken];
          await saveLinkTokens(tokens);
          replyPayload = {
            text: '🕯️ Интерактив по этой ссылке не найден — возможно, он был удалён.'
          };
        } else {
          quizzes[qIdx] = {
            ...quizzes[qIdx],
            authorTelegramId: telegramId,
            authorTelegramUsername: telegramUsername || null,
            authorTelegramName: displayName || quizzes[qIdx].author || null,
            updatedAt: new Date().toISOString()
          };
          await saveQuizzes(quizzes);
          delete tokens[linkToken];
          await saveLinkTokens(tokens);

          linked = true;
          linkedQuizId = quizzes[qIdx].id;
          const safeTitle = String(quizzes[qIdx].title || record.quizTitle || 'ваш интерактив').trim();
          const startReply = buildStartReply({
            quizId: linkedQuizId,
            miniAppUrl: env?.TELEGRAM_MINI_APP_URL,
            botUsername: env?.TELEGRAM_BOT_USERNAME
          });

          replyPayload = {
            text: `✅ Готово! Telegram успешно привязан к интерактиву «${safeTitle}».\n\nТеперь:\n• все отзывы и подарки от игроков будут приходить прямо сюда;\n• игроки смогут дарить вам реальные подарки в Telegram;\n• вы сможете редактировать интерактив с любого устройства во вкладке «Мои квизы».`,
            ...(startReply.reply_markup ? { reply_markup: startReply.reply_markup } : {})
          };
        }
      }

      try {
        const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            ...replyPayload
          })
        });
        const responseData = await response.json().catch(() => null);
        if (!response.ok || (responseData && responseData.ok === false)) {
          return res.status(502).json({ ok: false, error: 'Не удалось отправить ответ в Telegram' });
        }
        return res.status(200).json({ ok: true, linked, quizId: linkedQuizId });
      } catch {
        return res.status(502).json({ ok: false, error: 'Не удалось связаться с Telegram API' });
      }
    }

    // 3.5 Handle /admin strictly for the configured admin Telegram user (silently ignored for everyone else)
    if (/^\/admin(?:@[A-Za-z0-9_]+)?$/i.test(text.trim())) {
      const sender = message?.from || {};
      const isAdminSender = isTelegramAdminUser(
        { telegramId: sender.id, telegramUsername: sender.username },
        env
      );
      if (!isAdminSender) {
        return res.status(200).json({ ok: true, ignored: true });
      }
      if (!botToken) {
        return res.status(503).json({ ok: false, error: 'Telegram бот не настроен на сервере' });
      }
      const miniAppUrl = normalizeMiniAppUrl(env?.TELEGRAM_MINI_APP_URL);
      const replyPayload = miniAppUrl
        ? {
            text: '⚙️ Админ-панель «Уютных интерактивов». Нажмите кнопку ниже, чтобы открыть управление квизами и промокодами:',
            reply_markup: {
              inline_keyboard: [[{
                text: '⚙️ Открыть админ-панель',
                web_app: { url: `${miniAppUrl}/admin.html` }
              }]]
            }
          }
        : {
            text: '⚙️ Админ-доступ подтверждён! Добавьте TELEGRAM_MINI_APP_URL в Vercel, чтобы открывать /admin.html по кнопке прямо из бота.'
          };
      try {
        const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, ...replyPayload })
        });
        const responseData = await response.json().catch(() => null);
        if (!response.ok || (responseData && responseData.ok === false)) {
          return res.status(502).json({ ok: false, error: 'Не удалось отправить ответ в Telegram' });
        }
        return res.status(200).json({ ok: true, adminMenu: true });
      } catch {
        return res.status(502).json({ ok: false, error: 'Не удалось связаться с Telegram API' });
      }
    }

    const parsed = parseStartCommand(text);
    if (!parsed.isStart) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    if (!botToken) {
      return res.status(503).json({ ok: false, error: 'Telegram бот не настроен на сервере' });
    }

    const reply = buildStartReply({
      quizId: parsed.quizId,
      miniAppUrl: env?.TELEGRAM_MINI_APP_URL,
      botUsername: env?.TELEGRAM_BOT_USERNAME
    });

    try {
      const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          ...reply
        })
      });

      const responseData = await response.json().catch(() => null);
      if (!response.ok || (responseData && responseData.ok === false)) {
        return res.status(502).json({ ok: false, error: 'Не удалось отправить ответ в Telegram' });
      }

      return res.status(200).json({
        ok: true,
        replied: true,
        quizId: parsed.quizId
      });
    } catch {
      return res.status(502).json({ ok: false, error: 'Не удалось связаться с Telegram API' });
    }
  };
}

const handler = createWebhookHandler();

export default handler;
export {
  verifyWebhookSecret,
  normalizeMiniAppUrl,
  normalizeBotUsername,
  parseStartCommand,
  parseLinkStartToken,
  buildStartReply,
  createWebhookHandler
};
