"""
Ingest router – PDF upload and ingestion status polling.
"""

from __future__ import annotations

import concurrent.futures
import logging
import threading
import traceback
from pathlib import Path
from typing import Dict

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, UploadFile

from app.config import UPLOADS_DIR
from app.models import IngestionStatus
from app.services.chunking_service import chunk_page
from app.services.ocr_service import (
    _get_ocr_client,
    _ocr_single_page,
    convert_pdf_to_images,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ingest", tags=["ingest"])

# In-memory status store keyed by pdf_name
_status_store: Dict[str, IngestionStatus] = {}


def _get_embedder():
    """Late import to avoid circular dependencies; returns the singleton."""
    from app.main import get_embedder

    return get_embedder()


def _get_vector_store():
    """Late import to avoid circular dependencies; returns the singleton."""
    from app.main import get_vector_store

    return get_vector_store()


def _update_status(
    pdf_name: str,
    *,
    status: str | None = None,
    total_pages: int | None = None,
    pages_processed: int | None = None,
    current_step: str | None = None,
    error_message: str | None = None,
    warning: str | None = None,
) -> None:
    """Safely mutate the in-memory ingestion status for a PDF."""
    if pdf_name not in _status_store:
        _status_store[pdf_name] = IngestionStatus(pdf_name=pdf_name)

    entry = _status_store[pdf_name]

    if status is not None:
        entry.status = status
    if total_pages is not None:
        entry.total_pages = total_pages
    if pages_processed is not None:
        entry.pages_processed = pages_processed
    if current_step is not None:
        entry.current_step = current_step
    if error_message is not None:
        entry.error_message = error_message
    if warning is not None and warning not in entry.warnings:
        entry.warnings.append(warning)


def _run_ingestion_pipeline(pdf_path: Path, pdf_name: str) -> None:
    """
    Full ingestion pipeline executed as a FastAPI background task.

    Steps:
    1. Convert PDF to page images
    2. For each page: OCR -> chunk -> embed -> store
    3. Mark completed or failed
    """
    try:
        embedder = _get_embedder()
        vector_store = _get_vector_store()

        if embedder is None or vector_store is None:
            raise RuntimeError(
                "Required services (embedder or vector store) are not available. "
                "The application may still be starting up."
            )

        # Step 1 – convert PDF to images
        _update_status(
            pdf_name,
            status="processing",
            current_step="Converting PDF to images",
        )
        logger.info("[Ingest] Converting %s to images…", pdf_name)
        images = convert_pdf_to_images(pdf_path)
        total_pages = len(images)
        _update_status(pdf_name, total_pages=total_pages)
        logger.info("[Ingest] %s has %d pages", pdf_name, total_pages)

        # Step 2 – process OCR for each page concurrently
        client = _get_ocr_client()
        
        progress_lock = threading.Lock()
        pages_done = 0
        all_page_data = [None] * total_pages

        def _ocr_only(page_idx: int, img) -> None:
            nonlocal pages_done
            page_number = page_idx + 1

            logger.info(
                "[Ingest] OCR page %d/%d of %s", page_number, total_pages, pdf_name
            )
            page_data, was_rate_limited = _ocr_single_page(
                client, img, pdf_name, page_number, total_pages
            )
            all_page_data[page_idx] = page_data

            with progress_lock:
                pages_done += 1
                fallback_warning = None
                if was_rate_limited:
                    fallback_warning = (
                        f"Primary OCR provider rate-limited on page {page_number}. "
                        "Using fallback provider."
                    )
                _update_status(
                    pdf_name,
                    pages_processed=pages_done,
                    current_step=f"OCR processed {pages_done}/{total_pages} pages",
                    warning=fallback_warning,
                )

        _update_status(
            pdf_name,
            current_step=f"Processing OCR for {total_pages} pages concurrently...",
        )

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
            futures = [
                executor.submit(_ocr_only, idx, img)
                for idx, img in enumerate(images)
            ]
            for future in concurrent.futures.as_completed(futures):
                # Propagate any exceptions raised during processing
                future.result()

        # Step 3 – Chunking across all pages to preserve cross-page context
        _update_status(pdf_name, current_step="Chunking text across pages...")
        logger.info("[Ingest] Chunking %d pages of %s", total_pages, pdf_name)
        
        from app.services.chunking_service import chunk_pages
        valid_pages = [p for p in all_page_data if p is not None]
        chunks = chunk_pages(valid_pages)

        # Step 4 – Embed and Store
        if chunks:
            _update_status(pdf_name, current_step=f"Embedding {len(chunks)} chunks...")
            logger.info("[Ingest] Embedding %d chunks for %s", len(chunks), pdf_name)
            
            chunk_texts = [c.chunk_text for c in chunks]
            embeddings = embedder.embed_batch(chunk_texts)
            
            _update_status(pdf_name, current_step=f"Storing {len(chunks)} chunks...")
            logger.info("[Ingest] Storing %d chunks to DB for %s", len(chunks), pdf_name)
            vector_store.add_chunks(chunks, embeddings)
        else:
            logger.warning("[Ingest] No chunks produced for %s", pdf_name)

        # Step 3 – mark completed
        _update_status(
            pdf_name,
            status="completed",
            current_step="Ingestion complete",
            pages_processed=total_pages,
        )
        logger.info("[Ingest] %s ingestion completed successfully", pdf_name)

    except Exception as exc:
        tb = traceback.format_exc()
        logger.error("[Ingest] Pipeline failed for %s: %s\n%s", pdf_name, exc, tb)
        _update_status(
            pdf_name,
            status="failed",
            current_step="Ingestion failed",
            error_message=str(exc),
        )


# ── Endpoints ────────────────────────────────────────────────────────────────


@router.post("/upload", response_model=IngestionStatus)
async def upload_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
):
    """
    Accept a PDF upload, save it to the uploads directory, and kick off
    the ingestion pipeline in a background task.  Returns the initial
    IngestionStatus immediately so the frontend can begin polling.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided")

    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted")

    pdf_name = file.filename
    upload_path = UPLOADS_DIR / pdf_name

    # Ensure uploads dir exists
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

    # Save uploaded file to disk
    try:
        content = await file.read()
        upload_path.write_bytes(content)
        logger.info(
            "[Ingest] Saved uploaded PDF to %s (%d bytes)", upload_path, len(content)
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Failed to save uploaded file: {exc}"
        )

    # Initialise status entry
    _update_status(
        pdf_name,
        status="processing",
        total_pages=0,
        pages_processed=0,
        current_step="Upload received – starting ingestion",
        error_message=None,
    )

    # Kick off pipeline in background
    background_tasks.add_task(_run_ingestion_pipeline, upload_path, pdf_name)

    return _status_store[pdf_name]


@router.get("/status/{pdf_name}", response_model=IngestionStatus)
async def get_ingestion_status(pdf_name: str):
    """Return the current ingestion status for a given PDF."""
    if pdf_name not in _status_store:
        raise HTTPException(
            status_code=404,
            detail=f"No ingestion status found for '{pdf_name}'",
        )
    return _status_store[pdf_name]
