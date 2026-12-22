import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import Link from "next/link";
import { LoopMark } from "@/components/icons";

export const metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(55%_50%_at_50%_0%,#dcefe6_0%,transparent_70%)]"
        aria-hidden="true"
      />
      <Link href="/" className="mb-6 flex items-center gap-2.5 rounded-lg" aria-label="Back to LendLoop home">
        <LoopMark className="h-9 w-9 text-brand" />
        <span className="text-xl font-semibold tracking-tight text-ink">LendLoop</span>
      </Link>
      <p className="mb-6 max-w-sm text-center text-sm text-muted">
        Join your neighbourhood&apos;s tool library. Borrow what you need, lend what you don&apos;t.
      </p>
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-line bg-surface p-2 shadow-xl shadow-ink/5">
        <Suspense fallback={<div className="flex h-96 items-center justify-center text-sm text-muted">Loading sign up…</div>}>
          <SignUp />
        </Suspense>
      </div>
      <p className="mt-6 text-xs text-muted">
        Protected by Clerk. LendLoop never sees your password.
      </p>
    </div>
  );
}
