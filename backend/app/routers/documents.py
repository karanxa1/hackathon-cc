"""Documents router – list, delete, and inspect uploaded PDFs."""

from __future__ import annotations

import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException

from app.config import UPLOADS_DIR
from app.models import ChunkData, PDFInfo

router = APIRouter(prefix="/documents", tags=["documents"])

logger = logging.getLogger(__name__)


def _get_vector_store():
    """Late import to avoid circular dependencies; returns the singleton."""
    from app.main import get_vector_store

    return get_vector_store()


@router.get("", response_model=list[PDFInfo])
async def list_documents():
    """Return a list of all PDFs currently stored in the system."""
    try:
        store = _get_vector_store()
        if store is None:
            raise HTTPException(
                status_code=503,
                detail="Vector store is not available. The service may still be starting up.",
            )
        pdfs = store.list_pdfs()
        return pdfs
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Failed to list documents: %s", exc)
        raise HTTPException(status_code=500, detail=f"Failed to list documents: {exc}")


@router.delete("/{pdf_name}")
async def delete_document(pdf_name: str):
    """Remove all chunks for a PDF from ChromaDB and delete the uploaded file."""
    try:
        store = _get_vector_store()
        if store is None:
            raise HTTPException(
                status_code=503,
                detail="Vector store is not available. The service may still be starting up.",
            )
        deleted_count = store.delete_by_pdf(pdf_name)

        # Also remove the file from the uploads directory
        upload_path = Path(UPLOADS_DIR) / pdf_name
        if upload_path.exists():
            upload_path.unlink()
            logger.info("Deleted uploaded file: %s", upload_path)

        return {
            "message": f"Deleted '{pdf_name}' successfully.",
            "chunks_removed": deleted_count,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Failed to delete document '%s': %s", pdf_name, exc)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to delete document '{pdf_name}': {exc}",
        )


@router.get("/{pdf_name}/chunks", response_model=list[ChunkData])
async def get_document_chunks(pdf_name: str):
    """Return every stored chunk for a PDF with its full metadata."""
    try:
        store = _get_vector_store()
        if store is None:
            raise HTTPException(
                status_code=503,
                detail="Vector store is not available. The service may still be starting up.",
            )
        chunks = store.get_chunks_for_pdf(pdf_name)
        return chunks
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Failed to fetch chunks for document '%s': %s", pdf_name, exc)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch chunks for '{pdf_name}': {exc}",
        )
