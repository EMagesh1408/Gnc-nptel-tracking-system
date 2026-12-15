import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        // Heavy libraries get their own files so the login page loads fast and they are cached between releases.
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          charts: ["recharts"],
          pdf: ["jspdf", "jspdf-autotable"],
          excel: ["xlsx"],
        },
      },
    },
  },
});
