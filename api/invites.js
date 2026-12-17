import crypto from 'crypto';
import { getData, setData, verifyAdminPasscode, extractAdminPasscode, withStorageLock } from './_storage.js';
import { verifyTelegramInitData } from './telegram-auth.js';

const MAX_PROMO_USES = 1000;

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function isInviteRevoked(inv) {
  return !inv || Boolean(inv.revoked) || inv.status === 'revoked';
}

function normalizeTelegramBinding(raw) {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const str = String(raw).trim();
  if (!str) {
    return { ok: true, value: null };
  }
  const match = str.match(/^(?:tg:)?([1-9]\d{0,18})$/i);
  if (!match) {
    return {
      ok: false,
      error: 'Некорректный Telegram ID. Укажите числовой ID или формат tg:123456789'
    };
  }
  return { ok: true, value: `tg:${match[1]}` };
}

function normalizeMaxUses(raw, fallback = 1) {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: fallback };
  }
  if (typeof raw === 'boolean') {
    return { ok: false, error: `Лимит использований должен быть целым числом от 1 до ${MAX_PROMO_USES}` };
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > MAX_PROMO_USES) {
    return { ok: false, error: `Лимит использований должен быть целым числом от 1 до ${MAX_PROMO_USES}` };
  }
  return { ok: true, value: num };
}

function normalizeInviteRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const parsedMax = normalizeMaxUses(raw.maxUses, 1);
  const maxUses = parsedMax.ok ? parsedMax.value : 1;
  const parsedBinding = normalizeTelegramBinding(raw.boundTelegramId ?? raw.telegramUserId ?? null);
  const boundTelegramId = parsedBinding.ok ? parsedBinding.value : null;
  const revoked = Boolean(raw.revoked) || raw.status === 'revoked';

  let claims = [];
  if (Array.isArray(raw.claims)) {
    claims = raw.claims
      .filter(c => c && typeof c === 'object')
      .map(c => ({
        claimId: c.claimId || null,
        ownerTokenHash: c.ownerTokenHash || null,
        redeemedAt: c.redeemedAt || null,
        redeemedBy: c.redeemedBy || null,
        usedBy: c.usedBy || null,
        telegramKey: c.telegramKey || null,
        telegramUsername: c.telegramUsername || null,
        quizId: c.quizId || null,
        quizTitle: c.quizTitle || null
      }));
  } else if (
    raw.ownerTokenHash ||
    raw.quizId ||
    raw.status === 'redeemed' ||
    raw.status === 'completed'
  ) {
    claims = [
      {
        claimId: 'legacy-1',
        ownerTokenHash: raw.ownerTokenHash || null,
        redeemedAt: raw.redeemedAt || null,
        redeemedBy: raw.redeemedBy || null,
        usedBy: raw.usedBy || null,
        telegramKey: null,
        telegramUsername: null,
        quizId: raw.quizId || null,
        quizTitle: raw.quizTitle || null
      }
    ];
  }

  const rawUsedCount = Number.isInteger(raw.usedCount) && raw.usedCount >= 0 ? raw.usedCount : 0;
  const usedCount = Math.max(claims.length, rawUsedCount);
  const remainingUses = revoked ? 0 : Math.max(0, maxUses - usedCount);
  const completedCount = claims.filter(c => Boolean(c.quizId)).length;

  let status = 'active';
  if (revoked) {
    status = 'revoked';
  } else if (
    (maxUses === 1 && (raw.status === 'completed' || Boolean(raw.quizId))) ||
    (usedCount >= maxUses && completedCount >= maxUses)
  ) {
    status = 'completed';
  } else if (usedCount >= maxUses) {
    status = 'redeemed';
  }

  const lastClaim = claims.length > 0 ? claims[claims.length - 1] : null;

  return {
    ...raw,
    code: String(raw.code || '').trim().toUpperCase(),
    note: String(raw.note || '').trim().slice(0, 80),
    maxUses,
    usedCount,
    remainingUses,
    boundTelegramId,
    claims,
    revoked,
    status,
    redeemedAt: lastClaim?.redeemedAt || raw.redeemedAt || null,
    redeemedBy: lastClaim?.redeemedBy || raw.redeemedBy || null,
    usedBy: lastClaim?.usedBy || raw.usedBy || null,
    quizId: maxUses === 1 ? (lastClaim?.quizId || raw.quizId || null) : (raw.quizId || lastClaim?.quizId || null),
    quizTitle: maxUses === 1 ? (lastClaim?.quizTitle || raw.quizTitle || null) : (raw.quizTitle || lastClaim?.quizTitle || null),
    ownerTokenHash: maxUses === 1 ? (lastClaim?.ownerTokenHash || raw.ownerTokenHash || null) : null
  };
}

