# Implementation Plan — Phase 2: Mobile Touch Targets & Creator Modal Ergonomics

Execute the following numbered task groups in order on branch `feat/phase-2-mobile-creator-ergonomics`.

---

## 1. Remove Dead Legacy Admin Code (`index.html`, `js/app-creator.js`)
- Remove the unused `#admin-modal` block from `index.html`.
- In `js/app-creator.js`, remove the orphaned legacy admin helpers (`publishQuizToGlobal()`, `grantAdminAccess()`, `unlockAdmin()`, `renderAdminQuestionInputs()`, `handleCreateQuiz()`) and simplify `removeQuestionAt()`, `setQuestionOptionCount()`, and `removeQuestionOptionAt()` to remove dead `'admin-questions-list'` / `renderAdminQuestionInputs` branches.
- Verify no remaining references to `#admin-modal`, `unlockAdmin`, `grantAdminAccess`, `handleCreateQuiz`, `publishQuizToGlobal`, or `renderAdminQuestionInputs` exist in the touched files, while keeping `/admin.html` and the 5-tap 🍂 logo button (`app.handleLogoSecretTap()`) untouched.

## 2. Mobile Full-Height Creator Sheet & Modal Scroll Lock (`index.html`, `style.css`, `js/app-creator.js`)
- Add a modal body-scroll-lock class (e.g. `body.modal-open`) and mobile sheet/touch-scroll rules in `style.css` (using `overflow: hidden`, `overscroll-behavior: contain`, `-webkit-overflow-scrolling: touch`, and safe-area bottom padding).
- Refactor `#creator-modal` in `index.html` into a mobile full-height sheet (`h-[100dvh] sm:h-auto sm:max-h-[90vh]` flex column) with:
  - Sticky/fixed header containing the mode badge, modal title, and a `≥44px` Close button.
  - Dedicated scrollable form body (`flex-1 overflow-y-auto overscroll-contain touch-pan-y`) for quiz metadata and `#owner-questions-list`.
  - Sticky footer containing `≥44px` Cancel and Save/Publish buttons with safe-area bottom padding.
- Add a small helper in `js/app-creator.js` (e.g. `syncBodyScrollLock()`) called when opening/closing `#creator-modal` and `#invite-modal` (and ensure closing `#name-modal` via inline cancel also unlocks scroll cleanly, or lock/unlock via shared check) so background scroll bleed is prevented without touching `js/app-core.js`.
- Update `_preserveQuestionsScroll()` in `js/app-creator.js` so scroll position is preserved on the scrollable sheet body when adding/removing questions or options.

## 3. Mobile `≥44px` Touch Targets & `16px` Inputs (`index.html`, `js/app-creator.js`)
- Update inputs, selects, and textareas to `text-base sm:text-sm` (`16px` on mobile to prevent iOS Safari auto-zoom) and `min-h-[44px]` across:
  - `#creator-modal` (title, badge, author, question count preset/input, description, question text, option text).
  - `#invite-modal` and `#name-modal` (inputs + `≥44px` close/cancel/submit buttons).
  - `#home-search-input` and reset button in `#view-home`, plus primary action buttons in `#view-home` / `#view-lobby` (back, edit owned quiz, share Telegram, copy link, play mode buttons, start quiz, home).
- Upgrade `buildQuestionCardHtml()`, `selectQuestionCorrect()`, and `renderOwnerQuestionInputs()` in `js/app-creator.js`:
  - Make correct-answer toggle (`✓ A` / `A`), remove option (`×`), remove question (`🗑️`), `+ Добавить вариант`, and `+ Добавить ещё вопрос` at least `44px` tall/wide on mobile.
  - Eliminate tiny `24×24px` option-count chips on mobile (hide the compact 2–6 chip bar on `< 640px` where `+ Добавить вариант` and `≥44px` `×` remove buttons handle option count cleanly, or use a `≥44px` stepper; keep comfortable sizing on desktop).

## 4. Run Verification & Update Roadmap
- Run `npm run verify` (`npm run check && npm test`) and confirm exit code `0`.
- Verify `git diff` is strictly scoped to `index.html`, `style.css`, `js/app-creator.js`, `specs/roadmap.md`, and `specs/2026-12-15-mobile-creator-ergonomics/*`.
- Perform manual mobile (360px–390px) and desktop checks per `validation.md`.
- Mark Phase 2 as `[x]` in `specs/roadmap.md` on `feat/phase-2-mobile-creator-ergonomics`.
