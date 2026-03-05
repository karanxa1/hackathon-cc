"""
OCR Service – converts PDF pages to images and extracts structured text
via openai/gpt-5.3-chat on OpenRouter (primary), with Vercel AI Gateway fallback.
"""

from __future__ import annotations

import base64
import logging
import re
import time
from io import BytesIO
from pathlib import Path
from typing import Callable, Optional

logger = logging.getLogger(__name__)

from openai import OpenAI
from pdf2image import convert_from_path
from PIL import Image

from app.config import (
    FALLBACK_OCR_MODEL,
    OCR_MODEL,
    OPENROUTER_API_KEY,
    OPENROUTER_BASE_URL,
    PDF_DPI,
    VERCEL_AI_API_KEY,
    VERCEL_AI_BASE_URL,
)
from app.models import DiagramInfo, EquationInfo, PageData, TableInfo

MAX_RETRIES = 3
RETRY_DELAY = 2.0


# ── Prompt builder ────────────────────────────────────────────────────────────


def _build_ocr_prompt(pdf_name: str, page_number: int, total_pages: int) -> str:
    """Return an improved OCR extraction prompt for one page of handwritten notes."""
    return f"""You are an expert document-intelligence OCR system specialising in handwritten academic notes. \
Extract EVERY piece of information on this page. You have a token budget — use compact notation to fit MORE data, \
never skip content. Output sections in PRIORITY ORDER (most important first).

DOCUMENT: {pdf_name}  |  Page {page_number} of {total_pages}

════════════════════════════════════════
PRIORITY 1 — TEXT  (most important, output first)
════════════════════════════════════════
Transcribe ALL visible text in reading order (top→bottom, left→right):
• Headings: prefix with "# " (H1) or "## " (H2).
• Numbered/bulleted lists: preserve numbering/bullets and indentation.
• Inline annotations: [EMPH: text] for underlined/circled/starred/boxed. [STRUCK: text] for crossed-out.
• Handwriting: copy EXACTLY including misspellings. Do NOT correct or paraphrase.
• If text is inside a diagram or table, still capture it — it will also appear in the relevant section.
• Use compact one-liner format: one idea = one line. Do not add explanation.

════════════════════════════════════════
PRIORITY 2 — DIAGRAMS  (output all of them, capture every node and arrow)
════════════════════════════════════════
For EVERY diagram, flowchart, sketch, graph, or mind-map on the page output ONE block:

DIAGRAM [N]:
  TYPE: flowchart | mind-map | hierarchy | timeline | sequence | network | venn | ER | state | other
  DIRECTION: TD | LR | RL | BT  (which way the flow goes — top-down, left-right, etc.)
  CONCEPT: <one tight sentence — what does this diagram teach?>
  ELEMENTS:
    <one line per node — format: ShapeType: "Exact Label Text">
    Shapes: Box, Diamond, Oval, Circle, Cylinder, Parallelogram, Arrow, Cloud, Note
    Include EVERY node visible. Do not merge or skip any.
  ARROWS:
    <one per connection — Mermaid edge syntax ONLY>
    Unlabelled: A --> B
    Labelled:   A -- "label text" --> B
    Note: node IDs must be alphanumeric + underscores ONLY (no spaces, no parens, no dots).
          Use the node's label text as its ID but replace spaces→underscores, remove parens.
          Example: "Activity A" becomes ActivityA, "Module A (code/Test)" becomes Module_A_code_Test
  LABELS: <any free-floating text not inside a node, comma-separated>
  EQUATIONS_IN_DIAGRAM: <any formulas visible inside the diagram, one per line>
  LEGEND: <any legend or key shown, one entry per line, skip if none>

If no diagrams on this page: write exactly "None"

════════════════════════════════════════
PRIORITY 3 — TABLES
════════════════════════════════════════
TABLE [N]:
  TITLE: <title or "Untitled">
  HEADERS: col1 | col2 | col3
  ROW 1: val1 | val2 | val3
  ROW 2: val1 | val2 | val3
  SUMMARY: <one sentence — what does this table show?>

If no tables: write exactly "None"

════════════════════════════════════════
PRIORITY 4 — EQUATIONS
════════════════════════════════════════
EQUATION [N]:
  EXPRESSION: <exact formula, e.g. EF = ES + t, TF = LF - EF>
  CONTEXT: <which topic/concept it belongs to>

If no standalone equations: write exactly "None"

════════════════════════════════════════
PRIORITY 5 — MARGIN NOTES & LAYOUT  (brief, only if present)
════════════════════════════════════════
MARGIN: <position>: <text>  — one per line. Skip if none.
LAYOUT: <one line — rough split of content, e.g. "50% text left, 50% flowchart right">

════════════════════════════════════════
TOKEN-BUDGET RULES  (read carefully)
════════════════════════════════════════
- If budget is tight, compress notation — NEVER skip a node, arrow, row, or equation.
- Use abbreviations sparingly: only when the full label has already appeared.
- Do NOT add explanations, commentary, or preamble. Output structured data directly.
- Do NOT paraphrase text from the page — transcribe verbatim.
- Sections with no content: write "None" on one line and move on.
"""


