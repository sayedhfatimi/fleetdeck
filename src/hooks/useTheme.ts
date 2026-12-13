import { useCallback, useEffect, useState } from "react";
import { setWindowTheme } from "@/lib/tauri";

export type ThemeMode = "system" | "light" | "dark";

const STORAGE_KEY = "fleetdeck:theme";

function readInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore storage errors
  }
  return "system";
}

function resolveDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readInitialTheme);
  const [isDark, setIsDark] = useState<boolean>(() =>
    resolveDark(readInitialTheme()),
  );

  const applyTheme = useCallback((next: ThemeMode) => {
    const dark = resolveDark(next);
    setIsDark(dark);
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("dark-mode", dark);
      document.documentElement.style.backgroundColor = dark
        ? "#161D19"
        : "#F2F8F4";
    }
    void setWindowTheme(next);
  }, []);

  const setMode = useCallback(
    (next: ThemeMode) => {
      setModeState(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      applyTheme(next);
    },
    [applyTheme],
  );

  useEffect(() => {
    applyTheme(mode);
    if (mode !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode, applyTheme]);

  return { mode, isDark, setMode };
}
