import { programmeLabel } from "../data/hierarchy";
import React, { useRef, useState } from "react";
import { parseNptelSheet } from "../utils/parseNptelSheet";
import api from "../api";
import { downloadStudentTemplate } from "../utils/excelTemplate";
import Modal from "./Modal";
import { useSessions } from "../context/SessionsContext";

export default function ExcelUploadModal({ school, department, onClose, onDone }) {
  const fileRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  // One click: choose the NPTEL session for the whole upload. "" = use the Session column written in the sheet.
  const sessionList = useSessions();
  const [session, setSession] = useState("");
  const upload = React.useMemo(() => rows.map((r) => (session ? { ...r, session } : r)), [rows, session]);
  // Same register number + same course in the same session more than once in the sheet: the server keeps the first
  // and skips the repeats (the same course in a different session is fine). Shown here so nothing is a surprise.
  const repeatRows = React.useMemo(() => {
    const tidy = (v) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
    const seen = new Set();
    const repeats = new Set();
    upload.forEach((r, i) => {
      if (!r.courseName) return;
      const key = `${tidy(r.registerNumber)}|${tidy(r.courseName)}|${tidy(r.session)}`;
      if (seen.has(key)) repeats.add(i);
      else seen.add(key);
    });
    return repeats;
  }, [upload]);

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setFileName(file.name);
    setError("");
    setResult(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const parsed = parseNptelSheet(evt.target.result);
        setRows(parsed.rows);
        setError(parsed.error);
      } catch (err) {
        setError("Could not read this file. Make sure it's a valid .xlsx or .csv file.");
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const submit = async () => {
    setUploading(true);
    setError("");
    try {
      const { data } = await api.post("/students/bulk", { students: upload });
      setResult(data);
    } catch (err) {
      setError(err.response?.data?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      size="xl"
      z="z-[60]"
      title="Upload students from Excel"
      subtitle={`All uploaded students are added to ${programmeLabel(department)} (${school}).`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={result ? () => { onDone(); onClose(); } : onClose}>
            {result ? "Done" : "Cancel"}
          </button>
          {!result && (
            <button className="btn-primary" onClick={submit} disabled={!upload.length || uploading}>
              {uploading ? "Uploading..." : `Upload ${upload.length || ""} row(s)`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Use the NPTEL sheet format (download the template below). Each row adds one student and one course; the same register number (with the same name) can appear in several rows, and a student already in the system just gets the extra course. The same course can be repeated in a different session, but not twice in one session.
        </p>
        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1">
          <p className="font-medium text-slate-800">How Enrolled and Exam Registration are chosen automatically</p>
          <ul className="list-disc list-inside space-y-0.5">
            <li><strong>Enrolled:</strong> if the <em>Enrollment Status</em> column is blank, the student is marked Enrolled — the row is for a course they enrolled in. Write <em>Not Enrolled</em> only to stop that.</li>
            <li><strong>Exam Fees Paid → Registered:</strong> write <em>Exam Fees Paid</em> in the <em>Exam Fees Status</em> column and the student is registered for the exam (Enrolled is also set automatically).</li>
            <li><strong>Exam Fees Not Paid → Not Registered:</strong> write <em>Exam Fees Not Paid</em> and the student stays Enrolled but is not registered yet.</li>
            <li><strong>Column left blank:</strong> a row with a <em>Date of Examination</em> is treated as Exam Fees Paid / Registered; a row without one is Exam Fees Not Paid / Not Registered. So fill the Exam Fees column whenever you have actually collected (or not collected) the fee — do not rely on the exam date.</li>
          </ul>
          <p>The Enrolled / Exam Fees columns in the preview below show exactly what will be saved for each row, so check them before clicking Upload.</p>
        </div>
        <button className="btn-secondary text-xs inline-flex items-center gap-2" onClick={downloadStudentTemplate}>Download a blank template (.xlsx)</button>

        <label className="flex flex-col gap-1 text-xs text-slate-500">
          1. Session for this upload
          <select className="field w-full" value={session} onChange={(e) => setSession(e.target.value)}>
            <option value="">Use the Session column written in my sheet</option>
            {sessionList.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <span className="text-[11px] text-slate-500">
            {session ? `Every row will be saved in ${session}, even if the sheet says something else. The sheet then needs no Session or Academic Year column.` : "Pick a session to save every row in it. Leave this as it is to use each row's own session."}
          </span>
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-500">
          2. Select your .xlsx or .csv file
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="field w-full" />
        </label>

        {error && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">{error}</div>}

        {rows.length > 0 && !result && (
          <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
            <div className="max-h-56 overflow-auto">
              <table className="w-full min-w-[640px]">
                <thead className="bg-slate-50 sticky top-0">
                  <tr>
                    {["Reg. Number", "Name", "Sec", "Session", "Course", "Weeks", "Start", "End", "Exam", "Enrolled", "Exam Fees"].map((h) => <th key={h} className="px-2 py-1.5 text-left font-medium">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {upload.map((r, i) => (
                    <tr key={i} className={`border-t border-slate-100 ${repeatRows.has(i) ? "bg-rose-50" : ""}`} title={repeatRows.has(i) ? "Same course already in this sheet for this session: this row will be skipped" : undefined}>
                      <td className="px-2 py-1.5">{r.registerNumber}</td>
                      <td className="px-2 py-1.5">{r.name}</td>
                      <td className="px-2 py-1.5">{r.section}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.session || "—"}</td>
                      <td className="px-2 py-1.5">{r.courseName}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.courseDuration || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.courseStartDate || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.courseEndDate || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.examDate || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.enrollmentStatus === "Yes" ? "Enrolled" : r.enrollmentStatus === "No" ? "Not Enrolled" : r.enrollmentStatus || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.examFeeStatus === "Paid" ? "Exam Fees Paid" : r.examFeeStatus === "Not Paid" ? "Exam Fees Not Paid" : r.examFeeStatus || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-2 py-1.5 bg-slate-50 text-slate-500">
              {rows.length} row(s) read from {fileName}
              {repeatRows.size > 0 && <span className="block text-rose-700">{repeatRows.size} highlighted row(s) repeat the same course for the same student in the same session and will be skipped. The same course in a different session is fine.</span>}
            </div>
          </div>
        )}

        {result && (
          <div className="border border-emerald-200 bg-emerald-50 rounded-lg px-3 py-2 text-sm">
            <div className="font-medium text-emerald-700">{result.createdCount} new student(s) added, {result.updatedCount} existing student(s) got a new course.</div>
            {result.skippedCount > 0 && (
              <div className="mt-2">
                <div className="text-rose-700">{result.skippedCount} row(s) skipped:</div>
                <ul className="list-disc list-inside text-xs text-slate-600">
                  {result.skipped.map((s, i) => (
                    <li key={i}>{s.row}: {s.reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
