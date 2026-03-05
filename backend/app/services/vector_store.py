"""Vector store service – wraps every ChromaDB operation."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional, cast

import chromadb

from app.config import (
    CHROMA_COLLECTION_NAME,
    CHROMA_PERSIST_DIR,
    MIN_SIMILARITY_SCORE,
    TOP_K_RESULTS,
)
from app.models import ChunkData, PDFInfo, RetrievedChunk

logger = logging.getLogger(__name__)


class VectorStoreService:
    """Persistent ChromaDB wrapper that stores, queries and manages note chunks."""

    def __init__(self) -> None:
        try:
            self._client = chromadb.PersistentClient(path=CHROMA_PERSIST_DIR)
            self._collection = self._client.get_or_create_collection(
                name=CHROMA_COLLECTION_NAME,
                metadata={"hnsw:space": "cosine"},
            )
            logger.info(
                "ChromaDB initialised – collection '%s' (%d documents)",
                CHROMA_COLLECTION_NAME,
                self._collection.count(),
            )
        except Exception as exc:
            logger.critical("Failed to initialise ChromaDB: %s", exc)
            raise RuntimeError(
                f"ChromaDB failed to initialise. Make sure the data directory is writable. Error: {exc}"
            ) from exc

    # ── Add chunks ───────────────────────────────────────────────────────────

    def add_chunks(
        self, chunks: list[ChunkData], embeddings: list[list[float]]
    ) -> None:
        """Insert a batch of chunks with pre-computed embeddings into ChromaDB."""
        if not chunks:
            return

        ids: list[str] = []
        documents: list[str] = []
        # Typed explicitly so each value is a ChromaDB-compatible scalar
        metadatas: list[dict[str, str | int | float | bool]] = []
        embedding_vectors: list[list[float]] = []

        now_iso = datetime.now(timezone.utc).isoformat()

        for chunk, embedding in zip(chunks, embeddings):
            ids.append(chunk.chunk_id)
            documents.append(chunk.chunk_text)
            metadatas.append(
                {
                    "pdf_name": str(chunk.pdf_name),
                    "page_number": int(chunk.page_number),
                    "chunk_index": int(chunk.chunk_index),
                    # ── Boolean flags ──────────────────────────────────────────
                    "has_diagram": bool(chunk.has_diagram),
                    "has_table": bool(chunk.has_table),
                    "has_equation": bool(getattr(chunk, "has_equation", False)),
                    # ── Counts ─────────────────────────────────────────────────
                    "diagram_count": int(getattr(chunk, "diagram_count", 0)),
                    "table_count": int(getattr(chunk, "table_count", 0)),
                    "equation_count": int(getattr(chunk, "equation_count", 0)),
                    # ── Diagram detail lists (JSON-serialised) ─────────────────
                    # ChromaDB only stores scalar metadata values, so lists are
                    # serialised to compact JSON strings and deserialised on read.
                    "diagram_types": json.dumps(
                        getattr(chunk, "diagram_types", []) or []
                    ),
                    "diagram_descriptions": json.dumps(
                        getattr(chunk, "diagram_descriptions", []) or []
                    ),
                    "diagram_labels": json.dumps(
                        getattr(chunk, "diagram_labels", []) or []
                    ),
                    "diagram_concepts": json.dumps(
                        getattr(chunk, "diagram_concepts", []) or []
                    ),
                    "diagram_elements": json.dumps(
                        getattr(chunk, "diagram_elements", []) or []
                    ),
                    "diagram_arrows": json.dumps(
                        getattr(chunk, "diagram_arrows", []) or []
                    ),
                    "diagram_equations": json.dumps(
                        getattr(chunk, "diagram_equations", []) or []
                    ),
                    # ── Page-level prose context ───────────────────────────────
                    "layout_description": str(
                        getattr(chunk, "layout_description", "") or ""
                    ),
                    "margin_notes": str(getattr(chunk, "margin_notes", "") or ""),
                    # ── Quality ────────────────────────────────────────────────
                    "ocr_confidence": float(chunk.ocr_confidence),
                    "is_low_confidence": bool(chunk.is_low_confidence),
                    "source_label": str(chunk.source_label),
                    "upload_timestamp": now_iso,
                }
            )
            embedding_vectors.append(embedding)

        # cast to Any to satisfy ChromaDB's strict type stubs at the call site;
        # the values themselves are already correctly typed scalars at runtime.
        self._collection.upsert(
            ids=ids,
            documents=documents,
            metadatas=cast(Any, metadatas),
            embeddings=cast(Any, embedding_vectors),
        )
        logger.info("Upserted %d chunks into ChromaDB", len(ids))

    # ── Query ────────────────────────────────────────────────────────────────

    def query(
        self,
        query_embedding: list[float],
        pdf_filter: Optional[str] = None,
    ) -> list[RetrievedChunk]:
        """Return the most relevant chunks for a query embedding, filtered by similarity."""

        if self._collection.count() == 0:
            logger.warning("Query called on empty collection")
            return []

        where_filter: Optional[dict[str, Any]] = None
        if pdf_filter:
            where_filter = {"pdf_name": {"$eq": pdf_filter}}

        try:
            results = self._collection.query(
                query_embeddings=[query_embedding],
                n_results=TOP_K_RESULTS,
                where=where_filter,
                include=["documents", "metadatas", "distances"],
            )
        except Exception as exc:
            logger.error("ChromaDB query failed: %s", exc)
            return []

        retrieved: list[RetrievedChunk] = []

        # Safely unpack the result lists; all fields are Optional in ChromaDB's stubs.
        raw_ids = results.get("ids")
        if not raw_ids or not raw_ids[0]:
            return retrieved

        id_list: list[str] = raw_ids[0]

        raw_docs = results.get("documents")
        doc_list: list[str] = (
            raw_docs[0] if raw_docs is not None else [""] * len(id_list)
        )

        raw_metas = results.get("metadatas")
        meta_list: list[Any] = (
            raw_metas[0] if raw_metas is not None else [{}] * len(id_list)
        )

        raw_dists = results.get("distances")
        dist_list: list[float] = (
            raw_dists[0] if raw_dists is not None else [1.0] * len(id_list)
        )

        for doc_id, document, raw_meta, distance in zip(
            id_list, doc_list, meta_list, dist_list
        ):
            # Convert cosine distance to similarity: similarity = 1 - distance
            similarity = 1.0 - float(distance)

            # Filter out results below the minimum similarity threshold
            if similarity < MIN_SIMILARITY_SCORE:
                continue

            # Cast to Any so pyright doesn't complain about the wide ChromaDB
            # union type (str | int | float | bool | SparseVector | ...).
            # At runtime these values are always plain Python scalars.
            meta: Any = raw_meta

            def _load_json_list(raw: Any) -> list[str]:
                """Deserialise a JSON string back to a list; return [] on failure."""
                if isinstance(raw, list):
                    return raw
                try:
                    result = json.loads(raw) if raw else []
                    return result if isinstance(result, list) else []
                except Exception:
                    return []

            retrieved.append(
                RetrievedChunk(
                    chunk_id=str(doc_id),
                    pdf_name=str(meta.get("pdf_name", "")),
                    page_number=int(meta.get("page_number", 0)),
                    chunk_index=int(meta.get("chunk_index", 0)),
                    chunk_text=str(document) if document else "",
                    # ── Boolean flags ──────────────────────────────────────────
                    has_diagram=bool(meta.get("has_diagram", False)),
                    has_table=bool(meta.get("has_table", False)),
                    has_equation=bool(meta.get("has_equation", False)),
                    # ── Counts ─────────────────────────────────────────────────
                    diagram_count=int(meta.get("diagram_count", 0)),
                    table_count=int(meta.get("table_count", 0)),
                    equation_count=int(meta.get("equation_count", 0)),
                    # ── Diagram detail lists ────────────────────────────────────
                    diagram_types=_load_json_list(meta.get("diagram_types", "[]")),
                    diagram_descriptions=_load_json_list(
                        meta.get("diagram_descriptions", "[]")
                    ),
                    diagram_labels=_load_json_list(meta.get("diagram_labels", "[]")),
                    diagram_concepts=_load_json_list(
                        meta.get("diagram_concepts", "[]")
                    ),
                    diagram_elements=_load_json_list(
                        meta.get("diagram_elements", "[]")
                    ),
                    diagram_arrows=_load_json_list(meta.get("diagram_arrows", "[]")),
                    diagram_equations=_load_json_list(
                        meta.get("diagram_equations", "[]")
                    ),
                    # ── Page-level prose context ────────────────────────────────
                    layout_description=str(meta.get("layout_description", "")),
                    margin_notes=str(meta.get("margin_notes", "")),
                    # ── Quality ─────────────────────────────────────────────────
                    ocr_confidence=float(meta.get("ocr_confidence", 1.0)),
                    is_low_confidence=bool(meta.get("is_low_confidence", False)),
                    source_label=str(meta.get("source_label", "")),
                    similarity_score=round(similarity, 4),
                )
            )

        # Sort by similarity descending
        retrieved.sort(key=lambda c: c.similarity_score, reverse=True)
        logger.info(
            "Query returned %d chunks above %.2f similarity threshold",
            len(retrieved),
            MIN_SIMILARITY_SCORE,
        )
        return retrieved

    # ── Delete by PDF ────────────────────────────────────────────────────────

    def delete_by_pdf(self, pdf_name: str) -> int:
        """Remove every chunk that belongs to a specific PDF. Returns count deleted."""
        try:
            # First find all IDs that match
            existing = self._collection.get(
                where={"pdf_name": {"$eq": pdf_name}},
                include=[],
            )
            ids_to_delete = existing["ids"] if existing and existing.get("ids") else []

            if not ids_to_delete:
                logger.info(
                    "No chunks found for PDF '%s' – nothing to delete", pdf_name
                )
                return 0

            self._collection.delete(ids=ids_to_delete)
            logger.info("Deleted %d chunks for PDF '%s'", len(ids_to_delete), pdf_name)
            return len(ids_to_delete)
        except Exception as exc:
            logger.error("Failed to delete chunks for PDF '%s': %s", pdf_name, exc)
            raise

    # ── List all PDFs ────────────────────────────────────────────────────────

    def list_pdfs(self) -> list[PDFInfo]:
        """Return a PDFInfo object for every unique PDF currently stored."""
        try:
            all_data = self._collection.get(
                include=["metadatas"],
            )
        except Exception as exc:
            logger.error("Failed to list PDFs from ChromaDB: %s", exc)
            return []

        # Safely extract the metadatas list; it is Optional in ChromaDB's stubs.
        raw_metas = all_data.get("metadatas") if all_data else None
        if not raw_metas:
            return []

        # Aggregate per PDF
        pdf_map: dict[str, dict[str, Any]] = {}

        for raw_meta in raw_metas:
            # Cast to Any for the same reason as in query() above.
            meta: Any = raw_meta
            name: str = str(meta.get("pdf_name", "unknown"))

            if name not in pdf_map:
                pdf_map[name] = {
                    "total_chunks": 0,
                    "pages": set(),
                    "has_low_confidence": False,
                    "earliest_timestamp": str(meta.get("upload_timestamp", "")),
                }

            info = pdf_map[name]
            info["total_chunks"] += 1
            info["pages"].add(int(meta.get("page_number", 0)))

            if bool(meta.get("is_low_confidence", False)):
                info["has_low_confidence"] = True

            ts: str = str(meta.get("upload_timestamp", ""))
            if ts and (
                not info["earliest_timestamp"] or ts < info["earliest_timestamp"]
            ):
                info["earliest_timestamp"] = ts

        results: list[PDFInfo] = []
        for name, info in pdf_map.items():
            results.append(
                PDFInfo(
                    pdf_name=name,
                    total_chunks=info["total_chunks"],
                    pages_processed=len(info["pages"]),
                    upload_timestamp=info["earliest_timestamp"],
                    has_low_confidence_pages=info["has_low_confidence"],
                )
            )

        results.sort(key=lambda p: p.pdf_name)
        return results

    # ── Get raw chunks for a PDF ─────────────────────────────────────────────

    def get_chunks_for_pdf(self, pdf_name: str) -> list[ChunkData]:
        """Return every stored chunk for a given PDF, ordered by page then chunk index."""
        try:
            raw = self._collection.get(
                where={"pdf_name": {"$eq": pdf_name}},
                include=["documents", "metadatas"],
            )
        except Exception as exc:
            logger.error("Failed to fetch chunks for PDF '%s': %s", pdf_name, exc)
            return []

        if not raw:
            return []

        raw_ids = raw.get("ids") or []
        raw_docs = raw.get("documents") or []
        raw_metas = raw.get("metadatas") or []

        chunks: list[ChunkData] = []

        def _load_json_list(raw: Any) -> list[str]:
            if isinstance(raw, list):
                return raw
            try:
                result = json.loads(raw) if raw else []
                return result if isinstance(result, list) else []
            except Exception:
                return []

        for doc_id, document, raw_meta in zip(raw_ids, raw_docs, raw_metas):
            meta: Any = raw_meta

            chunks.append(
                ChunkData(
                    chunk_id=str(doc_id),
                    pdf_name=str(meta.get("pdf_name", "")),
                    page_number=int(meta.get("page_number", 0)),
                    chunk_index=int(meta.get("chunk_index", 0)),
                    chunk_text=str(document) if document else "",
                    # ── Boolean flags ──────────────────────────────────────────
                    has_diagram=bool(meta.get("has_diagram", False)),
                    has_table=bool(meta.get("has_table", False)),
                    has_equation=bool(meta.get("has_equation", False)),
                    # ── Counts ─────────────────────────────────────────────────
                    diagram_count=int(meta.get("diagram_count", 0)),
                    table_count=int(meta.get("table_count", 0)),
                    equation_count=int(meta.get("equation_count", 0)),
                    # ── Diagram detail lists ────────────────────────────────────
                    diagram_types=_load_json_list(meta.get("diagram_types", "[]")),
                    diagram_descriptions=_load_json_list(
                        meta.get("diagram_descriptions", "[]")
                    ),
                    diagram_labels=_load_json_list(meta.get("diagram_labels", "[]")),
                    diagram_concepts=_load_json_list(
                        meta.get("diagram_concepts", "[]")
                    ),
                    diagram_elements=_load_json_list(
                        meta.get("diagram_elements", "[]")
                    ),
                    diagram_arrows=_load_json_list(meta.get("diagram_arrows", "[]")),
                    diagram_equations=_load_json_list(
                        meta.get("diagram_equations", "[]")
                    ),
                    # ── Page-level prose context ────────────────────────────────
                    layout_description=str(meta.get("layout_description", "")),
                    margin_notes=str(meta.get("margin_notes", "")),
                    # ── Quality ─────────────────────────────────────────────────
                    ocr_confidence=float(meta.get("ocr_confidence", 1.0)),
                    is_low_confidence=bool(meta.get("is_low_confidence", False)),
                    source_label=str(meta.get("source_label", "")),
                )
            )

        # Sort by page number, then chunk index
        chunks.sort(key=lambda c: (c.page_number, c.chunk_index))
        logger.info("Retrieved %d chunks for PDF '%s'", len(chunks), pdf_name)
        return chunks
