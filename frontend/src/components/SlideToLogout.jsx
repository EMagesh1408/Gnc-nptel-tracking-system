import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PowerIcon } from "./Icons";

// "Slide to log out" pill (replaces the old Log out button in the header).
// Drag the red knob right with mouse or touch: while dragging a red fill follows the knob
// and the "Log out" text fades out. Released before 85% of the track, the knob springs
// back; at 85% or more it snaps to the end, shows a spinner + "Logging out...", then calls
// the existing `onLogout` (AuthContext logout) exactly once. A plain click never logs out.
// Keyboard: focus the pill and press Enter. If `onLogout` throws/rejects, the knob resets.
const THRESHOLD = 0.85;
const SNAP_MS = 350; // time spent snapped at the end (spinner showing) before signing out

const clamp01 = (v) => Math.min(1, Math.max(0, v));

export default function SlideToLogout({ onLogout }) {
  const trackRef = useRef(null);
  const knobRef = useRef(null);
  const [geom, setGeom] = useState({ travel: 0, knobW: 0, inset: 4 });
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(false);

  const dragRef = useRef(null); // { id, startX, travel } for the active pointer drag
  const progressRef = useRef(0);
  const startedRef = useRef(false); // latched once a slide completes: logout fires only once
  const timerRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; clearTimeout(timerRef.current); };
  }, []);

  // Track travel = track width - knob width - the knob's left/right insets.
  const measure = () => {
    const track = trackRef.current;
    const knob = knobRef.current;
    if (!track || !knob) return 0;
    const inset = parseFloat(window.getComputedStyle(knob).left) || 0;
    const travel = Math.max(0, track.clientWidth - knob.clientWidth - inset * 2);
    setGeom({ travel, knobW: knob.clientWidth, inset });
    return travel;
  };

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setP = (p) => {
    progressRef.current = clamp01(p);
    setProgress(progressRef.current);
  };

  const commit = async () => {
    if (startedRef.current) return;
    startedRef.current = true;
    dragRef.current = null;
    setDragging(false);
    setP(1); // snap to the end (transition springs it there)
    setPending(true); // spinner in the knob + "Logging out..."
    try {
      await new Promise((resolve) => { timerRef.current = setTimeout(resolve, SNAP_MS); });
      await onLogout?.();
      // Success: stay snapped on "Logging out..." -- the caller signs out and unmounts us.
    } catch {
      if (!mountedRef.current) return;
      startedRef.current = false; // allow a retry
      setPending(false);
      setP(0); // springs back
    }
  };

  const onPointerDown = (e) => {
    if (pending || startedRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const travel = measure();
    if (travel <= 0) return;
    dragRef.current = { id: e.pointerId, startX: e.clientX, travel };
    setDragging(true);
    try { knobRef.current?.setPointerCapture(e.pointerId); } catch { /* already released */ }
    trackRef.current?.focus({ preventScroll: true });
    e.preventDefault(); // no text selection / touch scrolling while sliding
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    setP((e.clientX - d.startX) / d.travel);
  };

  const endDrag = (e, complete) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    dragRef.current = null;
    setDragging(false);
    if (complete && progressRef.current >= THRESHOLD) commit();
    else setP(0); // released too early (incl. a plain click): spring back, no logout
  };

  const onKeyDown = (e) => {
    if (e.key !== "Enter" || pending) return;
    e.preventDefault();
    commit();
  };

  const x = progress * geom.travel;

  return (
    <div
      ref={trackRef}
      className={`logout-pill${dragging ? " lp-dragging" : ""}`}
      data-tour="logout"
      title={pending ? "Logging out..." : "Slide to log out"}
      tabIndex={pending ? -1 : 0}
      role="slider"
      aria-label={pending ? "Logging out" : "Slide to log out"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-valuetext={pending ? "Logging out" : `${Math.round(progress * 100)}%`}
      aria-disabled={pending || undefined}
      onKeyDown={onKeyDown}
    >
      <span className="lp-fill" aria-hidden="true" style={{ width: geom.inset + geom.knobW + x }} />
      <span
        className={`lp-label${pending ? " lp-label-pending" : ""}`}
        aria-hidden="true"
        style={{ opacity: pending ? 1 : Math.max(0, 1 - progress * 1.2) }}
      >
        {pending ? "Logging out..." : "Log out"}
      </span>
      <span
        ref={knobRef}
        className="lp-dot"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)}
        style={{ transform: `translateY(-50%) translateX(${x}px)` }}
      >
        {pending ? <span className="lp-spinner" aria-hidden="true" /> : <PowerIcon size={17} />}
      </span>
    </div>
  );
}
