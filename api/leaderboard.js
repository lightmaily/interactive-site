import {
  getData,
  getLeaderboard,
  setLeaderboard,
  verifyAdminPasscode,
  extractAdminPasscode,
  withStorageLock
} from './_storage.js';
import { verifyTelegramInitData } from './telegram-auth.js';
import { normalizeTelegramUserId } from './_telegram-gifts.js';
import '../js/quiz-scoring-model.js';

function escapeTgHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function notifyAuthorNewLeader({ quiz, leaderEntry, verifiedTelegramUser, env = process.env, fetchImpl = fetch }) {
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const authorTgId = normalizeTelegramUserId(quiz?.authorTelegramId);
  if (!botToken || !authorTgId || !leaderEntry) return false;

  // Don't notify author about their own run
  if (verifiedTelegramUser?.telegramId && String(verifiedTelegramUser.telegramId) === authorTgId) {
    return false;
  }

  const ptsSuffix = Number(leaderEntry.points) > 0 ? ` (${Math.round(leaderEntry.points)} очков)` : '';
  const timeSuffix = typeof leaderEntry.durationSec === 'number' && Number.isFinite(leaderEntry.durationSec)
    ? ` ⚡ за ${leaderEntry.durationSec.toFixed(1)}с`
    : '';
  const text = [
    '<b>🏆 Новый лидер в вашем интерактиве!</b>',
    '',
    `<b>Квиз:</b> ${escapeTgHtml(quiz.title || 'Интерактив')}`,
    `<b>Игрок:</b> ${escapeTgHtml(leaderEntry.name || 'Гость')}`,
    `<b>Результат:</b> ${leaderEntry.score} из ${leaderEntry.total}${ptsSuffix}${timeSuffix}`
  ].join('\n');

  try {
    await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: authorTgId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    });
    return true;
  } catch {
    return false;
  }
}

function hasTelegramId(entry) {
  return entry?.telegramId !== undefined && entry?.telegramId !== null && String(entry.telegramId).trim().length > 0;
}

function getEntryPoints(entry) {
  const pts = Number(entry?.points);
  return Number.isFinite(pts) && pts > 0 ? Math.round(pts) : 0;
}

function sortEntries(list) {
  return [...list].sort((a, b) => {
    const scoreDiff = (Number(b?.score) || 0) - (Number(a?.score) || 0);
    if (scoreDiff !== 0) return scoreDiff;

    const pointsDiff = getEntryPoints(b) - getEntryPoints(a);
    if (pointsDiff !== 0) return pointsDiff;

    const aHasTime = typeof a?.durationSec === 'number' && Number.isFinite(a.durationSec) && a.durationSec >= 0;
    const bHasTime = typeof b?.durationSec === 'number' && Number.isFinite(b.durationSec) && b.durationSec >= 0;

    if (aHasTime && bHasTime) return a.durationSec - b.durationSec;
    if (aHasTime) return -1;
    if (bHasTime) return 1;
    return 0;
  });
}

