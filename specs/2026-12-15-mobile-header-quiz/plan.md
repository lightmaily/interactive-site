# Implementation Plan — Phase 3: Compact Mobile Header/Nav & Above-the-Fold Quiz Layout

Execute the following numbered task groups in order on branch `feat/phase-3-mobile-header-quiz`.

---

## 1. Compact Mobile `<nav>` & `<header>` Markup (`index.html`)
- Update `<nav>` so the three social links (`@im_iakovan` Telegram, `@im_iakovan` Instagram, `t.me/iakov_ann`) render as compact icon-only pills below `sm:` (`hidden sm:inline` on text labels, retaining `aria-label` and `title`) and show full labels from `sm:` up.
- Tighten `<nav>`, `<header>`, and `#main-wrapper` mobile padding, gaps, and bottom margins so primary nav buttons (`Главная`, `Интерактивы`, `#nav-invite-action-btn`), the 5-tap 🍂 logo (`app.handleLogoSecretTap()`), title, and player badge do not crowd or awkwardly wrap on `360px–390px` viewports.
- Hide the `<header>` subtitle on mobile (`hidden sm:block`) to reclaim vertical space while keeping desktop unchanged.
- Leave unrelated inline `<style>` rules in `index.html` untouched.

## 2. Responsive Chrome & Active-Quiz Styling (`style.css`)
- Add minimal, scoped CSS rules for compact mobile top chrome and the active-quiz state (e.g. `body.quiz-active` on `< 640px`) so `<nav>` and `<header>` slim down further during an active quiz without affecting desktop or causing horizontal overflow.
- Keep all existing modal, particle, and `prefers-reduced-motion` rules intact.

## 3. Above-the-Fold `#view-quiz` & Option Button Hierarchy (`index.html`, `js/app-game.js`)
- Tighten mobile padding and vertical spacing inside `#view-quiz` (question card, progress header, `#question-text`, `#options-container`, and inter-card gaps) while preserving the existing section order: Question + Options → «Карта пути» → «Лидеры в реальном времени».
- In `js/app-game.js`:
  - Extract shared option-button base classes/constants used by both `renderQuestion()` and `handleAnswer()` so default, correct, and wrong states keep consistent `≥44px` touch targets (`min-h-[44px]`), comfortable mobile padding, and clear letter-badge visual hierarchy without shifting layout on click.
  - Add a small helper (e.g. `setQuizActiveChrome(isActive)`) to toggle `body.quiz-active` cleanly when entering `#view-quiz` (`startQuiz()`) and clear it when leaving (`showHome()`, `openLobby()`, `finishQuiz()`).

## 4. Verification & Roadmap Update
- Run `npm test` and `node --check js/app-game.js` (plus `npm run verify`) and confirm exit code `0`.
- Verify `git diff` is strictly scoped to `index.html`, `style.css`, `js/app-game.js`, `specs/roadmap.md`, and `specs/2026-12-15-mobile-header-quiz/*`.
- Perform manual viewport checks at `360×800`, `390×844`, and `1280×800` per [`validation.md`](validation.md).
- Mark Phase 3 as `[x]` in `specs/roadmap.md` on `feat/phase-3-mobile-header-quiz`.
