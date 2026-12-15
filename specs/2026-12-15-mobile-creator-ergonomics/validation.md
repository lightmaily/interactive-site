# Validation — Phase 2: Mobile Touch Targets & Creator Modal Ergonomics

## Automated Verification Commands

1. **Combined Syntax & Unit Verification:**
   ```bash
   npm run verify
   ```
   - Exits `0`:
     - `npm run check` validates `api/*.js`, `js/*.js` (including `js/app-creator.js`), and `admin.js` with `node --check`.
     - `npm test` passes all tests in `tests/leaderboard.test.js` with no skipped assertions and no `/tmp/cozy-interactive-store` leftovers.

---

## Manual Mobile & Desktop Checklist

Test on a 360px–390px mobile viewport (browser DevTools emulation and/or Vercel preview on a phone) and on desktop:

### Creator Modal Ergonomics (`#creator-modal`)
- [ ] Opens as a full-height sheet on mobile with header (Close) and footer (Cancel / Save) always visible while scrolling through 10–30 questions.
- [ ] Smooth touch scrolling inside the modal with **no background page scroll bleed** while open; normal page scrolling resumes after closing.
- [ ] Adding/removing questions or options preserves scroll position smoothly without jumping to the top.
- [ ] All inputs, selects, and textareas use `16px` (`text-base`) on mobile (no iOS Safari auto-zoom on focus).
- [ ] All interactive controls inside question cards (correct-answer toggle `✓ A`, remove option `×`, remove question `🗑️`, `+ Добавить вариант`, `+ Добавить ещё вопрос`, header Close, footer Cancel/Save) have `≥44px` tap targets and no awkward wrapping or horizontal overflow on 360px screens.
- [ ] Creating and editing an invite-owned quiz still saves and reopens cleanly (`1 code = 1 quiz` flow intact).

### Other Modals & Primary Controls
- [ ] `#invite-modal` and `#name-modal` inputs are `16px` on mobile, close/cancel/submit buttons are `≥44px`, and background scroll is locked while open.
- [ ] Home search input, reset button, and lobby primary actions (Back, Edit Owned Quiz, Share Telegram, Copy Link, Play Mode cards, Start Quiz) have comfortable `≥44px` tap targets on mobile with no horizontal overflow.
- [ ] Desktop layout remains clean and proportional.

### Dead Code & Preserved Flows
- [ ] `#admin-modal` and unused `unlockAdmin()` / `grantAdminAccess()` / `handleCreateQuiz()` / `publishQuizToGlobal()` / `renderAdminQuestionInputs()` are removed with zero console errors.
- [ ] 5-tap 🍂 logo entry and direct `/admin.html` navigation still work identically.
- [ ] `/quiz/:id` deep links and leaderboard flow remain untouched.

---

## Merge Checklist (`feat/phase-2-mobile-creator-ergonomics`)

- [ ] `npm run verify` passes with exit code `0`.
- [ ] Manual mobile (360px–390px) and desktop checks pass.
- [ ] `git status` / `git diff` is strictly scoped to `index.html`, `style.css`, `js/app-creator.js`, `specs/roadmap.md`, and `specs/2026-12-15-mobile-creator-ergonomics/*`.
- [ ] Zero modifications to `api/` production code and zero new npm dependencies.
- [ ] Phase 2 is marked `[x]` in `specs/roadmap.md` on the same branch before merging to `main`.
