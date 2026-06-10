# Commit Clock

Tracks GitHub commits against a daily target and surfaces a running
ahead/behind "bank" on an iPhone widget — updated in real time via a GitHub App
webhook.

## Architecture (webhook + GitHub App, account-wide)

```
push to ANY repo -> GitHub App -> Cloudflare Worker -> Workers KV -> widget
```

- **GitHub App** — installed on all the user's repos; its ONLY job is to POST a
  signed `push` webhook to the Worker. We do NOT use its installation token /
  private key. It needs: webhook URL = Worker `/webhook`, a webhook secret,
  Contents:read permission, Push event subscription.
- **`worker/src/index.js`** — Cloudflare Worker.
  - `POST /webhook`: verify HMAC-SHA256 signature (Web Crypto) against
    `GITHUB_WEBHOOK_SECRET`; on `push`, recompute counts and store raw in KV.
    Responds 202 fast, recompute runs in `ctx.waitUntil`.
  - `GET /stats`: read raw counts from KV, compute presentation fields against
    the CURRENT clock, return stats JSON (the shape the widget expects).
    `?refresh=1` forces a recompute (optionally gated by `REFRESH_TOKEN`).
  - Counts commits via GitHub GraphQL `totalCommitContributions` using the user
    PAT `GH_PAT` (read:user, +repo for private). Stateless recompute.
- **`worker/wrangler.toml`** — config in `[vars]` (GITHUB_USERNAME,
  DAILY_TARGET, START_DATE, TIMEZONE) + KV namespace binding `STATS`. Secrets
  (GH_PAT, GITHUB_WEBHOOK_SECRET, REFRESH_TOKEN) set via `wrangler secret put`.
- **`widget/commit-clock.js`** — Scriptable (iOS) widget. Reads Worker `/stats`
  (set `STATS_URL`). Caches last good response. Unchanged stats shape from the
  earlier cron design.
- **`docs/webhook-setup.md`** — full setup. **`docs/cron-vs-webhook.md`** —
  efficiency comparison vs. the old polling design.

## Key design points / gotchas

- **Raw vs. presentation split:** KV stores only raw counts
  (`cumulativeActual`, `todayCommits`, `computedForDate`, `updatedAt`). The
  commit count only changes on push (every push recomputes), so KV is always
  current. Time-dependent fields (daysElapsed, expected, bank, today reset) are
  derived in `presentation()` on every read — so midnight rollover works with
  NO push and NO GitHub call. Verified: next-day-no-push resets today->0 and
  drops the bank by exactly one day's target.
- **"Commits" == GitHub `totalCommitContributions`** (green-graph rule), not
  issues/PRs/reviews.
- **No bot commits** — Worker writes KV, not git (unlike the old cron design,
  which committed stats.json back to the repo).
- **Self-healing:** GitHub retries failed webhook deliveries; a permanently lost
  one is corrected by the next push (stateless count) or `?refresh=1`.
- GraphQL caps `contributionsCollection` ranges at 1 year; `commitsAcross()`
  walks long ranges in <=364-day chunks.
- Workers ship full ICU, so `Intl.DateTimeFormat` with `timeZone` works for the
  midnight math.

## History

Originally a polling GitHub Action (cron) that committed `data/stats.json` to
the repo; the widget read the raw file URL. Replaced with the webhook + Worker
design for real-time, account-wide, zero-waste updates. Old files are in the
initial git commit if needed.
