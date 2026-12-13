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
          "--success-bg": "hsl(var(--card))",
          "--success-text": "hsl(var(--status-running))",
          "--success-border": "hsl(var(--status-running) / 0.4)",
          "--error-bg": "hsl(var(--card))",
          "--error-text": "hsl(var(--destructive))",
          "--error-border": "hsl(var(--destructive) / 0.4)",
        } as React.CSSProperties,
      }}
    />
  );
}
