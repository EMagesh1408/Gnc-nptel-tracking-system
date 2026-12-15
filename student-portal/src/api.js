import axios from "axios";

// Where the NPTEL backend lives (VITE_API_URL, with or without the trailing /api).
const normalize = (raw) => {
  let u = String(raw || "").trim().replace(/\/+$/, "");
  if (!u) return import.meta.env.DEV ? "http://localhost:5000/api" : "/api";
  if (!/\/api$/i.test(u)) u += "/api";
  return u;
};

// 60 s: a free Render server that has been asleep needs up to a minute to wake up on the first request.
const api = axios.create({ baseURL: normalize(import.meta.env.VITE_API_URL), timeout: 60000 });

// A readable message from any failure (server message, no connection, timeout).
export const errorText = (err, fallback = "Something went wrong. Please try again.") => {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === "ECONNABORTED") return "The server is taking too long. It may be waking up: wait a minute and try again.";
  if (!err?.response) return "Could not reach the server. Check your internet connection and try again.";
  // The server answered, but not with one of this backend's own messages: usually the address points at the wrong
  // program (another app on that port, or an old copy of the backend without the student portal).
  const status = err.response.status;
  return `${fallback} (error ${status}). Check that VITE_API_URL points to the NPTEL backend and that the backend is the latest version.`;
};

export default api;
