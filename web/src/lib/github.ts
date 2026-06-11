// GitHub commit counting + the bank math.
// "Commits" == GitHub's totalCommitContributions (the green-graph rule).

const GQL_ENDPOINT = "https://api.github.com/graphql";
const DAY_MS = 86_400_000;
const CHUNK_MS = 364 * DAY_MS; // contributionsCollection caps ranges at 1 year

export interface RawCounts {
  cumulativeActual: number;
  todayCommits: number;
  computedForDate: string; // YYYY-MM-DD in the user's tz
  updatedAt: string; // ISO
}

export interface Stats {
  generatedAt: string;
  servedAt: string;
  timezone: string;
  username: string;
  dailyTarget: number;
  startDate: string;
  daysElapsed: number;
  today: { commits: number; target: number; remaining: number; metGoal: boolean };
  cumulative: {
    actual: number;
    expected: number;
    bank: number;
    bankInDays: number;
    ahead: boolean;
  };
}

// --- timezone helpers (full ICU available in Node/Vercel) ------------------

function tzOffsetMs(instant: Date, tz: string): number {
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

function localMidnightUTC(cal: string, tz: string): Date {
  const [y, m, d] = cal.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  return new Date(guess - tzOffsetMs(new Date(guess), tz));
}

function calInTz(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instant);
}

// --- GitHub GraphQL --------------------------------------------------------

async function commitsInRange(
  token: string,
  login: string,
  fromISO: string,
  toISO: string,
): Promise<number> {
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
      "User-Agent": "commit-clock",
    },
    body: JSON.stringify({ query, variables: { login, from: fromISO, to: toISO } }),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  if (data.errors) throw new Error("GraphQL: " + JSON.stringify(data.errors));
  if (!data.data?.user) throw new Error(`user "${login}" not found or token lacks access`);
  return data.data.user.contributionsCollection.totalCommitContributions as number;
}

async function commitsAcross(
  token: string,
  login: string,
  fromInstant: Date,
  toInstant: Date,
): Promise<number> {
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

// --- public API ------------------------------------------------------------

export async function computeRaw(
  token: string,
  login: string,
  startCal: string,
  tz: string,
): Promise<RawCounts> {
  const now = new Date();
  const todayCal = calInTz(now, tz);
  const todayStart = localMidnightUTC(todayCal, tz);

  let startInstant = localMidnightUTC(startCal, tz);
  if (startInstant > now) startInstant = todayStart;

  const cumulativeActual = await commitsAcross(token, login, startInstant, now);
  const todayCommits = await commitsInRange(
    token, login, todayStart.toISOString(), now.toISOString(),
  );

  return {
    cumulativeActual,
    todayCommits,
    computedForDate: todayCal,
    updatedAt: now.toISOString(),
  };
}

// Turn stored raw counts into widget-facing stats, computed against the
// CURRENT clock so the day rolls over correctly without a new push.
export function presentation(
  raw: RawCounts,
  target: number,
  startCal: string,
  tz: string,
  username: string,
): Stats {
  const now = new Date();
  const todayCal = calInTz(now, tz);

  const daysElapsed = Math.max(
    1,
    Math.floor(
      (Date.parse(todayCal + "T00:00:00Z") - Date.parse(startCal + "T00:00:00Z")) / DAY_MS,
    ) + 1,
  );

  const todayCommits = raw.computedForDate === todayCal ? raw.todayCommits : 0;
  const expected = target * daysElapsed;
  const bank = raw.cumulativeActual - expected;

  return {
    generatedAt: raw.updatedAt,
    servedAt: now.toISOString(),
    timezone: tz,
    username,
    dailyTarget: target,
    startDate: startCal,
    daysElapsed,
    today: {
      commits: todayCommits,
      target,
      remaining: Math.max(0, target - todayCommits),
      metGoal: todayCommits >= target,
    },
    cumulative: {
      actual: raw.cumulativeActual,
      expected,
      bank,
      bankInDays: Math.round((bank / target) * 10) / 10,
      ahead: bank >= 0,
    },
  };
}
