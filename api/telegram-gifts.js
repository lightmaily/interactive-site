import { getData } from './_storage.js';
import { getPublicTelegramGifts, resolveGiftRecipientForQuiz } from './_telegram-gifts.js';

function createTelegramGiftsHandler({ env = process.env, getQuizzes = () => getData('quizzes', []) } = {}) {
  return async function telegramGiftsHandler(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    }

    const quizId = String(req.query?.quizId || '').trim();
    let targetQuiz = null;
    if (quizId) {
      const quizzes = await getQuizzes();
      targetQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === quizId) || null : null;
    }

    const recipient = resolveGiftRecipientForQuiz(targetQuiz, env);
    const gifts = recipient ? getPublicTelegramGifts(env) : [];
    const available = Boolean(recipient && gifts.length > 0);

    return res.status(200).json({
      ok: true,
      available,
      recipient: available ? recipient : null,
      gifts: available ? gifts : []
    });
  };
}

const handler = createTelegramGiftsHandler();

export default handler;
export { createTelegramGiftsHandler };
