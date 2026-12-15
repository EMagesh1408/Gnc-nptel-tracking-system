import React from "react";
import { useTextSize, TEXT_SIZES } from "../context/TextSizeContext";

// Three-step text size picker: Normal / Large / Extra large. The letters get bigger so the choice is obvious.
export default function TextSizeControl({ compact = false }) {
  const { level, setLevel } = useTextSize();
  return (
    <div className="ts-seg" role="radiogroup" aria-label="Text size">
      {TEXT_SIZES.map((t) => {
        const on = level === t.level;
        return (
          <button
            key={t.level}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${t.label} text`}
            title={`${t.label} text`}
            onClick={() => setLevel(t.level)}
            className={`ts-opt ${on ? "on" : ""} ${compact ? "compact" : ""}`}
          >
            <span className="ts-glyph" style={{ fontSize: `${0.85 + t.level * 0.25}rem` }}>{t.short}</span>
            {!compact && <span className="ts-label">{t.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
