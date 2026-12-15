// The first-visit tour for each dashboard role. Targets are the data-tour="..." attributes in Layout, Tabs and the pages.
import { useEffect, useState } from "react";

const KEY_PREFIX = "nptel_dash_tour_v1";
const keyFor = (user) => `${KEY_PREFIX}:${user?.role || "x"}:${user?.id || user?._id || user?.username || user?.name || "u"}`;
export const tourSeen = (user) => { try { return localStorage.getItem(keyFor(user)) === "done"; } catch { return false; } };
export const markTourSeen = (user) => { try { localStorage.setItem(keyFor(user), "done"); } catch { /* storage blocked: it may show again, harmless */ } };

const TABS = '[data-tour="tabs"], [data-tour="dock"]';
const common = {
  banner: { target: '[data-tour="welcome"]', title: "Your summary", text: "Your greeting, today’s date and a ring showing what share of students have qualified." },
  stats: { target: '[data-tour="stats"]', title: "Key numbers", text: "Total students, enrollments, exam registrations and qualified courses. They update with the filters you choose." },
  filters: { target: '[data-tour="filters"]', title: "Search & filters", text: "Search by name or register number and narrow the list by session, status and more." },
  profile: { target: '[data-tour="profile"]', title: "Your profile & settings", text: "Open this to change your photo, text size, dark mode or “Darker text”. You can also replay this tour from here." },
  logout: { target: '[data-tour="logout"]', title: "Log out safely", text: "Always log out on a shared computer. You are also signed out automatically after 30 minutes without activity." },
};
const welcome = (role, name) => ({ target: null, title: `Welcome${name ? `, ${name}` : ""}! 👋`, text: `Here is a quick tour of your ${role} dashboard. It takes under a minute and you can skip it any time.` });
const done = { target: null, title: "You’re ready!", text: "Open your profile menu and choose “Take a tour” to see this again." };

export const tourSteps = (user, name) => {
  const first = name || "";
  if (user?.role === "admin") {
    return [
      welcome("Administrator", first), common.banner, common.stats,
      { target: TABS, title: "Move between sections", text: "Dashboard: charts. Records: every student’s courses. Accounts: create and manage Staff and HOD logins. Setup: programmes, courses and sessions. Activity: who changed what and when." },
      common.filters, { target: '[data-tour="records"]', title: "Student records", text: "Pick a school and programme to see its students. Open a student to view details and review certificates." },
      { target: '[data-tour="export"]', title: "Export reports", text: "Download an Excel or PDF report for the school or programme you have selected." },
      common.profile, common.logout, done,
    ];
  }
  if (user?.role === "hod") {
    return [
      welcome("Head of Programme", first), common.banner,
      { target: '[data-tour="actions"]', title: "Add, upload and export", text: "Add a student record, upload many students from Excel, or export a report." },
      common.stats,
      { target: TABS, title: "Switch sections", text: "Dashboard shows charts; Records lists students. On a phone this bar also has Add, Upload and Export buttons." },
      common.filters,
      { target: '[data-tour="subtabs"]', title: "Pending Verification", text: "Open this to see certificates students uploaded and are waiting for your check. Open a student, view the file, then mark it Verified." },
      { target: '[data-tour="records"]', title: "Student records", text: "Tap a student to see courses, scores and certificates. A gold star means the student is in the NPTEL Top 5." },
      common.profile, common.logout, done,
    ];
  }
  return [
    welcome("Staff", first), common.banner, common.stats,
    { target: '[data-tour="actions"]', title: "Add, upload and export", text: "Add a student, upload many students from an Excel file, or export a report." },
    common.filters,
    { target: '[data-tour="records"]', title: "Student records", text: "Tap a student to open details, add or update NPTEL course results, and set the NPTEL Top 5 rank for students who earn it." },
    { target: TABS, title: "Move around", text: "On a phone this bar switches between Dashboard and Records and holds Add, Upload and Export." },
    common.profile, common.logout, done,
  ];
};

// True once the dashboard content has loaded (the welcome banner is on screen), so the tour never points at a blank page.
export function useDashboardReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let tries = 0;
    const id = setInterval(() => {
      tries += 1;
      if (document.querySelector('[data-tour="welcome"]')) { setReady(true); clearInterval(id); }
      else if (tries > 30) clearInterval(id);
    }, 300);
    return () => clearInterval(id);
  }, []);
  return ready;
}
