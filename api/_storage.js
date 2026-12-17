import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const MEMORY_STORE = global.__COZY_STORE__ || (global.__COZY_STORE__ = {});
const IN_PROCESS_LOCKS = global.__COZY_LOCKS__ || (global.__COZY_LOCKS__ = new Map());
const TMP_DIR = '/tmp/cozy-interactive-store';

const QUIZZES_KEY = 'interactive_site:quizzes:v1';
const LEGACY_QUIZZES_KEY = 'cozy:quizzes';
const LB_V2_PREFIX = 'interactive_site:lb:v2:';

function getKvConfig() {
  const url =
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    '';
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    '';
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

async function kvCommand(args) {
  const cfg = getKvConfig();
  if (!cfg) return { ok: false, fallback: true };

  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args)
    });
    if (!res.ok) {
      return { ok: false, fallback: true };
    }
    const data = await res.json();
    return { ok: true, result: data.result };
  } catch {
    return { ok: false, fallback: true };
  }
}

function getTmpDir() {
  return process.env.COZY_TMP_DIR || TMP_DIR;
}

function readLocalFile(key, defaultValue) {
  if (Object.prototype.hasOwnProperty.call(MEMORY_STORE, key)) {
    return JSON.parse(JSON.stringify(MEMORY_STORE[key]));
  }
  try {
    const filePath = path.join(getTmpDir(), `${key}.json`);
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      MEMORY_STORE[key] = parsed;
      return JSON.parse(JSON.stringify(parsed));
    }
  } catch {
    // ignore fs read errors
  }
  return JSON.parse(JSON.stringify(defaultValue));
}

function writeLocalFile(key, value) {
  MEMORY_STORE[key] = JSON.parse(JSON.stringify(value));
  try {
    const tmpDir = getTmpDir();
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const filePath = path.join(tmpDir, `${key}.json`);
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  } catch {
    // ignore fs write errors on read-only environments
  }
}

function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeQuizzesPayload(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.quizzes)) return parsed.quizzes;
  if (parsed && typeof parsed === 'object') {
    const vals = Object.values(parsed);
    if (vals.length > 0 && vals.every(v => v && typeof v === 'object' && Array.isArray(v.questions))) {
      return vals;
    }
  }
  return [];
}

function getLeaderboardFieldKey(entry, fallbackIdx = 0) {
  const tgId = entry?.telegramId !== undefined && entry?.telegramId !== null
    ? String(entry.telegramId).trim()
    : '';
  if (tgId) {
    return `tg:${tgId}`;
  }
  return String(entry?.name || `player_${fallbackIdx}`).trim().toLowerCase() || `player_${fallbackIdx}`;
}

function hgetallResultToEntries(result) {
  if (!result) return [];
  const entries = [];

  const pushEntry = (field, rawVal) => {
    const val = parseJsonSafe(rawVal, null);
    if (!val || typeof val !== 'object') return;
    const fieldStr = String(field);
    const inferredTgId = !val.telegramId && fieldStr.startsWith('tg:') ? fieldStr.slice(3).trim() : '';
    const entry = { name: val.name || fieldStr, ...val };
    if (inferredTgId) entry.telegramId = inferredTgId;
    entries.push(entry);
  };

  if (Array.isArray(result)) {
    for (let i = 0; i < result.length; i += 2) {
      pushEntry(result[i], result[i + 1]);
    }
    return entries;
  }

  if (typeof result === 'object') {
    for (const [field, rawVal] of Object.entries(result)) {
      pushEntry(field, rawVal);
    }
  }

  return entries;
}

async function readLeaderboardsFromRedis() {
  const keysRes = await kvCommand(['KEYS', `${LB_V2_PREFIX}*`]);
  if (!keysRes.ok || !Array.isArray(keysRes.result)) {
    return null;
  }

  const boards = {};
  for (const fullKey of keysRes.result) {
    if (typeof fullKey !== 'string' || !fullKey.startsWith(LB_V2_PREFIX)) continue;
    const quizId = fullKey.slice(LB_V2_PREFIX.length);
    const hashRes = await kvCommand(['HGETALL', fullKey]);
    if (hashRes.ok) {
      boards[quizId] = hgetallResultToEntries(hashRes.result);
    }
  }
  return boards;
}

