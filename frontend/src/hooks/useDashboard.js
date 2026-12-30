import { useCallback, useEffect, useState } from "react";
import api, { errMsg } from "../api";
import { useToast } from "../context/ToastContext";

// The data-loading half shared by all three dashboards: the scoped student list, the analytics
// summary (both narrow with the same debounced filters) and certificate verification. Each page
// keeps its own modals and, where it has one, its gate for showing the raw list (studentsReady).
export function useDashboardData(query, { studentsReady = true } = {}) {
  const { showToast } = useToast();
  const [students, setStudents] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [verifyingRecordId, setVerifyingRecordId] = useState(null);

  const scopedParams = useCallback(() => {
    const params = { ...query };
    Object.keys(params).forEach((k) => !params[k] && delete params[k]);
    return params;
  }, [query]);

  // Analytics is aggregate and scopes to whatever is selected so far, independent of whether
  // the raw student list below is gated behind further filters.
  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const { data } = await api.get("/analytics/summary", { params: scopedParams() });
      setSummary(data);
    } catch (err) {
      setLoadError(errMsg(err, "Could not load analytics"));
    } finally {
      setSummaryLoading(false);
    }
  }, [scopedParams]);

  useEffect(() => { loadSummary(); }, [loadSummary]);

  const loadStudents = useCallback(async () => {
    if (!studentsReady) {
      setStudents([]);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const { data } = await api.get("/students", { params: scopedParams() });
      setStudents(data);
    } catch (err) {
      setLoadError(errMsg(err, "Could not load data. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [scopedParams, studentsReady]);

  useEffect(() => { loadStudents(); }, [loadStudents]);

  const handleToggleVerify = async (student, record, verified) => {
    setVerifyingRecordId(record._id);
    try {
      await api.put(`/students/${student._id}/records/${record._id}/verify`, { verified });
      showToast(verified ? "Certificate marked as verified" : "Verification removed", "success");
      loadStudents();
      loadSummary();
    } catch (err) {
      showToast(errMsg(err, "Could not update verification"), "error");
    } finally {
      setVerifyingRecordId(null);
    }
  };

  return { students, summary, summaryLoading, loading, loadError, verifyingRecordId, loadStudents, loadSummary, handleToggleVerify };
}
