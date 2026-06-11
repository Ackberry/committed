import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { recomputeForUser } from "@/lib/stats";

export const runtime = "nodejs";

// GitHub redirects here after the user installs the GitHub App
// (App "Setup URL"): /api/github/setup?installation_id=123&setup_action=install
export async function GET(req: Request) {
  const url = new URL(req.url);
  const installationId = url.searchParams.get("installation_id");
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;

  if (userId && installationId) {
    await prisma.user
      .update({ where: { id: userId }, data: { installationId } })
      .catch(() => {});
    // Populate stats immediately so the dashboard isn't empty pre-first-push.
    await recomputeForUser(userId).catch(() => {});
  }

  return Response.redirect(new URL("/", url.origin));
}
