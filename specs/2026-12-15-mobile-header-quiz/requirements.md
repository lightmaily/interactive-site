# Requirements — Phase 3: Compact Mobile Header/Nav & Above-the-Fold Quiz Layout

- **Phase Reference:** Phase 3 in [`../roadmap.md`](../roadmap.md)
- **Constitution:** [`../../AGENTS.md`](../../AGENTS.md), [`../mission.md`](../mission.md), [`../tech-stack.md`](../tech-stack.md)
- **Branch:** `feat/phase-3-mobile-header-quiz`
- **Target Files:** `index.html`, `style.css`, `js/app-game.js`

---

## Goal

Streamline the top `<nav>` and `<header>` on narrow viewports (`360px–390px`) and tighten `#view-quiz` spacing and option-button hierarchy so the progress bar, question text, and answer options fit comfortably above the fold on mobile without horizontal overflow.

---

## Scope & Decisions

### 1. Compact Mobile `<nav>` & Icon-Only Social Links (`index.html`, `style.css`)
- Below `640px` (`< sm:`), collapse the three social links (`@im_iakovan` Telegram, `@im_iakovan` Instagram, `t.me/iakov_ann`) into compact icon-only pills while keeping accessible `aria-label` and `title` attributes; display full labels from `sm:` up.
- Keep primary navigation buttons (`Главная`, `Интерактивы`, `🎟️ Ввести код` / `#nav-invite-action-btn`) cleanly aligned without crowding or awkward multi-row wrapping on `360px–390px` viewports.

### 2. Compact `<header>` & Slimmer Chrome While Quiz Is Active (`index.html`, `style.css`, `js/app-game.js`)
- Make `<nav>` and `<header>` more compact everywhere on mobile:
  - Tighter vertical padding/margins on `#main-wrapper`, `<nav>`, and `<header>`.
  - Hide the header subtitle (`Осенне-зимние квизы, маршруты и таблица лидеров`) on narrow screens (`< sm:`) while keeping the 5-tap 🍂 logo (`app.handleLogoSecretTap()`), title (`Уютные интерактивы`), and player badge (`Игрок: <name> ✏️`) clearly accessible.
- While `#view-quiz` is active, apply a compact active-quiz state (e.g., a class toggled on `document.body` from `js/app-game.js`) that slims top chrome further on mobile so the question and all answer options fit comfortably above the fold.
- Leaving `#view-quiz` (returning to Home, Lobby, or advancing to Results) must reliably clear the compact active-quiz state.

### 3. Above-the-Fold `#view-quiz` Layout & Option Button Ergonomics (`index.html`, `style.css`, `js/app-game.js`)
- Keep the existing vertical section order in `#view-quiz`:
  1. Question + Options card
  2. «Карта пути» card (replaced by the garland in Phase 5)
  3. «Лидеры в реальном времени» card
- Tighten `#view-quiz` spacing, card padding, and question typography on mobile so the progress row (`#quiz-progress-text`, `#quiz-timer-live`, `#quiz-score-live`), `#question-text`, and `#options-container` sit comfortably above the fold on `360×800` and `390×844` viewports.
- Extract shared option-button classes in `js/app-game.js` for `renderQuestion()` and `handleAnswer()` so default, correct, and wrong states share consistent `≥44px` touch targets, comfortable mobile padding, clear letter-badge visual hierarchy, and no layout jump on answer selection.

### 4. Constraints & Out of Scope
- Leave unrelated inline `<style>` rules in `index.html` untouched; scope all edits strictly to nav, header, and quiz layout.
- Stay zero-build on the frontend (vanilla HTML/CSS/JS + Tailwind CDN) and zero new dependencies.
- Keep all user-facing UI copy Russian-first.
- Do not modify `api/` files, Redis keys, routes, `/admin.html`, `js/app-core.js`, `js/app-map.js`, or `js/app-creator.js`.
