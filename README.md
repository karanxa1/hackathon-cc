# NexusAI — Handwritten Notes Q&A

A local-first Retrieval Augmented Generation (RAG) system that reads handwritten PDF notes, extracts everything on every page — text, diagrams, tables, equations, and margin notes — stores it all locally, and lets you chat with your notes through a modern streaming interface.

Answers come **strictly from your notes**, never from model memory. Every answer cites the exact PDF and page number it came from.

---

## System Architecture

```mermaid
flowchart TD
    User(["👤 User"])

    subgraph Frontend["Frontend — React + Vite + TypeScript"]
        UI["Chat UI\n(ChatPage.tsx)"]
        Sidebar_comp["Sidebar\n(nav + chat history)"]
        Docs["Documents Page\n(upload + library)"]
        Explorer["Explorer Page\n(chunk inspector)"]
        Mermaid_comp["MermaidDiagram\n(renderer + sanitiser)"]
        Export["exportChatToPdf\n(jsPDF + html2canvas)"]
        SSE["SSE Client\n(client.ts)"]
    end

    subgraph Backend["Backend — FastAPI + Uvicorn"]
        Ingest["Ingest Router\n/ingest/upload\n/ingest/status"]
        Query["Query Router\n/query/ask\n/query/stream_ask"]
        DocRouter["Documents Router\n/documents"]
        ChatRouter["Chats Router\n/chats"]

        subgraph Services["Services"]
            OCR["OCR Service\n(ocr_service.py)"]
            Chunk["Chunking Service\n(chunking_service.py)"]
            Embed["Embedding Service\n(embedding_service.py)"]
            VStore["Vector Store\n(vector_store.py)"]
            Retrieval["Retrieval Tool\n(retrieval_tool.py)"]
            LLM_svc["LLM Service\n(llm_service.py)"]
            ChatHist["Chat History\n(chat_history_service.py)"]
        end
    end

    subgraph External["External Services"]
        OpenRouter["☁️ OpenRouter\ngpt-5.3-chat\n(OCR — primary)"]
        Vercel["☁️ Vercel AI Gateway\ngpt-5.3-codex\n(OCR — fallback)"]
    end

    subgraph Local["Local Services"]
        Ollama["🦙 Ollama\nqwen3-embedding:4b\n(embeddings)"]
        LMStudio["🧠 LM Studio\nany OpenAI-compatible\n(LLM)"]
        Chroma["🗄️ ChromaDB\n(vector store)"]
        ChatFiles["📁 JSON Files\n(chat history)"]
    end

    User -- "HTTP / SSE" --> Frontend
    Frontend -- "REST / SSE" --> Backend

    Ingest --> OCR
    Ingest --> Chunk
    Ingest --> Embed
    Ingest --> VStore

    Query --> LLM_svc
    LLM_svc --> Retrieval
    Retrieval --> Embed
    Retrieval --> VStore

    ChatRouter --> ChatHist

    OCR -- "primary" --> OpenRouter
    OCR -- "fallback" --> Vercel
    Embed --> Ollama
    VStore --> Chroma
    LLM_svc --> LMStudio
    ChatHist --> ChatFiles
```

---

## Features

- **Deep OCR** — Each page is sent to `gpt-5.3-chat` (via OpenRouter) with a structured 5-priority prompt that extracts verbatim text, diagrams with nodes/arrows, tables, equations, and margin notes
- **Mermaid diagram rendering** — Diagrams are reconstructed from OCR data into valid Mermaid flowcharts and rendered interactively in the chat. Ask to *draw* any diagram from your notes and it will be rendered
- **Streaming responses** — Answers stream token-by-token via SSE; tool calls and source badges appear in real time
- **Draw intent detection** — Queries containing "draw", "diagram", "flowchart", "show", "render", etc. are automatically routed to a diagram-focused search and the LLM is instructed to produce a Mermaid block
- **Thinking block support** — Models that emit `<think>` reasoning (Qwen3 family) have their thinking extracted and shown in a collapsible panel
- **Multi-chat history** — Every conversation is persisted to disk as JSON and shown in the sidebar; chats survive backend restarts
- **PDF export** — Export the full chat to a PDF including rendered diagrams, tables, code blocks, and source badges
- **Explorer** — Inspect every chunk stored in ChromaDB per page, with diagram metadata, OCR confidence, and full extracted text
- **Dark / light mode** — Full theme support with an AMOLED-black dark mode

