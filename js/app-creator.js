Object.assign(window.app, {
  loadOwnerSession() {
    try {
      const raw = localStorage.getItem('cozy_owner_session');
      this.state.ownerSession = raw ? JSON.parse(raw) : null;
    } catch {
      this.state.ownerSession = null;
    }
    this.updateInviteNavButton();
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
    const sess = this.state.ownerSession;
    if (!sess?.code || !sess?.ownerToken) {
      this.updateInviteNavButton();
      return;
    }

    try {
      const initData = this.getTelegramInitDataForApi();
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
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));

      if (data.valid !== true) {
        this.saveOwnerSession(null);
        this.closeCreatorModal();
        document.getElementById('lobby-edit-owner-btn')?.classList.add('hidden');
        const reasonMsg = data.reason === 'telegram_required' || data.reason === 'telegram_user_mismatch'
          ? 'Доступ по этому промокоду привязан к аккаунту Telegram'
          : 'Ваш промокод был отозван администратором';
        this.showToast(reasonMsg, '🔒');
        return;
      }

      if ((data.ownedQuizId || null) !== (sess.ownedQuizId || null)) {
        this.saveOwnerSession({
          ...sess,
          ownedQuizId: data.ownedQuizId || null,
          maxUses: data.maxUses ?? sess.maxUses ?? 1,
          usedCount: data.usedCount ?? sess.usedCount ?? 1,
          remainingUses: data.remainingUses ?? sess.remainingUses ?? 0,
          boundTelegramId: data.boundTelegramId ?? sess.boundTelegramId ?? null
        });
      }
    } catch {}
  },

  saveOwnerSession(session) {
    this.state.ownerSession = session;
    if (session) localStorage.setItem('cozy_owner_session', JSON.stringify(session));
    else localStorage.removeItem('cozy_owner_session');
    this.updateInviteNavButton();
  },

  updateInviteNavButton() {
    const btn = document.getElementById('nav-invite-action-btn');
    if (!btn) return;
    const sess = this.state.ownerSession;
    if (sess?.ownerToken) {
      btn.innerHTML = sess.ownedQuizId
        ? '<span class="sm:hidden">✏️ Мой квиз</span><span class="hidden sm:inline">✏️ Мой интерактив</span>'
        : '<span class="sm:hidden">✨ Свой квиз</span><span class="hidden sm:inline">✨ Создать свой квиз</span>';
    } else {
      btn.innerHTML = '<span class="sm:hidden">🎟️ Код</span><span class="hidden sm:inline">🎟️ Ввести код</span>';
    }
  },

  handleInviteNavClick() {
    const sess = this.state.ownerSession;
    if (sess?.ownerToken) {
      if (sess.ownedQuizId) {
        const ownedQuiz = this.state.quizzes.find(q => q.id === sess.ownedQuizId);
        if (ownedQuiz) {
          this.openLobby(ownedQuiz.id);
          this.openEditOwnedQuiz();
          return;
        }
      } else {
        this.openCreateOwnedQuiz();
        return;
      }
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
    const modalIds = ['creator-modal', 'invite-modal', 'name-modal'];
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

      if (ownedQuizId) {
        await this.fetchGlobalQuizzes();
        const existingQuiz = this.state.quizzes.find(q => q.id === ownedQuizId);
        if (existingQuiz) {
          this.showToast('Сессия владельца восстановлена! Открываем ваш интерактив', '✏️');
          this.openLobby(existingQuiz.id);
          this.openEditOwnedQuiz();
          return;
        }
      }

      const usageInfo = data.maxUses > 1
        ? ` (активация ${data.usedCount} из ${data.maxUses})`
        : '';
      this.showToast(`Промокод принят${usageInfo}! Теперь можно создать свой интерактив`, '🎟️');
      this.openCreateOwnedQuiz();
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

      draft.push({ q: qEl.value, options: safeOptions, correct });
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
      questions.push({
        q: document.getElementById(`${idPrefix}-text-${i}`).value.trim(),
        options,
        correct: parseInt(document.getElementById(`${idPrefix}-correct-${i}`).value, 10) || 0
      });
    }
    return questions;
  },

  openCreateOwnedQuiz() {
    const sess = this.state.ownerSession;
    if (!sess?.ownerToken) return this.openInviteModal();
    if (sess.ownedQuizId) {
      this.showToast('Лимит кода: 1 интерактив. Вы можете редактировать уже созданный!', 'ℹ️');
      return this.openEditOwnedQuiz();
    }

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
    document.getElementById('creator-modal').classList.remove('hidden');
    const sheetBody = document.getElementById('creator-modal-body');
    if (sheetBody) sheetBody.scrollTop = 0;
    this.syncBodyScrollLock();
  },

  openEditOwnedQuiz() {
    const sess = this.state.ownerSession;
    const quiz = this.state.activeQuiz || (sess && this.state.quizzes.find(q => q.id === sess.ownedQuizId));
    if (!sess?.ownerToken || !quiz || sess.ownedQuizId !== quiz.id) {
      this.showToast('Редактировать интерактив может только его владелец', '🔒');
      return;
    }

    this.state.editingQuizId = quiz.id;
    this.clearOwnerBuilderUndo();
    const inferredOpts = window.QuizBuilderModel
      ? window.QuizBuilderModel.inferCommonOptionCount(quiz.questions || [], 4)
      : 4;
    this.state.builderDefaultOptionCount = inferredOpts || 4;
    document.getElementById('creator-mode-badge').textContent = `✏️ Владелец (${sess.code})`;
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
    document.getElementById('creator-modal').classList.remove('hidden');
    const sheetBody = document.getElementById('creator-modal-body');
    if (sheetBody) sheetBody.scrollTop = 0;
    this.syncBodyScrollLock();
  },

  closeCreatorModal() {
    document.getElementById('creator-modal')?.classList.add('hidden');
    this.state.editingQuizId = null;
    this.syncBodyScrollLock();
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
    const sess = this.state.ownerSession;
    if (!sess?.ownerToken) {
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
    const isEditing = Boolean(this.state.editingQuizId);

    try {
      const initData = this.getTelegramInitDataForApi();
      const res = await fetch('/api/quizzes', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEditing
            ? { ownerToken: sess.ownerToken, ...(initData ? { initData } : {}), quiz: { id: this.state.editingQuizId, ...quizPayload } }
            : { inviteCode: sess.code, ownerToken: sess.ownerToken, ...(initData ? { initData } : {}), quiz: quizPayload }
        )
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.quiz) {
        if (res.status === 401 || res.status === 403) {
          this.saveOwnerSession(null);
          this.closeCreatorModal();
          document.getElementById('lobby-edit-owner-btn')?.classList.add('hidden');
        }
        this.showToast(data.error || 'Не удалось сохранить интерактив', '⚠️');
        return;
      }

      if (Array.isArray(data.quizzes)) {
        this.state.quizzes = data.quizzes;
        this.saveQuizzes();
      }
      if (!isEditing) {
        this.saveOwnerSession({ ...sess, ownedQuizId: data.quiz.id });
      }

      this.closeCreatorModal();
      this.openLobby(data.quiz.id);
      this.showToast(
        isEditing ? 'Изменения в вашем интерактиве сохранены!' : 'Ваш интерактив создан! Теперь можно редактировать только его',
        '🎄'
      );
    } catch {
      this.showToast('Ошибка сети при сохранении', '⚠️');
    } finally {
      saveBtn.disabled = false;
    }
  }
});

if (typeof MutationObserver !== 'undefined') {
  const lockObserver = new MutationObserver(() => window.app.syncBodyScrollLock());
  ['creator-modal', 'invite-modal', 'name-modal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) lockObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  window.app.syncBodyScrollLock();
}
