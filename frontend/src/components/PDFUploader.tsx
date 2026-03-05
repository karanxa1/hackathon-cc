import { useState, useCallback } from "react";
import {
  Upload,
  FileText,
  Loader2,
  AlertCircle,
  CloudUpload,
} from "lucide-react";

interface Props {
  onUpload: (file: File) => Promise<void>;
  disabled?: boolean;
}

export default function PDFUploader({ onUpload, disabled }: Props) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith(".pdf")) {
        setError("Only PDF files are supported");
        return;
      }
      setError(null);
      setIsUploading(true);
      try {
        await onUpload(file);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Upload failed. Please try again.";
        setError(message);
      } finally {
        setIsUploading(false);
      }
    },
    [onUpload]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      const files = e.dataTransfer.files;
      if (files && files.length > 0) handleFile(files[0]);
    },
    [handleFile]
  );

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleClick = () => {
    if (disabled || isUploading) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.onchange = (e) => {
      const target = e.target as HTMLInputElement;
      if (target.files && target.files.length > 0) {
        handleFile(target.files[0]);
      }
    };
    input.click();
  };

  return (
    <div className="space-y-3">
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={handleClick}
        className={`${
          isDragOver ? "drop-zone-active" : "drop-zone"
        } ${disabled || isUploading ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        {isUploading ? (
          <div className="flex flex-col items-center gap-3">
            <div className="glass-icon h-14 w-14">
              <Loader2 className="relative h-7 w-7 text-primary-500 dark:text-emerald-400 animate-spin" />
            </div>
            <p className="text-sm font-semibold text-surface-600 dark:text-white/60">
              Processing your document…
            </p>
            <p className="text-xs text-surface-400 dark:text-white/30">
              This may take a moment
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <div className="glass-icon h-14 w-14">
              <CloudUpload className="relative h-7 w-7 text-primary-500 dark:text-emerald-400" />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-surface-700 dark:text-white/70">
                Drop a PDF here or{" "}
                <span className="text-primary-600 dark:text-emerald-400">
                  click to browse
                </span>
              </p>
              <p className="mt-1 text-xs text-surface-400 dark:text-white/30">
                PDF files up to 50 MB • Handwritten or printed notes
              </p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          className="flex items-center gap-2.5 rounded-xl border px-4 py-3 animate-fade-in
            border-red-200 bg-red-50
            dark:border-red-500/20 dark:bg-red-500/[0.08]"
        >
          <AlertCircle className="h-4 w-4 flex-shrink-0 text-red-500 dark:text-red-400" />
          <span className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </span>
        </div>
      )}
    </div>
  );
}
