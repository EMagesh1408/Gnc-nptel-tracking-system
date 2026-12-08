import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

// Two reading / look preferences, both remembered on this device and applied as attributes on <html>
// (index.css reads them; index.html applies them before the first paint):
//   contrast: "normal" | "high"  -> "Darker text": secondary text gets darker on the light theme and brighter on the dark theme
//   design:   "aurora" | "emerald" | "ember" -> the colour design of the dashboards
const CONTRAST_KEY = "nptel_contrast";
const DESIGN_KEY = "nptel_design";

export const DESIGNS = [
  { id: "aurora", name: "Aurora", blurb: "Deep blue and gold", swatch: ["#0b1437", "#1a2a78", "#4338ca"], accent: "#f5b93b" },
  { id: "emerald", name: "Emerald", blurb: "Forest green and amber", swatch: ["#04201d", "#0b4f43", "#0f766e"], accent: "#fcd34d" },
  { id: "ember", name: "Ember", blurb: "Crimson and sunset orange", swatch: ["#2a0a1f", "#7f1d3f", "#be123c"], accent: "#fdba74" },
];

const read = (key, allowed, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
};

const DisplayContext = createContext({ contrast: "normal", setContrast: () => {}, design: "aurora", setDesign: () => {} });

export function DisplayProvider({ children }) {
  const [contrast, setContrastState] = useState(() => read(CONTRAST_KEY, ["normal", "high"], "normal"));
  const [design, setDesignState] = useState(() => read(DESIGN_KEY, DESIGNS.map((d) => d.id), "aurora"));

  useEffect(() => {
    const root = document.documentElement;
    if (contrast === "high") root.setAttribute("data-contrast", "high");
    else root.removeAttribute("data-contrast");
    try { localStorage.setItem(CONTRAST_KEY, contrast); } catch { /* ignore */ }
  }, [contrast]);

  useEffect(() => {
    const root = document.documentElement;
    if (design === "aurora") root.removeAttribute("data-design");
    else root.setAttribute("data-design", design);
    try { localStorage.setItem(DESIGN_KEY, design); } catch { /* ignore */ }
  }, [design]);

  const setContrast = useCallback((c) => setContrastState(c === "high" ? "high" : "normal"), []);
  const setDesign = useCallback((d) => setDesignState(DESIGNS.some((x) => x.id === d) ? d : "aurora"), []);
  return <DisplayContext.Provider value={{ contrast, setContrast, design, setDesign }}>{children}</DisplayContext.Provider>;
}

export const useDisplay = () => useContext(DisplayContext);
