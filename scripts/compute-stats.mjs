#!/usr/bin/env node
// Computes daily + cumulative commit stats from the GitHub GraphQL API and
// writes them to data/stats.json. Run by the GitHub Action on a schedule.
//
// Requires env var GH_PAT: a GitHub personal access token with `read:user`
// scope (add `repo` if you want commits to PRIVATE repos counted too).
//
// The "bank" is recomputed from scratch every run (stateless), so a missed run
// never corrupts the running total — it just catches up on the next run.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GQL_ENDPOINT = "https://api.github.com/graphql";
const DAY_MS = 86_400_000;
const CHUNK_MS = 364 * DAY_MS; // GraphQL contributionsCollection caps ranges at 1 year

// ---------------------------------------------------------------------------
// Config + auth
// ---------------------------------------------------------------------------

const token = process.env.GH_PAT;
if (!token) {
  console.error("ERROR: GH_PAT environment variable is not set.");
  process.exit(1);
}

const cfg = JSON.parse(readFileSync(`${ROOT}/config.json`, "utf8"));
const { githubUsername, dailyTarget, startDate, timezone } = cfg;

if (!githubUsername || githubUsername === "YOUR_GITHUB_USERNAME") {
  console.error("ERROR: set githubUsername in config.json.");
  process.exit(1);
}
if (!Number.isFinite(dailyTarget) || dailyTarget <= 0) {
  console.error("ERROR: dailyTarget in config.json must be a positive number.");
  process.exit(1);
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
  console.error("ERROR: startDate in config.json must be YYYY-MM-DD.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Timezone helpers — figure out "the user's local midnight" as a UTC instant
// ---------------------------------------------------------------------------

function tzOffsetMs(instant, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(instant).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUTC - instant.getTime();
}

// UTC instant of local midnight for a given "YYYY-MM-DD" calendar date in `tz`.
function localMidnightUTC(cal, tz) {
  const [y, m, d] = cal.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  const off = tzOffsetMs(new Date(guess), tz);
  return new Date(guess - off);
}

// The calendar date ("YYYY-MM-DD") that it currently is in `tz`.
function calInTz(instant, tz) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instant);
}

// ---------------------------------------------------------------------------
// GitHub API
// ---------------------------------------------------------------------------

async function commitsInRange(login, fromISO, toISO) {
  const query = `
    query($login:String!, $from:DateTime!, $to:DateTime!) {
      user(login:$login) {
        contributionsCollection(from:$from, to:$to) {
          totalCommitContributions
          restrictedContributionsCount
        }
      }
    }`;
  const res = await fetch(GQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "git-commit-clock",
    },
    body: JSON.stringify({ query, variables: { login, from: fromISO, to: toISO } }),
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  if (json.errors) {
    throw new Error("GraphQL errors: " + JSON.stringify(json.errors));
  }
  if (!json.data?.user) {
    throw new Error(`User "${login}" not found (or token lacks access).`);
  }
  const c = json.data.user.contributionsCollection;
  return {
    commits: c.totalCommitContributions,
    restricted: c.restrictedContributionsCount,
  };
}

// Sum commits across an arbitrary range by walking it in <=1-year chunks.
async function commitsAcross(login, fromInstant, toInstant) {
  let total = 0;
  let from = fromInstant.getTime();
  const end = toInstant.getTime();
  while (from < end) {
    const to = Math.min(from + CHUNK_MS, end);
    const { commits } = await commitsInRange(
      login,
      new Date(from).toISOString(),
      new Date(to).toISOString(),
    );
    total += commits;
    from = to + 1; // +1ms so chunk boundaries don't double-count
  }
  return total;
}

// ---------------------------------------------------------------------------
// Compute
// ---------------------------------------------------------------------------

const now = new Date();
const todayCal = calInTz(now, timezone);
const todayStart = localMidnightUTC(todayCal, timezone);

let startInstant = localMidnightUTC(startDate, timezone);
if (startInstant > now) startInstant = todayStart; // future start date => start today

// Inclusive day count from startDate through today (in the user's timezone).
const daysElapsed = Math.max(
  1,
  Math.floor(
    (Date.parse(todayCal + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / DAY_MS,
  ) + 1,
);

const cumulativeActual = await commitsAcross(githubUsername, startInstant, now);
const todayCommits = (await commitsInRange(
  githubUsername,
  todayStart.toISOString(),
  now.toISOString(),
)).commits;

const expectedCumulative = dailyTarget * daysElapsed;
const bank = cumulativeActual - expectedCumulative; // + = ahead, - = behind

const stats = {
  generatedAt: now.toISOString(),
  timezone,
  username: githubUsername,
  dailyTarget,
  startDate,
  daysElapsed,
  today: {
    commits: todayCommits,
    target: dailyTarget,
    remaining: Math.max(0, dailyTarget - todayCommits),
    metGoal: todayCommits >= dailyTarget,
  },
  cumulative: {
    actual: cumulativeActual,
    expected: expectedCumulative,
    bank, // commits ahead (+) or behind (-) of pace
    bankInDays: Math.round((bank / dailyTarget) * 10) / 10,
    ahead: bank >= 0,
  },
};

mkdirSync(`${ROOT}/data`, { recursive: true });
writeFileSync(`${ROOT}/data/stats.json`, JSON.stringify(stats, null, 2) + "\n");

console.log("Wrote data/stats.json:");
console.log(JSON.stringify(stats, null, 2));
