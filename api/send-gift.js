import crypto from 'crypto';
import {
  getData,
  setData,
  verifyAdminPasscode,
  extractAdminPasscode,
  withStorageLock
} from './_storage.js';
import { verifyTelegramInitData } from './telegram-auth.js';
import { hashToken } from './invites.js';
import {
  resolveTelegramGiftByKey,
  resolveGiftRecipientForQuiz,
  normalizeTelegramUserId
} from './_telegram-gifts.js';

const MAX_INBOX_ITEMS_PER_QUIZ = 100;
const DEFAULT_GIFT_RATE_LIMIT_MS = 15000;
const GIFT_RATE_LIMIT_STORE = global.__COZY_GIFT_RATE_LIMIT__ || (global.__COZY_GIFT_RATE_LIMIT__ = new Map());

function getClientIp(req) {
  const headers = req?.headers;
  if (headers && typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (lower === 'x-forwarded-for' || lower === 'x-real-ip') {
        const raw = Array.isArray(v) ? v[0] : v;
        const first = String(raw || '').split(',')[0].trim();
        if (first) return first;
      }
    }
  }
  const remote = req?.socket?.remoteAddress;
  return typeof remote === 'string' && remote.trim() ? remote.trim() : '';
}

function checkGiftRateLimit(rateKey, windowMs, now = Date.now()) {
  if (!rateKey || !windowMs || windowMs <= 0) return { allowed: true, retryAfterSec: 0 };
  if (GIFT_RATE_LIMIT_STORE.size > 500) {
    for (const [k, ts] of GIFT_RATE_LIMIT_STORE.entries()) {
      if (now - ts >= windowMs) GIFT_RATE_LIMIT_STORE.delete(k);
    }
  }
  const prev = GIFT_RATE_LIMIT_STORE.get(rateKey);
  if (prev && now - prev < windowMs) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - prev)) / 1000)) };
  }
  GIFT_RATE_LIMIT_STORE.set(rateKey, now);
  return { allowed: true, retryAfterSec: 0 };
}

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeGiftFields(payload = {}) {
  const safe = payload && typeof payload === 'object' ? payload : {};
  const toText = (val, fallback) => {
    if (val === null || val === undefined) return fallback;
    const str = String(val).trim();
    return str || fallback;
  };

  return {
    senderName: toText(safe.senderName, 'Гость'),
    senderNameSubject: toText(safe.senderName, 'Гостя'),
    quizTitle: toText(safe.quizTitle, 'Без названия'),
    quizTitleSubject: toText(safe.quizTitle, 'Интерактив'),
    score: toText(safe.score, '-'),
    rating: toText(safe.rating, '5'),
    gift: toText(safe.gift, '☕ Какао'),
    message: toText(safe.message, 'Без текста')
  };
}

function formatResendEmail(payload, { fromEmail, toEmail }) {
  const fields = normalizeGiftFields(payload);
  const subject = `🎁 Новый подарок от ${fields.senderNameSubject} (${fields.rating}⭐) — ${fields.quizTitleSubject}`
    .replace(/[\r\n]+/g, ' ');

  const html = `
          <h2>Новый отзыв и подарок!</h2>
          <p><strong>Игрок:</strong> ${escapeHtml(fields.senderName)}</p>
          <p><strong>Интерактив:</strong> ${escapeHtml(fields.quizTitle)}</p>
          <p><strong>Результат:</strong> ${escapeHtml(fields.score)}</p>
          <p><strong>Оценка:</strong> ${escapeHtml(fields.rating)} / 5 ⭐</p>
          <p><strong>Подарок:</strong> ${escapeHtml(fields.gift)}</p>
          <p><strong>Сообщение:</strong> ${escapeHtml(fields.message)}</p>
        `;

  return {
    from: fromEmail,
    to: [toEmail],
    subject,
    html
  };
}

function formatTelegramGiftMessage(payload) {
  const fields = normalizeGiftFields(payload);
  return [
    '<b>🎁 Новый отзыв и подарок!</b>',
    '',
    `<b>Игрок:</b> ${escapeHtml(fields.senderName)}`,
    `<b>Интерактив:</b> ${escapeHtml(fields.quizTitle)}`,
    `<b>Результат:</b> ${escapeHtml(fields.score)}`,
    `<b>Оценка:</b> ${escapeHtml(fields.rating)} / 5 ⭐`,
    `<b>Подарок:</b> ${escapeHtml(fields.gift)}`,
    `<b>Сообщение:</b> ${escapeHtml(fields.message)}`
  ].join('\n');
}