---

## Ingestion Pipeline

```mermaid
flowchart TD
    A["📄 PDF Upload\nPOST /ingest/upload"] --> B["Save to\nbackend/uploads/"]
    B --> C["Convert to page images\npdf2image @ 200 DPI"]
    C --> D{"Pages"}

    D -- "Page 1" --> W1["Worker 1\n_ocr_single_page()"]
    D -- "Page 2" --> W2["Worker 2\n_ocr_single_page()"]
    D -- "Page N" --> W3["Worker 3 (max)\n_ocr_single_page()"]

    subgraph OCR["OCR per page — gpt-5.3-chat via OpenRouter"]
        W1 & W2 & W3 --> P1["Priority 1 — Raw Text\n(verbatim, headings, lists)"]
        P1 --> P2["Priority 2 — Diagrams\n(type, direction, elements, arrows)"]
        P2 --> P3["Priority 3 — Tables\n(headers, rows, summary)"]
        P3 --> P4["Priority 4 — Equations\n(expression, context)"]
        P4 --> P5["Priority 5 — Margin Notes\n(position, text)"]
    end

    P5 --> CB["_build_combined_text()\nAssemble structured page text\n+ pre-built Mermaid blocks"]
    CB --> PageData["PageData objects\n(one per page)"]

    PageData --> CS["chunk_pages()\nRecursiveCharacterTextSplitter\n2000 chars · 200 overlap"]

    CS --> Stitch["Boundary-stitch chunks\n(last 1000 chars page N +\nfirst 1000 chars page N+1)"]
    CS --> NormalChunks["Regular chunks\n(never cross page boundaries)"]

    Stitch & NormalChunks --> ChunkData["ChunkData objects\n(chunk_text + full metadata)"]

    ChunkData --> EmbedBatch["embed_batch()\nOllama qwen3-embedding:4b\n(sequential with retry)"]
    EmbedBatch --> ChromaAdd["vector_store.add_chunks()\nChromaDB PersistentClient"]
    ChromaAdd --> Done(["✅ Ingestion complete\nStatus → completed"])
```

---

## Query & Answer Pipeline

```mermaid
flowchart TD
    Q["💬 User question\nPOST /query/stream_ask"] --> DI{"Draw intent?\ndraw / diagram /\nflowchart / show…"}

    DI -- "Yes" --> DQ["Build diagram search query\n'diagram flowchart elements\narrows nodes {topic}'"]
    DI -- "No" --> RW["_rewrite_query()\nLLM rewrites to\nsemantic search query\n(5–10 words)"]

    DQ & RW --> EQ["embed_text()\nOllama qwen3-embedding:4b"]
    EQ --> VS["vector_store.query()\nChromaDB cosine similarity\ntop-5 · min score 0.30"]

    VS --> Fmt["_format_chunk()\nNumber + source label +\nrelevance + content +\ndiagram metadata block"]
    Fmt --> CTX["CONTEXT string\n(all retrieved chunks)"]

    CTX --> PM["Build messages[]\nSYSTEM_PROMPT +\nconversation history +\nuser message"]

    DI -- "Yes" --> INJ["Inject hard DRAW\ninstruction into\nuser message"]
    INJ --> PM

    PM --> Stream["LLM stream\nLM Studio / Ollama\nmax_tokens: 8192\ntemperature: 0"]

    Stream --> TK{"Token type"}
    TK -- "reasoning" --> Think["Buffer <think> block\n→ collapsible UI panel"]
    TK -- "text chunk" --> MermBuf{"Inside\nmermaid fence?"}

    MermBuf -- "Yes" --> BufFence["Buffer full fence\nwait for closing ```"]
    BufFence --> Sanitise["_sanitize_mermaid_blocks()\ndowngrade broken fences\nto plain code"]
    Sanitise --> YieldChunk["yield SSE chunk event"]

    MermBuf -- "No" --> YieldChunk

    YieldChunk --> FE["Frontend\nassistantMessage.content"]
    FE --> MD["ReactMarkdown\n+ custom code renderer"]
    MD --> Mermaid_r["MermaidDiagram\nsanitizeMermaid() →\nmermaid.render() → SVG"]

    Stream --> Done2(["✅ yield SSE [DONE]\nSave to chat history"])
