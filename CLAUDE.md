# Commit Clock

Multi-user web app: track GitHub commits against a daily target and show a
running ahead/behind "bank" on an iPhone widget, updated in real time via a
per-user GitHub App webhook.

## Architecture

```
Browser - Sign in with GitHub (OAuth) -> Next.js (Vercel) -> Postgres
        - Install GitHub App (per user) -^        ^
push to a user's repo - GitHub App webhook --------'  recompute that user
iOS widget - GET /api/stats?key=<widgetKey> -> Next.js -> JSON (display only)
```

Everything server-side runs on **Vercel** (Next.js App Router); data in
**Postgres** via **Prisma**. The widget is display-only.

## Stack

- Next.js 14 (App Router, TypeScript), NextAuth v4 + `@next-auth/prisma-adapter`
  (database sessions), Prisma + Postgres. No CSS framework — `globals.css`.

## Layout (`web/`)

- `prisma/schema.prisma` — `User` (github identity, `dailyTarget`, `startDate`,
  `timezone`, `widgetKey`, cached `raw*` counts, `installationId`) + NextAuth
  `Account`/`Session`/`VerificationToken`.
- `src/lib/db.ts` — Prisma singleton.
- `src/lib/github.ts` — GraphQL `totalCommitContributions` counting, tz helpers,
  `computeRaw()`, `presentation()`. Ported from the old Worker.
- `src/lib/auth.ts` — NextAuth GitHub OAuth; `events.signIn` backfills
  `githubId`/`githubLogin` and generates `widgetKey`.
- `src/lib/stats.ts` — `recomputeForUser()` (reads the user's OAuth
  `access_token` from `Account`, queries GitHub, caches raw counts) and
  `present()` (raw -> Stats vs. current clock).
- `src/app/api/auth/[...nextauth]` — NextAuth handler.
- `src/app/api/github/webhook` — verify HMAC sig (`GITHUB_APP_WEBHOOK_SECRET`),
  on `push` map `installation.id` -> user -> `recomputeForUser`.
- `src/app/api/github/setup` — GitHub App install redirect; links
  `installation_id` to the logged-in user.
- `src/app/api/stats` — `GET ?key=<widgetKey>` -> per-user Stats JSON (widget).
- `src/app/api/settings` — POST form; update target/startDate/timezone.
- `src/app/page.tsx` — landing (logged out) / dashboard (logged in).
- `widget/commit-clock.js` — Scriptable widget; reads per-user `STATS_URL`.

## Key design points

- **Two GitHub registrations:** an **OAuth App** (login + the token used for the
  contributions GraphQL query) and a **GitHub App** (per-user push webhooks,
  notifier only — we don't use its private key). Linked by the install flow.
- **Raw vs. presentation split:** Postgres caches only raw counts; bank /
  daysElapsed / today-reset are computed on every read, so midnight rollover
  works with no push and no GitHub call.
- **"Commits" == `totalCommitContributions`** (green-graph rule). Public only by
  default; add `repo` scope in `auth.ts` for private commits.
- Target/start date/timezone are set on the **website**, not the widget.

## Status / verified

- Deps installed, Prisma client generated, `tsc --noEmit` passes clean.
- Not yet: `next build` smoke test, real DB / GitHub apps, deploy.

## History

Started as a polling GitHub Action (cron) committing `stats.json`; briefly a
single-user Cloudflare Worker + KV; now a multi-user Next.js/Vercel app. The
Worker's logic lives on in `src/lib/github.ts`.
