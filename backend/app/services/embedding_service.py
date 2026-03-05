"""Embedding service using Ollama nomic-embed-text-v2-moe:latest model."""

import logging
import time
from typing import Optional

import ollama

from app.config import EMBEDDING_MODEL, OLLAMA_BASE_URL

logger = logging.getLogger(__name__)

MAX_RETRIES = 3
RETRY_DELAY_SECONDS = 1.0


class EmbeddingService:
    """Generates vector embeddings using the Ollama Python SDK with nomic-embed-text-v2-moe:latest."""

    def __init__(self) -> None:
        self.model = EMBEDDING_MODEL
        self.client = ollama.Client(host=OLLAMA_BASE_URL)
        logger.info(
            "EmbeddingService initialized with model=%s at %s",
            self.model,
            OLLAMA_BASE_URL,
        )

    def embed_text(self, text: str) -> list[float]:
        """Embed a single text string and return a list of floats.

        Includes retry logic with up to 3 attempts and a short delay between retries.
        """
        last_exception: Optional[Exception] = None

        for attempt in range(1, MAX_RETRIES + 1):
            try:
                response = self.client.embeddings(
                    model=self.model,
                    prompt=text,
                )
                embedding: list[float] = response["embedding"]
                return embedding
            except Exception as exc:
                last_exception = exc
                logger.warning(
                    "Embedding attempt %d/%d failed: %s",
                    attempt,
                    MAX_RETRIES,
                    str(exc),
                )
                if attempt < MAX_RETRIES:
                    time.sleep(RETRY_DELAY_SECONDS)

        error_msg = (
            f"Failed to generate embedding after {MAX_RETRIES} attempts. "
            f"Last error: {last_exception}"
        )
        logger.error(error_msg)
        raise RuntimeError(error_msg) from last_exception

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        """Embed a list of text strings in batch and return a list of lists of floats.

        Processes each text one at a time in a loop since Ollama does not support
        true batch embedding natively. Each individual embedding call includes
        retry logic.
        """
        embeddings: list[list[float]] = []
        total = len(texts)

        for idx, text in enumerate(texts):
            logger.debug("Embedding batch item %d/%d", idx + 1, total)
            embedding = self.embed_text(text)
            embeddings.append(embedding)

        logger.info("Successfully embedded batch of %d texts", total)
        return embeddings
