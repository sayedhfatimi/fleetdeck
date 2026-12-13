import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type CardProps = {
  className?: string;
  children: ReactNode;
};

export function Card({ className, children }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border-secondary bg-bg-primary/92 shadow-2xs backdrop-blur-[2px]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 border-b border-border-secondary px-5 py-4",
        className,
      )}
    >
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        {description && (
          <p className="mt-0.5 text-xs text-text-tertiary">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  sublabel,
  icon,
  action,
}: {
  label: string;
  value: string;
  sublabel?: string;
  icon: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-text-tertiary">{label}</span>
        <div className="flex size-8 items-center justify-center rounded-lg border border-border-secondary bg-bg-secondary text-text-secondary">
          {icon}
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <div className="truncate font-mono text-2xl font-semibold tracking-tight text-text-primary tabular-nums">
          {value}
        </div>
        {action}
      </div>
      {sublabel && (
        <p className="mt-1.5 text-xs leading-snug text-text-tertiary">
          {sublabel}
        </p>
      )}
    </Card>
  );
}
