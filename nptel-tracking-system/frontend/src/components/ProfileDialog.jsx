import React, { useRef, useState } from "react";
import api from "../api";
import Modal from "./Modal";
import Avatar from "./Avatar";
import TextSizeControl from "./TextSizeControl";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../context/ThemeContext";
import { useDisplay, DESIGNS } from "../context/DisplayContext";
import { fileToAvatarDataUrl } from "../utils/image";
import { ROLE_LABEL, personName } from "../utils/person";
import { UserIcon, LockIcon, AlertIcon, CheckIcon } from "./Icons";

const msg = (err, fallback) => err?.response?.data?.message || err?.message || fallback;

function Section({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
      {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

// "Profile & settings": profile photo (add / change / remove), the admin's own display name, text size,
// light / dark theme and a self-service password change. Opened from the person menu in the top bar.
export default function ProfileDialog({ onClose }) {
  const { user, updateUser, replaceToken } = useAuth();
  const { showToast } = useToast();
  const { mode, setMode } = useTheme();
  const { contrast, setContrast, design, setDesign } = useDisplay();
  const fileRef = useRef(null);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const [name, setName] = useState(user?.fullName || user?.name || "");
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState("");
  const isAdmin = user?.role === "admin";

  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError("");
    setPhotoBusy(true);
    try {
      const image = await fileToAvatarDataUrl(file);
      const { data } = await api.put("/auth/avatar", { image });
      updateUser(data.user);
      showToast("Profile photo updated", "success");
    } catch (err) {
      setPhotoError(msg(err, "Could not update the photo"));
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    setPhotoError("");
    setPhotoBusy(true);
    try {
      const { data } = await api.delete("/auth/avatar");
      updateUser(data.user);
      showToast("Profile photo removed", "success");
    } catch (err) {
      setPhotoError(msg(err, "Could not remove the photo"));
    } finally {
      setPhotoBusy(false);
    }
  };

  const saveName = async (e) => {
    e.preventDefault();
    setNameError("");
    setNameBusy(true);
    try {
      const { data } = await api.put("/auth/profile", { fullName: name });
      updateUser(data.user);
      setName(data.user.fullName || data.user.name);
      showToast("Name updated", "success");
    } catch (err) {
      setNameError(msg(err, "Could not save the name"));
    } finally {
      setNameBusy(false);
    }
  };

  const pwProblem =
    pw.next && (pw.next.length < 8 ? "At least 8 characters" : !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next) ? "Include a letter and a number" : "");
  const savePassword = async (e) => {
    e.preventDefault();
    setPwError("");
    if (!pw.current) return setPwError("Enter your current password");
    if (!pw.next || pwProblem) return setPwError(pwProblem || "Enter a new password");
    if (pw.next !== pw.again) return setPwError("The two new passwords do not match");
    setPwBusy(true);
    try {
      const { data } = await api.put("/auth/password", { currentPassword: pw.current, newPassword: pw.next });
      replaceToken(data.token);
      setPw({ current: "", next: "", again: "" });
      setPwOpen(false);
      showToast(data.message || "Password changed", "success");
    } catch (err) {
      setPwError(msg(err, "Could not change the password"));
    } finally {
      setPwBusy(false);
    }
  };

  const ErrorLine = ({ children }) => (
    <p className="mt-2 flex items-start gap-1.5 text-xs text-rose-600" role="alert"><span className="mt-0.5"><AlertIcon size={14} /></span>{children}</p>
  );

  return (
    <Modal
      size="md"
      title="Profile & settings"
      subtitle={`${personName(user)} · ${ROLE_LABEL[user?.role] || ""}`}
      onClose={onClose}
      footer={<button type="button" className="btn-primary" onClick={onClose}>Done</button>}
    >
      <div className="space-y-4">
        <Section title="Profile photo" hint="JPG, PNG or WebP. It is cropped to a square and made small automatically.">
          <div className="flex items-center gap-4">
            <Avatar user={user} className="w-20 h-20 rounded-3xl text-2xl pf-avatar" />
            <div className="min-w-0 flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
              <button type="button" className="btn-primary" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
                {photoBusy ? "Working…" : user?.avatar ? "Change photo" : "Add photo"}
              </button>
              {user?.avatar && (
                <button type="button" className="btn-secondary" disabled={photoBusy} onClick={removePhoto}>Remove photo</button>
              )}
            </div>
          </div>
          {photoError && <ErrorLine>{photoError}</ErrorLine>}
        </Section>

        <Section title="Name" hint={isAdmin ? "Shown in the greeting and the top bar." : "Your name is set by the administrator."}>
          {isAdmin ? (
            <form onSubmit={saveName} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><UserIcon size={15} /></span>
                <input className="field w-full !pl-9" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. NPTEL Admin" autoComplete="off" />
              </div>
              <button type="submit" className="btn-primary" disabled={nameBusy || name.trim() === (user?.fullName || user?.name)}>{nameBusy ? "Saving…" : "Save name"}</button>
            </form>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm">
              <span className="text-slate-400"><UserIcon size={16} /></span>
              <span className="font-medium text-slate-800 truncate">{personName(user)}</span>
            </div>
          )}
          {nameError && <ErrorLine>{nameError}</ErrorLine>}
        </Section>

        <Section title="Appearance" hint="Saved on this device.">
          <div className="text-xs font-medium text-slate-600 mb-2">Theme</div>
          <div className="ts-seg" role="radiogroup" aria-label="Theme">
            {[["light", "Light", "Default"], ["dark", "Dark", "Easy on the eyes"], ["auto", "Auto", "Follows your device"]].map(([id, label, sub]) => (
              <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)} className={`ts-opt ${mode === id ? "on" : ""}`}>
                <span className="text-sm font-semibold leading-tight">{label}</span>
                <span className="ts-label">{sub}</span>
              </button>
            ))}
          </div>

          <div className="text-xs font-medium text-slate-600 mt-5 mb-2">Text size</div>
          <TextSizeControl />

          <button type="button" role="switch" aria-checked={contrast === "high"} onClick={() => setContrast(contrast === "high" ? "normal" : "high")} className="mt-5 w-full flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-3 text-left hover:bg-slate-50 transition">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-slate-800">Darker text</span>
              <span className="block text-xs text-slate-500 mt-0.5">Strongest contrast: grey text becomes almost black on the light theme and bright white on the dark theme.</span>
            </span>
            <span className={`relative shrink-0 w-10 h-6 rounded-full transition-colors ${contrast === "high" ? "bg-indigo-600" : "bg-slate-300"}`} aria-hidden="true">
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${contrast === "high" ? "translate-x-4" : ""}`} />
            </span>
          </button>
        </Section>

        <Section title="Dashboard design" hint="Choose the colour design of all dashboards.">
          <div className="grid grid-cols-1 min-[440px]:grid-cols-3 gap-3" role="radiogroup" aria-label="Dashboard design">
            {DESIGNS.map((d) => {
              const on = design === d.id;
              return (
                <button key={d.id} type="button" role="radio" aria-checked={on} onClick={() => setDesign(d.id)} className={`design-card ${on ? "on" : ""}`}>
                  <span className="design-swatch" style={{ background: `linear-gradient(135deg, ${d.swatch[0]}, ${d.swatch[1]} 55%, ${d.swatch[2]})` }}>
                    <span className="design-dot" style={{ background: d.accent }} />
                    <span className="design-line" />
                    <span className="design-line short" />
                  </span>
                  <span className="flex items-center justify-between gap-2 mt-2.5">
                    <span className="text-left min-w-0">
                      <span className="block text-sm font-semibold text-slate-800">{d.name}</span>
                      <span className="block text-[11px] text-slate-500 leading-snug">{d.blurb}</span>
                    </span>
                    <span className={`design-check ${on ? "on" : ""}`} aria-hidden="true">{on && <CheckIcon size={12} />}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section title="Password" hint="Changing it signs you out on your other devices.">
          {!pwOpen ? (
            <button type="button" className="btn-secondary inline-flex items-center gap-2" onClick={() => setPwOpen(true)}><LockIcon size={15} /> Change password</button>
          ) : (
            <form onSubmit={savePassword} className="space-y-2.5" noValidate>
              <input className="field w-full" type="password" autoComplete="current-password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
              <input className="field w-full" type="password" autoComplete="new-password" placeholder="New password (8+ characters, letters and numbers)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
              <input className="field w-full" type="password" autoComplete="new-password" placeholder="Type the new password again" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
              {(pwError || pwProblem) && <ErrorLine>{pwError || pwProblem}</ErrorLine>}
              <div className="flex gap-2 pt-1">
                <button type="submit" className="btn-primary" disabled={pwBusy}>{pwBusy ? "Saving…" : "Update password"}</button>
                <button type="button" className="btn-secondary" onClick={() => { setPwOpen(false); setPwError(""); setPw({ current: "", next: "", again: "" }); }}>Cancel</button>
              </div>
            </form>
          )}
        </Section>
      </div>
    </Modal>
  );
}
