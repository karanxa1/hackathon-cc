import { useState, useEffect, useCallback } from "react";
import type { PDFInfo } from "../types";
import { listDocuments, deleteDocument, uploadPDF } from "../api/client";
import type { IngestionStatus } from "../types";

interface UseDocumentsReturn {
  documents: PDFInfo[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  upload: (file: File) => Promise<IngestionStatus>;
  remove: (pdfName: string) => Promise<void>;
}

export function useDocuments(): UseDocumentsReturn {
  const [documents, setDocuments] = useState<PDFInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const docs = await listDocuments();
      setDocuments(docs);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load documents";
      setError(message);
      console.error("useDocuments.refresh error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    refresh();
  }, [refresh]);

  const upload = useCallback(
    async (file: File): Promise<IngestionStatus> => {
      try {
        setError(null);
        const status = await uploadPDF(file);
        // Don't refresh immediately – the caller (useIngestion) will poll
        // and the Documents page will refresh when ingestion completes.
        return status;
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to upload PDF";
        setError(message);
        console.error("useDocuments.upload error:", err);
        throw err;
      }
    },
    []
  );

  const remove = useCallback(
    async (pdfName: string): Promise<void> => {
      try {
        setError(null);
        await deleteDocument(pdfName);
        // Optimistically remove from local state
        setDocuments((prev) => prev.filter((d) => d.pdf_name !== pdfName));
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : `Failed to delete '${pdfName}'`;
        setError(message);
        console.error("useDocuments.remove error:", err);
        // Re-fetch to ensure consistency
        await refresh();
        throw err;
      }
    },
    [refresh]
  );

  return {
    documents,
    loading,
    error,
    refresh,
    upload,
    remove,
  };
}
