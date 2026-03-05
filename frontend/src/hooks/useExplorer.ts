import { useState, useCallback } from "react";
import { getDocumentChunks } from "../api/client";
import type { ChunkData, DocumentExplorer, PageGroup } from "../types";

interface UseExplorerReturn {
  explorer: DocumentExplorer | null;
  loading: boolean;
  error: string | null;
  selectedPdf: string | null;
  loadDocument: (pdfName: string) => Promise<void>;
  clear: () => void;
}

// ── Helper: deduplicate a string array while preserving order ─────────────────

function dedup(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

// ── Build a DocumentExplorer from raw chunk data ──────────────────────────────

function buildExplorer(pdfName: string, chunks: ChunkData[]): DocumentExplorer {
  // Group chunks by page number
  const pageMap = new Map<number, ChunkData[]>();
  for (const chunk of chunks) {
    const existing = pageMap.get(chunk.page_number) ?? [];
    existing.push(chunk);
    pageMap.set(chunk.page_number, existing);
  }

  const pages: PageGroup[] = [];

  for (const [page_number, pageChunks] of pageMap.entries()) {
    // Sort chunks by index so full_text is in reading order
    const sorted = [...pageChunks].sort(
      (a, b) => a.chunk_index - b.chunk_index,
    );

    // ── Boolean presence flags ───────────────────────────────────────────────
    const has_diagram = sorted.some((c) => c.has_diagram);
    const has_table = sorted.some((c) => c.has_table);
    const has_equation = sorted.some((c) => c.has_equation);
    const has_low_confidence = sorted.some((c) => c.is_low_confidence);

    // ── Counts (all chunks on the same page share the page-level count) ──────
    const diagram_count = Math.max(
      ...sorted.map((c) => c.diagram_count ?? 0),
      0,
    );
    const table_count = Math.max(...sorted.map((c) => c.table_count ?? 0), 0);
    const equation_count = Math.max(
      ...sorted.map((c) => c.equation_count ?? 0),
      0,
    );

    // ── Aggregate diagram detail lists (deduped) ─────────────────────────────
    const diagram_types = dedup(sorted.flatMap((c) => c.diagram_types ?? []));
    const diagram_descriptions = dedup(
      sorted.flatMap((c) => c.diagram_descriptions ?? []),
    );
    const diagram_labels = dedup(sorted.flatMap((c) => c.diagram_labels ?? []));
    const diagram_concepts = dedup(
      sorted.flatMap((c) => c.diagram_concepts ?? []),
    );
    const diagram_elements = dedup(
      sorted.flatMap((c) => c.diagram_elements ?? []),
    );
    const diagram_arrows = dedup(sorted.flatMap((c) => c.diagram_arrows ?? []));
    const diagram_equations = dedup(
      sorted.flatMap((c) => c.diagram_equations ?? []),
    );

    // ── Page-level prose context (take the first non-empty value) ────────────
    const layout_description =
      sorted
        .find((c) => c.layout_description?.trim())
        ?.layout_description?.trim() ?? "";
    const margin_notes =
      sorted.find((c) => c.margin_notes?.trim())?.margin_notes?.trim() ?? "";

    // ── Quality ──────────────────────────────────────────────────────────────
    const avg_confidence =
      Math.round(
        (sorted.reduce((sum, c) => sum + c.ocr_confidence, 0) / sorted.length) *
          100,
      ) / 100;

    // ── Full page text: join all chunk_text values in reading order ───────────
    const full_text = sorted
      .map((c) => c.chunk_text.trim())
      .filter(Boolean)
      .join("\n\n");

    pages.push({
      page_number,
      chunks: sorted,
      has_diagram,
      has_table,
      has_equation,
      has_low_confidence,
      diagram_count,
      table_count,
      equation_count,
      diagram_types,
      diagram_descriptions,
      diagram_labels,
      diagram_concepts,
      diagram_elements,
      diagram_arrows,
      diagram_equations,
      layout_description,
      margin_notes,
      avg_confidence,
      chunk_count: sorted.length,
      full_text,
    });
  }

  pages.sort((a, b) => a.page_number - b.page_number);

  // ── Aggregate document-level stats ───────────────────────────────────────
  const total_pages = pages.length;
  const pages_with_diagrams = pages.filter((p) => p.has_diagram).length;
  const pages_with_tables = pages.filter((p) => p.has_table).length;
  const pages_with_equations = pages.filter((p) => p.has_equation).length;
  const low_confidence_pages = pages.filter((p) => p.has_low_confidence).length;
  const avg_confidence =
    pages.length > 0
      ? Math.round(
          (pages.reduce((sum, p) => sum + p.avg_confidence, 0) / pages.length) *
            100,
        ) / 100
      : 0;

  return {
    pdf_name: pdfName,
    total_chunks: chunks.length,
    pages,
    stats: {
      total_pages,
      pages_with_diagrams,
      pages_with_tables,
      pages_with_equations,
      low_confidence_pages,
      avg_confidence,
    },
  };
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useExplorer(): UseExplorerReturn {
  const [explorer, setExplorer] = useState<DocumentExplorer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPdf, setSelectedPdf] = useState<string | null>(null);

  const loadDocument = useCallback(async (pdfName: string) => {
    setLoading(true);
    setError(null);
    setSelectedPdf(pdfName);

    try {
      const chunks = await getDocumentChunks(pdfName);
      if (chunks.length === 0) {
        setExplorer({
          pdf_name: pdfName,
          total_chunks: 0,
          pages: [],
          stats: {
            total_pages: 0,
            pages_with_diagrams: 0,
            pages_with_tables: 0,
            pages_with_equations: 0,
            low_confidence_pages: 0,
            avg_confidence: 0,
          },
        });
      } else {
        setExplorer(buildExplorer(pdfName, chunks));
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load document data.";
      setError(message);
      setExplorer(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const clear = useCallback(() => {
    setExplorer(null);
    setError(null);
    setSelectedPdf(null);
  }, []);

  return { explorer, loading, error, selectedPdf, loadDocument, clear };
}
