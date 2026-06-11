// Commit Clock — Scriptable widget (display only)
// ----------------------------------------------------------------------------
// 1. Install the free "Scriptable" app from the iOS App Store.
// 2. Sign in at the Commit Clock website, connect GitHub, and copy your
//    personal stats URL from the dashboard.
// 3. Open Scriptable, tap "+", paste this file in, name it "Commit Clock",
//    and set STATS_URL below to that personal URL.
// 4. Long-press your home screen -> "+" -> Scriptable -> add a Small or Medium
//    widget -> Edit Widget -> Script: "Commit Clock".
//
// Your target and start date are set on the website. This widget only displays.
// Tapping it opens your dashboard. It caches the last good response so it still
// shows something if the network hiccups.
// ----------------------------------------------------------------------------

const STATS_URL = "https://YOUR-APP.vercel.app/api/stats?key=YOUR_WIDGET_KEY";

// --- palette (GitHub dark) --------------------------------------------------
const BG = new Color("#0d1117");
const FG = new Color("#e6edf3");
const MUTED = new Color("#7d8590");
const TRACK = new Color("#21262d");
const GREEN = new Color("#3fb950");
const RED = new Color("#f85149");
const ACCENT = new Color("#58a6ff");

// ----------------------------------------------------------------------------

function siteOrigin() {
  // Derive the dashboard URL from STATS_URL so tapping the widget opens it.
  const m = STATS_URL.match(/^(https?:\/\/[^/]+)/);
  return m ? m[1] : STATS_URL;
}

async function getStats() {
  const fm = FileManager.local();
  const cachePath = fm.joinPath(fm.cacheDirectory(), "commit-clock.json");
  try {
    const req = new Request(`${STATS_URL}&t=${Date.now()}`); // bust any cache
    req.timeoutInterval = 12;
    const data = await req.loadJSON();
    if (data && data.error) throw new Error(data.error);
    fm.writeString(cachePath, JSON.stringify(data));
    return { data, stale: false };
  } catch (e) {
    if (fm.fileExists(cachePath)) {
      return { data: JSON.parse(fm.readString(cachePath)), stale: true };
    }
    throw e;
  }
}

function progressBar(fraction, w, h, color) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const r = h / 2;

  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, w, h), r, r);
  ctx.addPath(track);
  ctx.setFillColor(TRACK);
  ctx.fillPath();

  const f = Math.max(0, Math.min(1, fraction));
  if (f > 0) {
    const fw = Math.max(h, w * f);
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, fw, h), r, r);
    ctx.addPath(fill);
    ctx.setFillColor(color);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function buildWidget(data, stale) {
  const medium = config.widgetFamily === "medium";
  const ahead = data.cumulative.ahead;
  const bankColor = ahead ? GREEN : RED;
  const sign = data.cumulative.bank >= 0 ? "+" : "";

  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(14, 16, 14, 16);
  w.url = siteOrigin();
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);

  // header
  const header = w.addStack();
  header.centerAlignContent();
  const title = header.addText("◷ Commit Clock");
  title.font = Font.semiboldSystemFont(12);
  title.textColor = MUTED;
  header.addSpacer();
  if (stale) {
    const dot = header.addText("•");
    dot.font = Font.systemFont(12);
    dot.textColor = RED; // showing cached data
  }

  w.addSpacer(8);

  // big bank number
  const bankRow = w.addStack();
  bankRow.bottomAlignContent();
  const bankText = bankRow.addText(`${sign}${data.cumulative.bank}`);
  bankText.font = Font.boldSystemFont(40);
  bankText.textColor = bankColor;
  bankRow.addSpacer(6);
  const label = bankRow.addText(ahead ? "ahead" : "behind");
  label.font = Font.mediumSystemFont(14);
  label.textColor = MUTED;
  label.leftAlignText();

  const sub = w.addText(
    `${data.cumulative.actual} commits · target ${data.cumulative.expected} (${data.daysElapsed}d)`,
  );
  sub.font = Font.systemFont(11);
  sub.textColor = MUTED;

  w.addSpacer(10);

  // today's progress
  const todayRow = w.addStack();
  todayRow.centerAlignContent();
  const tLabel = todayRow.addText("Today");
  tLabel.font = Font.mediumSystemFont(12);
  tLabel.textColor = FG;
  todayRow.addSpacer();
  const tVal = todayRow.addText(`${data.today.commits} / ${data.today.target}`);
  tVal.font = Font.semiboldSystemFont(12);
  tVal.textColor = data.today.metGoal ? GREEN : FG;

  w.addSpacer(5);

  const barW = medium ? 280 : 130;
  const frac = data.today.target > 0 ? data.today.commits / data.today.target : 0;
  const barColor = data.today.metGoal ? GREEN : ACCENT;
  const bar = w.addImage(progressBar(frac, barW * 2, 14, barColor));
  bar.imageSize = new Size(barW, 7);

  if (medium) {
    w.addSpacer(8);
    const foot = w.addText(
      data.today.metGoal
        ? "Goal met today 🎉"
        : `${data.today.remaining} more to hit today's goal`,
    );
    foot.font = Font.systemFont(11);
    foot.textColor = data.today.metGoal ? GREEN : MUTED;
  }

  w.addSpacer();
  return w;
}

function errorWidget(message) {
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(16, 16, 16, 16);
  w.url = siteOrigin();
  const t = w.addText("◷ Commit Clock");
  t.font = Font.semiboldSystemFont(12);
  t.textColor = MUTED;
  w.addSpacer(6);
  const e = w.addText("Couldn't load stats");
  e.font = Font.boldSystemFont(16);
  e.textColor = RED;
  w.addSpacer(4);
  const m = w.addText(String(message));
  m.font = Font.systemFont(10);
  m.textColor = MUTED;
  return w;
}

// ----------------------------------------------------------------------------

let widget;
try {
  const { data, stale } = await getStats();
  widget = buildWidget(data, stale);
} catch (e) {
  widget = errorWidget(e.message || e);
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  config.widgetFamily === "medium"
    ? await widget.presentMedium()
    : await widget.presentSmall();
}
Script.complete();
