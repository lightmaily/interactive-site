# Requirements — Phase 6: Garland Results Summary & PNG Card Export

## Context

Phase 4 introduced the pure garland state model (`js/garland-model.js`) and Phase 5 replaced the mountain/road SVG in `view-quiz` with the interactive cozy garland. However, `view-results`, the downloadable PNG card, and the gift submission payload still reference the legacy «Жёлтый путь / Синий путь» route-map metaphor and `routeHistory`.

Phase 6 completes Track 2 (**Garland Progress Visualization & Results**) by transitioning `view-results`, PNG export, and gift score formatting to the garland model and removing the remaining dead route-map code.

---

## Scope & Decisions

### 1. Garland Results Summary (`view-results`)
- Replace legacy route-map labels and IDs in `index.html` with Russian-first garland copy:
  - Badges:
    - «Жёлтый путь» → **«Зажжено лампочек»** (shows lit count with proper Russian pluralization, e.g. `7 из 10` or `7 лампочек`).
    - «Синий путь» → **«Ошибок»** (shows mistakes count, e.g. `3 ошибки` / `0 ошибок`).
  - Results preview card heading: «🗺️ Итоговый маршрут» → **«✨ Итоговая гирлянда»**.
  - Export button: «Скачать карту (PNG)» → **«Скачать открытку (PNG)»**.
- Display cozy Russian conclusion copy and matching emoji derived from the garland state (covering 0% lit, low lit, balanced/half, majority lit, almost-perfect, and 100% lit tiers).
- Render the final non-animated visual garland summary inside the results preview container using `buildGarlandMarkup` (responsive on both 360px–390px mobile and desktop viewports).

### 2. Downloadable Garland PNG Card (`1200×680`)
- Replace the mountain-route canvas drawing in `js/app-map.js` with a cozy **Garland Postcard** (`1200×680` PNG) containing:
  - Warm autumn/winter dark gradient backdrop with subtle golden border frame and ambient glow.
  - Player name, quiz title, and score summary (`litCount` из `totalBulbs`).
  - Optional speed-mode badge (`⚡ <durationSec>с`) when the quiz was completed in `speed` mode (`durationSec !== null`).
  - Visual garland rows matching `GARLAND_BULB_PALETTE` for lit bulbs (with warm radial glow, glass bulb, highlight, and socket) and muted dark glass for unlit bulbs, arranged cleanly across 1–2 rows for 3–30 bulbs without overlapping text or clipping.
  - Stat pills/lines for lit bulbs count and mistakes count, plus wrapped cozy conclusion text (multi-line text wrapping so long Russian strings never clip off the right edge).
  - Subtle branding footer: **«Уютные интерактивы»**.
- Download filename format: `garland-card-<sanitized-player-name>.png`.
- Updated Russian toast on export: e.g. `Открытка с гирляндой сохранена в PNG!`.

### 3. Gift Payload Formatting (`api/send-gift`)
- Update `sendGiftViaResend()` in `js/app-game.js` so the `score` string sent to `/api/send-gift` uses garland counts instead of yellow/blue path counts:
  - Format: `${litCount} из ${totalBulbs} (зажжено: ${litCount}/${totalBulbs}, ошибок: ${mistakesCount})`.

### 4. Pure Summary & Pluralization Helpers
- Add pure, deterministic helpers to `js/garland-model.js`:
  - Russian pluralization helpers for bulbs (`лампочка` / `лампочки` / `лампочек`) and mistakes (`ошибка` / `ошибки` / `ошибок`).
  - `getGarlandResultSummary(state)` returning `{ litCount, unlitCount, mistakesCount, totalBulbs, percent, emoji, conclusion, litLabel, mistakesLabel }`.
- Cover all pluralization edge cases (1, 2–4, 5–20, 21, etc.) and conclusion tiers (0%, low, half, majority, almost-perfect, 100%) in `tests/garland.test.js`.

### 5. Dead Route-Map Code Cleanup
- Remove legacy route-map code cleanly from touched files:
  - `js/app-map.js`: remove `getMapWaypoints`, `renderJourneyMap`, `formatStepsCount`, `getRouteStats`, and mountain-map canvas logic; replace with `renderGarlandResultPreview` and `downloadGarlandCard`.
  - `js/app-game.js`: remove `this.state.routeHistory` initialization and pushes in `startQuiz()` and `handleAnswer()`.
  - `js/app-core.js`: remove `routeHistory: []` from `state` and update the resize listener to call `this.renderGarland({ animate: false })` and `this.renderGarlandResultPreview()`.

---

## Guardrails & Constraints

- **Zero-build / zero-dependency:** Vanilla HTML/CSS/JS + Canvas 2D API only; no external libraries.
- **Preserved flows:** Do not alter `/quiz/:id` routing, `/admin.html`, invite-code ownership, Redis keys, or leaderboard rerun/tie-breaker logic.
- **Language split:** All UI copy, conclusion messages, PNG card text, and toasts in Russian; specs, code comments, and tests in English.
- **Responsive & accessible:** Mobile-first ergonomics (≥44px tap targets on results action buttons) and clean layout at 360px–390px and desktop widths.

---

## Out of Scope

- Telegram WebApp SDK / `BackButton` / haptics (Phase 7).
- Telegram `initData` auth or Bot webhooks (Phases 8–10).
- Server-side PNG generation or sharing cards directly via Telegram Bot API.
