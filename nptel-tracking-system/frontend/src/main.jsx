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
