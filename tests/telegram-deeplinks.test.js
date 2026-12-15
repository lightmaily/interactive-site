import { test, describe, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import telegramAuthHandler from '../api/telegram-auth.js';
import quizPageHandler from '../api/quiz-page.js';
import { getData, setData } from '../api/_storage.js';

const shellSource = fs.readFileSync(path.join(process.cwd(), 'js', 'telegram-shell.js'), 'utf8');
const sandbox = { URLSearchParams };
sandbox.globalThis = sandbox;
vm.runInNewContext(shellSource, sandbox);
const shell = sandbox.TelegramShell;

const originalUsername = process.env.TELEGRAM_BOT_USERNAME;
const originalToken = process.env.TELEGRAM_BOT_TOKEN;
const originalTmp = process.env.COZY_TMP_DIR;
const TMP_DIR = path.join('/tmp', `cozy-interactive-store-deeplinks-${process.pid}`);

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; },
    send(p) { this.body = p; return this; }
  };
}

function restoreEnv(key, value) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  restoreEnv('TELEGRAM_BOT_USERNAME', originalUsername);
  restoreEnv('TELEGRAM_BOT_TOKEN', originalToken);
  restoreEnv('COZY_TMP_DIR', originalTmp);
});

after(() => {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('start param parsing', () => {
  test('parseStartParamQuizId handles raw, prefixed, encoded and empty values', () => {
    assert.equal(shell.parseStartParamQuizId('abc-1'), 'abc-1');
    assert.equal(shell.parseStartParamQuizId('  quiz_abc-1 '), 'abc-1');
    assert.equal(shell.parseStartParamQuizId('quiz_%D0%B0%D0%B1'), 'аб');
    assert.equal(shell.parseStartParamQuizId('%E0%A4%A'), '%E0%A4%A');
    assert.equal(shell.parseStartParamQuizId('   '), null);
    assert.equal(shell.parseStartParamQuizId('quiz_'), null);
    assert.equal(shell.parseStartParamQuizId(undefined), null);
  });

  test('extractStartParam prefers initDataUnsafe and falls back to query', () => {
    const webApp = { initDataUnsafe: { start_param: 'fromApp' } };
    assert.equal(shell.extractStartParam(webApp, '?tgWebAppStartParam=fromQuery'), 'fromApp');
    assert.equal(shell.extractStartParam(null, '?tgWebAppStartParam=quiz_fromQuery'), 'fromQuery');
    assert.equal(shell.extractStartParam({ initDataUnsafe: {} }, '?tgWebAppStartParam=q1'), 'q1');
    assert.equal(shell.extractStartParam(null, ''), null);
    assert.equal(shell.extractStartParam(null, '?tgWebAppStartParam=%20'), null);
  });
});

describe('deep link & share builders', () => {
  test('buildTelegramDeepLink validates bot and quiz id', () => {
    assert.equal(shell.buildTelegramDeepLink('my_bot', 'q 1'), 'https://t.me/my_bot?startapp=q%201');
    assert.equal(shell.buildTelegramDeepLink('@my_bot', 'q1'), 'https://t.me/my_bot?startapp=q1');
    assert.equal(shell.buildTelegramDeepLink(null, 'q1'), null);
    assert.equal(shell.buildTelegramDeepLink('my_bot', ''), null);
    assert.equal(shell.normalizeBotUsername(' @my_bot '), 'my_bot');
    assert.equal(shell.normalizeBotUsername('bad name!'), null);
  });

  test('buildTelegramShareUrl encodes url and garland text', () => {
    const text = '🍂 Пройди интерактив «X» и зажги свою гирлянду!';
    const url = shell.buildTelegramShareUrl({ url: 'https://t.me/my_bot?startapp=q1', text });
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, 'https://t.me/share/url');
    assert.equal(parsed.searchParams.get('url'), 'https://t.me/my_bot?startapp=q1');
    assert.equal(parsed.searchParams.get('text'), text);
  });
});

describe('openTelegramShare', () => {
  const miniApp = (extra = {}) => ({ initData: 'x=1', platform: 'ios', ...extra });

  test('uses openTelegramLink inside Mini App', () => {
    const calls = [];
    const webApp = miniApp({ openTelegramLink: u => calls.push(u) });
    const win = { open() { throw new Error('no'); }, location: {} };
    assert.equal(shell.openTelegramShare(webApp, 'https://t.me/share/url?x', win), 'telegram');
    assert.deepEqual(calls, ['https://t.me/share/url?x']);
  });

  test('falls back to window.open when openTelegramLink is absent or throws', () => {
    const opened = [];
    const win = { open: (...a) => { opened.push(a); return {}; }, location: {} };
    assert.equal(shell.openTelegramShare(miniApp(), 'u', win), 'window');
    const throwing = miniApp({ openTelegramLink() { throw new Error('x'); } });
    assert.equal(shell.openTelegramShare(throwing, 'u', win), 'window');
    assert.equal(shell.openTelegramShare(null, 'u', win), 'window');
    assert.deepEqual(opened[0], ['u', '_blank', 'noopener,noreferrer']);
  });

  test('falls back to location.href when popup is blocked', () => {
    const win = { open: () => null, location: { href: '' } };
    assert.equal(shell.openTelegramShare(null, 'https://t.me/share/url?y', win), 'location');
    assert.equal(win.location.href, 'https://t.me/share/url?y');
  });
});

describe('api/telegram-auth botUsername', () => {
  test('exposes sanitized username (null when unset) on success', async () => {
    const crypto = await import('node:crypto');
    const token = '123456789:TEST_BOT_TOKEN_SECRET_VALUE';
    process.env.TELEGRAM_BOT_TOKEN = token;
    const params = new URLSearchParams();
    params.set('auth_date', String(Math.floor(Date.now() / 1000)));
    params.set('user', JSON.stringify({ id: 1, first_name: 'A' }));
    const dcs = [...params.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
    params.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
    const initData = params.toString();

    process.env.TELEGRAM_BOT_USERNAME = ' @cozy_bot ';
    const res1 = createRes();
    await telegramAuthHandler({ method: 'POST', body: { initData } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.botUsername, 'cozy_bot');
    assert.ok(!JSON.stringify(res1.body).includes(token));

    delete process.env.TELEGRAM_BOT_USERNAME;
    const res2 = createRes();
    await telegramAuthHandler({ method: 'POST', body: { initData } }, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.botUsername, null);
  });
});

describe('api/quiz-page', () => {
  beforeEach(async () => {
    process.env.COZY_TMP_DIR = TMP_DIR;
    await setData('quizzes', [
      { id: 'q1', title: 'Уют <1>', badge: 'B', description: 'D', author: 'A' }
    ]);
  });

  test('keeps OG tags, garland default copy, and conditional bot meta', async () => {
    delete process.env.TELEGRAM_BOT_USERNAME;
    const resA = createRes();
    await quizPageHandler({ query: { id: 'q1' } }, resA);
    assert.equal(resA.statusCode, 200);
    assert.equal(resA.headers['Cache-Control'], 'no-store');
    assert.match(resA.body, /<meta property="og:title" content="Уют &lt;1&gt; — Уютные интерактивы"/);
    assert.match(resA.body, /twitter:description/);
    assert.doesNotMatch(resA.body, /telegram-bot-username/);

    const resB = createRes();
    await quizPageHandler({ query: { id: 'missing' } }, resB);
    assert.match(resB.body, /<meta name="description" content="Осенне-зимние квизы, гирлянды и таблица лидеров"/);

    process.env.TELEGRAM_BOT_USERNAME = '@cozy"bot';
    const resC = createRes();
    await quizPageHandler({ query: { id: 'q1' } }, resC);
    assert.match(resC.body, /<meta name="telegram-bot-username" content="cozy&quot;bot" \/>/);
    assert.ok(typeof getData === 'function');
  });
});

describe('app-core deep-link precedence & shareQuizTelegram', () => {
  const coreSource = fs.readFileSync(path.join(process.cwd(), 'js', 'app-core.js'), 'utf8');

  function loadApp({ pathname = '/', search = '', telegram = undefined, openImpl = () => ({}) } = {}) {
    const opened = [];
    const location = { origin: 'https://cozy.example', pathname, search, href: `https://cozy.example${pathname}${search}` };
    const win = {
      location,
      Telegram: telegram,
      URLSearchParams,
      addEventListener() {},
      open: (...args) => {
        opened.push(args);
        return openImpl(...args);
      }
    };
    const ctx = {
      window: win,
      globalThis: win,
      document: { title: 'Уютные интерактивы', querySelector: () => null },
      URLSearchParams
    };
    win.window = win;
    vm.runInNewContext(shellSource, ctx);
    vm.runInNewContext(coreSource, ctx);
    const app = win.app;
    app.showToast = () => {};
    app.state.quizzes = [{ id: 'quiz-a', title: 'Осенний вечер' }];
    return { app, opened, location };
  }

  test('explicit /quiz/:id route takes precedence over Telegram startapp and query param', () => {
    const tg = { WebApp: { initData: 'user=1', platform: 'ios', initDataUnsafe: { start_param: 'quiz-from-tg' } } };
    const { app } = loadApp({ pathname: '/quiz/quiz-a', search: '?tgWebAppStartParam=quiz-b', telegram: tg });
    assert.equal(app.getInitialQuizId(), 'quiz-a');
  });

  test('falls back to Telegram start_param and ?tgWebAppStartParam when no explicit route', () => {
    const tg = { WebApp: { initData: 'user=1', platform: 'ios', initDataUnsafe: { start_param: 'quiz_quiz-a' } } };
    const { app: appTg } = loadApp({ pathname: '/', search: '?tgWebAppStartParam=quiz-b', telegram: tg });
    assert.equal(appTg.getInitialQuizId(), 'quiz-a');

    const { app: appQuery } = loadApp({ pathname: '/', search: '?tgWebAppStartParam=quiz_quiz-a' });
    assert.equal(appQuery.getInitialQuizId(), 'quiz-a');
  });

  test('shareQuizTelegram uses t.me/<bot>?startapp=<id> via openTelegramLink in Mini App and /quiz/:id on web', () => {
    const tgLinks = [];
    const tg = {
      WebApp: {
        initData: 'user=1',
        platform: 'ios',
        openTelegramLink: url => tgLinks.push(url)
      }
    };
    const { app: tgApp, opened: tgWinOpened } = loadApp({ telegram: tg });
    tgApp.state.isTelegramMiniApp = true;
    tgApp.state.telegramBotUsername = 'my_bot';
    tgApp.shareQuizTelegram('quiz-a');

    assert.equal(tgLinks.length, 1);
    assert.equal(tgWinOpened.length, 0);
    const parsedTg = new URL(tgLinks[0]);
    assert.equal(parsedTg.origin + parsedTg.pathname, 'https://t.me/share/url');
    assert.equal(parsedTg.searchParams.get('url'), 'https://t.me/my_bot?startapp=quiz-a');
    assert.match(parsedTg.searchParams.get('text'), /и зажги свою гирлянду!/);

    // Mini App without botUsername falls back to /quiz/:id
    tgApp.state.telegramBotUsername = null;
    tgApp.shareQuizTelegram('quiz-a');
    assert.equal(new URL(tgLinks[1]).searchParams.get('url'), 'https://cozy.example/quiz/quiz-a');

    // Open web uses window.open with /quiz/:id
    const { app: webApp, opened: webOpened } = loadApp({});
    webApp.shareQuizTelegram('quiz-a');
    assert.equal(webOpened.length, 1);
    const parsedWeb = new URL(webOpened[0][0]);
    assert.equal(parsedWeb.searchParams.get('url'), 'https://cozy.example/quiz/quiz-a');
    assert.match(parsedWeb.searchParams.get('text'), /и зажги свою гирлянду!/);
  });
});
