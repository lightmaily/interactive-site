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

function createSendGiftHandler({ fetchImpl = fetch, env = process.env } = {}) {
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

    const apiKey = String(env?.RESEND_API_KEY || '').trim();
    const toEmail = String(env?.GIFT_TO_EMAIL || env?.ADMIN_EMAIL || '').trim();
    const fromEmail = String(env?.RESEND_FROM_EMAIL || '').trim() || 'Cozy Quiz <onboarding@resend.dev>';

    const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
    const adminChatId = String(env?.TELEGRAM_ADMIN_CHAT_ID || '').trim();

    const resendConfigured = Boolean(apiKey && toEmail);
    const telegramConfigured = Boolean(botToken && adminChatId);

    if (!resendConfigured && !telegramConfigured) {
      return res.status(200).json({
        ok: true,
        simulated: true,
        note: 'Добавьте RESEND_API_KEY + GIFT_TO_EMAIL или TELEGRAM_BOT_TOKEN + TELEGRAM_ADMIN_CHAT_ID в переменные окружения Vercel для отправки уведомлений'
      });
    }

    const channels = {
      resend: { configured: resendConfigured, ok: false },
      telegram: { configured: telegramConfigured, ok: false }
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
                chat_id: adminChatId,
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
                error: 'Ошибка Telegram API'
              };
              return;
            }

            channels.telegram = { configured: true, ok: true };
          } catch {
            channels.telegram = {
              configured: true,
              ok: false,
              error: 'Не удалось связаться с Telegram API'
            };
          }
        })()
      );
    }

    await Promise.all(tasks);

    const anySucceeded =
      (channels.resend.configured && channels.resend.ok) ||
      (channels.telegram.configured && channels.telegram.ok);

    if (anySucceeded) {
      return res.status(200).json({ ok: true, channels });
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
  createSendGiftHandler
};
