import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Generic spotlight tour. steps: [{ target: "<css selector>" | null, title, text }].
// A step whose target is missing or hidden on this screen size is skipped, so one list works on phone and desktop.
const PAD = 8;

// First visible element matching the selector (the selector may list several, e.g. desktop tabs and the phone dock).
const findVisible = (sel) => {
  if (!sel) return null;
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
};

export default function GuidedTour({ open, steps: allSteps, onFinish }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [vh, setVh] = useState(typeof window !== "undefined" ? window.innerHeight : 800);
  const cardRef = useRef(null);
  const lastFocus = useRef(null);

  const steps = useMemo(() => (open ? allSteps.filter((s) => !s.target || findVisible(s.target)) : []), [open, allSteps]);
  const step = steps[i];
  const last = i === steps.length - 1;
  const finish = useCallback(() => { setI(0); onFinish(); }, [onFinish]);

  const measure = useCallback(() => {
    const el = step && findVisible(step.target);
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  useEffect(() => {
    if (!open) return undefined;
    lastFocus.current = document.activeElement;
    setI(0);
    return () => { try { lastFocus.current?.focus?.({ preventScroll: true }); } catch { /* element gone */ } };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !step) return undefined;
    const el = findVisible(step.target);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (el) el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    measure();
    const t1 = setTimeout(measure, 250);
    const t2 = setTimeout(measure, 650);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return undefined;
    const on = () => { setVh(window.innerHeight); measure(); };
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on, true); };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return undefined;
    const key = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); finish(); }
      else if (e.key === "ArrowRight") { last ? finish() : setI((n) => n + 1); }
      else if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, last, finish]);

  useEffect(() => { if (open) cardRef.current?.querySelector("[data-gt-next]")?.focus({ preventScroll: true }); }, [open, i]);

  if (!open || !step) return null;

  let style;
  if (rect) {
    const cardH = cardRef.current?.offsetHeight || 230;
    const below = rect.top + rect.height + 14;
    const top = below + cardH + 12 < vh ? below : Math.max(12, rect.top - cardH - 14);
    style = { top, left: "50%", transform: "translateX(-50%)" };
  }

  return createPortal(
    <div className="gt-root" role="dialog" aria-modal="true" aria-labelledby="gt-title" aria-describedby="gt-text">
      {rect ? <div className="gt-spot" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} /> : <div className="gt-dim" />}
      <div ref={cardRef} className={`gt-card ${rect ? "" : "gt-card--center"}`} style={style}>
        <div className="gt-top">
          <span className="gt-count">Step {i + 1} of {steps.length}</span>
          {!last && <button type="button" className="gt-skip" onClick={finish}>Skip tour</button>}
        </div>
        <h2 id="gt-title" className="gt-title">{step.title}</h2>
        <p id="gt-text" className="gt-text">{step.text}</p>
        <div className="gt-dots" aria-hidden="true">{steps.map((_, n) => <span key={n} className={n === i ? "on" : ""} />)}</div>
        <div className="gt-actions">
          <button type="button" className="gt-btn gt-btn--ghost" onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>Back</button>
          <button type="button" className="gt-btn" data-gt-next onClick={() => (last ? finish() : setI((n) => n + 1))}>{last ? "Got it" : i === 0 ? "Start tour" : "Next"}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
