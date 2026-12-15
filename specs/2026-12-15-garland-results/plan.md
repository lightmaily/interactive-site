# Implementation Plan — Phase 6: Garland Results Summary & PNG Card Export

## Target Files
- `js/garland-model.js` — pure Russian pluralization and `getGarlandResultSummary(state)` helper.
- `tests/garland.test.js` — unit tests for pluralization and all garland result summary tiers.
- `index.html` — updated `view-results` markup, copy, badges, preview heading, and PNG export button.
- `style.css` — minor results/preview garland styling refinements if needed.
- `js/app-map.js` — garland results preview renderer, `1200×680` Garland PNG card generator, and removal of dead route-map code.
- `js/app-game.js` — wire `finishQuiz()` and `sendGiftViaResend()` to `getGarlandResultSummary`, remove `routeHistory` writes.
- `js/app-core.js` — remove `routeHistory` from initial state and update resize handler from `renderJourneyMap` / `renderFinalMapPreview` to `renderGarland` / `renderGarlandResultPreview`.
- `specs/roadmap.md` — mark Phase 6 complete after verification.

---

## Task Group 1: Pure Garland Summary Model & Unit Tests
1. In `js/garland-model.js`:
   - Add pure Russian pluralization helpers (`formatBulbsCount(count)`, `formatMistakesCount(count)`).
   - Add `getGarlandResultSummary(state)` using `getGarlandProgress(state)` to return `{ litCount, unlitCount, mistakesCount, totalBulbs, percent, emoji, conclusion, litLabel, mistakesLabel }` across distinct cozy result tiers:
     - 0 lit bulbs (`litCount === 0`)
     - 100% lit (`mistakesCount === 0 && litCount === totalBulbs`)
     - Almost perfect (`litCount > mistakesCount && mistakesCount <= 2`)
     - Confident majority (`litCount > mistakesCount`)
     - Exact half (`litCount === mistakesCount`)
     - Challenging run (`litCount >= 2 && litCount < mistakesCount`)
     - Rare spark (`litCount === 1`)
   - Export the new helpers on `GarlandModel`.
2. In `tests/garland.test.js`:
   - Add unit tests for `formatBulbsCount` and `formatMistakesCount` (0, 1, 2, 4, 5, 11–14, 21, 22, 25, 30).
   - Add unit tests for `getGarlandResultSummary` across all 7 tiers, verifying non-empty Russian `conclusion`, `emoji`, exact counts, and graceful fallback for missing/partial states.

---

## Task Group 2: Results View Markup & Styling
1. In `index.html` (`#view-results`):
   - Update badge labels and IDs from «Жёлтый путь / Синий путь» (`#summary-yellow-count`, `#summary-blue-count`) to «Зажжено лампочек» (`#summary-lit-count`) and «Ошибок» (`#summary-mistakes-count`).
   - Update conclusion paragraph ID (`#garland-conclusion-text`), preview section heading («✨ Итоговая гирлянда»), preview container ID (`#final-garland-preview`), and export button (`onclick="app.downloadGarlandCard()"`, label «Скачать открытку (PNG)», `min-h-[44px]`).
   - Ensure the «На главную» button in `view-results` also has `min-h-[44px]` for mobile tap comfort.
2. In `style.css`:
   - Add or refine `.garland-stage--preview` / results preview container rules so the final garland sits cleanly inside a warm dark cozy frame with comfortable spacing on 360px–390px and desktop screens.

---

## Task Group 3: Garland Results Preview & 1200×680 PNG Card Renderer
1. In `js/app-map.js`:
   - Remove legacy route-map methods (`getMapWaypoints`, `renderJourneyMap`, `formatStepsCount`, `getRouteStats`, `renderFinalMapPreview`, `downloadRouteMap`).
   - Add `renderGarlandResultPreview()` rendering the completed `garlandState` into `#final-garland-preview` via `buildGarlandMarkup(state, { animate: false })`.
   - Add `downloadGarlandCard()` rendering a crisp `1200×680` Canvas 2D postcard:
     - Background gradient, warm border frame, subtle decorative corner stars/glow.
     - Header: player name, quiz title (truncated gracefully if long), score (`litCount из totalBulbs`), and optional speed-mode pill (`⚡ <durationSec>с`) when `playMode === 'speed'` and `quizElapsedSec` is finite.
     - Garland visualization: draw 1–2 gracefully sagging wires (`getGarlandRows(bulbs, false)`) with sockets, lit bulbs using `GARLAND_BULB_PALETTE` + soft radial glow + glass highlight, and unlit bulbs in muted dark glass; auto-scale bulb radius/row spacing for 3–30 bulbs so bulbs never clip or overlap text.
     - Footer summary: lit bulbs & mistakes badges/lines, wrapped multi-line Russian conclusion text (helper `drawWrappedText`), and subtle «Уютные интерактивы» footer.
     - Trigger download as `garland-card-<sanitizedPlayerName>.png` and show toast `Открытка с гирляндой сохранена в PNG!`.

---

## Task Group 4: Game Flow, Gift Payload & Resize Cleanup
1. In `js/app-game.js`:
   - Remove `this.state.routeHistory` initialization in `startQuiz()` and pushes in `handleAnswer()`.
   - Update `finishQuiz()` to read summary data from `window.GarlandModel.getGarlandResultSummary(this.state.garlandState)`, populate `#result-emoji`, `#summary-lit-count`, `#summary-mistakes-count`, and `#garland-conclusion-text`, and call `this.renderGarlandResultPreview()`.
   - Update `sendGiftViaResend()` to build the `score` string using garland counts (`${summary.litCount} из ${summary.totalBulbs} (зажжено: ${summary.litCount}/${summary.totalBulbs}, ошибок: ${summary.mistakesCount})`).
2. In `js/app-core.js`:
   - Remove `routeHistory: []` from `window.app.state`.
   - Update the resize listener to call `this.renderGarland({ animate: false })` on `view-quiz` and `this.renderGarlandResultPreview()` on `view-results`.

---

## Task Group 5: Verification & Roadmap Update
1. Run `npm run verify` (`npm run check && npm test`) and confirm all syntax checks and unit tests pass.
2. Perform manual verification across mobile/desktop viewports, 0%/partial/100% outcomes, 3/10/30-bulb PNG exports, speed-mode timer display, and gift payload inspection.
3. Mark Phase 6 `[x]` in `specs/roadmap.md`.