```

---

## Mermaid Rendering Pipeline

```mermaid
flowchart LR
    LLM_out["LLM output\n(raw text stream)"] --> Detect{"Contains\n```mermaid?"}

    Detect -- "No" --> ReactMD["ReactMarkdown renders\nas normal markdown"]
    Detect -- "Yes" --> BackendSan["Backend sanitiser\n_sanitize_mermaid_blocks()\n• valid header check\n• bad pattern downgrade\n• broken → ```text"]

    BackendSan --> FrontendCode["ChatBubble\ncode component"]

    FrontendCode --> LangCheck{"language\n= mermaid?"}
    LangCheck -- "Yes" --> MermComp["MermaidDiagram component"]
    LangCheck -- "No / lost tag" --> KeyCheck{"Starts with\nflowchart / graph /\nsequenceDiagram…?"}
    KeyCheck -- "Yes" --> MermComp
    KeyCheck -- "No" --> CodeBlock["Render as\ncode block"]

    MermComp --> FrontSan["sanitizeMermaid()\n10 fix rules:\n• quoted node IDs\n• spaces in IDs\n• parens in IDs\n• quoted arrow labels\n• bracket-in-paren\n• dangling arrows\n• pipe labels\n• hyphens in IDs\n• empty source\n• inline labels"]

    FrontSan --> MermRender["mermaid.render()\n(offscreen 800px div)"]
    MermRender -- "success" --> SVG["✅ Render SVG\nin chat bubble"]
    MermRender -- "error" --> Fallback["Show cleaned code\nin pre block\n(user-readable)"]
```

---

## Frontend Component Tree

```mermaid
flowchart TD
    Root["main.tsx\nReactDOM.createRoot"] --> AppComp["App.tsx\nRouter + layout"]

    AppComp --> SidebarComp["Sidebar.tsx"]
    AppComp --> Routes["React Router Routes"]

    SidebarComp --> NewChat["New Chat button"]
    SidebarComp --> NavLinks["Nav links\nChat · Documents · Explorer"]
    SidebarComp --> RecentChats["Recent Chats list\n(useChats hook)"]
    SidebarComp --> TT["ThemeToggle.tsx"]

    Routes --> CP["ChatPage.tsx\n/ and /c/:chatId"]
    Routes --> DP["DocumentsPage.tsx\n/documents"]
    Routes --> EP["ExplorerPage.tsx\n/explorer"]

    CP --> CB_comp["ChatBubble.tsx\n(per message)"]
    CP --> TI["TypingIndicator.tsx\n(live search query)"]
    CP --> PDFUp["PDFUploader (inline\ndrag-and-drop)"]
    CP --> ExportBtn["Export button\n→ exportChatToPdf.ts"]

    CB_comp --> RM["ReactMarkdown\n+ remark-gfm"]
    CB_comp --> MD_comp["MermaidDiagram.tsx"]
    CB_comp --> SB["SourceBadges"]
    CB_comp --> TC["Tool call chips\n(collapsible)"]
    CB_comp --> ThinkBlock["Thinking block\n(collapsible)"]

    DP --> PDFUp2["PDFUploader.tsx"]
    DP --> IP["IngestionProgress.tsx"]
    DP --> DC["DocumentCard.tsx\n(per document)"]

    subgraph Hooks["Hooks & Contexts"]
        useChat_h["useChat\n(SSE stream + history)"]
        useChats_h["useChats\n(session list)"]
        useDocs_h["useDocuments\n(CRUD)"]
        useIng_h["useIngestion\n(polling)"]
        useExp_h["useExplorer\n(chunk grouping)"]
        IC["IngestionContext\n(global polling state)"]
        TC2["ThemeContext\n(dark / light)"]
    end

    CP --> useChat_h & useChats_h & useDocs_h & IC
    DP --> useDocs_h & IC
    EP --> useExp_h & useDocs_h
    SidebarComp --> useChats_h