# ── Client factory ────────────────────────────────────────────────────────────


def _get_ocr_client() -> OpenAI:
    """Create an OpenAI-compatible client pointed at OpenRouter for OCR (primary)."""
    return OpenAI(
        base_url=OPENROUTER_BASE_URL,
        api_key=OPENROUTER_API_KEY,
        max_retries=0,  # Fail fast to trigger Vercel fallback immediately on 429
    )


def _get_fallback_client() -> OpenAI:
    """Create an OpenAI-compatible client pointed at Vercel AI Gateway for OCR fallback."""
    return OpenAI(
        base_url=VERCEL_AI_BASE_URL,
        api_key=VERCEL_AI_API_KEY,
    )


# ── Image encoding ────────────────────────────────────────────────────────────


def _image_to_base64_data_url(image: Image.Image, quality: int = 90) -> str:
    """Convert a PIL Image to a base64-encoded JPEG data URL."""
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=quality)
    b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")
    return f"data:image/jpeg;base64,{b64}"


# ── Section extractor ─────────────────────────────────────────────────────────


def _extract_section(text: str, section_name: str) -> str:
    """Extract content under a ### SECTION_NAME heading until the next ### or end of string."""
    pattern = re.compile(
        rf"###\s*(?:PRIORITY\s*\d+\s*[—\-]\s*)?{re.escape(section_name)}\s*\n(.*?)(?=###\s|\Z)",
        re.IGNORECASE | re.DOTALL,
    )
    match = pattern.search(text)
    return match.group(1).strip() if match else ""


# ── Field extractor for multi-line blocks ─────────────────────────────────────


def _extract_field(block: str, field_name: str) -> str:
    """
    Extract the value of a named field from a structured block like:
        FIELD_NAME: value that may span
                    multiple lines
    Stops at the next ALL-CAPS field name or end of block.
    """
    pattern = re.compile(
        rf"^\s*{re.escape(field_name)}\s*:\s*(.*?)(?=\n\s*[A-Z][A-Z_]+\s*:|\Z)",
        re.IGNORECASE | re.MULTILINE | re.DOTALL,
    )
    match = pattern.search(block)
    return match.group(1).strip() if match else ""


# ── Parsers ───────────────────────────────────────────────────────────────────


