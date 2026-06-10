# Setup — Webhook + GitHub App (real-time, all-scoped)

This is the event-driven setup: a **GitHub App** notifies a **Cloudflare Worker**
on every push to *any* of your repos; the Worker recomputes your commit stats
and serves them to the iPhone widget.

You set this up **once**. New repos are covered automatically.

```
push to ANY repo ─▶ GitHub App ─(signed webhook)─▶ Cloudflare Worker ─▶ Workers KV
                                                                            │
                                          Scriptable widget ◀─ GET /stats ──┘
```

**What you'll need:** a GitHub account, a free Cloudflare account, Node.js 18+,
and ~15 minutes.

---

## Part 1 — Deploy the Cloudflare Worker

### 1.1 Install Wrangler and log in

```sh
cd worker
npm install
npx wrangler login    # opens a browser to authorize
```

### 1.2 Create the KV namespace

```sh
npx wrangler kv namespace create STATS
```

It prints an `id`. Paste it into `wrangler.toml` under `[[kv_namespaces]]` →
`id = "..."`.

### 1.3 Set your config

Edit the `[vars]` block in `wrangler.toml`:

```toml
[vars]
GITHUB_USERNAME = "your-login"
DAILY_TARGET    = "5"
START_DATE      = "2026-06-10"
TIMEZONE        = "America/New_York"
```

### 1.4 Create a GitHub Personal Access Token (PAT)

GitHub → **Settings → Developer settings → Personal access tokens → Tokens (classic)**
→ **Generate new token (classic)**:

- Scope **`read:user`** (required).
- Also tick **`repo`** to count commits in your **private** repos.

Copy it, then store it as a Worker secret:

```sh
npx wrangler secret put GH_PAT
# paste the token when prompted
```

### 1.5 Pick and store a webhook secret

Generate any random string (you'll give the **same** value to the GitHub App in
Part 2):

```sh
openssl rand -hex 32          # copy the output
npx wrangler secret put GITHUB_WEBHOOK_SECRET
# paste the random string
```

> Optional: `npx wrangler secret put REFRESH_TOKEN` if you want to protect the
> manual `GET /stats?refresh=1` endpoint.

### 1.6 Deploy

```sh
npx wrangler deploy
```

Wrangler prints your Worker URL, e.g.
`https://commit-clock.your-subdomain.workers.dev`.

Test it:

```sh
curl https://commit-clock.your-subdomain.workers.dev/stats
```

The first call recomputes from GitHub and returns your stats JSON. (If you see
an error about the user or token, recheck `GITHUB_USERNAME` and `GH_PAT`.)

---

## Part 2 — Create the GitHub App (the notifier)

The App's *only* job is to POST a signed webhook to your Worker on every push.
You do **not** need its private key, App ID, or an installation token.

### 2.1 Register the App

GitHub → **Settings → Developer settings → GitHub Apps → New GitHub App**:

| Field | Value |
|---|---|
| **GitHub App name** | anything unique, e.g. `commit-clock-yourname` |
| **Homepage URL** | anything, e.g. your Worker URL |
| **Webhook → Active** | ✅ checked |
| **Webhook URL** | `https://commit-clock.your-subdomain.workers.dev/webhook` |
| **Webhook secret** | the random string from step 1.5 (must match exactly) |

**Repository permissions:** set **Contents → Read-only** (required to receive
push events). Everything else can stay "No access".

**Subscribe to events:** check **Push**.

**Where can this app be installed?** → **Only on this account**.

Click **Create GitHub App**.

### 2.2 Install it on all your repos

On the App's page → **Install App** → choose your account → **All repositories**
→ **Install**.

That's it. The App now fires a webhook to your Worker on every push, everywhere.

---

## Part 3 — Point the widget at the Worker

In `widget/commit-clock.js`, set:

```js
const STATS_URL = "https://commit-clock.your-subdomain.workers.dev/stats";
```

Then follow the widget steps in the main [README](../README.md#6-set-up-the-iphone-widget).

---

## Verifying it works

1. **Webhook delivery:** push a commit to any repo. In the GitHub App settings →
   **Advanced** tab → **Recent Deliveries**, you should see a `push` delivery
   with a `202` response. You can **Redeliver** any event to re-test.
2. **Live logs:** run `npx wrangler tail` in `worker/` and push — you'll see the
   request hit the Worker.
3. **Stats:** `curl .../stats` should reflect the new commit within a second or
   two of the push.

---

## How freshness actually behaves

- **Data** updates within ~1–3 seconds of a push (webhook → recompute → KV).
- **The widget face** only updates when iOS refreshes it or when you tap it —
  iOS controls widget timing. Tapping always pulls the latest. This is an iOS
  limitation, not a pipeline one.
- **Across midnight with no new commits**, the Worker still rolls "today" back
  to 0 and advances the bank correctly — the time math is computed on read, so
  no push is needed for the date to roll over.

## Notes & edge cases

- **No bot commits.** Unlike a cron job, the Worker writes to KV, not git — it
  never commits to any repo.
- **Missed webhooks self-heal.** GitHub retries failed deliveries. If one is
  ever lost for good, the next push recomputes the true total from scratch (the
  Worker is stateless w.r.t. the count). You can also force a recompute with
  `GET /stats?refresh=1`.
- **What counts as a commit:** GitHub's `totalCommitContributions` — same rule
  as the green contribution graph.
- **Cost:** Cloudflare's free tier (100k requests/day) and GitHub Apps are free.
