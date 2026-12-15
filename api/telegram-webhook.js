import crypto from 'crypto';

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

function createWebhookHandler({ fetchImpl = fetch, env = process.env } = {}) {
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

    const message = update.message;
    const chatId = message?.chat?.id;
    const text = message?.text;

    if (chatId === undefined || chatId === null || typeof text !== 'string') {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const parsed = parseStartCommand(text);
    if (!parsed.isStart) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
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
  buildStartReply,
  createWebhookHandler
};
