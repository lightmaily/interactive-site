import crypto from 'crypto';
import {
  getData,
  setData,
  getLeaderboard,
  setLeaderboard,
  getStorageStatus,
  verifyAdminPasscode,
  extractAdminPasscode,
  withStorageLock
} from './_storage.js';
import '../js/quiz-scoring-model.js';
import { verifyTelegramInitData } from './telegram-auth.js';
import { normalizeTelegramUserId, normalizeTelegramUsername } from './_telegram-gifts.js';
import {
  hashToken,
  isInviteRevoked,
  normalizeInviteRecord,
  findMatchingClaim,
  verifyTelegramBindingForInvite
} from './invites.js';

const TELEGRAM_LINK_TOKEN_TTL_MS = 30 * 60 * 1000;

function sanitizeQuestionImageUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeQuizPayload(rawQuiz, existingQuiz = null, { verifiedTelegramUser = null, isAdmin = false } = {}) {
  const title = String(rawQuiz.title || '').trim().slice(0, 120);
  const badge = String(rawQuiz.badge || '🍂 Осенний вечер').trim().slice(0, 50);
  const description = String(rawQuiz.description || '').trim().slice(0, 400);
  const author = String(rawQuiz.author || (existingQuiz && existingQuiz.author) || 'Iakov').trim().slice(0, 40);
  const timerSeconds = globalThis.QuizScoringModel.normalizeTimerSeconds(
    rawQuiz.timerSeconds !== undefined ? rawQuiz.timerSeconds : (existingQuiz ? existingQuiz.timerSeconds : 0)
  );

  if (!title || !description) {
    return { error: 'Заполните название и описание интерактива' };
  }

  const rawQuestions = Array.isArray(rawQuiz.questions) ? rawQuiz.questions : [];
  if (rawQuestions.length < 3 || rawQuestions.length > 30) {
    return { error: 'Количество вопросов должно быть от 3 до 30' };
  }

  const questions = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const item = rawQuestions[i] || {};
    const q = String(item.q || '').trim().slice(0, 240);
    const opts = Array.isArray(item.options) ? item.options.map(o => String(o || '').trim().slice(0, 120)) : [];
    const correct = Number(item.correct);

    if (
      !q ||
      opts.length < 2 ||
      opts.length > 6 ||
      opts.some(o => !o) ||
      !Number.isInteger(correct) ||
      correct < 0 ||
      correct >= opts.length
    ) {
      return { error: `Проверьте заполнение вопроса #${i + 1} (нужно от 2 до 6 непустых вариантов)` };
    }
    const explanation = String(item.explanation || '').trim().slice(0, 260);
    const imageUrl = sanitizeQuestionImageUrl(item.imageUrl);
    const normalizedQ = { q, options: opts, correct };
    if (explanation) normalizedQ.explanation = explanation;
    if (imageUrl) normalizedQ.imageUrl = imageUrl;
    questions.push(normalizedQ);
  }

  let authorTelegramId = existingQuiz?.authorTelegramId || null;
  let authorTelegramUsername = existingQuiz?.authorTelegramUsername || null;
  let authorTelegramName = existingQuiz?.authorTelegramName || null;

  if (verifiedTelegramUser?.telegramId) {
    if (!authorTelegramId || String(authorTelegramId) === String(verifiedTelegramUser.telegramId)) {
      authorTelegramId = String(verifiedTelegramUser.telegramId);
      authorTelegramUsername = verifiedTelegramUser.telegramUsername || null;
      authorTelegramName = verifiedTelegramUser.displayName || null;
    }
  } else if (isAdmin && rawQuiz.authorTelegramId !== undefined) {
    const adminTgId = normalizeTelegramUserId(rawQuiz.authorTelegramId);
    authorTelegramId = adminTgId || null;
    authorTelegramUsername = adminTgId ? normalizeTelegramUsername(rawQuiz.authorTelegramUsername) : null;
    authorTelegramName = adminTgId ? (String(rawQuiz.authorTelegramName || author || '').trim().slice(0, 60) || null) : null;
  }

  const safeCustomId = String(rawQuiz.id || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

  return {
    quiz: {
      id: existingQuiz ? existingQuiz.id : (safeCustomId || `quiz-${Date.now()}`),
      title,
      badge,
      description,
      author,
      authorTelegramId,
      authorTelegramUsername,
      authorTelegramName,
      timerSeconds,
      hidden: existingQuiz ? Boolean(existingQuiz.hidden) : false,
      createdAt: existingQuiz ? existingQuiz.createdAt : (rawQuiz.createdAt || new Date().toISOString()),
      updatedAt: new Date().toISOString(),
      inviteCode: existingQuiz ? (existingQuiz.inviteCode || null) : (rawQuiz.inviteCode || null),
      ownerTokenHash: existingQuiz ? (existingQuiz.ownerTokenHash || null) : null,
      questions
    }
  };
}

