import { useState } from "react";
import type { PDFInfo } from "../types";
import {
  FileText,
  Trash2,
  AlertTriangle,
  Loader2,
  Clock,
  Layers,
  BookOpen,
  X,
} from "lucide-react";

interface Props {
  document: PDFInfo;
  onDelete: (pdfName: string) => Promise<void>;
}

export default function DocumentCard({ document: doc, onDelete }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setIsDeleting(true);
    try {
      await onDelete(doc.pdf_name);
    } finally {
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  };

  const createdAt = doc.upload_timestamp
    ? new Date(doc.upload_timestamp).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <div
      className="card group relative overflow-hidden"
    >
      {/* ── Header ─────────────────────────────────────────── */}
      <div className="flex items-start gap-3 mb-4">
        <div className="glass-icon h-10 w-10 flex-shrink-0">
          <FileText className="relative h-5 w-5 text-primary-600 dark:text-emerald-400" />
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-surface-900 dark:text-white truncate">
            {doc.pdf_name}
          </h3>
          {createdAt && (
            <div className="flex items-center gap-1 mt-0.5">
              <Clock className="h-3 w-3 text-surface-400 dark:text-white/25" />
              <span className="text-[11px] font-medium text-surface-400 dark:text-white/30">
                {createdAt}
              </span>
            </div>
          )}
        </div>

        {/* Delete button */}
        <div className="flex-shrink-0">
          {confirmDelete ? (
            <div className="flex items-center gap-1 animate-fade-in">
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex items-center gap-1 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 transition-all hover:bg-red-100 dark:bg-red-500/[0.10] dark:border-red-500/25 dark:text-red-400 dark:hover:bg-red-500/[0.18]"
              >
                {isDeleting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                {isDeleting ? "Deleting" : "Confirm"}
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-100 dark:text-white/30 dark:hover:bg-white/[0.06] transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={handleDelete}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-surface-300 hover:text-red-500 hover:bg-red-50 dark:text-white/20 dark:hover:text-red-400 dark:hover:bg-red-500/[0.10] transition-all opacity-0 group-hover:opacity-100"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* ── Stats ──────────────────────────────────────────── */}
      <div className="flex items-center gap-4 rounded-xl border px-3 py-2.5 border-surface-100 bg-surface-50/50 dark:border-white/[0.06] dark:bg-white/[0.02]">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-surface-400 dark:text-white/25" />
          <span className="text-xs font-semibold text-surface-600 dark:text-white/50">
            {doc.total_chunks ?? "–"}
          </span>
          <span className="text-[10px] text-surface-400 dark:text-white/25">
            chunks
          </span>
        </div>
        <div className="h-3 w-px bg-surface-200 dark:bg-white/[0.08]" />
        <div className="flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-surface-400 dark:text-white/25" />
          <span className="text-xs font-semibold text-surface-600 dark:text-white/50">
            {doc.pages_processed ?? "–"}
          </span>
          <span className="text-[10px] text-surface-400 dark:text-white/25">
            pages
          </span>
        </div>
      </div>
    </div>
  );
}
