/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  // tone-<state> class names are built at runtime from the server's course state, so Tailwind cannot see them in the source.
  safelist: ["tone-ready", "tone-pending", "tone-verified", "tone-notReady", "tone-alert"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["-apple-system", "BlinkMacSystemFont", "'SF Pro Display'", "'SF Pro Text'", "Inter", "'Segoe UI'", "Roboto", "system-ui", "sans-serif"],
      },
      colors: {
        canvas: "var(--bg)",
        surface: "var(--surface)",
        sunken: "var(--sunken)",
        ink: "var(--ink)",
        mute: "var(--ink-2)",
        faint: "var(--ink-3)",
        line: "var(--line)",
        accent: "var(--accent)",
      },
      borderRadius: { "4xl": "2rem" },
    },
  },
  plugins: [],
};
