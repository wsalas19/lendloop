"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { UserButton, useClerk } from "@clerk/nextjs";
import { useConvexConnectionState } from "convex/react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { Brand } from "@/components/SiteHeader";
import { RoleBadge, TrustedBadge } from "@/components/status";
import { Spinner } from "@/components/ui/Button";
import {
  BoxIcon,
  InboxIcon,
  LogOutIcon,
  SendIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "@/components/icons";

export interface Profile {
  _id: Id<"users">;
  name: string;
  email: string;
  role: "user" | "admin";
  trustedLender: boolean;
  createdAt: number;
}

interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  exact?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
  { href: "/dashboard", label: "Browse tools", icon: BoxIcon, exact: true },
  { href: "/dashboard/listings", label: "My listings", icon: WrenchIcon },
  { href: "/dashboard/requests", label: "My requests", icon: SendIcon },
  { href: "/dashboard/incoming", label: "Incoming requests", icon: InboxIcon },
];

const ADMIN_NAV: NavItem = {
  href: "/dashboard/admin",
  label: "Admin",
  icon: ShieldCheckIcon,
};

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AppShell({ me, children }: { me: Profile; children: ReactNode }) {
  const pathname = usePathname();
  const connection = useConvexConnectionState();
  const reconnecting = connection.hasEverConnected && !connection.isWebSocketConnected;
  const { openUserProfile, signOut } = useClerk();
  const [signingOut, setSigningOut] = useState(false);
  const items = me.role === "admin" ? [...PRIMARY_NAV, ADMIN_NAV] : PRIMARY_NAV;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut({ redirectUrl: "/" });
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-paper lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div
        className="pointer-events-none absolute inset-y-0 left-0 hidden w-64 border-r border-line bg-surface/70 lg:block"
        aria-hidden="true"
      />
      <aside className="relative hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:px-4 lg:py-5">
        <div className="px-2">
          <Brand href="/dashboard" />
        </div>
        <nav aria-label="Primary" className="mt-8 flex flex-col gap-1">
          {items.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-brand-soft text-brand-ink"
                    : "text-muted hover:bg-ink/5 hover:text-ink"
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-3">
          <div className="rounded-2xl border border-line bg-paper/70 p-3">
            <div className="flex items-center gap-2.5">
              <UserButton />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink" data-testid="profile-name">
                  {me.name}
                </p>
                <button
                  type="button"
                  onClick={() => openUserProfile()}
                  className="block max-w-full truncate text-left text-xs text-muted hover:text-ink hover:underline"
                  title="Manage account"
                >
                  {me.email}
                </button>
              </div>
            </div>
            {me.role === "admin" || me.trustedLender ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <RoleBadge role={me.role} />
                {me.trustedLender ? <TrustedBadge /> : null}
              </div>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-2 px-1">
            <Link
              href="/"
              className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-ink/5 hover:text-ink"
            >
              ← Public page
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
            >
              <LogOutIcon className="h-3.5 w-3.5" />
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      </aside>

      <div className="relative z-10 flex min-h-screen min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur lg:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Brand href="/dashboard" />
            <div className="flex items-center gap-1.5">
              {me.role === "admin" ? <RoleBadge role="admin" /> : null}
              <UserButton />
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-lg p-2 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
              >
                <LogOutIcon className="h-5 w-5" />
              </button>
            </div>
          </div>
          <nav aria-label="Primary mobile" className="flex gap-1 overflow-x-auto px-3 pb-2">
            {items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                    active ? "bg-brand text-white" : "text-muted hover:bg-ink/5 hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </header>

        {reconnecting ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 border-b border-sun/20 bg-sun-soft px-4 py-2 text-xs font-medium text-sun"
          >
            <Spinner className="h-3.5 w-3.5" />
            Reconnecting to live updates…
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
