import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/* First-visit guided tour. Shows once per browser (remembered in localStorage), can be skipped at any step,
   and can be replayed from the "Tour" button in the header (see startTour in App.jsx). */

export const TOUR_KEY = "nptel_portal_tour_v1";
export const tourSeen = () => { try { return localStorage.getItem(TOUR_KEY) === "done"; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(TOUR_KEY, "done"); } catch { /* storage blocked: tour may show again, harmless */ } };

// target = CSS selector of the element to highlight (null = centred card). Missing targets fall back to centred.
const STEPS = [
  { target: null, title: "Welcome! 👋", text: "This quick tour shows you how to check your NPTEL course and send your certificate. It takes about 30 seconds." },
  { target: '[data-tour="reg"]', title: "1. Your register number", text: "Type your college register number here. Letters turn capital automatically." },
  { target: '[data-tour="name"]', title: "2. Your name", text: "Enter your full name exactly as it appears in your NPTEL records." },
  { target: '[data-tour="find"]', title: "3. Find my courses", text: "Tap this. Your courses appear with a status: Ready, Waiting for review, or Verified." },
  { target: '[data-tour="steps"]', title: "4. Upload your certificate", text: "When a course says “Ready to upload”, choose your PDF or photo. Your department checks it and marks it Verified." },
  { target: '[data-tour="top"]', title: "5. NPTEL Top 5 ⭐", text: "Like the gold badge on this sample certificate: it appears only for students who are in the NPTEL Top 5 for a course." },
  { target: null, title: "You’re all set!", text: "You can replay this tour any time with the “Tour” button at the top." },
];

const PAD = 8;
// An element hidden on this screen size (zero size) counts as missing, so its step is skipped.
const find = (sel) => {
  const el = sel ? document.querySelector(sel) : null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
};

export default function Tour({ open, onClose }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const cardRef = useRef(null);
  const lastFocus = useRef(null);

  // Steps whose target is not on this page are skipped (e.g. the Top 5 example only exists in the info section).
  const steps = React.useMemo(() => (open ? STEPS.filter((s) => !s.target || find(s.target)) : []), [open]);
  const step = steps[i];
  const last = i === steps.length - 1;

  const finish = useCallback(() => { markSeen(); setI(0); onClose(); }, [onClose]);

  const measure = useCallback(() => {
    if (!step) return;
    const el = find(step.target);
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    setI(0);
    return () => { try { lastFocus.current?.focus?.(); } catch { /* element gone */ } };
  }, [open]);

  // Scroll the target into view, then measure it (after the scroll settles).
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = find(step.target);
    if (el) el.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    measure();
    const t1 = setTimeout(measure, 250);
    const t2 = setTimeout(measure, 600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    const on = () => { measure(); setBox({ w: window.innerWidth, h: window.innerHeight }); };
    on();
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on, true); };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    const key = (e) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight" || e.key === "Enter") { if (document.activeElement?.dataset?.tourSkip !== undefined) return; e.preventDefault(); last ? finish() : setI((n) => n + 1); }
      else if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, last, finish]);

  useEffect(() => { if (open) cardRef.current?.querySelector("[data-tour-next]")?.focus({ preventScroll: true }); }, [open, i]);

  if (!open || !step) return null;

  // Place the card below the highlighted element, or above when there is no room; centred when there is no target.
  let style = {};
  if (rect && box.h) {
    const cardH = cardRef.current?.offsetHeight || 220;
    const below = rect.top + rect.height + 14;
    const top = below + cardH + 12 < box.h ? below : Math.max(12, rect.top - cardH - 14);
    style = { top, left: "50%", transform: "translateX(-50%)" };
  }

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      {rect ? <div className="tour-spot" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} /> : <div className="tour-dim" />}
      <div ref={cardRef} className={`tour-card ${rect ? "" : "tour-card--center"}`} style={style}>
        <div className="tour-top">
          <span className="tour-count">Step {i + 1} of {steps.length}</span>
          {!last && <button type="button" className="tour-skip" data-tour-skip onClick={finish}>Skip tour</button>}
        </div>
        <h2 id="tour-title" className="tour-title">{step.title}</h2>
        <p id="tour-text" className="tour-text">{step.text}</p>
        <div className="tour-dots" aria-hidden="true">{steps.map((_, n) => <span key={n} className={n === i ? "is-on" : ""} />)}</div>
        <div className="tour-actions">
          <button type="button" className="tour-btn tour-btn--ghost" onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>Back</button>
          <button type="button" className="tour-btn" data-tour-next onClick={() => (last ? finish() : setI((n) => n + 1))}>{last ? "Got it" : i === 0 ? "Start tour" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
