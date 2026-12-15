import React, { useCallback, useEffect, useMemo, useState } from "react";
import api from "../api";
import { useToast } from "../context/ToastContext";
import { useRefreshSessions } from "../context/SessionsContext";
import { PlusIcon, TrashIcon, CalendarIcon, CheckIcon, ChevronDownIcon } from "./Icons";
import ConfirmDialog from "./ConfirmDialog";
import { Bar } from "./Skeleton";

// The two NPTEL terms every academic year has. They are shown as ready-made, clickable choices.
const TERMS = [
  { name: "Jan-June", title: "Jan – June", caption: "January to June" },
  { name: "July-December", title: "July – December", caption: "July to December" },
];
const SESSION_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{1,30}$/;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const yearLabel = (start) => `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
// The academic year that is running now: June onwards belongs to the year that started this calendar year.
const currentStart = () => { const d = new Date(); return d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1; };

// Admin → Sessions tab. Pick an academic year, tap Jan-June and / or July-December (or type a custom
// session), then add. A session added here is saved in the database and immediately becomes available in every
// session filter, course form, chart and export for Staff, HOD and Admin.
export default function SessionManagement() {
  const { showToast } = useToast();
  const refreshEverywhere = useRefreshSessions();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [start, setStart] = useState(currentStart);
  const [picked, setPicked] = useState([]); // term names chosen for the year shown above
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/sessions/manage");
      setRows(data);
    } catch (err) {
      showToast(err.response?.data?.message || "Could not load sessions", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const existing = useMemo(() => new Set(rows.map((r) => r.name.toLowerCase())), [rows]);
  const label = yearLabel(start);
  const nameFor = (term) => `${label} ${term}`;
  const isAdded = (term) => existing.has(nameFor(term).toLowerCase());

  const cleanCustom = custom.trim().replace(/\s+/g, " ");
  const customOk = customOpen && cleanCustom && SESSION_NAME_RE.test(cleanCustom);
  const toAdd = [...picked.filter((t) => !isAdded(t)), ...(customOk && !isAdded(cleanCustom) ? [cleanCustom] : [])];
  const names = toAdd.map(nameFor);

  const changeYear = (delta) => { setStart((y) => Math.min(2100, Math.max(2000, y + delta))); setPicked([]); setError(""); };
  const toggle = (term) => setPicked((p) => (p.includes(term) ? p.filter((t) => t !== term) : [...p, term]));

  const add = async (e) => {
    e.preventDefault();
    setError("");
    if (customOpen && cleanCustom && !SESSION_NAME_RE.test(cleanCustom)) return setError("A custom session can use letters, numbers, spaces and hyphens (2\u201331 characters)");
    if (!names.length) return setError("Tap Jan – June, July – December or add a custom session first");
    setSaving(true);
    const done = [];
    const failed = [];
    for (const n of names) {
      try {
        await api.post("/sessions", { name: n });
        done.push(n);
      } catch (err) {
        failed.push(err.response?.data?.message || `Could not add "${n}"`);
      }
    }
    if (done.length) {
      showToast(done.length === 1 ? `Session "${done[0]}" added — it now appears on every dashboard` : `${done.length} sessions added — they now appear on every dashboard`, "success");
      setPicked([]);
      setCustom("");
      setCustomOpen(false);
      await Promise.all([load(), refreshEverywhere()]);
    }
    if (failed.length) setError(failed.join(" · "));
    setSaving(false);
  };

  const remove = async () => {
    const s = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/sessions/${s.id}`);
      showToast(`Session "${s.name}" deleted`, "success");
      await Promise.all([load(), refreshEverywhere()]);
    } catch (err) {
      showToast(err.response?.data?.message || "Could not delete the session", "error");
    }
  };

  return (
    <div>
      <div className="mb-5">
        <h3 className="text-lg font-semibold">NPTEL sessions</h3>
        <p className="text-sm text-slate-500 mt-0.5">
          Add a session once and it appears in the session filters, course forms, charts and reports on the Staff, HOD and Admin dashboards.
        </p>
      </div>

      <form onSubmit={add} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 mb-5" noValidate>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-600 mb-1.5">Academic year</div>
            <div className="yr-stepper" role="group" aria-label="Academic year">
              <button type="button" onClick={() => changeYear(-1)} aria-label="Previous academic year" className="yr-btn"><span className="rotate-90"><ChevronDownIcon /></span></button>
              <span className="yr-value" aria-live="polite">{label}</span>
              <button type="button" onClick={() => changeYear(1)} aria-label="Next academic year" className="yr-btn"><span className="-rotate-90"><ChevronDownIcon /></span></button>
            </div>
          </div>
          {start !== currentStart() && (
            <button type="button" className="text-xs font-medium text-blue-700 hover:underline" onClick={() => { setStart(currentStart()); setPicked([]); }}>Back to {yearLabel(currentStart())}</button>
          )}
        </div>

        <div className="text-xs font-medium text-slate-600 mt-4 mb-1.5">Session — tap to choose one or both</div>
        <div className="grid grid-cols-1 min-[460px]:grid-cols-2 gap-3">
          {TERMS.map((t) => {
            const added = isAdded(t.name);
            const on = picked.includes(t.name) && !added;
            return (
              <button
                key={t.name}
                type="button"
                disabled={added}
                aria-pressed={on}
                onClick={() => toggle(t.name)}
                className={`term-card ${on ? "on" : ""} ${added ? "done" : ""}`}
              >
                <span className="term-check" aria-hidden="true">{(on || added) && <CheckIcon size={12} />}</span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="term-title">{t.title}</span>
                  <span className="term-caption">{added ? "Already added" : t.caption}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          {!customOpen ? (
            <button type="button" className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline" onClick={() => setCustomOpen(true)}>
              <PlusIcon size={14} /> Custom session
            </button>
          ) : (
            <div className="flex items-center gap-2 max-w-sm">
              <input className="field w-full" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Summer" maxLength={31} autoComplete="off" autoFocus />
              <button type="button" className="btn-secondary" onClick={() => { setCustomOpen(false); setCustom(""); }}>Cancel</button>
            </div>
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500">Will be saved as</span>
            {names.length ? names.map((n) => <span key={n} className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 font-medium">{n}</span>) : <span className="text-slate-400">—</span>}
          </div>
          <button type="submit" className="btn-primary inline-flex items-center justify-center gap-2 h-[42px]" disabled={saving || !names.length}>
            <PlusIcon /> {saving ? "Adding…" : names.length > 1 ? `Add ${names.length} sessions` : "Add session"}
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
      </form>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="p-4 flex items-center justify-between"><Bar className="h-4 w-40" /><Bar className="h-4 w-16" /></div>)}
          </div>
        ) : !rows.length ? (
          <div className="p-12 text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3"><CalendarIcon /></div>
            <p className="font-medium text-slate-700">No sessions yet</p>
            <p className="text-sm text-slate-500 mt-1">Add the first session above.</p>
          </div>
        ) : (
          <>
            {/* Phones: one row per session */}
            <ul className="md:hidden divide-y divide-slate-100">
              {rows.map((s) => (
                <li key={s.name} className="p-4 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-sm">{s.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {s.courses} course{s.courses !== 1 ? "s" : ""} · {s.students} student{s.students !== 1 ? "s" : ""} · {s.id ? fmtDate(s.createdAt) : "From student records"}
                    </div>
                  </div>
                  {s.id && (
                    <button
                      type="button"
                      disabled={s.courses > 0}
                      aria-label={`Delete ${s.name}`}
                      onClick={() => setDeleteTarget(s)}
                      className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg text-slate-500 active:bg-rose-50 active:text-rose-600 transition disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <TrashIcon />
                    </button>
                  )}
                </li>
              ))}
            </ul>

            {/* Tablets and up: table */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left border-b border-slate-200">
                  {["Session", "Courses", "Students", "Added", ""].map((h, i) => <th key={i} className="px-4 py-3 font-medium whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.name} className="border-b border-slate-100 last:border-b-0">
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{s.name}</td>
                    <td className="px-4 py-3">{s.courses}</td>
                    <td className="px-4 py-3">{s.students}</td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{s.id ? fmtDate(s.createdAt) : "From student records"}</td>
                    <td className="px-4 py-3 text-right">
                      {s.id && (
                        <button
                          type="button"
                          disabled={s.courses > 0}
                          title={s.courses > 0 ? "In use by student records, so it cannot be deleted" : "Delete session"}
                          aria-label={`Delete ${s.name}`}
                          onClick={() => setDeleteTarget(s)}
                          className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500 disabled:cursor-not-allowed"
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this session?"
          message={`"${deleteTarget.name}" will disappear from every dropdown. No student has courses in it, so no records are affected.`}
          confirmLabel="Delete session"
          onConfirm={remove}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