async function writeLeaderboardsToRedis(boardsObj) {
  const safeBoards = boardsObj && typeof boardsObj === 'object' ? boardsObj : {};
  let allOk = true;

  for (const [quizId, entries] of Object.entries(safeBoards)) {
    const key = `${LB_V2_PREFIX}${quizId}`;
    await kvCommand(['DEL', key]);

    if (Array.isArray(entries) && entries.length > 0) {
      const hsetArgs = ['HSET', key];
      entries.forEach((entry, idx) => {
        const fieldKey = getLeaderboardFieldKey(entry, idx);
        hsetArgs.push(fieldKey, JSON.stringify(entry));
      });
      const res = await kvCommand(hsetArgs);
      if (!res.ok) allOk = false;
    }
  }

  return allOk;
}

async function getLeaderboard(quizId) {
  const safeId = String(quizId || '').trim();
  if (!safeId) return [];

  const hashRes = await kvCommand(['HGETALL', `${LB_V2_PREFIX}${safeId}`]);
  if (hashRes.ok) {
    const entries = hgetallResultToEntries(hashRes.result);
    if (!MEMORY_STORE.leaderboards || typeof MEMORY_STORE.leaderboards !== 'object') {
      MEMORY_STORE.leaderboards = {};
    }
    MEMORY_STORE.leaderboards[safeId] = entries;
    return entries;
  }

  const localBoards = readLocalFile('leaderboards', {});
  return Array.isArray(localBoards?.[safeId]) ? localBoards[safeId] : [];
}

async function setLeaderboard(quizId, entries) {
  const safeId = String(quizId || '').trim();
  if (!safeId) return { persistent: false, driver: 'invalid-id' };

  const safeEntries = Array.isArray(entries) ? entries : [];
  const localBoards = readLocalFile('leaderboards', {});
  localBoards[safeId] = safeEntries;
  writeLocalFile('leaderboards', localBoards);

  const key = `${LB_V2_PREFIX}${safeId}`;
  const delRes = await kvCommand(['DEL', key]);
  if (!delRes.ok) {
    return { persistent: false, driver: 'tmp-memory' };
  }

  if (safeEntries.length > 0) {
    const hsetArgs = ['HSET', key];
    safeEntries.forEach((entry, idx) => {
      const fieldKey = getLeaderboardFieldKey(entry, idx);
      hsetArgs.push(fieldKey, JSON.stringify(entry));
    });
    const setRes = await kvCommand(hsetArgs);
    return {
      persistent: Boolean(setRes.ok),
      driver: setRes.ok ? 'redis-kv' : 'tmp-memory'
    };
  }

  return { persistent: true, driver: 'redis-kv' };
}

async function getData(key, defaultValue) {
  if (key === 'quizzes') {
    const primaryRes = await kvCommand(['GET', QUIZZES_KEY]);
    if (primaryRes.ok && primaryRes.result !== null && primaryRes.result !== undefined) {
      const parsed = parseJsonSafe(primaryRes.result, []);
      const list = normalizeQuizzesPayload(parsed);
      MEMORY_STORE[key] = list;
      return list;
    }

    const legacyRes = await kvCommand(['GET', LEGACY_QUIZZES_KEY]);
    if (legacyRes.ok && legacyRes.result !== null && legacyRes.result !== undefined) {
      const parsed = parseJsonSafe(legacyRes.result, []);
      const list = normalizeQuizzesPayload(parsed);
      MEMORY_STORE[key] = list;
      return list;
    }

    return readLocalFile(key, defaultValue);
  }

  if (key === 'leaderboards') {
    const redisBoards = await readLeaderboardsFromRedis();
    if (redisBoards && Object.keys(redisBoards).length > 0) {
      MEMORY_STORE[key] = redisBoards;
      return redisBoards;
    }
    return readLocalFile(key, defaultValue);
  }

  const kvRes = await kvCommand(['GET', `cozy:${key}`]);
  if (kvRes.ok) {
    if (kvRes.result === null || kvRes.result === undefined) {
      return JSON.parse(JSON.stringify(defaultValue));
    }
    const parsed = parseJsonSafe(kvRes.result, null);
    if (parsed !== null) {
      MEMORY_STORE[key] = parsed;
      return parsed;
    }
    return JSON.parse(JSON.stringify(defaultValue));
  }

  return readLocalFile(key, defaultValue);
}

async function setData(key, value) {
  writeLocalFile(key, value);

  if (key === 'quizzes') {
    const serialized = JSON.stringify(value);
    const kvRes = await kvCommand(['SET', QUIZZES_KEY, serialized]);
    return {
      persistent: Boolean(kvRes.ok),
      driver: kvRes.ok ? 'redis-kv' : 'tmp-memory'
    };
  }

  if (key === 'leaderboards') {
    const ok = await writeLeaderboardsToRedis(value);
    return {
      persistent: Boolean(ok),
      driver: ok ? 'redis-kv' : 'tmp-memory'
    };
  }

  const serialized = JSON.stringify(value);
  const kvRes = await kvCommand(['SET', `cozy:${key}`, serialized]);
  return {
    persistent: Boolean(kvRes.ok),
    driver: kvRes.ok ? 'redis-kv' : 'tmp-memory'
  };
}

