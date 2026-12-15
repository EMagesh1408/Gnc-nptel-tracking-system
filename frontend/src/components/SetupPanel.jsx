import React, { useState } from "react";
import ProgrammeManagement from "./ProgrammeManagement";
import CourseManagement from "./CourseManagement";
import SessionManagement from "./SessionManagement";

const PARTS = [
  { key: "programmes", label: "Programmes" },
  { key: "courses", label: "Courses" },
  { key: "sessions", label: "Sessions" },
];

// Admin -> Setup: the three lists the rest of the system is built from. Grouped under one tab so the phone's
// bottom bar stays at five roomy buttons.
export default function SetupPanel() {
  const [part, setPart] = useState("programmes");
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Setup" className="inline-flex w-full sm:w-auto rounded-xl bg-slate-100 p-1">
        {PARTS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={part === p.key}
            onClick={() => setPart(p.key)}
            className={`flex-1 sm:flex-none px-4 min-h-[40px] rounded-lg text-sm font-medium transition ${part === p.key ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 active:bg-white/60"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {part === "programmes" && <ProgrammeManagement />}
      {part === "courses" && <CourseManagement />}
      {part === "sessions" && <SessionManagement />}
    </div>
  );
}