function isBetterRun(candidate, prev) {
  const prevScore = Number(prev?.score) || 0;
  const candScore = Number(candidate?.score) || 0;
  if (candScore > prevScore) return { better: true, reason: 'score' };
  if (candScore < prevScore) return { better: false, reason: 'lower_score' };

  const prevPoints = getEntryPoints(prev);
  const candPoints = getEntryPoints(candidate);
  if (candPoints > prevPoints) return { better: true, reason: 'points' };
  if (candPoints < prevPoints) return { better: false, reason: 'lower_points' };

  const prevDur = typeof prev?.durationSec === 'number' && Number.isFinite(prev.durationSec) ? prev.durationSec : null;
  const candDur = typeof candidate?.durationSec === 'number' && Number.isFinite(candidate.durationSec) ? candidate.durationSec : null;
  if (candDur !== null && (prevDur === null || candDur < prevDur)) {
    return { better: true, reason: 'duration' };
  }
  return { better: false, reason: 'equal_or_slower' };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const quizId = req.query && String(req.query.quizId || '').trim();
    if (quizId) {
      const list = await getLeaderboard(quizId);
      return res.status(200).json({ leaderboard: sortEntries(list) });
    }

    const boards = await getData('leaderboards', {});
    const sortedBoards = {};
    if (boards && typeof boards === 'object') {
      for (const [key, list] of Object.entries(boards)) {
        sortedBoards[key] = Array.isArray(list) ? sortEntries(list) : [];
      }
    }
    return res.status(200).json({ leaderboards: sortedBoards });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = body.trim() ? JSON.parse(body) : {};
    } catch {
      return res.status(400).json({ error: 'Некорректный формат запроса' });
    }
  }

  if (req.method === 'POST') {
    const quizId = String(body.quizId || '').trim();
    const submittedName = String(body.name || '').trim().slice(0, 24);
    const date = String(body.date || '').trim() || new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    const mode = body.mode === 'speed' ? 'speed' : 'relaxed';
    const durationSec = typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec >= 0
      ? Math.round(body.durationSec * 10) / 10
      : null;

    if (!quizId) {
      return res.status(400).json({ error: 'quizId обязателен' });
    }

    const quizzes = await getData('quizzes', []);
    const storedQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === quizId) : null;

    let score = Math.max(0, Number(body.score) || 0);
    let total = Math.max(1, Number(body.total) || 10);
    let verifiedResult = null;
    let bonusFields = null;

    if (storedQuiz && Array.isArray(storedQuiz.questions) && storedQuiz.questions.length > 0) {
      total = storedQuiz.questions.length;
      if (Array.isArray(body.answers)) {
        verifiedResult = globalThis.QuizScoringModel.evaluateQuizSubmission(storedQuiz, body.answers);
        score = verifiedResult.correctCount;
        bonusFields = {
          points: verifiedResult.totalPoints,
          basePoints: verifiedResult.basePoints,
          speedBonus: verifiedResult.speedBonus,
          streakBonus: verifiedResult.streakBonus,
          bonusPoints: verifiedResult.totalBonus,
          maxStreak: verifiedResult.maxStreak,
          timedOutCount: verifiedResult.timedOutCount
        };
      } else {
        score = Math.min(score, total);
      }
    }

    let verifiedTelegramUser = null;
    if (typeof body.initData === 'string' && body.initData.trim().length > 0) {
      const tgResult = verifyTelegramInitData(body.initData);
      if (tgResult.ok) {
        verifiedTelegramUser = tgResult.user;
      }
    }

    let newTopLeader = null;
    const updatedList = await withStorageLock(`lb:${quizId}`, async () => {
      const list = [...(await getLeaderboard(quizId))];
      const prevTop = sortEntries(list)[0] || null;

      const buildMergedEntry = (prev, baseEntry, extraFields = {}) => {
        if (!prev) {
          return { ...baseEntry, ...extraFields };
        }
        const comparison = isBetterRun(baseEntry, prev);
        if (comparison.better) {
          const prevDur = typeof prev.durationSec === 'number' && Number.isFinite(prev.durationSec) ? prev.durationSec : null;
          return {
            ...baseEntry,
            mode: comparison.reason === 'duration' ? 'speed' : (baseEntry.durationSec !== null ? baseEntry.mode : (prev.mode || baseEntry.mode)),
            durationSec: baseEntry.durationSec !== null ? baseEntry.durationSec : prevDur,
            ...extraFields
          };
        }
        if (Object.keys(extraFields).length > 0) {
          return {
            ...prev,
            name: baseEntry.name,
            ...extraFields
          };
        }
        return prev;
      };

      if (verifiedTelegramUser) {
        const name = submittedName || verifiedTelegramUser.displayName || 'Гость';
        const tgFields = {
          telegramId: verifiedTelegramUser.telegramId,
          telegramUsername: verifiedTelegramUser.telegramUsername,
          source: 'telegram'
        };
        const idx = list.findIndex(
          item => hasTelegramId(item) && String(item.telegramId).trim() === verifiedTelegramUser.telegramId
        );
        const baseEntry = {
          name,
          score,
          total,
          date,
          mode,
          durationSec,
          ...(bonusFields || {})
        };

        if (idx !== -1) {
          list[idx] = buildMergedEntry(list[idx], baseEntry, tgFields);
        } else {
          list.push(buildMergedEntry(null, baseEntry, tgFields));
        }
      } else {
        const name = submittedName || 'Гость';
        const idx = list.findIndex(
          item => !hasTelegramId(item) && String(item?.name || '').toLowerCase() === name.toLowerCase()
        );
        const baseEntry = {
          name,
          score,
          total,
          date,
          mode,
          durationSec,
          ...(bonusFields || {})
        };

        if (idx !== -1) {
          list[idx] = buildMergedEntry(list[idx], baseEntry);
        } else {
          list.push(buildMergedEntry(null, baseEntry));
        }
      }

      const sorted = sortEntries(list).slice(0, 100);
      await setLeaderboard(quizId, sorted);

      const nextTop = sorted[0] || null;
      if (nextTop) {
        const isCurrentPlayerTop = verifiedTelegramUser
          ? String(nextTop.telegramId || '') === verifiedTelegramUser.telegramId
          : (!hasTelegramId(nextTop) && String(nextTop.name || '').toLowerCase() === (submittedName || 'Гость').toLowerCase());
        const strictlyImprovedTop = !prevTop || isBetterRun(nextTop, prevTop).better;
        if (isCurrentPlayerTop && strictlyImprovedTop) {
          newTopLeader = nextTop;
        }
      }
      return sorted;
    });

    if (newTopLeader && storedQuiz) {
      await notifyAuthorNewLeader({
        quiz: storedQuiz,
        leaderEntry: newTopLeader,
        verifiedTelegramUser
      });
    }

    return res.status(200).json({
      leaderboard: updatedList,
      ...(verifiedResult ? { verifiedResult } : {})
    });
  }

  if (req.method === 'DELETE') {
    if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
      return res.status(401).json({ error: 'Неверный пароль администратора' });
    }
    const quizId = String(body.quizId || '').trim();
    if (quizId) {
      await withStorageLock(`lb:${quizId}`, async () => {
        await setLeaderboard(quizId, []);
      });
    }
    return res.status(200).json({ ok: true, leaderboard: [] });
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}