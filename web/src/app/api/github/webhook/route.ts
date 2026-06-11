import crypto from "crypto";
import { prisma } from "@/lib/db";
import { recomputeForUser } from "@/lib/stats";

export const runtime = "nodejs";

function verify(body: string, header: string | null, secret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const mac = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(mac);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const body = await req.text();
  const secret = process.env.GITHUB_APP_WEBHOOK_SECRET ?? "";

  if (!verify(body, req.headers.get("x-hub-signature-256"), secret)) {
    return new Response("invalid signature", { status: 401 });
  }

  const event = req.headers.get("x-github-event");
  if (event === "ping") return new Response("pong", { status: 200 });
  if (event !== "push") return new Response("ignored (not a push)", { status: 200 });

  let payload: { installation?: { id?: number } };
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response("bad payload", { status: 400 });
  }

  const installationId = payload.installation?.id != null ? String(payload.installation.id) : null;
  if (!installationId) return new Response("no installation id", { status: 200 });

  const user = await prisma.user.findUnique({ where: { installationId } });
  if (!user) return new Response("no linked user", { status: 200 });

  try {
    await recomputeForUser(user.id);
  } catch (e) {
    return new Response("recompute error: " + (e as Error).message, { status: 500 });
  }

  return new Response("ok", { status: 200 });
}