def _parse_diagrams(section_text: str) -> list[DiagramInfo]:
    """Parse the ### DIAGRAMS section into a list of DiagramInfo objects."""
    if not section_text or section_text.strip().lower() == "none":
        return []

    diagrams: list[DiagramInfo] = []

    # Split on "DIAGRAM [N]:" markers
    blocks = re.split(r"(?i)DIAGRAM\s*\[?(\d+)\]?\s*:", section_text)
    # blocks layout: [pre-match, N, content, N, content, ...]

    for i in range(1, len(blocks), 2):
        idx_str = blocks[i].strip()
        content = blocks[i + 1] if i + 1 < len(blocks) else ""

        description = _extract_field(content, "DESCRIPTION")
        position = _extract_field(content, "POSITION")
        diagram_type = _extract_field(content, "TYPE")
        labels_raw = _extract_field(content, "LABELS")
        arrows_raw = _extract_field(content, "ARROWS")
        concept = _extract_field(content, "CONCEPT")
        elements_raw = _extract_field(content, "ELEMENTS")
        eq_raw = _extract_field(content, "EQUATIONS_IN_DIAGRAM")

        labels = (
            [lbl.strip() for lbl in labels_raw.split(",") if lbl.strip()]
            if labels_raw
            else []
        )
        arrows = (
            [
                a.strip()
                for a in arrows_raw.splitlines()
                if a.strip() and a.strip().lower() != "none"
            ]
            if arrows_raw
            else []
        )
        elements = (
            [e.strip() for e in elements_raw.splitlines() if e.strip()]
            if elements_raw
            else []
        )
        equations_in = (
            [
                e.strip()
                for e in eq_raw.split(",")
                if e.strip() and e.strip().lower() != "none"
            ]
            if eq_raw
            else []
        )

        # Fallback: if structured fields are empty, use raw block as description
        if not description:
            description = content.strip()

        try:
            idx = int(idx_str)
        except ValueError:
            idx = len(diagrams) + 1

        diagrams.append(
            DiagramInfo(
                diagram_index=idx,
                description=description,
                labels=labels,
                position=position,
                diagram_type=diagram_type,
                arrows=arrows,
                elements=elements,
                concept=concept,
                equations_in_diagram=equations_in,
            )
        )

    # Fallback: section had content but no DIAGRAM [N]: markers
    if not diagrams and section_text.strip().lower() != "none":
        lines = [
            ln.strip()
            for ln in section_text.strip().splitlines()
            if ln.strip() and ln.strip().lower() != "none"
        ]
        if lines:
            diagrams.append(
                DiagramInfo(diagram_index=1, description=" ".join(lines), labels=[])
            )

    return diagrams


def _parse_tables(section_text: str) -> list[TableInfo]:
    """Parse the ### TABLES section into a list of TableInfo objects."""
    if not section_text or section_text.strip().lower() == "none":
        return []

    tables: list[TableInfo] = []

    blocks = re.split(r"(?i)TABLE\s*\[?(\d+)\]?\s*:", section_text)

    for i in range(1, len(blocks), 2):
        idx_str = blocks[i].strip()
        content = blocks[i + 1] if i + 1 < len(blocks) else ""

        position = _extract_field(content, "POSITION")
        title = _extract_field(content, "TITLE")
        headers_raw = _extract_field(content, "HEADERS")
        summary = _extract_field(content, "SUMMARY")

        headers = (
            [h.strip() for h in headers_raw.split(",") if h.strip()]
            if headers_raw
            else []
        )

        # Extract ROW N: lines
        rows: list[list[str]] = []
        row_pattern = re.compile(
            r"ROW\s+\d+\s*:\s*(.*?)(?=ROW\s+\d+\s*:|\n\s*[A-Z][A-Z_]+\s*:|\Z)",
            re.IGNORECASE | re.DOTALL,
        )
        for row_match in row_pattern.finditer(content):
            cells = [
                c.strip() for c in row_match.group(1).strip().split(",") if c.strip()
            ]
            if cells:
                rows.append(cells)

        # Build rich flattened text for embedding
        parts: list[str] = []
        if title and title.lower() not in ("untitled", "none"):
            parts.append(f"Table: {title}.")
        if headers:
            parts.append(f"Columns: {', '.join(headers)}.")
        for j, row in enumerate(rows):
            parts.append(f"Row {j + 1}: {', '.join(row)}.")
        if summary and summary.lower() != "none":
            parts.append(summary)
        flattened = " ".join(parts) if parts else content.strip()

        try:
            idx = int(idx_str)
        except ValueError:
            idx = len(tables) + 1

        tables.append(
            TableInfo(
                table_index=idx,
                title=title,
                position=position,
                headers=headers,
                rows=rows,
                flattened_text=flattened,
                summary=summary,
            )
        )

    # Fallback
    if not tables and section_text.strip().lower() != "none":
        lines = [ln.strip() for ln in section_text.strip().splitlines() if ln.strip()]
        if lines:
            tables.append(
                TableInfo(
                    table_index=1, headers=[], rows=[], flattened_text=" ".join(lines)
                )
            )

    return tables


