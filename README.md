# Commit Clock

Track your GitHub commits against a daily target and see how far **ahead** or
**behind** you are — on an iPhone home-screen widget, updated in real time.

A **GitHub App** fires a webhook on every push to *any* of your repos. A
**Cloudflare Worker** verifies it, recomputes your commit stats from the GitHub
API, and caches them. A **Scriptable** widget on your phone reads those stats.
Your token lives server-side in the Worker — never on your phone.

```
push to ANY repo ─▶ GitHub App ─(signed webhook)─▶ Cloudflare Worker ─▶ Workers KV
                                                                            │
                                          Scriptable widget ◀─ GET /stats ──┘
```

Set it up **once**. New repos are covered automatically — the GitHub App is
installed account-wide, so every commit you make anywhere counts.

## What it shows

- **Today** — commits made today vs. your daily target, with a progress bar.
- **Bank** — your running surplus/deficit. Target 5/day, did 8 today → `+3`,
  carried forward. The big number is total commits ahead (green) or behind (red)
  of pace since your start date.

The count is recomputed from GitHub on every push, so it's always the true
total; the time-based math (days elapsed, today's reset at midnight) is computed
on every read, so the widget stays correct even on days you don't push.

## Repository layout

```
worker/
  src/index.js     the Cloudflare Worker (webhook receiver + stats API)
  wrangler.toml    Worker config (username, target, start date, timezone, KV)
  package.json     wrangler tooling
widget/
  commit-clock.js  the Scriptable iOS widget
docs/
  webhook-setup.md full step-by-step setup (START HERE)
  cron-vs-webhook.md  why this design beats a polling cron
```

## Setup

Full instructions are in **[docs/webhook-setup.md](docs/webhook-setup.md)**. In
short:

1. **Deploy the Worker** — `cd worker`, set your config in `wrangler.toml`, add
   your GitHub PAT and a webhook secret as Worker secrets, `wrangler deploy`.
2. **Create a GitHub App** — point its webhook at your Worker's `/webhook`, give
   it the same webhook secret, subscribe to **Push**, install on **all repos**.
3. **Set up the widget** — paste `widget/commit-clock.js` into Scriptable, set
   `STATS_URL` to your Worker's `/stats`, add it to your home screen.

### Set up the iPhone widget

1. Install **[Scriptable](https://apps.apple.com/app/scriptable/id1405459188)**
   (free) from the App Store.
2. Open Scriptable, tap **+**, paste the contents of
   [`widget/commit-clock.js`](widget/commit-clock.js), and name it
   **Commit Clock**.
3. Edit the `STATS_URL` constant at the top to your Worker's `/stats` URL.
4. Tap ▶ to preview it in-app.
5. Home screen → long-press → **+** → **Scriptable** → add a **Small** or
   **Medium** widget → long-press it → **Edit Widget** → **Script: Commit Clock**.

Tapping the widget opens your GitHub profile and pulls the latest stats.

## Notes

- **What counts as a commit:** GitHub's `totalCommitContributions` — the same
  rule as the green contribution graph (commits to default/`gh-pages` branches).
  Not issues, PRs, or reviews.
- **Freshness:** data updates within seconds of a push; the *widget face*
  refreshes on iOS's schedule (or instantly when you tap it).
- **Cost:** free — Cloudflare's free tier and GitHub Apps cover this easily.
- **Local testing:** `cd worker && npx wrangler dev` runs the Worker locally;
  `npx wrangler tail` streams live logs from the deployed Worker.
