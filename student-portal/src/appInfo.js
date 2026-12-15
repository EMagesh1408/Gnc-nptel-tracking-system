// Shown immediately while the real values arrive from the server (GET /api/portal/app-info).
// Keeping the same defaults here means the portal looks complete even if that request is slow or fails.
export const FALLBACK_APP_INFO = {
  appName: "NPTEL Certificates",
  collegeName: "Guru Nanak College",
  portalLabel: "Student certificate portal",
  heroTitle: "Your achievement, officially recognised.",
  heroSubtitle:
    "Find your NPTEL courses, check your result and send your certificate to your department for verification — in one calm, secure place.",
  announcement: "",
  helpNote: "Wrong details? Contact your department staff.",
  footerNote: "Every certificate is reviewed by your department before it counts.",
  supportEmail: "",
};

export const mergeAppInfo = (value) => {
  const clean = {};
  for (const [key, fallback] of Object.entries(FALLBACK_APP_INFO)) {
    const next = value?.[key];
    clean[key] = typeof next === "string" && next.trim() ? next.trim() : fallback;
  }
  return clean;
};
