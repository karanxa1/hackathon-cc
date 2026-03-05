import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

# ── Paths ────────────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = BASE_DIR / "uploads"

# ── Conversational LLM (Local via LM Studio) ─────────────────────────────────
LLM_API_KEY: str = os.getenv("LLM_API_KEY", "lm-studio")
LLM_BASE_URL: str = os.getenv("LLM_BASE_URL", "http://localhost:1234/v1")
LLM_MODEL: str = os.getenv("LLM_MODEL", "qwen/qwen3-vl-8b")

# ── OpenRouter (Primary Cloud OCR) ─────────────────────────────────────────────
OPENROUTER_API_KEY: str = os.getenv("OPENROUTER_API_KEY", "")
OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
OCR_MODEL: str = "openai/gpt-5.3-chat"

# ── Vercel AI Gateway (Fallback OCR) ───────────────────────────────────────────
VERCEL_AI_API_KEY: str = os.getenv("VERCEL_AI_API_KEY", "")
VERCEL_AI_BASE_URL: str = "https://ai-gateway.vercel.sh/v1"
FALLBACK_OCR_MODEL: str = "openai/gpt-5.3-codex"

# ── Ollama (local embeddings only) ───────────────────────────────────────────
OLLAMA_BASE_URL: str = "http://localhost:11434"
EMBEDDING_MODEL: str = "qwen3-embedding:4b"

# ── ChromaDB ─────────────────────────────────────────────────────────────────
CHROMA_PERSIST_DIR: str = str(DATA_DIR)
CHROMA_COLLECTION_NAME: str = "notes_collection"

# ── Chunking ─────────────────────────────────────────────────────────────────
CHUNK_SIZE: int = 2000
CHUNK_OVERLAP: int = 200

# ── Retrieval ────────────────────────────────────────────────────────────────
TOP_K_RESULTS: int = 5
MIN_SIMILARITY_SCORE: float = 0.30

# ── Conversation ─────────────────────────────────────────────────────────────
MAX_CONVERSATION_HISTORY: int = 4

# ── PDF processing ───────────────────────────────────────────────────────────
PDF_DPI: int = 200

# ── Validation ───────────────────────────────────────────────────────────────
if not LLM_API_KEY:
    print(
        "WARNING: LLM_API_KEY is not set. "
        "LLM (query answering) functionality will not work until this is "
        "configured dynamically."
    )

if not OPENROUTER_API_KEY:
    print(
        "WARNING: OPENROUTER_API_KEY is not set. "
        "OCR functionality will not work until this is configured dynamically."
    )