function findMatchingClaim(rawInvite, ownerToken) {
  const norm = normalizeInviteRecord(rawInvite);
  if (!norm || !ownerToken) return null;
  const tokenHash = hashToken(ownerToken);

  const idx = norm.claims.findIndex(c => c.ownerTokenHash && c.ownerTokenHash === tokenHash);
  if (idx !== -1) {
    return { invite: norm, claim: norm.claims[idx], claimIndex: idx };
  }
  if (norm.ownerTokenHash && norm.ownerTokenHash === tokenHash) {
    return {
      invite: norm,
      claim: {
        claimId: 'legacy-1',
        ownerTokenHash: norm.ownerTokenHash,
        redeemedAt: norm.redeemedAt,
        redeemedBy: norm.redeemedBy,
        usedBy: norm.usedBy,
        quizId: norm.quizId || null,
        quizTitle: norm.quizTitle || null
      },
      claimIndex: -1
    };
  }
  return null;
}

function sanitizeInviteForAdmin(rawInvite, quizMap = null) {
  const norm = normalizeInviteRecord(rawInvite);
  if (!norm) return null;

  const claims = norm.claims.map(claim => {
    const linkedQuiz = claim.quizId && quizMap ? quizMap.get(claim.quizId) : null;
    return {
      claimId: claim.claimId,
      redeemedAt: claim.redeemedAt,
      redeemedBy: claim.redeemedBy,
      usedBy: linkedQuiz?.author || claim.usedBy || claim.redeemedBy || null,
      telegramKey: claim.telegramKey || null,
      telegramUsername: claim.telegramUsername || null,
      quizId: claim.quizId || null,
      quizTitle: linkedQuiz?.title || claim.quizTitle || null
    };
  });

  const primaryQuiz = norm.quizId && quizMap ? quizMap.get(norm.quizId) : null;
  const latestClaim = claims.length > 0 ? claims[claims.length - 1] : null;
  const { ownerTokenHash, ...rest } = norm;
  void ownerTokenHash;

  return {
    ...rest,
    claims,
    usedBy: primaryQuiz?.author || latestClaim?.usedBy || norm.usedBy || norm.redeemedBy || null,
    quizTitle: primaryQuiz?.title || latestClaim?.quizTitle || norm.quizTitle || null
  };
}

