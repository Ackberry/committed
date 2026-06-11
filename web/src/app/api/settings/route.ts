import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { recomputeForUser } from "@/lib/stats";

export const runtime = "nodejs";

// Update the logged-in user's goal config from the dashboard.
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return new Response("unauthorized", { status: 401 });

  const form = await req.formData();
  const data: { dailyTarget?: number; startDate?: Date; timezone?: string } = {};

  const target = parseInt(String(form.get("dailyTarget") ?? ""), 10);
  if (Number.isFinite(target) && target > 0) data.dailyTarget = target;

  const startDate = String(form.get("startDate") ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) data.startDate = new Date(startDate + "T00:00:00Z");

  const tz = String(form.get("timezone") ?? "");
  if (tz) {
    try {
      Intl.DateTimeFormat("en-US", { timeZone: tz }); // validate
      data.timezone = tz;
    } catch {
      /* ignore invalid tz */
    }
  }

  await prisma.user.update({ where: { id: userId }, data });
  await recomputeForUser(userId).catch(() => {});

  // Redirect back to the dashboard (the form posts directly to this route).
  return Response.redirect(new URL("/", req.url), 303);
}
