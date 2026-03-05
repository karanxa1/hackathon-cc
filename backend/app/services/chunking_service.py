"""
Chunking service – splits page-level combined text into overlapping chunks
using LangChain's RecursiveCharacterTextSplitter.

Key behaviours
--------------
* Every page is chunked INDEPENDENTLY so no page is ever lost. The old
  approach of concatenating all pages into one string and then splitting
  caused pages to silently disappear whenever their combined text was shorter
  than CHUNK_SIZE (they'd be absorbed into an adjacent page's chunk and only
  that page's number would be recorded).

* A short "boundary stitch" chunk is created at every page transition so
  queries that span two consecutive pages still have a retrieval anchor. The
  stitch is formed by taking the tail of page N and the head of page N+1.

* Diagram/table sentinel lines (``---DIAGRAM START---`` / ``---DIAGRAM END---``
  etc.) are listed as the highest-priority splitter separators so those blocks
  are never torn apart mid-content.

* Every ChunkData object is fully populated with the structured diagram /
  table / equation metadata copied from its source PageData – not just the
  boolean has_* flags.
"""

from __future__ import annotations

import re
from typing import List

from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.config import CHUNK_OVERLAP, CHUNK_SIZE
from app.models import ChunkData, PageData

# ── Helpers ───────────────────────────────────────────────────────────────────


def _sanitize_filename(name: str) -> str:
    """Remove / replace characters that are not safe for use in IDs."""
    return re.sub(r"[^a-zA-Z0-9_\-.]", "_", name)


def _build_chunk_id(pdf_name: str, page_number: int, chunk_index: int) -> str:
    """Deterministic chunk ID:  ``<pdf>_p<page>_c<index>``."""
    safe_name = _sanitize_filename(pdf_name)
    return f"{safe_name}_p{page_number}_c{chunk_index}"


def _build_source_label(pdf_name: str, page_number: int) -> str:
    """Human-readable source label: ``'<pdf_name> -- Page <n>'``."""
    return f"{pdf_name} -- Page {page_number}"


# ── Splitter ──────────────────────────────────────────────────────────────────
# Sentinel lines written by ocr_service._build_combined_text are listed first
# so the splitter uses them as the highest-priority break points, keeping
# diagram/table blocks intact whenever they fit within CHUNK_SIZE.

_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE,
    chunk_overlap=CHUNK_OVERLAP,
    separators=[
        # Diagram / table sentinels  (highest priority)
        "---DIAGRAM END---",
        "---TABLE END---",
        # Standard prose separators
        "\n\n",
        "\n",
        ". ",
        " ",
    ],
    length_function=len,
    is_separator_regex=False,
)

# How many characters to take from the tail of page N / head of page N+1
# when building a boundary-stitch chunk.
_STITCH_CHARS = CHUNK_SIZE // 2


# ── Metadata extraction ───────────────────────────────────────────────────────


def _extract_metadata(page: PageData) -> dict:
    """
    Pull all structured diagram / table / equation metadata out of a PageData
    and return it as a plain dict ready to be splatted onto ChunkData.
    """
    diagrams = page.diagrams or []
    tables = page.tables or []
    equations = page.equations or []

    diagram_types: list[str] = [
        d.diagram_type
        for d in diagrams
        if d.diagram_type and d.diagram_type.lower() not in ("none", "")
    ]
    diagram_descriptions: list[str] = [
        d.description
        for d in diagrams
        if d.description and d.description.lower() not in ("none", "")
    ]
    diagram_labels: list[str] = []
    for d in diagrams:
        diagram_labels.extend(d.labels)

    diagram_concepts: list[str] = [
        d.concept
        for d in diagrams
        if d.concept and d.concept.lower() not in ("none", "")
    ]
    diagram_elements: list[str] = []
    for d in diagrams:
        diagram_elements.extend(d.elements)

    diagram_arrows: list[str] = []
    for d in diagrams:
        diagram_arrows.extend(d.arrows)

    diagram_equations: list[str] = []
    for d in diagrams:
        diagram_equations.extend(d.equations_in_diagram)

    return dict(
        # Counts
        diagram_count=len(diagrams),
        table_count=len(tables),
        equation_count=len(equations),
        # Diagram detail lists
        diagram_types=diagram_types,
        diagram_descriptions=diagram_descriptions,
        diagram_labels=diagram_labels,
        diagram_concepts=diagram_concepts,
        diagram_elements=diagram_elements,
        diagram_arrows=diagram_arrows,
        diagram_equations=diagram_equations,
        # Page-level prose context
        layout_description=page.layout_description or "",
        margin_notes=page.margin_notes or "",
        # Quality
        ocr_confidence=page.ocr_confidence,
        is_low_confidence=page.is_low_confidence,
    )


