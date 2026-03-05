from typing import Optional

from pydantic import BaseModel, Field

# ── Structured OCR elements ───────────────────────────────────────────────────


class DiagramInfo(BaseModel):
    diagram_index: int
    description: str
    labels: list[str] = Field(default_factory=list)
    position: str = ""
    diagram_type: str = ""
    arrows: list[str] = Field(default_factory=list)
    elements: list[str] = Field(default_factory=list)
    concept: str = ""
    equations_in_diagram: list[str] = Field(default_factory=list)


class TableInfo(BaseModel):
    table_index: int
    title: str = ""
    position: str = ""
    headers: list[str] = Field(default_factory=list)
    rows: list[list[str]] = Field(default_factory=list)
    flattened_text: str = ""
    summary: str = ""


class EquationInfo(BaseModel):
    equation_index: int
    expression: str
    position: str = ""
    context: str = ""


# ── Page-level data (produced by OCR service) ─────────────────────────────────


class PageData(BaseModel):
    pdf_name: str
    page_number: int
    total_pages: int

    # Raw and combined text
    raw_text: str = ""
    combined_text: str = ""

    # Structured elements
    diagrams: list[DiagramInfo] = Field(default_factory=list)
    tables: list[TableInfo] = Field(default_factory=list)
    equations: list[EquationInfo] = Field(default_factory=list)

    # Page-level prose metadata
    layout_description: str = ""
    margin_notes: str = ""

    # Quality
    ocr_confidence: float = 1.0
    is_low_confidence: bool = False


# ── Chunk-level data (produced by chunking service) ───────────────────────────


class ChunkData(BaseModel):
    chunk_id: str
    pdf_name: str
    page_number: int
    chunk_index: int
    chunk_text: str

    # ── Boolean presence flags (fast filtering) ──────────────────────────────
    has_diagram: bool = False
    has_table: bool = False
    has_equation: bool = False

    # ── Counts from the page this chunk belongs to ────────────────────────────
    diagram_count: int = 0
    table_count: int = 0
    equation_count: int = 0

    # ── Full diagram detail lists (one entry per diagram on the page) ─────────
    # Types   e.g. ["flowchart", "mind-map"]
    diagram_types: list[str] = Field(default_factory=list)
    # One-line descriptions of each diagram
    diagram_descriptions: list[str] = Field(default_factory=list)
    # All text labels appearing inside any diagram on the page
    diagram_labels: list[str] = Field(default_factory=list)
    # One-sentence concept / teaching point per diagram
    diagram_concepts: list[str] = Field(default_factory=list)
    # Every shape / node element across all diagrams on the page
    diagram_elements: list[str] = Field(default_factory=list)
    # Every directed arrow / connection across all diagrams on the page
    diagram_arrows: list[str] = Field(default_factory=list)
    # Equations embedded inside diagrams (not standalone)
    diagram_equations: list[str] = Field(default_factory=list)

    # ── Page-level prose context ──────────────────────────────────────────────
    layout_description: str = ""
    margin_notes: str = ""

    # ── Quality ───────────────────────────────────────────────────────────────
    ocr_confidence: float = 1.0
    is_low_confidence: bool = False
    source_label: str = ""


# ── Retrieved chunk (returned by vector store after a similarity query) ────────


class RetrievedChunk(BaseModel):
    chunk_id: str
    pdf_name: str
    page_number: int
    chunk_index: int
    chunk_text: str

    # Boolean presence flags
    has_diagram: bool = False
    has_table: bool = False
    has_equation: bool = False

    # Counts
    diagram_count: int = 0
    table_count: int = 0
    equation_count: int = 0

    # Diagram details
    diagram_types: list[str] = Field(default_factory=list)
    diagram_descriptions: list[str] = Field(default_factory=list)
    diagram_labels: list[str] = Field(default_factory=list)
    diagram_concepts: list[str] = Field(default_factory=list)
    diagram_elements: list[str] = Field(default_factory=list)
    diagram_arrows: list[str] = Field(default_factory=list)
    diagram_equations: list[str] = Field(default_factory=list)

    # Page-level prose context
    layout_description: str = ""
    margin_notes: str = ""

    # Quality
    ocr_confidence: float = 1.0
    is_low_confidence: bool = False
    source_label: str = ""

    # Similarity
    similarity_score: float = 0.0


# ── Source reference (returned to the client in AnswerResponse) ───────────────


class SourceReference(BaseModel):
    pdf_name: str
    page_number: int
    source_label: str
    similarity_score: float

    # Boolean presence flags
    has_diagram: bool = False
    has_table: bool = False
    has_equation: bool = False

    # Counts
    diagram_count: int = 0
    table_count: int = 0
    equation_count: int = 0

    # Diagram details surfaced to the frontend / LLM
    diagram_types: list[str] = Field(default_factory=list)
    diagram_descriptions: list[str] = Field(default_factory=list)
    diagram_concepts: list[str] = Field(default_factory=list)
    diagram_labels: list[str] = Field(default_factory=list)
    diagram_elements: list[str] = Field(default_factory=list)
    diagram_arrows: list[str] = Field(default_factory=list)
    diagram_equations: list[str] = Field(default_factory=list)

    # Page-level prose context
    layout_description: str = ""
    margin_notes: str = ""

    # Quality
    is_low_confidence: bool = False


# ── Tool Call tracking ─────────────────────────────────────────────────────────


class ToolCallStep(BaseModel):
    tool_name: str
    query: str = ""
    results_count: int = 0
    duration_ms: int = 0
    status: str = "completed"  # "searching" | "completed" | "failed"


# ── Answer / Query models ─────────────────────────────────────────────────────


class AnswerResponse(BaseModel):
    answer: str
    sources: list[SourceReference] = Field(default_factory=list)
    has_answer: bool = True
    confidence: float = 0.0
    tool_calls: list[ToolCallStep] = Field(default_factory=list)
    thinking: str = ""


class QueryRequest(BaseModel):
    question: str
    conversation_history: list[dict[str, str]] = Field(default_factory=list)
    pdf_filter: Optional[str] = None
    chat_id: Optional[str] = None


# ── Chat history models ───────────────────────────────────────────────────────


class ChatMessageModel(BaseModel):
    id: str
    role: str
    content: str
    sources: list[SourceReference] = Field(default_factory=list)
    has_answer: bool = True
    confidence: float = 0.0
    tool_calls: list[ToolCallStep] = Field(default_factory=list)
    thinking: str = ""
    timestamp: str


class ChatSession(BaseModel):
    id: str
    title: str
    created_at: str = ""
    updated_at: str
    messages: list[ChatMessageModel] = Field(default_factory=list)


class ChatSessionSummary(BaseModel):
    id: str
    title: str
    created_at: str = ""
    updated_at: str


class CreateChatRequest(BaseModel):
    title: str


# ── PDF / Ingestion status models ─────────────────────────────────────────────


class PDFInfo(BaseModel):
    pdf_name: str
    total_chunks: int = 0
    pages_processed: int = 0
    upload_timestamp: str = ""
    has_low_confidence_pages: bool = False


class IngestionStatus(BaseModel):
    pdf_name: str
    status: str = "processing"  # "processing" | "completed" | "failed"
    total_pages: int = 0
    pages_processed: int = 0
    current_step: str = ""
    error_message: Optional[str] = None
    warnings: list[str] = Field(default_factory=list)
