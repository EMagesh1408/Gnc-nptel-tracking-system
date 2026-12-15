import React, { useMemo, useState } from "react";
import api from "../api";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import { useToast } from "../context/ToastContext";
import { useHierarchy } from "../context/HierarchyContext";
import { programmeLabel } from "../data/hierarchy";
import { PlusIcon, TrashIcon, EditIcon, SearchIcon, LockIcon, CheckIcon } from "./Icons";

const msg = (err, fallback) => err?.response?.data?.message || fallback;
const PREFIXES = ["B.Sc.", "M.Sc.", "B.A.", "M.A.", "B.Com.", "BBA"];

// Chips for a list of degrees, with an input to add more and tap-to-add suggestions.
function DegreeEditor({ degrees, setDegrees, programmeName }) {
  const [text, setText] = useState("");
  const has = (d) => degrees.some((x) => x.toLowerCase() === d.toLowerCase());
  const add = (d) => {
    const clean = String(d).trim().replace(/\s+/g, " ");
    if (clean.length < 2 || has(clean) || degrees.length >= 12) return;
    setDegrees([...degrees, clean]);
    setText("");
  };
  const base = programmeName.trim();
  return (
    <div>
      {degrees.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2.5">
          {degrees.map((d) => (
            <span key={d} className="deg-chip">
              {d}
              <button type="button" onClick={() => setDegrees(degrees.filter((x) => x !== d))} aria-label={`Remove ${d}`} className="deg-x">×</button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="field w-full"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } }}
          placeholder="e.g. B.Sc. Cyber Security, then press Enter"
          maxLength={80}
          autoComplete="off"
        />
        <button type="button" className="btn-secondary whitespace-nowrap" onClick={() => add(text)} disabled={text.trim().length < 2}>Add degree</button>
      </div>
      {base.length >= 2 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500 mr-1">Tap to add:</span>
          {PREFIXES.map((p) => {
            const d = `${p} ${base}`;
            return has(d) ? null : (
              <button key={p} type="button" className="sugg-chip" onClick={() => add(d)}><PlusIcon size={11} /> {d}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EditDegrees({ dept, onClose, onSaved }) {
  const { showToast } = useToast();
  const [degrees, setDegrees] = useState(dept.programmes || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.put(`/hierarchy/programmes/${dept.id}`, { degrees });
      showToast("Degrees updated", "success");
      await onSaved();
      onClose();
    } catch (err) {
      setError(msg(err, "Could not save the degrees"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={`Degrees: ${programmeLabel(dept.department)}`}
      subtitle="The degrees this programme offers."
      onClose={onClose}
      onSubmit={save}
      footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save degrees"}</button></>}
    >
      <DegreeEditor degrees={degrees} setDegrees={setDegrees} programmeName={programmeLabel(dept.department).replace(/^Programme of\s+/i, "")} />
      {error && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
    </Modal>
  );
}

// Admin → Programmes tab. The college's built-in programmes are listed per school; if the college starts a new
// programme the admin adds it here (with the degrees it offers) and it appears at once in every school /
// programme dropdown: filters, the account form and the student form.
export default function ProgrammeManagement() {
  const { showToast } = useToast();
  const { tree, schools, refresh } = useHierarchy();

  const [school, setSchool] = useState("");
  const [name, setName] = useState("");
  const [degrees, setDegrees] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [onlyAdded, setOnlyAdded] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const cleanName = name.trim().replace(/\s+/g, " ");
  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!school) return setError("Choose the school this programme belongs to");
    if (cleanName.length < 2) return setError("Enter the programme name, for example Cyber Security");
    setSaving(true);
    try {
      await api.post("/hierarchy/programmes", { school, name: cleanName, degrees });
      showToast(`"Programme of ${cleanName}" added — it now appears in every dropdown`, "success");
      setName("");
      setDegrees([]);
      await refresh();
    } catch (err) {
      setError(msg(err, "Could not add the programme"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const d = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.delete(`/hierarchy/programmes/${d.id}`);
      showToast(`"${programmeLabel(d.department)}" deleted`, "success");
      await refresh();
    } catch (err) {
      showToast(msg(err, "Could not delete the programme"), "error");
    }
  };

  const q = search.trim().toLowerCase();
  const groups = useMemo(
    () =>
      tree
        .map((h) => ({
          school: h.school,
          items: h.departments.filter(
            (d) =>
              (!onlyAdded || d.custom) &&
              (!q || programmeLabel(d.department).toLowerCase().includes(q) || h.school.toLowerCase().includes(q) || (d.programmes || []).some((p) => p.toLowerCase().includes(q)))
          ),
        }))
        .filter((g) => g.items.length),
    [tree, q, onlyAdded]
  );
  const addedCount = tree.reduce((n, h) => n + h.departments.filter((d) => d.custom).length, 0);

  return (
    <div>
      <div className="mb-5">
        <h3 className="text-lg font-semibold">Programmes</h3>
        <p className="text-sm text-slate-500 mt-0.5">
          If the college starts a new programme, add it here. It appears at once in every school and programme dropdown, and you can then create Staff and HOD accounts for it.
        </p>
      </div>

      <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 mb-5" noValidate>
        <div className="text-sm font-semibold text-slate-800 mb-3.5">Add a programme</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 mb-1.5">School</span>
            <select className="field w-full" value={school} onChange={(e) => setSchool(e.target.value)}>
              <option value="">Select school…</option>
              {schools.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 mb-1.5">Programme name</span>
            <input className="field w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Cyber Security" maxLength={60} autoComplete="off" />
            <span className="block mt-1 text-xs text-slate-500">{cleanName.length >= 2 ? <>Shown as <b className="font-semibold text-slate-700">Programme of {cleanName}</b></> : "Type only the name, without “Programme of”."}</span>
          </label>
          <div className="sm:col-span-2">
            <span className="block text-xs font-medium text-slate-600 mb-1.5">Degrees offered <span className="text-slate-400 font-normal">(optional)</span></span>
            <DegreeEditor degrees={degrees} setDegrees={setDegrees} programmeName={cleanName} />
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
        <div className="mt-4 flex justify-end">
          <button type="submit" className="btn-primary inline-flex items-center gap-2" disabled={saving}><PlusIcon /> {saving ? "Adding…" : "Add programme"}</button>
        </div>
      </form>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-3">
        <div className="relative flex-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><SearchIcon size={15} /></span>
          <input className="field w-full !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search programmes, schools or degrees" />
        </div>
        <button type="button" role="switch" aria-checked={onlyAdded} onClick={() => setOnlyAdded((v) => !v)} className={`filter-pill ${onlyAdded ? "on" : ""}`}>
          {onlyAdded && <CheckIcon size={13} />} Added by admin ({addedCount})
        </button>
      </div>

      <div className="space-y-4">
        {groups.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            {onlyAdded && !q ? "You have not added any programme yet." : "No programme matches your search."}
          </div>
        )}
        {groups.map((g) => (
          <section key={g.school} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <header className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
              <h4 className="text-sm font-semibold text-slate-800">{g.school}</h4>
              <span className="text-xs text-slate-500">{g.items.length} programme{g.items.length !== 1 ? "s" : ""}</span>
            </header>
            <ul className="divide-y divide-slate-100">
              {g.items.map((d) => (
                <li key={d.department} className="px-4 sm:px-5 py-3 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">{programmeLabel(d.department)}</span>
                      {d.custom ? <span className="prog-tag added">Added</span> : <span className="prog-tag"><LockIcon size={10} /> Built-in</span>}
                    </div>
                    {d.programmes?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {d.programmes.map((p) => <span key={p} className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{p}</span>)}
                      </div>
                    )}
                  </div>
                  {d.custom && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" aria-label={`Edit degrees of ${programmeLabel(d.department)}`} title="Edit degrees" onClick={() => setEditTarget(d)} className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition"><EditIcon /></button>
                      <button type="button" aria-label={`Delete ${programmeLabel(d.department)}`} title="Delete" onClick={() => setDeleteTarget(d)} className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"><TrashIcon /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {editTarget && <EditDegrees dept={editTarget} onClose={() => setEditTarget(null)} onSaved={refresh} />}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete this programme?"
          message={`"${programmeLabel(deleteTarget.department)}" will be removed from every dropdown. This only works when no account and no student belongs to it.`}
          confirmLabel="Delete programme"
          onConfirm={remove}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