function getStorageStatus() {
  const cfg = getKvConfig();
  return {
    persistent: Boolean(cfg),
    driver: cfg ? 'Vercel KV / Upstash Redis' : 'Server Memory + /tmp (подключите KV_REST_API_URL для вечного хранения)'
  };
}

function stripOuterQuotes(value) {
  const s = String(value ?? '').trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function verifyAdminPasscode(passcode, env = process.env) {
  const expectedRaw = env?.ADMIN_PASSCODE || env?.ADMIN_PASSWORD;
  if (!expectedRaw) return false;
  const input = stripOuterQuotes(passcode);
  const expected = stripOuterQuotes(expectedRaw);
  if (!input || !expected) return false;

  const inputBuf = Buffer.from(input, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (inputBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(inputBuf, expectedBuf);
}

function extractAdminPasscode(req, body = null) {
  const headers = req?.headers;
  if (headers && typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'x-admin-passcode') {
        const val = Array.isArray(v) ? v[0] : v;
        if (typeof val === 'string' && val.trim()) return val.trim();
      }
    }
  }
  if (body && typeof body === 'object' && typeof body.passcode === 'string' && body.passcode.trim()) {
    return body.passcode.trim();
  }
  if (req?.query && typeof req.query.passcode === 'string' && req.query.passcode.trim()) {
    return req.query.passcode.trim();
  }
  return '';
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function withInProcessLock(lockName, fn) {
  const previous = IN_PROCESS_LOCKS.get(lockName) || Promise.resolve();
  let releaseCurrent;
  const current = new Promise(resolve => {
    releaseCurrent = resolve;
  });
  const tail = previous.then(() => current);
  IN_PROCESS_LOCKS.set(lockName, tail);

  await previous;
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (IN_PROCESS_LOCKS.get(lockName) === tail) {
      IN_PROCESS_LOCKS.delete(lockName);
    }
  }
}

async function releaseRedisLock(redisKey, token) {
  const evalRes = await kvCommand([
    'EVAL',
    "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    '1',
    redisKey,
    token
  ]);
  if (evalRes.ok) return;

  const getRes = await kvCommand(['GET', redisKey]);
  if (getRes.ok && getRes.result === token) {
    await kvCommand(['DEL', redisKey]);
  }
}

async function withStorageLock(lockName, fn, options = {}) {
  const safeName = String(lockName || 'default').trim() || 'default';
  const ttlMs = Math.max(500, Math.min(30000, Number(options.ttlMs) || 5000));
  const retryMs = Math.max(10, Math.min(500, Number(options.retryMs) || 35));
  const maxWaitMs = Math.max(100, Math.min(15000, Number(options.maxWaitMs) || 4000));

  return withInProcessLock(safeName, async () => {
    const cfg = getKvConfig();
    if (!cfg) {
      return fn();
    }

    const redisKey = `cozy:lock:${safeName}`;
    const token = crypto.randomBytes(12).toString('hex');
    const deadline = Date.now() + maxWaitMs;
    let acquiredRedis = false;

    while (Date.now() <= deadline) {
      const res = await kvCommand(['SET', redisKey, token, 'NX', 'PX', String(ttlMs)]);
      if (!res.ok) {
        // KV unavailable; proceed safely under in-process lock fallback
        break;
      }
      if (res.result === 'OK') {
        acquiredRedis = true;
        break;
      }
      await sleep(retryMs);
    }

    if (cfg && !acquiredRedis) {
      // Check if KV was actually reachable and genuinely busy
      const pingRes = await kvCommand(['GET', redisKey]);
      if (pingRes.ok && pingRes.result && pingRes.result !== token) {
        const err = new Error('Storage lock timeout');
        err.code = 'LOCK_TIMEOUT';
        throw err;
      }
    }

    try {
      return await fn();
    } finally {
      if (acquiredRedis) {
        await releaseRedisLock(redisKey, token);
      }
    }
  });
}

export {
  getData,
  setData,
  getLeaderboard,
  setLeaderboard,
  getStorageStatus,
  verifyAdminPasscode,
  extractAdminPasscode,
  getLeaderboardFieldKey,
  withStorageLock
};