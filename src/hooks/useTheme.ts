import { useCallback, useEffect, useState } from "react";
import {
  applyThemeToRoot,
  type ColorThemeId,
  getColorTheme,
  onlyVariantNote,
  readStoredColorTheme,
  resolveVariant,
  type ThemeMode,
  themeSnapshot,
  windowThemeFor,
} from "@/lib/colorThemes";
import { setWindowTheme } from "@/lib/tauri";

export type { ThemeMode };

const STORAGE_KEY = "fleetdeck:theme";
const COLOR_THEME_KEY = "fleetdeck:color-theme";
/** Read by the start-up script in index.html to theme the first paint. */
const SNAPSHOT_KEY = "fleetdeck:theme-snapshot";

function readInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore storage errors
  }
  return "system";
}

function readInitialColorTheme(): ColorThemeId {
  try {
    return readStoredColorTheme(localStorage.getItem(COLOR_THEME_KEY));
  } catch {
    return readStoredColorTheme(null);
  }
}

function prefersDark(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

function resolveDark(mode: ThemeMode, colorTheme: ColorThemeId): boolean {
  return (
    resolveVariant(getColorTheme(colorTheme), mode, prefersDark()) === "dark"
  );
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readInitialTheme);
  const [colorTheme, setColorThemeState] = useState<ColorThemeId>(
    readInitialColorTheme,
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    resolveDark(readInitialTheme(), readInitialColorTheme()),
  );

  const applyTheme = useCallback(
    (nextMode: ThemeMode, nextColorTheme: ColorThemeId) => {
      const theme = getColorTheme(nextColorTheme);
      const variant = resolveVariant(theme, nextMode, prefersDark());
      setIsDark(variant === "dark");
      if (typeof document !== "undefined") {
        applyThemeToRoot(document.documentElement, theme, variant);
      }
      try {
        const snapshot = themeSnapshot(theme);
        if (snapshot) localStorage.setItem(SNAPSHOT_KEY, snapshot);
        else localStorage.removeItem(SNAPSHOT_KEY);
      } catch {
        // ignore storage errors
      }
      void setWindowTheme(windowThemeFor(theme, nextMode));
    },
    [],
  );

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  /** Never touches the stored mode, even when the theme can't honour it. */
  const setColorTheme = useCallback((next: ColorThemeId) => {
    setColorThemeState(next);
    try {
      localStorage.setItem(COLOR_THEME_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    applyTheme(mode, colorTheme);
    if (mode !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system", colorTheme);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode, colorTheme, applyTheme]);

  return {
    mode,
    isDark,
    setMode,
    colorTheme,
    setColorTheme,
    singleVariantNote: onlyVariantNote(getColorTheme(colorTheme)),
  };
}
