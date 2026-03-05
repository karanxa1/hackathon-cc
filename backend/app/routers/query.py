"""Query router – POST /query/ask endpoint."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.models import AnswerResponse, QueryRequest

router = APIRouter(prefix="/query", tags=["query"])
logger = logging.getLogger(__name__)


@router.post("/ask", response_model=AnswerResponse)
async def ask_question(body: QueryRequest) -> AnswerResponse:
    """Accept a user question, run the RAG pipeline, and return the answer with sources."""
    from app.main import get_embedder, get_llm_service, get_vector_store

    embedder = get_embedder()
    vector_store = get_vector_store()
    llm_service = get_llm_service()

    if embedder is None or vector_store is None or llm_service is None:
        raise HTTPException(
            status_code=503,
            detail="Backend services are not yet initialised. Please wait and try again.",
        )

    try:
        response = llm_service.answer(
            question=body.question,
            conversation_history=body.conversation_history,
            embedder=embedder,
            vector_store=vector_store,
            pdf_filter=body.pdf_filter,
            chat_id=body.chat_id,
        )
        return response
    except RuntimeError as exc:
        logger.error("LLM service error: %s", exc)
        # Return a structured "no answer" response rather than a raw 500
        return AnswerResponse(
            answer=f"An error occurred while processing your question: {exc}",
            sources=[],
            has_answer=False,
            confidence=0.0,
        )
    except Exception as exc:
        logger.exception("Unexpected error in /query/ask")
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {exc}",
        ) from exc


@router.post("/stream_ask")
async def stream_ask_question(body: QueryRequest) -> StreamingResponse:
    """Accept a user question and stream the RAG pipeline response using SSE."""
    from app.main import get_embedder, get_llm_service, get_vector_store

    embedder = get_embedder()
    vector_store = get_vector_store()
    llm_service = get_llm_service()

    if embedder is None or vector_store is None or llm_service is None:
        raise HTTPException(
            status_code=503,
            detail="Backend services are not yet initialised. Please wait and try again.",
        )

    return StreamingResponse(
        llm_service.stream_answer(
            question=body.question,
            conversation_history=body.conversation_history,
            embedder=embedder,
            vector_store=vector_store,
            pdf_filter=body.pdf_filter,
            chat_id=body.chat_id,
        ),
        media_type="text/event-stream",
    )
