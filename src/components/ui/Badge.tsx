import type { ReactNode } from "react";
import {
  Badge as UuiBadge,
  BadgeWithDot as UuiBadgeWithDot,
} from "@/components/base/badges/badges";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "brand" | "success" | "warning" | "error";

const TONE_TO_UUI_COLOR: Record<
  BadgeTone,
  "gray" | "brand" | "success" | "warning" | "error"
> = {
  neutral: "gray",
  brand: "brand",
  success: "success",
  warning: "warning",
  error: "error",
};

type BadgeProps = {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Semantic badge pill backed by official MIT Untitled UI `Badge` / `BadgeWithDot`.
 * Status dots use `type="modern"` so the dot carries FleetDeck's CVD-tested `--status-*`
 * colour while the label remains crisp foreground ink.
 */
export function Badge({
  tone = "neutral",
  dot = false,
  className,
  children,
}: BadgeProps) {
  const color = TONE_TO_UUI_COLOR[tone];
  if (dot) {
    return (
      <UuiBadgeWithDot
        type="modern"
        size="sm"
        color={color}
        className={cn("rounded-full", className)}
      >
        {children}
      </UuiBadgeWithDot>
    );
  }
  return (
    <UuiBadge type="pill-color" size="sm" color={color} className={className}>
      {children}
    </UuiBadge>
  );
}