def _parse_equations(section_text: str) -> list[EquationInfo]:
    """Parse the ### EQUATIONS section into a list of EquationInfo objects."""
    if not section_text or section_text.strip().lower() == "none":
        return []

    equations: list[EquationInfo] = []

    blocks = re.split(r"(?i)EQUATION\s*\[?(\d+)\]?\s*:", section_text)

    for i in range(1, len(blocks), 2):
        idx_str = blocks[i].strip()
        content = blocks[i + 1] if i + 1 < len(blocks) else ""

        expression = _extract_field(content, "EXPRESSION")
        position = _extract_field(content, "POSITION")
        context = _extract_field(content, "CONTEXT")

        if not expression:
            expression = content.strip()

        try:
            idx = int(idx_str)
        except ValueError:
            idx = len(equations) + 1

        if expression and expression.lower() != "none":
            equations.append(
                EquationInfo(
                    equation_index=idx,
                    expression=expression,
                    position=position,
                    context=context,
                )
            )

    # Fallback: plain list of expressions, one per line
    if not equations and section_text.strip().lower() != "none":
        lines = [
            ln.strip()
            for ln in section_text.strip().splitlines()
            if ln.strip() and ln.strip().lower() != "none"
        ]
        for j, line in enumerate(lines):
            equations.append(EquationInfo(equation_index=j + 1, expression=line))

    return equations


# ── Confidence estimator ──────────────────────────────────────────────────────


def _estimate_confidence(
    raw_text: str,
    full_response: str,
    image: Image.Image,
    diagrams: list[DiagramInfo],
    tables: list[TableInfo],
    equations: list[EquationInfo],
) -> float:
    """
    Heuristic confidence score [0.0, 1.0] based on response completeness.
    Higher scores mean more content was successfully extracted.
    """
    if not full_response or len(full_response.strip()) < 20:
        return 0.2

    width, height = image.size
    page_area = width * height

    score = 0.45

    # Response length bonuses
    resp_len = len(full_response)
    if resp_len > 200:
        score += 0.10
    if resp_len > 600:
        score += 0.08
    if resp_len > 1500:
        score += 0.05

    # Structured output detected (all 6 sections present)
    sections_found = sum(
        1
        for s in (
            "### TEXT",
            "### DIAGRAMS",
            "### TABLES",
            "### EQUATIONS",
            "### LAYOUT",
            "### MARGIN NOTES",
        )
        if s.lower() in full_response.lower()
    )
    score += sections_found * 0.02  # up to +0.12

    # Raw text quality
    if raw_text and len(raw_text) > 50:
        score += 0.08
    if raw_text and len(raw_text) > 300:
        score += 0.05

    # Rich structured content detected
    if diagrams:
        score += 0.03
    if tables:
        score += 0.03
    if equations:
        score += 0.02

    # Penalise extremely sparse content for the page size
    chars_per_pixel = len(full_response) / page_area if page_area > 0 else 0
    if chars_per_pixel < 0.000008:
        score -= 0.12

    return round(max(0.0, min(1.0, score)), 3)


