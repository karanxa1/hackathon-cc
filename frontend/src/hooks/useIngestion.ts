import { useState, useEffect, useRef, useCallback } from "react";
import type { IngestionStatus } from "../types";
import { getIngestionStatus } from "../api/client";

const POLL_INTERVAL_MS = 2000;

interface UseIngestionResult {
  status: IngestionStatus | null;
  isPolling: boolean;
  pollingPdfName: string | null;
  error: string | null;
  startPolling: (pdfName: string) => void;
  stopPolling: () => void;
}

export function useIngestion(): UseIngestionResult {
  const [status, setStatus] = useState<IngestionStatus | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [pollingPdfName, setPollingPdfName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pdfNameRef = useRef<string | null>(null);

  const stopPolling = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsPolling(false);
    setPollingPdfName(null);
  }, []);

  const poll = useCallback(async (name: string) => {
    try {
      const result = await getIngestionStatus(name);
      setStatus(result);
      setError(null);

      // Stop polling when status is completed or failed
      if (result.status === "completed" || result.status === "failed") {
        stopPolling();
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to fetch ingestion status";
      setError(message);
      // Don't stop polling on transient errors — the backend might just be busy
    }
  }, [stopPolling]);

  const startPolling = useCallback(
    (pdfName: string) => {
      // Clear any existing polling
      stopPolling();
      setError(null);
      setStatus(null);
      setPollingPdfName(pdfName);

      pdfNameRef.current = pdfName;
      setIsPolling(true);

      // Fire immediately, then set up interval
      poll(pdfName);

      intervalRef.current = setInterval(() => {
        if (pdfNameRef.current) {
          poll(pdfNameRef.current);
        }
      }, POLL_INTERVAL_MS);
    },
    [poll, stopPolling]
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  return {
    status,
    isPolling,
    pollingPdfName,
    error,
    startPolling,
    stopPolling,
  };
}
