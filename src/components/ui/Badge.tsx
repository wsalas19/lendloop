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

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-none ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