# ── Combined-text builder ─────────────────────────────────────────────────────


def _build_combined_text(
    pdf_name: str,
    page_number: int,
    total_pages: int,
    raw_text: str,
    diagrams: list[DiagramInfo],
    tables: list[TableInfo],
    equations: list[EquationInfo],
    layout: str,
    margin_notes: str,
) -> str:
    """
    Assemble the indexed text for one page.

    Design goals:
    • TEXT  – verbatim from the page, no paraphrasing.
    • DIAGRAMS – compact key-value block + pre-built Mermaid so the LLM
      can render without reconstruction. No added prose sentences.
    • TABLES / EQUATIONS – minimal, factual.
    """
    parts: list[str] = [f"[{pdf_name} | Page {page_number}/{total_pages}]"]

    # ── Verbatim text ──────────────────────────────────────────────────────────
    if raw_text and raw_text.strip():
        parts.append(raw_text.strip())

    # ── Margin notes (verbatim) ────────────────────────────────────────────────
    if margin_notes and margin_notes.strip().lower() not in ("none", ""):
        parts.append(f"[Margin] {margin_notes.strip()}")

    # ── Standalone equations ─────────────────────────────────────────────────
    for eq in equations:
        expr = (eq.expression or "").strip()
        ctx = (eq.context or "").strip()
        if expr and expr.lower() != "none":
            line = f"Eq: {expr}"
            if ctx and ctx.lower() != "none":
                line += f"  [{ctx}]"
            parts.append(line)

    # ── Diagrams ───────────────────────────────────────────────────────────────
    for i, d in enumerate(diagrams, 1):
        block: list[str] = [f"---DIAGRAM {i} START---"]

        # Type + concept (one each, compact)
        dtype = (d.diagram_type or "diagram").strip()
        block.append(f"Type: {dtype}")

        if d.concept and d.concept.strip().lower() not in ("none", ""):
            block.append(f"Concept: {d.concept.strip()}")

        # Elements — exact node labels from the page
        if d.elements:
            block.append("Elements:")
            for el in d.elements:
                block.append(f"  {el.strip()}")

        # Labels (free-floating text on the diagram)
        if d.labels:
            clean_labels = [l.strip() for l in d.labels if l.strip().lower() != "none"]
            if clean_labels:
                block.append(f"Labels: {', '.join(clean_labels)}")

        # Equations inside the diagram
        if d.equations_in_diagram:
            eqs = [
                e.strip() for e in d.equations_in_diagram if e.strip().lower() != "none"
            ]
            if eqs:
                block.append(f"Diagram-Equations: {', '.join(eqs)}")

        # Mermaid code block — pre-built from the OCR arrows
        if d.arrows:
            # Pick Mermaid diagram type
            t = dtype.lower()
            if "sequence" in t:
                mtype = "sequenceDiagram"
            elif "class" in t or "hierarchy" in t or "uml" in t:
                mtype = "classDiagram"
            elif "lr" in t or "horizontal" in t:
                mtype = "flowchart LR"
            elif "mind" in t:
                mtype = "mindmap"
            elif "timeline" in t:
                mtype = "timeline"
            else:
                mtype = "flowchart TD"

            def _to_node_id(label: str) -> str:
                """Convert any label string to a valid Mermaid node ID."""
                clean = label.strip().strip("\"'")
                safe = re.sub(r"[^A-Za-z0-9]+", "_", clean)
                safe = re.sub(r"_+", "_", safe).strip("_")
                return safe or "Node"

            def _node(label: str) -> str:
                """Return a full  NodeID["Label"]  token, or just NodeID if label==id."""
                clean = label.strip().strip("\"'").strip()
                if not clean:
                    return ""
                node_id = _to_node_id(clean)
                # Only add a visible label when it differs from the id
                if node_id != clean:
                    escaped = clean.replace('"', "'")
                    return f'{node_id}["{escaped}"]'
                return node_id

            mermaid_lines = ["```mermaid", mtype]
            for arrow in d.arrows:
                raw = arrow.strip()
                if not raw:
                    continue

                # Handle legacy "FROM: X → TO: Y — LABEL: Z" format
                if "FROM:" in raw.upper():
                    m = re.search(
                        r"FROM\s*:\s*(.+?)\s*(?:→|->)\s*TO\s*:\s*(.+?)(?:\s*[—\-]+\s*LABEL\s*:\s*(.+))?$",
                        raw,
                        re.IGNORECASE,
                    )
                    if m:
                        src_node = _node(m.group(1).strip())
                        dst_node = _node(m.group(2).strip())
                        lbl = (m.group(3) or "").strip().strip("\"'")
                        if not src_node or not dst_node:
                            continue
                        if lbl and lbl.lower() not in (
                            "none",
                            "unlabelled",
                            "unlabeled",
                            "",
                        ):
                            mermaid_lines.append(
                                f"    {src_node} -- {lbl} --> {dst_node}"
                            )
                        else:
                            mermaid_lines.append(f"    {src_node} --> {dst_node}")
                    else:
                        mermaid_lines.append(f"    {raw}")
                    continue

                # Handle natural-language arrow: "X leads to Y (labelled L)"
                nl_m = re.match(
                    r"^(.+?)\s+leads\s+to\s+(.+?)(?:\s+\(labelled?\s+[\"']?([^\"')]+)[\"']?\))?$",
                    raw,
                    re.IGNORECASE,
                )
                if nl_m:
                    src_node = _node(nl_m.group(1).strip())
                    dst_node = _node(nl_m.group(2).strip())
                    lbl = (nl_m.group(3) or "").strip().strip("\"'")
                    if not src_node or not dst_node:
                        continue
                    if lbl and lbl.lower() not in (
                        "none",
                        "unlabelled",
                        "unlabeled",
                        "",
                    ):
                        mermaid_lines.append(f"    {src_node} -- {lbl} --> {dst_node}")
                    else:
                        mermaid_lines.append(f"    {src_node} --> {dst_node}")
                    continue

                # Handle Mermaid-style arrows: A --> B  or  A -- label --> B
                # This also catches quoted variants: "A" --> "B"
                mermaid_arrow_m = re.match(
                    r"^(.*?)\s*--\s*([^->][^>]*)?\s*-->\s*(.+)$", raw
                ) or re.match(r"^(.*?)\s*-->\s*(.+)$", raw)
                if mermaid_arrow_m:
                    groups = mermaid_arrow_m.groups()
                    if len(groups) == 3:
                        raw_src, lbl, raw_dst = groups
                    else:
                        raw_src, raw_dst = groups
                        lbl = ""
                    src_node = _node(raw_src.strip())
                    dst_node = _node(raw_dst.strip())
                    lbl = (lbl or "").strip().strip("\"'")
                    if not src_node or not dst_node:
                        continue
                    if lbl and lbl.lower() not in (
                        "none",
                        "unlabelled",
                        "unlabeled",
                        "",
                    ):
                        mermaid_lines.append(f"    {src_node} -- {lbl} --> {dst_node}")
                    else:
                        mermaid_lines.append(f"    {src_node} --> {dst_node}")
                    continue

                # Fallback — emit as-is (already valid syntax)
                mermaid_lines.append(f"    {raw}")

            mermaid_lines.append("```")
            block.append("\n".join(mermaid_lines))

            # Compact flow line for semantic search (no prose sentences)
            flow = []
            for arrow in d.arrows:
                raw = arrow.strip()
                m = re.match(r"(.+?)\s*(?:--\s*(.+?)\s*)?-->\s*(.+)", raw)
                if m:
                    src = m.group(1).strip()
                    lbl = (m.group(2) or "").strip()
                    dst = m.group(3).strip()
                    flow.append(f"{src}→{dst}" + (f"[{lbl}]" if lbl else ""))
                elif raw:
                    flow.append(raw)
            if flow:
                block.append("Flow: " + " | ".join(flow))

        block.append(f"---DIAGRAM {i} END---")
        parts.append("\n".join(block))

    # ── Tables ────────────────────────────────────────────────────────────────
    for i, t in enumerate(tables, 1):
        block = [f"---TABLE {i} START---"]
        if t.title and t.title.strip().lower() not in ("none", "untitled", ""):
            block.append(f"Title: {t.title.strip()}")
        if t.summary and t.summary.strip().lower() != "none":
            block.append(f"Summary: {t.summary.strip()}")
        if t.flattened_text and t.flattened_text.strip():
            block.append(t.flattened_text.strip())
        block.append(f"---TABLE {i} END---")
        parts.append("\n".join(block))

    return "\n\n".join(parts)


