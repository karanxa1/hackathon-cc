// ── TypeScript interfaces mirroring the backend Pydantic models exactly ─────

export interface DiagramInfo {
  diagram_index: number;
  description: string;
  labels: string[];
  position: string;
  diagram_type: string;
  arrows: string[];
  elements: string[];
  concept: string;
  equations_in_diagram: string[];
}

export interface TableInfo {
  table_index: number;
  title: string;
  position: string;
  headers: string[];
  rows: string[][];
  flattened_text: string;
  summary: string;
}

export interface EquationInfo {
  equation_index: number;
  expression: string;
  position: string;
  context: string;
}

export interface PageData {
  pdf_name: string;
  page_number: number;
  total_pages: number;
  raw_text: string;
  diagrams: DiagramInfo[];
  tables: TableInfo[];
  equations: EquationInfo[];
  layout_description: string;
  margin_notes: string;
  combined_text: string;
  ocr_confidence: number;
  is_low_confidence: boolean;
}

export interface ChunkData {
  chunk_id: string;
  pdf_name: string;
  page_number: number;
  chunk_index: number;
  chunk_text: string;

  // Boolean presence flags
  has_diagram: boolean;
  has_table: boolean;
  has_equation: boolean;

  // Counts from the page this chunk belongs to
  diagram_count: number;
  table_count: number;
  equation_count: number;

  // Full diagram detail lists (one entry per diagram on the page)
  diagram_types: string[];
  diagram_descriptions: string[];
  diagram_labels: string[];
  diagram_concepts: string[];
  diagram_elements: string[];
  diagram_arrows: string[];
  diagram_equations: string[];

  // Page-level prose context
  layout_description: string;
  margin_notes: string;

  // Quality
  ocr_confidence: number;
  is_low_confidence: boolean;
  source_label: string;
}

export interface RetrievedChunk extends ChunkData {
  similarity_score: number;
}

export interface SourceReference {
  pdf_name: string;
  page_number: number;
  source_label: string;
  similarity_score: number;

  // Boolean presence flags
  has_diagram: boolean;
  has_table: boolean;
  has_equation: boolean;

  // Counts
  diagram_count: number;
  table_count: number;
  equation_count: number;

  // Diagram details
  diagram_types: string[];
  diagram_descriptions: string[];
  diagram_concepts: string[];
  diagram_labels: string[];
  diagram_elements: string[];
  diagram_arrows: string[];
  diagram_equations: string[];

  // Page-level prose context
  layout_description: string;
  margin_notes: string;

  // Quality
  is_low_confidence: boolean;
}

export interface ToolCallStep {
  tool_name: string;
  query: string;
  results_count: number;
  duration_ms: number;
  status: string;
}

export interface AnswerResponse {
  answer: string;
  sources: SourceReference[];
  has_answer: boolean;
  confidence: number;
  tool_calls: ToolCallStep[];
  thinking?: string;
}

export interface QueryRequest {
  question: string;
  conversation_history: ConversationMessage[];
  pdf_filter?: string | null;
  chat_id?: string | null;
}

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface PDFInfo {
  pdf_name: string;
  total_chunks: number;
  pages_processed: number;
  upload_timestamp: string;
  has_low_confidence_pages: boolean;
}

export interface IngestionStatus {
  pdf_name: string;
  status: "processing" | "completed" | "failed";
  total_pages: number;
  pages_processed: number;
  current_step: string;
  error_message: string | null;
  warnings: string[];
}

// ── Chat UI models ──────────────────────────────────────────────────────────

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SourceReference[];
  has_answer?: boolean;
  confidence?: number;
  tool_calls?: ToolCallStep[];
  thinking?: string;
  timestamp: Date | string; // Allow string from API
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
}

export interface CreateChatRequest {
  title: string;
}

// ── Explorer models ─────────────────────────────────────────────────────────

export interface PageGroup {
  page_number: number;
  chunks: ChunkData[];

  // Boolean presence flags (derived from chunks)
  has_diagram: boolean;
  has_table: boolean;
  has_equation: boolean;
  has_low_confidence: boolean;

  // Counts (max across chunks for this page — all chunks share the same page-level value)
  diagram_count: number;
  table_count: number;
  equation_count: number;

  // Aggregated diagram details for the whole page
  diagram_types: string[];
  diagram_descriptions: string[];
  diagram_labels: string[];
  diagram_concepts: string[];
  diagram_elements: string[];
  diagram_arrows: string[];
  diagram_equations: string[];

  // Page-level prose context
  layout_description: string;
  margin_notes: string;

  // Quality
  avg_confidence: number;
  chunk_count: number;

  // Full page text — all chunk_text values joined in order
  full_text: string;
}

export interface DocumentExplorer {
  pdf_name: string;
  total_chunks: number;
  pages: PageGroup[];
  stats: {
    total_pages: number;
    pages_with_diagrams: number;
    pages_with_tables: number;
    pages_with_equations: number;
    low_confidence_pages: number;
    avg_confidence: number;
  };
}
