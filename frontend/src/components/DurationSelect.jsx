import React, { useState } from "react";
import { DURATION_PRESETS, MAX_WEEKS, MIN_WEEKS, normalizeDuration, weeksOf } from "../utils/duration";

// Course length as a dropdown: 4 Weeks, 8 Weeks, 12 Weeks or Custom weeks. Whatever is chosen is always handed on
// in the same format ("6 Weeks"), so no record ever has a different spelling of the same length.
export default function DurationSelect({ label = "Duration", value, onChange, span2, required }) {
  const current = normalizeDuration(value);
  const [custom, setCustom] = useState(() => !!current && !DURATION_PRESETS.includes(current));
  const selectValue = custom ? "custom" : DURATION_PRESETS.includes(current) ? current : "";

  const pick = (v) => {
    if (v === "custom") {
      setCustom(true);
      onChange("");
      return;
    }
    setCustom(false);
    onChange(v);
  };

  const typeWeeks = (raw) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    if (!digits) return onChange("");
    const n = Math.min(MAX_WEEKS, Math.max(MIN_WEEKS, Number(digits)));
    onChange(`${n} Weeks`);
  };

  return (
    <div className={`flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`}>
      <label className="flex flex-col gap-1">
        {label}
        <select className="field w-full" value={selectValue} required={required} onChange={(e) => pick(e.target.value)}>
          <option value="">Select duration...</option>
          {DURATION_PRESETS.map((d) => <option key={d} value={d}>{d}</option>)}
          <option value="custom">Custom weeks</option>
        </select>
      </label>
      {custom && (
        <div className="flex items-center gap-2">
          <input
            className="field w-full"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder={`Number of weeks (${MIN_WEEKS}-${MAX_WEEKS})`}
            aria-label="Custom number of weeks"
            value={weeksOf(value)}
            onChange={(e) => typeWeeks(e.target.value)}
          />
          <span className="text-slate-500 whitespace-nowrap">Weeks</span>
        </div>
      )}
    </div>
  );
}
