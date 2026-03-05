import { useState } from "react";
import { useDocuments } from "../hooks/useDocuments";
import { useExplorer } from "../hooks/useExplorer";
import type { ChunkData, PageGroup } from "../types";
import {
  Database,
  FileText,
  ChevronDown,
  ChevronRight,
  Layers,
  GitBranch,
  Table2,
  FunctionSquare,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  BookOpen,
  Hash,
  MapPin,
  AlignLeft,
  BarChart3,
  RefreshCw,
  Info,
  Eye,
  EyeOff,
  X,
  ScrollText,
  Braces,
  Lightbulb,
  Tag as TagIcon,
  ArrowRight,
  Box,
  StickyNote,
  LayoutDashboard,
  Copy,
  Check,
  Network,
  Sigma,
  List,
} from "lucide-react";

// ── Confidence badge ──────────────────────────────────────────────────────────

function ConfidenceBadge({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color =
    value >= 0.7
      ? "text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/[0.08]"
      : value >= 0.4
        ? "text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/[0.08]"
        : "text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/[0.08]";
  const bar =
    value >= 0.7
      ? "bg-emerald-400 dark:bg-emerald-500"
      : value >= 0.4
        ? "bg-amber-400 dark:bg-amber-500"
        : "bg-red-400 dark:bg-red-500";
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold ${color}`}
    >
      <div className="h-1.5 w-10 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      {pct}%
    </div>
  );
}

// ── Tag pill ─────────────────────────────────────────────────────────────────

function Tag({
  icon,
  label,
  active,
  color = "emerald",
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  color?: "emerald" | "teal" | "violet" | "amber" | "red";
}) {
  if (!active) return null;
  const colorMap = {
    emerald: "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/[0.10] dark:border-emerald-500/25 dark:text-emerald-400",
    teal: "bg-teal-50 border-teal-200 text-teal-700 dark:bg-teal-500/[0.10] dark:border-teal-500/25 dark:text-teal-400",
    violet: "bg-violet-50 border-violet-200 text-violet-700 dark:bg-violet-500/[0.10] dark:border-violet-500/25 dark:text-violet-400",
    amber: "bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-500/[0.10] dark:border-amber-500/25 dark:text-amber-400",
    red: "bg-red-50 border-red-200 text-red-700 dark:bg-red-500/[0.10] dark:border-red-500/25 dark:text-red-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${colorMap[color]}`}
    >
      {icon}
      {label}
    </span>
  );
}

// ── Stat card ────────────────────────────────────────────────────────────────

