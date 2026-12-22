import { Suspense, type ReactNode } from "react";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { FullScreenLoader } from "@/components/ui/States";

/**
 * Server-side gate for every /dashboard route. Unauthenticated requests are
 * redirected to /sign-in before any dashboard markup is sent. Convex still
 * re-verifies the Clerk JWT on every query/mutation, so this is defense in depth.
 */
async function RequireSession({ children }: { children: ReactNode }) {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }
  return <DashboardLayout>{children}</DashboardLayout>;
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<FullScreenLoader label="Checking your session…" />}>
      <RequireSession>{children}</RequireSession>
    </Suspense>
  );
}
