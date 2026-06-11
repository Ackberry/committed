import { prisma } from "./db";
import { computeRaw, presentation, type RawCounts, type Stats } from "./github";
import type { User } from "@prisma/client";

function startCal(user: User): string {
  return user.startDate.toISOString().slice(0, 10);
}

export async function getAccessToken(userId: string): Promise<string | null> {
  const account = await prisma.account.findFirst({
    where: { userId, provider: "github" },
  });
  return account?.access_token ?? null;
}

// Query GitHub for this user and cache the raw counts. Returns null if we
// can't (no token / no github login yet).
export async function recomputeForUser(userId: string): Promise<RawCounts | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.githubLogin) return null;

  const token = await getAccessToken(userId);
  if (!token) return null;

  const raw = await computeRaw(token, user.githubLogin, startCal(user), user.timezone);
  await prisma.user.update({
    where: { id: userId },
    data: {
      rawCumulative: raw.cumulativeActual,
      rawToday: raw.todayCommits,
      rawComputedDate: raw.computedForDate,
      rawUpdatedAt: new Date(),
    },
  });
  return raw;
}

// Build the widget-facing stats from whatever raw counts we have cached.
export function present(user: User): Stats {
  const raw: RawCounts = {
    cumulativeActual: user.rawCumulative ?? 0,
    todayCommits: user.rawToday ?? 0,
    computedForDate: user.rawComputedDate ?? "",
    updatedAt: (user.rawUpdatedAt ?? new Date()).toISOString(),
  };
  return presentation(raw, user.dailyTarget, startCal(user), user.timezone, user.githubLogin ?? "");
}
