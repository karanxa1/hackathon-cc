import { FileText, TriangleAlert, CircleDot, Grid3x3 } from "lucide-react";
import type { SourceReference } from "../types";

interface SourceBadgesProps {
  sources: SourceReference[];
}

function SourceBadge({ source }: { source: SourceReference }) {
  const isLow = source.is_low_confidence;
  const hasDiagram = source.has_diagram;
  const hasTable = source.has_table;

  let badgeClass = "source-badge-normal";
  if (isLow) {
    badgeClass = "source-badge-warning";
  } else if (hasDiagram) {
    badgeClass = "source-badge-diagram";
  }

  return (
    <span
      className={badgeClass}
      title={`${source.source_label} — Similarity: ${(source.similarity_score * 100).toFixed(1)}%`}
    >
      <FileText className="h-3 w-3 flex-shrink-0" />

      <span className="max-w-[140px] truncate">{source.pdf_name}</span>

      <span className="opacity-50 font-normal">p.{source.page_number}</span>

      {hasDiagram && (
        <span title="Contains diagram content">
          <CircleDot className="h-3 w-3 flex-shrink-0" />
        </span>
      )}

      {hasTable && (
        <span title="Contains table content">
          <Grid3x3 className="h-3 w-3 flex-shrink-0" />
        </span>
      )}

      {isLow && (
        <span title="Low OCR confidence on this page">
          <TriangleAlert className="h-3 w-3 flex-shrink-0" />
        </span>
      )}
    </span>
  );
}

export default function SourceBadges({ sources }: SourceBadgesProps) {
  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {sources.map((source, idx) => (
        <SourceBadge
          key={`${source.pdf_name}-p${source.page_number}-${idx}`}
          source={source}
        />
      ))}
    </div>
  );
}