function StatCard({
  icon,
  label,
  value,
  sub,
  accent = "emerald",
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  sub?: string;
  accent?: "emerald" | "teal" | "violet" | "amber" | "red";
}) {
  const accentMap = {
    emerald: {
      icon: "text-emerald-500 dark:text-emerald-400",
      glow: "dark:shadow-[0_0_12px_rgba(16,185,129,0.15)]",
      border: "dark:border-emerald-500/20",
    },
    teal: {
      icon: "text-teal-500 dark:text-teal-400",
      glow: "dark:shadow-[0_0_12px_rgba(20,184,166,0.15)]",
      border: "dark:border-teal-500/20",
    },
    violet: {
      icon: "text-violet-500 dark:text-violet-400",
      glow: "dark:shadow-[0_0_12px_rgba(139,92,246,0.15)]",
      border: "dark:border-violet-500/20",
    },
    amber: {
      icon: "text-amber-500 dark:text-amber-400",
      glow: "dark:shadow-[0_0_12px_rgba(245,158,11,0.15)]",
      border: "dark:border-amber-500/20",
    },
    red: {
      icon: "text-red-500 dark:text-red-400",
      glow: "dark:shadow-[0_0_12px_rgba(239,68,68,0.15)]",
      border: "dark:border-red-500/20",
    },
  };
  const a = accentMap[accent];
  return (
    <div
      className={`relative rounded-xl border p-4 shadow-sm bg-white border-surface-200 dark:bg-transparent dark:shadow-none ${a.border} ${a.glow}`}
    >
      <span
        className="hidden dark:block pointer-events-none absolute inset-0 rounded-xl"
        style={{ background: "rgba(255,255,255,0.025)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}
      />
      <div className="relative">
        <div className={`mb-2 ${a.icon}`}>{icon}</div>
        <div className="text-2xl font-bold text-surface-900 dark:text-white leading-none">{value}</div>
        <div className="mt-1 text-[11px] font-medium text-surface-400 dark:text-white/30">{label}</div>
        {sub && <div className="mt-0.5 text-[10px] text-surface-300 dark:text-white/20">{sub}</div>}
      </div>
    </div>
  );
}

// ── Copy button ───────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  return (
    <button
      onClick={handleCopy}
      title="Copy to clipboard"
      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-all
        bg-white border-surface-200 text-surface-500 hover:border-surface-300 hover:text-surface-700
        dark:bg-white/[0.04] dark:border-white/[0.08] dark:text-white/35 dark:hover:border-white/[0.14] dark:hover:text-white/60"
    >
      {copied
        ? <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
        : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

// ── MetaRow ───────────────────────────────────────────────────────────────────

function MetaRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 text-xs">
      <span className="mt-0.5 flex-shrink-0 text-surface-400 dark:text-white/25">{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-surface-500 dark:text-white/40 mr-1.5">{label}:</span>
        {children}
      </div>
    </div>
  );
}

// ── PillList ──────────────────────────────────────────────────────────────────

function PillList({ items, color = "default" }: { items: string[]; color?: "emerald" | "teal" | "violet" | "amber" | "default" }) {
  if (!items.length) return <span className="text-surface-300 dark:text-white/20 italic text-xs">none</span>;
  const cls =
    color === "emerald"
      ? "bg-emerald-50 border-emerald-100 text-emerald-700 dark:bg-emerald-500/[0.08] dark:border-emerald-500/20 dark:text-emerald-300"
      : color === "teal"
        ? "bg-teal-50 border-teal-100 text-teal-700 dark:bg-teal-500/[0.08] dark:border-teal-500/20 dark:text-teal-300"
        : color === "violet"
          ? "bg-violet-50 border-violet-100 text-violet-700 dark:bg-violet-500/[0.08] dark:border-violet-500/20 dark:text-violet-300"
          : color === "amber"
            ? "bg-amber-50 border-amber-100 text-amber-700 dark:bg-amber-500/[0.08] dark:border-amber-500/20 dark:text-amber-300"
            : "bg-surface-100 border-surface-200 text-surface-600 dark:bg-white/[0.05] dark:border-white/[0.08] dark:text-white/50";
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((item, i) => (
        <span key={i} className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-tight ${cls}`}>
          {item}
        </span>
      ))}
    </span>
  );
}

// ── Chunk card ────────────────────────────────────────────────────────────────

function ChunkCard({ chunk, index }: { chunk: ChunkData; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const [showMeta, setShowMeta] = useState(false);
  const preview = chunk.chunk_text.slice(0, 240);
  const hasMore = chunk.chunk_text.length > 240;

  const hasPageMeta =
    (chunk.diagram_count ?? 0) > 0 ||
    (chunk.table_count ?? 0) > 0 ||
    (chunk.equation_count ?? 0) > 0 ||
    (chunk.diagram_types?.length ?? 0) > 0 ||
    (chunk.diagram_descriptions?.length ?? 0) > 0 ||
    (chunk.diagram_labels?.length ?? 0) > 0 ||
    (chunk.diagram_concepts?.length ?? 0) > 0 ||
    (chunk.diagram_elements?.length ?? 0) > 0 ||
    (chunk.diagram_arrows?.length ?? 0) > 0 ||
    !!chunk.layout_description?.trim() ||
    !!chunk.margin_notes?.trim();

  return (
    <div className="relative rounded-xl border transition-all duration-200
      bg-surface-50/50 border-surface-100
      dark:bg-white/[0.025] dark:border-white/[0.06]
      hover:border-surface-200 dark:hover:border-white/[0.10]">

      {/* Header */}
      <div className="flex items-center gap-2.5 px-4 pt-3 pb-2">
        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md border px-1.5 text-[10px] font-bold
          bg-surface-100 border-surface-200 text-surface-500
          dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-white/35">
          #{index}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <Tag
            icon={<GitBranch className="h-3 w-3" />}
            label={chunk.diagram_count > 0 ? `${chunk.diagram_count} Diagram${chunk.diagram_count !== 1 ? "s" : ""}` : "Diagram"}
            active={chunk.has_diagram}
            color="teal"
          />
          <Tag
            icon={<Table2 className="h-3 w-3" />}
            label={chunk.table_count > 0 ? `${chunk.table_count} Table${chunk.table_count !== 1 ? "s" : ""}` : "Table"}
            active={chunk.has_table}
            color="violet"
          />
          <Tag
            icon={<FunctionSquare className="h-3 w-3" />}
            label={chunk.equation_count > 0 ? `${chunk.equation_count} Eq.` : "Equation"}
            active={chunk.has_equation}
            color="amber"
          />
          {chunk.is_low_confidence && (
            <Tag icon={<AlertTriangle className="h-3 w-3" />} label="Low OCR" active color="red" />
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <ConfidenceBadge value={chunk.ocr_confidence} />
          {hasPageMeta && (
            <button
              onClick={() => setShowMeta(v => !v)}
              title="Toggle metadata"
              className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                showMeta
                  ? "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                  : "text-surface-400 hover:text-surface-700 hover:bg-surface-100 dark:text-white/25 dark:hover:text-white/70 dark:hover:bg-white/[0.06]"
              }`}
            >
              <Braces className="h-3.5 w-3.5" />
              Meta
            </button>
          )}
          <button
            onClick={() => setExpanded(v => !v)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-all
              text-surface-400 hover:text-surface-700 hover:bg-surface-100
              dark:text-white/25 dark:hover:text-white/70 dark:hover:bg-white/[0.06]"
          >
            {expanded ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {expanded ? "Collapse" : "Expand"}
          </button>
        </div>
      </div>

      {/* Text body */}
      <div className="px-4 pb-3">
        <p className="text-xs leading-relaxed text-surface-600 dark:text-white/55 font-mono whitespace-pre-wrap break-words">
          {expanded ? chunk.chunk_text : preview}
          {!expanded && hasMore && (
            <button onClick={() => setExpanded(true)} className="ml-1 text-primary-500 dark:text-emerald-400 hover:underline">
              …more
            </button>
          )}
        </p>
      </div>

      {/* Metadata panel */}
      {showMeta && hasPageMeta && (
        <div className="mx-4 mb-3 rounded-xl border px-4 py-3 space-y-2.5
          bg-white border-surface-100
          dark:bg-white/[0.03] dark:border-white/[0.07]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-white/25 mb-1">
            Page Metadata
          </p>

          {((chunk.diagram_count ?? 0) > 0 || (chunk.table_count ?? 0) > 0 || (chunk.equation_count ?? 0) > 0) && (
            <MetaRow icon={<BarChart3 className="h-3.5 w-3.5" />} label="Counts">
              <span className="text-surface-600 dark:text-white/50">
                {[
                  chunk.diagram_count > 0 && `${chunk.diagram_count} diagram${chunk.diagram_count !== 1 ? "s" : ""}`,
                  chunk.table_count > 0 && `${chunk.table_count} table${chunk.table_count !== 1 ? "s" : ""}`,
                  chunk.equation_count > 0 && `${chunk.equation_count} equation${chunk.equation_count !== 1 ? "s" : ""}`,
                ].filter(Boolean).join(" · ")}
              </span>
            </MetaRow>
          )}

          {(chunk.diagram_types?.length ?? 0) > 0 && (
            <MetaRow icon={<Network className="h-3.5 w-3.5" />} label="Diagram types">
              <PillList items={chunk.diagram_types} color="emerald" />
            </MetaRow>
          )}

          {(chunk.diagram_concepts?.length ?? 0) > 0 && (
            <MetaRow icon={<Lightbulb className="h-3.5 w-3.5" />} label="Concepts">
              <span className="block space-y-0.5">
                {chunk.diagram_concepts.map((c, i) => (
                  <span key={i} className="block text-surface-600 dark:text-white/50 leading-snug">
                    {i + 1}. {c}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {(chunk.diagram_descriptions?.length ?? 0) > 0 && (
            <MetaRow icon={<GitBranch className="h-3.5 w-3.5" />} label="Diagram descriptions">
              <span className="block space-y-0.5">
                {chunk.diagram_descriptions.map((d, i) => (
                  <span key={i} className="block text-surface-600 dark:text-white/50 leading-snug">
                    {i + 1}. {d}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {(chunk.diagram_labels?.length ?? 0) > 0 && (
            <MetaRow icon={<TagIcon className="h-3.5 w-3.5" />} label="Labels">
              <PillList items={chunk.diagram_labels} />
            </MetaRow>
          )}

          {(chunk.diagram_elements?.length ?? 0) > 0 && (
            <MetaRow icon={<Box className="h-3.5 w-3.5" />} label="Elements">
              <PillList items={chunk.diagram_elements} color="violet" />
            </MetaRow>
          )}

          {(chunk.diagram_arrows?.length ?? 0) > 0 && (
            <MetaRow icon={<ArrowRight className="h-3.5 w-3.5" />} label="Connections">
              <span className="block space-y-0.5">
                {chunk.diagram_arrows.map((a, i) => (
                  <span key={i} className="block font-mono text-[10px] text-surface-500 dark:text-white/40 leading-snug">
                    {a}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {(chunk.diagram_equations?.length ?? 0) > 0 && (
            <MetaRow icon={<Sigma className="h-3.5 w-3.5" />} label="Diagram equations">
              <PillList items={chunk.diagram_equations} color="amber" />
            </MetaRow>
          )}

          {chunk.layout_description?.trim() && (
            <MetaRow icon={<LayoutDashboard className="h-3.5 w-3.5" />} label="Layout">
              <span className="text-surface-600 dark:text-white/50 leading-snug">
                {chunk.layout_description}
              </span>
            </MetaRow>
          )}

          {chunk.margin_notes?.trim() && chunk.margin_notes.toLowerCase() !== "none" && (
            <MetaRow icon={<StickyNote className="h-3.5 w-3.5" />} label="Margin notes">
              <span className="text-surface-600 dark:text-white/50 leading-snug italic">
                {chunk.margin_notes}
              </span>
            </MetaRow>
          )}
        </div>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center gap-3 border-t border-surface-100 dark:border-white/[0.05] px-4 py-2">
        <span className="flex items-center gap-1 text-[11px] text-surface-400 dark:text-white/25">
          <Hash className="h-3 w-3" />
          chunk&nbsp;{chunk.chunk_index}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-surface-400 dark:text-white/25">
          <AlignLeft className="h-3 w-3" />
          {chunk.chunk_text.length}&nbsp;chars
        </span>
        <span className="flex items-center gap-1 text-[11px] text-surface-400 dark:text-white/25">
          <MapPin className="h-3 w-3" />
          {chunk.source_label}
        </span>
        <span className="ml-auto font-mono text-[10px] text-surface-300 dark:text-white/15 truncate max-w-[200px]">
          {chunk.chunk_id}
        </span>
      </div>
    </div>
  );
}

// ── Full text panel ───────────────────────────────────────────────────────────

function FullTextPanel({ page }: { page: PageGroup }) {
  const text = page.full_text;
  if (!text) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center">
        <ScrollText className="h-8 w-8 mb-3 text-surface-300 dark:text-white/15" />
        <p className="text-sm text-surface-400 dark:text-white/30">No text content stored for this page.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-surface-400 dark:text-white/30">
          {text.length.toLocaleString()} characters · {page.chunk_count} chunk{page.chunk_count !== 1 ? "s" : ""} joined
        </span>
        <CopyButton text={text} />
      </div>
      <pre className="w-full rounded-xl border p-4 text-xs leading-relaxed font-mono whitespace-pre-wrap break-words overflow-y-auto max-h-[600px]
        bg-surface-50 border-surface-100 text-surface-700
        dark:bg-black/30 dark:border-white/[0.07] dark:text-white/65">
        {text}
      </pre>
    </div>
  );
}

// ── Metadata panel ────────────────────────────────────────────────────────────

function MetadataPanel({ page }: { page: PageGroup }) {
  const hasAny =
    page.has_diagram ||
    page.has_table ||
    page.has_equation ||
    !!page.layout_description?.trim() ||
    (!!page.margin_notes?.trim() && page.margin_notes.toLowerCase() !== "none");

  if (!hasAny) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center">
        <Braces className="h-8 w-8 mb-3 text-surface-300 dark:text-white/15" />
        <p className="text-sm text-surface-400 dark:text-white/30">No structured metadata for this page.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Content counts */}
      {(page.diagram_count > 0 || page.table_count > 0 || page.equation_count > 0) && (
        <section>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-white/25">
            Content counts
          </p>
          <div className="flex flex-wrap gap-2">
            {page.diagram_count > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold
                bg-teal-50 border-teal-200 text-teal-700
                dark:bg-teal-500/[0.10] dark:border-teal-500/25 dark:text-teal-400">
                <GitBranch className="h-3.5 w-3.5" />
                {page.diagram_count} diagram{page.diagram_count !== 1 ? "s" : ""}
              </div>
            )}
            {page.table_count > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold
                bg-violet-50 border-violet-200 text-violet-700
                dark:bg-violet-500/[0.10] dark:border-violet-500/25 dark:text-violet-400">
                <Table2 className="h-3.5 w-3.5" />
                {page.table_count} table{page.table_count !== 1 ? "s" : ""}
              </div>
            )}
            {page.equation_count > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold
                bg-amber-50 border-amber-200 text-amber-700
                dark:bg-amber-500/[0.10] dark:border-amber-500/25 dark:text-amber-400">
                <FunctionSquare className="h-3.5 w-3.5" />
                {page.equation_count} equation{page.equation_count !== 1 ? "s" : ""}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Diagram details */}
      {page.has_diagram && (
        <section className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-white/25">
            Diagram details
          </p>

          {page.diagram_types.length > 0 && (
            <MetaRow icon={<Network className="h-3.5 w-3.5" />} label="Types">
              <PillList items={page.diagram_types} color="emerald" />
            </MetaRow>
          )}

          {page.diagram_concepts.length > 0 && (
            <MetaRow icon={<Lightbulb className="h-3.5 w-3.5" />} label="Concepts">
              <span className="block space-y-1">
                {page.diagram_concepts.map((c, i) => (
                  <span key={i} className="block text-surface-600 dark:text-white/55 text-xs leading-snug">
                    {i + 1}. {c}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {page.diagram_descriptions.length > 0 && (
            <MetaRow icon={<GitBranch className="h-3.5 w-3.5" />} label="Descriptions">
              <span className="block space-y-1">
                {page.diagram_descriptions.map((d, i) => (
                  <span key={i} className="block text-surface-600 dark:text-white/55 text-xs leading-snug">
                    {i + 1}. {d}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {page.diagram_labels.length > 0 && (
            <MetaRow icon={<TagIcon className="h-3.5 w-3.5" />} label="Labels">
              <PillList items={page.diagram_labels} />
            </MetaRow>
          )}

          {page.diagram_elements.length > 0 && (
            <MetaRow icon={<Box className="h-3.5 w-3.5" />} label="Elements / nodes">
              <PillList items={page.diagram_elements} color="violet" />
            </MetaRow>
          )}

          {page.diagram_arrows.length > 0 && (
            <MetaRow icon={<ArrowRight className="h-3.5 w-3.5" />} label="Connections">
              <span className="block space-y-0.5">
                {page.diagram_arrows.map((a, i) => (
                  <span key={i} className="block font-mono text-[10px] text-surface-500 dark:text-white/40 leading-snug">
                    {a}
                  </span>
                ))}
              </span>
            </MetaRow>
          )}

          {page.diagram_equations.length > 0 && (
            <MetaRow icon={<Sigma className="h-3.5 w-3.5" />} label="Diagram equations">
              <PillList items={page.diagram_equations} color="amber" />
            </MetaRow>
          )}
        </section>
      )}

      {/* Layout and margin notes */}
      {page.layout_description?.trim() && (
        <MetaRow icon={<LayoutDashboard className="h-3.5 w-3.5" />} label="Layout">
          <span className="text-surface-600 dark:text-white/50 text-xs leading-snug">
            {page.layout_description}
          </span>
        </MetaRow>
      )}

      {page.margin_notes?.trim() && page.margin_notes.toLowerCase() !== "none" && (
        <MetaRow icon={<StickyNote className="h-3.5 w-3.5" />} label="Margin notes">
          <span className="text-surface-600 dark:text-white/50 text-xs leading-snug italic">
            {page.margin_notes}
          </span>
        </MetaRow>
      )}
    </div>
  );
}

// ── Main ExplorerPage ─────────────────────────────────────────────────────────

type PageTab = "chunks" | "fulltext" | "metadata";

export default function ExplorerPage() {
  const { documents, loading: docsLoading } = useDocuments();
  const { explorer, loading, error, selectedPdf, loadDocument, clear } = useExplorer();
  const [expandedPage, setExpandedPage] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<PageTab>("chunks");

  const togglePage = (page: number) => {
    setExpandedPage(prev => (prev === page ? null : page));
    setActiveTab("chunks");
  };

  return (
    <div className="flex-1 h-full overflow-y-auto w-full">
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-8">
        {/* Header */}
        <div>
        <h1 className="text-2xl font-bold text-surface-900 dark:text-white flex items-center gap-2">
          <div className="glass-icon h-9 w-9">
            <Database className="relative h-5 w-5 text-primary-600 dark:text-emerald-400" />
          </div>
          Document Explorer
        </h1>
        <p className="mt-1 text-sm text-surface-500 dark:text-white/40">
          Inspect ingested pages, chunks, and metadata — the full data context used by the LLM.
        </p>
      </div>

      {/* Document selector */}
      <div className="flex flex-wrap items-center gap-3">
        {docsLoading ? (
          <span className="flex items-center gap-2 text-sm text-surface-400 dark:text-white/30">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading documents…
          </span>
        ) : documents.length === 0 ? (
          <span className="text-sm text-surface-400 dark:text-white/30">No documents ingested yet.</span>
        ) : (
          documents.map(doc => (
            <button
              key={doc.pdf_name}
              onClick={() => loadDocument(doc.pdf_name)}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-all ${
                selectedPdf === doc.pdf_name
                  ? "bg-emerald-500/10 border-emerald-300 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-400"
                  : "bg-white border-surface-200 text-surface-600 hover:border-surface-300 dark:bg-white/[0.03] dark:border-white/[0.08] dark:text-white/50 dark:hover:border-white/[0.14]"
              }`}
            >
              <FileText className="h-4 w-4" />
              {doc.pdf_name}
            </button>
          ))
        )}
        {selectedPdf && (
          <button
            onClick={clear}
            className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all
              border-surface-200 text-surface-400 hover:text-surface-600
              dark:border-white/[0.08] dark:text-white/30 dark:hover:text-white/60"
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Loading / Error */}
      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
          <span className="ml-3 text-sm text-surface-500 dark:text-white/40">Loading document data…</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-500/10 dark:border-red-500/25 dark:text-red-400">
          <AlertTriangle className="mr-2 inline h-4 w-4" />
          {error}
        </div>
      )}

      {/* Explorer content */}
      {explorer && !loading && (
        <>
          {/* Stats row */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard icon={<BookOpen className="h-5 w-5" />} label="Pages" value={explorer.stats.total_pages} accent="emerald" />
            <StatCard icon={<Layers className="h-5 w-5" />} label="Chunks" value={explorer.total_chunks} accent="teal" />
            <StatCard icon={<GitBranch className="h-5 w-5" />} label="w/ Diagrams" value={explorer.stats.pages_with_diagrams} accent="emerald" />
            <StatCard icon={<Table2 className="h-5 w-5" />} label="w/ Tables" value={explorer.stats.pages_with_tables} accent="amber" />
            <StatCard icon={<FunctionSquare className="h-5 w-5" />} label="w/ Equations" value={explorer.stats.pages_with_equations} accent="violet" />
            <StatCard
              icon={<CheckCircle2 className="h-5 w-5" />}
              label="Avg confidence"
              value={`${Math.round(explorer.stats.avg_confidence * 100)}%`}
              sub={explorer.stats.low_confidence_pages > 0 ? `${explorer.stats.low_confidence_pages} low` : undefined}
              accent={explorer.stats.avg_confidence >= 0.7 ? "emerald" : explorer.stats.avg_confidence >= 0.4 ? "amber" : "red"}
            />
          </div>

          {/* Page accordion */}
          {explorer.pages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Info className="h-8 w-8 mb-3 text-surface-300 dark:text-white/15" />
              <p className="text-sm text-surface-400 dark:text-white/30">This document has no chunk data.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {explorer.pages.map(page => {
                const isOpen = expandedPage === page.page_number;
                return (
                  <div
                    key={page.page_number}
                    className="rounded-xl border transition-all
                      bg-white border-surface-200
                      dark:bg-white/[0.02] dark:border-white/[0.07]"
                  >
                    {/* Page header */}
                    <button
                      onClick={() => togglePage(page.page_number)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left"
                    >
                      {isOpen ? <ChevronDown className="h-4 w-4 text-surface-400 dark:text-white/30" /> : <ChevronRight className="h-4 w-4 text-surface-400 dark:text-white/30" />}
                      <span className="text-sm font-semibold text-surface-800 dark:text-white/80">Page {page.page_number}</span>
                      <span className="text-[11px] text-surface-400 dark:text-white/25">{page.chunk_count} chunk{page.chunk_count !== 1 ? "s" : ""}</span>
                      <div className="ml-auto flex items-center gap-2">
                        {page.has_diagram && <GitBranch className="h-3.5 w-3.5 text-teal-400" />}
                        {page.has_table && <Table2 className="h-3.5 w-3.5 text-violet-400" />}
                        {page.has_equation && <FunctionSquare className="h-3.5 w-3.5 text-amber-400" />}
                        {page.has_low_confidence && <AlertTriangle className="h-3.5 w-3.5 text-red-400" />}
                        <ConfidenceBadge value={page.avg_confidence} />
                      </div>
                    </button>

                    {/* Expanded content */}
                    {isOpen && (
                      <div className="border-t border-surface-100 dark:border-white/[0.05] px-5 py-4 space-y-4">
                        {/* Tabs */}
                        <div className="flex gap-1 rounded-lg border p-1
                          bg-surface-50 border-surface-100
                          dark:bg-white/[0.03] dark:border-white/[0.06]">
                          {(["chunks", "fulltext", "metadata"] as PageTab[]).map(tab => (
                            <button
                              key={tab}
                              onClick={() => setActiveTab(tab)}
                              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                                activeTab === tab
                                  ? "bg-white shadow-sm text-surface-800 dark:bg-white/[0.08] dark:text-white/80"
                                  : "text-surface-400 hover:text-surface-600 dark:text-white/30 dark:hover:text-white/60"
                              }`}
                            >
                              {tab === "chunks" && <List className="h-3.5 w-3.5" />}
                              {tab === "fulltext" && <ScrollText className="h-3.5 w-3.5" />}
                              {tab === "metadata" && <Braces className="h-3.5 w-3.5" />}
                              {tab === "chunks" ? "Chunks" : tab === "fulltext" ? "Full Text" : "Metadata"}
                            </button>
                          ))}
                        </div>

                        {/* Tab content */}
                        {activeTab === "chunks" && (
                          <div className="space-y-3">
                            {page.chunks.map((chunk, i) => (
                              <ChunkCard key={chunk.chunk_id} chunk={chunk} index={i + 1} />
                            ))}
                          </div>
                        )}
                        {activeTab === "fulltext" && <FullTextPanel page={page} />}
                        {activeTab === "metadata" && <MetadataPanel page={page} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}