# ── Core OCR function ─────────────────────────────────────────────────────────


def _ocr_single_page(
    client: OpenAI,
    image: Image.Image,
    pdf_name: str,
    page_number: int,
    total_pages: int,
) -> tuple[PageData, bool]:
    """
    Send one page image for OCR and return (PageData, primary_rate_limited).

    primary_rate_limited is True when the primary provider returned 429,
    so the caller can switch all subsequent pages to the fallback.
    """

    data_url = _image_to_base64_data_url(image, quality=90)
    prompt = _build_ocr_prompt(pdf_name, page_number, total_pages)

    last_error: Optional[Exception] = None
    primary_rate_limited = False

    for attempt in range(1, MAX_RETRIES + 1):
        try:
            try:
                response = client.chat.completions.create(
                    model=OCR_MODEL,
                    messages=[
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": prompt},
                                {"type": "image_url", "image_url": {"url": data_url}},
                            ],
                        }
                    ],
                    max_tokens=8192,
                    temperature=0.1,
                )
            except Exception as e:
                is_rate_limited = "429" in str(e) or "403" in str(e)
                if is_rate_limited:
                    primary_rate_limited = True
                logger.warning(
                    f"Primary OCR failed on page {page_number}: {e}. Trying fallback Vercel AI Gateway."
                )
                fallback_client = _get_fallback_client()
                response = fallback_client.chat.completions.create(
                    model=FALLBACK_OCR_MODEL,
                    messages=[
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": prompt},
                                {"type": "image_url", "image_url": {"url": data_url}},
                            ],
                        }
                    ],
                    max_tokens=8192,
                    temperature=0.1,
                )

            content = response.choices[0].message.content or ""

            # ── Extract every section ─────────────────────────────────────────
            raw_text_section = _extract_section(content, "TEXT")
            diagrams_section = _extract_section(content, "DIAGRAMS")
            tables_section = _extract_section(content, "TABLES")
            equations_section = _extract_section(content, "EQUATIONS")
            layout_section = _extract_section(content, "LAYOUT")
            margin_section = _extract_section(content, "MARGIN NOTES")

            # Graceful fallback: if no sections found treat entire response as text
            if not any(
                [
                    raw_text_section,
                    diagrams_section,
                    tables_section,
                    equations_section,
                    layout_section,
                ]
            ):
                raw_text_section = content

            # ── Parse structured elements ─────────────────────────────────────
            diagrams = _parse_diagrams(diagrams_section)
            tables = _parse_tables(tables_section)
            equations = _parse_equations(equations_section)

            # ── Build combined text for chunking/embedding ────────────────────
            combined_text = _build_combined_text(
                pdf_name=pdf_name,
                page_number=page_number,
                total_pages=total_pages,
                raw_text=raw_text_section,
                diagrams=diagrams,
                tables=tables,
                equations=equations,
                layout=layout_section,
                margin_notes=margin_section,
            )

            confidence = _estimate_confidence(
                raw_text=raw_text_section,
                full_response=content,
                image=image,
                diagrams=diagrams,
                tables=tables,
                equations=equations,
            )

            return (
                PageData(
                    pdf_name=pdf_name,
                    page_number=page_number,
                    total_pages=total_pages,
                    raw_text=raw_text_section,
                    diagrams=diagrams,
                    tables=tables,
                    equations=equations,
                    layout_description=layout_section,
                    combined_text=combined_text,
                    ocr_confidence=confidence,
                    is_low_confidence=confidence < 0.70,
                ),
                primary_rate_limited,
            )

        except Exception as exc:
            last_error = exc
            print(
                f"[OCR] Attempt {attempt}/{MAX_RETRIES} failed for "
                f"{pdf_name} page {page_number}: {exc}"
            )
            if attempt < MAX_RETRIES:
                time.sleep(RETRY_DELAY * attempt)

    # ── All retries exhausted ─────────────────────────────────────────────────
    error_msg = f"[OCR ERROR on page {page_number}: {last_error}]"
    print(
        f"[OCR] All retries exhausted for {pdf_name} page {page_number}. "
        "Recording error placeholder."
    )
    return (
        PageData(
            pdf_name=pdf_name,
            page_number=page_number,
            total_pages=total_pages,
            raw_text="",
            diagrams=[],
            tables=[],
            equations=[],
            layout_description="",
            combined_text=f"[Page {page_number} of {total_pages} — {pdf_name}]\n\n{error_msg}",
            ocr_confidence=0.0,
            is_low_confidence=True,
        ),
        primary_rate_limited,
    )


