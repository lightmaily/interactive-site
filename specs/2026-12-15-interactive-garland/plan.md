# Implementation Plan — Phase 5: Interactive Garland Component in Quiz View

Each task group is ordered for clean, incremental implementation across `index.html`, `style.css`, `js/app-map.js`, and `js/app-game.js`.

---

## 1. Wire `garland-model.js` & Update `view-quiz` Markup (`index.html`)

1.1. Add `<script src="/js/garland-model.js"></script>` before `/js/app-map.js` at the bottom of `index.html`.
1.2. Remove the old «🗺️ Карта пути» card (including `#journey-map-svg` and `#map-traveler`) from `#view-quiz`.
1.3. Add a compact **Garland Card** at the top of `#view-quiz` (above the question card) containing:
- Compact header row: garland title (`✨ Гирлянда` / `✨ Праздничная гирлянда`), live Russian counter (`#garland-counter`, e.g. `Зажжено: 0 из 10`), and the `Выйти на главную` button (`onclick="app.showHome()"`).
- Responsive container (`#quiz-garland-stage`) with `role="region"` and accessible label where `js/app-map.js` renders the curved wire rows and bulbs.

---

## 2. Garland Styling, Glow States & Reduced Motion (`style.css`)

2.1. Remove or clean up obsolete `#map-traveler`, `.path-draw-active`, and `.branch-sprout` rules if unused (keeping `.shake-fast` or any shared utilities intact).
2.2. Add compact, cozy garland layout and visual styles:
- `.garland-stage` / `.garland-row` — zero-overflow responsive container with subtle dark night-sky backdrop and curved SVG wire (`stroke`) behind each row of bulbs.
- `.garland-bulb` — socket/cap + glass bulb element with smooth transitions and size scaling for compact mobile (`360px+`) and desktop viewports.
- State modifiers:
  - `.garland-bulb--lit` — warm festive multi-color / amber-gold bulb fill + radial glow halo; `.garland-bulb--just-lit` subtle ignite pop animation.
  - `.garland-bulb--current` — gentle pulsing warm glow highlighting the active target bulb.
  - `.garland-bulb--unlit` — dim glass appearance with muted border/reflection.
  - `.garland-bulb--mistake` — subtle flicker + horizontal micro-shake animation triggered on wrong answers.
2.3. Compact mobile spacing overrides inside `@media (max-width: 639px)` (`body.quiz-active`) so the garland strip, question text, and `#options-container` stay comfortably above the fold.
2.4. Extend `@media (prefers-reduced-motion: reduce)` to disable garland pulse, ignite-pop, and mistake flicker/shake animations (`animation: none !important; transition: none !important;`).

---

## 3. Garland Renderer & Static Preview Compatibility (`js/app-map.js`)

3.1. Implement row-chunking helper (`getGarlandRows(bulbs, isMobile)`):
- Splits `N` bulbs (`3..30`) into balanced rows (`6`–`10` bulbs per row on mobile `< 640px`; `10`–`15` per row on desktop `>= 640px`) so no row is awkward or overflows horizontally.
3.2. Implement SVG/HTML garland markup builder (`buildGarlandMarkup(garlandState, options)`):
- Uses `window.GarlandModel.getGarlandBulbs(state)` and `window.GarlandModel.getGarlandProgress(state)`.
- Renders each row with a gentle catenary SVG wire and positioned bulbs along the curve (subtle vertical sag on middle bulbs so it looks like a real hanging garland).
- Assigns warm festive bulb colors (warm amber, honey gold, soft coral/rose, cozy emerald/warm cream accents) for `lit` bulbs, plus state classes (`lit`, `current`, `unlit`, and transient `just-lit` / `mistake` when `options.animate` is true).
3.3. Implement `renderGarland(options = {})`:
- Reads `this.state.garlandState` (creating a fallback from `activeQuiz.questions.length` if needed).
- Updates `#garland-counter` with `Зажжено: ${progress.litCount} из ${progress.totalBulbs}`.
- Renders into `#quiz-garland-stage`.
- Re-triggers CSS animation cleanly on repeated mistakes (e.g. via fresh DOM render or class reflow) so consecutive mistakes always show the flicker/shake.
3.4. Keep `renderJourneyMap(options)` as a thin alias calling `this.renderGarland(options)` so `js/app-core.js`'s resize listener works untouched.
3.5. Update `renderFinalMapPreview()` to render a clean, static (`animate: false`) garland preview inside `#final-map-preview` using `buildGarlandMarkup`, while leaving `getMapWaypoints()`, `formatStepsCount()`, `getRouteStats()`, and `downloadRouteMap()` intact for Phase 6.

---

## 4. Quiz Loop Integration (`js/app-game.js`)

4.1. In `startQuiz()`:
- Initialize `this.state.garlandState = window.GarlandModel.createGarlandState(this.state.activeQuiz.questions.length)`.
- Keep `this.state.routeHistory = [{ step: 0, lane: 'main' }]` for Phase 6 compatibility.
- Call `this.renderGarland({ animate: false })` when starting the quiz.
4.2. In `handleAnswer(selectedIdx, clickedBtn)`:
- Update `this.state.garlandState = window.GarlandModel.applyGarlandAnswer(this.state.garlandState, isCorrect)`.
- Keep updating `this.state.routeHistory` for Phase 6 compatibility.
- Call `this.renderGarland({ animate: true, outcome: isCorrect ? 'correct' : 'wrong' })`.
- Update the transition timeout from `isCorrect ? 800 : 450` to `isCorrect ? 800 : 600` so the mistake flicker/shake on the current bulb is clearly visible before advancing to the next question.

---

## 5. Verification & Roadmap Update

5.1. Run `npm run verify` (`npm run check && npm test`) and verify zero errors.
5.2. Perform manual responsive & reduced-motion checks (see `validation.md`).
5.3. Mark Phase 5 as `[x]` in `specs/roadmap.md` once all acceptance criteria pass.
