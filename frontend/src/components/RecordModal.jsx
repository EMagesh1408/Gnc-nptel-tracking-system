import React, { useState } from "react";
import { cleanCertificateStatus, cleanExamStatus, cleanExamFeeStatus, examFeeOf, gradeFromScore, CERTIFICATE_STATUSES, WITHHELD, EXAM_PASSED_ASSIGNMENT_FAILED, MIN_PASS_SCORE } from "../data/hierarchy";
import { useSessions } from "../context/SessionsContext";
import Modal from "./Modal";
import CourseSelect from "./CourseSelect";
import DurationSelect from "./DurationSelect";
import { normalizeDuration } from "../utils/duration";

const EMPTY = {
  courseName: "",
  courseId: "",
  courseDuration: "",
  session: "",
  examDate: "",
  credit: "",
  courseStartDate: "",
  courseEndDate: "",
  instructorInstitute: "",
  enrollmentStatus: false,
  assignmentStatus: "Not Started",
  examRegistrationStatus: false,
  examFeeStatus: "", // "" = not decided, "Paid" = Exam Fees Paid (registered), "Not Paid" = Exam Fees Not Paid
  examStatus: "", // "" = result not recorded yet; the choices are Attended and Absent
  certificateStatus: "Not Qualified",
  score: "",
  topPerformer: false,
  nationalRank: "", // legacy 1-5 rank, kept only so old Top 5 records keep theirs; not shown any more
  remarks: "",
};

// These certificate statuses all mean the student sat the exam, so the exam status is fixed to Attended.
const NEEDS_ATTENDED = ["Qualified", WITHHELD, EXAM_PASSED_ASSIGNMENT_FAILED];

// The server returns dates as full ISO strings; an <input type="date"> needs just YYYY-MM-DD.
const toDateInput = (d) => (d ? String(d).slice(0, 10) : "");

