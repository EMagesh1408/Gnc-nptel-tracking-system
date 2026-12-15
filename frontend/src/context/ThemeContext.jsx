import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

const ThemeContext = createContext({ theme: "light", mode: "light", dark: false, toggle: () => {}, setMode: () => {} });
const KEY = "nptel_theme";
const MODES = ["light", "dark", "auto"];

const readMode = () => {
  try {
    const saved = localStorage.getItem(KEY);
    if (MODES.includes(saved)) return saved;
  } catch { /* storage blocked: fall through */ }
  return "light";
};
const deviceIsDark = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;

// Light / Dark / Auto. "Auto" follows the device setting and changes with it. The choice is remembered on this
// device. The `dark` class on <html> switches the palette (see the "Dark mode" block in index.css);
// the login page is never affected. Light stays the default.
export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(readMode);
  const [device, setDevice] = useState(deviceIsDark);

  useEffect(() => {
    const m = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!m) return undefined;
    const on = () => setDevice(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  const dark = mode === "dark" || (mode === "auto" && device);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0B1220" : "#ffffff");
    try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
  }, [mode, dark]);

  const setMode = useCallback((m) => setModeState(MODES.includes(m) ? m : "light"), []);
  // The quick sun / moon button flips to the opposite of what is showing now.
  const toggle = useCallback(() => setModeState(dark ? "light" : "dark"), [dark]);

  return <ThemeContext.Provider value={{ theme: dark ? "dark" : "light", mode, dark, toggle, setMode }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
