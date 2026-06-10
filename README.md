# Commit Clock

Track your GitHub commits against a daily target and see how far **ahead** or
**behind** you are — on an iPhone home-screen widget.

A scheduled **GitHub Action** computes your stats and publishes a small
`data/stats.json`. A **Scriptable** widget on your phone reads that JSON. Your
GitHub token lives in GitHub Actions secrets — never on your phone.

```
GitHub GraphQL API  ──►  GitHub Action (every 2h)  ──►  data/stats.json  ──►  Scriptable widget
   (commit counts)        scripts/compute-stats.mjs      (committed to repo)      (your iPhone)
```

## What it shows

- **Today** — commits made today vs. your daily target, with a progress bar.
- **Bank** — your running surplus/deficit. Target 5/day, did 8 today → `+3`,
  carried forward. The big number is total commits ahead (green) or behind (red)
  of pace since your start date.

The "bank" is recomputed from scratch every run, so a missed run never corrupts
the total — it just catches up next time.

---

## Setup

### 1. Put this on GitHub

Create a repo named `git-commit-clock` (public is simplest — see note in step 5)
and push these files to it.

```sh
git init
git add .
git commit -m "Initial commit: commit clock"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/git-commit-clock.git
git push -u origin main
```

### 2. Edit `config.json`

```json
{
  "githubUsername": "YOUR_GITHUB_USERNAME",
  "dailyTarget": 5,
  "startDate": "2026-06-10",
  "timezone": "America/New_York"
}
```

- **dailyTarget** — commits per day you're aiming for.
- **startDate** — when the bank starts counting (`YYYY-MM-DD`).
- **timezone** — an [IANA name](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones)
  (e.g. `America/New_York`, `Europe/London`). Decides when "today" rolls over.

### 3. Create a Personal Access Token (PAT)

GitHub → **Settings → Developer settings → Personal access tokens → Tokens (classic)**
→ **Generate new token (classic)**:

- Scope: **`read:user`** (required).
- Also tick **`repo`** if you want commits to your **private** repos counted.

Copy the token.

### 4. Add the token as a repo secret

Your repo → **Settings → Secrets and variables → Actions → New repository secret**:

- Name: **`GH_PAT`**
- Value: the token from step 3.

### 5. Run the Action

Repo → **Actions** tab → enable workflows if prompted → **Update commit stats**
→ **Run workflow**. It will compute your stats and commit `data/stats.json`.

> **Public vs private repo:** a *public* repo's `raw.githubusercontent.com` URL
> is readable by the widget with no auth — easiest. If you keep the repo
> private, the raw URL requires a token and the widget won't be able to read it
> without extra work; publish to a public [Gist](https://gist.github.com)
> instead and point `RAW_URL` there.

After the first run, your stats live at:

```
https://raw.githubusercontent.com/YOUR_GITHUB_USERNAME/git-commit-clock/main/data/stats.json
```

### 6. Set up the iPhone widget

1. Install **[Scriptable](https://apps.apple.com/app/scriptable/id1405459188)**
   (free) from the App Store.
2. Open Scriptable, tap **+**, paste the contents of
   [`widget/commit-clock.js`](widget/commit-clock.js), and name it
   **Commit Clock**.
3. Edit the `RAW_URL` constant at the top to your raw URL from step 5.
4. Tap ▶ to preview it in-app.
5. Home screen → long-press → **+** → **Scriptable** → add a **Small** or
   **Medium** widget → long-press the widget → **Edit Widget** →
   **Script: Commit Clock**.

Tapping the widget opens your GitHub profile. It refreshes roughly every 30
minutes (iOS controls exact widget timing).

---

## Notes

- **What counts as a commit:** GitHub's `totalCommitContributions` — the same
  rule as the green contribution graph (commits to the default/`gh-pages`
  branches of repos you own or have contributed to). It does **not** count
  issues, PRs, or reviews.
- **Adjust the schedule:** edit the `cron` in
  [`.github/workflows/update-stats.yml`](.github/workflows/update-stats.yml).
  Scheduled Actions can be delayed several minutes under load.
- **Test locally:** `GH_PAT=ghp_xxx node scripts/compute-stats.mjs`
  (requires Node 20+).
