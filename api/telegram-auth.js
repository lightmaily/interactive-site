import crypto from 'crypto';

const DEFAULT_MAX_AGE_SEC = 86400;
const DEFAULT_CLOCK_SKEW_SEC = 60;
const MAX_DISPLAY_NAME_LEN = 24;

function sanitizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').slice(0, 64);
  return cleaned || null;
}

function formatTelegramDisplayName(user) {
  if (!user || typeof user !== 'object') return 'Гость';

  const firstName = typeof user.first_name === 'string' ? user.first_name.trim() : '';
  const lastName = typeof user.last_name === 'string' ? user.last_name.trim() : '';
  const fullName = [firstName, lastName].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (fullName) {
    return fullName.slice(0, MAX_DISPLAY_NAME_LEN).trim() || 'Гость';
  }

  const username = sanitizeUsername(user.username);
  if (username) {
    return `@${username}`.slice(0, MAX_DISPLAY_NAME_LEN);
  }

  return 'Гость';
}

function verifyTelegramInitData(initData, options = {}) {
  const rawToken = options.botToken !== undefined ? options.botToken : process.env.TELEGRAM_BOT_TOKEN;
  const botToken = String(rawToken ?? '').trim();
  if (!botToken) {
    return {
      ok: false,
      code: 'BOT_TOKEN_MISSING',
      error: 'Telegram авторизация не настроена на сервере'
    };
  }

  if (typeof initData !== 'string' || !initData.trim()) {
    return {
      ok: false,
      code: 'INIT_DATA_MISSING',
      error: 'Отсутствуют данные авторизации Telegram'
    };
  }

  const params = new URLSearchParams(initData);
  const hash = (params.get('hash') || '').trim();
  if (!/^[0-9a-f]{64}$/i.test(hash)) {
    return {
      ok: false,
      code: 'INVALID_HASH',
      error: 'Недействительная подпись Telegram'
    };
  }

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push([key, value]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const expectedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest();

  const providedHash = Buffer.from(hash, 'hex');
  if (expectedHash.length !== providedHash.length || !crypto.timingSafeEqual(expectedHash, providedHash)) {
    return {
      ok: false,
      code: 'INVALID_HASH',
      error: 'Недействительная подпись Telegram'
    };
  }

  const authDateRaw = (params.get('auth_date') || '').trim();
  if (!/^\d+$/.test(authDateRaw)) {
    return {
      ok: false,
      code: 'INVALID_AUTH_DATE',
      error: 'Некорректная дата авторизации Telegram'
    };
  }
  const authDate = Number(authDateRaw);
  if (!Number.isSafeInteger(authDate) || authDate <= 0) {
    return {
      ok: false,
      code: 'INVALID_AUTH_DATE',
      error: 'Некорректная дата авторизации Telegram'
    };
  }

  const nowSec = typeof options.nowSec === 'number' && Number.isFinite(options.nowSec)
    ? options.nowSec
    : Math.floor(Date.now() / 1000);
  const maxAgeSec = typeof options.maxAgeSec === 'number' && Number.isFinite(options.maxAgeSec) && options.maxAgeSec > 0
    ? options.maxAgeSec
    : DEFAULT_MAX_AGE_SEC;
  const clockSkewSec = typeof options.clockSkewSec === 'number' && Number.isFinite(options.clockSkewSec) && options.clockSkewSec >= 0
    ? options.clockSkewSec
    : DEFAULT_CLOCK_SKEW_SEC;

  if (authDate > nowSec + clockSkewSec) {
    return {
      ok: false,
      code: 'AUTH_DATE_FUTURE',
      error: 'Некорректная дата авторизации Telegram'
    };
  }

  if (nowSec - authDate > maxAgeSec) {
    return {
      ok: false,
      code: 'AUTH_DATE_EXPIRED',
      error: 'Сессия Telegram устарела. Откройте приложение заново.'
    };
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    return {
      ok: false,
      code: 'INVALID_USER',
      error: 'Отсутствуют данные пользователя Telegram'
    };
  }

  let parsedUser;
  try {
    parsedUser = JSON.parse(userRaw);
  } catch {
    return {
      ok: false,
      code: 'INVALID_USER',
      error: 'Некорректные данные пользователя Telegram'
    };
  }

  if (!parsedUser || typeof parsedUser !== 'object') {
    return {
      ok: false,
      code: 'INVALID_USER',
      error: 'Некорректные данные пользователя Telegram'
    };
  }

  const rawId = parsedUser.id;
  const hasValidId =
    (typeof rawId === 'number' && Number.isFinite(rawId)) ||
    (typeof rawId === 'string' && rawId.trim().length > 0);
  if (!hasValidId) {
    return {
      ok: false,
      code: 'INVALID_USER',
      error: 'Отсутствует идентификатор пользователя Telegram'
    };
  }

  const telegramId = String(rawId).trim();
  const telegramUsername = sanitizeUsername(parsedUser.username);
  const firstName = typeof parsedUser.first_name === 'string' ? parsedUser.first_name.trim() : '';
  const lastName = typeof parsedUser.last_name === 'string' ? parsedUser.last_name.trim() : '';
  const displayName = formatTelegramDisplayName(parsedUser);

  return {
    ok: true,
    user: {
      telegramId,
      telegramUsername,
      displayName,
      firstName,
      lastName
    },
    authDate
  };
}

function getConfiguredBotUsername() {
  const raw = String(process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@+/, '');
  return raw || null;
}

function isTelegramAdminUser(user, env = process.env) {
  if (!user || typeof user !== 'object') return false;

  const userId = String(user.telegramId ?? user.id ?? '').trim().replace(/^tg:/i, '');
  if (/^[1-9]\d*$/.test(userId)) {
    const idCandidates = [
      env?.TELEGRAM_ADMIN_CHAT_ID,
      env?.TELEGRAM_GIFT_RECIPIENT_ID,
      env?.TELEGRAM_TEST_GIFT_RECIPIENT_ID
    ];
    for (const rawId of idCandidates) {
      const cleaned = String(rawId || '').trim().replace(/^tg:/i, '');
      if (/^[1-9]\d*$/.test(cleaned) && cleaned === userId) {
        return true;
      }
    }
  }

  const username = sanitizeUsername(user.telegramUsername ?? user.username);
  if (username) {
    const lowerUser = username.toLowerCase();
    const usernameCandidates = [
      env?.TELEGRAM_ADMIN_USERNAME,
      env?.ADMIN_TELEGRAM_USERNAME,
      env?.TELEGRAM_GIFT_RECIPIENT_USERNAME,
      env?.TELEGRAM_TEST_GIFT_RECIPIENT_USERNAME
    ];
    for (const rawName of usernameCandidates) {
      const cleaned = sanitizeUsername(rawName);
      if (cleaned && cleaned.toLowerCase() === lowerUser) {
        return true;
      }
    }
  }

  return false;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = body.trim() ? JSON.parse(body) : {};
    } catch {
      return res.status(400).json({ ok: false, error: 'Некорректный формат запроса' });
    }
  }

  if (!body || typeof body !== 'object' || typeof body.initData !== 'string' || !body.initData.trim()) {
    return res.status(400).json({ ok: false, error: 'initData обязателен' });
  }

  const result = verifyTelegramInitData(body.initData);
  if (!result.ok) {
    const status = result.code === 'BOT_TOKEN_MISSING' ? 503 : 401;
    return res.status(status).json({ ok: false, error: result.error });
  }

  const isAdmin = isTelegramAdminUser(result.user);
  return res.status(200).json({
    ok: true,
    botUsername: getConfiguredBotUsername(),
    ...(isAdmin ? { isAdmin: true } : {}),
    user: {
      telegramId: result.user.telegramId,
      telegramUsername: result.user.telegramUsername,
      displayName: result.user.displayName
    }
  });
}

export {
  formatTelegramDisplayName,
  verifyTelegramInitData,
  isTelegramAdminUser
};
