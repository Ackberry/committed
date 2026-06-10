# Commit Clock

Tracks GitHub commits against a daily target and surfaces a running
ahead/behind "bank" on an iPhone widget.

## Architecture

- `scripts/compute-stats.mjs` — Node 20 ESM script. Queries the GitHub GraphQL
  API (`contributionsCollection.totalCommitContributions`) for today's commits
  and cumulative commits since `startDate`, computes the bank, writes
  `data/stats.json`. Stateless — recomputes the full bank each run. Needs env
  `GH_PAT` (token with `read:user`, plus `repo` for private-repo commits).
- `.github/workflows/update-stats.yml` — runs the script every 2h + on demand,
  commits `data/stats.json` back to the repo as `github-actions[bot]`.
- `widget/commit-clock.js` — Scriptable (iOS) widget. Reads the published
  `data/stats.json` via its raw URL, renders today's progress + the bank.
  Caches last good response. Edit its `RAW_URL` constant per-install.
- `config.json` — user settings: `githubUsername`, `dailyTarget`, `startDate`,
  `timezone` (IANA). Echoed into `stats.json` so the widget can display them.
- `data/stats.json` — generated output (sample committed so the widget renders
  before the first Action run).

## Conventions / gotchas

- "Commits" == GitHub `totalCommitContributions` (same as the green graph), not
  issues/PRs/reviews.
- `timezone` decides when "today" rolls over; midnight is computed as a UTC
  instant via `Intl.DateTimeFormat`.
- GraphQL caps `contributionsCollection` ranges at 1 year; the script walks
  long ranges in <=364-day chunks.
- Bot commits to the repo do NOT count toward the user's contribution graph, so
  they don't inflate the stats.
- Repo should be **public** so the widget can read the raw URL without auth (or
  publish to a public Gist).

See `README.md` for full setup.
