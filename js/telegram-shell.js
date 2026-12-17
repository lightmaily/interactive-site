(function initTelegramShellModule(root) {
  'use strict';

  const DEFAULT_HEADER_COLOR = '#1c120d';
  const DEFAULT_BACKGROUND_COLOR = '#160f0c';

  const MODAL_PRIORITY = Object.freeze([
    'creator-modal',
    'invite-modal',
    'name-modal'
  ]);

  function getTelegramWebApp(win) {
    const target = win === undefined ? root : win;
    const webApp = target && target.Telegram && target.Telegram.WebApp;
    return webApp && typeof webApp === 'object' ? webApp : null;
  }

  function isTelegramWebApp(webApp) {
    if (!webApp || typeof webApp !== 'object') return false;

    const initData = typeof webApp.initData === 'string' ? webApp.initData.trim() : '';
    if (initData.length > 0) return true;

    const platform = typeof webApp.platform === 'string' ? webApp.platform.trim().toLowerCase() : '';
    if (platform && platform !== 'unknown') return true;

    return false;
  }

  function safeCall(fn, thisArg, ...args) {
    if (typeof fn !== 'function') return false;
    try {
      fn.apply(thisArg, args);
      return true;
    } catch {
      return false;
    }
  }

  function initTelegramShell(webApp, options = {}) {
    if (!isTelegramWebApp(webApp)) {
      return { active: false, readyCalled: false, expanded: false };
    }

    const headerColor = options.headerColor || DEFAULT_HEADER_COLOR;
    const backgroundColor = options.backgroundColor || DEFAULT_BACKGROUND_COLOR;

    const readyCalled = safeCall(webApp.ready, webApp);
    const expanded = safeCall(webApp.expand, webApp);
    const headerColored = safeCall(webApp.setHeaderColor, webApp, headerColor);
    const backgroundColored = safeCall(webApp.setBackgroundColor, webApp, backgroundColor);

    return {
      active: true,
      readyCalled,
      expanded,
      headerColored,
      backgroundColored
    };
  }

  function resolveBackAction({ activeModalId = null, currentView = 'view-home', hasActiveQuiz = false } = {}) {
    if (activeModalId) {
      return { type: 'close-modal', target: activeModalId };
    }

    if (currentView === 'view-quiz') {
      return hasActiveQuiz
        ? { type: 'view', target: 'view-lobby', stopQuiz: true }
        : { type: 'view', target: 'view-home', stopQuiz: true };
    }

    if (currentView === 'view-results') {
      return hasActiveQuiz
        ? { type: 'view', target: 'view-lobby', stopQuiz: false }
        : { type: 'view', target: 'view-home', stopQuiz: false };
    }

    if (currentView === 'view-lobby' || currentView === 'view-quizzes' || currentView === 'view-my-quizzes') {
      return { type: 'view', target: 'view-home', stopQuiz: false };
    }

    return { type: 'none', target: null };
  }

  function shouldShowBackButton(state) {
    return resolveBackAction(state).type !== 'none';
  }

  function syncBackButton(webApp, shouldShow) {
    if (!isTelegramWebApp(webApp)) return false;
    const backButton = webApp.BackButton;
    if (!backButton || typeof backButton !== 'object') return false;

    return shouldShow
      ? safeCall(backButton.show, backButton)
      : safeCall(backButton.hide, backButton);
  }

  function bindBackButton(webApp, handler) {
    if (!isTelegramWebApp(webApp) || typeof handler !== 'function') {
      return () => {};
    }
    const backButton = webApp.BackButton;
    if (!backButton || typeof backButton.onClick !== 'function') {
      return () => {};
    }

    safeCall(backButton.onClick, backButton, handler);
    return () => {
      safeCall(backButton.offClick, backButton, handler);
    };
  }

  function triggerHaptic(webApp, kind, value) {
    if (!isTelegramWebApp(webApp)) return false;
    const haptics = webApp.HapticFeedback;
    if (!haptics || typeof haptics !== 'object') return false;

    if (kind === 'notification') {
      const type = value === 'error' || value === 'warning' ? value : 'success';
      return safeCall(haptics.notificationOccurred, haptics, type);
    }

    if (kind === 'impact') {
      const style = ['light', 'medium', 'heavy', 'rigid', 'soft'].includes(value) ? value : 'light';
      return safeCall(haptics.impactOccurred, haptics, style);
    }

    if (kind === 'selection') {
      return safeCall(haptics.selectionChanged, haptics);
    }

    return false;
  }

  function normalizeBotUsername(raw) {
    if (typeof raw !== 'string') return null;
    const name = raw.trim().replace(/^@+/, '');
    return /^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(name) ? name : null;
  }

  function parseStartParamQuizId(rawParam) {
    if (typeof rawParam !== 'string') return null;
    let value = rawParam.trim();
    if (!value) return null;
    try {
      value = decodeURIComponent(value);
    } catch {
      // keep raw value when decoding fails
    }
    value = value.trim();
    if (value.startsWith('quiz_')) value = value.slice(5).trim();
    return value || null;
  }

  function extractStartParam(webApp, search) {
    const fromWebApp = parseStartParamQuizId(webApp?.initDataUnsafe?.start_param);
    if (fromWebApp) return fromWebApp;
    try {
      const query = new URLSearchParams(typeof search === 'string' ? search : '');
      return parseStartParamQuizId(query.get('tgWebAppStartParam'));
    } catch {
      return null;
    }
  }

  function buildTelegramDeepLink(botUsername, quizId) {
    const bot = normalizeBotUsername(botUsername);
    const id = typeof quizId === 'string' ? quizId.trim() : '';
    if (!bot || !id) return null;
    return `https://t.me/${bot}?startapp=${encodeURIComponent(id)}`;
  }

  function buildTelegramShareUrl({ url, text } = {}) {
    return `https://t.me/share/url?url=${encodeURIComponent(url || '')}&text=${encodeURIComponent(text || '')}`;
  }

  function openTelegramShare(webApp, shareUrl, win) {
    if (isTelegramWebApp(webApp) && typeof webApp.openTelegramLink === 'function') {
      if (safeCall(webApp.openTelegramLink, webApp, shareUrl)) return 'telegram';
    }
    const target = win === undefined ? root : win;
    if (target && typeof target.open === 'function') {
      let opened = null;
      try {
        opened = target.open(shareUrl, '_blank', 'noopener,noreferrer');
      } catch {
        opened = null;
      }
      if (opened) return 'window';
    }
    if (target && target.location) {
      target.location.href = shareUrl;
      return 'location';
    }
    return null;
  }

  const api = Object.freeze({
    normalizeBotUsername,
    parseStartParamQuizId,
    extractStartParam,
    buildTelegramDeepLink,
    buildTelegramShareUrl,
    openTelegramShare,
    DEFAULT_HEADER_COLOR,
    DEFAULT_BACKGROUND_COLOR,
    MODAL_PRIORITY,
    getTelegramWebApp,
    isTelegramWebApp,
    initTelegramShell,
    resolveBackAction,
    shouldShowBackButton,
    syncBackButton,
    bindBackButton,
    triggerHaptic
  });

  if (root && typeof root === 'object') {
    root.TelegramShell = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
