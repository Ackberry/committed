import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { present, recomputeForUser } from "@/lib/stats";
import { SignInButton, SignOutButton } from "@/components/AuthButtons";
import { CopyField } from "@/components/CopyField";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;

  // ---- Logged out: landing ----
  if (!userId) {
    return (
      <main className="container">
        <div className="topbar">
          <div className="brand">
            <span className="clock">◷</span>Commit Clock
          </div>
        </div>
        <div className="hero">
          <h1>Stay ahead of your commit goal.</h1>
          <p>
            Set a daily commit target, connect your GitHub, and track how far ahead
            (or behind) you are — live on your iPhone home screen.
          </p>
          <SignInButton />
        </div>
      </main>
    );
  }

  // ---- Logged in: refresh + render dashboard ----
  await recomputeForUser(userId).catch(() => {});
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    return (
      <main className="container">
        <p>Account error. <SignOutButton /></p>
      </main>
    );
  }

  const stats = present(user);
  const installed = !!user.installationId;
  const slug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG ?? "";
  const installUrl = `https://github.com/apps/${slug}/installations/new`;
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "";
  const widgetUrl = `${base}/api/stats?key=${user.widgetKey ?? ""}`;
  const startCal = user.startDate.toISOString().slice(0, 10);
  const todayPct = Math.min(100, Math.round((stats.today.commits / Math.max(1, stats.today.target)) * 100));

  return (
    <main className="container">
      <div className="topbar">
        <div className="brand">
          <span className="clock">◷</span>Commit Clock
        </div>
        <div className="small muted">
          @{user.githubLogin} &nbsp; <SignOutButton />
        </div>
      </div>

      {!installed && (
        <div className="notice">
          <h2 style={{ color: "var(--accent)" }}>One step left: connect real-time updates</h2>
          <p className="small" style={{ marginTop: 0 }}>
            Install the GitHub App so a push to any of your repos updates your stats
            instantly. We only read commit counts.
          </p>
          <a className="btn-link" href={installUrl}>Install the GitHub App</a>
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h2>Your bank</h2>
          <div>
            <span className={`bank ${stats.cumulative.ahead ? "ahead" : "behind"}`}>
              {stats.cumulative.bank >= 0 ? "+" : ""}
              {stats.cumulative.bank}
            </span>
            <span className="bank-label">{stats.cumulative.ahead ? "ahead" : "behind"}</span>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            {stats.cumulative.actual} commits vs. target {stats.cumulative.expected} over{" "}
            {stats.daysElapsed} day{stats.daysElapsed === 1 ? "" : "s"}
          </p>
        </div>

        <div className="card">
          <h2>Today</h2>
          <div className="today-num" style={{ color: stats.today.metGoal ? "var(--green)" : "var(--fg)" }}>
            {stats.today.commits} / {stats.today.target}
          </div>
          <div className="bar">
            <span
              style={{
                width: `${todayPct}%`,
                background: stats.today.metGoal ? "var(--green)" : "var(--accent)",
              }}
            />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            {stats.today.metGoal ? "Goal met today 🎉" : `${stats.today.remaining} more to hit today's goal`}
          </p>
        </div>
      </div>

      <div className="section">
        <h2>Goal settings</h2>
        <form className="card" method="post" action="/api/settings">
          <div className="field">
            <label htmlFor="dailyTarget">Daily commit target</label>
            <input id="dailyTarget" name="dailyTarget" type="number" min={1} defaultValue={user.dailyTarget} />
          </div>
          <div className="field">
            <label htmlFor="startDate">Start date (when the bank starts counting)</label>
            <input id="startDate" name="startDate" type="date" defaultValue={startCal} />
          </div>
          <div className="field">
            <label htmlFor="timezone">Timezone (IANA, e.g. America/New_York)</label>
            <input id="timezone" name="timezone" type="text" defaultValue={user.timezone} />
          </div>
          <button className="btn" type="submit">Save</button>
        </form>
      </div>

      <div className="section">
        <h2>Your iPhone widget</h2>
        <div className="card">
          <p className="small muted" style={{ marginTop: 0 }}>
            Your personal stats URL — paste it into the Scriptable widget. Keep it private.
          </p>
          <CopyField value={widgetUrl} />
          <ol className="steps" style={{ marginBottom: 0 }}>
            <li>Install <a href="https://apps.apple.com/app/scriptable/id1405459188">Scriptable</a> (free).</li>
            <li>Add the <code>commit-clock.js</code> script and set <code>STATS_URL</code> to the URL above.</li>
            <li>Add a Scriptable widget to your home screen and pick the Commit Clock script.</li>
          </ol>
        </div>
      </div>
    </main>
  );
}