function resolveTestGiftRecipientId(env = {}) {
  const candidates = [
    env?.TELEGRAM_GIFT_RECIPIENT_ID,
    env?.TELEGRAM_TEST_GIFT_RECIPIENT_ID,
    env?.TELEGRAM_ADMIN_CHAT_ID
  ];
  for (const raw of candidates) {
    const id = normalizeTelegramUserId(raw);
    if (id) return id;
  }
  return '';
}

function sanitizeTelegramErrorText(text, botToken = '') {
  let clean = String(text || '').trim();
  if (botToken) {
    clean = clean.split(botToken).join('[REDACTED]');
  }
  return clean.replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[REDACTED]').slice(0, 180);
}

function classifyTelegramGiftError(description, botToken = '') {
  const safeDesc = sanitizeTelegramErrorText(description, botToken);
  const lower = safeDesc.toLowerCase();

  if (lower.includes('balance') || lower.includes('not enough stars') || lower.includes('insufficient')) {
    return {
      code: 'balance_too_low',
      message: 'Недостаточно звёзд (Telegram Stars) на балансе бота для отправки подарка.'
    };
  }
  if (lower.includes('gift_id') || lower.includes('stargift_invalid') || lower.includes('gift not found')) {
    return {
      code: 'invalid_gift_id',
      message: 'Неверный или недоступный ID подарка (проверьте TELEGRAM_GIFTS_JSON / TELEGRAM_GIFT_ID).'
    };
  }
  if (lower.includes('privacy') || lower.includes('disallowed') || lower.includes('forbidden') || lower.includes('blocked')) {
    return {
      code: 'privacy_restricted',
      message: 'Получатель ограничил получение подарков в настройках приватности Telegram.'
    };
  }
  if (lower.includes('user_id') || lower.includes('peer_id') || lower.includes('chat not found') || lower.includes('user not found')) {
    return {
      code: 'invalid_recipient',
      message: 'Получатель подарка не найден или ещё не запускал бота в Telegram.'
    };
  }
  if (lower.includes('usage_limited') || lower.includes('sold out') || lower.includes('unavailable')) {
    return {
      code: 'gift_unavailable',
      message: 'Этот подарок сейчас недоступен или закончился в Telegram.'
    };
  }

  return {
    code: 'telegram_rejected',
    message: safeDesc
      ? `Telegram отклонил отправку подарка: ${safeDesc}`
      : 'Telegram отклонил отправку подарка.'
  };
}

function formatTelegramTestGiftText(payload) {
  const fields = normalizeGiftFields(payload);
  const base = `🎁 Подарок от ${fields.senderName}: ${fields.message}`;
  return base.replace(/[\r\n]+/g, ' ').trim().slice(0, 128);
}

function isUserCreatedQuiz(quiz) {
  if (!quiz || typeof quiz !== 'object') return false;
  return Boolean(quiz.inviteCode || normalizeTelegramUserId(quiz.authorTelegramId));
}

function resolveTelegramNotificationTarget(targetQuiz = null, env = {}) {
  if (isUserCreatedQuiz(targetQuiz)) {
    return {
      chatId: normalizeTelegramUserId(targetQuiz.authorTelegramId) || '',
      targetType: 'quiz_author',
      isUserQuiz: true
    };
  }
  return {
    chatId: String(env?.TELEGRAM_ADMIN_CHAT_ID || '').trim(),
    targetType: 'admin',
    isUserQuiz: false
  };
}

