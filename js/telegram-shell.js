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

    if (currentView === 'view-lobby') {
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

  const api = Object.freeze({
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
