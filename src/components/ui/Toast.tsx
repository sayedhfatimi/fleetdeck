import { Toaster, toast } from "sonner";

export { toast };

/**
 * App-wide toast root. Mount once; `isDark` comes from the caller because each
 * `useTheme()` call keeps its own state and would not follow the toggle.
 */
export function Toast({ isDark }: { isDark: boolean }) {
  return (
    <Toaster
      theme={isDark ? "dark" : "light"}
      position="bottom-right"
      closeButton
      toastOptions={{
        duration: 4000,
        style: {
          "--normal-bg": "hsl(var(--card))",
          "--normal-text": "hsl(var(--card-foreground))",
          "--normal-border": "hsl(var(--border))",
        } as React.CSSProperties,
        // sonner's --success-*/--error-* variables only apply with richColors,
        // so colour each type through its class instead.
        classNames: {
          success:
            "!border-[hsl(var(--status-running)/0.5)] [&_[data-icon]]:!text-[hsl(var(--status-running))]",
          error:
            "!border-[hsl(var(--destructive)/0.5)] [&_[data-icon]]:!text-[hsl(var(--destructive))]",
          warning:
            "!border-[hsl(var(--status-pending)/0.5)] [&_[data-icon]]:!text-[hsl(var(--status-pending))]",
        },
      }}
    />
  );
}
