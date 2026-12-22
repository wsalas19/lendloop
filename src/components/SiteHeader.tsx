"use client";

import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated } from "convex/react";
import { ArrowRightIcon, LoopMark } from "@/components/icons";
import { SignInCta } from "@/components/SignInCta";
import { buttonClasses } from "@/components/ui/Button";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-lg" aria-label="LendLoop home">
      <LoopMark className="h-8 w-8 text-brand" />
      <span className="text-lg font-semibold tracking-tight text-ink">LendLoop</span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Brand />
        <div className="flex items-center gap-2">
          <Unauthenticated>
            <SignInCta variant="ghost" size="sm" className="hidden sm:inline-flex">
              Sign in
            </SignInCta>
            <SignInCta variant="primary" size="sm" className="sm:hidden">
              Sign in
            </SignInCta>
          </Unauthenticated>
          <Authenticated>
            <Link href="/dashboard" className={buttonClasses("primary", "sm")}>
              Open dashboard
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
            <UserButton />
          </Authenticated>
        </div>
      </div>
    </header>
  );
}
