import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

// Three text sizes for readability: 1 = Normal, 2 = Large, 3 = Extra large.
// The size is set on <html data-text-size="..."> and index.css scales the root font size, so every
// rem-based measurement in the app (text, buttons, spacing) grows together and stays aligned.
// The choice is remembered on this device and is applied before the page paints (see index.html).
const KEY = "nptel_text_size";
export const TEXT_SIZES = [
  { level: 1, label: "Normal", short: "A" },
  { level: 2, label: "Large", short: "A" },
  { level: 3, label: "Extra large", short: "A" },
];

const TextSizeContext = createContext({ level: 1, setLevel: () => {} });

const read = () => {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n === 2 || n === 3 ? n : 1;
  } catch {
    return 1;
  }
};

export function TextSizeProvider({ children }) {
  const [level, setLevelState] = useState(read);

  useEffect(() => {
    const root = document.documentElement;
    if (level === 1) root.removeAttribute("data-text-size");
    else root.setAttribute("data-text-size", String(level));
    try { localStorage.setItem(KEY, String(level)); } catch { /* ignore */ }
  }, [level]);

  const setLevel = useCallback((n) => setLevelState(n === 2 || n === 3 ? n : 1), []);
  return <TextSizeContext.Provider value={{ level, setLevel }}>{children}</TextSizeContext.Provider>;
}

export const useTextSize = () => useContext(TextSizeContext);
