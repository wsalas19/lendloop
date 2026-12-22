"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, Spinner } from "@/components/ui/Button";
import { Illustration, hasIllustration } from "@/components/Illustration";
import { AlertIcon, LoopMark } from "@/components/icons";

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-ink/8 ${className}`} aria-hidden="true" />;
}

export function FullScreenLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <LoopMark className="h-10 w-10 text-brand" />
      <div className="flex items-center gap-2 text-sm font-medium text-muted" role="status" aria-live="polite">
        <Spinner className="h-4 w-4 text-brand" />
        {label}
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1.5 text-sm leading-relaxed text-muted sm:text-base">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  illustration,
  title,
  description,
  action,
  tone = "neutral",
}: {
  icon?: ReactNode;
  illustration?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  tone?: "neutral" | "error";
}) {
  const illustrationName =
    tone !== "error" && illustration && hasIllustration(illustration) ? illustration : null;
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-14 text-center ${
        tone === "error" ? "border-danger/30 bg-danger-soft/40" : "border-line-strong bg-surface/60"
      }`}
    >
      {illustrationName ? (
        <div className="relative mb-5 h-40 w-40 overflow-hidden rounded-3xl bg-paper shadow-sm ring-1 ring-line/70">
          <Illustration name={illustrationName} sizes="160px" className="object-cover" />
        </div>
      ) : icon ? (
        <div
          className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${
            tone === "error" ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand"
          }`}
          aria-hidden="true"
        >
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "We couldn't load this",
  description = "Something went wrong while talking to the server. Check your connection and try again.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-danger/25 bg-danger-soft/50 px-6 py-12 text-center"
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger" aria-hidden="true">
        <AlertIcon className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{description}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackDescription?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Catches render/query errors in a view and offers a reset without reloading the app. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (process.env.NODE_ENV !== "production") {
      console.error("LendLoop view error", error, info.componentStack);
    }
  }

  private reset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorState
          title={this.props.fallbackTitle}
          description={this.props.fallbackDescription}
          onRetry={this.reset}
        />
      );
    }
    return this.props.children;
  }
}
