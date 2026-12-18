import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import { SessionsProvider } from "./context/SessionsContext.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { TextSizeProvider } from "./context/TextSizeContext.jsx";
import { DisplayProvider } from "./context/DisplayContext.jsx";
import { HierarchyProvider } from "./context/HierarchyContext.jsx";
import "./index.css";

// A direct address (typing /admin) that the host could not find was sent to the home page by public/404.html:
// put the address back before the router starts, so the right page opens.
try {
  const saved = sessionStorage.getItem("nptel_deeplink");
  if (saved) {
    sessionStorage.removeItem("nptel_deeplink");
    if (/^\/(?!\/)/.test(saved) && window.location.pathname === "/") window.history.replaceState(null, "", saved);
  }
  window.setTimeout(() => sessionStorage.removeItem("nptel_deeplink_tries"), 5000); // it loaded fine: forget the counter
} catch { /* storage blocked: nothing to restore */ }

// After a new version is published, a page that was already open may ask for a script file that no longer exists.
// Reload once to get the new version instead of showing a broken page.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  try {
    if (sessionStorage.getItem("nptel_reloaded")) return;
    sessionStorage.setItem("nptel_reloaded", "1");
    window.setTimeout(() => sessionStorage.removeItem("nptel_reloaded"), 15000);
  } catch { /* still try to reload */ }
  window.location.reload();
});

// Installable web app: register the service worker (production only, so local dev is never cached).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <SessionsProvider>
          <HierarchyProvider>
            <ThemeProvider>
              <TextSizeProvider>
                <DisplayProvider>
                  <ToastProvider>
                    <App />
                  </ToastProvider>
                </DisplayProvider>
              </TextSizeProvider>
            </ThemeProvider>
          </HierarchyProvider>
        </SessionsProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
