import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import '../js/telegram-shell.js';

const TelegramShell = globalThis.TelegramShell;
const {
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
} = TelegramShell;

function createMockWebApp(overrides = {}) {
  const calls = [];
  const backButton = {
    show() { calls.push(['BackButton.show']); },
    hide() { calls.push(['BackButton.hide']); },
    onClick(fn) {
      calls.push(['BackButton.onClick', fn]);
      this._handler = fn;
    },
    offClick(fn) {
      calls.push(['BackButton.offClick', fn]);
      if (this._handler === fn) this._handler = null;
    }
  };
  const haptics = {
    notificationOccurred(type) { calls.push(['Haptic.notification', type]); },
    impactOccurred(style) { calls.push(['Haptic.impact', style]); },
    selectionChanged() { calls.push(['Haptic.selection']); }
  };

  const webApp = {
    initData: 'query_id=abc&user=%7B%22id%22%3A1%7D',
    platform: 'ios',
    ready() { calls.push(['ready']); },
    expand() { calls.push(['expand']); },
    setHeaderColor(color) { calls.push(['setHeaderColor', color]); },
    setBackgroundColor(color) { calls.push(['setBackgroundColor', color]); },
    BackButton: backButton,
    HapticFeedback: haptics,
    ...overrides
  };

  return { webApp, calls };
}

describe('TelegramShell detection & safe resolution', () => {
  test('exposes frozen API and defaults', () => {
    assert.equal(Object.isFrozen(TelegramShell), true);
    assert.equal(DEFAULT_HEADER_COLOR, '#1c120d');
    assert.equal(DEFAULT_BACKGROUND_COLOR, '#160f0c');
    assert.deepEqual(MODAL_PRIORITY, ['creator-modal', 'invite-modal', 'name-modal']);
  });

  test('returns null / false when window.Telegram is absent', () => {
    assert.equal(getTelegramWebApp({}), null);
    assert.equal(getTelegramWebApp(null), null);
    assert.equal(isTelegramWebApp(null), false);
    assert.equal(isTelegramWebApp(undefined), false);
  });

  test('treats regular browser stub (empty initData + platform unknown) as inactive', () => {
    const stub = { initData: '', platform: 'unknown' };
    assert.equal(isTelegramWebApp(stub), false);
    assert.deepEqual(initTelegramShell(stub), {
      active: false,
      readyCalled: false,
      expanded: false
    });
  });

  test('treats non-empty initData or known platform as active Telegram WebApp', () => {
    assert.equal(isTelegramWebApp({ initData: 'user=1', platform: 'unknown' }), true);
    assert.equal(isTelegramWebApp({ initData: '', platform: 'ios' }), true);
    assert.equal(isTelegramWebApp({ initData: '   ', platform: 'android' }), true);
  });
});

describe('TelegramShell initialization', () => {
  test('calls ready, expand, and applies cozy dark header/background colors', () => {
    const { webApp, calls } = createMockWebApp();
    const res = initTelegramShell(webApp);

    assert.deepEqual(res, {
      active: true,
      readyCalled: true,
      expanded: true,
      headerColored: true,
      backgroundColored: true
    });
    assert.deepEqual(calls, [
      ['ready'],
      ['expand'],
      ['setHeaderColor', '#1c120d'],
      ['setBackgroundColor', '#160f0c']
    ]);
  });

  test('does not throw when optional SDK methods are missing or throw', () => {
    const { webApp } = createMockWebApp({
      setHeaderColor() { throw new Error('unsupported in 6.0'); },
      setBackgroundColor: undefined
    });

    const res = initTelegramShell(webApp);
    assert.equal(res.active, true);
    assert.equal(res.readyCalled, true);
    assert.equal(res.expanded, true);
    assert.equal(res.headerColored, false);
    assert.equal(res.backgroundColored, false);
  });
});

