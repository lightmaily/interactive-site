Object.assign(window.app, {
  loadOwnerSession() {
    let sessions = [];
    try {
      const rawList = localStorage.getItem('cozy_owner_sessions');
      if (rawList) {
        const parsed = JSON.parse(rawList);
        if (Array.isArray(parsed)) {
          sessions = parsed.filter(s => s && typeof s === 'object' && s.code && s.ownerToken);
        }
      }
      const rawLegacy = localStorage.getItem('cozy_owner_session');
      if (rawLegacy) {
        const legacy = JSON.parse(rawLegacy);
        if (legacy && typeof legacy === 'object' && legacy.code && legacy.ownerToken) {
          if (!sessions.some(s => s.ownerToken === legacy.ownerToken)) {
            sessions.unshift(legacy);
          }
        }
      }
    } catch {
      sessions = [];
    }
    this.state.ownerSessions = sessions;
    this.state.ownerSession = sessions.find(s => !s.ownedQuizId) || sessions[0] || null;
    this.updateInviteNavButton();
  },

  saveOwnerSessions(sessions) {
    const clean = [];
    const seenTokens = new Set();
    for (const s of Array.isArray(sessions) ? sessions : []) {
      if (!s || typeof s !== 'object' || !s.code || !s.ownerToken) continue;
      if (seenTokens.has(s.ownerToken)) continue;
      seenTokens.add(s.ownerToken);
      clean.push({ ...s, code: String(s.code).trim().toUpperCase() });
    }
    this.state.ownerSessions = clean;
    this.state.ownerSession = clean.find(s => !s.ownedQuizId) || clean[0] || null;
    try {
      if (clean.length > 0) {
        localStorage.setItem('cozy_owner_sessions', JSON.stringify(clean));
        localStorage.setItem('cozy_owner_session', JSON.stringify(this.state.ownerSession));
      } else {
        localStorage.removeItem('cozy_owner_sessions');
        localStorage.removeItem('cozy_owner_session');
      }
    } catch {}
    this.updateInviteNavButton();
  },

  saveOwnerSession(session) {
    if (!session) {
      this.saveOwnerSessions([]);
      return;
    }
    const existing = Array.isArray(this.state.ownerSessions) ? [...this.state.ownerSessions] : [];
    const idx = existing.findIndex(s => s.ownerToken === session.ownerToken);
    if (idx !== -1) {
      existing[idx] = { ...existing[idx], ...session };
    } else {
      existing.unshift(session);
    }
    this.saveOwnerSessions(existing);
  },

  removeOwnerSessionByToken(ownerToken) {
    if (!ownerToken) return;
    const next = (this.state.ownerSessions || []).filter(s => s.ownerToken !== ownerToken);
    this.saveOwnerSessions(next);
  },

  findOwnerSessionForQuiz(quizId) {
    if (!quizId) return null;
    return (this.state.ownerSessions || []).find(s => s.ownedQuizId === quizId) || null;
  },

  findUnusedOwnerSession(preferredCode = null) {
    const list = this.state.ownerSessions || [];
    if (preferredCode) {
      const upper = String(preferredCode).trim().toUpperCase();
      const matched = list.find(s => !s.ownedQuizId && String(s.code || '').toUpperCase() === upper);
      if (matched) return matched;
    }
    return list.find(s => !s.ownedQuizId) || null;
  },

  canEditQuiz(quiz) {
    if (!quiz || !quiz.id) return false;
    const myTgId = this.state.telegramUser?.telegramId || this.state.telegramUser?.id || null;
    if (myTgId && quiz.authorTelegramId && String(quiz.authorTelegramId) === String(myTgId)) {
      return true;
    }
    if (this.findOwnerSessionForQuiz(quiz.id)) {
      return true;
    }
    if (Array.isArray(this.state.myQuizzes) && this.state.myQuizzes.some(q => q.id === quiz.id)) {
      return true;
    }
    return false;
  },

  getTelegramInitDataForApi() {
    if (typeof this.state.telegramInitData === 'string' && this.state.telegramInitData.trim()) {
      return this.state.telegramInitData.trim();
    }
    const webApp = this.getTelegramWebApp?.();
    return typeof webApp?.initData === 'string' ? webApp.initData.trim() : '';
  },

  syncInviteModalTelegramStatus() {
    const statusEl = document.getElementById('invite-telegram-status');
    if (!statusEl) return;

    const tgUser = this.state.telegramUser;
    if (tgUser?.telegramId) {
      const handle = tgUser.telegramUsername ? ` (@${tgUser.telegramUsername})` : '';
      statusEl.textContent = `✈️ Telegram подтверждён: tg:${tgUser.telegramId}${handle}`;
      statusEl.classList.remove('hidden');
      return;
    }

    if (this.state.isTelegramMiniApp) {
      statusEl.textContent = '✈️ Открыто в Telegram Mini App — личные промокоды проверятся автоматически';
      statusEl.classList.remove('hidden');
      return;
    }

    statusEl.classList.add('hidden');
  },

  async verifyOwnerSession() {
    const sessions = Array.isArray(this.state.ownerSessions) ? [...this.state.ownerSessions] : [];
    if (sessions.length === 0) {
      this.updateInviteNavButton();
      return;
    }

    const initData = this.getTelegramInitDataForApi();
    const nextSessions = [];
    let anyChanged = false;
    let removedReason = null;

    for (const sess of sessions) {
      if (!sess?.code || !sess?.ownerToken) continue;
      try {
        const res = await fetch('/api/invites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'verify',
            code: sess.code,
            ownerToken: sess.ownerToken,
            ...(initData ? { initData } : {})
          })
        });
        if (!res.ok) {
          nextSessions.push(sess);
          continue;
        }
        const data = await res.json().catch(() => ({}));
        if (data.valid !== true) {
          anyChanged = true;
          removedReason = data.reason || 'revoked';
          continue;
        }
        const updated = {
          ...sess,
          ownedQuizId: data.ownedQuizId || null,
          maxUses: data.maxUses ?? sess.maxUses ?? 1,
          usedCount: data.usedCount ?? sess.usedCount ?? 1,
          remainingUses: data.remainingUses ?? sess.remainingUses ?? 0,
          boundTelegramId: data.boundTelegramId ?? sess.boundTelegramId ?? null
        };
        if (updated.ownedQuizId !== (sess.ownedQuizId || null)) {
          anyChanged = true;
        }
        nextSessions.push(updated);
      } catch {
        nextSessions.push(sess);
      }
    }

    if (anyChanged) {
      this.saveOwnerSessions(nextSessions);
      if (removedReason && nextSessions.length === 0) {
        this.closeCreatorModal();
        document.getElementById('lobby-edit-owner-btn')?.classList.add('hidden');
        const reasonMsg = removedReason === 'telegram_required' || removedReason === 'telegram_user_mismatch'
          ? 'Доступ по этому промокоду привязан к аккаунту Telegram'
          : 'Ваш промокод был отозван администратором';
        this.showToast(reasonMsg, '🔒');
      }
    }
  },

  async handleOwnerRecoveryLinkFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawOwner = params.get('owner');
      if (!rawOwner || !rawOwner.includes(':')) return;

      const [rawCode, rawToken] = rawOwner.split(':');
      const code = String(rawCode || '').trim().toUpperCase();
      const ownerToken = String(rawToken || '').trim();
      if (!code || !ownerToken) return;

      // Clean secret token from URL immediately
      params.delete('owner');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
      history.replaceState({}, '', cleanUrl);

      const initData = this.getTelegramInitDataForApi();
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          code,
          ownerToken,
          ...(initData ? { initData } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.valid !== true) {
        this.showToast('Ссылка владельца недействительна или промокод был отозван', '🔒');
        return;
      }

      this.saveOwnerSession({
        code: data.code || code,
        ownerToken,
        ownedQuizId: data.ownedQuizId || null,
        maxUses: data.maxUses ?? 1,
        usedCount: data.usedCount ?? 1,
        remainingUses: data.remainingUses ?? 0,
        boundTelegramId: data.boundTelegramId || null
      });

      this.showToast('Доступ владельца восстановлен! Открываем «Мои квизы»', '🔑');
      await this.fetchMyQuizzes();
      this.showMyQuizzes();
    } catch {}
  },

  updateInviteNavButton() {
    const inviteBtn = document.getElementById('nav-invite-action-btn');
    const myBtn = document.getElementById('nav-my-quizzes-btn');
    const navLinks = document.getElementById('site-nav-links');

    const unusedSess = this.findUnusedOwnerSession();
    const hasMyAccess = Boolean(
      (this.state.myQuizzes && this.state.myQuizzes.length > 0) ||
      (this.state.myUnusedSessions && this.state.myUnusedSessions.length > 0) ||
      (this.state.ownerSessions && this.state.ownerSessions.length > 0)
    );

    if (myBtn) {
      myBtn.classList.toggle('hidden', !hasMyAccess);
    }
    if (navLinks) {
      navLinks.classList.toggle('grid-cols-4', hasMyAccess);
      navLinks.classList.toggle('grid-cols-3', !hasMyAccess);
    }

    if (!inviteBtn) return;
    const ticketIcon = '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4V9z"/><path d="M13 7v10" stroke-dasharray="2 2"/></svg>';
    if (unusedSess) {
      inviteBtn.innerHTML = `${ticketIcon}<span class="sm:hidden">Свой</span><span class="hidden sm:inline">Создать квиз</span>`;
    } else {
      inviteBtn.innerHTML = `${ticketIcon}<span class="sm:hidden">Код</span><span class="hidden sm:inline">Ввести код</span>`;
    }
  },

  handleInviteNavClick() {
    const unusedSess = this.findUnusedOwnerSession();
    if (unusedSess) {
      this.openCreateOwnedQuiz(unusedSess.code);
      return;
    }
    this.openInviteModal();
  },

  openInviteModal() {
    const modal = document.getElementById('invite-modal');
    const input = document.getElementById('invite-code-input');
    if (!modal || !input) return;
    input.value = '';
    this.syncInviteModalTelegramStatus();
    modal.classList.remove('hidden');
    this.syncBodyScrollLock();
    setTimeout(() => input.focus(), 80);
  },

  closeInviteModal() {
    document.getElementById('invite-modal')?.classList.add('hidden');
    this.syncBodyScrollLock();
  },

  syncBodyScrollLock() {
    const modalIds = ['creator-modal', 'invite-modal', 'name-modal', 'gifts-inbox-modal', 'telegram-link-modal'];
    const hasOpenModal = modalIds.some(id => {
      const el = document.getElementById(id);
      return Boolean(el && !el.classList.contains('hidden'));
    });
    document.body.classList.toggle('modal-open', hasOpenModal);
    this.syncTelegramBackButton?.();
  },

  async redeemInviteCode(codeInput) {
    const code = String(codeInput || '').trim().toUpperCase();
    if (!code) return;

    const btn = document.getElementById('invite-submit-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Проверяем...';
    }

    try {
      const initData = this.getTelegramInitDataForApi();
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'redeem',
          code,
          username: this.state.username || '',
          ...(initData ? { initData } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ownerToken) {
        this.triggerHaptic?.('notification', 'error');
        this.showToast(data.error || 'Не удалось активировать код', '🔒');
        return;
      }

      const ownedQuizId = data.ownedQuizId || null;
      this.saveOwnerSession({
        code: data.code || code,
        ownerToken: data.ownerToken,
        ownedQuizId,
        maxUses: data.maxUses ?? 1,
        usedCount: data.usedCount ?? 1,
        remainingUses: data.remainingUses ?? 0,
        boundTelegramId: data.boundTelegramId || null
      });

      this.triggerHaptic?.('notification', 'success');
      this.closeInviteModal();
      this.fetchMyQuizzes();

      if (ownedQuizId) {
        await this.fetchGlobalQuizzes();
        const existingQuiz = this.state.quizzes.find(q => q.id === ownedQuizId);
        if (existingQuiz) {
          this.showToast('Сессия владельца восстановлена! Открываем ваш интерактив', '✏️');
          this.openLobby(existingQuiz.id);
          this.openEditOwnedQuiz(existingQuiz.id);
          return;
        }
      }

      const usageInfo = data.maxUses > 1
        ? ` (активация ${data.usedCount} из ${data.maxUses})`
        : '';
      this.showToast(`Промокод принят${usageInfo}! Теперь можно создать свой интерактив`, '🎟️');
      this.openCreateOwnedQuiz(data.code || code);
    } catch {
      this.showToast('Ошибка сети при проверке кода', '⚠️');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Активировать';
      }
    }
  },

  _preserveQuestionsScroll(containerId, fn) {
    const container = document.getElementById(containerId);
    const modal = document.getElementById('creator-modal');
    const sheetBody = document.getElementById('creator-modal-body');
    const prevListScroll = container ? container.scrollTop : 0;
    const prevModalScroll = modal ? modal.scrollTop : 0;
    const prevSheetScroll = sheetBody ? sheetBody.scrollTop : 0;

    fn();

    requestAnimationFrame(() => {
      if (container) container.scrollTop = prevListScroll;
      if (modal && prevModalScroll > 0) modal.scrollTop = prevModalScroll;
      if (sheetBody) sheetBody.scrollTop = prevSheetScroll;
    });
  },

  getNormalizedOwnerCount(rawVal) {
    if (window.QuizBuilderModel) {
      return window.QuizBuilderModel.normalizeQuestionCount(rawVal, 10);
    }
    const num = parseInt(rawVal, 10);
    return Number.isNaN(num) ? 10 : Math.max(3, Math.min(30, num));
  },

  setOwnerCountControls(count) {
    const input = document.getElementById('owner-quiz-count');
    const preset = document.getElementById('owner-quiz-count-preset');
    if (input) input.value = String(count);
    if (preset) {
      const hasOption = Array.from(preset.options).some(opt => opt.value !== '' && Number(opt.value) === count);
      preset.value = hasOption ? String(count) : '';
    }
  },

  updateOwnerBulkOptionChips(draft) {
    const model = window.QuizBuilderModel;
    const common = model ? model.inferCommonOptionCount(draft, null) : null;
    document.querySelectorAll('.owner-bulk-opt-chip').forEach(btn => {
      const val = Number(btn.dataset.optCount);
      const isActive = common !== null && val === common;
      btn.className = `owner-bulk-opt-chip cozy-tap min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl text-xs font-bold transition cursor-pointer ${
        isActive
          ? 'cozy-btn'
          : 'bg-[#251a14] hover:bg-[#31231b] text-amber-100/80 border border-amber-200/15'
      }`;
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  },

  setOwnerBuilderUndo(snapshotQuestions, message) {
    const model = window.QuizBuilderModel;
    this.state.builderUndoSnapshot = model
      ? model.cloneQuestionList(snapshotQuestions, this.state.builderDefaultOptionCount)
      : JSON.parse(JSON.stringify(snapshotQuestions));
    const bar = document.getElementById('owner-builder-undo-bar');
    const text = document.getElementById('owner-builder-undo-text');
    if (text) text.textContent = message;
    bar?.classList.remove('hidden');
  },

  clearOwnerBuilderUndo() {
    this.state.builderUndoSnapshot = null;
    document.getElementById('owner-builder-undo-bar')?.classList.add('hidden');
  },

  undoLastOwnerBuilderResize() {
    const snapshot = this.state.builderUndoSnapshot;
    if (!Array.isArray(snapshot) || snapshot.length === 0) {
      this.clearOwnerBuilderUndo();
      return;
    }
    this.clearOwnerBuilderUndo();
    const count = this.getNormalizedOwnerCount(snapshot.length);
    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.setOwnerCountControls(count);
      this.renderOwnerQuestionInputs(snapshot);
    });
    this.triggerHaptic?.('selection');
    this.showToast('Предыдущее состояние вопросов восстановлено', '↩️');
  },

  collectQuestionDraftFromDom(idPrefix) {
    const draft = [];
    for (let i = 0; i < 30; i++) {
      const qEl = document.getElementById(`${idPrefix}-text-${i}`);
      if (!qEl) break;

      const options = [];
      for (let oIdx = 0; oIdx < OPTION_LETTERS.length; oIdx++) {
        const optEl = document.getElementById(`${idPrefix}-${i}-opt-${oIdx}`);
        if (!optEl) break;
        options.push(optEl.value);
      }

      const correctEl = document.getElementById(`${idPrefix}-correct-${i}`);
      const rawCorrect = correctEl ? parseInt(correctEl.value, 10) : 0;
      const safeOptions = options.length >= 2
        ? options
        : Array.from({ length: this.state.builderDefaultOptionCount || 4 }, () => '');
      const correct = Number.isNaN(rawCorrect) ? 0 : Math.min(Math.max(0, rawCorrect), safeOptions.length - 1);

      const explanationEl = document.getElementById(`${idPrefix}-expl-${i}`);
      const imageEl = document.getElementById(`${idPrefix}-img-${i}`);
      const item = { q: qEl.value, options: safeOptions, correct };
      if (explanationEl && explanationEl.value) item.explanation = explanationEl.value;
      if (imageEl && imageEl.value) item.imageUrl = imageEl.value;
      draft.push(item);
    }
    return draft;
  },

  syncOwnerQuestionCount(val) {
    if (val === '' || val === null || val === undefined) return;
    const model = window.QuizBuilderModel;
    const draft = this.collectQuestionDraftFromDom('owner-q');
    const nextCount = this.getNormalizedOwnerCount(val);
    const defaultOpts = this.state.builderDefaultOptionCount || 4;

    if (nextCount < draft.length && model) {
      const trimmedNonEmpty = draft.slice(nextCount).filter(q => model.hasNonEmptyContent(q)).length;
      if (trimmedNonEmpty > 0) {
        this.setOwnerBuilderUndo(draft, `Скрыто вопросов с текстом: ${trimmedNonEmpty} (было ${draft.length})`);
      }
    }

    const resized = model
      ? model.resizeQuestionList(draft, nextCount, defaultOpts)
      : draft;

    this.setOwnerCountControls(nextCount);
    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.renderOwnerQuestionInputs(resized);
    });
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  stepOwnerQuestionCount(delta) {
    const input = document.getElementById('owner-quiz-count');
    const current = this.getNormalizedOwnerCount(input?.value || 10);
    const next = Math.max(3, Math.min(30, current + delta));
    if (next === current) {
      this.showToast(delta > 0 ? 'Максимум 30 вопросов' : 'Минимум 3 вопроса', 'ℹ️');
      return;
    }
    this.syncOwnerQuestionCount(next);
  },

  removeQuestionAt(idPrefix, qIndex) {
    const model = window.QuizBuilderModel;
    const draft = this.collectQuestionDraftFromDom(idPrefix);
    if (draft.length <= 3) {
      this.showToast('Минимум 3 вопроса в интерактиве', 'ℹ️');
      return;
    }
    if (model && model.hasNonEmptyContent(draft[qIndex])) {
      this.setOwnerBuilderUndo(draft, `Удалён вопрос #${qIndex + 1}`);
    }
    const nextDraft = model ? model.removeQuestionAt(draft, qIndex).questions : draft.filter((_, i) => i !== qIndex);
    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.setOwnerCountControls(nextDraft.length);
      this.renderOwnerQuestionInputs(nextDraft);
    });
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  handleOwnerQuestionCountCommit() {
    const input = document.getElementById('owner-quiz-count');
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) {
      const currentDraft = this.collectQuestionDraftFromDom('owner-q');
      this.setOwnerCountControls(this.getNormalizedOwnerCount(currentDraft.length || 10));
      return;
    }
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      const currentDraft = this.collectQuestionDraftFromDom('owner-q');
      this.setOwnerCountControls(this.getNormalizedOwnerCount(currentDraft.length || 10));
      return;
    }
    if (parsed > 30) {
      this.showToast('Максимум 30 вопросов', 'ℹ️');
    } else if (parsed < 3) {
      this.showToast('Минимум 3 вопроса', 'ℹ️');
    }
    this.syncOwnerQuestionCount(parsed);
  },

  applyBulkOwnerOptionCount(targetCount) {
    const model = window.QuizBuilderModel;
    const clamped = model
      ? model.normalizeOptionCount(targetCount, 4)
      : Math.max(2, Math.min(OPTION_LETTERS.length, Number(targetCount) || 4));
    const draft = this.collectQuestionDraftFromDom('owner-q');

    if (model) {
      const trimmedCount = model.countTrimmedNonEmptyOptions(draft, clamped);
      if (trimmedCount > 0) {
        this.setOwnerBuilderUndo(draft, `Уменьшено до ${clamped} вариантов (скрыто заполненных ответов: ${trimmedCount})`);
      }
    }

    this.state.builderDefaultOptionCount = clamped;
    const resized = model
      ? model.applyBulkOptionCount(draft, clamped)
      : draft.map(item => {
          const opts = item.options.slice(0, clamped);
          while (opts.length < clamped) opts.push('');
          return { ...item, options: opts, correct: Math.min(item.correct, clamped - 1) };
        });

    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.renderOwnerQuestionInputs(resized);
    });
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  selectQuestionCorrect(idPrefix, qIndex, optIndex) {
    const hiddenInput = document.getElementById(`${idPrefix}-correct-${qIndex}`);
    if (hiddenInput) hiddenInput.value = String(optIndex);

    for (let oIdx = 0; oIdx < OPTION_LETTERS.length; oIdx++) {
      const row = document.getElementById(`${idPrefix}-${qIndex}-row-${oIdx}`);
      const badgeBtn = document.getElementById(`${idPrefix}-${qIndex}-pick-${oIdx}`);
      if (!row || !badgeBtn) break;

      const isSelected = oIdx === optIndex;
      row.className = `flex items-center gap-2 sm:gap-1.5 p-1.5 rounded-2xl border transition ${
        isSelected
          ? 'bg-emerald-950/45 border-emerald-400/60'
          : 'bg-[#120c09]/90 border-amber-200/12 hover:border-amber-300/30'
      }`;
      badgeBtn.className = `min-w-[44px] min-h-[44px] sm:min-w-[2.25rem] sm:min-h-[2rem] sm:h-8 px-2 sm:px-1.5 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 transition cursor-pointer ${
        isSelected
          ? 'bg-emerald-400 text-stone-950 shadow-sm'
          : 'bg-[#251a14] hover:bg-amber-400/20 text-amber-200 border border-amber-200/15'
      }`;
      badgeBtn.title = isSelected ? 'Верный ответ' : 'Сделать верным ответом';
      badgeBtn.textContent = isSelected ? `✓ ${OPTION_LETTERS[oIdx]}` : OPTION_LETTERS[oIdx];
    }
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  setQuestionOptionCount(idPrefix, qIndex, targetCount) {
    const model = window.QuizBuilderModel;
    const draft = this.collectQuestionDraftFromDom(idPrefix);
    const target = draft[qIndex];
    if (!target) return;

    draft[qIndex] = model
      ? model.resizeQuestionOptions(target, targetCount)
      : (() => {
          const clamped = Math.max(2, Math.min(OPTION_LETTERS.length, targetCount));
          const options = target.options.slice(0, clamped);
          while (options.length < clamped) options.push('');
          return { ...target, options, correct: Math.min(target.correct, clamped - 1) };
        })();

    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.renderOwnerQuestionInputs(draft);
    });
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  removeQuestionOptionAt(idPrefix, qIndex, optIndex) {
    const model = window.QuizBuilderModel;
    const draft = this.collectQuestionDraftFromDom(idPrefix);
    const target = draft[qIndex];
    if (!target) return;

    if (target.options.length <= 2) {
      this.showToast('Минимум 2 варианта ответа', 'ℹ️');
      return;
    }

    if (model) {
      draft[qIndex] = model.removeOptionAt(target, optIndex).question;
    } else {
      target.options.splice(optIndex, 1);
      if (target.correct === optIndex) target.correct = 0;
      else if (target.correct > optIndex) target.correct -= 1;
    }

    this._preserveQuestionsScroll('owner-questions-list', () => {
      this.renderOwnerQuestionInputs(draft);
    });
    this.scheduleCreatorDraftSave();
    this.triggerHaptic?.('selection');
  },

  changeQuestionOptionCount(idPrefix, qIndex, delta) {
    const draft = this.collectQuestionDraftFromDom(idPrefix);
    const target = draft[qIndex];
    if (!target) return;

    const nextLen = target.options.length + delta;
    if (nextLen < 2) {
      this.showToast('Минимум 2 варианта ответа', 'ℹ️');
      return;
    }
    if (nextLen > OPTION_LETTERS.length) {
      this.showToast(`Максимум ${OPTION_LETTERS.length} вариантов ответа`, 'ℹ️');
      return;
    }
    this.setQuestionOptionCount(idPrefix, qIndex, nextLen);
  },

  buildQuestionCardHtml({ idPrefix, index, totalCount = 10, question = null, maxQ = 240, maxOpt = 120 }) {
    const qVal = question ? this.escapeHtml(question.q) : '';
    const rawOpts = Array.isArray(question?.options) && question.options.length >= 2
      ? question.options.slice(0, OPTION_LETTERS.length)
      : ['', '', '', ''];
    const rawCorrect = question ? Number(question.correct) : 0;
    const correct = Number.isNaN(rawCorrect) ? 0 : Math.min(Math.max(0, rawCorrect), rawOpts.length - 1);

    const countChipsHtml = [2, 3, 4, 5, 6].map(num => {
      const isCurrent = rawOpts.length === num;
      return `<button type="button" onclick="app.setQuestionOptionCount('${idPrefix}', ${index}, ${num})" class="w-7 h-7 rounded-lg text-xs font-bold transition cursor-pointer ${
        isCurrent
          ? 'bg-amber-400 text-stone-950'
          : 'bg-[#251a14] hover:bg-[#31231b] text-amber-100/75'
      }">${num}</button>`;
    }).join('');

    return `
      <div class="cozy-surface-inset p-3.5 sm:p-4 rounded-2xl space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold text-amber-300">Вопрос #${index + 1}</span>
            <span class="text-[11px] text-emerald-300/75 hidden sm:inline">• Нажми на букву слева, чтобы отметить верный</span>
          </div>
          <div class="flex items-center gap-1.5 sm:gap-2">
            <span class="sm:hidden text-xs text-amber-100/60">${rawOpts.length} вар.</span>
            <div class="hidden sm:inline-flex items-center gap-1 bg-[#120c09]/90 border border-amber-200/12 rounded-xl p-1">
              <span class="text-[10px] text-amber-100/55 px-1">Ответов:</span>
              ${countChipsHtml}
            </div>
            ${totalCount > 3 ? `<button type="button" onclick="app.removeQuestionAt('${idPrefix}', ${index})" title="Удалить этот вопрос" class="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:px-2.5 sm:py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-400/25 text-rose-200 text-sm sm:text-xs flex items-center justify-center cursor-pointer shrink-0">🗑️</button>` : ''}
          </div>
        </div>

        <input type="hidden" id="${idPrefix}-correct-${index}" value="${correct}">
        <input type="text" id="${idPrefix}-text-${index}" value="${qVal}" required maxlength="${maxQ}" placeholder="Текст вопроса ${index + 1}..." class="cozy-input w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl text-base sm:text-sm">

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${rawOpts.map((optVal, oIdx) => {
            const isSelected = correct === oIdx;
            const letter = OPTION_LETTERS[oIdx];
            return `
              <div id="${idPrefix}-${index}-row-${oIdx}" class="flex items-center gap-2 sm:gap-1.5 p-1.5 rounded-2xl border transition ${
                isSelected
                  ? 'bg-emerald-950/45 border-emerald-400/60'
                  : 'bg-[#120c09]/90 border-amber-200/12 hover:border-amber-300/30'
              }">
                <button
                  type="button"
                  id="${idPrefix}-${index}-pick-${oIdx}"
                  onclick="app.selectQuestionCorrect('${idPrefix}', ${index}, ${oIdx})"
                  title="${isSelected ? 'Верный ответ' : 'Сделать верным ответом'}"
                  class="min-w-[44px] min-h-[44px] sm:min-w-[2.25rem] sm:min-h-[2rem] sm:h-8 px-2 sm:px-1.5 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 transition cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-400 text-stone-950 shadow-sm'
                      : 'bg-[#251a14] hover:bg-amber-400/20 text-amber-200 border border-amber-200/15'
                  }"
                >${isSelected ? `✓ ${letter}` : letter}</button>
                <input
                  type="text"
                  id="${idPrefix}-${index}-opt-${oIdx}"
                  value="${this.escapeHtml(optVal || '')}"
                  required
                  maxlength="${maxOpt}"
                  placeholder="Вариант ${letter}"
                  class="w-full min-w-0 min-h-[44px] sm:min-h-0 bg-transparent px-1.5 py-2 sm:py-1.5 text-amber-50 text-base sm:text-xs focus:outline-none"
                >
                ${rawOpts.length > 2 ? `<button type="button" onclick="app.removeQuestionOptionAt('${idPrefix}', ${index}, ${oIdx})" title="Удалить этот вариант" class="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] sm:w-7 sm:h-7 rounded-xl sm:rounded-lg text-amber-100/50 hover:text-rose-300 hover:bg-rose-950/60 text-base sm:text-xs flex items-center justify-center shrink-0 cursor-pointer">×</button>` : ''}
              </div>
            `;
          }).join('')}
        </div>

        ${rawOpts.length < OPTION_LETTERS.length ? `
          <button type="button" onclick="app.changeQuestionOptionCount('${idPrefix}', ${index}, 1)" class="w-full min-h-[44px] sm:min-h-0 py-2.5 sm:py-1.5 rounded-2xl border border-dashed border-amber-200/20 hover:border-amber-300/50 hover:bg-amber-400/10 text-amber-100/80 text-sm sm:text-xs font-medium transition cursor-pointer">
            + Добавить вариант ${OPTION_LETTERS[rawOpts.length]}
          </button>
        ` : ''}

        <details ${(question?.explanation || question?.imageUrl) ? 'open' : ''} class="pt-1">
          <summary class="text-[11px] font-semibold text-amber-200/70 hover:text-amber-200 cursor-pointer select-none">
            ✨ Дополнительно: факт после ответа и картинка (по желанию)
          </summary>
          <div class="mt-2.5 space-y-2.5 pl-1 border-l-2 border-amber-300/20">
            <div>
              <label class="block text-[11px] text-amber-100/65 mb-1">💬 Факт / комментарий автора после ответа <span class="text-amber-100/45">(покажется игроку сразу после выбора ответа)</span></label>
              <input
                type="text"
                id="${idPrefix}-expl-${index}"
                value="${this.escapeHtml(question?.explanation || '')}"
                maxlength="260"
                placeholder="Например: На самом деле это случилось в 2023 году..."
                class="cozy-input w-full min-h-[42px] px-3 py-2 rounded-xl text-base sm:text-xs"
              >
            </div>
            <div>
              <label class="block text-[11px] text-amber-100/65 mb-1">🖼️ Ссылка на картинку к вопросу <span class="text-amber-100/45">(https://... — покажется над текстом вопроса)</span></label>
              <input
                type="url"
                id="${idPrefix}-img-${index}"
                value="${this.escapeHtml(question?.imageUrl || '')}"
                maxlength="500"
                placeholder="https://example.com/photo.jpg"
                class="cozy-input w-full min-h-[42px] px-3 py-2 rounded-xl text-base sm:text-xs"
              >
            </div>
          </div>
        </details>
      </div>
    `;
  },

  readQuestionInputs(idPrefix, count) {
    const questions = [];
    for (let i = 0; i < count; i++) {
      const options = [];
      for (let oIdx = 0; oIdx < OPTION_LETTERS.length; oIdx++) {
        const optEl = document.getElementById(`${idPrefix}-${i}-opt-${oIdx}`);
        if (!optEl) break;
        options.push(optEl.value.trim());
      }
      const explanation = (document.getElementById(`${idPrefix}-expl-${i}`)?.value || '').trim();
      const imageUrl = (document.getElementById(`${idPrefix}-img-${i}`)?.value || '').trim();
      const qObj = {
        q: document.getElementById(`${idPrefix}-text-${i}`).value.trim(),
        options,
        correct: parseInt(document.getElementById(`${idPrefix}-correct-${i}`).value, 10) || 0
      };
      if (explanation) qObj.explanation = explanation;
      if (imageUrl) qObj.imageUrl = imageUrl;
      questions.push(qObj);
    }
    return questions;
  },

  applyQuizTemplate(templateKey) {
    const authorName = (document.getElementById('owner-quiz-author')?.value || this.state.username || 'я').trim();
    const templates = {
      know_me: {
        title: `Насколько хорошо ты знаешь ${authorName === 'я' ? 'меня' : authorName}?`,
        badge: '☕ Уютные посиделки',
        description: 'Тёплый дружеский квиз о моих привычках, любимых вещах и забавных фактах. Проверим, кто знает меня лучше всех!',
        questions: [
          {
            q: 'Какой напиток я чаще всего выбираю уютным вечером?',
            options: ['Горячий какао с маршмеллоу', 'Латте / капучино', 'Чай с лимоном или мятой', 'Матча или что-то необычное'],
            correct: 0,
            explanation: 'Поменяйте верный вариант и напишите пару слов о своём любимом напитке!'
          },
          {
            q: 'Какое время года мне ближе всего по настроению?',
            options: ['Золотая осень', 'Снежная зима', 'Тёплая весна', 'Жаркое лето'],
            correct: 0,
            explanation: 'У каждого сезона свой вайб — здесь можно добавить короткий факт про себя.'
          },
          {
            q: 'Как я обычно провожу идеальный выходной?',
            options: ['Под пледом с фильмом или сериалом', 'Гуляю с друзьями по городу', 'Сплю до обеда и никуда не спешу', 'Учусь чему-то новому или делаю проект'],
            correct: 0,
            explanation: 'Напишите здесь, какой выходной для вас правда идеальный!'
          },
          {
            q: 'Что гарантированно поднимет мне настроение?',
            options: ['Вкусная еда или десерт', 'Любимая музыка в наушниках', 'Тёплое сообщение от близкого человека', 'Неожиданное маленькое путешествие'],
            correct: 2,
            explanation: 'Искренние мелочи всегда работают лучше всего.'
          },
          {
            q: 'Я скорее сова или жаворонок?',
            options: ['100% сова — оживаю ближе к ночи', 'Жаворонок — люблю раннее утро', 'Зависит от дня и количества кофе', 'Голубь — просто хочу спать всегда'],
            correct: 0,
            explanation: 'Поставьте верную букву слева и подправьте шутку под себя!'
          },
          {
            q: 'Какой жанр фильмов или сериалов я пересматриваю чаще всего?',
            options: ['Уютные комедии и ситкомы', 'Фантастика и приключения', 'Детективы и триллеры', 'Аниме / мультфильмы'],
            correct: 1,
            explanation: 'Можно упомянуть свой самый любимый фильм!'
          },
          {
            q: 'Что я почти никогда не забываю взять с собой, выходя из дома?',
            options: ['Наушники', 'Зарядку / пауэрбанк', 'Бальзам для губ или крем', 'Блокнот / ключи на любимом брелоке'],
            correct: 0,
            explanation: 'Без музыки на улице — вообще не то!'
          },
          {
            q: 'Куда бы я с радостью уехал(а) на неделю прямо сейчас?',
            options: ['В домик в горах с камином', 'К морю и тёплому песку', 'В большой красивый мегаполис', 'В уютный европейский городок'],
            correct: 0,
            explanation: 'А вы бы поехали со мной? Напишите в отзыве в конце!'
          }
        ]
      },
      year_review: {
        title: 'Итоги года: уютный квиз 🎄',
        badge: '🎄 Новогодний квиз',
        description: 'Вспоминаем самые яркие моменты, открытия, тренды и тёплые события уходящего года!',
        questions: [
          {
            q: 'Какое событие стало главным хайлайтом этого года?',
            options: ['Долгожданная поездка / путешествие', 'Новый важный проект или достижение', 'Незабываемая встреча с друзьями', 'Спокойный год перезагрузки'],
            correct: 0,
            explanation: 'Замените варианты на реальные события вашего года или компании друзей!'
          },
          {
            q: 'Какую песню или исполнителя мы слушали на репите чаще всего?',
            options: ['Главный хит лета', 'Ностальгический трек прошлых лет', 'Уютный инди / lo-fi плейлист', 'Саундтрек из любимого фильма'],
            correct: 0,
            explanation: 'Впишите сюда настоящие треки из вашего плейлиста года!'
          },
          {
            q: 'Какое блюдо или напиток стало главным открытием года?',
            options: ['Домашняя выпечка / имбирное печенье', 'Новый рецепт пасты или рамена', 'Авторский раф / какао', 'Классический оливье вне конкуренции'],
            correct: 0,
            explanation: 'Хорошая еда — половина уюта всего года.'
          },
          {
            q: 'Какой фильм или сериал этого года запомнился сильнее всего?',
            options: ['Громкая премьера года', 'Тёплая новогодняя классика', 'Сериал, который посмотрели за выходные', 'Документалка или аниме'],
            correct: 2,
            explanation: 'Добавьте конкретное название, чтобы друзья угадали!'
          },
          {
            q: 'Какая привычка или покупка оказалась самой полезной в этом году?',
            options: ['Ранний сон / прогулки перед сном', 'Уютная лампа или гирлянда для комнаты', 'Новый гаджет, который спас кучу времени', 'Ведение заметок и списков дел'],
            correct: 1,
            explanation: 'Маленькие перемены часто приносят больше всего радости.'
          },
          {
            q: 'Самый смешной или нелепый момент года произошёл...',
            options: ['В дороге или на вокзале', 'На празднике с друзьями', 'На работе или учёбе в самый неподходящий момент', 'Просто дома на ровном месте'],
            correct: 1,
            explanation: 'Здесь отлично зайдёт ваша локальная история!'
          },
          {
            q: 'Какое слово лучше всего описывает этот год?',
            options: ['Перемены', 'Уют', 'Приключение', 'Рост'],
            correct: 1,
            explanation: 'А каким словом вы бы описали свой год?'
          },
          {
            q: 'Главное желание на следующий год?',
            options: ['Больше путешествий и новых городов', 'Спокойствия, здоровья и тёплых встреч', 'Запустить проект мечты', 'Всё и сразу!'],
            correct: 3,
            explanation: 'Пусть в новом году всё загаданное обязательно сбудется ✨'
          }
        ]
      }
    };

    const tpl = templates[templateKey];
    if (!tpl) return;

    const currentPayload = this.collectCreatorDraftPayload();
    if (this.hasMeaningfulCreatorDraft(currentPayload)) {
      this.setOwnerBuilderUndo(currentPayload.questions || [], 'Применён шаблон — можно вернуть ваши предыдущие вопросы');
    }

    document.getElementById('owner-quiz-title').value = tpl.title;
    document.getElementById('owner-quiz-badge').value = tpl.badge;
    document.getElementById('owner-quiz-desc').value = tpl.description;
    this.state.builderDefaultOptionCount = 4;
    this.setOwnerCountControls(tpl.questions.length);
    this.renderOwnerQuestionInputs(tpl.questions);
    this.saveActiveCreatorDraft();
    this.triggerHaptic?.('notification', 'success');
    this.showToast(`Шаблон «${tpl.title}» загружен! Отредактируйте вопросы под себя ✨`, '📋');
  },

  getCreatorDraftKey() {
    if (this.state.editingQuizId) {
      return `edit:${this.state.editingQuizId}`;
    }
    const code = String(this.state.ownerSession?.code || 'default').trim().toUpperCase();
    return `create:${code}`;
  },

  loadCreatorDraftMap() {
    try {
      const raw = localStorage.getItem('cozy_quiz_drafts_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  },

  saveCreatorDraftMap(map) {
    try {
      localStorage.setItem('cozy_quiz_drafts_v1', JSON.stringify(map || {}));
    } catch {}
  },

  collectCreatorDraftPayload() {
    const title = document.getElementById('owner-quiz-title')?.value || '';
    const badge = document.getElementById('owner-quiz-badge')?.value || '🍂 Осенний вечер';
    const author = document.getElementById('owner-quiz-author')?.value || '';
    const description = document.getElementById('owner-quiz-desc')?.value || '';
    const timerSeconds = Number(document.getElementById('owner-quiz-timer')?.value || 0);
    const questions = this.collectQuestionDraftFromDom('owner-q');
    const questionCount = this.getNormalizedOwnerCount(
      document.getElementById('owner-quiz-count')?.value || questions.length || 10
    );
    return {
      title,
      badge,
      author,
      description,
      timerSeconds,
      questionCount,
      defaultOptionCount: this.state.builderDefaultOptionCount || 4,
      questions,
      updatedAt: new Date().toISOString()
    };
  },

  hasMeaningfulCreatorDraft(payload) {
    if (!payload || typeof payload !== 'object') return false;
    if (String(payload.title || '').trim() || String(payload.description || '').trim()) return true;
    if (Array.isArray(payload.questions)) {
      return payload.questions.some(q => {
        if (!q || typeof q !== 'object') return false;
        if (String(q.q || '').trim()) return true;
        return Array.isArray(q.options) && q.options.some(o => String(o || '').trim());
      });
    }
    return false;
  },

  isCreatorModalOpen() {
    const modal = document.getElementById('creator-modal');
    return Boolean(modal && !modal.classList.contains('hidden'));
  },

  setCreatorDraftBanner(draft = null, restored = false) {
    const banner = document.getElementById('creator-draft-banner');
    const textEl = document.getElementById('creator-draft-banner-text');
    if (!banner || !textEl) return;

    if (!draft) {
      banner.classList.add('hidden');
      return;
    }

    const timeStr = draft.updatedAt
      ? new Date(draft.updatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : '';
    textEl.textContent = restored
      ? `💾 Восстановлен черновик${timeStr ? ` (сохранён в ${timeStr})` : ''} — всё, что вы писали, на месте`
      : `💾 Черновик сохранён${timeStr ? ` в ${timeStr}` : ''}`;
    banner.classList.remove('hidden');
  },

  saveActiveCreatorDraft() {
    if (!this.isCreatorModalOpen()) return false;
    const key = this.getCreatorDraftKey();
    const payload = this.collectCreatorDraftPayload();
    const map = this.loadCreatorDraftMap();

    if (!this.hasMeaningfulCreatorDraft(payload)) {
      if (map[key]) {
        delete map[key];
        this.saveCreatorDraftMap(map);
      }
      return false;
    }

    map[key] = payload;
    this.saveCreatorDraftMap(map);
    this.setCreatorDraftBanner(payload, false);
    return true;
  },

  scheduleCreatorDraftSave() {
    if (!this.isCreatorModalOpen()) return;
    clearTimeout(this.state.creatorDraftTimerId);
    this.state.creatorDraftTimerId = setTimeout(() => {
      this.saveActiveCreatorDraft();
    }, 250);
  },

  clearCreatorDraft(key = null) {
    const targetKey = key || this.getCreatorDraftKey();
    const map = this.loadCreatorDraftMap();
    if (map[targetKey]) {
      delete map[targetKey];
      this.saveCreatorDraftMap(map);
    }
    this.setCreatorDraftBanner(null);
  },

  applyCreatorDraftToForm(draft) {
    if (!draft || typeof draft !== 'object') return false;
    const titleEl = document.getElementById('owner-quiz-title');
    const badgeEl = document.getElementById('owner-quiz-badge');
    const authorEl = document.getElementById('owner-quiz-author');
    const descEl = document.getElementById('owner-quiz-desc');
    const timerEl = document.getElementById('owner-quiz-timer');

    if (titleEl) titleEl.value = draft.title || '';
    if (badgeEl && draft.badge) badgeEl.value = draft.badge;
    if (authorEl && draft.author !== undefined) authorEl.value = draft.author || '';
    if (descEl) descEl.value = draft.description || '';
    if (timerEl && draft.timerSeconds !== undefined) {
      const val = String(Number(draft.timerSeconds) || 0);
      const hasOpt = Array.from(timerEl.options).some(o => o.value === val);
      timerEl.value = hasOpt ? val : '0';
    }

    if (draft.defaultOptionCount) {
      this.state.builderDefaultOptionCount = draft.defaultOptionCount;
    }
    const qLen = this.getNormalizedOwnerCount(
      draft.questionCount || draft.questions?.length || 10
    );
    this.setOwnerCountControls(qLen);
    this.renderOwnerQuestionInputs(Array.isArray(draft.questions) ? draft.questions : []);
    this.setCreatorDraftBanner(draft, true);
    return true;
  },

  discardActiveCreatorDraft() {
    const editingId = this.state.editingQuizId;
    const code = this.state.ownerSession?.code || null;
    this.clearCreatorDraft();
    if (editingId) {
      this.openEditOwnedQuiz(editingId, { ignoreDraft: true });
      this.showToast('Черновик сброшен — возвращена сохранённая версия квиза', '↩️');
    } else {
      this.openCreateOwnedQuiz(code, { ignoreDraft: true });
      this.showToast('Черновик очищен — можно начать с чистого листа', '🗑️');
    }
  },

  openCreateOwnedQuiz(preferredCode = null, options = {}) {
    const sess = this.findUnusedOwnerSession(preferredCode);
    if (!sess?.ownerToken) return this.openInviteModal();

    this.state.ownerSession = sess;
    this.state.editingQuizId = null;
    this.state.builderDefaultOptionCount = 4;
    this.clearOwnerBuilderUndo();
    const usageSuffix = sess.maxUses > 1 ? ` • Активация ${sess.usedCount || 1}/${sess.maxUses}` : ' • Создание';
    document.getElementById('creator-mode-badge').textContent = `🎟️ Код ${sess.code}${usageSuffix}`;
    document.getElementById('creator-modal-title').textContent = 'Создать свой интерактив';
    document.getElementById('owner-quiz-save-btn').textContent = 'Опубликовать интерактив ✨';
    document.getElementById('owner-quiz-form').reset();
    document.getElementById('owner-quiz-author').value = this.state.username || '';
    const timerSelect = document.getElementById('owner-quiz-timer');
    if (timerSelect) timerSelect.value = '0';
    this.setOwnerCountControls(10);
    this.renderOwnerQuestionInputs([]);
    this.setCreatorDraftBanner(null);
    document.getElementById('creator-templates-bar')?.classList.remove('hidden');

    const draftKey = this.getCreatorDraftKey();
    const savedDraft = !options.ignoreDraft ? this.loadCreatorDraftMap()[draftKey] : null;
    if (savedDraft && this.hasMeaningfulCreatorDraft(savedDraft)) {
      this.applyCreatorDraftToForm(savedDraft);
      this.showToast('Восстановлен сохранённый черновик квиза!', '💾');
    }

    document.getElementById('creator-modal').classList.remove('hidden');
    const sheetBody = document.getElementById('creator-modal-body');
    if (sheetBody) sheetBody.scrollTop = 0;
    this.syncBodyScrollLock();
  },

  openEditOwnedQuiz(quizId = null, options = {}) {
    const targetId = quizId || this.state.activeQuiz?.id || this.state.ownerSession?.ownedQuizId || null;
    const quiz =
      (targetId && this.state.myQuizzes?.find(q => q.id === targetId)) ||
      (targetId && this.state.quizzes?.find(q => q.id === targetId)) ||
      this.state.activeQuiz ||
      null;

    if (!quiz || !this.canEditQuiz(quiz)) {
      this.showToast('Редактировать интерактив может только его владелец', '🔒');
      return;
    }

    const sess = this.findOwnerSessionForQuiz(quiz.id);
    this.state.editingQuizId = quiz.id;
    this.clearOwnerBuilderUndo();
    const inferredOpts = window.QuizBuilderModel
      ? window.QuizBuilderModel.inferCommonOptionCount(quiz.questions || [], 4)
      : 4;
    this.state.builderDefaultOptionCount = inferredOpts || 4;
    const badgeLabel = sess?.code
      ? `✏️ Владелец (${sess.code})`
      : '✈️ Владелец (Telegram)';
    document.getElementById('creator-mode-badge').textContent = badgeLabel;
    document.getElementById('creator-modal-title').textContent = 'Редактировать свой интерактив';
    document.getElementById('owner-quiz-save-btn').textContent = 'Сохранить изменения 💾';
    document.getElementById('owner-quiz-title').value = quiz.title || '';
    document.getElementById('owner-quiz-badge').value = quiz.badge || '🍂 Осенний вечер';
    document.getElementById('owner-quiz-author').value = quiz.author || '';
    document.getElementById('owner-quiz-desc').value = quiz.description || '';
    const timerSelect = document.getElementById('owner-quiz-timer');
    if (timerSelect) {
      const val = String(Number(quiz.timerSeconds) || 0);
      const hasOpt = Array.from(timerSelect.options).some(o => o.value === val);
      timerSelect.value = hasOpt ? val : '0';
    }

    const qLen = this.getNormalizedOwnerCount(quiz.questions?.length || 10);
    this.setOwnerCountControls(qLen);
    this.renderOwnerQuestionInputs(quiz.questions || []);
    this.setCreatorDraftBanner(null);
    document.getElementById('creator-templates-bar')?.classList.add('hidden');

    const draftKey = this.getCreatorDraftKey();
    const savedDraft = !options.ignoreDraft ? this.loadCreatorDraftMap()[draftKey] : null;
    if (savedDraft && this.hasMeaningfulCreatorDraft(savedDraft)) {
      this.applyCreatorDraftToForm(savedDraft);
      this.showToast('Восстановлены несохранённые правки из черновика!', '💾');
    }

    document.getElementById('creator-modal').classList.remove('hidden');
    const sheetBody = document.getElementById('creator-modal-body');
    if (sheetBody) sheetBody.scrollTop = 0;
    this.syncBodyScrollLock();
  },

  closeCreatorModal(options = {}) {
    clearTimeout(this.state.creatorDraftTimerId);
    let savedOnClose = false;
    if (!options.skipDraftSave && this.isCreatorModalOpen()) {
      savedOnClose = this.saveActiveCreatorDraft();
    }
    document.getElementById('creator-modal')?.classList.add('hidden');
    this.state.editingQuizId = null;
    this.syncBodyScrollLock();
    if (savedOnClose) {
      this.showToast('Черновик сохранён — можно продолжить позже', '💾');
    }
  },

  renderOwnerQuestionInputs(prefillQuestions = null) {
    const container = document.getElementById('owner-questions-list');
    const countInput = document.getElementById('owner-quiz-count');
    if (!container || !countInput) return;

    const rawDraft = Array.isArray(prefillQuestions)
      ? prefillQuestions
      : this.collectQuestionDraftFromDom('owner-q');

    const count = this.getNormalizedOwnerCount(countInput.value);
    const defaultOpts = this.state.builderDefaultOptionCount || 4;
    const draft = window.QuizBuilderModel
      ? window.QuizBuilderModel.resizeQuestionList(rawDraft, count, defaultOpts)
      : rawDraft;

    const cardsHtml = Array.from({ length: count }, (_, i) =>
      this.buildQuestionCardHtml({
        idPrefix: 'owner-q',
        index: i,
        totalCount: count,
        question: draft[i] || null
      })
    ).join('');

    const addQuestionFooter = count < 30
      ? `<button type="button" onclick="app.stepOwnerQuestionCount(1)" class="w-full min-h-[50px] py-3 rounded-2xl border-2 border-dashed border-amber-200/25 hover:border-amber-300/60 bg-amber-400/[0.04] hover:bg-amber-400/10 text-amber-100/90 font-semibold text-sm transition cursor-pointer">+ Добавить ещё вопрос (${count} / 30)</button>`
      : '';

    container.innerHTML = cardsHtml + addQuestionFooter;
    this.updateOwnerBulkOptionChips(draft);
  },

  async handleSaveOwnedQuiz() {
    const isEditing = Boolean(this.state.editingQuizId);
    const editingId = this.state.editingQuizId;
    const initData = this.getTelegramInitDataForApi();

    const sess = isEditing
      ? this.findOwnerSessionForQuiz(editingId)
      : (this.state.ownerSession && !this.state.ownerSession.ownedQuizId
          ? this.state.ownerSession
          : this.findUnusedOwnerSession());

    if (!isEditing && !sess?.ownerToken) {
      this.showToast('Сессия промокода не найдена', '🔒');
      return;
    }
    if (isEditing && !sess?.ownerToken && !initData) {
      this.showToast('Сессия владельца не найдена', '🔒');
      return;
    }

    const count = this.getNormalizedOwnerCount(document.getElementById('owner-quiz-count').value);
    const quizPayload = {
      title: document.getElementById('owner-quiz-title').value.trim(),
      badge: document.getElementById('owner-quiz-badge').value,
      author: (document.getElementById('owner-quiz-author').value.trim() || this.state.username || 'Гость').slice(0, 40),
      description: document.getElementById('owner-quiz-desc').value.trim(),
      timerSeconds: Number(document.getElementById('owner-quiz-timer')?.value || 0),
      questions: this.readQuestionInputs('owner-q', count)
    };

    const saveBtn = document.getElementById('owner-quiz-save-btn');
    saveBtn.disabled = true;

    try {
      const requestBody = isEditing
        ? {
            ...(sess?.ownerToken ? { ownerToken: sess.ownerToken } : {}),
            ...(initData ? { initData } : {}),
            quiz: { id: editingId, ...quizPayload }
          }
        : {
            inviteCode: sess.code,
            ownerToken: sess.ownerToken,
            ...(initData ? { initData } : {}),
            quiz: quizPayload
          };

      const res = await fetch('/api/quizzes', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.quiz) {
        if ((res.status === 401 || res.status === 403) && sess?.ownerToken) {
          this.removeOwnerSessionByToken(sess.ownerToken);
          this.closeCreatorModal();
          document.getElementById('lobby-edit-owner-btn')?.classList.add('hidden');
        }
        this.showToast(data.error || 'Не удалось сохранить интерактив', '⚠️');
        return;
      }

      const completedDraftKey = this.getCreatorDraftKey();
      if (Array.isArray(data.quizzes)) {
        this.state.quizzes = data.quizzes;
        this.saveQuizzes();
      }
      if (!isEditing && sess) {
        this.saveOwnerSession({ ...sess, ownedQuizId: data.quiz.id });
      }

      this.clearCreatorDraft(completedDraftKey);
      this.closeCreatorModal({ skipDraftSave: true });
      await this.fetchMyQuizzes();

      if (this.isViewVisible('view-my-quizzes')) {
        this.renderMyQuizzes();
      } else {
        this.openLobby(data.quiz.id);
      }

      this.showToast(
        isEditing ? 'Изменения в вашем интерактиве сохранены!' : 'Ваш интерактив создан! Он доступен во вкладке «Мои квизы»',
        '🎄'
      );

      // For web-only authors without Telegram linked, proactively offer Telegram linking right after creation
      if (!isEditing && !this.state.isTelegramMiniApp && !data.quiz.authorTelegramId) {
        setTimeout(() => {
          this.openTelegramLinkModal(data.quiz.id);
        }, 350);
      }
    } catch {
      this.showToast('Ошибка сети при сохранении', '⚠️');
    } finally {
      saveBtn.disabled = false;
    }
  },

  async fetchMyQuizzes(options = {}) {
    const initData = this.getTelegramInitDataForApi();
    const sessions = (this.state.ownerSessions || []).map(s => ({
      code: s.code,
      ownerToken: s.ownerToken
    }));

    if (!initData && sessions.length === 0) {
      this.state.myQuizzes = [];
      this.state.myUnusedSessions = [];
      this.updateInviteNavButton();
      if (this.isViewVisible('view-my-quizzes')) this.renderMyQuizzes();
      return;
    }

    try {
      const res = await fetch('/api/quizzes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'my_quizzes',
          ...(initData ? { initData } : {}),
          sessions
        })
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (!data?.ok) return;

      this.state.myQuizzes = Array.isArray(data.quizzes) ? data.quizzes : [];
      this.state.myUnusedSessions = Array.isArray(data.unusedSessions) ? data.unusedSessions : [];
      if (data.botUsername) {
        this.state.telegramBotUsername = data.botUsername;
      }

      // Sync global quizzes list with freshly linked Telegram metadata if present
      if (Array.isArray(this.state.quizzes) && this.state.myQuizzes.length > 0) {
        const myMap = new Map(this.state.myQuizzes.map(q => [q.id, q]));
        this.state.quizzes = this.state.quizzes.map(q => {
          const mine = myMap.get(q.id);
          return mine ? { ...q, authorTelegramId: mine.authorTelegramId, authorTelegramUsername: mine.authorTelegramUsername, authorTelegramName: mine.authorTelegramName } : q;
        });
      }

      // If the user just returned from Telegram after linking a quiz, celebrate and close the modal
      if (this.state.linkingQuizId) {
        const linkedQuiz = this.state.myQuizzes.find(q => q.id === this.state.linkingQuizId);
        if (linkedQuiz?.authorTelegramId) {
          this.closeTelegramLinkModal();
          this.triggerHaptic?.('notification', 'success');
          this.showToast('Telegram успешно подключён к вашему интерактиву! ✈️', '✅');
        }
      }

      this.updateInviteNavButton();

      if (this.isViewVisible('view-my-quizzes')) {
        this.renderMyQuizzes();
      }
      if (this.state.activeQuiz && this.isViewVisible('view-lobby')) {
        const editBtn = document.getElementById('lobby-edit-owner-btn');
        if (editBtn) editBtn.classList.toggle('hidden', !this.canEditQuiz(this.state.activeQuiz));
      }
      if (options.showToastOnRefresh) {
        this.showToast('Список ваших интерактивов обновлён', '🔄');
      }
    } catch {}
  },

  showMyQuizzes(options = {}) {
    this.stopQuizTimer?.();
    this.setQuizActiveChrome?.(false);
    if (!options.skipHistory) {
      this.syncUrlForPath?.('/my-quizzes', 'Мои квизы — Уютные интерактивы', Boolean(options.replaceHistory));
    } else {
      document.title = 'Мои квизы — Уютные интерактивы';
    }
    this.switchView('view-my-quizzes');
    this.renderMyQuizzes();
    this.fetchMyQuizzes();
  },

  renderMyQuizzes() {
    const accountBanner = document.getElementById('my-quizzes-account-banner');
    const unusedSection = document.getElementById('my-unused-invites-section');
    const unusedList = document.getElementById('my-unused-invites-list');
    const quizzesList = document.getElementById('my-quizzes-list');
    if (!quizzesList) return;

    if (accountBanner) {
      const tgUser = this.state.telegramUser;
      if (tgUser?.telegramId) {
        const handle = tgUser.telegramUsername ? ` (@${tgUser.telegramUsername})` : '';
        accountBanner.className = 'text-xs sm:text-sm px-3.5 py-2.5 rounded-2xl border bg-sky-500/10 border-sky-400/25 text-sky-100';
        accountBanner.textContent = `✈️ Вход через Telegram${handle} — все привязанные квизы синхронизируются автоматически, а отзывы игроков приходят лично вам в Telegram.`;
      } else {
        accountBanner.className = 'text-xs sm:text-sm px-3.5 py-2.5 rounded-2xl border bg-amber-500/10 border-amber-300/25 text-amber-100/90';
        accountBanner.textContent = '🌐 Вы на сайте без Telegram. Подключите Telegram к своим квизам, чтобы получать отзывы в личку и редактировать их с любого устройства.';
      }
    }

    const unusedLocal = (this.state.ownerSessions || []).filter(s => !s.ownedQuizId);
    if (unusedSection && unusedList) {
      if (unusedLocal.length > 0) {
        unusedSection.classList.remove('hidden');
        unusedList.innerHTML = unusedLocal.map(sess => `
          <div class="cozy-card rounded-2xl p-4 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs font-mono font-bold text-emerald-300 truncate">🎟️ ${this.escapeHtml(sess.code)}</div>
              <div class="text-xs text-amber-100/65 mt-0.5">Промокод активирован — можно создать 1 интерактив</div>
            </div>
            <button
              type="button"
              onclick="app.openCreateOwnedQuiz('${this.escapeHtml(sess.code)}')"
              class="cozy-btn min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
            >
              ✨ Создать
            </button>
          </div>
        `).join('');
      } else {
        unusedSection.classList.add('hidden');
        unusedList.innerHTML = '';
      }
    }

    const myQuizzes = Array.isArray(this.state.myQuizzes) ? this.state.myQuizzes : [];
    if (myQuizzes.length === 0) {
      quizzesList.innerHTML = `
        <div class="cozy-card rounded-3xl p-6 sm:p-8 text-center space-y-3">
          <div class="text-3xl">🕯️</div>
          <div class="font-serif text-lg font-bold text-amber-100">Пока нет созданных интерактивов</div>
          <p class="text-xs sm:text-sm text-amber-100/65 max-w-md mx-auto">
            Активируйте промокод и создайте свой первый квиз — он сразу появится здесь для редактирования и просмотра отзывов.
          </p>
        </div>
      `;
      return;
    }

    quizzesList.innerHTML = myQuizzes.map(quiz => {
      const hasTg = Boolean(quiz.authorTelegramId);
      const tgLabel = hasTg
        ? (quiz.authorTelegramUsername ? `✈️ Telegram: @${quiz.authorTelegramUsername}` : '✈️ Telegram подключён')
        : '🌐 Без Telegram (отзывы только в ящике сайта)';
      const tgBadgeClass = hasTg
        ? 'bg-sky-500/15 border-sky-400/30 text-sky-200'
        : 'bg-amber-500/12 border-amber-300/25 text-amber-200';
      const giftCount = Number(quiz.giftCount) || 0;
      const hasLocalToken = Boolean(this.findOwnerSessionForQuiz(quiz.id));
      const safeId = this.escapeHtml(quiz.id);
      const stats = quiz.stats || null;
      const statsParts = [];
      if (stats) {
        statsParts.push(`👥 Прошли: <strong class="text-amber-100">${stats.playsCount || 0}</strong>`);
        if (stats.avgScore !== null && stats.avgScore !== undefined) {
          statsParts.push(`📊 Средний: <strong class="text-amber-100">${stats.avgScore}/${stats.totalQuestions}</strong>`);
        }
        if (stats.avgRating !== null && stats.avgRating !== undefined) {
          statsParts.push(`⭐ <strong class="text-amber-200">${stats.avgRating}</strong>`);
        }
        if (stats.topPlayer?.name) {
          statsParts.push(`🥇 <strong class="text-amber-200">${this.escapeHtml(stats.topPlayer.name)}</strong> (${stats.topPlayer.score}/${stats.topPlayer.total})`);
        }
      }
      const statsStripHtml = statsParts.length > 0
        ? `<div class="cozy-surface-inset px-3.5 py-2 rounded-2xl text-[11px] sm:text-xs text-amber-100/75 flex flex-wrap items-center gap-x-3 gap-y-1">${statsParts.join('<span class="text-amber-200/30">•</span>')}</div>`
        : '';

      return `
        <article class="cozy-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2.5">
            <div class="min-w-0 space-y-1.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="cozy-badge px-2.5 py-0.5 rounded-full text-[11px] font-semibold">${this.escapeHtml(quiz.badge || '🍂 Осенний вечер')}</span>
                <span class="px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${tgBadgeClass}">${this.escapeHtml(tgLabel)}</span>
                <span class="px-2 py-0.5 rounded-full bg-white/[0.04] border border-amber-200/10 text-[11px] text-amber-100/65">${Array.isArray(quiz.questions) ? quiz.questions.length : 0} вопр.</span>
              </div>
              <h3 class="font-serif text-lg sm:text-xl font-bold text-amber-50 break-words">${this.escapeHtml(quiz.title)}</h3>
              <p class="text-xs sm:text-sm text-amber-100/65 line-clamp-2">${this.escapeHtml(quiz.description || '')}</p>
            </div>
          </div>
          ${statsStripHtml}

          <div class="flex flex-wrap items-center gap-2 pt-3 border-t border-amber-200/10">
            <button
              type="button"
              onclick="app.openEditOwnedQuiz('${safeId}')"
              class="cozy-btn min-h-[44px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold cursor-pointer"
            >
              ✏️ Редактировать
            </button>
            <button
              type="button"
              onclick="app.openGiftsInboxModal('${safeId}')"
              class="cozy-tap cozy-btn-soft min-h-[44px] px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-semibold text-amber-100 cursor-pointer"
            >
              🎁 Отзывы${giftCount > 0 ? ` (${giftCount})` : ''}
            </button>
            <button
              type="button"
              onclick="app.openLobby('${safeId}')"
              class="cozy-tap cozy-btn-soft min-h-[44px] px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-medium cursor-pointer"
            >
              🏆 Открыть
            </button>
            <button
              type="button"
              onclick="app.copyQuizLink('${safeId}')"
              class="cozy-tap cozy-btn-soft min-h-[44px] px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-medium cursor-pointer"
            >
              🔗 Ссылка
            </button>
            ${!hasTg ? `
              <button
                type="button"
                onclick="app.openTelegramLinkModal('${safeId}')"
                class="cozy-tap min-h-[44px] px-3.5 py-2 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                ✈️ Подключить Telegram
              </button>
            ` : ''}
            ${hasLocalToken ? `
              <button
                type="button"
                onclick="app.copyOwnerRecoveryLink('${safeId}')"
                title="Скопировать секретную ссылку владельца для доступа с другого устройства"
                class="cozy-tap cozy-btn-soft min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-medium text-amber-200/85 cursor-pointer"
              >
                🔑 Ссылка владельца
              </button>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');
  },

  async openGiftsInboxModal(quizId) {
    const modal = document.getElementById('gifts-inbox-modal');
    const listEl = document.getElementById('gifts-inbox-list');
    const titleEl = document.getElementById('gifts-inbox-quiz-title');
    const hintEl = document.getElementById('gifts-inbox-tg-hint');
    const connectBtn = document.getElementById('gifts-inbox-connect-tg-btn');
    if (!modal || !listEl) return;

    this.state.inboxQuizId = quizId;
    const quiz = this.state.myQuizzes?.find(q => q.id === quizId) || this.state.quizzes?.find(q => q.id === quizId);
    if (titleEl) titleEl.textContent = quiz?.title || 'Ваш интерактив';
    hintEl?.classList.add('hidden');
    listEl.innerHTML = '<div class="text-center py-8 text-sm text-amber-100/60">Загружаем отзывы и подарки...</div>';

    modal.classList.remove('hidden');
    this.syncBodyScrollLock();

    try {
      const initData = this.getTelegramInitDataForApi();
      const sess = this.findOwnerSessionForQuiz(quizId);
      const res = await fetch('/api/send-gift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'list_inbox',
          quizId,
          ...(initData ? { initData } : {}),
          ...(sess?.ownerToken ? { ownerToken: sess.ownerToken } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        listEl.innerHTML = `<div class="text-center py-8 text-sm text-rose-200">${this.escapeHtml(data?.error || 'Не удалось загрузить отзывы')}</div>`;
        return;
      }

      if (hintEl && !data.authorTelegramLinked) {
        hintEl.classList.remove('hidden');
        if (connectBtn) {
          connectBtn.onclick = () => {
            this.closeGiftsInboxModal();
            this.openTelegramLinkModal(quizId);
          };
        }
      }

      const gifts = Array.isArray(data.gifts) ? data.gifts : [];
      if (gifts.length === 0) {
        listEl.innerHTML = `
          <div class="cozy-surface-inset rounded-2xl p-6 text-center space-y-2">
            <div class="text-2xl">📭</div>
            <div class="text-sm font-semibold text-amber-100">Пока нет отзывов и подарков</div>
            <p class="text-xs text-amber-100/60">Когда игроки пройдут ваш квиз и отправят сообщение, оно появится здесь.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = gifts.map(item => {
        const dt = item.createdAt
          ? new Date(item.createdAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
          : '';
        return `
          <div class="cozy-surface-inset rounded-2xl p-4 space-y-2">
            <div class="flex items-center justify-between gap-2 text-xs">
              <strong class="text-amber-100 font-bold truncate">👤 ${this.escapeHtml(item.senderName || 'Гость')}</strong>
              <span class="text-amber-100/50 shrink-0">${this.escapeHtml(dt)}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="px-2 py-0.5 rounded-lg bg-amber-400/15 text-amber-200 font-semibold">${this.escapeHtml(item.rating || '5')} / 5 ⭐</span>
              <span class="px-2 py-0.5 rounded-lg bg-white/[0.05] text-amber-100/90">${this.escapeHtml(item.gift || '☕ Какао')}</span>
            </div>
            <div class="text-[11px] text-amber-100/60">Результат: ${this.escapeHtml(item.score || '-')}</div>
            <div class="text-xs sm:text-sm text-amber-50/95 bg-black/20 rounded-xl px-3 py-2.5 break-words leading-relaxed">
              ${this.escapeHtml(item.message || '')}
            </div>
          </div>
        `;
      }).join('');
    } catch {
      listEl.innerHTML = '<div class="text-center py-8 text-sm text-rose-200">Ошибка сети при загрузке отзывов</div>';
    }
  },

  closeGiftsInboxModal() {
    document.getElementById('gifts-inbox-modal')?.classList.add('hidden');
    this.state.inboxQuizId = null;
    this.syncBodyScrollLock();
  },

  openTelegramLinkModal(quizId) {
    const modal = document.getElementById('telegram-link-modal');
    if (!modal || !quizId) return;

    this.state.linkingQuizId = quizId;
    const quiz = this.state.myQuizzes?.find(q => q.id === quizId) || this.state.quizzes?.find(q => q.id === quizId);
    const nameEl = document.getElementById('telegram-link-quiz-name');
    if (nameEl) nameEl.textContent = quiz?.title ? `«${quiz.title}»` : '';

    document.getElementById('telegram-link-offer-step')?.classList.remove('hidden');
    document.getElementById('telegram-link-warning-step')?.classList.add('hidden');
    const statusBox = document.getElementById('telegram-link-status-box');
    if (statusBox) {
      statusBox.classList.add('hidden');
      statusBox.textContent = '';
    }
    const titleEl = document.getElementById('telegram-link-modal-title');
    if (titleEl) titleEl.textContent = 'Подключить Telegram к квизу?';

    modal.classList.remove('hidden');
    this.syncBodyScrollLock();
  },

  showTelegramLinkDeclineWarning() {
    document.getElementById('telegram-link-offer-step')?.classList.add('hidden');
    document.getElementById('telegram-link-warning-step')?.classList.remove('hidden');
    const titleEl = document.getElementById('telegram-link-modal-title');
    if (titleEl) titleEl.textContent = 'Уверены, что без Telegram?';
  },

  confirmSkipTelegramLink() {
    this.closeTelegramLinkModal();
    this.showToast('Хорошо! Подключить Telegram можно в любой момент во вкладке «Мои квизы»', 'ℹ️');
  },

  closeTelegramLinkModal() {
    document.getElementById('telegram-link-modal')?.classList.add('hidden');
    this.state.linkingQuizId = null;
    this.syncBodyScrollLock();
  },

  async startTelegramLinkFlow() {
    const quizId = this.state.linkingQuizId;
    if (!quizId) return;

    const sess = this.findOwnerSessionForQuiz(quizId);
    const initData = this.getTelegramInitDataForApi();
    const statusBox = document.getElementById('telegram-link-status-box');
    const btn = document.getElementById('telegram-link-connect-btn');

    document.getElementById('telegram-link-offer-step')?.classList.remove('hidden');
    document.getElementById('telegram-link-warning-step')?.classList.add('hidden');

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Создаём ссылку...';
    }

    try {
      const res = await fetch('/api/quizzes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_telegram_link',
          quizId,
          ...(sess?.ownerToken ? { ownerToken: sess.ownerToken } : {}),
          ...(initData ? { initData } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.deepLink) {
        this.showToast(data?.error || 'Не удалось создать ссылку для Telegram', '⚠️');
        return;
      }

      if (statusBox) {
        statusBox.textContent = '✈️ Открыли Telegram-бота! Нажмите «Запустить» (Start) в боте, а затем вернитесь на эту страницу — привязка обновится автоматически.';
        statusBox.classList.remove('hidden');
      }

      const opened = window.open(data.deepLink, '_blank', 'noopener,noreferrer');
      if (!opened) {
        window.location.href = data.deepLink;
      }
    } catch {
      this.showToast('Ошибка сети при создании ссылки Telegram', '⚠️');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✈️ Подключить Telegram';
      }
    }
  },

  async copyOwnerRecoveryLink(quizId = null) {
    const targetId = quizId || this.state.linkingQuizId || this.state.activeQuiz?.id;
    const sess = targetId ? this.findOwnerSessionForQuiz(targetId) : this.state.ownerSession;
    if (!sess?.code || !sess?.ownerToken) {
      this.showToast('Токен владельца не найден в этом браузере', '🔒');
      return;
    }

    const url = `${window.location.origin}/?owner=${encodeURIComponent(`${sess.code}:${sess.ownerToken}`)}`;
    try {
      await navigator.clipboard.writeText(url);
      this.showToast('Секретная ссылка владельца скопирована! Сохраните её в надёжном месте', '🔑');
    } catch {
      window.prompt('Сохраните секретную ссылку владельца:', url);
    }
  }
});

if (typeof MutationObserver !== 'undefined') {
  const lockObserver = new MutationObserver(() => window.app.syncBodyScrollLock());
  ['creator-modal', 'invite-modal', 'name-modal', 'gifts-inbox-modal', 'telegram-link-modal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) lockObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  window.app.syncBodyScrollLock();
}

if (typeof document !== 'undefined') {
  const ownerForm = document.getElementById('owner-quiz-form');
  if (ownerForm) {
    ownerForm.addEventListener('input', () => window.app.scheduleCreatorDraftSave?.());
    ownerForm.addEventListener('change', () => window.app.scheduleCreatorDraftSave?.());
  }
  window.addEventListener('pagehide', () => window.app.saveActiveCreatorDraft?.());
  window.addEventListener('beforeunload', () => window.app.saveActiveCreatorDraft?.());
}
