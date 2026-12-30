import { useEffect, useRef, useState } from "react";
import api, { errorText } from "./api";
import { prepareCertificate, RULE, kb } from "./certificate";
import { FALLBACK_APP_INFO, mergeAppInfo } from "./appInfo";
import Tour, { tourSeen } from "./Tour";

/* ---------- icons (inline, no extra library) ---------- */
const Icon = ({ children, size = 20, className = "", sw = 1.8 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{children}</svg>
);
const IdIcon = (p) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="11" r="2" /><path d="M6.5 16c.6-1.4 1.6-2 2.5-2s1.9.6 2.5 2M14 10h4M14 13.5h3" /></Icon>;
const UserIcon = (p) => <Icon {...p}><circle cx="12" cy="8" r="4" /><path d="M4 20c1.2-3.5 4.2-5 8-5s6.8 1.5 8 5" /></Icon>;
const SearchIcon = (p) => <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></Icon>;
const UploadIcon = (p) => <Icon {...p}><path d="M12 16V4m0 0L8 8m4-4l4 4M5 20h14" /></Icon>;
const CheckIcon = (p) => <Icon {...p} sw={2.2}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
const ClockIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>;
const InfoIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Icon>;
const FileIcon = (p) => <Icon {...p}><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5" /></Icon>;
const ShieldIcon = (p) => <Icon {...p}><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></Icon>;
const StarIcon = (p) => <svg width={p.size || 16} height={p.size || 16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={p.className}><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5z" /></svg>;
const SparkIcon = (p) => <svg width={p.size || 16} height={p.size || 16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={p.className}><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2z" /><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" /></svg>;
const LockIcon = (p) => <Icon {...p}><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 118 0v3" /></Icon>;
const ArrowIcon = (p) => <Icon {...p} sw={2}><path d="M5 12h14m0 0l-6-6m6 6l-6 6" /></Icon>;
const BellIcon = (p) => <Icon {...p}><path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.3 21a2 2 0 003.4 0" /></Icon>;
const BadgeIcon = (p) => <Icon {...p}><path d="M12 2.8l2.4 1.7 2.9-.2 1 2.8 2.3 1.8-1.1 2.7 1.1 2.7-2.3 1.8-1 2.8-2.9-.2L12 21.2l-2.4-1.7-2.9.2-1-2.8L3.4 15l1.1-2.7L3.4 9.6l2.3-1.8 1-2.8 2.9.2L12 2.8z" /><path d="M8.8 12.2l2.1 2.1 4.4-4.5" /></Icon>;
const MailIcon = (p) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7l8 6 8-6" /></Icon>;
const Spinner = () => <svg className="animate-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" /><path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;

/* ---------- how each course state looks ---------- */
const STATE = {
  ready: { label: "Ready to upload", icon: UploadIcon },
  pending: { label: "Waiting for verification", icon: ClockIcon },
  verified: { label: "Verified", icon: CheckIcon },
  notReady: { label: "Not ready yet", icon: InfoIcon },
};

const initials = (name = "") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
const firstName = (name = "") => name.trim().split(/\s+/)[0] || "there";

function Alert({ tone = "error", children }) {
  const ok = tone !== "error";
  return (
    <div role={ok ? "status" : "alert"} className={`alert ${ok ? "alert--ok" : "alert--error"}`}>
      {ok ? <CheckIcon size={20} className="alert-icon" /> : <InfoIcon size={20} className="alert-icon" />}
      <div>{children}</div>
    </div>
  );
}

/* ---------- progress: Find → Review → Upload ---------- */
function StepsBar({ current }) {
  const steps = [
    ["Find", "Your record"],
    ["Review", "Course status"],
    ["Upload", "Certificate"],
  ];
  return (
    <ol className="steps-bar" aria-label="Progress">
      {steps.map(([label, hint], i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className={`step ${done ? "step--done" : ""} ${active ? "step--active" : ""}`} aria-current={active ? "step" : undefined}>
            <span className="step-dot">{done ? <CheckIcon size={13} /> : i + 1}</span>
            <span className="step-copy"><strong>{label}</strong><small>{hint}</small></span>
            {i < steps.length - 1 && <span className="step-line" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- confetti burst after a successful upload (decoration only) ---------- */
const CONFETTI = Array.from({ length: 38 }, (_, i) => {
  const a = (i / 38) * Math.PI * 2 + (i % 3) * 0.2;
  const dist = 100 + (i * 41) % 150;
  return {
    x: Math.round(Math.cos(a) * dist),
    y: Math.round(Math.sin(a) * dist * 0.8 - 40),
    r: (i * 97) % 540 - 270,
    d: (i % 6) * 40,
    c: ["#ffd76a", "#6d7cff", "#f472b6", "#34d399", "#60a5fa", "#fbbf24"][i % 6],
    w: 6 + (i % 3) * 3,
  };
});
function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {CONFETTI.map((p, i) => (
        <span key={i} className="confetti-bit" style={{ width: p.w, height: p.w * 0.5, background: p.c, "--x": `${p.x}px`, "--y": `${p.y + 120}px`, "--r": `${p.r}deg`, animationDelay: `${p.d}ms` }} />
      ))}
    </div>
  );
}

/* ---------- certificate artwork for the hero (decoration only) ---------- */
function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true" data-tour="top">
      <span className="art-orbit art-orbit--a" />
      <span className="art-orbit art-orbit--b" />
      <div className="art-back" />
      <div className="art-card">
        <div className="art-brand">
          <span className="art-mark">N</span>
          <span>
            <span className="art-kicker">NPTEL · IIT MADRAS</span>
            <span className="art-sub">Certificate of Completion</span>
          </span>
        </div>
        <div className="art-rule" />
        <div className="art-name">Your Name</div>
        <div className="art-lines"><span /><span /></div>
        <div className="art-meta">
          <div><span className="art-meta-label">COURSE</span><span className="art-meta-value">Design Thinking</span></div>
          <div><span className="art-meta-label">RESULT</span><span className="art-meta-value">Elite + Gold</span></div>
        </div>
        <div className="art-bottom">
          <div className="art-sign"><span /><small>Programme Coordinator</small></div>
          <div className="art-seal"><StarIcon size={18} /><span>VERIFIED</span></div>
        </div>
      </div>
      <span className="art-chip art-chip--verified"><CheckIcon size={14} /> Verified</span>
      <span className="art-chip art-chip--gold"><StarIcon size={13} /> NPTEL Top 5</span>
      <span className="art-spark art-spark--1"><SparkIcon size={18} /></span>
      <span className="art-spark art-spark--2"><SparkIcon size={12} /></span>
      <span className="art-spark art-spark--3"><StarIcon size={14} /></span>
    </div>
  );
}

/* ---------- tracker inside every course ---------- */
const STAGE_DONE = { ready: 1, pending: 2, verified: 3, notReady: 0 };
function Tracker({ state }) {
  const done = STAGE_DONE[state] ?? 0;
  const labels = ["Qualified", "Uploaded", "Verified"];
  return (
    <ol className="tracker" aria-label="Certificate progress">
      {labels.map((l, i) => {
        const on = i < done;
        const now = i === done && state !== "notReady";
        return (
          <li key={l} className={`tracker-step ${i < 2 ? "tracker-step--grow" : ""}`}>
            <span className="tracker-pill">
              <span className={`tracker-dot ${on ? "is-on" : ""} ${now ? "is-now" : ""}`}>{on ? <CheckIcon size={13} /> : i + 1}</span>
              <span className={`tracker-label ${on || now ? "is-ink" : ""}`}>{l}</span>
            </span>
            {i < 2 && <span className={`tracker-line ${i < done - 1 ? "is-on" : ""}`} />}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- one course's certificate picking + upload ---------- */
function useCertificateUpload(course, identity, onUploaded) {
  const inputRef = useRef(null);
  const alive = useRef(true);
  const takeSeq = useRef(0);
  const lastProgress = useRef(0);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const take = async (chosen) => {
    const id = ++takeSeq.current; // only the most recent selection may change the card
    setError(""); setNote(""); setFile(null);
    if (!chosen) { setPreparing(false); return; }
    setPreparing(true);
    try {
      const prepared = await prepareCertificate(chosen);
      if (!alive.current || id !== takeSeq.current) return;
      setFile(prepared.file);
      setNote(prepared.note);
    } catch (err) {
      if (alive.current && id === takeSeq.current) setError(err.message);
    } finally {
      if (alive.current && id === takeSeq.current) setPreparing(false);
    }
  };
  const pick = (e) => {
    const chosen = e.target.files[0];
    e.target.value = "";
    if (!busy && !preparing) take(chosen);
  };
  const drop = (e) => { e.preventDefault(); setDrag(false); if (!busy && !preparing) take(e.dataTransfer.files?.[0]); };

  const send = async () => {
    if (!file) return;
    setBusy(true); setError(""); setProgress(0); lastProgress.current = 0;
    try {
      const fd = new FormData();
      fd.append("registerNumber", identity.registerNumber);
      fd.append("name", identity.name);
      fd.append("recordId", course.id);
      fd.append("certificate", file, file.name);
      const { data } = await api.post("/portal/upload", fd, {
        onUploadProgress: (ev) => {
          if (!ev.total) return;
          const p = Math.round((ev.loaded / ev.total) * 100);
          // Update at most every 5% so the bar does not re-render on every network event.
          if (p === 100 || p - lastProgress.current >= 5) {
            lastProgress.current = p;
            if (alive.current) setProgress(p);
          }
        },
      });
      if (!alive.current) return;
      if (!data?.course?.id) {
        setError("The server did not confirm the upload. Please check your record before uploading again.");
        return;
      }
      onUploaded(data.course);
      setFile(null);
    } catch (err) {
      if (alive.current) setError(errorText(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return { inputRef, file, note, preparing, busy, progress, error, drag, setDrag, pick, drop, send };
}

/* ---------- one course ---------- */
function CourseCard({ course, identity, onUploaded, index }) {
  const { inputRef, file, note, preparing, busy, progress, error, drag, setDrag, pick, drop, send } = useCertificateUpload(course, identity, onUploaded);
  const look = STATE[course.state] || STATE.notReady;
  const StateIcon = look.icon;
  const top = course.topPerformer;

  return (
    <li className={`course-card ${top ? "course-card--top" : ""}`} style={{ animationDelay: `${Math.min(index, 6) * 70}ms` }}>
      {top && <span className="top-ribbon"><StarIcon size={13} /> NPTEL Top 5</span>}

      <div className="course-head">
        <span className={`course-mark tone-${course.state}`} aria-hidden="true"><StateIcon size={22} /></span>
        <div className="course-title-wrap">
          <h3 className={`course-title ${top ? "has-ribbon" : ""}`}>{course.courseName}</h3>
          {course.session && <p className="course-session">{course.session}</p>}
          <span className={`pill tone-${course.state}`}>{look.label}</span>
        </div>
      </div>

      {course.state !== "notReady" && <Tracker state={course.state} />}

      <p className="course-text">
        {course.result && course.state === "notReady" && <strong>{course.result}. </strong>}
        {course.text}
      </p>
      {top && <p className="course-gold">Congratulations! You are in the NPTEL Top 5 for this course.</p>}

      {course.canUpload && (
        <div className="upload-wrap">
          <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="hidden" onChange={pick} />
          {!file ? (
            <button
              type="button"
              onClick={() => { if (!preparing && !busy) inputRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); if (!preparing && !busy) setDrag(true); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
              onDrop={drop}
              disabled={preparing || busy}
              className={`dropzone ${drag ? "is-drag" : ""}`}
            >
              <span className="dropzone-icon"><UploadIcon size={24} /></span>
              <span className="dropzone-title">{preparing ? "Preparing picture…" : "Choose your certificate"}</span>
              <span className="dropzone-hint">Tap to browse{typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches ? " or drop a file here" : ""}</span>
              <span className="dropzone-rule">{RULE}</span>
            </button>
          ) : (
            <>
              <div className="file-row">
                <span className="file-mark tone-ready"><FileIcon size={22} /></span>
                <div className="file-copy">
                  <div className="file-name">{file.name}</div>
                  <div className="file-meta">{kb(file.size)}, ready to upload</div>
                </div>
              </div>
              {busy && (
                <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Upload progress">
                  {progress > 0 && progress < 100 ? <div className="progress-fill" style={{ transform: `scaleX(${progress / 100})` }} /> : <div className="progress-slide" />}
                </div>
              )}
              <div className="upload-actions">
                <button type="button" className="primary-btn primary-btn--small" disabled={busy} onClick={send}>{busy ? <><Spinner /> Uploading</> : <><UploadIcon size={19} /> Upload certificate</>}</button>
                <button type="button" className="quiet-btn" disabled={busy} onClick={() => inputRef.current?.click()}>Change</button>
              </div>
            </>
          )}
          {note && <p className="soft-note">{note}</p>}
          {error && <Alert>{error}</Alert>}
        </div>
      )}
    </li>
  );
}

/* ---------- step 1: find the student ---------- */
function FindForm({ form, setForm, onSubmit, busy, error, appInfo }) {
  const [slow, setSlow] = useState(false);
  // A free server that was asleep can take up to a minute: tell the student why it is slow instead of leaving them guessing.
  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, [busy]);

  const regBad = !!error && !form.registerNumber.trim();
  const nameBad = !!error && !form.name.trim();

  return (
    <form onSubmit={onSubmit} className="finder-card" noValidate>
      <div className="finder-top">
        <div>
          <span className="finder-kicker"><LockIcon size={13} /> Private &amp; secure</span>
          <h2 className="finder-title">Find your courses</h2>
          <p className="finder-sub">Enter your details exactly as they appear in your NPTEL records.</p>
        </div>
        <span className="finder-orb" aria-hidden="true"><SearchIcon size={24} /></span>
      </div>

      <div className="form-fields">
        <label className="field" htmlFor="reg" data-tour="reg">
          <span className="field-label">Register number</span>
          <span className="field-shell" data-invalid={regBad}>
            <IdIcon className="field-icon" />
            <input id="reg" className="field-input uppercase placeholder:normal-case" value={form.registerNumber} onChange={(e) => setForm({ ...form, registerNumber: e.target.value.toUpperCase() })} placeholder="e.g. 2413141058070" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" required maxLength={40} aria-invalid={regBad} />
          </span>
        </label>
        <label className="field" htmlFor="nm" data-tour="name">
          <span className="field-label">Your name</span>
          <span className="field-shell" data-invalid={nameBad}>
            <UserIcon className="field-icon" />
            <input id="nm" className="field-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Magesh Kumar E, as per NPTEL records" autoComplete="name" required maxLength={120} aria-invalid={nameBad} />
          </span>
        </label>
      </div>

      {error && <Alert>{error}</Alert>}

      <button type="submit" className="primary-btn" disabled={busy} data-tour="find">
        <span className="btn-sheen" aria-hidden="true" />
        {busy ? <><Spinner /> Searching</> : <><SearchIcon size={20} /> Find my courses <ArrowIcon size={18} /></>}
      </button>

      <p className="finder-note"><ShieldIcon size={15} /> No password needed. Your details are never shown publicly.</p>
      {slow && <p className="soft-note" role="status">The server is waking up. The first search can take up to a minute. Please wait.</p>}
      <p className="finder-help">{appInfo.helpNote}</p>
    </form>
  );
}

/* ---------- results header ---------- */
function StudentSummary({ data, onReset }) {
  const count = (s) => data.courses.filter((c) => c.state === s).length;
  const tops = data.courses.filter((c) => c.topPerformer).length;
  const tiles = [
    ["ready", "Ready to upload", count("ready")],
    ["pending", "Waiting for review", count("pending")],
    ["verified", "Verified", count("verified")],
    ["notReady", "Not ready", count("notReady")],
  ].filter((t) => t[2] > 0);
  const first = firstName(data.student.name);
  return (
    <section aria-label="Student" className="student-summary">
      <div className="student-row">
        <span className="avatar-ring">
          <span className="avatar">{initials(data.student.name)}</span>
          {tops > 0 && <span className="avatar-star" title="NPTEL Top 5"><StarIcon size={13} /></span>}
        </span>
        <div className="student-copy">
          <span className="eyebrow eyebrow--light">Welcome back</span>
          <h1 className="student-name">{first}</h1>
          <p className="student-meta">{data.student.name} · {data.student.registerNumber}</p>
        </div>
        <button type="button" className="ghost-btn" onClick={onReset}>Not you?</button>
      </div>

      {tiles.length > 0 && (
        <div className={`stats-grid ${tiles.length >= 4 ? "stats-grid--4" : ""}`}>
          {tiles.map(([k, label, n], i) => (
            <div key={k} className={`stat-tile stat-tile--${k}`} style={{ animationDelay: `${120 + i * 70}ms` }}>
              <div className="stat-number">{n}</div>
              <div className="stat-label">{label}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------- what the portal does (landing only) ---------- */
const INFO_CARDS = [
  { n: "01", icon: IdIcon, title: "Find your record", text: "Use the register number and name from your college record. No password to remember, no account to create." },
  { n: "02", icon: BadgeIcon, title: "See what counts", text: "Each course shows its real result and whether a certificate is ready, waiting for review or fully verified." },
  { n: "03", icon: UploadIcon, title: "Upload once", text: "Send a clear PDF or picture. Your department reviews it, then the certificate is marked verified." },
];

function InfoSection() {
  return (
    <section className="info-section">
      <div className="section-heading">
        <span className="section-kicker">Simple by design</span>
        <h2>Three quiet steps.<br /><span>One verified certificate.</span></h2>
        <p>A calm, guided experience from your first search to your department's final tick.</p>
      </div>

      <div className="bento" data-tour="steps">
        {INFO_CARDS.map(({ n, icon: CardIcon, title, text }) => (
          <article key={n} className="bento-card">
            <span className="bento-num">{n}</span>
            <span className="bento-icon"><CardIcon size={22} /></span>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}

        <article className="bento-feature">
          <div className="bento-feature-copy">
            <span className="bento-chip"><ShieldIcon size={14} /> Privacy first</span>
            <h3>Your certificate stays between you and your college.</h3>
            <p>Files are never public. Only your department can open and verify what you send, and every upload is recorded.</p>
          </div>
          <div className="feature-art" aria-hidden="true">
            <span className="feature-ring feature-ring--1" />
            <span className="feature-ring feature-ring--2" />
            <span className="feature-ring feature-ring--3" />
            <span className="feature-lock"><LockIcon size={30} /></span>
          </div>
        </article>
      </div>
    </section>
  );
}

function Header({ appInfo, onTour }) {
  return (
    <header className="site-header">
      <div className="brand">
        <span className="brand-mark"><img src="/favicon.png" alt="" width="34" height="34" /></span>
        <span className="brand-copy">
          <strong>{appInfo.appName}</strong>
          <small>{appInfo.collegeName}</small>
        </span>
      </div>
      <div className="header-actions">
        {onTour && <button type="button" className="help-link tour-help-btn" onClick={onTour}><InfoIcon size={15} /> Tour</button>}
        <span className="secure-chip" aria-label="Secure upload"><ShieldIcon size={15} /><span>Secure upload</span></span>
        {appInfo.supportEmail && (
          <a className="help-link" href={`mailto:${appInfo.supportEmail}`}><MailIcon size={15} /> Help</a>
        )}
      </div>
    </header>
  );
}

function Footer({ appInfo }) {
  return (
    <footer className="site-footer">
      <div className="footer-brand">
        <span className="footer-mark"><SparkIcon size={14} /></span>
        <span>{appInfo.collegeName} · NPTEL certificate verification</span>
      </div>
      <p>{appInfo.footerNote}</p>
      <p className="footer-help">{appInfo.helpNote}{appInfo.supportEmail ? <> Or email <a href={`mailto:${appInfo.supportEmail}`}>{appInfo.supportEmail}</a>.</> : null}</p>
      <p className="footer-credit">
        <span className="footer-credit-year">© 2026</span>
        <span className="footer-credit-sep" aria-hidden="true">·</span>
        <span>All Rights Reserved by <strong>E Magesh Kumar</strong></span>
        <span className="footer-credit-sep" aria-hidden="true">·</span>
        <span>BSc CS 2024–27</span>
      </p>
    </footer>
  );
}

export default function App() {
  const [appInfo, setAppInfo] = useState(FALLBACK_APP_INFO);
  const [form, setForm] = useState({ registerNumber: "", name: "" });
  const [identity, setIdentity] = useState(null); // what the server accepted: sent again with every upload
  const [data, setData] = useState(null);
  const dataRef = useRef(null); // mirror of `data` for async callbacks that may outlive a reset
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [tourOpen, setTourOpen] = useState(false);
  const stageRef = useRef(null);
  const successRef = useRef(null);

  // Branding and copy can come from the server (GET /api/portal/app-info). The fallback above keeps the portal complete if it is slow.
  useEffect(() => {
    let alive = true;
    api.get("/portal/app-info")
      .then(({ data: info }) => { if (alive) setAppInfo(mergeAppInfo(info)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Open the tour automatically only for someone who has never seen it (first visit on this browser).
  useEffect(() => {
    if (tourSeen()) return;
    const t = setTimeout(() => setTourOpen(true), 900);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    document.title = `${appInfo.appName} · ${appInfo.collegeName}`;
  }, [appInfo]);

  const find = async (e) => {
    e.preventDefault();
    const who = { registerNumber: form.registerNumber.trim().toUpperCase(), name: form.name.trim() };
    if (!who.registerNumber || !who.name) { setError("Enter both your register number and your name."); return; }
    setBusy(true); setError(""); setDone("");
    try {
      const { data: res } = await api.post("/portal/lookup", who);
      // Never assume the response shape: a wrong/old API address can return HTML or a partial object.
      if (!res || !res.student || !Array.isArray(res.courses)) {
        setError("We could not read your record. Please try again in a moment.");
        return;
      }
      // Send the server's own accepted spelling with uploads, not the raw typed text.
      setIdentity({
        registerNumber: res.student.registerNumber || who.registerNumber,
        name: res.student.name || who.name,
      });
      dataRef.current = res;
      setData(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // After a successful search or upload, bring the new content into view (matters on phones).
  useEffect(() => {
    if (data) stageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data?.student?.registerNumber]);

  const updateCourse = (updated) => {
    const current = dataRef.current;
    // If the student pressed "Not you?" while an upload was finishing, `current` is null: ignore it
    // rather than crashing on a missing courses list.
    if (!current || !Array.isArray(current.courses) || !updated?.id) return;
    const next = { ...current, courses: current.courses.map((c) => (c.id === updated.id ? updated : c)) };
    dataRef.current = next;
    setData(next);
    setDone("Certificate uploaded. It will count after your HOD verifies it.");
    // The success card is below the stage, so scroll to it (not back to the top).
    requestAnimationFrame(() => successRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const reset = () => {
    dataRef.current = null;
    setData(null); setIdentity(null); setForm({ registerNumber: "", name: "" }); setError(""); setDone("");
  };

  // One look at the course states drives both the progress steps and the caption under them.
  const courses = data?.courses || [];
  const hasReady = courses.some((c) => c.state === "ready");
  const hasPending = courses.some((c) => c.state === "pending");
  const allVerified = courses.length > 0 && courses.every((c) => c.state === "verified");
  const step = !data ? 0 : hasReady ? 2 : hasPending || allVerified ? 3 : 1;
  const caption = !data
    ? ""
    : hasReady
      ? "A certificate is ready for you"
      : hasPending
        ? "Your upload is waiting for review"
        : allVerified
          ? "Everything is verified. Well done!"
          : courses.some((c) => c.state === "verified")
            ? "Some certificates are verified"
            : "Your result has not been updated yet";

  return (
    <div className="page">
      <div className="stage" ref={stageRef}>
        <div className="stage-inner">
          <Header appInfo={appInfo} onTour={!data ? () => setTourOpen(true) : undefined} />

          {appInfo.announcement && (
            <div className="announcement"><BellIcon size={16} /><span>{appInfo.announcement}</span></div>
          )}

          {!data ? (
            <section className="landing">
              <div className="landing-copy">
                <span className="eyebrow"><SparkIcon size={14} /> {appInfo.portalLabel}</span>
                <h1 className="hero-title">{appInfo.heroTitle}</h1>
                <p className="hero-sub">{appInfo.heroSubtitle}</p>
                <ul className="trust-list">
                  <li><CheckIcon size={15} /> No login needed</li>
                  <li><CheckIcon size={15} /> HOD reviewed</li>
                  <li><CheckIcon size={15} /> Private files</li>
                </ul>
                <HeroArt />
              </div>

              <div className="landing-form">
                <FindForm form={form} setForm={setForm} onSubmit={find} busy={busy} error={error} appInfo={appInfo} />
                <p className="under-form"><LockIcon size={14} /> Your register number and name unlock only your own record.</p>
              </div>
            </section>
          ) : (
            <section className="results-stage">
              <div className="results-steps">
                <StepsBar current={step} />
                <span className="results-caption">{caption}</span>
              </div>
              <StudentSummary data={data} onReset={reset} />
            </section>
          )}
        </div>
      </div>

      <main className="body-wrap">
        {!data ? (
          <InfoSection />
        ) : (
          <div className="results-body">
            {done && (
              <div className="success-card" ref={successRef} role="status" aria-live="polite">
                <Confetti />
                <span className="success-mark"><CheckIcon size={30} /></span>
                <p className="success-title">Certificate uploaded</p>
                <p className="success-sub">It will count after your HOD verifies it.</p>
              </div>
            )}

            {data.courses.length === 0 ? (
              <Alert tone="ok">No courses are on your record yet. Ask your staff to add your NPTEL course first.</Alert>
            ) : (
              <>
                <div className="results-heading">
                  <div>
                    <span className="section-kicker">Your record</span>
                    <h2>Your courses <span className="count-chip">{data.courses.length}</span></h2>
                  </div>
                  {hasReady && <span className="results-hint">A certificate is ready — upload it below</span>}
                </div>
                <ul className="course-list">
                  {data.courses.map((c, i) => <CourseCard key={c.id} index={i} course={c} identity={identity} onUploaded={updateCourse} />)}
                </ul>
              </>
            )}
          </div>
        )}
      </main>

      <Footer appInfo={appInfo} />
      <Tour open={tourOpen && !data} onClose={() => setTourOpen(false)} />
    </div>
  );
}
