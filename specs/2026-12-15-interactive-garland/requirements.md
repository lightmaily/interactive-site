# Requirements — Phase 5: Interactive Garland Component in Quiz View

## Context

- **Roadmap Phase:** Phase 5 (`specs/roadmap.md`) — Track 2: Garland Progress Visualization & Results.
- **Branch:** `feat/phase-5-interactive-garland` (branched from `main`).
- **Prerequisite:** Phase 4 (`js/garland-model.js` + `tests/garland.test.js`) introduced the pure `GarlandModel` state machine (`createGarlandState`, `applyGarlandAnswer`, `getGarlandBulbs`, `getGarlandProgress`, `BULB_STATES`).
- **Goal:** Replace the mountain/road SVG (`#journey-map-svg` and `#map-traveler`) in `view-quiz` with a responsive, cozy festive garland UI driven by `window.GarlandModel`.

---

## Target Files (Scope)

Strictly limited to Phase 5's target files:
1. `index.html`
2. `style.css`
3. `js/app-map.js`
4. `js/app-game.js`

*(Do not modify `js/app-core.js`, `js/garland-model.js`, `api/*`, or `admin.*` in this phase.)*

---

## Functional & UX Decisions

### 1. Placement & Above-the-Fold Layout (`view-quiz`)
- Place the garland as a compact card/strip **above** the question card in `#view-quiz` so the garland progress, question text, and answer options fit comfortably above the fold on mobile (`360px`–`390px`).
- Keep the `Выйти на главную` action accessible inside the garland card header alongside the garland title/counter.
- Remove the old mountain/road `#journey-map-svg`, `#map-traveler`, and «🗺️ Карта пути» block from `#view-quiz`.

### 2. Garland Mechanics (Driven by `window.GarlandModel`)
- Load `/js/garland-model.js` in `index.html` before `/js/app-map.js` and `/js/app-game.js`.
- Initialize `this.state.garlandState = window.GarlandModel.createGarlandState(quiz.questions.length)` when starting a quiz (`startQuiz()`).
- On every answer in `handleAnswer()`:
  - Advance state via `window.GarlandModel.applyGarlandAnswer(this.state.garlandState, isCorrect)`.
  - **Correct answer (`isCorrect === true`):** Lights the next bulb (`lit`) and advances the `current` glow to the subsequent bulb (if not complete).
  - **Wrong answer (`isCorrect === false`):** Does **not** advance `litCount` or the `current` bulb index; triggers a subtle flicker/shake animation on the `current` bulb while the quiz advances to the next question.
- Increase the wrong-answer transition delay in `handleAnswer()` from `450ms` to `~600ms` (keeping `800ms` for correct answers) so the current bulb's flicker/shake feedback is clearly visible before the next question renders.

### 3. Visual Style & Responsive Multi-Row Layout (`3`–`30` Bulbs)
- Render `N` bulbs (`N = quiz.questions.length`, clamped `3..30` via `GarlandModel`) arranged on one or more festive curved wire (catenary) rows:
  - **Mobile (`< 640px`):** `6`–`10` bulbs per row so every bulb stays legible and well-proportioned with zero horizontal overflow at `360px` and `390px`.
  - **Desktop (`>= 640px`):** `10`–`15` bulbs per row (balanced rows so e.g. 10 bulbs fit on 1 row, 15–20 on 2 rows, 21–30 on 2–3 rows).
- **Bulb Visual States:**
  - `lit`: Cozy warm amber/gold or warm multi-color festive glow (soft radial halo + bright filament/core).
  - `current`: Soft pulsing warm-white/amber aura indicating the next bulb to light up.
  - `unlit`: Dim translucent dark-glass bulb with subtle socket and highlight.
  - **Mistake feedback:** Subtle flicker/shake class applied to the `current` bulb (or last active bulb on the final question if wrong) on `lastOutcome === 'wrong'`.
- **Russian UI Copy:**
  - Header/title: cozy garland heading (e.g., `✨ Праздничная гирлянда`).
  - Status counter: `Зажжено: X из N` (dynamically updated from `garlandState.litCount` and `garlandState.totalBulbs`).
- **Accessibility & Motion:**
  - Respect `@media (prefers-reduced-motion: reduce)` by disabling continuous pulse/twinkle, newly-lit pop, and mistake flicker/shake animations while preserving clear visual state contrast (`lit` vs. `current` vs. `unlit`).
  - Provide accessible labels (`aria-label` / `role="img"` or `aria-live="polite"` counter) describing lit progress.

### 4. Temporary Compatibility with Phase 6 (`view-results`)
- Keep `this.state.routeHistory`, `getRouteStats()`, `getMapWaypoints()`, and `downloadRouteMap()` intact in Phase 5 so Phase 6 can cleanly replace the results summary and PNG card export.
- Because `#journey-map-svg` is removed from `view-quiz`, update `renderFinalMapPreview()` in `js/app-map.js` so `#final-map-preview` renders a clean **static garland preview** (reflecting the completed `garlandState`) instead of attempting to clone a missing `#journey-map-svg`.
- Keep `app.renderJourneyMap()` as a thin alias delegating to `app.renderGarland()` so `js/app-core.js`'s `resize` listener continues working without touching `js/app-core.js`.

---

## Out of Scope (Deferred to Later Phases)

- Replacing `view-results` copy («Жёлтый путь / Синий путь»), `getRouteStats()`, or `downloadRouteMap()` PNG export (Phase 6).
- Telegram WebApp `HapticFeedback`, `BackButton`, or safe-area changes (Phase 7+).
- Refactoring unrelated files (`js/app-core.js`, `js/app-creator.js`, `admin.*`, `api/*`).

---

## Guardrails (from `AGENTS.md`)

- Preserve all Redis keys, `/quiz/:id` deep links, `/admin.html`, invite-code ownership, and leaderboard rerun logic.
- Zero-build frontend (vanilla HTML/CSS/JS + Tailwind CDN); zero new dependencies.
- Keep all user-facing UI copy Russian-first.
- Escape any dynamic strings inserted into HTML.
