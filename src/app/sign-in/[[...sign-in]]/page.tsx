import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import Link from "next/link";
import { LoopMark } from "@/components/icons";
import { Illustration, hasIllustration } from "@/components/Illustration";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(55%_50%_at_50%_0%,#dcefe6_0%,transparent_70%)]"
        aria-hidden="true"
      />
      {hasIllustration("signin-spot") ? (
        <div className="relative mb-4 h-28 w-28 overflow-hidden rounded-[1.75rem] border border-line bg-paper shadow-sm">
          <Illustration name="signin-spot" sizes="112px" className="object-cover" priority />
        </div>
      ) : null}
      <Link href="/" className="flex items-center gap-2.5 rounded-lg" aria-label="Back to LendLoop home">
        <LoopMark className="h-9 w-9 text-brand" />
        <span className="text-xl font-semibold tracking-tight text-ink">LendLoop</span>
      </Link>
      <p className="mt-3 max-w-sm text-center text-sm text-muted">
        Sign in to list a tool, request a borrow, or manage your loans.
      </p>
      <div className="mt-6 w-full max-w-md">
        <Suspense
          fallback={
            <div className="flex h-96 items-center justify-center rounded-2xl border border-line bg-surface text-sm text-muted">
              Loading sign in…
            </div>
          }
        >
          <SignIn />
        </Suspense>
      </div>
      <p className="mt-5 text-xs text-muted">Protected by Clerk. LendLoop never sees your password.</p>
    </div>
  );
}
