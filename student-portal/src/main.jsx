import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./ErrorBoundary";
import "./index.css";

// Any address on this site opens the portal. (If the host ever serves public/404.html, it sends the person to the
// home page; this just forgets that it happened.)
try {
  sessionStorage.removeItem("nptel_deeplink");
  window.setTimeout(() => sessionStorage.removeItem("nptel_deeplink_tries"), 5000);
} catch { /* storage blocked */ }

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
