import { useCallback, useState } from "react";
import { useDocuments } from "../hooks/useDocuments";
import { useGlobalIngestion as useIngestion } from "../contexts/IngestionContext";
import PDFUploader from "../components/PDFUploader";
import IngestionProgress from "../components/IngestionProgress";
import DocumentCard from "../components/DocumentCard";
import {
  FileText,
  RefreshCw,
  AlertCircle,
  Loader2,
  FolderOpen,
  Upload,
  Sparkles,
} from "lucide-react";

export default function DocumentsPage() {
  const { documents, loading, error, refresh, upload, remove } = useDocuments();
  const { status: ingestionStatus, isPolling, pollingPdfName, startPolling } = useIngestion();

  const handleUpload = useCallback(
    async (file: File) => {
      const status = await upload(file);
      startPolling(status.pdf_name);
    },
    [upload, startPolling],
  );

  const ingestionDone =
    ingestionStatus &&
    (ingestionStatus.status === "completed" ||
      ingestionStatus.status === "failed");

  const [lastRefreshedPdf, setLastRefreshedPdf] = useState<string | null>(null);
  if (
    ingestionDone &&
    pollingPdfName &&
    lastRefreshedPdf !== pollingPdfName
  ) {
    setLastRefreshedPdf(pollingPdfName);
    refresh();
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto bg-white dark:bg-transparent">
      {/* Header */}
      <div className="glass-header sticky top-0 z-10 px-6 py-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="glass-icon h-10 w-10">
              <FolderOpen className="relative h-5 w-5 text-primary-600 dark:text-emerald-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-surface-900 dark:text-white">Documents</h1>
              <p className="text-xs font-medium text-surface-400 dark:text-white/30">
                Upload and manage your document library
              </p>
            </div>
          </div>

          {documents.length > 0 && (
            <button
              onClick={refresh}
              disabled={loading}
              className="btn-ghost text-xs gap-1.5 rounded-lg"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 px-6 py-6 space-y-6">
        <PDFUploader onUpload={handleUpload} disabled={isPolling} />

        {ingestionStatus && pollingPdfName && (
          <IngestionProgress status={ingestionStatus} />
        )}

        {error && (
          <div className="flex items-center gap-2.5 rounded-xl border px-4 py-3 animate-fade-in
            border-red-200 bg-red-50
            dark:border-red-500/20 dark:bg-red-500/[0.08]">
            <AlertCircle className="h-4 w-4 flex-shrink-0 text-red-500 dark:text-red-400" />
            <span className="text-xs font-medium text-red-600 dark:text-red-400">{error}</span>
          </div>
        )}

        {loading && documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="glass-icon h-14 w-14 mb-4">
              <Loader2 className="relative h-6 w-6 text-primary-500 dark:text-emerald-400 animate-spin" />
            </div>
            <p className="text-sm font-medium text-surface-500 dark:text-white/40">
              Loading documents…
            </p>
          </div>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="relative mb-6">
              <div className="glass-icon h-24 w-24 !rounded-3xl">
                <FileText className="relative h-10 w-10 text-surface-300 dark:text-white/20" />
              </div>
              <div className="absolute -right-2 -top-1 glass-icon h-8 w-8">
                <Upload className="relative h-4 w-4 text-primary-500 dark:text-emerald-400" />
              </div>
              <div className="absolute -left-2 bottom-0 glass-icon h-6 w-6 !rounded-lg">
                <Sparkles className="relative h-3 w-3 text-primary-600 dark:text-teal-400" />
              </div>
            </div>

            <h2 className="text-xl font-bold text-surface-900 dark:text-white">
              No documents yet
            </h2>
            <p className="mt-2.5 max-w-sm text-center text-sm leading-relaxed text-surface-400 dark:text-white/35">
              Upload a PDF of your handwritten notes using the uploader above.
              The system will extract text, diagrams, and tables so you can ask
              questions about your notes.
            </p>

            <div className="mt-6 flex items-center gap-2 rounded-xl border px-4 py-2.5 shadow-soft
              bg-surface-50 border-surface-200
              dark:bg-white/[0.03] dark:border-white/[0.08]">
              <Upload className="h-4 w-4 text-surface-400 dark:text-white/25" />
              <span className="text-xs font-medium text-surface-500 dark:text-white/35">
                Drag & drop or click the area above
              </span>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-surface-400 dark:text-white/25">
                  Your Documents
                </h2>
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md px-1.5 text-[10px] font-bold
                  bg-primary-50 border border-primary-200 text-primary-700
                  dark:bg-emerald-500/[0.12] dark:border-emerald-500/25 dark:text-emerald-400">
                  {documents.length}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {documents.map((doc) => (
                <DocumentCard
                  key={doc.pdf_name}
                  document={doc}
                  onDelete={remove}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