```

---

## Data Model Flow

```mermaid
flowchart LR
    subgraph OCR_Layer["OCR Layer"]
        DI_m["DiagramInfo\n(type, elements,\narrows, concept)"]
        TI_m["TableInfo\n(headers, rows,\nsummary)"]
        EI_m["EquationInfo\n(expression, context)"]
    end

    subgraph Page_Layer["Page Layer"]
        PD["PageData\n(pdf_name, page_number,\nraw_text, combined_text,\ndiagrams[], tables[],\nequations[], ocr_confidence)"]
    end

    subgraph Chunk_Layer["Chunk Layer"]
        CD["ChunkData\n(chunk_id, pdf_name,\npage_number, chunk_text,\nhas_diagram, has_table,\ndiagram_types[], elements[],\narrows[], concepts[])"]
    end

    subgraph Retrieval_Layer["Retrieval Layer"]
        RC["RetrievedChunk\n(extends ChunkData\n+ similarity_score)"]
    end

    subgraph Response_Layer["API Response Layer"]
        SR["SourceReference\n(pdf_name, page_number,\nsource_label, similarity_score,\nhas_diagram, diagram_types[])"]
        AR["AnswerResponse\n(answer, sources[],\nhas_answer, confidence,\ntool_calls[], thinking)"]
    end

    subgraph Frontend_Layer["Frontend Layer"]
        CM["ChatMessage\n(id, role, content,\nsources[], tool_calls[],\nthinking, confidence)"]
        CS_m["ChatSession\n(id, title, messages[])"]
    end

    DI_m & TI_m & EI_m --> PD
    PD -- "chunking_service" --> CD
    CD -- "embed + store\nvector_store.add_chunks()" --> Chroma_m[("ChromaDB")]
    Chroma_m -- "vector_store.query()" --> RC
    RC -- "retrieval_tool\n_format_chunk()" --> CTX_m["CONTEXT string\n(injected into prompt)"]
    RC --> SR
    SR --> AR
    AR -- "SSE stream" --> CM
    CM --> CS_m
    CS_m -- "chat_history_service" --> JSON_m[("JSON files\nbackend/data/chats/")]
```

---

## Service Dependency Graph

```mermaid
flowchart TD
    Main["app/main.py\n(FastAPI lifespan)"]

    Main -- "instantiates" --> ES["EmbeddingService\nOllama client\nqwen3-embedding:4b"]
    Main -- "instantiates" --> VS_dep["VectorStoreService\nChromaDB PersistentClient"]
    Main -- "instantiates" --> LS["LLMService\nOpenAI client\n→ LM Studio / Ollama"]

    subgraph Routers["Routers (late import via app_state)"]
        IR["ingest.py"]
        QR["query.py"]
        DR["documents.py"]
        CR["chats.py"]
    end

    IR -- "uses" --> ES & VS_dep
    IR -- "calls" --> OCR_dep["ocr_service\ngpt-5.3-chat\n(OpenRouter)"]
    IR -- "calls" --> CS_dep["chunking_service\nLangChain splitter"]

    QR -- "uses" --> LS
    LS -- "calls" --> RT["retrieval_tool\nexecute_search_notes()"]
    RT -- "uses" --> ES & VS_dep

    DR -- "uses" --> VS_dep
    CR -- "uses" --> CHS["chat_history_service\nJSON file I/O"]

    OCR_dep -- "primary" --> OR["☁️ OpenRouter\ngpt-5.3-chat"]
    OCR_dep -- "fallback" --> VAI["☁️ Vercel AI Gateway\ngpt-5.3-codex"]
    ES -- "HTTP" --> Ollama_dep["🦙 Ollama :11434"]
    VS_dep -- "disk" --> ChromaDir["📁 backend/data/\n(ChromaDB)"]
    LS -- "HTTP" --> LMS["🧠 LM Studio :1234"]
    CHS -- "disk" --> ChatDir["📁 backend/data/chats/\n(*.json)"]
