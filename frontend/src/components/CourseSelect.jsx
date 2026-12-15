import React, { useEffect, useRef, useState } from "react";
import { useCourses } from "../hooks/useCourses";

const OTHER = "__other__";

// Course-name field. When the admin has added a course list for this programme it is a drop-down of that list
// (with "Other" to type a name that is not in it); with no list it is a plain text box, so nothing is ever blocked.
export default function CourseSelect({ label, value, onChange, required, span2, placeholder = "e.g. Python for Data Science" }) {
  const { courses, loading } = useCourses();
  const inList = courses.includes(value);
  // Typing mode: the person chose "Other", or an existing value is not in the list (an old record).
  const [typing, setTyping] = useState(false);
  const inputRef = useRef(null);
  const showText = courses.length === 0 || typing || (!!value && !inList);

  useEffect(() => { if (typing) inputRef.current?.focus(); }, [typing]);

  const wrap = `flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`;

  if (courses.length === 0) {
    return (
      <label className={wrap}>
        {label}
        <input className="field w-full" value={value} required={required} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        {!loading && <span className="text-[11px] text-slate-400">No course list for this programme yet. Ask the admin to add one (Admin, then Setup, then Courses).</span>}
      </label>
    );
  }

  return (
    <div className={wrap}>
      <label className="flex flex-col gap-1">
        {label}
        <select
          className="field w-full"
          value={showText ? OTHER : value}
          required={required && !showText}
          onChange={(e) => {
            if (e.target.value === OTHER) { setTyping(true); onChange(""); }
            else { setTyping(false); onChange(e.target.value); }
          }}
        >
          <option value="">Select a course...</option>
          {courses.map((c) => <option key={c} value={c}>{c}</option>)}
          <option value={OTHER}>Other (type the name)</option>
        </select>
      </label>
      {showText && (
        <input ref={inputRef} className="field w-full" value={value} required={required} placeholder="Type the course name" aria-label={`${label} (typed)`} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}
