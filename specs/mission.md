# Mission — «Уютные интерактивы»

## Vision

**«Уютные интерактивы»** is a warm, cozy autumn/winter quiz platform hosted on Vercel. Players browse themed quizzes, play at their own pace or on a speed timer, watch a festive garland light up with every correct answer, compete on per-quiz leaderboards, and send symbolic gifts/feedback to authors.

The platform serves **two equal first-class surfaces** backed by the same database and leaderboards:
1. **Open Web** (`/` and `/quiz/:id` in any mobile or desktop browser).
2. **Telegram** (Telegram Mini App + lightweight Bot for launching, deep-linking, and author notifications).

---

## Product Pillars

### 1. Mobile UX Polish (Priority Order)
1. **Touch Targets & Creator Modal Ergonomics:** Comfortable tap targets (≥44px where interactive), smooth mobile scrolling inside `#creator-modal`, readable inputs without accidental zoom, and effortless question/option editing on phones.
2. **Compact Header & Navigation:** Declutter the top navigation bar and social links on narrow viewports so core actions (`Главная`, `Интерактивы`, invite action, player badge) stay clean and accessible.
3. **Above-the-Fold Quiz Layout:** Keep the progress garland, question text, and answer options comfortably visible on mobile screens without excessive scrolling.
4. **Native Telegram Mini App Chrome:** Respect `safe-area` insets, integrate Telegram `BackButton` for view navigation, and trigger subtle `HapticFeedback` on answers and key actions.

### 2. Garland Progress Visualization & Results
- **Visual Metaphor:** Replace the mountain/road SVG route (`app-map.js`) with a cozy **festive garland** of `N` bulbs (`N = quiz.questions.length`, 3–30).
- **Mistake Rule (Stay on Current Bulb):**
  - **Correct answer:** Lights up the next bulb on the garland and advances the active glow forward (`litBulbs = currentScore`).
  - **Incorrect answer:** Keeps the garland on the **current bulb** (subtle shake/flicker feedback; no new bulb is lit), while the quiz **advances to the next question**.
  - **Example:** In a 10-question quiz where a player answers 7 correctly and misses 3, the garland ends with 7 lit bulbs and 3 unlit bulbs.
- **Results & PNG Export:**
  - Replace the old «Жёлтый путь / Синий путь» stats and mountain route preview in `view-results` with a **Garland Result Summary** (lit bulbs vs. mistakes + cozy conclusion copy).
  - Keep PNG export (`Скачать открытку (PNG)` / garland PNG card) updated to render the player's garland result.

### 3. Telegram Mini App & Bot
- **Mini App:**
  - Auto-identify the player from `Telegram.WebApp.initData` (skipping the manual name modal when Telegram user info is present, while still allowing web guests to enter a name).
  - Support deep-linking directly to a quiz via `startapp` parameter (mapping to `/quiz/:id`).
  - Provide native Telegram sharing, `BackButton` navigation, and `HapticFeedback`.
- **Bot (Vercel Webhook):**
  - `/start` command (and `/start <quizId>`) greeting the user with an inline button to launch the Mini App (or specific quiz).
  - Shareable quiz deep links (`t.me/<bot>?startapp=<quizId>`).
  - Forward post-quiz gifts & ratings (`/api/send-gift`) to Telegram **alongside** existing Resend email delivery.

---

## Out of Scope (For Now)

- Payments or Telegram Stars monetization.
- Migrating away from Vercel KV / Upstash Redis.
- User accounts or authentication systems outside Telegram + existing invite codes.
- Multi-language UI (keep the user-facing interface Russian-first).