```

---

## How It Works

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend
    participant API as FastAPI Backend
    participant OCR as OCR Service
    participant DB as ChromaDB
    participant Ollama as Ollama
    participant LLM as LM Studio

    Note over User,LLM: ── Ingestion ──────────────────────────────────
    User->>FE: Drop PDF
    FE->>API: POST /ingest/upload
    API-->>FE: IngestionStatus (processing)
    loop Every page (parallel, 3 workers)
        API->>OCR: _ocr_single_page(image)
        OCR->>OCR: gpt-5.3-chat via OpenRouter
        OCR-->>API: PageData (text + diagrams + tables)
    end
    API->>API: chunk_pages() → ChunkData[]
    API->>Ollama: embed_batch(chunk_texts)
    Ollama-->>API: embeddings[]
    API->>DB: add_chunks(chunks, embeddings)
    FE->>API: GET /ingest/status/{name} (polling)
    API-->>FE: status: completed

    Note over User,LLM: ── Query ──────────────────────────────────────
    User->>FE: Ask question
    FE->>API: POST /query/stream_ask
    API->>API: _has_draw_intent() / _rewrite_query()
    API->>Ollama: embed_text(query)
    Ollama-->>API: query_embedding
    API->>DB: query(embedding, top_k=5)
    DB-->>API: RetrievedChunk[]
    API-->>FE: SSE: tool_call event
    API-->>FE: SSE: sources event
    API->>LLM: chat.completions (stream=True)
    loop Token stream
        LLM-->>API: delta token
        API-->>FE: SSE: chunk event
    end
    API-->>FE: SSE: [DONE]
    FE->>FE: Render markdown + Mermaid SVG
```

---

## Prerequisites

### 1. Ollama — local embeddings

