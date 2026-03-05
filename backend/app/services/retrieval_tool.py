"""
Retrieval tool – bridges the LLM tool-calling mechanism and the vector store.

Defines the tool schema passed to the LLM and the execution function that
embeds the query, searches ChromaDB, and returns formatted results.

Diagram / table / equation metadata extracted during OCR and stored in
ChromaDB is surfaced as a dedicated structured section beneath each chunk so
the LLM has rich, readable context when answering questions about visuals.
"""

from __future__ import annotations

import re
from typing import Optional

from app.models import RetrievedChunk
from app.services.embedding_service import EmbeddingService
from app.services.vector_store import VectorStoreService

# ── Tool schema (OpenAI-style function-calling format) ───────────────────────

SEARCH_NOTES_TOOL = {
    "type": "function",
    "function": {
        "name": "search_notes",
        "description": (
            "You MUST always call this tool before answering any question. "
            "This tool searches through the uploaded handwritten notes to find "
            "relevant information. Do NOT attempt to answer without calling this tool first."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": (
                        "The search query to find relevant information in the notes. "
                        "Should be specific and descriptive."
                    ),
                },
                "pdf_filter": {
                    "type": "string",
                    "description": (
                        "Optional. Restrict the search to a specific PDF filename. "
                        "Leave empty to search across all uploaded PDFs."
                    ),
                },
            },
            "required": ["query"],
        },
    },
}

NO_RESULTS_FOUND = "NO_RESULTS_FOUND"


# ── Formatting helpers ────────────────────────────────────────────────────────


def _fmt_list(items: list[str], *, separator: str = "; ") -> str:
    """Join a list of strings, stripping blanks and returning '' for empty lists."""
    return separator.join(i for i in items if i and i.strip())


def _clean_arrow(raw: str) -> str:
    """
    Normalise a stored arrow string into a readable natural-language sentence.

    The DB may contain arrows in two formats depending on when the PDF was
    ingested:

      Old format (raw mermaid syntax, possibly double-quoted):
        '"Code --> Program Test"'
        '"Define overall system" --> "select module A"'
        '0. Choose Project. --> 1. Classify scope'

      New format (natural language from ocr_service rewrite):
        'Start leads to Compare'
        'Compare leads to Swap (labelled "Yes")'

    This function:
    1. Strips surrounding single/double quotes.
    2. Detects mermaid-style arrows (contain --> or --) and converts them to
       natural-language form: "X leads to Y [labelled L]".
    3. Returns new-format strings unchanged.
    """
    # Strip surrounding quotes added by json.dumps on raw strings
    s = raw.strip().strip('"').strip("'").strip()

    # Detect mermaid arrow syntax: anything containing --> or -- label -->
    # Patterns:
    #   A --> B
    #   A -- label --> B
    #   "A" --> "B"
    #   A -->|label| B   (shouldn't be stored but handle defensively)
    mermaid_re = re.compile(
        r"^(?P<src>.+?)\s*"
        r"(?:--\s*(?P<lbl>[^->|]+?)\s*-->|-->)\s*"
        r"(?P<dst>.+)$"
    )
    m = mermaid_re.match(s)
    if m:
        src = m.group("src").strip().strip('"').strip("'").strip()
        dst = m.group("dst").strip().strip('"').strip("'").strip()
        lbl = (m.group("lbl") or "").strip().strip('"').strip("'").strip()
        if lbl and lbl.lower() not in ("none", "unlabelled", "unlabeled"):
            return f'{src} leads to {dst} (labelled "{lbl}")'
        return f"{src} leads to {dst}"

    # Already natural-language format — return as-is
    return s


