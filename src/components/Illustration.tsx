import Image from "next/image";
import type { ReactNode } from "react";
import { ILLUSTRATIONS } from "@/lib/illustration-manifest";

/**
 * Renders a hand-drawn spot illustration from public/illustrations when it has
 * been added and synced into the manifest; otherwise renders the fallback UI.
 * The parent element must be `relative` with its own dimensions (the image
 * fills it).
 */
export function Illustration({
  name,
  alt = "",
  fallback = null,
  className = "object-contain",
  sizes = "(max-width: 768px) 90vw, 520px",
  priority = false,
}: {
  name: string;
  alt?: string;
  fallback?: ReactNode;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  const src = ILLUSTRATIONS[name];
  if (!src) {
    return <>{fallback}</>;
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      draggable={false}
      className={className}
    />
  );
}

export function hasIllustration(name: string): boolean {
  return Boolean(ILLUSTRATIONS[name]);
}
