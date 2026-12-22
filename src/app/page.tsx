"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Authenticated, Unauthenticated } from "convex/react";
import { api } from "@convex/_generated/api";
import { SiteHeader } from "@/components/SiteHeader";
import { SignInCta } from "@/components/SignInCta";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, Skeleton } from "@/components/ui/States";
import { Pagination } from "@/components/ui/Pagination";
import { Illustration, hasIllustration } from "@/components/Illustration";
import { useKeptData, usePage } from "@/lib/usePage";
import {
  ArrowRightIcon,
  BoxIcon,
  CalendarIcon,
  CheckIcon,
  InboxIcon,
  LoopMark,
  ShieldCheckIcon,
  SparklesIcon,
} from "@/components/icons";
import { categoryLabel } from "@shared/categories";

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Hero />
        <AvailableTools />
        <HowItWorks />
        <CallToAction />
      </main>
      <footer className="border-t border-line bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <LoopMark className="h-5 w-5 text-brand" />
            <span className="font-semibold text-ink">LendLoop</span>
            <span className="text-muted">— Borrow what you need. Lend what you don&apos;t.</span>
          </div>
          <p className="text-xs">Neighbourhood tool library · Next.js, Convex, Clerk &amp; n8n</p>
        </div>
      </footer>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_60%_at_70%_0%,#dcefe6_0%,transparent_70%)]"
        aria-hidden="true"
      />
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8 lg:px-8 lg:pb-24 lg:pt-24">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-brand/15 bg-brand-soft px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink">
            <SparklesIcon className="h-3.5 w-3.5" />
            Neighbourhood tool library
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.06] tracking-tight text-ink sm:text-5xl lg:text-6xl">
            Borrow what you need.
            <br />
            <span className="text-brand">Lend what you don&apos;t.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
            The drill you use twice a year. The tent that lives in the closet. The stand mixer for
            one birthday a year. LendLoop helps neighbours share the things they already own — with
            clear availability, simple requests, and reminders that run themselves.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Unauthenticated>
              <SignInCta size="md" className="h-11 px-5 text-base">
                Sign in to lend or borrow
                <ArrowRightIcon className="h-4 w-4" />
              </SignInCta>
            </Unauthenticated>
            <Authenticated>
              <Link href="/dashboard" className={buttonClasses("primary", "md", "h-11 px-5 text-base")}>
                Open your dashboard
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            </Authenticated>
            <a href="#available-tools" className={buttonClasses("secondary", "md", "h-11 px-5 text-base")}>
              Browse available tools
            </a>
          </div>
          <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            {["Free to use", "You approve every request", "Automated lending reminders"].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <CheckIcon className="h-4 w-4 text-brand" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto mt-2 w-full max-w-md sm:max-w-lg lg:mt-0" aria-hidden="true">
          <div className="absolute -inset-8 -z-10 rounded-[3rem] bg-brand-soft/70 blur-2xl" />
          {hasIllustration("hero-neighbours") ? (
            <div className="relative aspect-square w-full">
              <Illustration
                name="hero-neighbours"
                sizes="(max-width: 1024px) 92vw, 520px"
                priority
              />
            </div>
          ) : (
            <div className="relative rotate-1 rounded-3xl border border-line bg-surface p-6 shadow-xl shadow-ink/5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <LoopMark className="h-5 w-5 text-brand" />
                  How a loan loops
                </div>
                <Badge tone="green">Live</Badge>
              </div>
              <ol className="mt-5 space-y-3">
                {[
                  { icon: <BoxIcon className="h-4 w-4" />, title: "List a tool", copy: "Name, category, condition, a line or two." },
                  { icon: <CalendarIcon className="h-4 w-4" />, title: "A neighbour requests dates", copy: "Overlapping approved loans are blocked." },
                  { icon: <InboxIcon className="h-4 w-4" />, title: "You approve or decline", copy: "They get an email the moment you decide." },
                  { icon: <CheckIcon className="h-4 w-4" />, title: "Return it, lend again", copy: "Mark returned and it's back on the board." },
                ].map((step, index) => (
                  <li key={step.title} className="flex items-center gap-3 rounded-2xl border border-line/80 bg-paper/60 px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                      {step.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">
                        <span className="mr-1.5 text-brand">{index + 1}.</span>
                        {step.title}
                      </p>
                      <p className="text-xs text-muted">{step.copy}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="absolute -bottom-5 -left-3 flex -rotate-2 items-center gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3 shadow-lg shadow-ink/5 sm:-left-6">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sun-soft text-sun">
              <CalendarIcon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-ink">Overdue reminder sent</p>
              <p className="text-[11px] text-muted">Automated daily check via n8n</p>
            </div>
          </div>
          <div className="absolute -right-2 -top-4 flex rotate-3 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-brand-ink shadow-lg shadow-ink/5 sm:-right-4">
            <ShieldCheckIcon className="h-4 w-4 text-brand" />
            Trusted Lender
          </div>
        </div>
      </div>
    </section>
  );
}

function AvailableTools() {
  return (
    <section id="available-tools" className="scroll-mt-20 border-y border-line bg-surface/70">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Available now</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Tools on the board
            </h2>
            <p className="mt-1.5 max-w-xl text-sm text-muted sm:text-base">
              A live, read-only view of tools that are free to borrow right now. Sign in to see
              condition, descriptions and who&apos;s lending.
            </p>
          </div>
        </div>
        <ErrorBoundary
          fallbackTitle="Couldn't load available tools"
          fallbackDescription="The board is temporarily unreachable. Please refresh in a moment."
        >
          <PublicToolList />
        </ErrorBoundary>
      </div>
    </section>
  );
}

function PublicToolList() {
  const { page, setPage, anchorRef } = usePage();
  const { data, isStale } = useKeptData(useQuery(api.tools.listPublic, { page }));

  if (data === undefined) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading available tools">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-start justify-between">
              <Skeleton className="h-11 w-11" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <Skeleton className="mt-8 h-5 w-2/3" />
            <Skeleton className="mt-2.5 h-4 w-1/3" />
          </div>
        ))}
      </div>
    );
  }

  const staleClass = isStale ? "opacity-60" : "opacity-100";

  return (
    <div ref={anchorRef} className="scroll-mt-24">
      <p
        className={`mb-4 text-sm text-muted transition-opacity ${staleClass}`}
        data-testid="public-tool-count"
        aria-busy={isStale || undefined}
      >
        {data.totalItems} {data.totalItems === 1 ? "tool" : "tools"} available
      </p>
      {data.items.length === 0 ? (
        <EmptyState
          icon={<BoxIcon className="h-6 w-6" />}
          illustration="empty-toolbox"
          title="No tools are available right now"
          description="Everything on the board is either borrowed or not listed yet. Check back soon — or sign in to share the first tool."
        />
      ) : (
        <ul
          key={data.page}
          className={`grid animate-fade-up gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${staleClass}`}
          data-testid="public-tool-list"
          aria-busy={isStale || undefined}
        >
          {data.items.map((tool, index) => (
            <li key={`${tool.name}-${tool.category}-${index}`}>
              <article
                className="group flex h-full flex-col gap-6 rounded-2xl border border-line bg-surface p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-md"
                data-testid="public-tool-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <CategoryIcon category={tool.category} />
                  </span>
                  <Badge tone="green">Available</Badge>
                </div>
                <div>
                  <h3 className="text-lg font-semibold tracking-tight text-ink">{tool.name}</h3>
                  <p className="mt-1 text-sm font-medium text-muted">{categoryLabel(tool.category)}</p>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
    </div>
  );
}

function HowItWorks() {
  const steps = [
    {
      illustration: "step-list",
      icon: <BoxIcon className="h-5 w-5" />,
      title: "1. List what you own",
      copy: "Add a tool with its category, condition and a short description. You stay in control of every request.",
    },
    {
      illustration: "step-request",
      icon: <CalendarIcon className="h-5 w-5" />,
      title: "2. Request and approve",
      copy: "Neighbours ask for a date range. LendLoop blocks overlaps, so an approved tool can never be double-booked.",
    },
    {
      illustration: "step-return",
      icon: <CheckIcon className="h-5 w-5" />,
      title: "3. Lend, return, repeat",
      copy: "Updates arrive by email, overdue loans get automatic reminders, and the tool goes straight back on the board.",
    },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">How it works</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          A lending library that fits your street
        </h2>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {steps.map((step) => (
          <div key={step.title} className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
            {hasIllustration(step.illustration) ? (
              <div className="relative mb-2 h-48 w-full sm:h-52">
                <Illustration
                  name={step.illustration}
                  sizes="(max-width: 768px) 90vw, 360px"
                />
              </div>
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                {step.icon}
              </span>
            )}
            <h3 className="mt-3 text-base font-semibold text-ink">{step.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{step.copy}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
      <div className="relative overflow-hidden rounded-3xl bg-brand px-6 py-12 text-white sm:px-12 sm:py-14">
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl"
          aria-hidden="true"
        />
        <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Something in your garage could help a neighbour this weekend.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/80 sm:text-base">
              Join LendLoop, list a tool in under a minute, and let the board handle availability
              and updates for you.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Unauthenticated>
              <SignInCta
                variant="secondary"
                className="h-11 border-transparent bg-white px-5 text-base text-brand-ink hover:bg-brand-soft"
              >
                Sign in to lend or borrow
                <ArrowRightIcon className="h-4 w-4" />
              </SignInCta>
            </Unauthenticated>
            <Authenticated>
              <Link
                href="/dashboard"
                className={buttonClasses("secondary", "md", "h-11 border-transparent bg-white px-5 text-base text-brand-ink hover:bg-brand-soft")}
              >
                Open your dashboard
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            </Authenticated>
          </div>
        </div>
      </div>
    </section>
  );
}