export default function RecordModal({ student, record, onClose, onSave }) {
  const sessionList = useSessions(); // managed by the admin (Sessions tab)
  // record.score can be `null` in the database (its schema default). Putting `null`
  // straight into a controlled <input> causes React "controlled/uncontrolled" warnings
  // and unreliable typing, so it's normalized to "" here just like every other field.
  const [form, setForm] = useState(() => {
    if (!record) return EMPTY;
    const cert = cleanCertificateStatus(record.certificateStatus);
    return {
      ...EMPTY,
      ...record,
      certificateStatus: cert,
      courseDuration: normalizeDuration(record.courseDuration),
      // Old records may only carry the Registered tick-box: registered (or attended/qualified) means fees were paid.
      examFeeStatus: cleanExamFeeStatus(record.examFeeStatus) || (record.examRegistrationStatus || cert === "Qualified" ? "Paid" : ""),
      examStatus: cleanExamStatus(record.examStatus),
      assignmentStatus: cert === "Qualified" ? "Completed" : record.assignmentStatus || "Not Started",
      score: record.score ?? "",
      // Tick the box for old records starred by either the flag or the old 1-5 rank dropdown.
      topPerformer: record.topPerformer === true || !!record.nationalRank,
      nationalRank: record.nationalRank ?? "",
      courseStartDate: toDateInput(record.courseStartDate),
      courseEndDate: toDateInput(record.courseEndDate),
      examDate: toDateInput(record.examDate),
      credit: record.credit ?? "",
    };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const received = form.certificateStatus === "Qualified"; // Qualified unlocks Score (and so the Grade)
  const top5Checked = form.topPerformer === true || (form.nationalRank !== "" && form.nationalRank !== null && form.nationalRank !== undefined);
  const absent = form.examStatus === "Absent"; // an absent student has no certificate: the status is locked
  const examLocked = NEEDS_ATTENDED.includes(form.certificateStatus); // these statuses always mean "Attended"
  const grade = received ? gradeFromScore(form.score) : ""; // never typed in: it always follows the score
  const scoreNumber = form.score === "" ? null : Number(form.score);
  const scoreTooLow = received && scoreNumber !== null && scoreNumber < MIN_PASS_SCORE;
  const scoreTooHigh = received && scoreNumber !== null && scoreNumber > 100;

  const changeExamStatus = (v) => {
    if (v === "Absent") {
      // Absent: certificate locked to Not Qualified, score cleared.
      set({ examStatus: v, certificateStatus: "Not Qualified", score: "", assignmentStatus: record && !received ? form.assignmentStatus : form.assignmentStatus === "Completed" ? "In Progress" : form.assignmentStatus });
    } else if (v === "Attended") {
      set({ examStatus: v, examRegistrationStatus: true, examFeeStatus: "Paid", enrollmentStatus: true });
    } else {
      set({ examStatus: v });
    }
  };

  // Exam registration is chosen through the exam fee: Paid => Registered (and Enrolled, automatically);
  // Not Paid (or blank) => Not Registered. The student stays Enrolled either way once the fee is Paid.
  const changeExamFeeStatus = (v) => {
    if (v === "Paid") {
      set({ examFeeStatus: v, examRegistrationStatus: true, enrollmentStatus: true });
    } else {
      set({ examFeeStatus: v, examRegistrationStatus: false });
    }
  };

  // Each certificate status fills in what it implies, and clears what only exists for a Qualified course.
  const changeCertificateStatus = (v) => {
    if (v === "Qualified") {
      set({ certificateStatus: v, enrollmentStatus: true, examRegistrationStatus: true, examFeeStatus: "Paid", examStatus: "Attended", assignmentStatus: "Completed" });
    } else if (v === WITHHELD || v === EXAM_PASSED_ASSIGNMENT_FAILED) {
      set({
        certificateStatus: v, score: "", enrollmentStatus: true, examRegistrationStatus: true, examFeeStatus: "Paid", examStatus: "Attended",
        assignmentStatus: v === EXAM_PASSED_ASSIGNMENT_FAILED && form.assignmentStatus === "Completed" ? "In Progress" : form.assignmentStatus,
      });
    } else {
      set({
        certificateStatus: v,
        score: "",
        // Assignment status is locked to Completed while Qualified -- unlock it again.
        assignmentStatus: received ? (record && cleanCertificateStatus(record.certificateStatus) !== "Qualified" ? record.assignmentStatus || "Not Started" : "In Progress") : form.assignmentStatus,
      });
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (scoreTooHigh) return setError("The score cannot be more than 100.");
    if (scoreTooLow) return setError(`A Qualified course needs a score of ${MIN_PASS_SCORE} or more. Choose another certificate status for a lower score.`);
    setSaving(true);
    try {
      const payload = { ...form };
      delete payload.status; // overall status is worked out by the server
      delete payload.grade; // the grade is worked out from the score by the server
      payload.topPerformer = received && top5Checked; // the NPTEL Top 5 tick-box; only a Qualified course can have one
      payload.nationalRank = received && top5Checked && form.nationalRank !== "" && form.nationalRank !== null && form.nationalRank !== undefined && Number.isInteger(Number(form.nationalRank)) ? Number(form.nationalRank) : null; // keep a legacy rank if the record already had one
      await onSave({
        ...payload,
        // The dropdown shows only Registered (= "Paid") / Not Registered (= "Not Paid");
        // the server derives the same pair, but send them consistently so this form is never ambiguous.
        examFeeStatus: examLocked || form.examStatus === "Attended" || examFeeOf(form) === "Paid" ? "Paid" : "Not Paid",
        examRegistrationStatus: examLocked || form.examStatus === "Attended" || examFeeOf(form) === "Paid",
        enrollmentStatus: form.enrollmentStatus || examLocked || form.examStatus === "Attended" || examFeeOf(form) === "Paid",
        assignmentStatus: received ? "Completed" : form.assignmentStatus,
        score: !received || scoreNumber === null ? null : scoreNumber,
        courseStartDate: form.courseStartDate || null,
        courseEndDate: form.courseEndDate || null,
        examDate: form.examDate || null,
        credit: form.credit === "" ? null : Number(form.credit),
      });
    } catch (err) {
      setError(err.response?.data?.message || "Could not save this record");
    } finally {
      setSaving(false);
    }
  };

  const certHint = absent
    ? "Locked: the student was absent for the exam, so there is no certificate."
    : form.certificateStatus === WITHHELD
    ? "The certificate is being held back. The exam is marked Attended."
    : form.certificateStatus === EXAM_PASSED_ASSIGNMENT_FAILED
    ? "The student passed the exam but did not meet the assignment requirement, so no certificate is issued."
    : "";

  return (
    <Modal
      size="lg"
      title={`${record ? "Update" : "Add"} NPTEL course`}
      subtitle={`${student.name} (${student.registerNumber})`}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving..." : "Save record"}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {error && <div className="sm:col-span-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">{error}</div>}

        <CourseSelect label="Course Name" value={form.courseName} onChange={(v) => set({ courseName: v })} required span2 />
        <Select label="Session" value={form.session} onChange={(v) => set({ session: v })} options={["", ...sessionList]} required />
        <DurationSelect label="Duration" value={form.courseDuration} onChange={(v) => set({ courseDuration: v })} />
        <Text label="Course ID / Code (optional)" value={form.courseId} onChange={(v) => set({ courseId: v })} />
        <Text label="Credit" value={form.credit} onChange={(v) => set({ credit: v })} type="number" inputMode="decimal" min="0" />
        <Text label="Course Start Date" value={form.courseStartDate} onChange={(v) => set({ courseStartDate: v })} type="date" />
        <Text label="Course End Date" value={form.courseEndDate} onChange={(v) => set({ courseEndDate: v })} type="date" />
        <Text label="Date of Examination" value={form.examDate} onChange={(v) => set({ examDate: v })} type="date" />
        <Text label="IIT / Institution" value={form.instructorInstitute} onChange={(v) => set({ instructorInstitute: v })} span2 />

        <Check label="Enrollment Status (Enrolled)" checked={form.enrollmentStatus} disabled={examLocked || form.examRegistrationStatus || form.examStatus === "Attended"} onChange={(v) => set({ enrollmentStatus: v })} />
        <Select label="Assignment Status" value={received ? "Completed" : form.assignmentStatus} onChange={(v) => set({ assignmentStatus: v })} disabled={received}
          options={["Not Started", "In Progress", ...(form.certificateStatus === EXAM_PASSED_ASSIGNMENT_FAILED ? [] : ["Completed"])]} />

        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Exam Registration Status
          {/* Shown simply as Registered / Not Registered. Internally Registered still stores
              examFeeStatus "Paid" and Not Registered "Not Paid", so dashboards and old data are unchanged. */}
          <select
            className="field w-full"
            value={examLocked || form.examStatus === "Attended" || examFeeOf(form) === "Paid" ? "Paid" : "Not Paid"}
            disabled={examLocked || form.examStatus === "Attended"}
            onChange={(e) => changeExamFeeStatus(e.target.value)}
          >
            <option value="Paid">Registered</option>
            <option value="Not Paid">Not Registered</option>
          </select>
          <span>
            {examLocked || form.examStatus === "Attended"
              ? "Registered is fixed here — this student attended the exam."
              : examFeeOf(form) === "Paid"
              ? "Registered for the exam. Enrolled is set automatically."
              : "Not registered for the exam yet. The student can still be Enrolled."}
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Exam Status
          <select className="field w-full" value={examLocked ? "Attended" : form.examStatus} disabled={examLocked} onChange={(e) => changeExamStatus(e.target.value)}>
            <option value="">Select…</option>
            <option value="Attended">Attended</option>
            <option value="Absent">Absent</option>
          </select>
          {examLocked && <span>Fixed to Attended by the certificate status.</span>}
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Certificate Status
          <select className="field w-full" value={absent ? "Not Qualified" : form.certificateStatus} disabled={absent} onChange={(e) => changeCertificateStatus(e.target.value)}>
            {CERTIFICATE_STATUSES.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {certHint && <span className={absent ? "text-amber-700" : ""}>{certHint}</span>}
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Score
          <input
            className={`field w-full disabled:bg-slate-100 disabled:cursor-not-allowed ${scoreTooLow || scoreTooHigh ? "!border-rose-400" : ""}`}
            value={form.score} onChange={(e) => set({ score: e.target.value })}
            type="number" inputMode="decimal" min="0" max="100" step="any"
            disabled={!received} placeholder={received ? "0 – 100" : "Unlocks when Qualified"}
            aria-invalid={scoreTooLow || scoreTooHigh}
          />
          {scoreTooLow && <span className="text-rose-600" role="alert">Below {MIN_PASS_SCORE}: no certificate. Choose another certificate status.</span>}
          {scoreTooHigh && <span className="text-rose-600" role="alert">The score cannot be more than 100.</span>}
        </label>

        <div className="sm:col-span-2 flex flex-col gap-1 text-xs text-slate-500">
          <label htmlFor="grade-auto">Grade (set automatically from the score)</label>
          <input
            id="grade-auto"
            className="field w-full bg-slate-100 cursor-not-allowed font-medium text-slate-800"
            value={grade}
            readOnly
            tabIndex={-1}
            placeholder={received ? "Enter the score to see the grade" : "Unlocks when Qualified"}
            aria-readonly="true"
          />
          <div className="flex flex-wrap gap-1.5 mt-0.5" aria-label="Grade bands">
            {[["90–100", "Elite+Gold"], ["75–89", "Elite+Silver"], ["60–74", "Elite"], ["40–59", "Successfully Completed"]].map(([range, name]) => (
              <span key={name} className={`px-2 py-0.5 rounded-full border text-[11px] ${grade === name ? "bg-teal/15 border-teal/40 text-teal font-medium" : "border-slate-200 text-slate-500"}`}>{range}: {name}</span>
            ))}
          </div>
        </div>

        <div className={`sm:col-span-2 flex flex-col gap-2 rounded-xl border px-4 py-3 transition ${received && top5Checked ? "border-amber-300 bg-amber-50 shadow-[0_0_0_3px_rgba(245,185,59,0.18)]" : received ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-60"}`}>
          <label className={`flex items-center gap-2.5 text-sm font-semibold text-slate-800 ${!received ? "cursor-not-allowed" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              className="w-5 h-5 accent-amber-500 shrink-0"
              checked={received && top5Checked}
              disabled={!received}
              onChange={(e) => set({ topPerformer: e.target.checked, nationalRank: e.target.checked ? form.nationalRank : "" })}
            />
            <span>★ NPTEL Top 5</span>
          </label>
          <span className="block text-xs text-slate-500">{received ? "Tick only if NPTEL has announced this student in the Top 5 for this course. It shows a gold star in the records table, the student’s panel, the student portal and the reports." : "Unlocks when the certificate status is Qualified."}</span>
        </div>

        <Text label="Remarks" value={form.remarks} onChange={(v) => set({ remarks: v })} span2 />

        <p className="sm:col-span-2 text-xs text-slate-500 -mt-1">
          The certificate file itself is uploaded separately from the student's detail panel, not typed in here.
        </p>
      </div>
    </Modal>
  );
}

function Text({ label, value, onChange, span2, ...rest }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`}>
      {label}
      <input className="field w-full disabled:bg-slate-100 disabled:cursor-not-allowed" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </label>
  );
}

function Select({ label, value, onChange, options, span2, required, disabled }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-500 ${span2 ? "sm:col-span-2" : ""}`}>
      {label}
      <select className="field w-full" value={value} required={required} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>{o || "Select..."}</option>
        ))}
      </select>
    </label>
  );
}

function Check({ label, checked, onChange, disabled }) {
  return (
    <label className={`flex items-center gap-2.5 text-sm sm:mt-5 min-h-[44px] sm:min-h-0 ${disabled ? "opacity-60" : ""}`}>
      <input type="checkbox" className="w-5 h-5 accent-blue-700" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
