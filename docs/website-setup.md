# Setup — Commit Clock web app

A multi-user web app (Next.js on Vercel + Postgres). Users sign in with GitHub,
install a GitHub App for real-time push webhooks, set their target, and get a
personal URL for the iOS widget.

```
Browser ─ Sign in with GitHub (OAuth) ─▶ Next.js (Vercel) ─▶ Postgres
        ─ Install GitHub App (per user) ─┘        ▲
push to a user's repo ─ GitHub App webhook ───────┘  recompute that user's stats
iOS widget ─ GET /api/stats?key=<widget key> ─▶ Next.js ─▶ JSON (display only)
```

**You'll need:** Node 18+, a Vercel account, a Postgres database, and a GitHub
account. ~20 minutes.

The app lives in `web/`. Run all commands from there (`cd web`).

---

## 1. Provision Postgres

Use any Postgres host — [Vercel Postgres](https://vercel.com/storage/postgres),
[Neon](https://neon.tech), or [Supabase](https://supabase.com). Copy its
connection string (the `DATABASE_URL`).

## 2. Local environment

```sh
cd web
cp .env.example .env
```

Fill in `.env`:

- `DATABASE_URL` — from step 1.
- `NEXTAUTH_SECRET` — generate with `openssl rand -base64 32`.
- `NEXTAUTH_URL` / `NEXT_PUBLIC_BASE_URL` — `http://localhost:3000` for local.
- GitHub credentials — from steps 3 and 4 below.

## 3. Create a GitHub OAuth App (login)

GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**:

| Field | Value |
|---|---|
| Application name | Commit Clock |
| Homepage URL | `http://localhost:3000` (your base URL) |
| Authorization callback URL | `http://localhost:3000/api/auth/callback/github` |

Generate a client secret, then set in `.env`:
`GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`.

## 4. Create a GitHub App (real-time push webhooks)

GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**:

| Field | Value |
|---|---|
| Name | `commit-clock-yourname` (unique) |
| Homepage URL | your base URL |
| **Webhook → Active** | ✅ |
| **Webhook URL** | `http://localhost:3000/api/github/webhook` (your base + `/api/github/webhook`) |
| **Webhook secret** | a random string → `GITHUB_APP_WEBHOOK_SECRET` |
| **Setup URL** | `http://localhost:3000/api/github/setup` |
| **Redirect on update** | ✅ (so installs return to your app) |

- **Repository permissions:** Contents → **Read-only**.
- **Subscribe to events:** **Push**.
- **Where can this app be installed?** **Any account** (so other users can
  install it).

After creating it, note the app's public URL slug from
`github.com/apps/<slug>` and set `NEXT_PUBLIC_GITHUB_APP_SLUG=<slug>` in `.env`.

> The App only needs its **webhook secret** — we don't use its private key. It
> acts purely as a per-user push notifier; commit counts are read with each
> user's OAuth token.

## 5. Create the database tables

```sh
npx prisma db push
```

## 6. Run locally

```sh
npm run dev
```

Open `http://localhost:3000`, sign in with GitHub, and you'll land on the
dashboard.

> **Webhooks need a public URL.** On localhost, the dashboard, login, and stats
> API all work, but GitHub can't reach `localhost` to deliver webhooks. To test
> real-time locally, run a tunnel (e.g. `cloudflared tunnel --url
> http://localhost:3000`) and temporarily point the GitHub App's Webhook/Setup
> URLs at the tunnel. Otherwise, just deploy (step 7) and test there.

---

## 7. Deploy to Vercel

1. Push this repo to GitHub and import it into Vercel.
2. **Set the project's Root Directory to `web/`** (Vercel → Project → Settings →
   General).
3. Add all the `.env` variables in Vercel → Settings → Environment Variables.
   Set `NEXTAUTH_URL` and `NEXT_PUBLIC_BASE_URL` to your deployed URL
   (e.g. `https://your-app.vercel.app`).
4. Deploy.
5. Run the schema against your production database once:
   `DATABASE_URL=<prod-url> npx prisma db push` (from `web/`).
6. **Update the GitHub URLs to production:** the OAuth App callback
   (`/api/auth/callback/github`), and the GitHub App Webhook + Setup URLs — swap
   `localhost:3000` for your Vercel domain.

## 8. Use it

1. Visit your site → **Sign in with GitHub**.
2. On the dashboard, click **Install the GitHub App** → choose your repos.
3. Set your **daily target**, **start date**, and **timezone**; Save.
4. Copy your personal **widget URL** and follow the widget steps in the
   [README](../README.md#set-up-the-iphone-widget).

---

## Notes

- **What counts as a commit:** GitHub's `totalCommitContributions` (the green
  contribution-graph rule), not issues/PRs/reviews.
- **Private commits:** by default only public commits count. To include private
  repos, add `repo` to the OAuth scope in `src/lib/auth.ts` (broader permission
  — opt in only if you need it).
- **Freshness:** data updates within seconds of a push; the widget face
  refreshes on iOS's schedule, or instantly when tapped.
- **Cost:** Vercel's hobby tier, a free Postgres tier, and GitHub Apps cover a
  personal / small deployment.
- **Local commands:** `npm run db:studio` to browse the DB, `npm run build` for
  a production build smoke test.