describe('TelegramShell BackButton resolution & binding', () => {
  test('prioritizes open modals before view navigation', () => {
    assert.deepEqual(
      resolveBackAction({ activeModalId: 'creator-modal', currentView: 'view-lobby', hasActiveQuiz: true }),
      { type: 'close-modal', target: 'creator-modal' }
    );
    assert.deepEqual(
      resolveBackAction({ activeModalId: 'invite-modal', currentView: 'view-home', hasActiveQuiz: false }),
      { type: 'close-modal', target: 'invite-modal' }
    );
    assert.equal(
      shouldShowBackButton({ activeModalId: 'name-modal', currentView: 'view-home', hasActiveQuiz: false }),
      true
    );
  });

  test('maps view transitions cleanly', () => {
    assert.deepEqual(
      resolveBackAction({ currentView: 'view-quiz', hasActiveQuiz: true }),
      { type: 'view', target: 'view-lobby', stopQuiz: true }
    );
    assert.deepEqual(
      resolveBackAction({ currentView: 'view-quiz', hasActiveQuiz: false }),
      { type: 'view', target: 'view-home', stopQuiz: true }
    );
    assert.deepEqual(
      resolveBackAction({ currentView: 'view-results', hasActiveQuiz: true }),
      { type: 'view', target: 'view-lobby', stopQuiz: false }
    );
    assert.deepEqual(
      resolveBackAction({ currentView: 'view-lobby', hasActiveQuiz: true }),
      { type: 'view', target: 'view-home', stopQuiz: false }
    );
    assert.deepEqual(
      resolveBackAction({ currentView: 'view-home', hasActiveQuiz: false }),
      { type: 'none', target: null }
    );
    assert.equal(shouldShowBackButton({ currentView: 'view-home' }), false);
  });

  test('syncs BackButton visibility and binds/unbinds click handler', () => {
    const { webApp, calls } = createMockWebApp();
    let clicked = 0;
    const unsub = bindBackButton(webApp, () => { clicked++; });

    assert.equal(syncBackButton(webApp, true), true);
    webApp.BackButton._handler();
    assert.equal(clicked, 1);

    assert.equal(syncBackButton(webApp, false), true);
    unsub();

    assert.equal(calls[0][0], 'BackButton.onClick');
    assert.deepEqual(calls[1], ['BackButton.show']);
    assert.deepEqual(calls[2], ['BackButton.hide']);
    assert.equal(calls[3][0], 'BackButton.offClick');
  });

  test('gracefully no-ops BackButton calls when inactive or missing', () => {
    const stub = { initData: '', platform: 'unknown' };
    assert.equal(syncBackButton(stub, true), false);
    const unsub = bindBackButton(stub, () => {});
    assert.doesNotThrow(() => unsub());
  });
});

describe('TelegramShell HapticFeedback', () => {
  test('triggers notification, impact, and selection haptics inside Telegram', () => {
    const { webApp, calls } = createMockWebApp();

    assert.equal(triggerHaptic(webApp, 'notification', 'success'), true);
    assert.equal(triggerHaptic(webApp, 'notification', 'error'), true);
    assert.equal(triggerHaptic(webApp, 'impact', 'light'), true);
    assert.equal(triggerHaptic(webApp, 'selection'), true);

    assert.deepEqual(calls, [
      ['Haptic.notification', 'success'],
      ['Haptic.notification', 'error'],
      ['Haptic.impact', 'light'],
      ['Haptic.selection']
    ]);
  });

  test('safely no-ops when inactive, missing HapticFeedback, or throwing', () => {
    assert.equal(triggerHaptic(null, 'notification', 'success'), false);
    assert.equal(triggerHaptic({ initData: '', platform: 'unknown' }, 'impact', 'light'), false);

    const { webApp } = createMockWebApp({
      HapticFeedback: {
        notificationOccurred() { throw new Error('not supported'); }
      }
    });
    assert.equal(triggerHaptic(webApp, 'notification', 'success'), false);
    assert.equal(triggerHaptic(webApp, 'selection'), false);
  });
});
