import React, { useCallback, useEffect, useState } from "react";
import api from "../api";
import { useDebounced } from "../hooks/useDebounced";
import { ListSkeleton } from "./Skeleton";

const GROUPS = [
  { value: "", label: "All activity" },
  { value: "student", label: "Students" },
  { value: "record", label: "Course records" },
  { value: "certificate", label: "Certificates" },
  { value: "course", label: "Course list" },
  { value: "user", label: "Accounts" },
];

const ACTION_LABELS = {
  "student.create": "Student added",
  "student.update": "Student edited",
  "student.delete": "Student deleted",
  "student.bulk": "Excel upload",
  "record.create": "Course added",
  "record.update": "Course edited",
  "record.delete": "Course removed",
  "certificate.upload": "Certificate uploaded",
  "certificate.verify": "Certificate verified",
  "certificate.unverify": "Verification removed",
  "course.add": "Courses added to list",
  "course.update": "Course renamed in list",
  "course.delete": "Course removed from list",
  "course.clear": "Course list cleared",
  "user.create": "Account created",
  "user.update": "Account changed",
  "user.delete": "Account deleted",
};

const fmt = (d) => new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Admin -> Activity tab: who changed what and when (newest first).
export default function AuditLog() {
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { setPage(1); }, [group, debouncedSearch]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: res } = await api.get("/audit", { params: { action: group, search: debouncedSearch, page } });
      setData(res);
    } catch (err) {
      setError(err.response?.data?.message || "Could not load the activity log");
    } finally {
      setLoading(false);
    }
  }, [group, debouncedSearch, page]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-line flex flex-wrap items-center gap-3 justify-between">
        <h3 className="text-lg font-semibold">
          Activity log <span className="text-navy-light text-sm font-normal">({data.total})</span>
        </h3>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <select className="field" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Type of activity">
            {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
          <input className="field flex-1 sm:w-56" placeholder="Search person, student or course" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {error && <p className="p-4 text-sm text-brick">{error}</p>}
      {loading && !data.items.length ? (
        <ListSkeleton />
      ) : !data.items.length ? (
        <p className="p-10 text-center text-navy-light">No activity recorded yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((a) => (
            <li key={a._id} className="px-4 sm:px-5 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
              <span className="text-xs text-navy-light sm:w-44 shrink-0">{fmt(a.at)}</span>
              <span className="font-medium sm:w-44 shrink-0">{ACTION_LABELS[a.action] || a.action}</span>
              <span className="min-w-0 flex-1 break-words">
                {a.target}
                {a.detail && <span className="text-navy-light"> · {a.detail}</span>}
              </span>
              <span className="text-xs text-navy-light shrink-0">{a.actorName || "—"} ({a.role})</span>
            </li>
          ))}
        </ul>
      )}

      {data.pages > 1 && (
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-line text-sm">
          <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-navy-light">Page {page} of {data.pages}</span>
          <button className="btn-secondary" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
