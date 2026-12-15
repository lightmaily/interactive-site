const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

window.app = {
  state: {
    username: '',
    quizzes: [],
    leaderboards: {},
    activeQuiz: null,
    initialRouteQuizId: null,
    pendingQuizIdAfterName: null,
    startQuizAfterNameSubmit: false,
    currentQuestionIndex: 0,
    currentScore: 0,
    playMode: 'relaxed',
    quizStartTimeMs: null,
    quizElapsedSec: 0,
    timerIntervalId: null,
    answerAdvanceTimerId: null,
    homeSearch: '',
    homeTagFilter: 'ALL',
    ownerSession: null,
    editingQuizId: null,
    builderDefaultOptionCount: 4,
    builderUndoSnapshot: null,
    isAdminUnlocked: false,
    adminPasscode: '',
    secretTapCount: 0,
    secretTapTimer: null,
    isTelegramMiniApp: false,
    telegramBackUnsubscribe: null,
    telegramUser: null,
    telegramInitData: '',
    telegramBotUsername: null
  },

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  isViewVisible(viewId) {
    const el = document.getElementById(viewId);
    return Boolean(el && !el.classList.contains('hidden'));
  },

  handleLogoSecretTap() {
    this.state.secretTapCount++;
    clearTimeout(this.state.secretTapTimer);
    if (this.state.secretTapCount >= 5) {
      this.state.secretTapCount = 0;
      window.location.href = '/admin.html';
      return;
    }
    this.state.secretTapTimer = setTimeout(() => {
      this.state.secretTapCount = 0;
    }, 1500);
  },

  toggleAdminModal() {
    window.location.href = '/admin.html';
  },

  getQuizIdFromUrl() {
    try {
      const pathMatch = window.location.pathname.match(/^\/quiz\/([^/]+)\/?$/);
      if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
      const queryId = new URLSearchParams(window.location.search).get('quiz');
      return queryId ? queryId.trim() : null;
    } catch {
      return null;
    }
  },

  getInitialQuizId() {
    const routeQuizId = this.getQuizIdFromUrl();
    if (routeQuizId) return routeQuizId;
    if (!window.TelegramShell) return null;
    return window.TelegramShell.extractStartParam(this.getTelegramWebApp(), window.location.search);
  },

  getQuizUrl(quizId) {
    return `${window.location.origin}/quiz/${encodeURIComponent(quizId)}`;
  },

  syncUrlForHome(replace = false) {
    if (window.location.pathname !== '/' || window.location.search) {
      history[replace ? 'replaceState' : 'pushState']({ view: 'home' }, '', '/');
    }
    document.title = 'Уютные интерактивы';
  },

  syncUrlForQuiz(quizId, replace = false) {
    const targetPath = `/quiz/${encodeURIComponent(quizId)}`;
    if (window.location.pathname !== targetPath || window.location.search) {
      history[replace ? 'replaceState' : 'pushState']({ view: 'quiz-page', quizId }, '', targetPath);
    }
  },

  async copyQuizLink(quizId = null) {
    const id = quizId || this.state.activeQuiz?.id;
    if (!id) return;
    const url = this.getQuizUrl(id);
    try {
      await navigator.clipboard.writeText(url);
      this.showToast('Ссылка на страницу интерактива скопирована!', '🔗');
    } catch {
      window.prompt('Скопируйте ссылку на интерактив:', url);
    }
  },

  shareQuizTelegram(quizId = null) {
    const targetId = quizId || this.state.activeQuiz?.id;
    const quiz = (targetId && this.state.quizzes.find(q => q.id === targetId)) || this.state.activeQuiz || null;
    const shell = window.TelegramShell;
    const webApp = this.getTelegramWebApp();
    const webUrl = quiz ? this.getQuizUrl(quiz.id) : window.location.href;
    const deepLink = shell && this.state.isTelegramMiniApp && quiz?.id && this.state.telegramBotUsername
      ? shell.buildTelegramDeepLink(this.state.telegramBotUsername, quiz.id)
      : null;
    const url = deepLink || webUrl;
    const title = quiz?.title || document.title || 'Уютные интерактивы';
    const text = `🍂 Пройди интерактив «${title}» и зажги свою гирлянду!`;

    if (shell) {
      const shareUrl = shell.buildTelegramShareUrl({ url, text });
      shell.openTelegramShare(webApp, shareUrl, window);
    } else {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
      const opened = window.open(shareUrl, '_blank', 'noopener,noreferrer');
      if (!opened) window.location.href = shareUrl;
    }
    this.showToast('Открываем Telegram для отправки ссылки...', '✈️');
  },

  updateUserDisplay() {
    const el = document.getElementById('current-user-display');
    if (el) el.textContent = this.state.username || 'Гость';
  },

  createParticles() {
    const container = document.getElementById('particles-container');
    if (!container) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const symbols = ['🍂', '🍁', '❄️', '✨', '🍃'];
    const count = window.innerWidth < 640 ? 8 : 20;

    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'particle';
      el.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      el.style.left = `${Math.random() * 92 + 4}%`;
      el.style.fontSize = `${Math.random() * 10 + 12}px`;
      el.style.animationDuration = `${Math.random() * 10 + 12}s`;
      el.style.animationDelay = `${Math.random() * 10}s`;
      container.appendChild(el);
    }
  },

  loadData() {
    try {
      this.state.quizzes = JSON.parse(localStorage.getItem('cozy_quizzes') || '[]');
      this.state.leaderboards = JSON.parse(localStorage.getItem('cozy_leaderboards') || '{}');
    } catch {
      this.state.quizzes = [];
      this.state.leaderboards = {};
    }
  },

  saveLeaderboards() {
    localStorage.setItem('cozy_leaderboards', JSON.stringify(this.state.leaderboards));
  },

  saveQuizzes() {
    localStorage.setItem('cozy_quizzes', JSON.stringify(this.state.quizzes));
  },

  openNameModal(options = {}) {
    const modal = document.getElementById('name-modal');
    const input = document.getElementById('username-input');
    this.state.pendingQuizIdAfterName = options.quizId || null;
    this.state.startQuizAfterNameSubmit = Boolean(options.startQuiz);
    input.value = this.state.username;
    modal.classList.remove('hidden');
    this.syncBodyScrollLock?.();
    this.syncTelegramBackButton();
    setTimeout(() => input.focus(), 100);
  },

  closeNameModal() {
    document.getElementById('name-modal')?.classList.add('hidden');
    this.syncBodyScrollLock?.();
    this.syncTelegramBackButton();
  },

  getTelegramWebApp() {
    return window.TelegramShell ? window.TelegramShell.getTelegramWebApp(window) : null;
  },

  initTelegramWebApp() {
    if (!window.TelegramShell) return;
    const webApp = this.getTelegramWebApp();
    const result = window.TelegramShell.initTelegramShell(webApp);
    this.state.isTelegramMiniApp = Boolean(result.active);
    document.body?.classList.toggle('tg-webapp', this.state.isTelegramMiniApp);

    if (typeof this.state.telegramBackUnsubscribe === 'function') {
      this.state.telegramBackUnsubscribe();
      this.state.telegramBackUnsubscribe = null;
    }

    if (this.state.isTelegramMiniApp) {
      this.state.telegramBackUnsubscribe = window.TelegramShell.bindBackButton(webApp, () => {
        this.handleTelegramBack();
      });
      this.syncTelegramBackButton();
    }
  },

  getActiveModalId() {
    const modalIds = window.TelegramShell?.MODAL_PRIORITY || ['creator-modal', 'invite-modal', 'name-modal'];
    return modalIds.find(id => {
      const el = document.getElementById(id);
      return Boolean(el && !el.classList.contains('hidden'));
    }) || null;
  },

  getCurrentViewId() {
    const views = ['view-home', 'view-lobby', 'view-quiz', 'view-results'];
    return views.find(id => this.isViewVisible(id)) || 'view-home';
  },

  syncTelegramBackButton() {
    if (!this.state.isTelegramMiniApp || !window.TelegramShell) return;
    const webApp = this.getTelegramWebApp();
    const shouldShow = window.TelegramShell.shouldShowBackButton({
      activeModalId: this.getActiveModalId(),
      currentView: this.getCurrentViewId(),
      hasActiveQuiz: Boolean(this.state.activeQuiz)
    });
    window.TelegramShell.syncBackButton(webApp, shouldShow);
  },

  handleTelegramBack() {
    if (!window.TelegramShell) return;
    const action = window.TelegramShell.resolveBackAction({
      activeModalId: this.getActiveModalId(),
      currentView: this.getCurrentViewId(),
      hasActiveQuiz: Boolean(this.state.activeQuiz)
    });

    if (action.type === 'close-modal') {
      if (action.target === 'creator-modal') this.closeCreatorModal?.();
      else if (action.target === 'invite-modal') this.closeInviteModal?.();
      else if (action.target === 'name-modal') this.closeNameModal();
      return;
    }

    if (action.type === 'view') {
      if (action.stopQuiz) {
        this.stopQuizTimer?.();
        this.setQuizActiveChrome?.(false);
      }

      if (action.target === 'view-lobby' && this.state.activeQuiz?.id) {
        this.openLobby(this.state.activeQuiz.id, { replaceHistory: true });
      } else {
        this.showHome();
      }
    }
  },

  async authenticateTelegramUser() {
    if (!this.state.isTelegramMiniApp) return false;
    const webApp = this.getTelegramWebApp();
    const initData = typeof webApp?.initData === 'string' ? webApp.initData.trim() : '';
    if (!initData) return false;

    try {
      const res = await fetch('/api/telegram-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data.user?.telegramId) {
        return false;
      }

      const telegramId = String(data.user.telegramId);
      const telegramUsername = data.user.telegramUsername || null;
      const displayName = String(data.user.displayName || 'Гость').trim().slice(0, 24) || 'Гость';

      this.state.telegramUser = {
        id: telegramId,
        telegramId,
        username: telegramUsername,
        telegramUsername,
        defaultName: displayName,
        displayName
      };
      this.state.telegramInitData = initData;
      if (typeof data.botUsername === 'string' && data.botUsername.trim()) {
        this.state.telegramBotUsername = data.botUsername.trim();
      }

      if (!this.state.username) {
        this.state.username = displayName;
        this.updateUserDisplay();
      }

      this.closeNameModal();
      this.syncInviteModalTelegramStatus?.();
      if (this.state.ownerSession?.ownerToken) {
        this.verifyOwnerSession?.();
      }
      if (this.state.activeQuiz?.id) {
        this.refreshActiveLeaderboardViews?.(this.state.activeQuiz.id);
      }
      return true;
    } catch {
      return false;
    }
  },

  triggerHaptic(kind, value) {
    if (!this.state.isTelegramMiniApp || !window.TelegramShell) return false;
    return window.TelegramShell.triggerHaptic(this.getTelegramWebApp(), kind, value);
  },

  showToast(message, icon = '✨') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    document.getElementById('toast-message').textContent = message;
    document.getElementById('toast-icon').textContent = icon;
    toast.classList.remove('-translate-y-4', 'translate-x-full', 'opacity-0');
    clearTimeout(this.state.toastTimerId);
    this.state.toastTimerId = setTimeout(() => {
      toast.classList.add('-translate-y-4', 'opacity-0');
    }, 3500);
  },

  switchView(viewId) {
    ['view-home', 'view-lobby', 'view-quiz', 'view-results'].forEach(id => {
      document.getElementById(id).classList.toggle('hidden', id !== viewId);
    });
    const wrapper = document.getElementById('main-wrapper');
    wrapper.classList.toggle('max-w-7xl', viewId === 'view-quiz');
    wrapper.classList.toggle('max-w-4xl', viewId !== 'view-quiz');
    this.syncTelegramBackButton();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async fetchGlobalQuizzes() {
    try {
      const res = await fetch('/api/quizzes', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.quizzes)) return;

      this.state.quizzes = data.quizzes;
      this.saveQuizzes();

      if (this.state.ownerSession?.ownedQuizId) {
        const stillExists = this.state.quizzes.some(q => q.id === this.state.ownerSession.ownedQuizId);
        if (!stillExists) {
          this.saveOwnerSession({
            ...this.state.ownerSession,
            ownedQuizId: null
          });
        }
      }

      if (this.state.initialRouteQuizId) {
        const targetId = this.state.initialRouteQuizId;
        this.state.initialRouteQuizId = null;
        const found = this.state.quizzes.find(q => q.id === targetId);
        if (found) {
          this.openLobby(found.id, { replaceHistory: true });
          return;
        }
        this.showToast('Интерактив по этой ссылке не найден', '🕯️');
        this.syncUrlForHome(true);
      }

      if (this.isViewVisible('view-home')) this.renderHome();
      if (this.state.activeQuiz) {
        const refreshed = this.state.quizzes.find(q => q.id === this.state.activeQuiz.id);
        if (refreshed) {
          this.state.activeQuiz = refreshed;
          if (this.isViewVisible('view-lobby')) this.openLobby(refreshed.id, { replaceHistory: true });
        }
      }
    } catch {}
  },

  async fetchGlobalLeaderboards(targetQuizId = null) {
    try {
      const query = targetQuizId ? `?quizId=${encodeURIComponent(targetQuizId)}` : '';
      const res = await fetch(`/api/leaderboard${query}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      if (targetQuizId && Array.isArray(data.leaderboard)) {
        this.state.leaderboards[targetQuizId] = data.leaderboard;
        this.saveLeaderboards();
        this.refreshActiveLeaderboardViews(targetQuizId);
        return;
      }

      if (data.leaderboards && typeof data.leaderboards === 'object') {
        this.state.leaderboards = { ...this.state.leaderboards, ...data.leaderboards };
        this.saveLeaderboards();
        if (this.isViewVisible('view-home')) this.renderHome();
        if (this.state.activeQuiz && this.isViewVisible('view-quiz')) {
          this.renderLeaderboard(this.state.activeQuiz.id, 'quiz-live-leaderboard');
        }
      }
    } catch {}
  },

  async submitScoreToGlobal(quizId, name, score, total, date, mode = 'relaxed', durationSec = null) {
    try {
      const payload = { quizId, name, score, total, date, mode, durationSec };
      if (this.state.telegramInitData) {
        payload.initData = this.state.telegramInitData;
      }
      const res = await fetch('/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.leaderboard)) return;

      this.state.leaderboards[quizId] = data.leaderboard;
      this.saveLeaderboards();
      this.renderLeaderboard(quizId, 'results-leaderboard');
      this.renderHome();
    } catch {}
  },

  bindEvents() {
    document.getElementById('name-form').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('username-input').value.trim().slice(0, 24);
      if (!name) return;

      const hadNameBefore = Boolean(this.state.username);
      this.state.username = name;
      localStorage.setItem('cozy_username', name);
      this.updateUserDisplay();
      this.closeNameModal();
      this.showToast(hadNameBefore ? `Приятно снова видеть, ${name}!` : `Добро пожаловать, ${name}!`, hadNameBefore ? '🧣' : '✨');

      const pendingQuizId = this.state.pendingQuizIdAfterName;
      const shouldStart = this.state.startQuizAfterNameSubmit;
      this.state.pendingQuizIdAfterName = null;
      this.state.startQuizAfterNameSubmit = false;

      if (pendingQuizId) {
        const quiz = this.state.quizzes.find(q => q.id === pendingQuizId);
        if (quiz) this.state.activeQuiz = quiz;
      }
      if (shouldStart && this.state.activeQuiz) this.startQuiz();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.verifyOwnerSession();
      }
    });

    window.addEventListener('hashchange', () => {
      if (window.location.hash === '#admin') this.toggleAdminModal();
    });

    window.addEventListener('popstate', () => {
      const routeQuizId = this.getQuizIdFromUrl();
      const quiz = routeQuizId ? this.state.quizzes.find(q => q.id === routeQuizId) : null;
      if (quiz) this.openLobby(quiz.id, { skipHistory: true });
      else this.showHome({ skipHistory: true });
    });

    document.querySelectorAll('.rating-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.rating-btn').forEach(b => {
          b.className = 'rating-btn cozy-tap min-h-[48px] py-2 px-1 rounded-2xl bg-white/[0.04] border border-white/[0.07] hover:border-amber-200/25 text-xs sm:text-base font-medium cursor-pointer';
        });
        btn.className = 'rating-btn cozy-tap min-h-[48px] py-2 px-1 rounded-2xl bg-amber-400/16 border border-amber-300/45 text-amber-100 text-xs sm:text-base font-bold cursor-pointer';
        document.getElementById('selected-rating').value = btn.dataset.rating;
        this.triggerHaptic('selection');
      });
    });

    document.querySelectorAll('.gift-choice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.gift-choice-btn').forEach(b => {
          b.className = 'gift-choice-btn cozy-tap min-h-[48px] px-3 py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.07] text-amber-100/80 text-xs sm:text-sm text-center cursor-pointer';
        });
        btn.className = 'gift-choice-btn cozy-tap min-h-[48px] px-3 py-2.5 rounded-2xl bg-amber-400/16 border border-amber-300/45 text-amber-100 text-xs sm:text-sm font-semibold text-center cursor-pointer';
        document.getElementById('selected-gift').value = btn.dataset.gift;
        this.triggerHaptic('selection');
      });
    });

    document.getElementById('gift-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      await this.sendGiftViaResend();
    });

    document.getElementById('invite-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      await this.redeemInviteCode(document.getElementById('invite-code-input')?.value || '');
    });

    document.getElementById('owner-quiz-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      await this.handleSaveOwnedQuiz();
    });

    window.addEventListener('resize', () => {
      if (this.isViewVisible('view-quiz')) this.renderGarland({ animate: false });
      if (this.isViewVisible('view-results')) this.renderGarlandResultPreview();
    });
  },

  init() {
    this.initTelegramWebApp();
    this.state.telegramBotUsername = document.querySelector('meta[name="telegram-bot-username"]')?.content?.trim() || null;
    this.state.username = (localStorage.getItem('cozy_username') || '').trim().slice(0, 24);
    this.updateUserDisplay();
    this.createParticles();
    this.loadData();
    this.loadOwnerSession();
    this.bindEvents();

    if (window.location.hash === '#admin') {
      this.toggleAdminModal();
      return;
    }

    const routeQuizId = this.getInitialQuizId();
    this.state.initialRouteQuizId = routeQuizId;
    this.renderHome();

    if (routeQuizId) {
      const localQuiz = this.state.quizzes.find(q => q.id === routeQuizId);
      if (localQuiz) this.openLobby(localQuiz.id, { replaceHistory: true });
    }

    this.verifyOwnerSession();
    this.fetchGlobalQuizzes();
    this.fetchGlobalLeaderboards();

    const webApp = this.getTelegramWebApp();
    const hasTelegramInitData = Boolean(
      this.state.isTelegramMiniApp &&
      typeof webApp?.initData === 'string' &&
      webApp.initData.trim().length > 0
    );

    if (hasTelegramInitData) {
      this.authenticateTelegramUser().then(authenticated => {
        if (!authenticated && !this.state.username) {
          this.openNameModal();
        }
      });
    } else if (!this.state.username) {
      this.openNameModal();
    }
  }
};

window.addEventListener('DOMContentLoaded', () => app.init());