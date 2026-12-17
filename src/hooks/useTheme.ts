import { useCallback, useEffect, useState } from "react";
import {
  applyThemeToRoot,
  applyThemeToWindow,
  COLOR_THEME_KEY,
  type ColorThemeId,
  getColorTheme,
  MODE_KEY,
  onlyVariantNote,
  readStoredColorTheme,
  resolveVariant,
  storeColorTheme,
  storeThemeSnapshot,
  type ThemeMode,
} from "@/lib/colorThemes";
import { setWindowBackground, setWindowTheme } from "@/lib/tauri";

const NATIVE_WINDOW = {
  setTheme: setWindowTheme,
  setBackground: setWindowBackground,
};

export type { ThemeMode };

function readInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(MODE_KEY);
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
        storeThemeSnapshot(localStorage, theme);
      } catch {
        // ignore storage errors
      }
      void applyThemeToWindow(
        NATIVE_WINDOW,
        theme,
        nextMode,
        variant,
        (message, err) => console.warn(message, err),
      );
    },
    [],
  );

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  /** Never touches the stored mode, even when the theme can't honour it. */
  const setColorTheme = useCallback((next: ColorThemeId) => {
    setColorThemeState(next);
    try {
      storeColorTheme(localStorage, next);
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