def _make_chunk(
    *,
    chunk_text: str,
    page: PageData,
    chunk_index: int,
    metadata: dict,
) -> ChunkData:
    """
    Construct a single ChunkData from a text fragment and its owning page.
    Boolean has_* flags are derived from the structured metadata AND from a
    fast keyword scan of the chunk text itself (to catch cross-page stitches).
    """
    chunk_upper = chunk_text.upper()

    has_diagram = bool(metadata["diagram_count"]) or "DIAGRAM" in chunk_upper
    has_table = bool(metadata["table_count"]) or "TABLE" in chunk_upper
    has_equation = bool(metadata["equation_count"]) or "EQUATION" in chunk_upper

    return ChunkData(
        chunk_id=_build_chunk_id(page.pdf_name, page.page_number, chunk_index),
        pdf_name=page.pdf_name,
        page_number=page.page_number,
        chunk_index=chunk_index,
        chunk_text=chunk_text,
        # Boolean flags
        has_diagram=has_diagram,
        has_table=has_table,
        has_equation=has_equation,
        # Counts
        diagram_count=metadata["diagram_count"],
        table_count=metadata["table_count"],
        equation_count=metadata["equation_count"],
        # Diagram detail lists
        diagram_types=metadata["diagram_types"],
        diagram_descriptions=metadata["diagram_descriptions"],
        diagram_labels=metadata["diagram_labels"],
        diagram_concepts=metadata["diagram_concepts"],
        diagram_elements=metadata["diagram_elements"],
        diagram_arrows=metadata["diagram_arrows"],
        diagram_equations=metadata["diagram_equations"],
        # Page-level prose context
        layout_description=metadata["layout_description"],
        margin_notes=metadata["margin_notes"],
        # Quality
        ocr_confidence=metadata["ocr_confidence"],
        is_low_confidence=metadata["is_low_confidence"],
        source_label=_build_source_label(page.pdf_name, page.page_number),
    )


# ── Public API ────────────────────────────────────────────────────────────────


def chunk_page(page_data: PageData) -> List[ChunkData]:
    """Chunk a single page.  Convenience wrapper around ``chunk_pages``."""
    return chunk_pages([page_data])


def chunk_pages(pages: List[PageData]) -> List[ChunkData]:
    """
    Chunk every page independently and return fully-populated ChunkData objects.

    Algorithm
    ---------
    For each page:
      1. Split the page's ``combined_text`` with the sentinel-aware splitter.
      2. If the page text is shorter than CHUNK_SIZE (common for diagram-heavy
         or sparse pages) the splitter returns it as a single chunk – that's
         fine.  The page is **always** represented by at least one chunk.
      3. After processing consecutive page pairs, a boundary-stitch chunk is
         inserted that contains the last ``_STITCH_CHARS`` characters of page N
         and the first ``_STITCH_CHARS`` characters of page N+1, attributed to
         page N.  This preserves retrieval quality for queries that span a page
         break without losing any page's identity.

    The global ``chunk_index`` counter increments across all pages so every
    chunk ID in a document is unique.

    Parameters
    ----------
    pages:
        PageData objects for one PDF in any order (sorted internally by page
        number).

    Returns
    -------
    list[ChunkData]
        One or more ChunkData objects per page, in document order, with all
        structured metadata fully populated.
    """
    pages = sorted(pages, key=lambda p: p.page_number)

    all_chunks: List[ChunkData] = []
    # Global chunk index counter – kept unique across the whole document so
    # chunk_id collisions are impossible even when re-ingesting.
    global_index: int = 0

    for page_pos, page in enumerate(pages):
        text = (page.combined_text or "").strip()
        metadata = _extract_metadata(page)

        if not text:
            # Empty page (OCR returned nothing): emit a single placeholder
            # chunk so the page is still represented and visible in the UI.
            placeholder = f"[Page {page.page_number} of {page.total_pages} — {page.pdf_name}]\n\n[No content extracted from this page]"
            all_chunks.append(
                _make_chunk(
                    chunk_text=placeholder,
                    page=page,
                    chunk_index=global_index,
                    metadata=metadata,
                )
            )
            global_index += 1
            continue

        # ── Split this page independently ─────────────────────────────────
        raw_chunks = _splitter.split_text(text)

        for raw_chunk in raw_chunks:
            stripped = raw_chunk.strip()
            if not stripped:
                continue
            all_chunks.append(
                _make_chunk(
                    chunk_text=stripped,
                    page=page,
                    chunk_index=global_index,
                    metadata=metadata,
                )
            )
            global_index += 1

        # ── Boundary stitch between page N and page N+1 ───────────────────
        # Only add a stitch when there is a next page with content.
        if page_pos + 1 < len(pages):
            next_page = pages[page_pos + 1]
            next_text = (next_page.combined_text or "").strip()

            if next_text:
                tail = text[-_STITCH_CHARS:].strip()
                head = next_text[:_STITCH_CHARS].strip()

                if tail and head:
                    stitch_text = (
                        f"[Cross-page context: Page {page.page_number} → Page {next_page.page_number}]\n\n"
                        f"{tail}\n\n--- page break ---\n\n{head}"
                    )
                    # Attribute the stitch to the earlier page so that citations
                    # point to where the topic *began*.
                    all_chunks.append(
                        _make_chunk(
                            chunk_text=stitch_text,
                            page=page,
                            chunk_index=global_index,
                            metadata=metadata,
                        )
                    )
                    global_index += 1

    return all_chunks
