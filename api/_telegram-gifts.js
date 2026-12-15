const DEFAULT_GIFT_KEY = 'default_gift';

function sanitizeText(value, maxLen, fallback = '') {
  const str = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  return (str || fallback).slice(0, maxLen);
}

function normalizeGiftKey(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (!/^[a-z0-9_-]{1,40}$/.test(raw)) return '';
  return raw;
}

function normalizeStars(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.floor(num);
}

function normalizeTelegramUserId(value) {
  const trimmed = String(value ?? '').trim().replace(/^tg:/i, '');
  if (!/^[1-9]\d*$/.test(trimmed)) return '';
  return trimmed;
}

function normalizeTelegramUsername(value) {
  const cleaned = String(value ?? '').trim().replace(/^@+/, '');
  if (!cleaned || !/^[A-Za-z0-9_]{3,64}$/.test(cleaned)) return null;
  return cleaned;
}

function parseExtraGiftsJson(rawJson) {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed)
      ? parsed
      : (parsed && typeof parsed === 'object'
        ? Object.entries(parsed).map(([key, val]) => ({ key, ...(val && typeof val === 'object' ? val : { giftId: val }) }))
        : []);

    const seen = new Set();
    const result = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const key = normalizeGiftKey(item.key);
      const giftId = String(item.giftId || item.id || '').trim().slice(0, 80);
      if (!key || !giftId || seen.has(key)) continue;
      seen.add(key);
      result.push({
        key,
        label: sanitizeText(item.label, 60, `🎁 Подарок (${key})`),
        description: sanitizeText(item.description, 160, 'Подарок автору прямо в Telegram.'),
        stars: normalizeStars(item.stars),
        giftId,
        configured: true
      });
    }
    return result;
  } catch {
    return [];
  }
}

function getTelegramGiftRegistry(env = process.env) {
  const extraGifts = parseExtraGiftsJson(env?.TELEGRAM_GIFTS_JSON);
  if (extraGifts.length > 0) {
    return extraGifts;
  }

  const singleGiftId = String(env?.TELEGRAM_GIFT_ID || env?.TELEGRAM_TEST_GIFT_ID || '').trim().slice(0, 80);
  if (!singleGiftId) {
    return [];
  }

  return [
    {
      key: DEFAULT_GIFT_KEY,
      label: sanitizeText(env?.TELEGRAM_GIFT_LABEL, 60, '🎁 Подарок в Telegram'),
      description: sanitizeText(env?.TELEGRAM_GIFT_DESCRIPTION, 160, 'Настоящий подарок автору прямо в Telegram.'),
      stars: normalizeStars(env?.TELEGRAM_GIFT_STARS ?? env?.TELEGRAM_TEST_GIFT_STARS),
      giftId: singleGiftId,
      configured: true
    }
  ];
}

function getPublicTelegramGifts(env = process.env) {
  return getTelegramGiftRegistry(env).map(({ giftId, ...publicFields }) => publicFields);
}

function resolveTelegramGiftByKey(rawKey, env = process.env) {
  const registry = getTelegramGiftRegistry(env);
  if (registry.length === 0) {
    return { found: false, gift: null, giftId: '' };
  }

  const normalized = normalizeGiftKey(rawKey);
  if (!normalized || normalized === 'telegram_test_gift' || normalized === 'test_gift' || normalized === DEFAULT_GIFT_KEY) {
    const matched = registry.find(item => item.key === normalized) || registry[0];
    return {
      found: true,
      gift: matched,
      giftId: matched.giftId || ''
    };
  }

  const matched = registry.find(item => item.key === normalized) || null;
  if (!matched) {
    return { found: false, gift: null, giftId: '' };
  }
  return {
    found: true,
    gift: matched,
    giftId: matched.giftId || ''
  };
}

function resolveServerDefaultRecipient(env = process.env) {
  const candidates = [
    env?.TELEGRAM_GIFT_RECIPIENT_ID,
    env?.TELEGRAM_TEST_GIFT_RECIPIENT_ID,
    env?.TELEGRAM_ADMIN_CHAT_ID
  ];
  let telegramId = '';
  for (const raw of candidates) {
    const id = normalizeTelegramUserId(raw);
    if (id) {
      telegramId = id;
      break;
    }
  }
  if (!telegramId) return null;

  const username = normalizeTelegramUsername(
    env?.TELEGRAM_GIFT_RECIPIENT_USERNAME || env?.TELEGRAM_TEST_GIFT_RECIPIENT_USERNAME
  );
  const displayName = sanitizeText(
    env?.TELEGRAM_GIFT_RECIPIENT_NAME || env?.TELEGRAM_TEST_GIFT_RECIPIENT_NAME,
    60,
    ''
  ) || (username ? `@${username}` : `Telegram #${telegramId}`);

  return {
    telegramId,
    username,
    displayName,
    source: 'server_default'
  };
}

function resolveGiftRecipientForQuiz(quiz = null, env = process.env) {
  if (quiz && typeof quiz === 'object') {
    const authorTgId = normalizeTelegramUserId(quiz.authorTelegramId);
    if (authorTgId) {
      const username = normalizeTelegramUsername(quiz.authorTelegramUsername);
      const displayName = sanitizeText(quiz.authorTelegramName || quiz.author, 60, '') ||
        (username ? `@${username}` : `Telegram #${authorTgId}`);
      return {
        telegramId: authorTgId,
        username,
        displayName,
        source: 'quiz_author'
      };
    }

    if (quiz.inviteCode) {
      return null;
    }

    const fallback = resolveServerDefaultRecipient(env);
    if (!fallback) return null;
    return {
      ...fallback,
      displayName: sanitizeText(
        env?.TELEGRAM_GIFT_RECIPIENT_NAME || env?.TELEGRAM_TEST_GIFT_RECIPIENT_NAME || quiz.author,
        60,
        fallback.displayName
      )
    };
  }

  return resolveServerDefaultRecipient(env);
}

export {
  DEFAULT_GIFT_KEY,
  normalizeGiftKey,
  normalizeTelegramUserId,
  normalizeTelegramUsername,
  parseExtraGiftsJson,
  getTelegramGiftRegistry,
  getPublicTelegramGifts,
  resolveTelegramGiftByKey,
  resolveServerDefaultRecipient,
  resolveGiftRecipientForQuiz
};
