# Validation — Phase 3: Compact Mobile Header/Nav & Above-the-Fold Quiz Layout

## Automated Verification Commands

1. **Syntax Check (Modified JS):**
   ```bash
   node --check js/app-game.js
   ```
2. **Automated Unit Tests:**
   ```bash
   npm test
   ```
3. **Full Project Verification (optional combined check):**
   ```bash
   npm run verify
   ```
   - All commands must exit `0` with no errors or skipped assertions.

---

## Manual Viewport Checklist

Verify in browser DevTools across **360×800** (narrow mobile), **390×844** (standard mobile), and **1280×800** (desktop):

### Header & Navigation (`<nav>`, `<header>`)
- [ ] **360×800 & 390×844:** Social links (`@im_iakovan` TG/IG, `t.me/iakov_ann`) render as compact icon-only pills; nav items (`Главная`, `Интерактивы`, `🎟️ Ввести код`) stay tidy without crowding or awkward wrapping.
- [ ] **1280×800:** Full social labels and header subtitle display cleanly with balanced spacing.
- [ ] Zero horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`) across Home, Lobby, Quiz, and Results views at all three viewports.
- [ ] 5-tap 🍂 logo (`app.handleLogoSecretTap()`) still opens `/admin.html`, and player name modal (`Игрок: ... ✏️`) opens cleanly.

### Above-the-Fold Quiz Layout (`#view-quiz`)
- [ ] **360×800 & 390×844:** Top chrome slims down while `#view-quiz` is active, and the progress row (`Этап X из N`, timer in speed mode, live score), question text, and all 4 answer options fit comfortably above the fold.
- [ ] Answer buttons in `#options-container` have `≥44px` tap targets, comfortable mobile padding, clear letter-badge visual hierarchy, and no layout jump when transitioning between default, correct, and wrong states.
- [ ] Section order in `#view-quiz` remains: Question + Options → «Карта пути» → «Лидеры в реальном времени».
- [ ] Leaving `#view-quiz` (via Home, «Выйти на главную», or completing the quiz into Results) cleanly restores the normal header/nav state.

---

## Merge Checklist (`feat/phase-3-mobile-header-quiz`)

- [ ] `npm test` and `node --check js/app-game.js` (and `npm run verify`) exit `0`.
- [ ] Manual checks at `360×800`, `390×844`, and `1280×800` pass.
- [ ] `git status` / `git diff` is strictly scoped to `index.html`, `style.css`, `js/app-game.js`, `specs/roadmap.md`, and `specs/2026-12-15-mobile-header-quiz/*`.
- [ ] Unrelated inline `<style>` rules in `index.html`, `api/` files, and Redis keys remain untouched.
- [ ] Phase 3 is marked `[x]` in `specs/roadmap.md` on `feat/phase-3-mobile-header-quiz` before merging to `main`.
