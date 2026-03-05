# Handwritten Notes Q&A — RAG System

A local-first Retrieval Augmented Generation (RAG) system that reads handwritten PDF notes, understands everything on every page including diagrams, tables, and margin notes, stores it all locally, and lets you ask questions about your notes through a chat interface.

The system answers **only** from your notes, never from model memory, and always shows which page and PDF the answer came from.

## How It Works

1. **Upload** a PDF of your handwritten notes
2. **OCR** — Each page is converted to an image and sent to Kimi K2 (via OpenRouter) which extracts all text, diagrams, tables, and margin notes into structured text
3. **Chunk** — The extracted text is split into overlapping chunks (1500 chars, 200 overlap) that never cross page boundaries, preserving accurate page citations
4. **Embed** — Each chunk is converted into a vector embedding using `nomic-embed-text-v2-moe` running locally via Ollama
5. **Store** — Chunks and their embeddings are stored in a local ChromaDB vector database that persists across restarts
6. **Ask** — When you ask a question, it gets embedded and used to find the most similar chunks in ChromaDB
7. **Answer** — The top 5 chunks are passed to `qwen3.5:9b` (running locally via Ollama) through its tool-calling mechanism. The LLM is explicitly instructed to answer **only** from the provided context and cite sources

The only cloud service used is OpenRouter for the OCR step. Everything else (LLM, embeddings, vector DB) runs entirely on your machine.

---

## Prerequisites

### 1. Ollama

Install Ollama from [https://ollama.com](https://ollama.com)

Pull the required models:

```bash
ollama pull qwen3.5:9b
ollama pull nomic-embed-text-v2-moe:latest
```

Make sure Ollama is running before starting the backend:

```bash
ollama serve
```

### 2. Poppler (for pdf2image)

**macOS:**
```bash
brew install poppler
```

**Ubuntu/Debian:**
```bash
sudo apt-get install poppler-utils
```

**Windows:**
Download from [https://github.com/oschwartz10612/poppler-windows/releases](https://github.com/oschwartz10612/poppler-windows/releases) and add the `bin` directory to your PATH.

### 3. Python

Python 3.10 or higher is required.

### 4. Node.js

Node.js 18 or higher is required.

### 5. OpenRouter API Key

Sign up at [https://openrouter.ai](https://openrouter.ai) and get an API key. The `moonshotai/kimi-k2.5` model is used for OCR.

---

## Setup

### Backend

```bash
cd backend

# Create and activate a virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Create your .env file
cp .env.example .env
```

Edit the `.env` file and set your OpenRouter API key:

```
OPENROUTER_API_KEY=your_actual_api_key_here
```

### Frontend

```bash
cd frontend

# Install dependencies
npm install
```

---

## Running

You need **three things** running simultaneously:

### 1. Ollama (if not already running)

```bash
ollama serve
```

### 2. Backend (FastAPI)

```bash
cd backend
source venv/bin/activate  # On Windows: venv\Scripts\activate
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The API will be available at `http://localhost:8000`. You can check the health endpoint at `http://localhost:8000/health` and the interactive docs at `http://localhost:8000/docs`.

### 3. Frontend (Vite + React)

```bash
cd frontend
npm run dev
```

The UI will be available at `http://localhost:5173`.

---

## Usage

1. Open `http://localhost:5173` in your browser
2. Go to the **Documents** page using the sidebar
3. Drag and drop a PDF of your handwritten notes (or click to browse)
4. Wait for ingestion to complete — you can watch the progress in real time
5. Go to the **Chat** page
6. Ask questions about your notes!
7. Each answer will show source citations with the PDF name and page number

---

## Project Structure

```
hackathon-cc/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, lifespan, CORS, routers
│   │   ├── config.py            # All configuration loaded from .env
│   │   ├── models/
│   │   │   └── __init__.py      # Pydantic v2 data models
│   │   ├── routers/
│   │   │   ├── ingest.py        # PDF upload + ingestion pipeline
│   │   │   ├── query.py         # Question answering endpoint
│   │   │   └── documents.py     # List/delete documents
│   │   └── services/
│   │       ├── ocr_service.py       # PDF → images → Kimi K2 OCR
│   │       ├── chunking_service.py  # Text splitting (never crosses pages)
│   │       ├── embedding_service.py # Ollama nomic-embed-text-v2-moe
│   │       ├── vector_store.py      # ChromaDB PersistentClient wrapper
│   │       ├── retrieval_tool.py    # Tool schema + execution for LLM
│   │       └── llm_service.py       # qwen3.5:9b tool-calling loop
│   ├── data/                    # ChromaDB persistent storage
│   ├── uploads/                 # Uploaded PDF files
│   ├── requirements.txt
│   ├── .env.example
│   └── .env                     # Your API key (not committed)
├── frontend/
│   ├── src/
│   │   ├── main.tsx             # React entry point
│   │   ├── App.tsx              # Layout + routing
│   │   ├── index.css            # Tailwind + custom styles
│   │   ├── api/
│   │   │   └── client.ts        # Axios client + typed API functions
│   │   ├── types/
│   │   │   └── index.ts         # TypeScript interfaces
│   │   ├── hooks/
│   │   │   ├── useChat.ts       # Chat state management
│   │   │   ├── useDocuments.ts  # Document CRUD
│   │   │   └── useIngestion.ts  # Ingestion polling
│   │   ├── components/
│   │   │   ├── Sidebar.tsx
│   │   │   ├── ChatBubble.tsx
│   │   │   ├── SourceBadges.tsx
│   │   │   ├── TypingIndicator.tsx
│   │   │   ├── PDFUploader.tsx
│   │   │   ├── DocumentCard.tsx
│   │   │   └── IngestionProgress.tsx
│   │   └── pages/
│   │       ├── ChatPage.tsx
│   │       └── DocumentsPage.tsx
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── tsconfig.json
└── README.md
```

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Backend Framework | FastAPI + Uvicorn | REST API server |
| Vector Database | ChromaDB (PersistentClient) | Local vector storage |
| LLM | qwen3.5:9b via Ollama | Question answering with tool calling |
| Embeddings | nomic-embed-text-v2-moe via Ollama | Mixture-of-Experts embeddings |
| OCR | moonshotai/kimi-k2.5 via OpenRouter | Handwriting + diagram extraction |
| PDF Processing | pdf2image + Pillow | PDF to image conversion |
| Text Splitting | LangChain RecursiveCharacterTextSplitter | Page-aware chunking |
| Frontend | React 18 + TypeScript + Vite | Single-page application |
| Styling | Tailwind CSS v3 | Dark-themed UI |
| HTTP Client | Axios | Frontend API calls |
| Routing | React Router v6 | Client-side navigation |

---

## Troubleshooting

- **"Ollama is not available"** — Make sure `ollama serve` is running and the models are pulled
- **OCR fails** — Check that your `OPENROUTER_API_KEY` is set correctly in `.env`
- **pdf2image errors** — Make sure `poppler` is installed on your system
- **ChromaDB errors** — Make sure the `backend/data/` directory is writable
- **Frontend can't connect** — Ensure the backend is running on port 8000 and CORS is configured for port 5173