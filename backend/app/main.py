"""
Main FastAPI application – entry point for the Handwritten Notes Q&A backend.

Initialises singleton services via lifespan events, registers routers,
configures CORS, and exposes a health-check endpoint.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import DATA_DIR, UPLOADS_DIR
from app.routers import documents, ingest, query, chats
from app.services.embedding_service import EmbeddingService
from app.services.llm_service import LLMService
from app.services.vector_store import VectorStoreService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
)
logger = logging.getLogger(__name__)


# ── Global service singletons (set during lifespan startup) ──────────────────

_embedder: Optional[EmbeddingService] = None
_vector_store: Optional[VectorStoreService] = None
_llm_service: Optional[LLMService] = None

# Dict-style accessor used by the ingest router's background tasks
app_state: dict = {}


def get_embedder() -> Optional[EmbeddingService]:
    return _embedder


def get_vector_store() -> Optional[VectorStoreService]:
    return _vector_store


def get_llm_service() -> Optional[LLMService]:
    return _llm_service


# Also expose as a module-level name so documents.py can do
# ``from app.main import vector_store``
vector_store: Optional[VectorStoreService] = None
embedder: Optional[EmbeddingService] = None
llm_service: Optional[LLMService] = None


# ── Lifespan ─────────────────────────────────────────────────────────────────


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Startup / shutdown lifecycle hook.

    Creates the data and uploads directories if they don't exist and
    instantiates the three singleton services that are shared across all
    requests.
    """
    global _embedder, _vector_store, _llm_service
    global vector_store, embedder, llm_service

    # Ensure directories exist
    Path(DATA_DIR).mkdir(parents=True, exist_ok=True)
    Path(UPLOADS_DIR).mkdir(parents=True, exist_ok=True)
    logger.info("Data directory : %s", DATA_DIR)
    logger.info("Uploads directory : %s", UPLOADS_DIR)

    # Instantiate singletons
    try:
        _vector_store = VectorStoreService()
        vector_store = _vector_store
    except RuntimeError as exc:
        logger.critical("Cannot start without ChromaDB: %s", exc)
        raise

    _embedder = EmbeddingService()
    embedder = _embedder

    _llm_service = LLMService()
    llm_service = _llm_service

    # Populate the dict-style accessor for background tasks
    app_state["embedder"] = _embedder
    app_state["vector_store"] = _vector_store
    app_state["llm"] = _llm_service

    logger.info("All services initialised – ready to serve requests.")
    yield
    logger.info("Shutting down.")


# ── App ──────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Handwritten Notes Q&A – RAG System",
    description=(
        "A local-first Retrieval Augmented Generation system that reads "
        "handwritten PDF notes, stores them in a vector database, and answers "
        "questions strictly from the notes content."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# ── CORS ─────────────────────────────────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ──────────────────────────────────────────────────────────────────
# Each router already defines its own prefix via APIRouter(prefix=…),
# so we mount them at the root to avoid double-prefixing.

app.include_router(ingest.router)
app.include_router(query.router)
app.include_router(documents.router)
app.include_router(chats.router)


# ── Health check ─────────────────────────────────────────────────────────────


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "ok"}