# ── PDF → images ──────────────────────────────────────────────────────────────


def convert_pdf_to_images(pdf_path: str | Path) -> list[Image.Image]:
    """Convert every page of a PDF to a PIL Image at the configured DPI."""
    return convert_from_path(str(pdf_path), dpi=PDF_DPI)


# ── Public high-level entry point ─────────────────────────────────────────────


def ocr_pdf(
    pdf_path: str | Path,
    pdf_name: str,
    on_page_start: Optional[Callable[[int, int], None]] = None,
    on_page_done: Optional[Callable[[int, int], None]] = None,
) -> list[PageData]:
    """
    Run full OCR on every page of a PDF.

    Once the primary provider (OpenRouter) returns a 429 for any page,
    all subsequent pages are sent directly to the Vercel AI Gateway fallback — no
    wasted retry against the rate-limited provider.

    Parameters
    ----------
    pdf_path      : Path to the PDF file on disk.
    pdf_name      : Human-readable name used in metadata and citations.
    on_page_start : Optional callback(page_number, total_pages) before each page.
    on_page_done  : Optional callback(page_number, total_pages) after each page.

    Returns
    -------
    List of PageData objects (one per page), in page order.
    """
    pdf_path = Path(pdf_path)
    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    primary_client = _get_ocr_client()
    fallback_client = _get_fallback_client()
    images = convert_pdf_to_images(pdf_path)
    total_pages = len(images)
    pages: list[PageData] = []

    # Once True, skip the primary provider for all remaining pages
    use_fallback_only = False

    for idx, image in enumerate(images):
        page_number = idx + 1

        if on_page_start:
            on_page_start(page_number, total_pages)

        # If primary was already rate-limited, send directly to fallback
        active_client = fallback_client if use_fallback_only else primary_client

        page_data, was_rate_limited = _ocr_single_page(
            active_client, image, pdf_name, page_number, total_pages
        )

        if was_rate_limited and not use_fallback_only:
            use_fallback_only = True
            logger.info(
                f"[OCR] Primary provider rate-limited on page {page_number}. "
                "Switching all remaining pages to Vercel AI Gateway."
            )

        pages.append(page_data)

        if on_page_done:
            on_page_done(page_number, total_pages)

    return pages
