import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  FileText,
  Layers,
} from "lucide-react";
import type { IngestionStatus } from "../types";

interface IngestionProgressProps {
  status: IngestionStatus;
}

export default function IngestionProgress({ status }: IngestionProgressProps) {
  const progressPercent =
    status.total_pages > 0
      ? Math.round((status.pages_processed / status.total_pages) * 100)
      : 0;

  const isCompleted = status.status === "completed";
  const isFailed = status.status === "failed";
  const isProcessing = status.status === "processing";

  return (
    <div className="card animate-slide-up">
      <div className="relative">
        {/* ── Header row ────────────────────────────────────────── */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`glass-icon h-10 w-10 flex-shrink-0 ${
                isCompleted
                  ? "!border-emerald-200 dark:!border-emerald-500/25"
                  : isFailed
                    ? "!border-red-200 dark:!border-red-500/25"
                    : ""
              }`}
              style={
                isCompleted
                  ? {
                      background: "linear-gradient(135deg, rgba(52,211,153,0.15), rgba(16,185,129,0.08))",
                    }
                  : isFailed
                    ? {
                        background: "linear-gradient(135deg, rgba(248,113,113,0.15), rgba(239,68,68,0.08))",
                      }
                    : undefined
              }
            >
              {isProcessing && (
                <Loader2 className="relative h-5 w-5 text-primary-600 dark:text-emerald-400 animate-spin" />
              )}
              {isCompleted && (
                <CheckCircle2 className="relative h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              )}
              {isFailed && (
                <AlertCircle className="relative h-5 w-5 text-red-500 dark:text-red-400" />
              )}
            </div>

            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-surface-900 dark:text-white truncate max-w-[240px]">
                {status.pdf_name}
              </h3>
              <p className="text-xs text-surface-400 dark:text-white/35 mt-0.5 font-medium truncate">
                {status.current_step}
              </p>
            </div>
          </div>

          <span
            className={`flex-shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider border ${
              isCompleted
                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/[0.10] dark:border-emerald-500/25 dark:text-emerald-400"
                : isFailed
                  ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-500/[0.10] dark:border-red-500/25 dark:text-red-400"
                  : "bg-primary-50 text-primary-700 border-primary-200 dark:bg-emerald-500/[0.10] dark:border-emerald-500/25 dark:text-emerald-400"
            }`}
          >
            {status.status}
          </span>
        </div>

        {/* ── Progress section ──────────────────────────────────── */}
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-surface-400 dark:text-white/25" />
              <span className="text-xs font-medium text-surface-500 dark:text-white/40">
                Processing pages
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-surface-400 dark:text-white/25" />
              <span className="text-xs font-medium text-surface-500 dark:text-white/40">
                {status.pages_processed}/{status.total_pages || "?"} pages
              </span>
            </div>
          </div>

          <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-100 dark:bg-white/[0.06]">
            {isProcessing && (
              <div
                className="h-full rounded-full transition-all duration-700 ease-out relative overflow-hidden"
                style={{
                  width: `${Math.max(progressPercent, 4)}%`,
                  background: "linear-gradient(90deg, #10b981, #34d399, #14b8a6)",
                  boxShadow: "0 0 8px rgba(16,185,129,0.5)",
                }}
              >
                <div className="absolute inset-0 shimmer-bg opacity-30" />
              </div>
            )}
            {isCompleted && (
              <div
                className="h-full w-full rounded-full transition-all duration-500"
                style={{
                  background: "linear-gradient(90deg, #10b981, #34d399)",
                  boxShadow: "0 0 8px rgba(52,211,153,0.45)",
                }}
              />
            )}
            {isFailed && (
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(progressPercent, 4)}%`,
                  background: "linear-gradient(90deg, #ef4444, #f87171)",
                  boxShadow: "0 0 8px rgba(239,68,68,0.4)",
                }}
              />
            )}
          </div>

          <div className="flex items-center justify-end">
            <span
              className={`text-xs font-bold ${
                isCompleted
                  ? "text-emerald-600 dark:text-emerald-400"
                  : isFailed
                    ? "text-red-500 dark:text-red-400"
                    : "text-primary-600 dark:text-emerald-400"
              }`}
            >
              {isCompleted ? "100%" : `${progressPercent}%`}
            </span>
          </div>
        </div>

        {status.warnings && status.warnings.length > 0 && (
          <div
            className="mt-4 rounded-xl px-4 py-3 animate-fade-in space-y-1.5
              bg-amber-50 border border-amber-200
              dark:bg-amber-500/[0.07] dark:border-amber-500/20"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-500 dark:text-amber-400" />
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                Provider warnings
              </p>
            </div>
            {status.warnings.map((w, i) => (
              <p
                key={i}
                className="text-[11px] leading-relaxed text-amber-600/80 dark:text-amber-400/70 pl-6"
              >
                {w}
              </p>
            ))}
          </div>
        )}

        {isFailed && status.error_message && (
          <div
            className="mt-4 flex items-start gap-2.5 rounded-xl px-4 py-3 animate-fade-in
              bg-red-50 border border-red-200
              dark:bg-red-500/[0.07] dark:border-red-500/20"
          >
            <AlertCircle className="h-4 w-4 flex-shrink-0 text-red-500 dark:text-red-400 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                Processing failed
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-red-600/80 dark:text-red-400/70">
                {status.error_message}
              </p>
            </div>
          </div>
        )}

        {isCompleted && (
          <div
            className="mt-4 flex items-center gap-2.5 rounded-xl px-4 py-3 animate-fade-in
              bg-emerald-50 border border-emerald-200
              dark:bg-emerald-500/[0.07] dark:border-emerald-500/20"
          >
            <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Document processed successfully — ready for Q&amp;A
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