function stripSecrets(quiz) {
  const { ownerTokenHash, ...publicFields } = quiz;
  return publicFields;
}

function stripPublicQuiz(quiz) {
  const {
    ownerTokenHash,
    inviteCode,
    authorTelegramId,
    authorTelegramUsername,
    authorTelegramName,
    ...publicFields
  } = quiz;
  void ownerTokenHash;
  void inviteCode;
  void authorTelegramId;
  void authorTelegramUsername;
  void authorTelegramName;
  return publicFields;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const quizzes = await getData('quizzes', []);
    const isAdminRequest = Boolean(
      req.query &&
      req.query.includeHidden === '1' &&
      verifyAdminPasscode(extractAdminPasscode(req))
    );
    const filtered = isAdminRequest ? quizzes : quizzes.filter(q => !q.hidden);
    return res.status(200).json({
      quizzes: filtered.map(isAdminRequest ? stripSecrets : stripPublicQuiz),
      botUsername: normalizeTelegramUsername(process.env.TELEGRAM_BOT_USERNAME),
      storage: getStorageStatus()
    });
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
    const action = String(body.action || '').trim();

    if (action === 'my_quizzes') {
      let verifiedTelegramUser = null;
      if (typeof body.initData === 'string' && body.initData.trim().length > 0) {
        const tgResult = verifyTelegramInitData(body.initData);
        if (tgResult.ok) verifiedTelegramUser = tgResult.user;
      }

      const rawSessions = Array.isArray(body.sessions) ? body.sessions.slice(0, 50) : [];
      const [quizzes, invites, inbox] = await Promise.all([
        getData('quizzes', []),
        getData('invites', []),
        getData('gifts_inbox', {})
      ]);

      const inviteByCode = new Map();
      for (const rawInv of Array.isArray(invites) ? invites : []) {
        const norm = normalizeInviteRecord(rawInv);
        if (norm?.code) inviteByCode.set(norm.code, norm);
      }

      const validTokenHashes = new Map(); // tokenHash -> { code, ownerToken }
      const unusedSessions = [];
      const seenUnusedKeys = new Set();

      for (const sess of rawSessions) {
        if (!sess || typeof sess !== 'object') continue;
        const code = String(sess.code || '').trim().toUpperCase();
        const token = String(sess.ownerToken || '').trim();
        if (!code || !token) continue;

        const normInv = inviteByCode.get(code);
        if (!normInv || isInviteRevoked(normInv)) continue;

        const matched = findMatchingClaim(normInv, token);
        if (!matched) continue;

        if (normInv.boundTelegramId) {
          const tgCheck = verifyTelegramBindingForInvite(normInv, body.initData);
          if (!tgCheck.ok) continue;
        }

        const tokenHash = hashToken(token);
        validTokenHashes.set(tokenHash, { code: normInv.code, ownerToken: token });

        if (!matched.claim.quizId) {
          const dedupKey = `${normInv.code}:${matched.claim.claimId || tokenHash}`;
          if (!seenUnusedKeys.has(dedupKey)) {
            seenUnusedKeys.add(dedupKey);
            unusedSessions.push({
              code: normInv.code,
              maxUses: normInv.maxUses,
              usedCount: normInv.usedCount,
              remainingUses: normInv.remainingUses,
              boundTelegramId: normInv.boundTelegramId,
              redeemedAt: matched.claim.redeemedAt || normInv.redeemedAt || null
            });
          }
        }
      }

      const verifiedTgId = verifiedTelegramUser?.telegramId ? String(verifiedTelegramUser.telegramId) : null;
      const safeInbox = inbox && typeof inbox === 'object' ? inbox : {};
      const ownedQuizzes = [];

      for (const q of Array.isArray(quizzes) ? quizzes : []) {
        if (!q || typeof q !== 'object') continue;

        const normInv = q.inviteCode ? inviteByCode.get(String(q.inviteCode).toUpperCase()) : null;
        if (q.inviteCode && normInv && isInviteRevoked(normInv)) {
          continue;
        }

        const isTelegramOwned = Boolean(
          verifiedTgId &&
          q.authorTelegramId &&
          String(q.authorTelegramId) === verifiedTgId
        );
        const tokenMatch = q.ownerTokenHash ? validTokenHashes.get(q.ownerTokenHash) : null;
        const isTokenOwned = Boolean(tokenMatch);

        if (!isTelegramOwned && !isTokenOwned) continue;

        const giftsForQuiz = Array.isArray(safeInbox[q.id]) ? safeInbox[q.id] : [];
        const lbEntries = await getLeaderboard(q.id);
        const safeLb = Array.isArray(lbEntries) ? lbEntries : [];
        const playsCount = safeLb.length;
        const avgScore = playsCount > 0
          ? Math.round((safeLb.reduce((sum, e) => sum + (Number(e?.score) || 0), 0) / playsCount) * 10) / 10
          : null;
        const sortedLb = [...safeLb].sort((a, b) => {
          const sDiff = (Number(b?.score) || 0) - (Number(a?.score) || 0);
          if (sDiff !== 0) return sDiff;
          return (Number(b?.points) || 0) - (Number(a?.points) || 0);
        });
        const topEntry = sortedLb[0] || null;
        const ratings = giftsForQuiz
          .map(g => Number(g?.rating))
          .filter(n => Number.isFinite(n) && n >= 1 && n <= 5);
        const avgRating = ratings.length > 0
          ? Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10
          : null;

        ownedQuizzes.push({
          ...stripSecrets(q),
          giftCount: giftsForQuiz.length,
          stats: {
            playsCount,
            avgScore,
            totalQuestions: Array.isArray(q.questions) ? q.questions.length : 0,
            avgRating,
            topPlayer: topEntry
              ? { name: String(topEntry.name || 'Игрок'), score: Number(topEntry.score) || 0, total: Number(topEntry.total) || (q.questions?.length || 0) }
              : null
          },
          accessSource: isTelegramOwned && isTokenOwned ? 'both' : (isTelegramOwned ? 'telegram' : 'token'),
          ownerCode: tokenMatch?.code || q.inviteCode || null
        });
      }

      return res.status(200).json({
        ok: true,
        quizzes: ownedQuizzes,
        unusedSessions,
        telegramUser: verifiedTelegramUser
          ? {
              telegramId: verifiedTelegramUser.telegramId,
              telegramUsername: verifiedTelegramUser.telegramUsername || null,
              displayName: verifiedTelegramUser.displayName || null
            }
          : null,
        botUsername: normalizeTelegramUsername(process.env.TELEGRAM_BOT_USERNAME)
      });
    }

    if (action === 'create_telegram_link') {
      const targetId = String(body.quizId || '').trim();
      const ownerToken = String(body.ownerToken || '').trim();
      const isAdmin = verifyAdminPasscode(extractAdminPasscode(req, body));

      if (!targetId) {
        return res.status(400).json({ ok: false, error: 'Не указан ID интерактива' });
      }

      const botUsername = normalizeTelegramUsername(process.env.TELEGRAM_BOT_USERNAME);
      if (!botUsername) {
        return res.status(503).json({
          ok: false,
          error: 'Telegram-бот не настроен на сервере (добавьте TELEGRAM_BOT_USERNAME)'
        });
      }

      const [quizzes, invites] = await Promise.all([
        getData('quizzes', []),
        getData('invites', [])
      ]);
      const targetQuiz = Array.isArray(quizzes) ? quizzes.find(q => q && q.id === targetId) || null : null;
      if (!targetQuiz) {
        return res.status(404).json({ ok: false, error: 'Интерактив не найден' });
      }

      let verifiedTelegramUser = null;
      if (typeof body.initData === 'string' && body.initData.trim().length > 0) {
        const tgResult = verifyTelegramInitData(body.initData);
        if (tgResult.ok) verifiedTelegramUser = tgResult.user;
      }

      const isTokenOwner = Boolean(
        targetQuiz.ownerTokenHash &&
        ownerToken &&
        targetQuiz.ownerTokenHash === hashToken(ownerToken)
      );
      const isTelegramOwner = Boolean(
        verifiedTelegramUser?.telegramId &&
        targetQuiz.authorTelegramId &&
        String(verifiedTelegramUser.telegramId) === String(targetQuiz.authorTelegramId)
      );

      let isOwner = isTokenOwner || isTelegramOwner;
      if (isOwner && targetQuiz.inviteCode) {
        const rawInv = invites.find(
          item => String(item.code || '').toUpperCase() === String(targetQuiz.inviteCode).toUpperCase()
        );
        const normInv = normalizeInviteRecord(rawInv);
        if (isInviteRevoked(normInv)) isOwner = false;
      }

      if (!isAdmin && !isOwner) {
        return res.status(403).json({ ok: false, error: 'Привязать Telegram может только владелец интерактива' });
      }

      const token = crypto.randomBytes(12).toString('hex');
      const now = Date.now();
      const tokens = (await getData('telegram_link_tokens', {})) || {};
      const cleaned = {};
      for (const [k, v] of Object.entries(tokens)) {
        if (v && typeof v === 'object' && Number(v.expiresAt) > now) {
          cleaned[k] = v;
        }
      }
      cleaned[token] = {
        quizId: targetQuiz.id,
        quizTitle: targetQuiz.title || 'Интерактив',
        createdAt: new Date(now).toISOString(),
        expiresAt: now + TELEGRAM_LINK_TOKEN_TTL_MS
      };
      await setData('telegram_link_tokens', cleaned);

      return res.status(200).json({
        ok: true,
        token,
        botUsername,
        deepLink: `https://t.me/${botUsername}?start=link_${token}`,
        expiresInSec: Math.floor(TELEGRAM_LINK_TOKEN_TTL_MS / 1000)
      });
    }

    const isAdmin = verifyAdminPasscode(extractAdminPasscode(req, body));
    const inviteCode = String(body.inviteCode || '').trim().toUpperCase();
    const ownerToken = String(body.ownerToken || '').trim();

    if (!isAdmin) {
      if (!inviteCode || !ownerToken) {
        return res.status(401).json({ error: 'Нужен пароль админа или активированный промокод' });
      }
    }

    let verifiedTelegramUser = null;
    if (typeof body.initData === 'string' && body.initData.trim().length > 0) {
      const tgResult = verifyTelegramInitData(body.initData);
      if (tgResult.ok) verifiedTelegramUser = tgResult.user;
    }

    const parsed = sanitizeQuizPayload(body.quiz || {}, null, { verifiedTelegramUser, isAdmin });
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const newQuiz = parsed.quiz;

    if (!isAdmin) {
      const claimCheck = await withStorageLock('invites', async () => {
        const invites = await getData('invites', []);
        const matchedInviteIdx = invites.findIndex(inv => String(inv.code || '').toUpperCase() === inviteCode);
        if (matchedInviteIdx === -1) {
          return { ok: false, status: 403, error: 'Промокод не найден' };
        }

        const norm = normalizeInviteRecord(invites[matchedInviteIdx]);
        if (isInviteRevoked(norm)) {
          return { ok: false, status: 403, error: 'Этот промокод отозван администратором' };
        }

        const matched = findMatchingClaim(norm, ownerToken);
        if (!matched) {
          return { ok: false, status: 403, error: 'Недействительный токен владельца для этого кода' };
        }

        if (norm.boundTelegramId) {
          const tgCheck = verifyTelegramBindingForInvite(norm, body.initData);
          if (!tgCheck.ok) {
            return { ok: false, status: tgCheck.status, error: tgCheck.error };
          }
        }

        if (matched.claim.quizId) {
          return { ok: false, status: 403, error: 'По этой активации уже создан интерактив (лимит: 1 шт.)' };
        }

        newQuiz.inviteCode = norm.code;
        newQuiz.ownerTokenHash = hashToken(ownerToken);

        const quizzes = await getData('quizzes', []);
        quizzes.unshift(newQuiz);
        await setData('quizzes', quizzes);

        const updatedClaims = norm.claims.map((c, cIdx) => {
          if (cIdx === matched.claimIndex) {
            return {
              ...c,
              quizId: newQuiz.id,
              quizTitle: newQuiz.title,
              usedBy: newQuiz.author || c.redeemedBy || null
            };
          }
          return c;
        });

        const completedCount = updatedClaims.filter(c => Boolean(c.quizId)).length;
        const nextStatus = norm.usedCount >= norm.maxUses && completedCount >= norm.maxUses
          ? 'completed'
          : (norm.usedCount >= norm.maxUses ? 'redeemed' : 'active');

        invites[matchedInviteIdx] = {
          ...norm,
          claims: updatedClaims,
          status: nextStatus,
          quizId: norm.maxUses === 1 ? newQuiz.id : (norm.quizId || newQuiz.id),
          quizTitle: norm.maxUses === 1 ? newQuiz.title : (norm.quizTitle || newQuiz.title),
          usedBy: newQuiz.author || norm.redeemedBy || null
        };
        await setData('invites', invites);

        return { ok: true, quizzes };
      });

      if (!claimCheck.ok) {
        return res.status(claimCheck.status).json({ error: claimCheck.error });
      }

      return res.status(200).json({
        ok: true,
        quiz: stripSecrets(newQuiz),
        quizzes: claimCheck.quizzes.filter(q => !q.hidden).map(stripSecrets)
      });
    }

    const quizzes = await getData('quizzes', []);
    quizzes.unshift(newQuiz);
    await setData('quizzes', quizzes);

    return res.status(200).json({
      ok: true,
      quiz: stripSecrets(newQuiz),
      quizzes: quizzes.filter(q => !q.hidden).map(stripSecrets)
    });
  }

  if (req.method === 'PUT') {
    const isAdmin = verifyAdminPasscode(extractAdminPasscode(req, body));
    const ownerToken = String(body.ownerToken || '').trim();
    const rawQuiz = body.quiz || {};
    const targetId = String(rawQuiz.id || body.quizId || '').trim();

    if (!targetId) {
      return res.status(400).json({ error: 'Не указан ID интерактива' });
    }

    const putOutcome = await withStorageLock('quizzes', async () => {
      const quizzes = await getData('quizzes', []);
      const idx = quizzes.findIndex(q => q.id === targetId);
      if (idx === -1) {
        return { status: 404, payload: { error: 'Интерактив не найден' } };
      }

      const existing = quizzes[idx];

      let verifiedTelegramUser = null;
      if (typeof body.initData === 'string' && body.initData.trim().length > 0) {
        const tgResult = verifyTelegramInitData(body.initData);
        if (tgResult.ok) verifiedTelegramUser = tgResult.user;
      }

      const isTokenOwner = Boolean(existing.ownerTokenHash && ownerToken && existing.ownerTokenHash === hashToken(ownerToken));
      const isTelegramOwner = Boolean(
        verifiedTelegramUser?.telegramId &&
        existing.authorTelegramId &&
        String(verifiedTelegramUser.telegramId) === String(existing.authorTelegramId)
      );
      let isOwner = isTokenOwner || isTelegramOwner;

      if (isOwner && existing.inviteCode) {
        const invites = await getData('invites', []);
        const rawInv = invites.find(item => String(item.code || '').toUpperCase() === String(existing.inviteCode).toUpperCase());
        const normInv = normalizeInviteRecord(rawInv);
        if (isInviteRevoked(normInv)) {
          isOwner = false;
        } else if (normInv?.boundTelegramId) {
          const tgCheck = verifyTelegramBindingForInvite(normInv, body.initData);
          if (!tgCheck.ok) {
            return { status: tgCheck.status, payload: { error: tgCheck.error } };
          }
        }
      }

      if (!isAdmin && !isOwner) {
        return { status: 403, payload: { error: 'Доступ отозван или редактировать может только владелец' } };
      }

      if (isAdmin && typeof body.hidden === 'boolean' && !body.quiz) {
        quizzes[idx].hidden = body.hidden;
        quizzes[idx].updatedAt = new Date().toISOString();
        await setData('quizzes', quizzes);
        return {
          status: 200,
          payload: {
            ok: true,
            quizzes: quizzes.map(stripSecrets)
          }
        };
      }

      const parsed = sanitizeQuizPayload(rawQuiz, existing, { verifiedTelegramUser, isAdmin });
      if (parsed.error) {
        return { status: 400, payload: { error: parsed.error } };
      }

      quizzes[idx] = parsed.quiz;
      await setData('quizzes', quizzes);

      return {
        status: 200,
        payload: {
          ok: true,
          quiz: stripSecrets(parsed.quiz),
          quizzes: (isAdmin ? quizzes : quizzes.filter(q => !q.hidden)).map(isAdmin ? stripSecrets : stripPublicQuiz)
        }
      };
    });

    return res.status(putOutcome.status).json(putOutcome.payload);
  }

  if (req.method === 'DELETE') {
    if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
      return res.status(401).json({ error: 'Неверный пароль администратора' });
    }
    const targetId = String(body.quizId || '').trim();
    const filtered = await withStorageLock('quizzes', async () => {
      const quizzes = await getData('quizzes', []);
      const next = quizzes.filter(q => q.id !== targetId);
      await setData('quizzes', next);
      return next;
    });

    if (targetId) {
      await setLeaderboard(targetId, []);
    }

    return res.status(200).json({
      ok: true,
      quizzes: filtered.map(stripSecrets)
    });
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}