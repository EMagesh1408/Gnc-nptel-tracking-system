import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../api";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import { useToast } from "../context/ToastContext";
import { useHierarchy } from "../context/HierarchyContext";
import { programmeLabel } from "../data/hierarchy";
import { clearCourseCache } from "../hooks/useCourses";
import { PlusIcon, TrashIcon, EditIcon, SearchIcon } from "./Icons";
import { ListSkeleton } from "./Skeleton";

const msg = (err, fallback) => err?.response?.data?.message || fallback;

// Reads course names from an Excel / CSV file: the column headed "Course" / "Course Name" / "Name of the Course"
// (or the first column when there is no such heading). Loaded on demand so the Excel library is not downloaded
// until it is needed.
async function readCourseNames(file) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false, defval: "" });
  if (!rows.length) return [];
  const norm = (v) => String(v).toLowerCase().replace(/[^a-z]/g, "");
  const head = rows[0].map(norm);
  let col = head.findIndex((h) => ["course", "coursename", "nameofthecourse", "coursetitle", "nptelcourse"].includes(h));
  const hasHeader = col >= 0;
  if (!hasHeader) col = 0;
  return rows.slice(hasHeader ? 1 : 0).map((r) => String(r[col] ?? "").trim()).filter(Boolean);
}

// Admin -> Setup -> Courses. The admin chooses a School, ticks one or more Programmes, and adds courses (typed one
// per line, or from an Excel / CSV file). Staff and HODs of those programmes then pick from this list.
export default function CourseManagement() {
  const { showToast } = useToast();
  const { schools, getDepartments } = useHierarchy();
  const fileRef = useRef(null);

  const [school, setSchool] = useState(schools[0] || "");
  const departments = useMemo(() => getDepartments(school), [getDepartments, school]);
  const [picked, setPicked] = useState([]); // programmes the new courses are added to
  const [names, setNames] = useState([]); // course names ready to add, shown as chips
  const [draft, setDraft] = useState(""); // the name being typed
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [viewDept, setViewDept] = useState("");
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [renameText, setRenameText] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [clearTarget, setClearTarget] = useState(false);

  // When the school changes, start again with that school's programmes.
  useEffect(() => { setPicked([]); setViewDept(getDepartments(school)[0] || ""); }, [school, getDepartments]);

  const load = useCallback(async () => {
    if (!school || !viewDept) { setList([]); return; }
    setLoading(true);
    try {
      const { data } = await api.get("/courses", { params: { school, department: viewDept } });
      setList(data);
    } catch (err) {
      showToast(msg(err, "Could not load the course list"), "error");
    } finally {
      setLoading(false);
    }
  }, [school, viewDept, showToast]);
  useEffect(() => { load(); }, [load]);

  // Adds one or more names (typed, pasted or imported), skipping blanks and names already in the chips.
  const addNames = useCallback((incoming) => {
    const clean = incoming.map((n) => String(n).replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!clean.length) return 0;
    let added = 0;
    setNames((cur) => {
      const seen = new Set(cur.map((n) => n.toLowerCase()));
      const next = [...cur];
      for (const n of clean) {
        if (seen.has(n.toLowerCase())) continue;
        seen.add(n.toLowerCase());
        next.push(n);
        added += 1;
      }
      return next;
    });
    return clean.length;
  }, []);
  const commitDraft = () => { if (draft.trim()) { addNames([draft]); setDraft(""); } };
  const onDraftKey = (e) => {
    if (e.key === "Enter") { e.preventDefault(); commitDraft(); }
    else if (e.key === "Backspace" && !draft && names.length) setNames((c) => c.slice(0, -1));
  };
  const onDraftPaste = (e) => {
    const t = e.clipboardData.getData("text");
    if (!/\r?\n/.test(t)) return; // a single line pastes as normal text
    e.preventDefault();
    addNames(t.split(/\r?\n/));
    setDraft("");
  };
  const allPicked = departments.length > 0 && picked.length === departments.length;
  const toggle = (d) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));

  const importFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const names = await readCourseNames(file);
      if (!names.length) return setError("No course names were found in that file.");
      setError("");
      addNames(names);
      showToast(`${names.length} course name(s) read from the file. Check the list, then press Add.`, "success");
    } catch {
      setError("That file could not be read. Use an .xlsx, .xls or .csv file.");
    }
  };

  const add = async () => {
    setError("");
    if (!picked.length) return setError("Tick at least one programme.");
    const lines = draft.trim() ? [...names, draft.trim()] : names; // a name typed but not yet confirmed still counts
    if (!lines.length) return setError("Type or import at least one course name.");
    setSaving(true);
    try {
      const { data } = await api.post("/courses", { school, departments: picked, names: lines });
      clearCourseCache();
      showToast(`${data.added} added${data.skipped ? `, ${data.skipped} already in the list` : ""}`, "success");
      setNames([]);
      setDraft("");
      if (picked.includes(viewDept)) load();
    } catch (err) {
      setError(msg(err, "Could not add the courses"));
    } finally {
      setSaving(false);
    }
  };

  const saveRename = async () => {
    try {
      await api.put(`/courses/${renaming._id}`, { name: renameText });
      clearCourseCache();
      setRenaming(null);
      load();
      showToast("Course renamed in the list", "success");
    } catch (err) {
      showToast(msg(err, "Could not rename"), "error");
    }
  };

  const remove = async () => {
    const c = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/courses/${c._id}`);
      clearCourseCache();
      load();
      showToast("Removed from the list. Students who already have this course keep it.", "success");
    } catch (err) {
      showToast(msg(err, "Could not remove"), "error");
    }
  };

  const clearAll = async () => {
    setClearTarget(false);
    try {
      await api.delete("/courses", { params: { school, department: viewDept } });
      clearCourseCache();
      load();
      showToast("The course list was cleared", "success");
    } catch (err) {
      showToast(msg(err, "Could not clear the list"), "error");
    }
  };

  const shown = list.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-5">
      {/* ---- Add courses ---- */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h3 className="text-lg font-semibold">Add courses</h3>
        <p className="text-sm text-navy-light mt-1">Staff and HODs pick from this list when they add a course to a student. Choose the school and the programmes, then add the course names.</p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-4">
          <div className="space-y-3">
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              School
              <select className="field w-full" value={school} onChange={(e) => setSchool(e.target.value)}>
                {schools.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs text-slate-500">Programmes (tick one or more)</span>
                <button type="button" className="text-sm text-blue-700 font-medium px-2 py-1 rounded-lg active:bg-blue-50" onClick={() => setPicked(allPicked ? [] : [...departments])}>
                  {allPicked ? "Clear all" : "Select all"}
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {departments.map((d) => (
                  <label key={d} className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer active:bg-slate-50">
                    <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={picked.includes(d)} onChange={() => toggle(d)} />
                    <span className="min-w-0 break-words">{programmeLabel(d)}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1.5 flex-1">
              <div className="flex items-center justify-between">
                <label htmlFor="course-draft" className="text-xs font-medium text-slate-600">Course names</label>
                {names.length > 0 && (
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    {names.length} ready
                    <button type="button" className="text-blue-700 font-medium" onClick={() => setNames([])}>Clear</button>
                  </span>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-100 transition">
                <div className="flex items-center gap-2 p-2">
                  <input
                    id="course-draft"
                    className="flex-1 min-w-0 bg-transparent px-2 py-2 text-sm outline-none placeholder:text-slate-400"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onDraftKey}
                    onPaste={onDraftPaste}
                    placeholder="Ex. Python for Data Science"
                    autoComplete="off"
                    maxLength={200}
                  />
                  <button type="button" className="shrink-0 rounded-lg bg-slate-900 text-white text-sm font-medium px-3.5 py-2 disabled:opacity-40" disabled={!draft.trim()} onClick={commitDraft}>Add name</button>
                </div>
                {names.length > 0 && (
                  <ul className="flex flex-wrap gap-2 px-3 pb-3 pt-1 max-h-44 overflow-y-auto border-t border-slate-100" aria-label="Course names ready to add">
                    {names.map((n) => (
                      <li key={n} className="inline-flex items-center gap-1.5 max-w-full rounded-full bg-slate-100 pl-3 pr-1 py-1 text-sm text-slate-800">
                        <span className="truncate">{n}</span>
                        <button type="button" className="shrink-0 w-6 h-6 rounded-full text-slate-500 hover:bg-slate-200 active:bg-slate-300 flex items-center justify-center" aria-label={`Remove ${n}`} onClick={() => setNames((c) => c.filter((x) => x !== n))}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <p className="text-xs text-slate-500">Press Enter after each name. You can also paste a whole list, one course per line.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={importFile} />
              <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>Import from Excel / CSV</button>
              <button type="button" className="btn-primary inline-flex items-center gap-1.5 ml-auto" disabled={saving} onClick={add}>
                <PlusIcon /> {saving ? "Adding..." : `Add to ${picked.length || "selected"} programme${picked.length === 1 ? "" : "s"}`}
              </button>
            </div>
            {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
          </div>
        </div>
      </div>

      {/* ---- Current list ---- */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-line flex flex-wrap items-center gap-3 justify-between">
          <h3 className="text-lg font-semibold">Course list <span className="text-navy-light text-sm font-normal">({list.length})</span></h3>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select className="field w-full sm:w-72" value={viewDept} onChange={(e) => setViewDept(e.target.value)} aria-label="Programme to show">
              {departments.map((d) => <option key={d} value={d}>{programmeLabel(d)}</option>)}
            </select>
            <div className="relative flex-1 min-w-[10rem] sm:flex-none sm:w-56">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400"><SearchIcon /></span>
              <input className="field search-compact w-full" type="search" placeholder="Search courses" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search courses" />
            </div>
            {list.length > 0 && <button type="button" className="btn-secondary text-rose-700" onClick={() => setClearTarget(true)}>Clear list</button>}
          </div>
        </div>

        {loading ? (
          <ListSkeleton />
        ) : !list.length ? (
          <p className="p-10 text-center text-navy-light">No courses added for this programme yet.</p>
        ) : !shown.length ? (
          <p className="p-8 text-center text-navy-light">No course matches your search.</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c._id} className="flex items-center gap-3 px-4 sm:px-5 py-3">
                <span className="min-w-0 flex-1 text-sm break-words">{c.name}</span>
                <button type="button" className="p-2 rounded-lg text-slate-500 active:bg-slate-100" aria-label={`Rename ${c.name}`} onClick={() => { setRenaming(c); setRenameText(c.name); }}><EditIcon /></button>
                <button type="button" className="p-2 rounded-lg text-rose-600 active:bg-rose-50" aria-label={`Remove ${c.name}`} onClick={() => setDeleteTarget(c)}><TrashIcon /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {renaming && (
        <Modal
          title="Rename course"
          onClose={() => setRenaming(null)}
          onSubmit={(e) => { e.preventDefault(); saveRename(); }}
          footer={<><button type="button" className="btn-secondary" onClick={() => setRenaming(null)}>Cancel</button><button type="submit" className="btn-primary">Save</button></>}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            Course name
            <input className="field w-full" autoFocus value={renameText} onChange={(e) => setRenameText(e.target.value)} />
          </label>
          <p className="text-xs text-slate-500 mt-2">This changes the list only. Students who already have the course keep the name they have.</p>
        </Modal>
      )}
      {deleteTarget && <ConfirmDialog title="Remove from list?" message={`Remove "${deleteTarget.name}" from this programme's list? Students who already have this course keep it.`} confirmLabel="Remove" onConfirm={remove} onCancel={() => setDeleteTarget(null)} />}
      {clearTarget && <ConfirmDialog title="Clear the whole list?" message={`Remove all ${list.length} courses from ${programmeLabel(viewDept)}? Students' own course records are not changed.`} confirmLabel="Clear list" onConfirm={clearAll} onCancel={() => setClearTarget(false)} />}
    </div>
  );
}