function buildGiftInboxEntry(payload = {}, quizId = '') {
  const fields = normalizeGiftFields(payload);
  return {
    id: `gift-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    quizId: String(quizId || payload.quizId || '').trim(),
    senderName: fields.senderName.slice(0, 60),
    quizTitle: fields.quizTitle.slice(0, 120),
    score: fields.score.slice(0, 180),
    rating: fields.rating.slice(0, 10),
    gift: fields.gift.slice(0, 80),
    giftType: String(payload.giftType || 'symbolic').trim().slice(0, 40),
    message: fields.message.slice(0, 500),
    createdAt: new Date().toISOString()
  };
}

function createSendGiftHandler({
  fetchImpl = fetch,
  env = process.env,
  getQuizzes = () => getData('quizzes', []),
  getInbox = () => getData('gifts_inbox', {}),
  saveInbox = (inbox) => setData('gifts_inbox', inbox),
  rateLimitMs = DEFAULT_GIFT_RATE_LIMIT_MS
} = {}) {
  return async function sendGiftHandler(req, res) {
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

    // Owner / Admin inbox listing for a specific quiz
    if (body.action === 'list_inbox') {
      const quizId = String(body.quizId || '').trim();
      if (!quizId) {
        return res.status(400).json({ ok: false, error: 'Не указан ID интерактива' });
      }

      const quizzes = await getQuizzes();
      const targetQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === quizId) || null : null;
      if (!targetQuiz) {
        return res.status(404).json({ ok: false, error: 'Интерактив не найден' });
      }

      const isAdmin = verifyAdminPasscode(extractAdminPasscode(req, body), env);
      const ownerToken = String(body.ownerToken || '').trim();
      const isTokenOwner = Boolean(
        targetQuiz.ownerTokenHash &&
        ownerToken &&
        targetQuiz.ownerTokenHash === hashToken(ownerToken)
      );

      let isTelegramOwner = false;
      if (typeof body.initData === 'string' && body.initData.trim().length > 0 && targetQuiz.authorTelegramId) {
        const tgResult = verifyTelegramInitData(body.initData, { botToken: env?.TELEGRAM_BOT_TOKEN });
        if (tgResult.ok && String(tgResult.user.telegramId) === String(targetQuiz.authorTelegramId)) {
          isTelegramOwner = true;
        }
      }

      if (!isAdmin && !isTokenOwner && !isTelegramOwner) {
        return res.status(403).json({ ok: false, error: 'Просматривать отзывы может только автор интерактива' });
      }

      const inbox = (await getInbox()) || {};
      const gifts = Array.isArray(inbox[quizId]) ? inbox[quizId] : [];
      return res.status(200).json({
        ok: true,
        quizId,
        gifts,
        authorTelegramLinked: Boolean(normalizeTelegramUserId(targetQuiz.authorTelegramId))
      });
    }

    const apiKey = String(env?.RESEND_API_KEY || '').trim();
    const toEmail = String(env?.GIFT_TO_EMAIL || env?.ADMIN_EMAIL || '').trim();
    const fromEmail = String(env?.RESEND_FROM_EMAIL || '').trim() || 'Cozy Quiz <onboarding@resend.dev>';

    const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
    const quizId = String(body.quizId || '').trim();
    let targetQuiz = null;
    if (quizId) {
      const quizzes = await getQuizzes();
      targetQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === quizId) || null : null;
    }

    const isTelegramRealGift = body.giftType === 'telegram_test_gift' || body.giftType === 'telegram_gift';
    let telegramGiftResult = null;

    // Rate-limit review/gift submissions per client IP + quizId to prevent Telegram/inbox spam
    const clientIp = getClientIp(req);
    if (clientIp && rateLimitMs > 0) {
      const rateCheck = checkGiftRateLimit(`${clientIp}:${quizId || 'global'}`, rateLimitMs);
      if (!rateCheck.allowed) {
        return res.status(429).json({
          ok: false,
          code: 'rate_limited',
          error: `Слишком частая отправка отзывов. Попробуйте снова через ${rateCheck.retryAfterSec} сек.`
        });
      }
    }

    if (isTelegramRealGift) {
      // Security: direct sendGift uses the bot's own Stars balance, so it is strictly admin-only.
      // Regular players must pay via /api/telegram-gift-invoice + Telegram Stars webhook.
      if (!verifyAdminPasscode(extractAdminPasscode(req, body), env)) {
        return res.status(403).json({
          ok: false,
          code: 'payment_required',
          error: 'Реальные подарки Telegram отправляются только после оплаты звёздами.'
        });
      }

      const requestedKey = body.giftKey || (body.giftType === 'telegram_test_gift' ? 'test_gift' : '');
      const resolvedGift = resolveTelegramGiftByKey(requestedKey, env);
      const recipient = resolveGiftRecipientForQuiz(targetQuiz, env);

      if (!botToken) {
        return res.status(400).json({
          ok: false,
          code: 'missing_bot_token',
          error: 'Не настроен TELEGRAM_BOT_TOKEN для отправки подарка Telegram.',
          telegramGift: { configured: false, ok: false, code: 'missing_bot_token' }
        });
      }
      if (!resolvedGift.found) {
        const hasAnyGifts = Boolean(
          String(env?.TELEGRAM_GIFTS_JSON || '').trim() ||
          String(env?.TELEGRAM_GIFT_ID || env?.TELEGRAM_TEST_GIFT_ID || '').trim()
        );
        const code = hasAnyGifts ? 'unknown_gift_key' : 'missing_gift_id';
        const errorMsg = hasAnyGifts
          ? 'Выбранный подарок Telegram не найден в каталоге сервера.'
          : 'Не настроены подарки Telegram (добавьте TELEGRAM_GIFTS_JSON или TELEGRAM_GIFT_ID в переменные окружения Vercel).';
        return res.status(400).json({
          ok: false,
          code,
          error: errorMsg,
          telegramGift: { configured: false, ok: false, code }
        });
      }
      if (!resolvedGift.giftId) {
        return res.status(400).json({
          ok: false,
          code: 'missing_gift_id',
          error: 'Не указан ID подарка (TELEGRAM_GIFTS_JSON или TELEGRAM_GIFT_ID).',
          telegramGift: { configured: false, ok: false, code: 'missing_gift_id', giftKey: resolvedGift.gift.key }
        });
      }
      if (!recipient) {
        const code = targetQuiz?.inviteCode ? 'recipient_not_linked' : 'missing_recipient_id';
        const errorMsg = targetQuiz?.inviteCode
          ? 'У автора этого интерактива не привязан аккаунт Telegram — отправка реального подарка недоступна.'
          : 'Не указан числовой получатель подарка (TELEGRAM_TEST_GIFT_RECIPIENT_ID или TELEGRAM_ADMIN_CHAT_ID).';
        return res.status(400).json({
          ok: false,
          code,
          error: errorMsg,
          telegramGift: { configured: false, ok: false, code, giftKey: resolvedGift.gift.key }
        });
      }

      try {
        const giftResponse = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendGift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: Number(recipient.telegramId),
            gift_id: resolvedGift.giftId,
            text: formatTelegramTestGiftText(body)
          })
        });
        const giftData = await giftResponse.json().catch(() => null);
        if (!giftResponse.ok || (giftData && giftData.ok === false)) {
          const classified = classifyTelegramGiftError(giftData?.description || `HTTP ${giftResponse.status}`, botToken);
          return res.status(502).json({
            ok: false,
            code: classified.code,
            error: classified.message,
            telegramGift: {
              configured: true,
              ok: false,
              giftKey: resolvedGift.gift.key,
              recipient,
              code: classified.code,
              error: classified.message
            }
          });
        }

        telegramGiftResult = {
          configured: true,
          ok: true,
          giftKey: resolvedGift.gift.key,
          giftId: resolvedGift.giftId,
          recipient
        };
      } catch {
        const msg = 'Не удалось связаться с Telegram Bot API (sendGift).';
        return res.status(502).json({
          ok: false,
          code: 'network_error',
          error: msg,
          telegramGift: { configured: true, ok: false, giftKey: resolvedGift.gift.key, code: 'network_error', error: msg }
        });
      }
    }

    const notificationTarget = resolveTelegramNotificationTarget(targetQuiz, env);
    const isUserQuiz = notificationTarget.isUserQuiz;

    // Privacy: user-created quizzes NEVER send copies to admin email or admin Telegram
    const resendConfigured = !isUserQuiz && Boolean(apiKey && toEmail);
    const telegramConfigured = Boolean(botToken && notificationTarget.chatId);

    // Save into per-quiz in-app gift inbox whenever quiz exists
    let inboxSaved = false;
    if (targetQuiz?.id) {
      try {
        await withStorageLock('gifts_inbox', async () => {
          const inbox = (await getInbox()) || {};
          const existingList = Array.isArray(inbox[targetQuiz.id]) ? inbox[targetQuiz.id] : [];
          const entry = buildGiftInboxEntry(body, targetQuiz.id);
          inbox[targetQuiz.id] = [entry, ...existingList].slice(0, MAX_INBOX_ITEMS_PER_QUIZ);
          await saveInbox(inbox);
        });
        inboxSaved = true;
      } catch {
        inboxSaved = false;
      }
    }

    if (!resendConfigured && !telegramConfigured) {
      if (isTelegramRealGift && telegramGiftResult?.ok) {
        return res.status(200).json({
          ok: true,
          giftType: body.giftType,
          telegramGift: telegramGiftResult,
          ...(inboxSaved ? { channels: { inbox: { configured: true, ok: true } } } : {})
        });
      }
      if (isUserQuiz && inboxSaved) {
        return res.status(200).json({
          ok: true,
          deliveredTo: 'inbox',
          channels: {
            resend: { configured: false, ok: false },
            telegram: { configured: false, ok: false, reason: 'author_not_linked' },
            inbox: { configured: true, ok: true }
          }
        });
      }
      return res.status(200).json({
        ok: true,
        simulated: true,
        note: 'Добавьте RESEND_API_KEY + GIFT_TO_EMAIL или TELEGRAM_BOT_TOKEN + TELEGRAM_ADMIN_CHAT_ID в переменные окружения Vercel для отправки уведомлений'
      });
    }

    const channels = {
      resend: { configured: resendConfigured, ok: false },
      telegram: { configured: telegramConfigured, ok: false, target: notificationTarget.targetType },
      ...(targetQuiz?.id ? { inbox: { configured: true, ok: inboxSaved } } : {})
    };

    const tasks = [];

    if (resendConfigured) {
      tasks.push(
        (async () => {
          try {
            const response = await fetchImpl('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(formatResendEmail(body, { fromEmail, toEmail }))
            });

            if (!response.ok) {
              channels.resend = {
                configured: true,
                ok: false,
                error: 'Ошибка Resend API'
              };
              return;
            }

            channels.resend = { configured: true, ok: true };
          } catch {
            channels.resend = {
              configured: true,
              ok: false,
              error: 'Не удалось связаться с Resend API'
            };
          }
        })()
      );
    }

    if (telegramConfigured) {
      tasks.push(
        (async () => {
          try {
            const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: notificationTarget.chatId,
                text: formatTelegramGiftMessage(body),
                parse_mode: 'HTML',
                disable_web_page_preview: true
              })
            });

            const data = await response.json().catch(() => null);
            if (!response.ok || (data && data.ok === false)) {
              channels.telegram = {
                configured: true,
                ok: false,
                target: notificationTarget.targetType,
                error: 'Ошибка Telegram API'
              };
              return;
            }

            channels.telegram = {
              configured: true,
              ok: true,
              target: notificationTarget.targetType
            };
          } catch {
            channels.telegram = {
              configured: true,
              ok: false,
              target: notificationTarget.targetType,
              error: 'Не удалось связаться с Telegram API'
            };
          }
        })()
      );
    }

    await Promise.all(tasks);

    const anyExternalSucceeded =
      (channels.resend.configured && channels.resend.ok) ||
      (channels.telegram.configured && channels.telegram.ok);
    const anySucceeded = anyExternalSucceeded || (isUserQuiz && inboxSaved);

    if (isTelegramRealGift && telegramGiftResult?.ok) {
      return res.status(200).json({
        ok: true,
        giftType: body.giftType,
        telegramGift: telegramGiftResult,
        channels
      });
    }

    if (anySucceeded) {
      return res.status(200).json({
        ok: true,
        deliveredTo: channels.telegram.ok ? notificationTarget.targetType : (inboxSaved ? 'inbox' : 'resend'),
        channels
      });
    }

    return res.status(502).json({
      ok: false,
      error: 'Не удалось отправить подарок ни по одному настроенному каналу',
      channels
    });
  };
}

const handler = createSendGiftHandler();

export default handler;
export {
  escapeHtml,
  formatResendEmail,
  formatTelegramGiftMessage,
  resolveTestGiftRecipientId,
  classifyTelegramGiftError,
  formatTelegramTestGiftText,
  isUserCreatedQuiz,
  resolveTelegramNotificationTarget,
  buildGiftInboxEntry,
  createSendGiftHandler
};
