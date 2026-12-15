# AGENTS.md — Working Agreements for `interactive-site`

This repository hosts **«Уютные интерактивы»** — a cozy autumn/winter quiz web app deployed on Vercel and evolving into a dual **Web + Telegram Mini App & Bot** experience.

Before starting any task, read the constitution in [`specs/`](specs/):
- [`specs/mission.md`](specs/mission.md) — product vision, mobile UX priorities, garland mechanics, and Telegram scope.
- [`specs/tech-stack.md`](specs/tech-stack.md) — runtime, zero-build/zero-dependency constraints, Redis key schema, and environment variables.
- [`specs/roadmap.md`](specs/roadmap.md) — micro-phases of work, target files, and acceptance criteria.

---

## Repository Map

- **Frontend (zero-build static):**
  - `index.html` — main SPA shell (home, lobby, quiz, results, modals).
  - `style.css` — custom cozy styling, animations, mobile overrides.
  - `js/app-core.js` — global `window.app` state, routing (`/quiz/:id`), storage cache, event bindings, Telegram init.
  - `js/app-map.js` — progress visualization (migrating from mountain route SVG to garland + PNG card export).
  - `js/app-game.js` — home list, filtering, lobby, leaderboard rendering, quiz loop, results, gift submission.
  - `js/app-creator.js` — invite-code redemption, owner session, quiz creator/editor modal.
  - `admin.html` & `admin.js` — standalone admin dashboard (passcode auth, invites, quiz moderation, storage status).
- **Backend (`api/`, Vercel Serverless Functions, Node.js ESM):**
  - `api/_storage.js` — Vercel KV / Upstash Redis REST client with `MEMORY_STORE` + `/tmp/cozy-interactive-store` fallback and `verifyAdminPasscode`.
  - `api/quizzes.js` — CRUD for quizzes (admin passcode or invite `ownerToken` verification).
  - `api/invites.js` — one-time invite code generation, redemption, verification, and revocation (`1 code = 1 quiz`).
  - `api/leaderboard.js` — per-quiz leaderboard read, rerun-safe score submission, and admin reset.
  - `api/quiz-page.js` — SSR/OG meta tag injection for `/quiz/:id` deep links.
  - `api/admin-auth.js` — admin passcode verification + storage status.
  - `api/send-gift.js` — post-quiz rating/gift delivery (Resend email + planned parallel Telegram Bot delivery).
- **Config:**
  - `package.json` — `"type": "module"`, zero runtime dependencies.
  - `vercel.json` — rewrite `/quiz/:id` → `/api/quiz-page?id=:id`.

---

## Non-Negotiable Guardrails

1. **Preserve Existing Data & Redis Keys:**
   - Never break or rename existing Redis keys:
     - `interactive_site:quizzes:v1` (primary quizzes list)
     - `cozy:quizzes` (legacy quizzes read fallback)
     - `interactive_site:lb:v2:<quizId>` (Redis Hash for leaderboards)
     - `cozy:invites` (invite codes array)
   - Keep `MEMORY_STORE` + `/tmp/cozy-interactive-store` fallback working for local development without Redis.
2. **Preserve Core Flows & URLs:**
   - Keep `/quiz/:id` deep links (with OG tags via `api/quiz-page.js`), `/admin.html` (plus 5-tap 🍂 logo & `#admin` entry), and the `1 code = 1 quiz` invite-code + `ownerTokenHash` ownership flow intact.
   - Preserve leaderboard rerun behavior: updating a player's entry must keep their best score, and on an equal score keep the faster `durationSec` without losing reruns or duplicating players.
3. **Web + Telegram Coexistence:**
   - Regular web browsers (`/` and `/quiz/:id`) must remain a first-class experience alongside the Telegram Mini App, sharing the exact same quizzes and leaderboards.
4. **Keep Stack Lean:**
   - Stay zero-build on the frontend (vanilla HTML/CSS/JS + Tailwind CDN) and zero-dependency on the backend (native `fetch` + Node `crypto`) unless explicitly approved in `specs/tech-stack.md`.
5. **Language Split:**
   - All user-facing UI copy, toasts, and error messages remain **Russian-first**.
   - All documentation, specs, commit/phase notes, and agent instructions are in **English**.

---

## Dead & Legacy Code Policy

- Incremental cleanup of dead or unused code (for example, the unused `#admin-modal` in `index.html` and unused `unlockAdmin()` / `grantAdminAccess()` / `handleCreateQuiz()` in `js/app-creator.js` superseded by `/admin.html`) is allowed **only** inside files already being modified by the active phase.
- Do not refactor or clean up unrelated files outside the current phase's scope.

---

## Security & Data Hygiene

- Never expose secrets (`ADMIN_PASSCODE`, `ADMIN_PASSWORD`, `KV_REST_API_TOKEN`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ownerTokenHash`) in client code, API responses, or logs.
- Always validate Telegram `initData` HMAC-SHA256 server-side using Node `crypto` and verify `X-Telegram-Bot-Api-Secret-Token` on bot webhooks.
- Escape all user-supplied strings before inserting into HTML (`app.escapeHtml` / `adminApp.esc` / `escapeAttr`).

---

## Workflow & Verification

- Execute **one micro-phase at a time** from [`specs/roadmap.md`](specs/roadmap.md) (1–3 files per phase, independently deployable to Vercel).
- Before marking a phase done:
  1. Run syntax checks (`node --check`) on all modified `.js` files.
  2. Run `node --test` on automated tests (once Phase 1 introduces the test harness).
  3. Verify mobile & desktop behavior manually (or via Vercel preview) against the phase's acceptance criteria.
  4. Update the phase status in [`specs/roadmap.md`](specs/roadmap.md).
