// Commit Clock — Cloudflare Worker
// ----------------------------------------------------------------------------
// Routes:
//   POST /webhook        GitHub App push events -> recompute counts -> KV
//   GET  /stats          serve the latest stats JSON (what the widget reads)
//   GET  /stats?refresh=1 force a fresh recompute (optional, see REFRESH_TOKEN)
//
// Bindings (see wrangler.toml):
//   env.STATS                  KV namespace (stores raw commit counts)
//   env.GITHUB_USERNAME        your login
//   env.DAILY_TARGET           commits/day target (string, parsed to number)
//   env.START_DATE             "YYYY-MM-DD" when the bank starts counting
//   env.TIMEZONE               IANA tz, e.g. "America/New_York"
// Secrets (wrangler secret put ...):
//   env.GH_PAT                 GitHub PAT with read:user (+ repo for private)
//   env.GITHUB_WEBHOOK_SECRET  the GitHub App's webhook secret
//   env.REFRESH_TOKEN          optional: required for GET /stats?refresh=1
// ----------------------------------------------------------------------------

const GQL_ENDPOINT = "https://api.github.com/graphql";
const DAY_MS = 86_400_000;
const CHUNK_MS = 364 * DAY_MS; // GraphQL contributionsCollection caps ranges at 1 year
const KV_KEY = "raw";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/webhook") {
      return handleWebhook(request, env, ctx);
    }
    if (request.method === "GET" && url.pathname === "/stats") {
      return handleStats(env, url);
    }
    if (url.pathname === "/") {
      return new Response(
        "Commit Clock worker is live.\nRoutes: POST /webhook, GET /stats\n",
        { status: 200, headers: { "content-type": "text/plain" } },
      );
    }
    return new Response("Not found", { status: 404 });
  },
};

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

async function handleWebhook(request, env, ctx) {
  const body = await request.text();
  const sig = request.headers.get("x-hub-signature-256") || "";

  const valid = await verifySignature(body, sig, env.GITHUB_WEBHOOK_SECRET);
  if (!valid) return new Response("invalid signature", { status: 401 });

  const event = request.headers.get("x-github-event");
  if (event === "ping") return new Response("pong", { status: 200 });
  if (event !== "push") return new Response("ignored (not a push)", { status: 200 });

  // Respond fast so GitHub doesn't time out / retry; do the recompute after.
  ctx.waitUntil(recomputeAndStore(env));
  return new Response("accepted", { status: 202 });
}

async function handleStats(env, url) {
  const force = url.searchParams.get("refresh") === "1";

  if (force && env.REFRESH_TOKEN) {
    if (url.searchParams.get("token") !== env.REFRESH_TOKEN) {
      return new Response("forbidden", { status: 403 });
    }
  }

  let raw = await env.STATS.get(KV_KEY, "json");
  if (!raw || force) {
    try {
      raw = await recomputeAndStore(env);
    } catch (e) {
      return json({ error: String(e.message || e) }, 500);
    }
  }

  return json(presentation(raw, env));
}

// ---------------------------------------------------------------------------
// Recompute: query GitHub, store raw counts in KV
// ---------------------------------------------------------------------------

async function recomputeAndStore(env) {
  const tz = env.TIMEZONE;
  const username = env.GITHUB_USERNAME;
  const startDate = env.START_DATE;
  const token = env.GH_PAT;

  const now = new Date();
  const todayCal = calInTz(now, tz);
  const todayStart = localMidnightUTC(todayCal, tz);

  let startInstant = localMidnightUTC(startDate, tz);
  if (startInstant > now) startInstant = todayStart;

  const cumulativeActual = await commitsAcross(token, username, startInstant, now);
  const todayCommits = await commitsInRange(
    token,
    username,
    todayStart.toISOString(),
    now.toISOString(),
  );

  const raw = {
    cumulativeActual,
    todayCommits,
    computedForDate: todayCal, // so /stats can reset "today" after midnight
    updatedAt: now.toISOString(),
  };
  await env.STATS.put(KV_KEY, JSON.stringify(raw));
  return raw;
}

// Turn stored raw counts into the widget-facing stats, computed against the
// CURRENT clock. The commit count only changes on push (every push recomputes),
// so the stored cumulative is always current; the time-dependent fields
// (daysElapsed, expected, bank, today reset) are derived fresh on every read.
function presentation(raw, env) {
  const tz = env.TIMEZONE;
  const target = Number(env.DAILY_TARGET);
  const startDate = env.START_DATE;

  const now = new Date();
  const todayCal = calInTz(now, tz);

  const daysElapsed = Math.max(
    1,
    Math.floor(
      (Date.parse(todayCal + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / DAY_MS,
    ) + 1,
  );

  // If the stored snapshot is from an earlier day, today's count is 0 until the
  // next push refreshes it.
  const todayCommits = raw.computedForDate === todayCal ? raw.todayCommits : 0;
  const cumulativeActual = raw.cumulativeActual;
  const expected = target * daysElapsed;
  const bank = cumulativeActual - expected;

  return {
    generatedAt: raw.updatedAt,
    servedAt: now.toISOString(),
    timezone: tz,
    username: env.GITHUB_USERNAME,
    dailyTarget: target,
    startDate,
    daysElapsed,
    today: {
      commits: todayCommits,
      target,
      remaining: Math.max(0, target - todayCommits),
      metGoal: todayCommits >= target,
    },
    cumulative: {
      actual: cumulativeActual,
      expected,
      bank,
      bankInDays: Math.round((bank / target) * 10) / 10,
      ahead: bank >= 0,
    },
  };
}

// ---------------------------------------------------------------------------
// GitHub GraphQL
// ---------------------------------------------------------------------------

async function commitsInRange(token, login, fromISO, toISO) {
  const query = `
    query($login:String!, $from:DateTime!, $to:DateTime!) {
      user(login:$login) {
        contributionsCollection(from:$from, to:$to) {
          totalCommitContributions
        }
      }
    }`;
  const res = await fetch(GQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "commit-clock-worker",
    },
    body: JSON.stringify({ query, variables: { login, from: fromISO, to: toISO } }),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  if (data.errors) throw new Error("GraphQL: " + JSON.stringify(data.errors));
  if (!data.data?.user) throw new Error(`user "${login}" not found or token lacks access`);
  return data.data.user.contributionsCollection.totalCommitContributions;
}

async function commitsAcross(token, login, fromInstant, toInstant) {
  let total = 0;
  let from = fromInstant.getTime();
  const end = toInstant.getTime();
  while (from < end) {
    const to = Math.min(from + CHUNK_MS, end);
    total += await commitsInRange(
      token,
      login,
      new Date(from).toISOString(),
      new Date(to).toISOString(),
    );
    from = to + 1; // +1ms so chunk boundaries don't double-count
  }
  return total;
}

// ---------------------------------------------------------------------------
// Webhook signature (HMAC-SHA256, constant-time compare)
// ---------------------------------------------------------------------------

async function verifySignature(body, header, secret) {
  if (!secret || !header.startsWith("sha256=")) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  const expected =
    "sha256=" +
    [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(expected, header);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------------------------------------------------------------------------
// Timezone helpers (Workers ship full ICU, so Intl timeZone works)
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

function localMidnightUTC(cal, tz) {
  const [y, m, d] = cal.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  return new Date(guess - tzOffsetMs(new Date(guess), tz));
}

function calInTz(instant, tz) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instant);
}

// ---------------------------------------------------------------------------

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    },
  });
}