function verifyTelegramBindingForInvite(normInvite, initData) {
  const hasInitData = typeof initData === 'string' && initData.trim().length > 0;

  if (!normInvite.boundTelegramId) {
    if (!hasInitData) {
      return { ok: true, telegramUser: null };
    }
    const verified = verifyTelegramInitData(initData);
    if (!verified.ok) {
      return { ok: true, telegramUser: null };
    }
    return {
      ok: true,
      telegramUser: {
        telegramKey: `tg:${verified.user.telegramId}`,
        telegramId: verified.user.telegramId,
        telegramUsername: verified.user.telegramUsername,
        displayName: verified.user.displayName
      }
    };
  }

  if (!hasInitData) {
    return {
      ok: false,
      status: 403,
      code: 'TELEGRAM_REQUIRED',
      error: 'Этот промокод привязан к конкретному пользователю Telegram. Откройте приложение в Telegram, чтобы активировать его.'
    };
  }

  const verified = verifyTelegramInitData(initData);
  if (!verified.ok) {
    const status = verified.code === 'BOT_TOKEN_MISSING' ? 503 : 401;
    return {
      ok: false,
      status,
      code: verified.code || 'TELEGRAM_AUTH_INVALID',
      error: verified.error || 'Не удалось подтвердить аккаунт Telegram'
    };
  }

  const actualKey = `tg:${verified.user.telegramId}`;
  if (actualKey !== normInvite.boundTelegramId) {
    return {
      ok: false,
      status: 403,
      code: 'TELEGRAM_USER_MISMATCH',
      error: 'Этот промокод закреплён за другим пользователем Telegram.'
    };
  }

  return {
    ok: true,
    telegramUser: {
      telegramKey: actualKey,
      telegramId: verified.user.telegramId,
      telegramUsername: verified.user.telegramUsername,
      displayName: verified.user.displayName
    }
  };
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part1 = '';
  let part2 = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 4; i++) {
    part1 += chars[bytes[i] % chars.length];
    part2 += chars[bytes[i + 4] % chars.length];
  }
  return `COZY-${part1}-${part2}`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = body.trim() ? JSON.parse(body) : {};
    } catch {
      return res.status(400).json({ error: 'Некорректный формат запроса' });
    }
  }

  if (req.method === 'GET') {
    if (!verifyAdminPasscode(extractAdminPasscode(req))) {
      return res.status(401).json({ error: 'Неверный пароль администратора' });
    }
    const invites = await getData('invites', []);
    const quizzes = await getData('quizzes', []);
    const quizMap = new Map(quizzes.map(q => [q.id, q]));

    const enriched = invites
      .map(inv => sanitizeInviteForAdmin(inv, quizMap))
      .filter(Boolean);

    return res.status(200).json({ invites: enriched });
  }

  if (req.method === 'POST') {
    const action = String(body.action || '').trim();

    if (action === 'verify') {
      const code = String(body.code || '').trim().toUpperCase();
      const ownerToken = String(body.ownerToken || '').trim();
      if (!code || !ownerToken) {
        return res.status(200).json({ valid: false });
      }

      const invites = await getData('invites', []);
      const rawInv = invites.find(item => String(item.code || '').toUpperCase() === code);
      if (isInviteRevoked(rawInv)) {
        return res.status(200).json({ valid: false, reason: 'revoked' });
      }

      const matched = findMatchingClaim(rawInv, ownerToken);
      if (!matched) {
        return res.status(200).json({ valid: false, reason: 'invalid_token' });
      }

      if (matched.invite.boundTelegramId) {
        const tgCheck = verifyTelegramBindingForInvite(matched.invite, body.initData);
        if (!tgCheck.ok) {
          return res.status(200).json({
            valid: false,
            reason: tgCheck.code === 'TELEGRAM_REQUIRED' ? 'telegram_required' : 'telegram_user_mismatch'
          });
        }
      }

      return res.status(200).json({
        valid: true,
        code: matched.invite.code,
        ownedQuizId: matched.claim.quizId || null,
        maxUses: matched.invite.maxUses,
        usedCount: matched.invite.usedCount,
        remainingUses: matched.invite.remainingUses,
        boundTelegramId: matched.invite.boundTelegramId
      });
    }

    if (action === 'redeem') {
      const code = String(body.code || '').trim().toUpperCase();
      const username = String(body.username || '').trim().slice(0, 40);
      if (!code) {
        return res.status(400).json({ error: 'Введите промокод' });
      }

      try {
        const outcome = await withStorageLock('invites', async () => {
          const invites = await getData('invites', []);
          const idx = invites.findIndex(inv => String(inv.code || '').toUpperCase() === code);
          if (idx === -1) {
            return { status: 404, payload: { error: 'Промокод не найден', code: 'NOT_FOUND' } };
          }

          const norm = normalizeInviteRecord(invites[idx]);
          if (isInviteRevoked(norm)) {
            return {
              status: 403,
              payload: { error: 'Этот промокод был отозван администратором', code: 'REVOKED' }
            };
          }

          const tgCheck = verifyTelegramBindingForInvite(norm, body.initData);
          if (!tgCheck.ok) {
            return {
              status: tgCheck.status,
              payload: { error: tgCheck.error, code: tgCheck.code }
            };
          }

          if (norm.usedCount >= norm.maxUses) {
            const msg = norm.maxUses === 1
              ? (norm.status === 'completed' || norm.quizId
                ? 'Этот промокод уже использован'
                : 'Этот промокод уже активирован')
              : `Лимит активаций этого промокода исчерпан (${norm.usedCount} из ${norm.maxUses})`;
            return {
              status: 403,
              payload: {
                error: msg,
                code: 'PROMO_EXHAUSTED',
                maxUses: norm.maxUses,
                usedCount: norm.usedCount,
                remainingUses: 0
              }
            };
          }

          const ownerToken = crypto.randomBytes(24).toString('hex');
          const tokenHash = hashToken(ownerToken);
          const nowIso = new Date().toISOString();
          const claimId = `claim-${crypto.randomBytes(6).toString('hex')}`;
          const redeemedBy = tgCheck.telegramUser?.displayName || username || null;

          const newClaim = {
            claimId,
            ownerTokenHash: tokenHash,
            redeemedAt: nowIso,
            redeemedBy,
            usedBy: null,
            telegramKey: tgCheck.telegramUser?.telegramKey || null,
            telegramUsername: tgCheck.telegramUser?.telegramUsername || null,
            quizId: null,
            quizTitle: null
          };

          const updatedClaims = [...norm.claims, newClaim];
          const nextUsedCount = norm.usedCount + 1;
          const nextRemainingUses = Math.max(0, norm.maxUses - nextUsedCount);
          const nextStatus = nextUsedCount >= norm.maxUses ? 'redeemed' : 'active';

          invites[idx] = {
            ...norm,
            claims: updatedClaims,
            usedCount: nextUsedCount,
            remainingUses: nextRemainingUses,
            status: nextStatus,
            redeemedAt: nowIso,
            redeemedBy,
            ownerTokenHash: norm.maxUses === 1 ? tokenHash : null
          };

          await setData('invites', invites);
          return {
            status: 200,
            payload: {
              ok: true,
              code: norm.code,
              ownerToken,
              ownedQuizId: null,
              maxUses: norm.maxUses,
              usedCount: nextUsedCount,
              remainingUses: nextRemainingUses,
              boundTelegramId: norm.boundTelegramId
            }
          };
        });

        return res.status(outcome.status).json(outcome.payload);
      } catch (err) {
        if (err?.code === 'LOCK_TIMEOUT') {
          return res.status(409).json({
            error: 'Слишком много одновременных попыток активации. Попробуйте ещё раз через секунду.',
            code: 'LOCK_TIMEOUT'
          });
        }
        return res.status(500).json({ error: 'Ошибка сервера при проверке промокода' });
      }
    }

    if (action === 'create' || action === 'generate') {
      if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
        return res.status(401).json({ error: 'Неверный пароль администратора' });
      }

      const maxUsesParsed = normalizeMaxUses(body.maxUses, 1);
      if (!maxUsesParsed.ok) {
        return res.status(400).json({ error: maxUsesParsed.error });
      }

      const bindingParsed = normalizeTelegramBinding(body.boundTelegramId ?? body.telegramUserId ?? null);
      if (!bindingParsed.ok) {
        return res.status(400).json({ error: bindingParsed.error });
      }

      const outcome = await withStorageLock('invites', async () => {
        const invites = await getData('invites', []);
        let code = generateInviteCode();
        while (invites.some(item => String(item.code || '').toUpperCase() === code)) {
          code = generateInviteCode();
        }
        const note = String(body.note || '').trim().slice(0, 80);

        const newInvite = {
          code,
          note,
          maxUses: maxUsesParsed.value,
          usedCount: 0,
          remainingUses: maxUsesParsed.value,
          boundTelegramId: bindingParsed.value,
          claims: [],
          status: 'active',
          revoked: false,
          createdAt: new Date().toISOString(),
          redeemedAt: null,
          redeemedBy: null,
          usedBy: null,
          quizId: null,
          quizTitle: null,
          ownerTokenHash: null
        };

        invites.unshift(newInvite);
        await setData('invites', invites);
        return {
          code,
          invite: sanitizeInviteForAdmin(newInvite),
          invites: invites.map(item => sanitizeInviteForAdmin(item)).filter(Boolean)
        };
      });

      return res.status(200).json({ ok: true, ...outcome });
    }

    if (action === 'revoke') {
      if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
        return res.status(401).json({ error: 'Неверный пароль администратора' });
      }
      const code = String(body.code || '').trim().toUpperCase();

      const outcome = await withStorageLock('invites', async () => {
        const invites = await getData('invites', []);
        const idx = invites.findIndex(inv => String(inv.code || '').toUpperCase() === code);
        if (idx === -1) {
          return { status: 404, payload: { error: 'Промокод не найден' } };
        }

        const norm = normalizeInviteRecord(invites[idx]);
        invites[idx] = {
          ...norm,
          status: 'revoked',
          revoked: true,
          remainingUses: 0,
          ownerTokenHash: null,
          claims: norm.claims.map(c => ({ ...c, ownerTokenHash: null })),
          revokedAt: new Date().toISOString()
        };

        await setData('invites', invites);
        return {
          status: 200,
          payload: {
            ok: true,
            invites: invites.map(item => sanitizeInviteForAdmin(item)).filter(Boolean)
          }
        };
      });

      return res.status(outcome.status).json(outcome.payload);
    }

    return res.status(400).json({ error: 'Неизвестное действие' });
  }

  if (req.method === 'DELETE') {
    if (!verifyAdminPasscode(extractAdminPasscode(req, body))) {
      return res.status(401).json({ error: 'Неверный пароль администратора' });
    }
    const code = String(body.code || '').trim().toUpperCase();
    const filtered = await withStorageLock('invites', async () => {
      const invites = await getData('invites', []);
      const next = invites.filter(inv => String(inv.code || '').toUpperCase() !== code);
      await setData('invites', next);
      return next;
    });
    return res.status(200).json({
      ok: true,
      invites: filtered.map(item => sanitizeInviteForAdmin(item)).filter(Boolean)
    });
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}

export {
  MAX_PROMO_USES,
  hashToken,
  isInviteRevoked,
  normalizeTelegramBinding,
  normalizeMaxUses,
  normalizeInviteRecord,
  findMatchingClaim,
  sanitizeInviteForAdmin,
  verifyTelegramBindingForInvite
};
