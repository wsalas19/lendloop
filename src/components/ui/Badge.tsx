import type { ReactNode } from "react";

export type BadgeTone = "green" | "amber" | "red" | "neutral" | "blue" | "brand";

const toneClasses: Record<BadgeTone, string> = {
  green: "bg-brand-soft text-brand-ink",
  brand: "bg-brand text-white",
  amber: "bg-sun-soft text-sun",
  red: "bg-danger-soft text-danger",
  neutral: "bg-ink/6 text-muted",
  blue: "bg-info-soft text-info",
};

const dotClasses: Record<BadgeTone, string> = {
  green: "bg-brand",
  brand: "bg-white",
  amber: "bg-sun",
  red: "bg-danger",
  neutral: "bg-muted",
  blue: "bg-info",
};

export function Badge({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium leading-none ${toneClasses[tone]} ${className}`}
    >
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${dotClasses[tone]}`} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
