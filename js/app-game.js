const QUIZ_OPTION_BASE_CLASS =
  'cozy-tap w-full min-h-[54px] sm:min-h-[58px] text-left px-4 py-3 sm:p-4 rounded-2xl border text-sm sm:text-base leading-snug flex items-center gap-3 transition-all duration-150';

const QUIZ_OPTION_STATE_CLASSES = {
  default: `${QUIZ_OPTION_BASE_CLASS} bg-white/[0.04] hover:bg-amber-300/[0.09] border-white/[0.08] hover:border-amber-200/25 text-amber-50 cursor-pointer`,
  correct: `${QUIZ_OPTION_BASE_CLASS} bg-emerald-500/18 border-emerald-400/60 text-emerald-100 shadow-lg shadow-emerald-950/30`,
  wrong: `${QUIZ_OPTION_BASE_CLASS} bg-rose-500/18 border-rose-400/60 text-rose-100 shake-fast`,
  revealCorrect: `${QUIZ_OPTION_BASE_CLASS} bg-emerald-500/12 border-emerald-400/45 text-emerald-100`
};

Object.assign(window.app, {
  setQuizActiveChrome(isActive) {
    document.body?.classList.toggle('quiz-active', Boolean(isActive));
  },

  setHomeSearch(val) {
    this.state.homeSearch = String(val || '');
    this.renderHome();
  },

  setHomeTagFilter(tag) {
    this.state.homeTagFilter = tag || 'ALL';
    this.renderHome();
  },

  resetHomeFilters() {
    this.state.homeSearch = '';
    this.state.homeTagFilter = 'ALL';
    const input = document.getElementById('home-search-input');
    if (input) input.value = '';
    this.renderHome();
  },

  setPlayMode(mode, options = {}) {
    const prevMode = this.state.playMode;
    const nextMode = mode === 'speed' ? 'speed' : 'relaxed';
    this.state.playMode = nextMode;
    if (!options.silent && prevMode !== nextMode) {
      this.triggerHaptic?.('selection');
    }
    const relaxedBtn = document.getElementById('mode-btn-relaxed');
    const speedBtn = document.getElementById('mode-btn-speed');
    if (!relaxedBtn || !speedBtn) return;

    const active = 'cozy-tap min-h-[76px] p-3.5 rounded-2xl bg-amber-400/14 border border-amber-300/40 text-left cursor-pointer';
    const activeSpeed = 'cozy-tap min-h-[76px] p-3.5 rounded-2xl bg-sky-400/14 border border-sky-300/40 text-left cursor-pointer';
    const idle = 'cozy-tap min-h-[76px] p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] hover:border-amber-200/20 text-left cursor-pointer';

    relaxedBtn.className = this.state.playMode === 'relaxed' ? active : idle;
    speedBtn.className = this.state.playMode === 'speed' ? activeSpeed : idle;
  },

  startQuizTimer() {
    this.stopQuizTimer();
    const timerEl = document.getElementById('quiz-timer-live');
    if (this.state.playMode !== 'speed') {
      timerEl?.classList.add('hidden');
      this.state.quizElapsedSec = 0;
      return;
    }

    this.state.quizStartTimeMs = performance.now();
    this.state.quizElapsedSec = 0;
    let lastRendered = '0.0';
    if (timerEl) {
      timerEl.textContent = '⏱️ 0.0с';
      timerEl.classList.remove('hidden');
    }

    this.state.timerIntervalId = setInterval(() => {
      const elapsed = Math.round(((performance.now() - this.state.quizStartTimeMs) / 1000) * 10) / 10;
      this.state.quizElapsedSec = elapsed;
      const formatted = elapsed.toFixed(1);
      if (timerEl && formatted !== lastRendered) {
        lastRendered = formatted;
        timerEl.textContent = `⏱️ ${formatted}с`;
      }
    }, 150);
  },

  stopQuestionTimer() {
    if (this.state.questionTimerIntervalId) {
      clearInterval(this.state.questionTimerIntervalId);
      this.state.questionTimerIntervalId = null;
    }
  },

  startQuestionTimer() {
    this.stopQuestionTimer();
    const quiz = this.state.activeQuiz;
    const limitSec = window.QuizScoringModel
      ? window.QuizScoringModel.normalizeTimerSeconds(quiz?.timerSeconds)
      : Math.max(0, Number(quiz?.timerSeconds) || 0);

    const wrap = document.getElementById('question-timer-wrap');
    const bar = document.getElementById('question-timer-bar');
    const label = document.getElementById('question-timer-label');
    const statusEl = document.getElementById('question-timer-status');

    this.state.questionStartTimeMs = performance.now();

    if (!limitSec || limitSec <= 0) {
      wrap?.classList.add('hidden');
      wrap?.classList.remove('quiz-timer-wrap--warn', 'quiz-timer-wrap--urgent');
      return;
    }

    if (wrap) {
      wrap.classList.remove('hidden', 'quiz-timer-wrap--warn', 'quiz-timer-wrap--urgent');
    }
    if (bar) bar.style.width = '100%';
    if (label) label.textContent = `${limitSec.toFixed(1)}с`;
    if (statusEl) statusEl.textContent = '⏳ Время на вопрос';

    const startMs = this.state.questionStartTimeMs;
    this.state.questionTimerIntervalId = setInterval(() => {
      if (this.state.questionAnswered || !this.isViewVisible('view-quiz')) {
        this.stopQuestionTimer();
        return;
      }
      const elapsed = (performance.now() - startMs) / 1000;
      const remaining = Math.max(0, limitSec - elapsed);
      const pct = Math.max(0, Math.min(100, (remaining / limitSec) * 100));
      const urgency = window.QuizScoringModel
        ? window.QuizScoringModel.getTimerUrgency(remaining, limitSec)
        : (remaining <= 5 ? 'urgent' : (pct <= 50 ? 'warn' : 'normal'));

      if (bar) bar.style.width = `${pct.toFixed(1)}%`;
      if (label) label.textContent = `${remaining.toFixed(1)}с`;
      if (wrap) {
        wrap.classList.toggle('quiz-timer-wrap--warn', urgency === 'warn');
        wrap.classList.toggle('quiz-timer-wrap--urgent', urgency === 'urgent');
      }
      if (statusEl) {
        statusEl.textContent = urgency === 'urgent'
          ? '🔥 Поторопись!'
          : (urgency === 'warn' ? '⏳ Время тает...' : '⏳ Время на вопрос');
      }

      if (remaining <= 0) {
        this.stopQuestionTimer();
        this.handleQuestionTimeout();
      }
    }, 100);
  },

  stopQuizTimer() {
    this.stopQuestionTimer();
    if (this.state.answerAdvanceTimerId) {
      clearTimeout(this.state.answerAdvanceTimerId);
      this.state.answerAdvanceTimerId = null;
    }
    if (this.state.timerIntervalId) {
      clearInterval(this.state.timerIntervalId);
      this.state.timerIntervalId = null;
    }
    if (this.state.playMode === 'speed' && this.state.quizStartTimeMs) {
      this.state.quizElapsedSec = Math.round(((performance.now() - this.state.quizStartTimeMs) / 1000) * 10) / 10;
    }
  },

  showHome(options = {}) {
    this.stopQuizTimer();
    this.setQuizActiveChrome(false);
    if (!options.skipHistory) this.syncUrlForHome(Boolean(options.replaceHistory));
    else document.title = 'Уютные интерактивы';

    this.renderHome();
    this.fetchGlobalQuizzes();
    this.fetchGlobalLeaderboards();
    this.switchView('view-home');
  },

  goToQuizzes(options = {}) {
    this.stopQuizTimer();
    this.setQuizActiveChrome(false);
    if (!options.skipHistory) this.syncUrlForPath('/quizzes', 'Квизы — Уютные интерактивы', Boolean(options.replaceHistory));
    else document.title = 'Квизы — Уютные интерактивы';

    this.renderHome();
    if (!options.skipFetch) {
      this.fetchGlobalQuizzes();
      this.fetchGlobalLeaderboards();
    }
    this.switchView('view-quizzes');
  },

  refreshQuizzesCatalog() {
    this.fetchGlobalQuizzes();
    this.fetchGlobalLeaderboards();
    this.showToast('Список интерактивов обновлён', '🍂');
  },

  refreshActiveLeaderboardViews(quizId) {
    if (this.isViewVisible('view-lobby')) this.renderLeaderboard(quizId, 'lobby-leaderboard');
    if (this.isViewVisible('view-quiz')) this.renderLeaderboard(quizId, 'quiz-live-leaderboard');
    if (this.isViewVisible('view-results')) this.renderLeaderboard(quizId, 'results-leaderboard');
  },

  compareLeaderboardEntries(a, b) {
    const scoreDiff = (Number(b?.score) || 0) - (Number(a?.score) || 0);
    if (scoreDiff !== 0) return scoreDiff;

    const aPoints = Number.isFinite(Number(a?.points)) ? Number(a.points) : 0;
    const bPoints = Number.isFinite(Number(b?.points)) ? Number(b.points) : 0;
    if (bPoints !== aPoints) return bPoints - aPoints;

    const aHasTime = typeof a?.durationSec === 'number' && Number.isFinite(a.durationSec) && a.durationSec >= 0;
    const bHasTime = typeof b?.durationSec === 'number' && Number.isFinite(b.durationSec) && b.durationSec >= 0;

    if (aHasTime && bHasTime) return a.durationSec - b.durationSec;
    if (aHasTime) return -1;
    if (bHasTime) return 1;
    return 0;
  },

  isCurrentPlayerEntry(entry) {
    if (!entry) return false;
    const myTgId = this.state.telegramUser?.telegramId || this.state.telegramUser?.id;
    const entryTgId = entry.telegramId !== undefined && entry.telegramId !== null
      ? String(entry.telegramId).trim()
      : '';
    if (myTgId) {
      return entryTgId === String(myTgId);
    }
    if (entryTgId) {
      return false;
    }
    return Boolean(this.state.username && String(entry.name || '').toLowerCase() === this.state.username.toLowerCase());
  },

  getRankedLeaderboard(quizId) {
    const rawList = [...(this.state.leaderboards[quizId] || [])];
    if (this.state.activeQuiz?.id === quizId && this.state.username && this.isViewVisible('view-quiz')) {
      const playerName = String(this.state.username);
      const liveScore = Number(this.state.currentScore) || 0;
      const liveTotal = this.state.activeQuiz.questions.length;
      const idx = rawList.findIndex(item => this.isCurrentPlayerEntry(item));
      const nowStr = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
      const liveDuration = this.state.playMode === 'speed' ? this.state.quizElapsedSec : null;
      const tgUser = this.state.telegramUser;
      const myTgId = tgUser?.telegramId || tgUser?.id || null;
      const tgFields = myTgId
        ? {
            telegramId: String(myTgId),
            telegramUsername: tgUser.telegramUsername || tgUser.username || null,
            source: 'telegram'
          }
        : null;

      if (idx !== -1) {
        const prev = rawList[idx];
        const prevScore = Number(prev.score) || 0;
        const keepPrev = prevScore > liveScore;
        rawList[idx] = {
          ...prev,
          name: playerName,
          score: Math.max(prevScore, liveScore),
          total: liveTotal,
          durationSec: keepPrev ? prev.durationSec : liveDuration,
          ...(tgFields || {})
        };
      } else {
        rawList.push({
          name: playerName,
          score: liveScore,
          total: liveTotal,
          date: nowStr,
          mode: this.state.playMode,
          durationSec: liveDuration,
          ...(tgFields || {})
        });
      }
    }

    rawList.sort((a, b) => this.compareLeaderboardEntries(a, b));

    let pos = 0;
    let prevScore = null;
    return rawList.map(entry => {
      const scoreNum = Number(entry?.score) || 0;
      if (prevScore === null || scoreNum < prevScore) {
        pos += 1;
        prevScore = scoreNum;
      }
      const durationSec = typeof entry?.durationSec === 'number' && Number.isFinite(entry.durationSec) && entry.durationSec >= 0
        ? entry.durationSec
        : null;
      return {
        ...entry,
        name: String(entry?.name || 'Игрок'),
        score: scoreNum,
        durationSec,
        position: pos
      };
    });
  },

  getPositionBadge(position) {
    return position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : `#${position}`;
  },

  getQuizMeta(quiz) {
    const author = String(quiz?.author || quiz?.createdBy || 'Iakov').trim() || 'Iakov';
    let createdAtText = '';

    if (quiz?.createdAt) {
      const parsed = new Date(quiz.createdAt);
      createdAtText = !Number.isNaN(parsed.getTime())
        ? parsed.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
        : String(quiz.createdAt);
    } else if (typeof quiz?.id === 'string' && quiz.id.startsWith('quiz-')) {
      const ts = Number(quiz.id.replace('quiz-', ''));
      if (!Number.isNaN(ts) && ts > 1600000000000) {
        createdAtText = new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
      }
    }

    return { author, createdAtText: createdAtText || 'осенью 2026' };
  },

  createQuizCardElement(quiz) {
    const medals = ['🥇', '🥈', '🥉'];
    const ranked = this.getRankedLeaderboard(quiz.id);
    const podiumParts = [1, 2, 3].map(pos => {
      const item = ranked.find(r => r.position === pos);
      if (!item) return '';
      const timeTag = typeof item.durationSec === 'number' ? ` ⚡${item.durationSec.toFixed(1)}с` : '';
      return `<span class="inline-flex items-center gap-1 whitespace-nowrap">${medals[pos - 1]} <strong class="text-amber-300">${this.escapeHtml(item.name)}</strong> (${item.score}/${item.total}${timeTag})</span>`;
    }).filter(Boolean);

    const topSummary = podiumParts.length
      ? `<div class="flex flex-wrap items-center gap-x-3 gap-y-1">${podiumParts.join('<span class="text-amber-500/40">•</span>')}</div>`
      : '✨ В таблице лидеров пока никого нет';

    const meta = this.getQuizMeta(quiz);
    const timerSec = Number(quiz.timerSeconds) || 0;
    const card = document.createElement('div');
    card.className = 'cozy-card cozy-quiz-card rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-4 group';
    card.innerHTML = `
      <div>
        <div class="flex items-center justify-between gap-2 mb-3">
          <span class="cozy-badge px-3 py-1 rounded-full text-xs font-semibold truncate">${this.escapeHtml(quiz.badge)}</span>
          <div class="flex items-center gap-1.5 shrink-0">
            ${timerSec > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-400/12 border border-amber-300/25 text-[11px] font-semibold text-amber-200">⏳ ${timerSec}с</span>` : ''}
            <span class="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-amber-200/10 text-[11px] font-medium text-amber-100/65">${quiz.questions.length} вопр.</span>
          </div>
        </div>
        <h3 class="font-serif text-xl sm:text-[1.4rem] leading-snug font-bold text-amber-50 group-hover:text-amber-200 transition mb-2">${this.escapeHtml(quiz.title)}</h3>
        <p class="text-amber-100/65 text-sm mb-3 line-clamp-2 leading-relaxed">${this.escapeHtml(quiz.description)}</p>
        <div class="text-[11px] text-amber-100/50 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>✍️ <strong class="text-amber-100/80 font-medium">${this.escapeHtml(meta.author)}</strong></span>
          <span>•</span>
          <span>📅 ${this.escapeHtml(meta.createdAtText)}</span>
        </div>
      </div>
      <div class="space-y-3 pt-3 border-t border-amber-200/10">
        <div class="cozy-surface-inset px-3.5 py-2.5 rounded-2xl text-xs text-amber-100/75 min-w-0">${topSummary}</div>
        <div class="flex items-center gap-2">
          <button type="button" onclick="event.stopPropagation(); app.copyQuizLink('${this.escapeHtml(quiz.id)}')" title="Скопировать ссылку на интерактив в Telegram-боте" aria-label="Скопировать ссылку" class="cozy-tap cozy-btn-soft min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-2xl text-sm cursor-pointer shrink-0">🔗</button>
          <button type="button" onclick="app.openLobby('${this.escapeHtml(quiz.id)}')" class="cozy-btn flex-1 min-h-[48px] font-extrabold px-4 py-2.5 rounded-2xl text-sm cursor-pointer">Открыть →</button>
        </div>
      </div>
    `;
    return card;
  },

  renderHome() {
    const totalEl = document.getElementById('home-quizzes-total');
    if (totalEl) totalEl.textContent = String(this.state.quizzes.length);

    const featuredGrid = document.getElementById('home-featured-grid');
    if (featuredGrid) {
      featuredGrid.innerHTML = '';
      const featured = this.state.quizzes.slice(0, 4);
      if (featured.length === 0) {
        featuredGrid.innerHTML = `
          <div class="col-span-full cozy-card rounded-3xl p-8 text-center">
            <div class="text-4xl mb-3">🕯️</div>
            <h3 class="font-serif text-xl font-bold text-amber-200 mb-2">Интерактивы скоро появятся</h3>
            <p class="text-amber-200/70 text-sm max-w-md mx-auto">Автор ещё готовит вопросы для этого вечера. Загляни чуть позже!</p>
          </div>
        `;
      } else {
        featured.forEach(quiz => featuredGrid.appendChild(this.createQuizCardElement(quiz)));
      }
    }

    const grid = document.getElementById('quizzes-grid');
    const tagsContainer = document.getElementById('home-tag-filters');
    if (!grid) return;
    grid.innerHTML = '';

    if (tagsContainer) {
      const chips = ['ALL', ...new Set(this.state.quizzes.map(q => q.badge).filter(Boolean))];
      tagsContainer.innerHTML = chips.map(tag => {
        const active = this.state.homeTagFilter === tag;
        const label = tag === 'ALL' ? '✨ Все темы' : this.escapeHtml(tag);
        return `<button type="button" onclick="app.setHomeTagFilter('${this.escapeHtml(tag)}')" class="cozy-tap min-h-[40px] sm:min-h-0 px-4 py-2 sm:py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${active ? 'bg-amber-400/90 text-stone-950 font-semibold shadow-sm' : 'bg-white/[0.05] hover:bg-white/[0.09] border border-transparent text-amber-100/75 font-medium'}">${label}</button>`;
      }).join('');
    }

    const q = this.state.homeSearch.trim().toLowerCase();
    const visible = this.state.quizzes.filter(quiz => {
      if (this.state.homeTagFilter !== 'ALL' && quiz.badge !== this.state.homeTagFilter) return false;
      if (!q) return true;
      const meta = this.getQuizMeta(quiz);
      return `${quiz.title} ${quiz.description} ${quiz.badge} ${meta.author}`.toLowerCase().includes(q);
    });

    if (visible.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full cozy-card rounded-3xl p-8 text-center">
          <div class="text-4xl mb-3">🕯️</div>
          <h3 class="font-serif text-2xl font-bold text-amber-200 mb-2">${this.state.quizzes.length === 0 ? 'Интерактивы скоро появятся' : 'Ничего не найдено'}</h3>
          <p class="text-amber-200/70 text-sm max-w-md mx-auto">${this.state.quizzes.length === 0 ? 'Автор ещё готовит вопросы для этого вечера. Загляни чуть позже!' : 'Попробуйте изменить поисковый запрос или сбросить фильтр по тегам.'}</p>
        </div>
      `;
      return;
    }

    visible.forEach(quiz => grid.appendChild(this.createQuizCardElement(quiz)));
  },

  handlePlayClick(quizId) {
    const quiz = this.state.quizzes.find(q => q.id === quizId);
    if (!quiz) return;
    this.state.activeQuiz = quiz;
    if (!this.state.username) return this.openNameModal({ quizId: quiz.id, startQuiz: true });
    this.startQuiz();
  },

  openLobby(quizId, options = {}) {
    const quiz = this.state.quizzes.find(q => q.id === quizId);
    if (!quiz) return;

    this.stopQuizTimer();
    this.setQuizActiveChrome(false);
    this.state.activeQuiz = quiz;
    if (!options.skipHistory) this.syncUrlForQuiz(quiz.id, Boolean(options.replaceHistory));
    document.title = `${quiz.title} — Уютные интерактивы`;

    const meta = this.getQuizMeta(quiz);
    document.getElementById('lobby-badge').textContent = quiz.badge;
    const countEl = document.getElementById('lobby-questions-count');
    if (countEl) countEl.textContent = `${quiz.questions.length} вопросов`;
    const timerBadgeEl = document.getElementById('lobby-timer-badge');
    if (timerBadgeEl) {
      const timerSec = Number(quiz.timerSeconds) || 0;
      if (timerSec > 0) {
        timerBadgeEl.textContent = `⏳ ${timerSec}с на вопрос`;
        timerBadgeEl.classList.remove('hidden');
      } else {
        timerBadgeEl.classList.add('hidden');
      }
    }
    document.getElementById('lobby-title').textContent = quiz.title;
    document.getElementById('lobby-desc').innerHTML = `
      <span>${this.escapeHtml(quiz.description)}</span>
      <span class="block mt-2 text-xs text-amber-200/60">✍️ Создал: <strong class="text-amber-200/90 font-medium">${this.escapeHtml(meta.author)}</strong> • 📅 ${this.escapeHtml(meta.createdAtText)}</span>
    `;

    const editBtn = document.getElementById('lobby-edit-owner-btn');
    if (editBtn) {
      const canEdit = typeof this.canEditQuiz === 'function'
        ? this.canEditQuiz(quiz)
        : Boolean(this.state.ownerSession?.ownerToken && this.state.ownerSession.ownedQuizId === quiz.id);
      editBtn.classList.toggle('hidden', !canEdit);
    }

    const challengeBanner = document.getElementById('lobby-challenge-banner');
    if (challengeBanner) {
      const ch = this.state.incomingChallenge;
      if (ch) {
        challengeBanner.textContent = `⚔️ ${ch.challenger} бросил(а) тебе вызов: попробуй побить результат ${ch.score} из ${ch.total} лампочек!`;
        challengeBanner.classList.remove('hidden');
      } else {
        challengeBanner.classList.add('hidden');
      }
    }

    this.setPlayMode(this.state.playMode || 'relaxed', { silent: true });
    this.renderLeaderboard(quiz.id, 'lobby-leaderboard');
    this.fetchGlobalLeaderboards(quiz.id);
    this.switchView('view-lobby');
  },

  renderLeaderboard(quizId, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const list = this.getRankedLeaderboard(quizId);
    if (list.length === 0) {
      container.innerHTML = `<div class="cozy-surface-inset text-center py-7 px-4 rounded-2xl text-amber-100/65 text-sm">В таблице лидеров этого интерактива пока никого нет. Пройди его первым, чтобы занять первое место! 🎄</div>`;
      return;
    }

    container.innerHTML = list.map(entry => {
      const isMe = this.isCurrentPlayerEntry(entry);
      const hasTimer = typeof entry.durationSec === 'number' && Number.isFinite(entry.durationSec);
      const hasPoints = typeof entry.points === 'number' && Number.isFinite(entry.points) && entry.points > 0;
      return `
        <div class="flex items-center justify-between gap-2.5 px-3.5 sm:px-4 py-3 rounded-2xl ${isMe ? 'bg-amber-400/14 border border-amber-300/45' : 'bg-[#16100d]/80 border border-amber-200/10'}">
          <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <span class="text-base sm:text-lg font-bold w-7 sm:w-8 text-center shrink-0">${this.getPositionBadge(entry.position)}</span>
            <div class="min-w-0 flex-1">
              <span class="block font-semibold text-sm sm:text-base truncate ${isMe ? 'text-amber-200' : 'text-amber-50'}">${this.escapeHtml(entry.name)}${isMe ? ' (Ты)' : ''}</span>
              <span class="block text-[11px] text-amber-100/45">${this.escapeHtml(entry.date || 'Недавно')}</span>
            </div>
          </div>
          <div class="text-right shrink-0 flex items-center gap-1.5 flex-wrap justify-end">
            ${hasPoints ? `<span class="inline-block px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-amber-200 font-mono font-bold text-[11px] sm:text-xs whitespace-nowrap">✨ ${Math.round(entry.points)}</span>` : ''}
            ${hasTimer ? `<span class="inline-block px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/25 text-sky-200 font-mono font-semibold text-[11px] sm:text-xs whitespace-nowrap">⚡ ${entry.durationSec.toFixed(1)}с</span>` : ''}
            <span class="inline-block px-2.5 sm:px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 font-bold text-xs sm:text-sm whitespace-nowrap">${Number(entry.score)}/${Number(entry.total)}<span class="hidden sm:inline"> верных</span></span>
          </div>
        </div>
      `;
    }).join('');
  },

  updateLiveBonusHud() {
    const rs = this.state.runScoreState;
    const pointsEl = document.getElementById('quiz-points-live');
    const streakEl = document.getElementById('quiz-streak-live');
    if (pointsEl) {
      pointsEl.textContent = `✨ ${rs ? rs.totalPoints : 0}`;
    }
    if (streakEl) {
      const streak = rs ? rs.currentStreak : 0;
      if (streak >= 2) {
        streakEl.textContent = `🔥 ×${streak}`;
        streakEl.classList.remove('hidden');
      } else {
        streakEl.classList.add('hidden');
      }
    }
  },

  showQuestionBonusFeedback(lastAnswer) {
    const el = document.getElementById('quiz-bonus-feedback');
    if (!el || !lastAnswer) return;

    el.classList.remove('hidden', 'bonus-pop', 'bg-emerald-500/15', 'border-emerald-400/30', 'text-emerald-200', 'bg-rose-500/15', 'border-rose-400/30', 'text-rose-200', 'bg-amber-500/15', 'border-amber-400/30', 'text-amber-200');
    void el.offsetWidth;

    if (lastAnswer.isCorrect) {
      const parts = [`+${lastAnswer.basePoints} база`];
      if (lastAnswer.speedBonus > 0) parts.push(`⚡ +${lastAnswer.speedBonus} скорость`);
      if (lastAnswer.streakBonus > 0) parts.push(`🔥 Серия ×${lastAnswer.streak} (+${lastAnswer.streakBonus})`);
      el.textContent = parts.join(' • ');
      el.classList.add('border', 'bg-emerald-500/15', 'border-emerald-400/30', 'text-emerald-200', 'bonus-pop');
    } else if (lastAnswer.timedOut) {
      el.textContent = '⏳ Время вышло — ответ не засчитан, серия сброшена';
      el.classList.add('border', 'bg-amber-500/15', 'border-amber-400/30', 'text-amber-200', 'bonus-pop');
    } else {
      el.textContent = 'Серия сброшена — следующий вопрос впереди!';
      el.classList.add('border', 'bg-rose-500/15', 'border-rose-400/30', 'text-rose-200', 'bonus-pop');
    }
  },

  renderResultScoreBreakdown(scoreData) {
    if (!scoreData) return;
    const totalPtsEl = document.getElementById('result-total-points');
    const basePtsEl = document.getElementById('result-base-points');
    const speedPtsEl = document.getElementById('result-speed-bonus');
    const streakPtsEl = document.getElementById('result-streak-bonus');
    const maxStreakEl = document.getElementById('result-max-streak');
    const timeoutBadge = document.getElementById('result-timeout-badge');
    const timeoutCount = document.getElementById('summary-timeout-count');

    if (totalPtsEl) totalPtsEl.textContent = String(scoreData.totalPoints || 0);
    if (basePtsEl) basePtsEl.textContent = `+${scoreData.basePoints || 0}`;
    if (speedPtsEl) speedPtsEl.textContent = `+${scoreData.speedBonus || 0}`;
    if (streakPtsEl) streakPtsEl.textContent = `+${scoreData.streakBonus || 0}`;
    if (maxStreakEl) maxStreakEl.textContent = `×${scoreData.maxStreak || 0}`;
    if (timeoutBadge && timeoutCount) {
      const tCount = Number(scoreData.timedOutCount) || 0;
      timeoutCount.textContent = String(tCount);
      timeoutBadge.classList.toggle('hidden', tCount <= 0);
    }
  },

  startQuiz() {
    if (!this.state.activeQuiz) return;
    if (!this.state.username) return this.openNameModal({ quizId: this.state.activeQuiz.id, startQuiz: true });

    this.state.currentQuestionIndex = 0;
    this.state.currentScore = 0;
    this.state.questionAnswered = false;
    this.state.runAnswers = [];
    this.state.runScoreState = window.QuizScoringModel
      ? window.QuizScoringModel.createRunScoreState(this.state.activeQuiz.timerSeconds || 0)
      : null;
    this.state.garlandState = window.GarlandModel
      ? window.GarlandModel.createGarlandState(this.state.activeQuiz.questions.length)
      : null;
    this.setQuizActiveChrome(true);
    this.triggerHaptic?.('impact', 'light');
    this.switchView('view-quiz');
    this.startQuizTimer();
    this.updateLiveBonusHud();
    this.renderLeaderboard(this.state.activeQuiz.id, 'quiz-live-leaderboard');
    this.fetchGlobalLeaderboards(this.state.activeQuiz.id);
    this.renderGarland({ animate: false });
    this.renderQuestion();
  },

  renderQuestion() {
    const quiz = this.state.activeQuiz;
    const idx = this.state.currentQuestionIndex;
    const qData = quiz.questions[idx];

    this.state.questionAnswered = false;
    document.getElementById('quiz-progress-text').textContent = `Этап ${idx + 1} из ${quiz.questions.length}`;
    document.getElementById('quiz-score-live').textContent = `Верно: ${this.state.currentScore}`;
    document.getElementById('question-text').textContent = qData.q;

    const imgWrap = document.getElementById('question-image-wrap');
    const imgEl = document.getElementById('question-image');
    if (imgWrap && imgEl) {
      const safeImg = typeof qData.imageUrl === 'string' && /^https?:\/\//i.test(qData.imageUrl.trim())
        ? qData.imageUrl.trim()
        : '';
      if (safeImg) {
        imgEl.onerror = () => imgWrap.classList.add('hidden');
        imgEl.src = safeImg;
        imgWrap.classList.remove('hidden');
      } else {
        imgEl.removeAttribute('src');
        imgWrap.classList.add('hidden');
      }
    }

    const explBox = document.getElementById('question-explanation-box');
    const explText = document.getElementById('question-explanation-text');
    if (explBox) explBox.classList.add('hidden');
    if (explText) explText.textContent = '';

    const feedbackEl = document.getElementById('quiz-bonus-feedback');
    if (feedbackEl) {
      feedbackEl.classList.add('hidden');
      feedbackEl.textContent = '';
    }

    const optionsContainer = document.getElementById('options-container');
    optionsContainer.innerHTML = '';

    qData.options.forEach((optText, optIdx) => {
      const btn = document.createElement('button');
      const letter = OPTION_LETTERS[optIdx] || String(optIdx + 1);
      btn.type = 'button';
      btn.className = QUIZ_OPTION_STATE_CLASSES.default;
      btn.innerHTML = `<span class="w-8 h-8 rounded-xl bg-amber-300/[0.09] flex items-center justify-center text-xs sm:text-sm font-bold text-amber-200/90 shrink-0">${letter}</span><span class="min-w-0 flex-1 break-words font-medium">${this.escapeHtml(optText)}</span>`;
      btn.onclick = () => this.handleAnswer(optIdx, btn);
      optionsContainer.appendChild(btn);
    });

    this.startQuestionTimer();
  },

  handleQuestionTimeout() {
    if (this.state.questionAnswered || !this.isViewVisible('view-quiz')) return;
    this.handleAnswer(-1, null, { timedOut: true });
  },

  handleAnswer(selectedIdx, clickedBtn, options = {}) {
    if (this.state.questionAnswered) return;
    this.state.questionAnswered = true;
    this.stopQuestionTimer();

    const quiz = this.state.activeQuiz;
    const qIdx = this.state.currentQuestionIndex;
    const qData = quiz.questions[qIdx];
    const allBtns = document.getElementById('options-container').querySelectorAll('button');
    allBtns.forEach(b => (b.disabled = true));

    const timedOut = Boolean(options.timedOut);
    const limitSec = Number(quiz.timerSeconds) || 0;
    const rawElapsed = this.state.questionStartTimeMs
      ? Math.round(((performance.now() - this.state.questionStartTimeMs) / 1000) * 10) / 10
      : 0;
    const timeSpentSec = timedOut && limitSec > 0 ? limitSec : Math.max(0, rawElapsed);

    const isCorrect = !timedOut && selectedIdx === qData.correct;

    this.state.runAnswers.push({
      questionIndex: qIdx,
      selectedIndex: timedOut ? -1 : selectedIdx,
      timeSpentSec,
      timedOut
    });

    const prevStreak = Number(this.state.runScoreState?.currentStreak) || 0;

    if (window.QuizScoringModel) {
      this.state.runScoreState = window.QuizScoringModel.applyAnswerToScoreState(
        this.state.runScoreState,
        { isCorrect, timeSpentSec, timedOut }
      );
    }

    const currentStreak = Number(this.state.runScoreState?.currentStreak) || (isCorrect ? prevStreak + 1 : 0);

    if (isCorrect) {
      this.state.currentScore++;
      if (clickedBtn) clickedBtn.className = QUIZ_OPTION_STATE_CLASSES.correct;
      document.getElementById('quiz-score-live').textContent = `Верно: ${this.state.currentScore}`;
      window.CozySound?.playCorrect(currentStreak);
      this.triggerHaptic?.('notification', 'success');
    } else {
      if (clickedBtn) clickedBtn.className = QUIZ_OPTION_STATE_CLASSES.wrong;
      if (allBtns[qData.correct]) {
        allBtns[qData.correct].className = QUIZ_OPTION_STATE_CLASSES.revealCorrect;
      }
      window.CozySound?.playWrong({ brokeStreak: prevStreak });
      this.triggerHaptic?.('notification', 'error');
    }

    this.updateLiveBonusHud();
    if (this.state.runScoreState?.lastAnswer) {
      this.showQuestionBonusFeedback(this.state.runScoreState.lastAnswer);
    }

    const explanation = typeof qData.explanation === 'string' ? qData.explanation.trim() : '';
    const explBox = document.getElementById('question-explanation-box');
    const explText = document.getElementById('question-explanation-text');
    if (explanation && explBox && explText) {
      explText.textContent = explanation;
      explBox.classList.remove('hidden');
    }

    if (window.GarlandModel) {
      const baseGarland = this.state.garlandState || window.GarlandModel.createGarlandState(quiz.questions.length);
      this.state.garlandState = window.GarlandModel.applyGarlandAnswer(baseGarland, isCorrect);
    }

    this.renderGarland({ animate: true, outcome: isCorrect ? 'correct' : 'wrong' });
    this.renderLeaderboard(quiz.id, 'quiz-live-leaderboard');

    if (this.state.answerAdvanceTimerId) {
      clearTimeout(this.state.answerAdvanceTimerId);
    }
    const advanceDelay = explanation ? 3800 : (timedOut ? 1100 : (isCorrect ? 950 : 750));
    this.state.answerAdvanceTimerId = setTimeout(() => {
      this.advanceToNextQuestionNow();
    }, advanceDelay);
  },

  advanceToNextQuestionNow() {
    if (this.state.answerAdvanceTimerId) {
      clearTimeout(this.state.answerAdvanceTimerId);
      this.state.answerAdvanceTimerId = null;
    }
    if (!this.isViewVisible('view-quiz') || !this.state.activeQuiz) return;
    this.state.currentQuestionIndex++;
    if (this.state.currentQuestionIndex < this.state.activeQuiz.questions.length) {
      this.renderQuestion();
    } else {
      this.finishQuiz();
    }
  },

  finishQuiz() {
    this.stopQuizTimer();
    this.setQuizActiveChrome(false);
    const quiz = this.state.activeQuiz;
    const score = this.state.currentScore;
    const total = quiz.questions.length;
    const mode = this.state.playMode || 'relaxed';
    const durationSec = mode === 'speed' ? this.state.quizElapsedSec : null;
    const rs = this.state.runScoreState;
    const points = rs ? rs.totalPoints : score * 100;

    if (!this.state.leaderboards[quiz.id]) this.state.leaderboards[quiz.id] = [];
    const board = this.state.leaderboards[quiz.id];
    const playerName = this.state.username || 'Гость';
    const nowStr = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    const tgUser = this.state.telegramUser;
    const myTgId = tgUser?.telegramId || tgUser?.id || null;
    const tgFields = myTgId
      ? {
          telegramId: String(myTgId),
          telegramUsername: tgUser.telegramUsername || tgUser.username || null,
          source: 'telegram'
        }
      : null;
    const bonusFields = rs
      ? {
          points: rs.totalPoints,
          basePoints: rs.basePoints,
          speedBonus: rs.speedBonus,
          streakBonus: rs.streakBonus,
          bonusPoints: rs.totalBonus,
          maxStreak: rs.maxStreak,
          timedOutCount: rs.timedOutCount
        }
      : { points };
    const existingIdx = board.findIndex(item => this.isCurrentPlayerEntry(item));

    if (existingIdx !== -1) {
      const prev = board[existingIdx];
      const prevScore = Number(prev.score) || 0;
      const prevPoints = Number(prev.points) || 0;
      const prevDur = typeof prev.durationSec === 'number' && Number.isFinite(prev.durationSec) ? prev.durationSec : null;

      if (score > prevScore || (score === prevScore && points > prevPoints)) {
        board[existingIdx] = {
          name: playerName,
          score,
          total,
          date: nowStr,
          mode: durationSec !== null ? mode : (prev.mode || mode),
          durationSec: durationSec !== null ? durationSec : prevDur,
          ...bonusFields,
          ...(tgFields || {})
        };
      } else if (score === prevScore && points === prevPoints && durationSec !== null && (prevDur === null || durationSec < prevDur)) {
        board[existingIdx] = {
          name: playerName,
          score,
          total,
          date: nowStr,
          mode: 'speed',
          durationSec,
          ...bonusFields,
          ...(tgFields || {})
        };
      } else if (tgFields) {
        board[existingIdx] = {
          ...prev,
          name: playerName,
          ...tgFields
        };
      }
    } else {
      board.push({ name: playerName, score, total, date: nowStr, mode, durationSec, ...bonusFields, ...(tgFields || {}) });
    }

    this.saveLeaderboards();
    this.submitScoreToGlobal(quiz.id, playerName, score, total, nowStr, mode, durationSec, this.state.runAnswers);

    const summary = window.GarlandModel.getGarlandResultSummary(
      this.state.garlandState || {
        totalBulbs: total,
        litCount: score,
        mistakesCount: Math.max(0, total - score)
      }
    );
    document.getElementById('result-username').textContent = playerName;
    document.getElementById('result-score').textContent = score;
    document.getElementById('result-total').textContent = total;
    document.getElementById('result-emoji').textContent = summary.emoji;
    document.getElementById('summary-lit-count').textContent = summary.litLabel;
    document.getElementById('summary-mistakes-count').textContent = summary.mistakesLabel;
    document.getElementById('garland-conclusion-text').textContent = summary.conclusion;

    this.renderResultScoreBreakdown(rs || {
      totalPoints: points,
      basePoints: score * 100,
      speedBonus: 0,
      streakBonus: 0,
      maxStreak: 0,
      timedOutCount: 0
    });

    this.renderGarlandResultPreview();
    this.renderLeaderboard(quiz.id, 'results-leaderboard');
    this.fetchTelegramGiftCatalog?.(quiz.id);
    document.getElementById('post-gift-bot-cta')?.classList.add('hidden');
    window.CozySound?.playFinish(total > 0 ? score / total : 1);
    this.switchView('view-results');
  },

  challengeFriendTelegram() {
    const quiz = this.state.activeQuiz;
    if (!quiz) return;
    const playerName = (this.state.username || 'Твой друг').trim();
    const score = this.state.currentScore || 0;
    const total = quiz.questions?.length || 10;
    const points = this.state.runScoreState?.totalPoints || score * 100;
    const timeNote = this.state.playMode === 'speed' && this.state.quizElapsedSec
      ? ` за ${this.state.quizElapsedSec.toFixed(1)}с`
      : '';

    const shell = window.TelegramShell;
    const webApp = this.getTelegramWebApp?.();
    const baseUrl = this.getPreferredShareQuizUrl ? this.getPreferredShareQuizUrl(quiz.id) : this.getQuizUrl(quiz.id);
    const url = baseUrl.startsWith('https://t.me/')
      ? baseUrl
      : `${baseUrl}?challenge=${encodeURIComponent(`${playerName}:${score}:${total}`)}`;
    const text = `⚔️ ${playerName} бросает тебе вызов в интерактиве «${quiz.title}»!\n🎄 Мой результат: ${score} из ${total} лампочек (${points} очков${timeNote}).\nПопробуй побить мой рекорд! 👇`;

    if (shell) {
      const shareUrl = shell.buildTelegramShareUrl({ url, text });
      shell.openTelegramShare(webApp, shareUrl, window);
    } else {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
      const opened = window.open(shareUrl, '_blank', 'noopener,noreferrer');
      if (!opened) window.location.href = shareUrl;
    }
    this.triggerHaptic?.('impact', 'medium');
    this.showToast('Вызов готов — выберите друга в Telegram!', '⚔️');
  },

  showPostGiftBotCta() {
    const cta = document.getElementById('post-gift-bot-cta');
    if (!cta) return;
    if (!this.state.telegramBotUsername) {
      cta.classList.add('hidden');
      return;
    }
    cta.classList.remove('hidden');
  },

  openTelegramBotStart() {
    const bot = String(this.state.telegramBotUsername || '').trim().replace(/^@+/, '');
    if (!bot) return;
    const url = `https://t.me/${bot}?start=welcome`;
    const webApp = this.getTelegramWebApp?.();
    if (this.state.isTelegramMiniApp && typeof webApp?.openTelegramLink === 'function') {
      webApp.openTelegramLink(url);
      return;
    }
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) window.location.href = url;
  },

  setGiftStatusBanner(message, kind = 'info') {
    const banner = document.getElementById('gift-status-banner');
    if (!banner) return;
    if (!message) {
      banner.classList.add('hidden');
      banner.textContent = '';
      return;
    }
    banner.textContent = message;
    banner.className = `text-xs sm:text-sm px-3.5 py-2.5 rounded-2xl border ${
      kind === 'success'
        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
        : kind === 'error'
          ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
          : 'bg-sky-500/12 border-sky-400/30 text-sky-200'
    }`;
  },

  async sendGiftViaResend() {
    const btn = document.getElementById('send-gift-btn');
    const originalText = btn.innerHTML;
    const giftType = document.getElementById('selected-gift-type')?.value || 'symbolic';
    const giftKey = document.getElementById('selected-gift-key')?.value || '';
    const isRealGift = giftType === 'telegram_test_gift' || giftType === 'telegram_gift';

    btn.disabled = true;
    btn.innerHTML = isRealGift
      ? '<span>Открываем оплату звёздами...</span> ⭐'
      : '<span>Отправляем подарок...</span> ❄️';
    this.setGiftStatusBanner('');

    const total = this.state.activeQuiz?.questions?.length || 10;
    const score = this.state.currentScore || 0;
    const rs = this.state.runScoreState;
    const summary = window.GarlandModel.getGarlandResultSummary(
      this.state.garlandState || {
        totalBulbs: total,
        litCount: score,
        mistakesCount: Math.max(0, total - score)
      }
    );
    const pointsSuffix = rs ? `, очки: ${rs.totalPoints} (бонус +${rs.totalBonus})` : '';
    const payload = {
      quizId: this.state.activeQuiz?.id || '',
      senderName: (this.state.username || 'Гость').slice(0, 30),
      quizTitle: (this.state.activeQuiz?.title || 'Интерактив').slice(0, 100),
      score: `${summary.litCount} из ${summary.totalBulbs} (зажжено: ${summary.litCount}/${summary.totalBulbs}, ошибок: ${summary.mistakesCount}${pointsSuffix})`,
      rating: document.getElementById('selected-rating').value,
      gift: document.getElementById('selected-gift').value,
      giftType,
      ...(giftKey ? { giftKey } : {}),
      message: (document.getElementById('gift-message').value.trim() || 'Без дополнительного текста, но с теплом!').slice(0, 500)
    };

    try {
      if (isRealGift) {
        const res = await fetch('/api/telegram-gift-invoice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok || !data.invoiceUrl) {
          throw new Error(data.error || 'Не удалось создать счёт на оплату звёздами');
        }

        const recipientLabel = this.formatTelegramRecipientLabel?.(
          data.recipient || this.state.telegramGiftRecipient
        );
        const starsText = data.stars ? `${data.stars} ⭐` : '⭐';
        const webApp = this.getTelegramWebApp?.();

        if (this.state.isTelegramMiniApp && typeof webApp?.openInvoice === 'function') {
          webApp.openInvoice(data.invoiceUrl, status => {
            if (status === 'paid') {
              this.triggerHaptic?.('notification', 'success');
              const okMsg = recipientLabel
                ? `Оплата ${starsText} прошла! Подарок отправляется получателю: ${recipientLabel}`
                : `Оплата ${starsText} прошла! Подарок отправляется в Telegram.`;
              this.setGiftStatusBanner(`✅ ${okMsg}`, 'success');
              this.showPostGiftBotCta();
              this.showToast('Спасибо! Подарок оплачен и отправляется 🎁', '⭐');
              document.getElementById('gift-message').value = '';
            } else if (status === 'cancelled') {
              this.setGiftStatusBanner('Оплата отменена — звёзды не списаны.', 'info');
            } else if (status === 'failed') {
              this.triggerHaptic?.('notification', 'error');
              this.setGiftStatusBanner('⚠️ Не удалось завершить оплату звёздами в Telegram.', 'error');
            }
          });
        } else {
          const opened = window.open(data.invoiceUrl, '_blank', 'noopener,noreferrer');
          if (!opened) window.location.href = data.invoiceUrl;
          const infoMsg = recipientLabel
            ? `Открыли счёт на ${starsText} в Telegram — после оплаты подарок автоматически уйдёт получателю: ${recipientLabel}`
            : `Открыли счёт на ${starsText} в Telegram — после оплаты подарок отправится автоматически.`;
          this.setGiftStatusBanner(`✈️ ${infoMsg}`, 'info');
          this.showToast(`Открыт счёт на ${starsText} в Telegram`, '⭐');
        }
        return;
      }

      const res = await fetch('/api/send-gift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'Ошибка отправки');
      }

      this.triggerHaptic?.('notification', 'success');
      this.setGiftStatusBanner('✅ Подарок и оценка успешно отправлены!', 'success');
      this.showPostGiftBotCta();
      this.showToast('Подарок и оценка успешно отправлены!', '🎁');
      document.getElementById('gift-message').value = '';
    } catch (err) {
      this.triggerHaptic?.('notification', 'error');
      const errMsg = err.message || 'Не удалось отправить подарок.';
      this.setGiftStatusBanner(`⚠️ ${errMsg}`, 'error');
      this.showToast(errMsg, '⚠️');
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  }
});