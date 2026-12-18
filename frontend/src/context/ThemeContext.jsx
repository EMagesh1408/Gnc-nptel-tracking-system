import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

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
  const { pathname } = useLocation();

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
    // This meta tints the browser / installed-app system bars (top and bottom) with theme_color.
    // The login page is always light-coloured, so on /login it must use the login background even
    // in dark mode -- otherwise the installed app shows a navy bar at the page end there.
    const onLogin = pathname === "/login";
    if (meta) meta.setAttribute("content", onLogin ? "#FFFFFF" : dark ? "#0B1220" : "#FFFFFF");
    try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
  }, [mode, dark, pathname]);

  const setMode = useCallback((m) => setModeState(MODES.includes(m) ? m : "light"), []);
  // The quick sun / moon button flips to the opposite of what is showing now.
  const toggle = useCallback(() => setModeState(dark ? "light" : "dark"), [dark]);

  return <ThemeContext.Provider value={{ theme: dark ? "dark" : "light", mode, dark, toggle, setMode }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
