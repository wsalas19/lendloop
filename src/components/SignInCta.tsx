"use client";

import { SignInButton } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { buttonClasses, type ButtonSize, type ButtonVariant } from "@/components/ui/Button";

/**
 * A styled button wired to Clerk's sign-in flow. Clerk clones the single child
 * button and attaches the redirect handler, so styling stays ours.
 */
export function SignInCta({
  children,
  variant = "primary",
  size = "md",
  className = "",
  fallbackRedirectUrl = "/dashboard",
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  fallbackRedirectUrl?: string;
}) {
  return (
    <SignInButton mode="redirect" forceRedirectUrl={fallbackRedirectUrl} fallbackRedirectUrl={fallbackRedirectUrl}>
      <button type="button" className={buttonClasses(variant, size, className)}>
        {children}
      </button>
    </SignInButton>
  );
}
