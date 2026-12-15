import { useCallback, useEffect, useState } from "react";
import api from "../api";

// The course list for the signed-in person's own programme (the server decides which one). Kept for a minute so
// opening several forms in a row does not call the server each time; the admin screen clears it after any change.
let cached = null;
let cachedAt = 0;
const TTL_MS = 60 * 1000;
export const clearCourseCache = () => { cached = null; };

export function useCourses() {
  const [courses, setCourses] = useState(() => (cached && Date.now() - cachedAt < TTL_MS ? cached : []));
  const [loading, setLoading] = useState(!(cached && Date.now() - cachedAt < TTL_MS));

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/courses");
      cached = Array.isArray(data) ? data.map((c) => c.name) : [];
      cachedAt = Date.now();
      setCourses(cached);
    } catch {
      // keep whatever we have: the form falls back to typing the name
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!(cached && Date.now() - cachedAt < TTL_MS)) load();
  }, [load]);

  return { courses, loading };
}
