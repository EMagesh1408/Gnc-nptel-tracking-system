import React, { useEffect, useRef, useState } from "react";
import api from "../api";
import { programmeLabel } from "../data/hierarchy";
import { useHierarchy } from "../context/HierarchyContext";
import { useSessions } from "../context/SessionsContext";
import Modal from "./Modal";
import CourseSelect from "./CourseSelect";
import DurationSelect from "./DurationSelect";

const EMPTY = {
  registerNumber: "",
  name: "",
  school: "",
  department: "",
  session: "",
  year: "",
  section: "",
};

const EMPTY_COURSE = { courseName: "", session: "", courseDuration: "" };

// student: pass an existing student object to edit it. Omit it to add a new one.
// School and Department are always locked (either to lockSchool/lockDepartment for
// new students, or to the student's existing school/department when editing) --
// a staff account can never move a student into another department this way.
//
// A register number belongs to one student. Typing a register number that is already in the system (with the same
// name) is fine: the form says so straight away, and the course filled in below is added to that student, in any
// session. The same course cannot be added twice for one student in the same session.
const tidy = (v) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
export default function StudentFormModal({ student, onClose, onSave, lockSchool, lockDepartment }) {
  const { schools: SCHOOLS, getDepartments } = useHierarchy();
  const isEdit = !!student;
  const sessionList = useSessions(); // managed by the admin (Sessions tab)
  const [form, setForm] = useState(
    isEdit
      ? { ...EMPTY, ...student, session: student.nptelRecords?.[0]?.session || "" }
      : { ...EMPTY, school: lockSchool || "", department: lockDepartment || "" }
  );
  // One or more courses the student is being enrolled in right now. Only used when adding
  // a new student -- editing basic details doesn't touch their existing courses.
  const [courses, setCourses] = useState(isEdit ? [] : [{ ...EMPTY_COURSE }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // Is this register number already in the system? (checked a moment after the person stops typing)
  const [known, setKnown] = useState(null);
  const courseBoxRef = useRef(null);
  useEffect(() => {
    if (isEdit) return undefined;
    const regNo = form.registerNumber.trim();
    if (regNo.length < 4) { setKnown(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/students/lookup", { params: { registerNumber: regNo, name: form.name.trim() } });
        if (cancelled) return;
        setKnown(data?.exists ? data : null);
        if (data?.exists && data.accessible && !form.name.trim()) set({ name: data.name });
      } catch {
        if (!cancelled) setKnown(null);
      }
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.registerNumber, form.name, isEdit]);
  const existing = known && known.exists && known.accessible && known.sameName !== false ? known : null;
  const blocked = known && known.exists && (!known.accessible || known.sameName === false);

  const schoolLocked = isEdit || !!lockSchool;
  const departmentLocked = isEdit || !!lockDepartment;

  const setCourse = (i, patch) => setCourses((cs) => cs.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  const addCourseRow = () => setCourses((cs) => [...cs, { ...EMPTY_COURSE, session: form.session }]);
  const removeCourseRow = (i) => setCourses((cs) => cs.filter((_, idx) => idx !== i));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const records = courses
      .filter((c) => c.courseName.trim())
      .map((c) => ({ ...c, session: c.session || form.session }));
    if (!isEdit) {
      if (blocked) {
        setError(!known.accessible
          ? "This register number already belongs to a student of another programme."
          : `This register number belongs to ${known.name}. Check the register number and the name: the same person must have the same name.`);
        return;
      }
      if (existing && !records.length) {
        setError(`${existing.name} is already in the system. Fill in the course below to add it for the session you choose.`);
        courseBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (existing) {
        const clash = records.find((r) => existing.courses.some((c) => tidy(c.courseName) === tidy(r.courseName) && tidy(c.session) === tidy(r.session)));
        if (clash) {
          setError(`"${clash.courseName}" is already recorded for ${existing.name} in ${clash.session || "this session"}. The same course can be added again only in a different session: change the session of this course.`);
          courseBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
      }
    }
    setSaving(true);
    try {
      await onSave(isEdit ? form : { ...form, records });
    } catch (err) {
      setError(err.response?.data?.message || "Could not save student");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isEdit ? "Edit student details" : "Add student"}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saving..." : isEdit ? "Save changes" : "Add student"}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {error && <div className="sm:col-span-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">{error}</div>}

        <Text label="Register Number" value={form.registerNumber} onChange={(v) => set({ registerNumber: v })} required span2 autoCapitalize="characters" inputMode="text" autoComplete="off" />
        <Text label="Student Name" value={form.name} onChange={(v) => set({ name: v })} required span2 autoCapitalize="words" autoComplete="off" />

        {!isEdit && existing && (
          <div className="sm:col-span-2 text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2.5" role="status">
            <p className="font-semibold">{existing.name} is already in the system.</p>
            <p className="mt-0.5">
              No new student will be created. Fill in the course below and choose its session: it is added to this student. The same course can be taken again in a different session.
            </p>
            {existing.courses.length > 0 && (
              <ul className="mt-1.5 text-xs text-blue-800 space-y-0.5">
                {existing.courses.slice(0, 5).map((c, i) => (
                  <li key={i} className="truncate">{c.courseName} <span className="text-blue-600">· {c.session || "no session"}</span></li>
                ))}
                {existing.courses.length > 5 && <li>+ {existing.courses.length - 5} more</li>}
              </ul>
            )}
          </div>
        )}
        {!isEdit && blocked && (
          <div className="sm:col-span-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">
            {known.accessible
              ? `This register number belongs to ${known.name}. Check the register number and the name: the same person must have the same name.`
              : "This register number already belongs to a student of another programme."}
          </div>
        )}

        <Select label="School" value={form.school} onChange={(v) => set({ school: v, department: "" })}
          options={SCHOOLS} disabled={schoolLocked} span2 />
        <Select label="Programme" value={form.department} onChange={(v) => set({ department: v })}
          options={getDepartments(form.school)} optionLabel={programmeLabel} disabled={departmentLocked || !form.school} span2 />

        <Select label="Session" value={form.session} onChange={(v) => set({ session: v })} options={sessionList} required />
        <Select label="Year" value={form.year} onChange={(v) => set({ year: v })} options={["I", "II", "III"]} required />
        <Text label="Section" value={form.section} onChange={(v) => set({ section: v })} />

        {isEdit && (
          <p className="sm:col-span-2 text-xs text-slate-500 -mt-1">
            School and Programme cannot be changed here — only an Admin can move a student between programmes.
          </p>
        )}

        {!isEdit && (
          <div ref={courseBoxRef} className="sm:col-span-2 border-t border-slate-100 pt-4 mt-1 scroll-mt-24">
            <div className="flex items-center justify-between gap-3 mb-3">
              <span className="text-xs font-medium text-slate-600">NPTEL course(s){existing ? " to add — required" : " — add one or more"}</span>
              <button type="button" className="text-sm text-blue-700 font-medium px-2 py-2 -my-2 rounded-lg active:bg-blue-50" onClick={addCourseRow}>+ Add another</button>
            </div>
            <div className="space-y-3">
              {courses.map((c, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-3 bg-slate-50/50">
                  <CourseSelect label={`Course ${i + 1} name`} value={c.courseName} onChange={(v) => setCourse(i, { courseName: v })} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Select label="Session" value={c.session || form.session} onChange={(v) => setCourse(i, { session: v })} options={sessionList} />
                    <DurationSelect label="Duration" value={c.courseDuration} onChange={(v) => setCourse(i, { courseDuration: v })} />
                  </div>
                  {courses.length > 1 && (
                    <div className="flex justify-end">
                      <button type="button" className="text-sm text-rose-600 font-medium px-3 min-h-[44px] sm:min-h-0 sm:py-2 rounded-lg active:bg-rose-50" onClick={() => removeCourseRow(i)}>Remove</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-2">Leave the course name blank to add a new student with no course yet. For a student who is already in the system the course is required.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Text({ label, value, onChange, span2, disabled, ...rest }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`}>
      {label}
      <input className="field w-full" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} {...rest} />
    </label>
  );
}

function Select({ label, value, onChange, options, span2, disabled, required, optionLabel }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`}>
      {label}
      <select className="field w-full" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required}>
        <option value="">Select...</option>
        {options.map((o) => (
          <option key={o} value={o}>{optionLabel ? optionLabel(o) : o}</option>
        ))}
      </select>
    </label>
  );
}
