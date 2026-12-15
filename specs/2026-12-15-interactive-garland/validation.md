# Validation & Merge Checklist — Phase 5: Interactive Garland Component in Quiz View

## 1. Automated Verification

Run the repository verification script from the project root:

```bash
npm run verify
```

Expected results:
- `npm run check` (`node --check` on `api/*.js`, `js/*.js`, `admin.js`) exits `0` with no syntax errors.
- `npm test` (`node --test` covering `tests/leaderboard.test.js` and `tests/garland.test.js`) exits `0` with all tests passing.

---

## 2. Manual Functional & Responsive Verification

Start a local preview (e.g. `npx vercel dev` or a local static server) and test with quizzes of varying lengths (e.g. **5**, **10**, and **20–30** questions):

### Gameplay & Garland State Behavior
- [ ] Starting a quiz displays `Зажжено: 0 из N` with bulb #1 in the `current` pulsing state and bulbs `#2..N` `unlit`.
- [ ] Answering **correctly** lights the current bulb (`lit`), increments `Зажжено: X из N`, and advances the `current` glow to the next bulb.
- [ ] Answering **incorrectly** keeps `litCount` unchanged, keeps the `current` bulb at the same position, plays a clearly visible subtle flicker/shake (`~600ms` window), and still advances to the next question.
- [ ] Consecutive wrong answers each trigger the flicker/shake on the same `current` bulb.
- [ ] Example check (10 questions: 7 correct, 3 wrong): ends with `7` lit bulbs and `3` unlit bulbs.
- [ ] `Выйти на главную` in the garland header cleanly exits the quiz back to the home screen.

### Responsive & Above-the-Fold Layout
- [ ] **360px viewport (narrow mobile):** Garland card sits above the question card; garland, question text, and answer options are comfortably visible above the fold; `6`–`10` bulbs per row wrap cleanly on curved wires with **zero horizontal overflow** (`document.documentElement.scrollWidth <= window.innerWidth`).
- [ ] **390px viewport (standard mobile):** Clean proportions, legible counter and bulbs, no clipping or awkward wrapping.
- [ ] **Desktop viewport (≥1024px):** Balanced `10`–`15` bulbs per row, smooth glow, no layout shift on resize.

### Accessibility & Reduced Motion
- [ ] With `prefers-reduced-motion: reduce` enabled in browser DevTools, continuous pulsing, ignite-pop, and mistake flicker/shake animations are disabled while `lit`, `current`, and `unlit` states remain clearly distinguishable.

### Regression & Phase 6 Compatibility
- [ ] Completing a quiz transitions cleanly to `view-results`.
- [ ] `#final-map-preview` renders a clean static garland preview (no broken/empty SVG container, no console errors).
- [ ] Existing `downloadRouteMap()` PNG export, leaderboard submission/reruns, `/quiz/:id` deep links, and `/admin.html` continue working with zero console errors.

---

## 3. Pre-Merge Checklist (`feat/phase-5-interactive-garland` → `main`)

- [ ] `git status` / `git diff --stat` confirms only Phase 5 target files (`index.html`, `style.css`, `js/app-map.js`, `js/app-game.js`) plus `specs/roadmap.md` and `specs/2026-12-15-interactive-garland/*` were changed.
- [ ] Phase 5 is marked `[x]` in `specs/roadmap.md`.
- [ ] `npm run verify` passes on the final commit.
- [ ] Branch is merged cleanly into `main` (or PR approved and merged).
