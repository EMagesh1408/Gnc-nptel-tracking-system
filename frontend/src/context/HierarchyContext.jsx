import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api from "../api";
import { useAuth } from "./AuthContext";
import { HIERARCHY } from "../data/hierarchy";

// School -> Programme -> Degrees, as the server knows it: the built-in list plus any programme the admin
// added from the Programmes tab. Every school / programme dropdown reads from here, so a programme the admin
// adds shows up everywhere (filters, account form, student form) without a code change.
// Until the server answers (or if it cannot be reached) the built-in list is used.
const HierarchyContext = createContext(null);

export function HierarchyProvider({ children }) {
  const { user } = useAuth();
  const [tree, setTree] = useState(() => HIERARCHY.map((h) => ({ ...h, departments: h.departments.map((d) => ({ ...d, custom: false })) })));

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get("/hierarchy");
      if (Array.isArray(data) && data.length) setTree(data);
    } catch {
      // keep the list we already have
    }
  }, []);

  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return undefined;
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn, refresh]);

  const value = useMemo(() => {
    const schools = tree.map((h) => h.school);
    const getDepartments = (school) => tree.find((h) => h.school === school)?.departments.map((d) => d.department) || [];
    const getProgrammes = (school, dept) => tree.find((h) => h.school === school)?.departments.find((d) => d.department === dept)?.programmes || [];
    return { tree, schools, getDepartments, getProgrammes, refresh };
  }, [tree, refresh]);

  return <HierarchyContext.Provider value={value}>{children}</HierarchyContext.Provider>;
}

export const useHierarchy = () => useContext(HierarchyContext);
