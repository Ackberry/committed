import { prisma } from "@/lib/db";
import { present, recomputeForUser } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS = {
  "content-type": "application/json",
  "access-control-allow-origin": "*",
  "cache-control": "no-store",
};

// The iOS widget calls this: GET /api/stats?key=<widgetKey>
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (!key) {
    return new Response(JSON.stringify({ error: "missing key" }), { status: 400, headers: CORS });
  }

  let user = await prisma.user.findUnique({ where: { widgetKey: key } });
  if (!user) {
    return new Response(JSON.stringify({ error: "invalid key" }), { status: 404, headers: CORS });
  }

  // First-ever read (no cached counts yet): compute on demand.
  if (user.rawUpdatedAt == null) {
    await recomputeForUser(user.id).catch(() => {});
    user = (await prisma.user.findUnique({ where: { id: user.id } })) ?? user;
  }

  return new Response(JSON.stringify(present(user), null, 2), { status: 200, headers: CORS });
}
