import axios from "axios";
import type {
  AnswerResponse,
  QueryRequest,
  PDFInfo,
  IngestionStatus,
  ChunkData,
} from "../types";

const apiClient = axios.create({
  baseURL: "http://localhost:8000",
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 120000,
});

// ── Health ───────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await apiClient.get<{ status: string }>("/health");
    return res.data.status === "ok";
  } catch {
    return false;
  }
}

// ── Ingestion ────────────────────────────────────────────────────────────────

export async function uploadPDF(file: File): Promise<IngestionStatus> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await apiClient.post<IngestionStatus>(
    "/ingest/upload",
    formData,
    {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 300000,
    },
  );
  return res.data;
}

export async function getIngestionStatus(
  pdfName: string,
): Promise<IngestionStatus> {
  const res = await apiClient.get<IngestionStatus>(
    `/ingest/status/${encodeURIComponent(pdfName)}`,
  );
  return res.data;
}

// ── Documents ────────────────────────────────────────────────────────────────

export async function listDocuments(): Promise<PDFInfo[]> {
  const res = await apiClient.get<PDFInfo[]>("/documents");
  return res.data;
}

export async function deleteDocument(
  pdfName: string,
): Promise<{ message: string; chunks_removed: number }> {
  const res = await apiClient.delete<{
    message: string;
    chunks_removed: number;
  }>(`/documents/${encodeURIComponent(pdfName)}`);
  return res.data;
}

// ── Document chunks (Explorer) ───────────────────────────────────────────────

export async function getDocumentChunks(pdfName: string): Promise<ChunkData[]> {
  const res = await apiClient.get<ChunkData[]>(
    `/documents/${encodeURIComponent(pdfName)}/chunks`,
  );
  return res.data;
}

// ── Chat History ─────────────────────────────────────────────────────────────

export async function getChats(): Promise<import("../types").ChatSessionSummary[]> {
  const res = await apiClient.get<import("../types").ChatSessionSummary[]>("/chats");
  return res.data;
}

export async function getChatHistory(chatId: string): Promise<import("../types").ChatSession> {
  const res = await apiClient.get<import("../types").ChatSession>(`/chats/${encodeURIComponent(chatId)}`);
  return res.data;
}

export async function createChat(request?: import("../types").CreateChatRequest): Promise<import("../types").ChatSession> {
  const res = await apiClient.post<import("../types").ChatSession>("/chats", request || {});
  return res.data;
}

export async function deleteChat(chatId: string): Promise<{ message: string }> {
  const res = await apiClient.delete<{ message: string }>(`/chats/${encodeURIComponent(chatId)}`);
  return res.data;
}

// ── Query ────────────────────────────────────────────────────────────────────

export async function askQuestion(
  request: QueryRequest,
): Promise<AnswerResponse> {
  const res = await apiClient.post<AnswerResponse>("/query/ask", request);
  return res.data;
}

export async function streamQuestion(
  request: QueryRequest,
  onEvent: (event: any) => void
): Promise<void> {
  const response = await fetch("http://localhost:8000/query/stream_ask", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "text/event-stream"
    },
    body: JSON.stringify(request)
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("No reader");

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    // Events are separated by blank lines (\n\n or \r\n\r\n)
    const eventBlocks = buffer.split(/\r?\n\r?\n/);
    buffer = eventBlocks.pop() ?? "";

    for (const block of eventBlocks) {
      const trimmed = block.trim();
      if (!trimmed || trimmed === "data: [DONE]") {
        if (trimmed === "data: [DONE]") return;
        continue;
      }
      // Each block may have multiple lines; find all data: lines
      for (const line of trimmed.split(/\r?\n/)) {
        const stripped = line.trimStart();
        if (stripped.startsWith("data: ")) {
          const raw = stripped.substring(6).trim();
          if (raw === "[DONE]") return;
          try {
            const data = JSON.parse(raw);
            console.log("[SSE]", data.type, data);
            onEvent(data);
          } catch (e) {
            console.error("[SSE parse error]", stripped, e);
          }
        }
      }
    }
  }
}

export default apiClient;
