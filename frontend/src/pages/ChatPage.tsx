import { useState, useRef, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useChat } from "../hooks/useChat";
import { useDocuments } from "../hooks/useDocuments";
import { useGlobalIngestion as useIngestion } from "../contexts/IngestionContext";
import ChatBubble from "../components/ChatBubble";
import TypingIndicator from "../components/TypingIndicator";
import { exportChatToPdf } from "../utils/exportChatToPdf";
import {
  Send,
  Paperclip,
  X,
  FileText,
  Sparkles,
  MessageSquare,
  ArrowRight,
  Filter,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  FileDown,
} from "lucide-react";

export default function ChatPage() {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const {
    messages,
    isLoading,
    liveSearchQuery,
    pdfFilter,
    setPdfFilter,
    sendMessage,
    clearMessages,
  } = useChat(chatId);

  const { documents, upload, refresh } = useDocuments();
  const { status: ingestionStatus, isPolling, startPolling } = useIngestion();

  const [input, setInput] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showFilter, setShowFilter] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    // Only auto-scroll if user is already near the bottom (within 150px)
    const distFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distFromBottom < 150) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isLoading]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (uploadSuccess) {
      const t = setTimeout(() => setUploadSuccess(null), 5000);
      return () => clearTimeout(t);
    }
  }, [uploadSuccess]);

  const [lastRefreshedPdf, setLastRefreshedPdf] = useState<string | null>(null);
  const ingestionDone =
    ingestionStatus &&
    (ingestionStatus.status === "completed" ||
      ingestionStatus.status === "failed");

  if (ingestionDone && ingestionStatus) {
    const pdfName = ingestionStatus.pdf_name;
    if (lastRefreshedPdf !== pdfName) {
      setLastRefreshedPdf(pdfName);
      if (ingestionStatus.status === "completed") {
        setUploadSuccess(`"${pdfName}" processed successfully`);
      }
      refresh();
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }

    // Use the callback to navigate immediately as soon as the chat is created
    await sendMessage(trimmed, (newChatId) => {
      if (!chatId) {
        navigate(`/c/${newChatId}`, { replace: true });
      }
    });

    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFileSelect = useCallback((file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError("Only PDF files are supported");
      return;
    }
    setUploadError(null);
    setPendingFile(file);
  }, []);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      handleFileSelect(files[0]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleUploadFile = async () => {
    if (!pendingFile || isUploading) return;
    setIsUploading(true);
    setUploadError(null);
    try {
      const status = await upload(pendingFile);
      startPolling(status.pdf_name);
      setPendingFile(null);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Upload failed. Please try again.";
      setUploadError(message);
    } finally {
      setIsUploading(false);
    }
  };

  const removePendingFile = () => {
    setPendingFile(null);
    setUploadError(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleFileSelect(files[0]);
    }
  };

  const isEmpty = messages.length === 0;

  const exportToPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      await exportChatToPdf(messages);
    } catch (err) {
      console.error("PDF export failed:", err);
    } finally {
      setIsExporting(false);
    }
  };

  const suggestions = [
    "Summarize the key points from my notes",
    "What are the main topics covered?",
    "Find any diagrams or tables mentioned",
  ];

  return (
    <div
      className="flex h-full flex-col relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* ── Drag overlay ───────────────────────────────────────── */}
      {isDragOver && (
        <div className="absolute inset-0 z-50 flex items-center justify-center border-2 border-dashed border-primary-400 dark:border-emerald-500/50 rounded-xl m-2 animate-fade-in bg-white/90 dark:bg-black/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <div className="glass-icon h-16 w-16">
              <Upload className="relative h-8 w-8 text-primary-600 dark:text-emerald-400" />
            </div>
            <p className="text-sm font-semibold text-primary-700 dark:text-emerald-300">
              Drop your PDF here
            </p>
            <p className="text-xs text-surface-400 dark:text-white/35">
              The document will be processed for Q&A
            </p>
          </div>
        </div>
      )}

      {/* ── Top bar ────────────────────────────────────────────── */}
      <div
        id="chat-topbar"
        className="glass-header flex items-center justify-between px-5 py-3"
      >
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-surface-900 dark:text-white">
            Chat
          </h2>

          {documents.length > 0 && (
            <div className="relative">
              <button
                onClick={() => setShowFilter(!showFilter)}
                className={`btn-ghost text-xs gap-1.5 px-2.5 py-1.5 rounded-lg ${
                  pdfFilter
                    ? "bg-primary-50 text-primary-700 border border-primary-200 dark:bg-emerald-500/[0.12] dark:border-emerald-500/25 dark:text-emerald-400"
                    : ""
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                {pdfFilter ? (
                  <span className="max-w-[120px] truncate">{pdfFilter}</span>
                ) : (
                  "All docs"
                )}
              </button>

              {showFilter && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowFilter(false)}
                  />
                  <div className="glass-dropdown absolute left-0 top-full mt-1 z-50 min-w-[220px] rounded-xl p-1.5 animate-fade-in">
                    <button
                      onClick={() => {
                        setPdfFilter(null);
                        setShowFilter(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        !pdfFilter
                          ? "bg-primary-50 text-primary-700 dark:bg-emerald-500/[0.15] dark:text-emerald-400"
                          : "text-surface-600 hover:bg-surface-50 dark:text-white/60 dark:hover:bg-white/[0.06]"
                      }`}
                    >
                      All documents
                    </button>
                    {documents.map((doc) => (
                      <button
                        key={doc.pdf_name}
                        onClick={() => {
                          setPdfFilter(doc.pdf_name);
                          setShowFilter(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                          pdfFilter === doc.pdf_name
                            ? "bg-primary-50 text-primary-700 dark:bg-emerald-500/[0.15] dark:text-emerald-400"
                            : "text-surface-600 hover:bg-surface-50 dark:text-white/60 dark:hover:bg-white/[0.06]"
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5 flex-shrink-0 text-surface-400 dark:text-white/25" />
                        <span className="truncate">{doc.pdf_name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isPolling && ingestionStatus && (
            <div className="flex items-center gap-2 rounded-lg bg-primary-50 border border-primary-200 px-3 py-1.5 animate-fade-in dark:bg-emerald-500/[0.10] dark:border-emerald-500/25">
              <Loader2 className="h-3.5 w-3.5 text-primary-600 dark:text-emerald-400 animate-spin" />
              <span className="text-xs font-medium text-primary-700 dark:text-emerald-400 max-w-[160px] truncate">
                {ingestionStatus.current_step}
              </span>
              {ingestionStatus.total_pages > 0 && (
                <span className="text-xs text-primary-500 dark:text-emerald-400/60">
                  {ingestionStatus.pages_processed}/
                  {ingestionStatus.total_pages}
                </span>
              )}
            </div>
          )}

          {messages.length > 0 && (
            <>
              <button
                onClick={exportToPdf}
                disabled={isExporting}
                className={`btn-ghost text-xs gap-1.5 px-2.5 py-1.5 rounded-lg ${
                  isExporting
                    ? "text-primary-500 dark:text-emerald-400 cursor-wait"
                    : "text-surface-400 hover:text-primary-600 dark:text-white/30 dark:hover:text-emerald-400"
                }`}
                title="Export chat as PDF"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isExporting ? "Exporting…" : "Export"}
                </span>
              </button>
              <button
                onClick={clearMessages}
                className="btn-ghost text-xs gap-1.5 px-2.5 py-1.5 rounded-lg text-surface-400 hover:text-red-500 dark:text-white/30 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Upload success banner ──────────────────────────────── */}
      {uploadSuccess && (
        <div className="mx-5 mt-3 flex items-center gap-2.5 rounded-xl px-4 py-2.5 animate-slide-up bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/[0.08] dark:border-emerald-500/20">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {uploadSuccess}
          </span>
          <button
            onClick={() => setUploadSuccess(null)}
            className="ml-auto text-emerald-400 hover:text-emerald-600 dark:text-emerald-500 dark:hover:text-emerald-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ── Messages area ──────────────────────────────────────── */}
      <div
        ref={scrollContainerRef}
        id="chat-messages"
        className="flex-1 overflow-y-auto"
      >
        {isEmpty && !isLoading ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="max-w-lg">
              {/* Animated icon */}
              <div className="relative mx-auto mb-8 h-28 w-28">
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="glass-icon h-28 w-28 !rounded-3xl" />
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Sparkles className="h-12 w-12 text-primary-500 dark:text-emerald-400" />
                </div>
                <div className="absolute -right-2 top-2 h-4 w-4 rounded-full bg-primary-200 dark:bg-emerald-500/40 animate-pulse" />
                <div className="absolute -left-1 bottom-4 h-3 w-3 rounded-full bg-primary-300/60 dark:bg-teal-500/30 animate-pulse [animation-delay:0.5s]" />
              </div>

              <h2 className="text-2xl font-bold text-surface-900 dark:text-white">
                What can I help you with?
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-surface-500 dark:text-white/40 max-w-md mx-auto">
                Upload your PDF documents and ask questions about them. I'll
                analyze the content and give you precise, sourced answers.
              </p>

              {documents.length > 0 && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary-50 border border-primary-200/60 px-4 py-2 dark:bg-emerald-500/[0.10] dark:border-emerald-500/20">
                  <FileText className="h-4 w-4 text-primary-600 dark:text-emerald-400" />
                  <span className="text-xs font-semibold text-primary-700 dark:text-emerald-400">
                    {documents.length} document
                    {documents.length !== 1 ? "s" : ""} ready
                  </span>
                </div>
              )}

              {/* Suggestions */}
              <div className="mt-8 flex flex-col gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-400 dark:text-white/25 mb-1">
                  Try asking
                </p>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      setInput(s);
                      inputRef.current?.focus();
                    }}
                    className="group flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm shadow-soft transition-all duration-200
                      border-surface-200 bg-white text-surface-600
                      hover:border-primary-200 hover:bg-primary-50/50 hover:text-primary-700 hover:shadow-card
                      dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-white/50
                      dark:hover:border-emerald-500/25 dark:hover:bg-emerald-500/[0.06] dark:hover:text-emerald-400"
                  >
                    <MessageSquare className="h-4 w-4 flex-shrink-0 text-surface-300 group-hover:text-primary-500 dark:text-white/20 dark:group-hover:text-emerald-400 transition-colors" />
                    <span>{s}</span>
                    <ArrowRight className="h-3.5 w-3.5 ml-auto text-surface-300 group-hover:text-primary-400 dark:text-white/15 dark:group-hover:text-emerald-400/60 transition-colors" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl px-5 py-6 space-y-1">
            {messages.map((msg) => (
              <ChatBubble key={msg.id} message={msg} />
            ))}

            {isLoading && (
              <TypingIndicator searchQuery={liveSearchQuery ?? undefined} />
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* ── Input area ─────────────────────────────────────────── */}
      <div id="chat-inputbar" className="glass-input-bar px-4 py-4">
        <div className="mx-auto max-w-3xl">
          {/* Pending file chip */}
          {pendingFile && (
            <div className="mb-3 animate-slide-up">
              <div
                className="inline-flex items-center gap-2.5 rounded-xl border px-3 py-2.5 shadow-soft
                border-surface-200 bg-surface-50
                dark:border-white/[0.08] dark:bg-white/[0.04]"
              >
                <div className="glass-icon h-8 w-8">
                  <FileText className="relative h-4 w-4 text-primary-600 dark:text-emerald-400" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-surface-800 dark:text-white/80 max-w-[200px] truncate">
                    {pendingFile.name}
                  </span>
                  <span className="text-[10px] text-surface-400 dark:text-white/30">
                    {(pendingFile.size / 1024 / 1024).toFixed(1)} MB
                  </span>
                </div>
                {!isUploading && (
                  <>
                    <button
                      onClick={handleUploadFile}
                      className="ml-1 flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-primary-700 dark:shadow-[0_0_12px_rgba(16,185,129,0.3)]"
                    >
                      <Upload className="h-3 w-3" />
                      Upload
                    </button>
                    <button
                      onClick={removePendingFile}
                      className="text-surface-400 hover:text-surface-600 dark:text-white/30 dark:hover:text-white/60 transition-colors"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </>
                )}
                {isUploading && (
                  <div className="ml-1 flex items-center gap-1.5">
                    <Loader2 className="h-4 w-4 text-primary-600 dark:text-emerald-400 animate-spin" />
                    <span className="text-xs font-medium text-primary-600 dark:text-emerald-400">
                      Uploading…
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Upload error */}
          {uploadError && (
            <div className="mb-3 flex items-center gap-2 rounded-xl px-3 py-2.5 animate-fade-in bg-red-50 border border-red-200 dark:bg-red-500/[0.08] dark:border-red-500/20">
              <AlertCircle className="h-3.5 w-3.5 text-red-500 dark:text-red-400 flex-shrink-0" />
              <span className="text-xs font-medium text-red-600 dark:text-red-400">
                {uploadError}
              </span>
              <button
                onClick={() => setUploadError(null)}
                className="ml-auto text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Input bar */}
          <div
            className="relative flex items-end gap-2.5 rounded-2xl border px-3 py-2.5 shadow-soft transition-all duration-200
            border-surface-200 bg-surface-50/50
            focus-within:border-primary-300 focus-within:shadow-input-focus focus-within:bg-white
            dark:border-white/[0.09] dark:bg-white/[0.04]
            dark:focus-within:border-emerald-500/40 dark:focus-within:shadow-[0_0_0_3px_rgba(16,185,129,0.12)] dark:focus-within:bg-white/[0.06]"
          >
            {/* Attach button */}
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex-shrink-0 self-end mb-0.5 flex h-9 w-9 items-center justify-center rounded-xl
                text-surface-400 dark:text-white/30 transition-all duration-200
                hover:bg-surface-100 hover:text-primary-600
                dark:hover:bg-white/[0.08] dark:hover:text-emerald-400
                disabled:opacity-40 disabled:cursor-not-allowed"
              title="Attach a PDF document"
            >
              <Paperclip className="h-5 w-5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleFileInputChange}
              className="hidden"
            />

            {/* Textarea */}
            <textarea
              ref={inputRef}
              placeholder={
                documents.length === 0
                  ? "Attach a PDF or type a message…"
                  : "Ask about your documents…"
              }
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
              rows={1}
              className="flex-1 min-w-0 resize-none bg-transparent py-2 text-sm leading-relaxed
                text-surface-800 dark:text-white/90
                placeholder-surface-400 dark:placeholder-white/30
                focus:outline-none disabled:opacity-50"
              style={{ maxHeight: "160px", minHeight: "36px" }}
            />

            {/* Send button */}
            <button
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
              className={`flex-shrink-0 self-end mb-0.5 flex h-9 w-9 items-center justify-center rounded-xl transition-all duration-200 ${
                isLoading
                  ? "text-primary-400 dark:text-emerald-400 cursor-wait"
                  : input.trim()
                    ? "bg-primary-600 text-white shadow-sm hover:bg-primary-700 active:scale-95 dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:shadow-[0_0_16px_rgba(16,185,129,0.4)]"
                    : "text-surface-300 dark:text-white/15 cursor-not-allowed"
              }`}
              title={isLoading ? "Thinking…" : "Send message (Enter)"}
            >
              {isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Send className="h-5 w-5" style={{ marginLeft: "1px" }} />
              )}
            </button>
          </div>

          <div className="mt-2 flex items-center justify-center">
            <span className="text-[10px] text-surface-300 dark:text-white/20 select-none">
              NexusAI answers only from your uploaded documents
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
