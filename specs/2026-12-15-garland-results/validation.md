# Validation — Phase 6: Garland Results Summary & PNG Card Export

## 1. Automated Verification
Run the full verification script:
```bash
npm run verify
```
Expected results:
- `npm run check` (`node --check` on `api/*.js`, `js/*.js`, `admin.js`) exits with code `0`.
- `npm test` (`node --test`) exits with code `0`, with all existing leaderboard/garland tests plus new `formatBulbsCount`, `formatMistakesCount`, and `getGarlandResultSummary` tests passing.
- `grep` confirms no dangling references to removed symbols (`getMapWaypoints`, `renderJourneyMap`, `formatStepsCount`, `getRouteStats`, `downloadRouteMap`, `routeHistory`, `summary-yellow-count`, `summary-blue-count`).

---

## 2. Manual UI & Functional Matrix

### A. Results Summary Tiers
Verify `view-results` for each outcome:
- **0% lit** (all wrong): shows `0 лампочек`, all mistakes counted, cozy 0%-tier emoji & Russian conclusion, all preview bulbs unlit.
- **Partial** (e.g. 7 right / 3 wrong out of 10): shows `7 лампочек` (or `7 из 10`), `3 ошибки`, matching cozy conclusion, 7 lit + 3 unlit bulbs in `#final-garland-preview`.
- **100% lit** (all correct): shows full lit count, `0 ошибок`, celebratory emoji & conclusion, every bulb lit.

### B. Garland PNG Card Export (`1200×680`)
Click **«Скачать открытку (PNG)»** and inspect the downloaded `garland-card-<player>.png` for:
- **3 bulbs** (minimum): centered single row, balanced spacing, no oversized/clipped bulbs.
- **10 bulbs** (standard): single row with smooth catenary sag, glowing lit bulbs + dim unlit bulbs.
- **30 bulbs** (maximum): 2 clean rows (15 + 15) with no overlap against header title or footer conclusion text.
- **Speed mode vs. Relaxed mode:**
  - Speed mode displays the `⚡ <durationSec>с` badge cleanly on the card.
  - Relaxed mode omits the timer badge without awkward empty space.
- **Text hygiene:** Long quiz titles and multi-sentence Russian conclusions wrap or truncate cleanly within the `1200×680` frame, and the subtle «Уютные интерактивы» footer is visible.

### C. Responsive Layout (Mobile & Desktop)
- **Mobile (360px–390px):**
  - `view-results` badges («Зажжено лампочек», «Ошибок»), action buttons («Скачать открытку (PNG)», «На главную» ≥44px tall), and `#final-garland-preview` fit with zero horizontal overflow.
  - Resizing viewport between mobile and desktop re-renders `#final-garland-preview` cleanly without console errors.
- **Desktop (1280px+):**
  - Clean visual hierarchy, centered results card, crisp garland preview.

### D. Gift Submission Payload
- Submit the gift form (or inspect the `/api/send-gift` request payload in DevTools Network tab) and confirm `score` uses garland counts (`зажжено: X/N, ошибок: Y`) with no mention of «жёлтый путь» or «синий путь».

### E. Regression Sanity Checks
- Home list, `/quiz/:id` deep link, lobby, quiz loop, leaderboard reruns/tie-breakers, and `/admin.html` continue working with zero console errors.

---

## 3. Merge Checklist
- [ ] All automated checks pass (`npm run verify`).
- [ ] All manual scenarios above verified.
- [ ] `specs/roadmap.md` updated with `[x] Phase 6`.
- [ ] Clean git diff on `feat/phase-6-garland-results` containing only Phase 6 changes + spec folder.
- [ ] Ready to merge `feat/phase-6-garland-results` into `main`.