def _parse_legacy_description(raw: str) -> dict:
    """
    Parse old-style raw OCR description blocks that look like:
        TYPE: flowchart
          CONCEPT: A precedence network ...
          ELEMENTS:
          Rectangle: "Code"
          ...

    Returns a dict with keys: type, concept, elements (list of str).
    Returns empty dict if the string does not look like legacy format.
    """
    if not raw or "TYPE:" not in raw.upper():
        return {}

    result: dict = {}

    type_m = re.search(r"TYPE\s*:\s*(.+?)(?:\n|$)", raw, re.IGNORECASE)
    if type_m:
        result["type"] = type_m.group(1).strip()

    concept_m = re.search(
        r"CONCEPT\s*:\s*(.+?)(?:\n\s*[A-Z]+\s*:|$)", raw, re.IGNORECASE | re.DOTALL
    )
    if concept_m:
        result["concept"] = concept_m.group(1).strip()

    elements: list[str] = []
    # Scan line by line after we find the ELEMENTS: header
    lines = raw.splitlines()
    in_elements = False
    for line in lines:
        stripped = line.strip()
        if re.match(r"^ELEMENTS\s*:", stripped, re.IGNORECASE):
            in_elements = True
            continue
        if in_elements:
            # Stop when we hit another ALL-CAPS field header like ARROWS: or CONCEPT:
            if re.match(r"^[A-Z_]{3,}\s*:", stripped):
                break
            # Strip shape-type prefix like "Rectangle: " or "Oval: "
            clean = re.sub(r"^[A-Za-z]+\s*:\s*", "", stripped)
            clean = clean.strip('"').strip("'").strip()
            if clean and clean.lower() != "none":
                elements.append(clean)
    result["elements"] = elements

    return result


def _build_diagram_context(chunk: RetrievedChunk) -> str:
    """
    Build a human-readable diagram / table / equation metadata block for a
    retrieved chunk.  Returns an empty string when the chunk has no visuals.

    Handles both:
    - New-format chunks (ingested after the OCR rewrite): natural-language
      arrows like "X leads to Y (labelled L)", clean description strings.
    - Old-format chunks (ingested before the rewrite): raw mermaid arrow
      strings like '"Code --> Program Test"', legacy description blocks with
      TYPE:/CONCEPT:/ELEMENTS: sections.

    This block is appended *after* the raw chunk text so the LLM sees both
    the prose description embedded in the text AND the structured detail.
    """
    sections: list[str] = []

    # ── Diagrams ─────────────────────────────────────────────────────────────
    if chunk.has_diagram:
        count = chunk.diagram_count or (1 if chunk.has_diagram else 0)
        diagram_parts: list[str] = [
            f"  [Diagram metadata — {count} diagram(s) on this page]"
        ]

        # ── Resolve types ─────────────────────────────────────────────────
        # For old-format chunks the type may be embedded in the description.
        resolved_types = list(chunk.diagram_types) if chunk.diagram_types else []
        resolved_concepts: list[str] = (
            list(chunk.diagram_concepts) if chunk.diagram_concepts else []
        )
        resolved_elements: list[str] = (
            list(chunk.diagram_elements) if chunk.diagram_elements else []
        )

        # Parse legacy description blocks to extract type/concept/elements
        # that were never stored as separate fields before the rewrite.
        legacy_parsed: list[dict] = []
        for desc in chunk.diagram_descriptions or []:
            parsed = _parse_legacy_description(desc)
            if parsed:
                legacy_parsed.append(parsed)
                if parsed.get("type") and parsed["type"] not in resolved_types:
                    resolved_types.append(parsed["type"])
                if parsed.get("concept") and parsed["concept"] not in resolved_concepts:
                    resolved_concepts.append(parsed["concept"])
                resolved_elements.extend(
                    e for e in parsed.get("elements", []) if e not in resolved_elements
                )

        if resolved_types:
            diagram_parts.append(
                f"  Types      : {_fmt_list(resolved_types, separator=', ')}"
            )

        # Description — skip raw legacy blocks (too noisy), show clean ones only
        clean_descs = [
            d
            for d in (chunk.diagram_descriptions or [])
            if d and "TYPE:" not in d.upper()[:20]
        ]
        if clean_descs:
            for i, desc in enumerate(clean_descs, start=1):
                prefix = f"  Diagram {i}" if len(clean_descs) > 1 else "  Description"
                diagram_parts.append(f"{prefix}  : {desc}")

        if resolved_concepts:
            for i, concept in enumerate(resolved_concepts, start=1):
                prefix = f"  Concept {i}" if len(resolved_concepts) > 1 else "  Concept"
                diagram_parts.append(f"{prefix}     : {concept}")

        if chunk.diagram_labels:
            diagram_parts.append(
                f"  Labels     : {_fmt_list(chunk.diagram_labels, separator=', ')}"
            )

        if resolved_elements:
            diagram_parts.append(
                f"  Elements   : {_fmt_list(resolved_elements, separator='; ')}"
            )

        # ── Arrows — normalise old and new formats ────────────────────────
        raw_arrows = chunk.diagram_arrows or []
        if raw_arrows:
            cleaned_arrows = [_clean_arrow(a) for a in raw_arrows if a and a.strip()]
            # Deduplicate while preserving order
            seen_arrows: set[str] = set()
            unique_arrows: list[str] = []
            for a in cleaned_arrows:
                if a not in seen_arrows:
                    seen_arrows.add(a)
                    unique_arrows.append(a)

            if unique_arrows:
                diagram_parts.append("  Flow       :")
                for arrow in unique_arrows:
                    diagram_parts.append(f"    - {arrow}")

        if chunk.diagram_equations:
            diagram_parts.append(
                f"  Equations  : {_fmt_list(chunk.diagram_equations, separator=', ')}"
            )

        sections.append("\n".join(diagram_parts))

    # ── Tables ────────────────────────────────────────────────────────────────
    if chunk.has_table and chunk.table_count > 0:
        sections.append(
            f"  [Table metadata — {chunk.table_count} table(s) on this page]"
        )

    # ── Equations ─────────────────────────────────────────────────────────────
    if chunk.has_equation and chunk.equation_count > 0:
        sections.append(
            f"  [Equation metadata — {chunk.equation_count} standalone equation(s) on this page]"
        )

    # ── Layout / margin notes ─────────────────────────────────────────────────
    if chunk.layout_description and chunk.layout_description.lower() not in (
        "none",
        "",
    ):
        sections.append(f"  [Page layout: {chunk.layout_description}]")

    if chunk.margin_notes and chunk.margin_notes.lower() not in ("none", ""):
        sections.append(f"  [Margin notes: {chunk.margin_notes}]")

    if not sections:
        return ""

    return "\n" + "\n\n".join(sections)


