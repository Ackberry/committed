import type { NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import crypto from "crypto";
import { prisma } from "./db";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database" },
  providers: [
    GitHubProvider({
      clientId: process.env.GITHUB_OAUTH_CLIENT_ID!,
      clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET!,
      // read:user is enough for public commit counts. Add "repo" to also count
      // commits to private repos (broader permission — opt in if you need it).
      authorization: { params: { scope: "read:user" } },
    }),
  ],
  callbacks: {
    async session({ session, user }) {
      if (session.user) (session.user as { id?: string }).id = user.id;
      return session;
    },
  },
  events: {
    // Backfill GitHub identity + ensure a widget key exists.
    async signIn({ user, profile }) {
      const p = (profile ?? {}) as { id?: number | string; login?: string };
      const existing = await prisma.user.findUnique({ where: { id: user.id } });
      await prisma.user
        .update({
          where: { id: user.id },
          data: {
            githubId: p.id != null ? String(p.id) : undefined,
            githubLogin: p.login ?? undefined,
            widgetKey: existing?.widgetKey ?? crypto.randomBytes(16).toString("hex"),
          },
        })
        .catch(() => {});
    },
  },
};
