# Requirements — Phase 2: Mobile Touch Targets & Creator Modal Ergonomics

- **Phase Reference:** Phase 2 in [`../roadmap.md`](../roadmap.md)
- **Constitution:** [`../../AGENTS.md`](../../AGENTS.md), [`../mission.md`](../mission.md), [`../tech-stack.md`](../tech-stack.md)
- **Branch:** `feat/phase-2-mobile-creator-ergonomics` (`origin`: `https://github.com/lightmaily/interactive-site`)
- **Target Files:** `index.html`, `style.css`, `js/app-creator.js`

---

## Goal

Make `#creator-modal` and core interactive controls comfortable and reliable on mobile phones (360px–390px+ viewports): `≥44px` tap targets, `16px` mobile input font size to prevent iOS auto-zoom, a mobile full-height sheet layout with sticky header/footer and body scroll lock for modals, and clean option editing — while removing orphaned legacy `#admin-modal` code from the touched files.

---

## Scope & Decisions

### 1. Touch Targets & Input Readability (`index.html`, `style.css`, `js/app-creator.js`)
- Apply `≥44px` tap targets (`min-h-[44px]` / `min-w-[44px]`) and `16px` mobile font size (`text-base sm:text-sm`) on inputs/selects/textareas across:
  - `#creator-modal` (all metadata inputs, question/option inputs, close button, footer actions, correct-answer toggle, delete question, remove option, add option, add question).
  - `#invite-modal` and `#name-modal` (inputs, close button, cancel/submit buttons).
  - Home search/filter input and reset button (`#home-search-input`, reset button) and primary action buttons in `#view-home` / `#view-lobby` (e.g., Start Quiz, Back, Share, Copy Link, Edit Owned Quiz, Play Mode cards).
- Leave the top `<nav>` / `<header>` layout untouched in Phase 2 (reserved for Phase 3).

### 2. Creator Modal Mobile Sheet & Scroll Lock (`index.html`, `style.css`, `js/app-creator.js`)
- On mobile (`< 640px`), `#creator-modal` renders as a full-height sheet (`h-[100dvh]` / flex column) with:
  - Sticky/fixed header (mode badge, title, `≥44px` Close button).
  - Smoothly scrollable body (`overflow-y-auto`, `overscroll-contain`, `-webkit-overflow-scrolling: touch`).
  - Sticky footer with `≥44px` Cancel and Save/Publish buttons (respecting `env(safe-area-inset-bottom)`), always reachable without scrolling past 10–30 questions.
- Lock background page scrolling (`overflow: hidden` on `body`, e.g. via a CSS class toggled on open/close) whenever `#creator-modal`, `#invite-modal`, or `#name-modal` is open so iOS/Android touch scrolling never bleeds into the page behind the modal.

### 3. Question & Option Editing Ergonomics (`js/app-creator.js`)
- Replace tiny `24×24px` (`w-6 h-6`) option-count chips (`2–6`) on mobile:
  - Hide or replace the cramped 5-chip bar on mobile with a clean, comfortable control (e.g., relying on the full-width `≥44px` `+ Добавить вариант` button and `≥44px` `×` option-remove buttons on mobile, or a compact `min-h-[44px]` stepper) so there are no tiny tap targets or awkward wrapping on 360px screens.
  - Keep desktop option-count chips accessible on `sm:` screens with comfortable spacing if retained.
- Ensure per-question controls meet `≥44px` on mobile:
  - Correct-answer pick button (`✓ A` / `A`): `min-w-[44px] min-h-[44px]`.
  - Remove option button (`×`): `min-w-[44px] min-h-[44px]`.
  - Remove question button (`🗑️`): `min-w-[44px] min-h-[44px]`.
  - `+ Добавить вариант` and `+ Добавить ещё вопрос` buttons: `min-h-[44px]`.
- Keep all Russian-first labels, toasts, and validation messages intact.

### 4. Dead Legacy Admin Code Cleanup (`index.html`, `js/app-creator.js`)
- Remove `#admin-modal` markup from `index.html`.
- Remove orphaned legacy admin helpers from `js/app-creator.js`:
  - `publishQuizToGlobal()`
  - `grantAdminAccess()`
  - `unlockAdmin()`
  - `renderAdminQuestionInputs()`
  - `handleCreateQuiz()`
  - Dead `'admin-questions-list'` / `renderAdminQuestionInputs` branches in `removeQuestionAt()`, `setQuestionOptionCount()`, and `removeQuestionOptionAt()`.
- Preserve `/admin.html`, `#admin` hash handling, and the 5-tap 🍂 logo entry (`app.handleLogoSecretTap()` in `js/app-core.js`) completely intact.

### 5. Constraints & Out of Scope
- Zero-build frontend (vanilla HTML/CSS/JS + Tailwind CDN) and zero new dependencies.
- Do not modify `api/` files, Redis keys, routes, or unrelated files (`js/app-core.js`, `js/app-game.js`, `js/app-map.js`, `admin.html`, `admin.js`).
- Header/nav compaction and above-the-fold quiz view layout belong to Phase 3.