def _format_chunk(idx: int, chunk: RetrievedChunk) -> str:
    """
    Format a single retrieved chunk into the text block that is injected into
    the LLM prompt as part of the CONTEXT section.

    Structure
    ---------
    [N] Source: <label>
        Relevance: <score>%
        Content:
    <chunk_text>
    <diagram / table / equation metadata block if present>
    """
    confidence_pct = f"{chunk.similarity_score * 100:.1f}%"

    lines: list[str] = [
        f"[{idx}] Source: {chunk.source_label}",
        f"    Relevance: {confidence_pct}",
        f"    Content:",
        chunk.chunk_text,
    ]

    visual_context = _build_diagram_context(chunk)
    if visual_context:
        lines.append(visual_context)

    return "\n".join(lines)


# ── Public entry point ────────────────────────────────────────────────────────


def execute_search_notes(
    query: str,
    embedder: EmbeddingService,
    vector_store: VectorStoreService,
    pdf_filter: Optional[str] = None,
) -> tuple[str, list[RetrievedChunk]]:
    """
    Execute a semantic search over the vector store and return formatted results.

    Steps
    -----
    1. Embed *query* with the embedding service.
    2. Query ChromaDB for the top-K most similar chunks.
    3. Format each chunk — including its structured diagram / table / equation
       metadata — into a numbered block suitable for direct injection into the
       LLM system prompt.

    Returns
    -------
    tuple[str, list[RetrievedChunk]]
        ``(formatted_context, retrieved_chunks)``

        *formatted_context* is either the sentinel string ``NO_RESULTS_FOUND``
        (when nothing passes the similarity threshold) or a multi-block string
        ready to be dropped into the ``CONTEXT:`` section of the LLM prompt.

        *retrieved_chunks* is the raw list of RetrievedChunk objects (used
        downstream to build SourceReference objects for the API response).
    """
    # 1. Embed the query
    query_embedding: list[float] = embedder.embed_text(query)

    # 2. Search ChromaDB
    retrieved_chunks: list[RetrievedChunk] = vector_store.query(
        query_embedding=query_embedding,
        pdf_filter=pdf_filter if pdf_filter else None,
    )

    # 3. No results above the similarity threshold
    if not retrieved_chunks:
        return NO_RESULTS_FOUND, []

    # 4. Format each chunk with its visual metadata
    formatted_parts: list[str] = [
        _format_chunk(idx, chunk) for idx, chunk in enumerate(retrieved_chunks, start=1)
    ]

    return "\n\n---\n\n".join(formatted_parts), retrieved_chunks
