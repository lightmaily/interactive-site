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
    questionTimerIntervalId: null,
    questionStartTimeMs: null,
    questionAnswered: false,
    runAnswers: [],
    runScoreState: null,
    answerAdvanceTimerId: null,
    homeSearch: '',
    homeTagFilter: 'ALL',
    ownerSession: null,
    ownerSessions: [],
    myQuizzes: [],
    myUnusedSessions: [],
    linkingQuizId: null,
    inboxQuizId: null,
    editingQuizId: null,
    builderDefaultOptionCount: 4,
    builderUndoSnapshot: null,
    isAdminUnlocked: false,
    isTelegramAdmin: false,
    adminPasscode: '',
    secretTapCount: 0,
    secretTapTimer: null,
    isTelegramMiniApp: false,
    telegramBackUnsubscribe: null,
    telegramUser: null,
    telegramInitData: '',
    telegramBotUsername: null,
    incomingChallenge: null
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
    this.showHome();
  },

  getRouteFromUrl() {
    try {
      const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
      if (pathname === '/quizzes') return { view: 'quizzes', quizId: null };
      if (pathname === '/my-quizzes') return { view: 'my-quizzes', quizId: null };
      const quizId = this.getQuizIdFromUrl();
      if (quizId) return { view: 'quiz', quizId };
      return { view: 'home', quizId: null };
    } catch {
      return { view: 'home', quizId: null };
    }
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

  getPreferredShareQuizUrl(quizId) {
    const id = String(quizId || '').trim();
    if (!id) return window.location.href;
    const shell = window.TelegramShell;
    const bot = this.state.telegramBotUsername;
    if (bot) {
      const deepLink = shell
        ? shell.buildTelegramDeepLink(bot, id)
        : `https://t.me/${String(bot).replace(/^@+/, '')}?startapp=${encodeURIComponent(id)}`;
      if (deepLink) return deepLink;
    }
    return this.getQuizUrl(id);
  },

  syncUrlForPath(targetPath, title = 'Уютные интерактивы', replace = false) {
    const cleanPath = targetPath || '/';
    if (window.location.pathname !== cleanPath || window.location.search) {
      history[replace ? 'replaceState' : 'pushState']({ path: cleanPath }, '', cleanPath);
    }
    document.title = title;
  },

  syncUrlForHome(replace = false) {
    this.syncUrlForPath('/', 'Уютные интерактивы', replace);
  },

  syncUrlForQuiz(quizId, replace = false) {
    const targetPath = `/quiz/${encodeURIComponent(quizId)}`;
    if (window.location.pathname !== targetPath || window.location.search) {
      history[replace ? 'replaceState' : 'pushState']({ view: 'quiz-page', quizId }, '', targetPath);
    }
  },

  buildQuizShareText(quiz = null) {
    const title = String(quiz?.title || document.title || 'Уютные интерактивы').trim();
    const count = Array.isArray(quiz?.questions) ? quiz.questions.length : 0;
    const badge = String(quiz?.badge || '').trim();
    const metaParts = [];
    if (badge) metaParts.push(badge);
    if (count > 0) metaParts.push(`${count} вопр.`);
    const metaLine = metaParts.length > 0 ? `${metaParts.join(' • ')}\n` : '';
    return `🍂 Приглашаю пройти интерактив «${title}» и зажги свою гирлянду!\n${metaLine}✨ Пройди вопросы, попади в таблицу лидеров и отправь подарок автору:`;
  },

  async copyQuizLink(quizId = null) {
    const id = quizId || this.state.activeQuiz?.id;
    if (!id) return;
    const quiz = this.state.quizzes.find(q => q.id === id) || this.state.activeQuiz || null;
    const url = this.getPreferredShareQuizUrl(id);
    const shareMessage = `${this.buildQuizShareText(quiz)}\n${url}`;
    const isBotLink = url.startsWith('https://t.me/');
    try {
      await navigator.clipboard.writeText(shareMessage);
      this.showToast(
        isBotLink ? 'Приглашение со ссылкой на Telegram-бота скопировано!' : 'Приглашение со ссылкой на интерактив скопировано!',
        isBotLink ? '✈️' : '🔗'
      );
    } catch {
      window.prompt('Скопируйте приглашение:', shareMessage);
    }
  },

  shareQuizTelegram(quizId = null) {
    const targetId = quizId || this.state.activeQuiz?.id;
    const quiz = (targetId && this.state.quizzes.find(q => q.id === targetId)) || this.state.activeQuiz || null;
    const shell = window.TelegramShell;
    const webApp = this.getTelegramWebApp();
    const url = quiz?.id ? this.getPreferredShareQuizUrl(quiz.id) : window.location.href;
    const text = this.buildQuizShareText(quiz);

    if (shell) {
      const shareUrl = shell.buildTelegramShareUrl({ url, text });
      shell.openTelegramShare(webApp, shareUrl, window);
    } else {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
      const opened = window.open(shareUrl, '_blank', 'noopener,noreferrer');
      if (!opened) window.location.href = shareUrl;
    }
    this.showToast('Открываем Telegram для отправки приглашения...', '✈️');
  },

  syncMusicButton() {
    const btn = document.getElementById('header-music-btn');
    if (!btn) return;
    const isPlaying = window.CozySound ? window.CozySound.isMusicPlaying() : false;
    const enabled = window.CozySound ? window.CozySound.isMusicEnabled() : false;
    const active = enabled && isPlaying;
    btn.innerHTML = active
      ? '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'
      : '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M3 3l18 18"/></svg>';
    btn.title = active ? 'Фоновая музыка: играет (нажмите, чтобы выключить)' : 'Включить фоновую музыку';
    btn.classList.toggle('opacity-70', !active);
    btn.classList.toggle('text-[#F8C654]', active);
    btn.classList.toggle('text-[#F0D6DC]', !active);
  },

  toggleCozyMusic() {
    if (!window.CozySound) return;
    // If music is not currently playing, a single tap ALWAYS starts it immediately
    if (!window.CozySound.isMusicPlaying()) {
      window.CozySound.setMusicEnabled(true);
      this.syncMusicButton();
      this.showToast('Фоновая музыка включена');
      return;
    }
    window.CozySound.setMusicEnabled(false);
    this.syncMusicButton();
    this.showToast('Фоновая музыка выключена');
  },

  syncSoundButton() {
    const btn = document.getElementById('header-sound-btn');
    if (!btn) return;
    const enabled = window.CozySound ? window.CozySound.isEnabled() : false;
    btn.innerHTML = enabled
      ? '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>'
      : '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M23 9l-6 6"/><path d="M17 9l6 6"/></svg>';
    btn.title = enabled ? 'Звуковые эффекты: вкл' : 'Звуковые эффекты: выкл';
    btn.classList.toggle('opacity-70', !enabled);
    btn.classList.toggle('text-[#FFFBF3]', enabled);
    btn.classList.toggle('text-[#F0D6DC]', !enabled);
  },

  toggleCozySound() {
    if (!window.CozySound) return;
    const next = !window.CozySound.isEnabled();
    window.CozySound.setEnabled(next);
    this.syncSoundButton();
    if (next) window.CozySound.playCorrect();
    this.showToast(next ? 'Звуки включены' : 'Звуки выключены');
  },

  openAdminOverlay(event) {
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1)) {
      return true;
    }
    const overlay = document.getElementById('admin-overlay');
    const frame = document.getElementById('admin-overlay-frame');
    if (!overlay || !frame) return true;
    event?.preventDefault?.();
    if (!frame.dataset.loaded) {
      frame.src = '/admin.html?embedded=1';
      frame.dataset.loaded = '1';
    }
    overlay.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    return false;
  },

  closeAdminOverlay() {
    const overlay = document.getElementById('admin-overlay');
    if (!overlay || overlay.classList.contains('hidden')) return;
    overlay.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    if (typeof this.fetchGlobalQuizzes === 'function') {
      this.fetchGlobalQuizzes();
    }
  },

  parseIncomingChallengeFromUrl() {
    try {
      const raw = new URLSearchParams(window.location.search).get('challenge');
      if (!raw) return null;
      const parts = raw.split(':');
      if (parts.length < 3) return null;
      const challenger = String(parts[0] || '').trim().slice(0, 24);
      const score = Number(parts[1]);
      const total = Number(parts[2]);
      if (!challenger || !Number.isFinite(score) || !Number.isFinite(total) || total <= 0) return null;
      return { challenger, score: Math.max(0, Math.floor(score)), total: Math.max(1, Math.floor(total)) };
    } catch {
      return null;
    }
  },

  updateUserDisplay() {
    const el = document.getElementById('current-user-display');
    if (el) el.textContent = this.state.username || 'Гость';
  },

  createParticles() {
    const container = document.getElementById('particles-container');
    if (!container) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const symbols = ['❄️', '·'];
    const count = window.innerWidth < 640 ? 8 : 14;

    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'particle';
      el.textContent = symbols[i % 2 === 0 ? 0 : 1];
      el.style.left = `${Math.random() * 92 + 4}%`;
      el.style.fontSize = `${Math.random() * 8 + 11}px`;
      el.style.animationDuration = `${Math.random() * 10 + 14}s`;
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
    const baseIds = window.TelegramShell?.MODAL_PRIORITY || ['creator-modal', 'invite-modal', 'name-modal'];
    const modalIds = ['telegram-link-modal', 'gifts-inbox-modal', ...baseIds];
    return modalIds.find(id => {
      const el = document.getElementById(id);
      return Boolean(el && !el.classList.contains('hidden'));
    }) || null;
  },

  getCurrentViewId() {
    const views = ['view-home', 'view-quizzes', 'view-lobby', 'view-quiz', 'view-results', 'view-my-quizzes'];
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
      if (action.target === 'telegram-link-modal') this.closeTelegramLinkModal?.();
      else if (action.target === 'gifts-inbox-modal') this.closeGiftsInboxModal?.();
      else if (action.target === 'creator-modal') this.closeCreatorModal?.();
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
      this.state.isTelegramAdmin = Boolean(data.isAdmin);
      document.getElementById('header-admin-btn')?.classList.toggle('hidden', !this.state.isTelegramAdmin);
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
      this.fetchMyQuizzes?.();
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

  showToast(message, icon = '') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    document.getElementById('toast-message').textContent = message;
    const iconEl = document.getElementById('toast-icon');
    if (iconEl) {
      if (icon) {
        iconEl.textContent = icon;
        iconEl.classList.remove('hidden');
      } else {
        iconEl.textContent = '';
        iconEl.classList.add('hidden');
      }
    }
    toast.classList.remove('-translate-y-4', 'translate-x-full', 'opacity-0');
    clearTimeout(this.state.toastTimerId);
    this.state.toastTimerId = setTimeout(() => {
      toast.classList.add('-translate-y-4', 'opacity-0');
    }, 3500);
  },

  updateNavActiveState(viewId) {
    const activeAmber = 'cozy-tap min-h-[48px] lg:min-h-0 px-2.5 py-2 lg:px-3.5 lg:py-1.5 rounded-2xl lg:rounded-full bg-[#F8C654]/18 border border-[#F8C654]/35 text-[#FFD470] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap truncate';
    const idleAmber = 'cozy-tap min-h-[48px] lg:min-h-0 px-2.5 py-2 lg:px-3.5 lg:py-1.5 rounded-2xl lg:rounded-full bg-transparent border border-transparent text-[#F0D6DC] hover:text-[#FFFBF3] hover:bg-white/[0.06] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap truncate';
    const activeSky = 'cozy-tap min-h-[48px] lg:min-h-0 px-2 py-2 lg:px-3.5 lg:py-1.5 rounded-2xl lg:rounded-full bg-[#6CA9D6]/22 border border-[#6CA9D6]/40 text-[#B8DCF5] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap truncate';
    const idleSky = 'cozy-tap min-h-[48px] lg:min-h-0 px-2 py-2 lg:px-3.5 lg:py-1.5 rounded-2xl lg:rounded-full bg-[#6CA9D6]/12 border border-[#6CA9D6]/25 text-[#8EC5EC] hover:bg-[#6CA9D6]/20 font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap truncate';

    const homeBtn = document.getElementById('nav-home-btn');
    const quizzesBtn = document.getElementById('nav-quizzes-btn');
    const myBtn = document.getElementById('nav-my-quizzes-btn');

    if (homeBtn) homeBtn.className = viewId === 'view-home' ? activeAmber : idleAmber;
    if (quizzesBtn) quizzesBtn.className = (viewId === 'view-quizzes' || viewId === 'view-lobby') ? activeAmber : idleAmber;
    if (myBtn) {
      const isHidden = myBtn.classList.contains('hidden');
      myBtn.className = `${isHidden ? 'hidden ' : ''}${viewId === 'view-my-quizzes' ? activeSky : idleSky}`;
    }
  },

  switchView(viewId) {
    ['view-home', 'view-quizzes', 'view-lobby', 'view-quiz', 'view-results', 'view-my-quizzes'].forEach(id => {
      document.getElementById(id)?.classList.toggle('hidden', id !== viewId);
    });
    const wrapper = document.getElementById('main-wrapper');
    wrapper.classList.toggle('max-w-7xl', viewId === 'view-quiz');
    wrapper.classList.toggle('max-w-4xl', viewId !== 'view-quiz');
    this.updateNavActiveState(viewId);
    this.syncTelegramBackButton();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async fetchGlobalQuizzes() {
    try {
      const res = await fetch('/api/quizzes', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.quizzes)) return;

      if (typeof data.botUsername === 'string' && data.botUsername.trim()) {
        this.state.telegramBotUsername = data.botUsername.trim();
      }
      this.state.quizzes = data.quizzes;
      this.saveQuizzes();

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

      if (this.isViewVisible('view-home') || this.isViewVisible('view-quizzes')) this.renderHome();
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

  async submitScoreToGlobal(quizId, name, score, total, date, mode = 'relaxed', durationSec = null, answers = null) {
    try {
      const payload = { quizId, name, score, total, date, mode, durationSec };
      if (Array.isArray(answers) && answers.length > 0) {
        payload.answers = answers;
      }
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

      if (data.verifiedResult && this.renderResultScoreBreakdown) {
        this.renderResultScoreBreakdown(data.verifiedResult);
      }
      this.state.leaderboards[quizId] = data.leaderboard;
      this.saveLeaderboards();
      this.renderLeaderboard(quizId, 'results-leaderboard');
      this.renderHome();
    } catch {}
  },

  formatTelegramRecipientLabel(recipient) {
    if (!recipient || !recipient.telegramId) return '';
    const name = String(recipient.displayName || '').trim();
    const handle = recipient.username ? `@${String(recipient.username).replace(/^@+/, '')}` : '';
    const idTag = `tg:${recipient.telegramId}`;
    if (name && handle && name !== handle) {
      return `${name} (${handle} • ${idTag})`;
    }
    if (handle) {
      return `${handle} (${idTag})`;
    }
    if (name) {
      return `${name} (${idTag})`;
    }
    return idTag;
  },

  resetToDefaultSymbolicGift() {
    const firstSymbolic = document.querySelector('#gift-form .gift-choice-btn[data-gift-type="symbolic"], #gift-form .gift-choice-btn:not([data-gift-type])');
    if (firstSymbolic) {
      this.selectGiftChoiceButton(firstSymbolic);
    } else {
      const giftEl = document.getElementById('selected-gift');
      const typeEl = document.getElementById('selected-gift-type');
      const keyEl = document.getElementById('selected-gift-key');
      if (giftEl) giftEl.value = '☕ Какао';
      if (typeEl) typeEl.value = 'symbolic';
      if (keyEl) keyEl.value = '';
    }
  },

  async fetchTelegramGiftCatalog(quizId = null) {
    const section = document.getElementById('telegram-gifts-section');
    try {
      const targetQuizId = quizId || this.state.activeQuiz?.id || '';
      const query = targetQuizId ? `?quizId=${encodeURIComponent(targetQuizId)}` : '';
      const res = await fetch(`/api/telegram-gifts${query}`, { cache: 'no-store' });
      if (!res.ok) {
        section?.classList.add('hidden');
        this.state.telegramGiftRecipient = null;
        return;
      }
      const data = await res.json().catch(() => ({}));
      const recipient = data?.available && data?.recipient?.telegramId ? data.recipient : null;
      const gifts = Array.isArray(data?.gifts) ? data.gifts : [];

      this.state.telegramGiftRecipient = recipient;
      if (!recipient || gifts.length === 0) {
        section?.classList.add('hidden');
        const currentType = document.getElementById('selected-gift-type')?.value;
        if (currentType === 'telegram_test_gift' || currentType === 'telegram_gift') {
          this.resetToDefaultSymbolicGift();
        }
        return;
      }

      const recipientLabelEl = document.getElementById('telegram-gift-recipient-label');
      if (recipientLabelEl) {
        recipientLabelEl.textContent = this.formatTelegramRecipientLabel(recipient);
      }
      this.renderTelegramGiftOptions(gifts);
      section?.classList.remove('hidden');
    } catch {
      section?.classList.add('hidden');
      this.state.telegramGiftRecipient = null;
    }
  },

  renderTelegramGiftOptions(gifts) {
    const container = document.getElementById('telegram-gifts-container');
    if (!container || !Array.isArray(gifts) || gifts.length === 0) return;

    const selectedType = document.getElementById('selected-gift-type')?.value || 'symbolic';
    const selectedKey = document.getElementById('selected-gift-key')?.value || '';

    container.innerHTML = gifts.map(gift => {
      const giftType = 'telegram_gift';
      const isSelected = (selectedType === 'telegram_gift' || selectedType === 'telegram_test_gift') && selectedKey === gift.key;
      const starsTag = gift.stars ? `${gift.stars} ⭐` : 'Telegram';
      return `
        <button
          type="button"
          data-gift="${this.escapeHtml(gift.label)}"
          data-gift-type="${giftType}"
          data-gift-key="${this.escapeHtml(gift.key)}"
          class="gift-choice-btn cozy-tap w-full min-h-[54px] px-3.5 py-3 rounded-xl ${
            isSelected
              ? 'bg-[#6CA9D6]/18 border border-[#6CA9D6]/55'
              : 'bg-[#2A0F15] border border-white/[0.10] hover:border-[#6CA9D6]/40'
          } text-left cursor-pointer"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs sm:text-sm font-bold text-sky-100">${this.escapeHtml(gift.label)}</span>
            <span class="text-[11px] font-mono text-sky-300/80 shrink-0">${this.escapeHtml(starsTag)}</span>
          </div>
          <div class="text-[11px] text-sky-100/65 mt-0.5 leading-snug">
            ${this.escapeHtml(gift.description || '')}
          </div>
        </button>
      `;
    }).join('');
  },

  selectGiftChoiceButton(btn) {
    if (!btn) return;
    const rawType = btn.dataset.giftType || 'symbolic';
    const isRealGift = rawType === 'telegram_test_gift' || rawType === 'telegram_gift';
    document.querySelectorAll('.gift-choice-btn').forEach(b => {
      const bType = b.dataset.giftType || 'symbolic';
      if (bType === 'telegram_test_gift' || bType === 'telegram_gift') {
        b.className = 'gift-choice-btn cozy-tap w-full min-h-[54px] px-3.5 py-3 rounded-xl bg-[#2A0F15] border border-white/[0.10] hover:border-[#6CA9D6]/40 text-left cursor-pointer';
      } else {
        b.className = 'gift-choice-btn cozy-tap min-h-[44px] px-3 py-2 rounded-xl bg-[#2A0F15] border border-white/[0.10] text-[#F0D6DC] text-xs sm:text-sm font-medium text-center cursor-pointer';
      }
    });
    if (isRealGift) {
      btn.className = 'gift-choice-btn cozy-tap w-full min-h-[54px] px-3.5 py-3 rounded-xl bg-[#6CA9D6]/18 border border-[#6CA9D6]/55 text-left cursor-pointer';
    } else {
      btn.className = 'gift-choice-btn cozy-tap min-h-[44px] px-3 py-2 rounded-xl bg-[#F8C654]/18 border border-[#F8C654]/50 text-[#FFFBF3] text-xs sm:text-sm font-medium text-center cursor-pointer';
    }
    document.getElementById('selected-gift').value = btn.dataset.gift;
    const typeInput = document.getElementById('selected-gift-type');
    if (typeInput) typeInput.value = isRealGift ? rawType : 'symbolic';
    const keyInput = document.getElementById('selected-gift-key');
    if (keyInput) keyInput.value = isRealGift ? (btn.dataset.giftKey || 'test_gift') : '';
    const statusBanner = document.getElementById('gift-status-banner');
    if (statusBanner) statusBanner.classList.add('hidden');
    this.triggerHaptic('selection');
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
        this.fetchMyQuizzes?.();
      }
    });

    window.addEventListener('popstate', () => {
      const route = this.getRouteFromUrl();
      if (route.view === 'quiz' && route.quizId) {
        const quiz = this.state.quizzes.find(q => q.id === route.quizId);
        if (quiz) {
          this.openLobby(quiz.id, { skipHistory: true });
          return;
        }
      }
      if (route.view === 'quizzes') {
        this.goToQuizzes({ skipHistory: true });
        return;
      }
      if (route.view === 'my-quizzes') {
        this.showMyQuizzes({ skipHistory: true });
        return;
      }
      this.showHome({ skipHistory: true });
    });

    document.querySelectorAll('.rating-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.rating-btn').forEach(b => {
          b.className = 'rating-btn cozy-tap min-h-[44px] py-2 px-1 rounded-xl bg-[#2A0F15] border border-white/[0.10] hover:border-white/[0.2] text-[#F0D6DC] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1 cursor-pointer';
        });
        btn.className = 'rating-btn cozy-tap min-h-[44px] py-2 px-1 rounded-xl bg-[#F8C654]/18 border border-[#F8C654]/50 text-[#FFD470] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1 cursor-pointer';
        document.getElementById('selected-rating').value = btn.dataset.rating;
        this.triggerHaptic('selection');
      });
    });

    document.getElementById('gift-form')?.addEventListener('click', e => {
      const btn = e.target.closest?.('.gift-choice-btn');
      if (btn) this.selectGiftChoiceButton(btn);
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
    this.state.incomingChallenge = this.parseIncomingChallengeFromUrl();
    this.syncSoundButton();
    this.syncMusicButton();
    this.updateUserDisplay();
    this.createParticles();
    this.loadData();
    this.loadOwnerSession();
    this.bindEvents();

    const route = this.getRouteFromUrl();
    const routeQuizId = this.getInitialQuizId();
    this.state.initialRouteQuizId = routeQuizId;
    this.renderHome();

    if (routeQuizId) {
      const localQuiz = this.state.quizzes.find(q => q.id === routeQuizId);
      if (localQuiz) this.openLobby(localQuiz.id, { replaceHistory: true });
    } else if (route.view === 'quizzes') {
      this.goToQuizzes({ skipHistory: true, skipFetch: true });
    } else if (route.view === 'my-quizzes') {
      this.showMyQuizzes({ skipHistory: true });
    } else {
      this.updateNavActiveState('view-home');
    }

    this.verifyOwnerSession();
    this.handleOwnerRecoveryLinkFromUrl?.();
    this.fetchGlobalQuizzes();
    this.fetchGlobalLeaderboards();
    this.fetchMyQuizzes?.();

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

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;
  if (event.data && event.data.type === 'cozy_close_admin') {
    app.closeAdminOverlay();
  }
});

window.addEventListener('DOMContentLoaded', () => app.init());