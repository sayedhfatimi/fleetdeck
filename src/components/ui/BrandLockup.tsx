import { cn } from "@/lib/cn";

type BrandLockupProps = {
  /**
   * Use `compact` (drops byline + uses heavier small mark) whenever height is under ~58px,
   * such as the sidebar header. Full lockup is for splash / About surfaces.
   */
  compact?: boolean;
  className?: string;
};

/**
 * Official Valeon-rendered FleetDeck lockup assets (from `specs/brand/fleetdeck.yaml`, R2c).
 * Swaps automatically between light (`*.svg`) and dark (`*.on-dark.svg`) via `.dark`.
 */
export function BrandLockup({ compact = false, className }: BrandLockupProps) {
  const lightSrc = compact
    ? "/brand/fleetdeck-compact.svg"
    : "/brand/fleetdeck.svg";
  const darkSrc = compact
    ? "/brand/fleetdeck-compact.on-dark.svg"
    : "/brand/fleetdeck.on-dark.svg";
  const heightClass = compact ? "h-8 w-auto" : "h-16 w-auto";

  return (
    <div className={cn("inline-flex items-center select-none", className)}>
      <img
        src={lightSrc}
        alt="FleetDeck"
        className={cn(heightClass, "block dark:hidden")}
        draggable={false}
      />
      <img
        src={darkSrc}
        alt="FleetDeck"
        className={cn(heightClass, "hidden dark:block")}
        draggable={false}
      />
    </div>
  );
}
