import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBodyLock } from "../hooks/useBodyLock";
import Avatar from "./Avatar";
import { personName } from "../utils/person";

// Wide enough for the centred alert (tablets and desktops); phones get the bottom action sheet.
const useWide = () => {
  const q = "(min-width: 640px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
};

// Log out confirmation, built to feel like the system dialogs people already know:
//   Phones          a bottom action sheet (like iOS): one frosted card with the question and a red "Log out",
//                   and a separate "Stay signed in" card below it. Drag the sheet down, tap outside or press Esc to cancel.
//   Tablets/desktop a small centred alert with the two choices side by side.
// Nothing else on it: who is signing out, one sentence, two clear choices. The destructive action is red and
// text only, and "Stay signed in" is the one that has focus, so a stray Enter key never logs anyone out.
export default function LogoutDialog({ user, onConfirm, onCancel }) {
  useBodyLock();
  const wide = useWide();
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // swipe-down to dismiss (phones)
  const down = (e) => { start.current = e.clientY; setDragging(true); e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e) => { if (start.current !== null) setDy(Math.max(0, e.clientY - start.current)); };
  const up = () => {
    if (start.current === null) return;
    start.current = null;
    setDragging(false);
    if (dy > 90) onCancel();
    else setDy(0);
  };

  const head = (
    <div className="ap-head" onPointerDown={wide ? undefined : down} onPointerMove={wide ? undefined : move} onPointerUp={wide ? undefined : up} onPointerCancel={wide ? undefined : up}>
      <Avatar user={user} className="ap-avatar rounded-full text-lg" />
      <h3 id="lo-title" className="ap-title">Log out?</h3>
      <p id="lo-text" className="ap-text">
        {personName(user)}, your work is saved. You will need your username and password to sign back in.
      </p>
    </div>
  );

  return createPortal(
    <div className="app-shell modern ap-root">
      <div className="ap-backdrop" onClick={onCancel} aria-hidden="true" />
      {wide ? (
        <div role="alertdialog" aria-modal="true" aria-labelledby="lo-title" aria-describedby="lo-text" className="ap-alert ap-glass">
          {head}
          <div className="ap-row">
            <button type="button" className="ap-btn ap-cancel" onClick={onCancel} autoFocus>Stay signed in</button>
            <button type="button" className="ap-btn ap-danger" onClick={onConfirm}>Log out</button>
          </div>
        </div>
      ) : (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lo-title"
          aria-describedby="lo-text"
          className="ap-sheet"
          style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dragging ? "none" : undefined }}
        >
          <div className="ap-glass ap-card">
            {head}
            <button type="button" className="ap-btn ap-danger ap-top-line" onClick={onConfirm}>Log out</button>
          </div>
          <div className="ap-glass ap-card">
            <button type="button" className="ap-btn ap-cancel" onClick={onCancel} autoFocus>Stay signed in</button>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