Install from [ollama.com](https://ollama.com), then pull the embedding model:

```bash
ollama pull qwen3-embedding:4b
ollama serve
```

### 2. LM Studio — local LLM

Install from [lmstudio.ai](https://lmstudio.ai) and load any OpenAI-compatible model (the default config targets `qwen/qwen3-vl-8b` on `http://localhost:1234/v1`).

Alternatively, point `LLM_BASE_URL` at any Ollama model — see `.env` configuration below.

### 3. Poppler — PDF to image conversion

**macOS:**
```bash
brew install poppler
```

**Ubuntu/Debian:**
```bash
sudo apt-get install poppler-utils
```

**Windows:**
Download from [github.com/oschwartz10612/poppler-windows](https://github.com/oschwartz10612/poppler-windows/releases) and add the `bin` folder to your PATH.

### 4. Python 3.10+

### 5. Node.js 18+

### 6. OpenRouter API Key

Sign up at [openrouter.ai](https://openrouter.ai). The `openai/gpt-5.3-chat` model is used for OCR (primary) with `openai/gpt-5.3-codex` via Vercel AI Gateway as fallback.

---

## Setup

### Backend

```bash
cd backend

# Create and activate a virtual environment
python -m venv venv
source venv/bin/activate       # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Create your .env file
cp .env.example .env
```

Edit `.env` with your keys and model preferences:

```env
# Required — OCR
OPENROUTER_API_KEY=your_openrouter_key_here

# Optional — Vercel AI Gateway fallback OCR
VERCEL_AI_API_KEY=your_vercel_ai_key_here

# LLM endpoint (defaults to LM Studio on port 1234)
LLM_BASE_URL=http://localhost:1234/v1
LLM_API_KEY=lm-studio
LLM_MODEL=qwen/qwen3-vl-8b

# To use Ollama instead of LM Studio:
# LLM_BASE_URL=http://localhost:11434/v1
# LLM_API_KEY=ollama
# LLM_MODEL=qwen3:8b
```

### Frontend

```bash
cd frontend
npm install
```

---

## Running

### Option A — one command (recommended)

```bash
chmod +x start.sh
./start.sh
```

This starts Ollama, LM Studio, the FastAPI backend, and the Vite frontend in one shot. Press `Ctrl+C` to stop everything.

### Option B — manually

You need **four things** running simultaneously:

**1. Ollama**
```bash
ollama serve
```

**2. LM Studio**

Start the server in the LM Studio app (or via CLI: `lms server start --port 1234`) and load your model.

**3. Backend**
```bash
cd backend
source venv/bin/activate
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

API available at `http://localhost:8000` · Docs at `http://localhost:8000/docs`

**4. Frontend**
```bash
cd frontend
npm run dev
```

UI available at `http://localhost:5173`

---

## Usage

1. Open `http://localhost:5173`
2. Go to **Documents** in the sidebar
3. Drag and drop a PDF of your handwritten notes (or click to browse)
4. Watch ingestion progress in real time — OCR runs on all pages in parallel
5. Switch to **Chat** and ask questions about your notes
6. Try asking to *draw* a diagram: *"Draw the network planning flowchart"*
7. Use the filter button to scope questions to a specific document
8. Click **Export** in the top bar to download the full chat as a PDF
9. Use **Explorer** in the sidebar to inspect every extracted chunk per page

---

## Project Structure

```
hackathon-cc/
├── start.sh                         # One-command startup script
├── .gitignore
├── README.md
│
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI app, lifespan, CORS, routers
│   │   ├── config.py                # All config — loaded from .env
│   │   ├── models/
│   │   │   └── __init__.py          # Pydantic v2 models (all layers)
│   │   ├── routers/
│   │   │   ├── ingest.py            # POST /ingest/upload · GET /ingest/status/{name}
│   │   │   ├── query.py             # POST /query/ask · POST /query/stream_ask
│   │   │   ├── documents.py         # GET/DELETE /documents · GET /documents/{name}/chunks
│   │   │   └── chats.py             # CRUD /chats
│   │   └── services/
│   │       ├── ocr_service.py       # PDF → images → gpt-5.3-chat OCR → structured data
│   │       ├── chunking_service.py  # Page-aware splitting + boundary-stitch chunks
│   │       ├── embedding_service.py # Ollama qwen3-embedding:4b wrapper
│   │       ├── vector_store.py      # ChromaDB PersistentClient wrapper
│   │       ├── retrieval_tool.py    # Semantic search + context formatting for LLM
│   │       ├── llm_service.py       # Streaming + sync answer, draw-intent detection
│   │       └── chat_history_service.py  # JSON-file chat persistence
│   ├── data/                        # ChromaDB storage + chat JSON files
│   ├── uploads/                     # Uploaded PDFs
│   └── requirements.txt
│
└── frontend/
    ├── src/
    │   ├── main.tsx                 # React entry point
    │   ├── App.tsx                  # Layout + React Router routes
    │   ├── index.css                # Tailwind + custom glass/AMOLED styles
    │   ├── api/
    │   │   └── client.ts            # Axios + SSE streaming client
    │   ├── types/
    │   │   └── index.ts             # TypeScript interfaces (mirrors Pydantic models)
    │   ├── contexts/
    │   │   ├── IngestionContext.tsx  # Global ingestion polling state
    │   │   └── ThemeContext.tsx      # Dark / light theme
    │   ├── hooks/
    │   │   ├── useChat.ts           # SSE streaming, thinking extraction, history load
    │   │   ├── useChats.ts          # Chat session list + create/delete
    │   │   ├── useDocuments.ts      # Document CRUD
    │   │   ├── useIngestion.ts      # Ingestion status polling
    │   │   └── useExplorer.ts       # Per-page chunk grouping for Explorer
    │   ├── components/
    │   │   ├── Sidebar.tsx          # Collapsible nav + New Chat button + recent chats
    │   │   ├── ChatBubble.tsx       # Message renderer (markdown, Mermaid, tables, sources)
    │   │   ├── MermaidDiagram.tsx   # Mermaid renderer + sanitiser (10 known LLM quirks)
    │   │   ├── TypingIndicator.tsx  # Live "searching notes for …" indicator
    │   │   ├── PDFUploader.tsx      # Drag-and-drop uploader
    │   │   ├── DocumentCard.tsx     # Document card with delete
    │   │   ├── IngestionProgress.tsx# Real-time ingestion progress bar
    │   │   ├── SourceBadges.tsx     # Source citation badges
    │   │   └── ThemeToggle.tsx      # Dark/light toggle
    │   ├── pages/
    │   │   ├── ChatPage.tsx         # Main chat UI with streaming + PDF export
    │   │   ├── DocumentsPage.tsx    # Document library + upload
    │   │   └── ExplorerPage.tsx     # Per-page chunk inspector
    │   └── utils/
    │       └── exportChatToPdf.ts   # Chat → PDF export (jsPDF + parallel SVG rasterisation)
    ├── index.html
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── tsconfig.json
```

---

## Tech Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Backend framework | FastAPI + Uvicorn | Async, lifespan hooks, SSE streaming |
| Vector database | ChromaDB (PersistentClient) | Local, persists across restarts |
| LLM | Any OpenAI-compatible model | Default: LM Studio on port 1234 |
| Embeddings | `qwen3-embedding:4b` via Ollama | Local, no cloud |
| OCR (primary) | `openai/gpt-5.3-chat` via OpenRouter | Handwriting + diagram extraction |
| OCR (fallback) | `openai/gpt-5.3-codex` via Vercel AI Gateway | Auto-fallback on rate limit |
| PDF processing | pdf2image + Pillow | 200 DPI page images |
| Text splitting | LangChain RecursiveCharacterTextSplitter | Sentinel-aware, never crosses pages |
| Frontend | React 18 + TypeScript + Vite 6 | |
| Styling | Tailwind CSS v3 + custom glass UI | AMOLED dark mode |
| Markdown | react-markdown + remark-gfm | Tables, code blocks, blockquotes |
| Diagrams | Mermaid 11 | Rendered from OCR-extracted arrows |
| HTTP client | Axios + native fetch (SSE) | |
| Routing | React Router v6 | `/`, `/c/:chatId`, `/documents`, `/explorer` |
| PDF export | jsPDF 4 + html2canvas | Lazy-loaded, parallel SVG rasterisation |

---

## Configuration Reference

All settings live in `backend/app/config.py` and can be overridden via `.env`:

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_BASE_URL` | `http://localhost:1234/v1` | LLM server base URL |
| `LLM_API_KEY` | `lm-studio` | LLM API key |
| `LLM_MODEL` | `qwen/qwen3-vl-8b` | LLM model name |
| `OPENROUTER_API_KEY` | — | **Required** for OCR |
| `VERCEL_AI_API_KEY` | — | Optional fallback OCR |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server for embeddings |
| `EMBEDDING_MODEL` | `qwen3-embedding:4b` | Embedding model |
| `CHUNK_SIZE` | `2000` | Characters per chunk |
| `CHUNK_OVERLAP` | `200` | Overlap between chunks |
| `TOP_K_RESULTS` | `5` | Chunks retrieved per query |
| `MIN_SIMILARITY_SCORE` | `0.30` | Minimum cosine similarity threshold |
| `PDF_DPI` | `200` | DPI for PDF page rendering |

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Health check |
| `POST` | `/ingest/upload` | Upload a PDF and start ingestion |
| `GET` | `/ingest/status/{pdf_name}` | Poll ingestion progress |
| `GET` | `/documents` | List all ingested PDFs |
| `DELETE` | `/documents/{pdf_name}` | Delete a PDF and all its chunks |
| `GET` | `/documents/{pdf_name}/chunks` | Inspect all chunks for a PDF |
| `POST` | `/query/ask` | Synchronous Q&A |
| `POST` | `/query/stream_ask` | Streaming Q&A (SSE) |
| `POST` | `/chats` | Create a new chat session |
| `GET` | `/chats` | List all chat sessions |
| `GET` | `/chats/{id}` | Get a chat session with messages |
| `DELETE` | `/chats/{id}` | Delete a chat session |

Interactive docs: `http://localhost:8000/docs`

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| **OCR fails / 401 error** | Check `OPENROUTER_API_KEY` is set in `.env` |
| **Embeddings fail** | Make sure `ollama serve` is running and `qwen3-embedding:4b` is pulled |
| **LLM returns no answer** | Verify LM Studio server is running on port 1234 with a model loaded |
| **pdf2image error** | Install `poppler` (see Prerequisites) |
| **ChromaDB error** | Ensure `backend/data/` directory is writable |
| **Frontend can't reach backend** | Check backend is on port 8000; CORS allows ports 5173 and 5174 |
| **Mermaid diagram not rendering** | The sanitiser handles most cases automatically; check browser console for the cleaned code |
| **PDF export slow** | jsPDF lazy-loads on first click — subsequent exports are faster |
| **Export: URI malformed** | Clear Vite cache: `rm -rf frontend/node_modules/.vite` then restart `npm run dev` |