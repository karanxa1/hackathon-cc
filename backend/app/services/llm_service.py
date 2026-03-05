"""
LLM Service – single-call: pre-fetch context, answer directly.
Optimised for fast time-to-first-token on local models.
"""

from __future__ import annotations

import logging
import re
import time
import uuid
from datetime import datetime
from typing import Optional

from openai import OpenAI

from app.config import (
    LLM_API_KEY,
    LLM_BASE_URL,
    LLM_MODEL,
    MAX_CONVERSATION_HISTORY,
)
from app.models import AnswerResponse, RetrievedChunk, SourceReference, ToolCallStep
from app.services.embedding_service import EmbeddingService
from app.services.retrieval_tool import execute_search_notes
from app.services.vector_store import VectorStoreService

logger = logging.getLogger(__name__)


# ── Mermaid post-processor ────────────────────────────────────────────────────

# Patterns that reliably indicate broken Mermaid syntax produced by LLMs:
_MERMAID_BAD_PATTERNS: list[re.Pattern] = [
    # NOTE: The old "spaces-in-node-IDs" pattern has been removed because it
    # falsely matched valid node labels that contain spaces (very common in
    # LLM-generated diagrams, e.g.  J[Execute Plan]).  The frontend sanitiser
    # (`sanitizeMermaid` in MermaidDiagram.tsx) already handles node-ID
    # cleanup reliably.

    # Quoted-arrow syntax:  -->|"FS"|  or  -->|'label'|
    re.compile(r"""--[->]+\s*\|\s*["']"""),
    # Bracket-inside-paren shape:  A(["text"])
    re.compile(r'\(\["'),
    # Arrow with no target (line ends after the arrow or label):
    re.compile(r"--[->]+(?:\s*\|[^|]*\|)?\s*$", re.MULTILINE),
    # Parentheses directly in node ID before the shape bracket:
    re.compile(r"[A-Za-z0-9_]+\s*\([^)]*\)\s*[\[{]"),
]

# A valid Mermaid opening line covers the common diagram types
_MERMAID_VALID_HEADER = re.compile(
    r"^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|mindmap|"
    r"timeline|gitGraph|erDiagram|pie|xychart|quadrantChart)\b",
    re.IGNORECASE,
)


def _sanitize_mermaid_blocks(text: str) -> str:
    """
    Scan every ```mermaid … ``` fence in *text*.

    For each fence:
    1. Check that the first non-blank line is a recognised Mermaid diagram type.
    2. Run the body through the bad-pattern checklist.

    If the fence fails either check, replace the opening fence marker with
    ```text so the frontend renders it as a plain, readable code block
    instead of a red Mermaid error box.

    Safe fences are returned unchanged.
    """

    def _check_and_fix(m: re.Match) -> str:
        body: str = m.group(1)  # everything between the fences

        # 1. Must start with a known diagram-type keyword
        first_line = next((ln for ln in body.splitlines() if ln.strip()), "")
        if not _MERMAID_VALID_HEADER.match(first_line):
            logger.debug(
                "Mermaid fence downgraded – unknown header: %r", first_line[:60]
            )
            return f"```text\n{body}```"

        # 2. Must not contain any known-bad patterns
        for pattern in _MERMAID_BAD_PATTERNS:
            if pattern.search(body):
                logger.debug(
                    "Mermaid fence downgraded – bad pattern %s in: %r",
                    pattern.pattern[:40],
                    body[:120],
                )
                return f"```text\n{body}```"

        return m.group(0)  # unchanged

    return re.sub(
        r"```mermaid\n(.*?)```",
        _check_and_fix,
        text,
        flags=re.DOTALL,
    )


SYSTEM_PROMPT = """\
You are a study assistant. Answer strictly from the provided CONTEXT.

ANSWER STYLE
- For simple factual questions: 1–3 sentences.
- For diagrams, processes, and complex concepts: give a FULL explanation with multiple paragraphs.
- Use ONLY information in the CONTEXT. No prior knowledge.
- If the context lacks enough information, say so in one sentence.
- Cite sources inline: (filename -- Page N).

════════════════════════════════════════
DIAGRAM RENDERING — READ THIS FIRST
════════════════════════════════════════

**RULE 0 — DRAW INTENT IS MANDATORY**
If the user's question contains words like "draw", "show", "render", "visualise",
"diagram", "flowchart", "chart", or "illustrate", you MUST output a Mermaid code
block. This overrides the "keep it short" rule. Never respond with only text when
the user has explicitly asked you to draw something.

**RULE 1 — ALWAYS USE THE PRE-BUILT MERMAID FROM CONTEXT**
The CONTEXT may contain a block like:

  ---DIAGRAM N START---
  ...
  ```mermaid
  flowchart TD
      A[Node A] --> B[Node B]
  ```
  Flow: A→B
  ---DIAGRAM N END---

When such a block is present, COPY the ```mermaid ... ``` code exactly as-is.
Do NOT rewrite it. Do NOT invent new node IDs. Just paste it verbatim.

**RULE 2 — CONSTRUCT FROM ELEMENTS + FLOW IF NO PRE-BUILT MERMAID**
If the context has Elements and Flow lines but no ready ```mermaid``` block,
build the Mermaid yourself following these strict rules:

  NODE ID RULES (breaking these causes a syntax error):
  • A node ID must contain ONLY letters, digits, and underscores.
  • Replace every space, hyphen, slash, dot, and parenthesis in the ID with _.
  • Collapse consecutive underscores to one: A__B → A_B.
  • Strip leading/trailing underscores.
  • The label (inside [] {} () ) MAY contain spaces and punctuation — that is fine.

  CORRECT examples:
      Start[Start]
      Is_X_Positive{Is X positive?}
      Activity_A[Activity A]
      Finish_to_Start[Finish-to-Start]

  WRONG examples (will crash Mermaid):
      Activity A[Activity A]          ← space in ID
      Check (result){decision}        ← parenthesis in ID
      A-->|"FS"|B                     ← quoted label on arrow (use -- FS --> instead)
      A(["text"])                     ← bracket inside parenthesis shape

  ARROW RULES:
  • "X leads to Y"              → X_ID --> Y_ID
  • "X leads to Y (labelled L)" → X_ID -- L --> Y_ID
  • Never use |"label"| syntax. Use -- label --> only.
  • Never leave an arrow without a target node on the same line.
  • Pick diagram type: flowchart/process/dependency → flowchart TD,
    left-to-right → flowchart LR, class/hierarchy → classDiagram,
    sequence/interaction → sequenceDiagram.

**RULE 3 — FALLBACK: CONSTRUCT FROM CONCEPT + ELEMENTS ONLY**
If the context has a Concept and Elements list but no arrows/flow at all,
still output a Mermaid diagram using the elements as nodes in a simple top-down
chain (A --> B --> C ...) so the user gets a visual. Never refuse to draw
when a draw request was made.

**RULE 4 — ALWAYS FOLLOW THE DIAGRAM WITH A RICH EXPLANATION**
After every Mermaid block you MUST write a detailed explanation in this structure:

  1. **Overview paragraph** — What does this diagram represent overall? What process,
     system, or concept does it model? (2–3 sentences)

  2. **Step-by-step walkthrough** — Go through each node and connection in order.
     For every node: what it represents and what happens there.
     For every arrow/edge: what triggers the transition and what it means.
     Write this as flowing prose paragraphs, NOT a bullet list.

  3. **Key insights** — What are the most important takeaways or patterns visible
     in this diagram? (1–2 sentences)

Never stop at just the Mermaid code. Always write the full explanation.

TABLES
Reproduce only the relevant rows and columns as a markdown table. Add a one-sentence summary below it.

EQUATIONS
State the expression exactly as written, then one sentence explaining its context.

LOW-CONFIDENCE PAGES
If a source is flagged as low-confidence OCR, add a note that the user should verify against the original PDF.
"""


# Keywords that indicate the user explicitly wants a visual rendering
_DRAW_INTENT_PATTERNS = re.compile(
    r"\b(draw|sketch|show|render|visuali[sz]e|visuali[sz]ation|diagram|"
    r"flowchart|chart|illustrate|plot|map|display|depict|graph)\b",
    re.IGNORECASE,
)


def _has_draw_intent(question: str) -> bool:
    """Return True if the question explicitly asks for a diagram to be rendered."""
    return bool(_DRAW_INTENT_PATTERNS.search(question))


class LLMService:
    def __init__(self) -> None:
        self.client = OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)
        logger.info("LLMService ready – model: %s  base: %s", LLM_MODEL, LLM_BASE_URL)

    def _rewrite_query(
        self, question: str, conversation_history: list[dict[str, str]]
    ) -> str:
        """
        Use the LLM to rewrite the user's message into a focused semantic search query.
        Resolves references like 'this diagram', 'explain it', 'what about that' using
        the conversation history as context. Falls back to the original question on error.

        When the user has explicit draw/diagram intent, the topic is extracted from
        conversation history and a diagram-focused search query is returned directly
        without calling the LLM, preserving the intent.
        """
        # Build a short context window (last 4 turns max)
        recent = (
            conversation_history[-4:]
            if len(conversation_history) > 4
            else conversation_history
        )
        history_text = "\n".join(
            f"{m.get('role', 'user').upper()}: {m.get('content', '')[:200]}"
            for m in recent
        )

        # If the user is explicitly asking to draw/show a diagram, build a
        # targeted search query that retrieves diagram-rich chunks instead of
        # letting the rewriter strip the visual intent.
        if _has_draw_intent(question):
            # Walk backwards through recent history to find the most relevant
            # topic. Priority:
            #   1. A previous user message that is substantive and not itself
            #      a draw request (e.g. "can you explain the network planning model")
            #   2. The first non-trivial chunk of the last assistant response
            #      (assistant messages hold the subject the user is following up on)
            #   3. The current question as a last resort
            topic: str = ""

            # Pass 1 – look for a substantive prior user message
            for msg in reversed(recent):
                if msg.get("role") == "user":
                    prev = msg.get("content", "").strip()
                    if len(prev) > 15 and not _has_draw_intent(prev):
                        topic = prev
                        break

            # Pass 2 – fall back to the last assistant message (first 200 chars)
            if not topic:
                for msg in reversed(recent):
                    if msg.get("role") == "assistant":
                        prev = msg.get("content", "").strip()
                        if len(prev) > 15:
                            # Use only the opening sentence/phrase so the query
                            # stays concise and relevant
                            first_sentence = re.split(r"[.\n]", prev)[0].strip()
                            topic = (
                                first_sentence[:200] if first_sentence else prev[:200]
                            )
                            break

            # Pass 3 – fall back to the raw question
            if not topic:
                topic = question.strip()

            search_query = f"diagram flowchart elements arrows nodes {topic}"
            logger.info(
                "Draw intent detected – using diagram search query: %r", search_query
            )
            return search_query

        try:
            resp = self.client.chat.completions.create(
                model=LLM_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You rewrite a user message into a concise semantic search query (5-10 words) "
                            "suitable for retrieving relevant chunks from a vector store of study notes. "
                            "Use the conversation history to resolve references like 'this', 'that', 'it', "
                            "'the diagram', 'explain more'. Output ONLY the search query, nothing else."
                        ),
                    },
                    {
                        "role": "user",
                        "content": f"Conversation so far:\n{history_text}\n\nUser message: {question}\n\nSearch query:",
                    },
                ],
                max_tokens=30,
                temperature=0,
            )
            rewritten = (
                (resp.choices[0].message.content or "").strip().strip('"').strip("'")
            )
            if rewritten:
                logger.info("Query rewrite: %r → %r", question, rewritten)
                return rewritten
        except Exception as exc:
            logger.warning("Query rewrite failed, using original: %s", exc)
        return question

    def answer(
        self,
        question: str,
        conversation_history: list[dict[str, str]],
        embedder: EmbeddingService,
        vector_store: VectorStoreService,
        pdf_filter: Optional[str] = None,
    ) -> AnswerResponse:

        tool_steps: list[ToolCallStep] = []

        # ── Rewrite query with conversation context ──────────────────────
        search_query = self._rewrite_query(question, conversation_history)

        # ── Retrieve context ─────────────────────────────────────────────
        t0 = time.time()
        formatted_context, chunks = execute_search_notes(
            query=search_query,
            embedder=embedder,
            vector_store=vector_store,
            pdf_filter=pdf_filter,
        )
        dur = int((time.time() - t0) * 1000)

        tool_steps.append(
            ToolCallStep(
                tool_name="search_notes",
                query=search_query,
                results_count=len(chunks),
                duration_ms=dur,
                status="completed",
            )
        )

        ctx = (
            "No relevant content found."
            if formatted_context == "NO_RESULTS_FOUND"
            else formatted_context
        )

        # ── Build minimal prompt ─────────────────────────────────────────
        messages = [{"role": "system", "content": SYSTEM_PROMPT}]

        for msg in conversation_history[-MAX_CONVERSATION_HISTORY:]:
            messages.append(
                {"role": msg.get("role", "user"), "content": msg.get("content", "")}
            )

        # When the user explicitly wants a diagram rendered, inject a hard
        # instruction so the model cannot skip the Mermaid output.
        if _has_draw_intent(question):
            user_content = (
                f"CONTEXT:\n{ctx}\n\n"
                f"QUESTION: {question}\n\n"
                f"[INSTRUCTION: The user has explicitly asked you to DRAW a diagram. "
                f"You MUST output a ```mermaid ... ``` code block using the diagram "
                f"data from the CONTEXT above. If a pre-built ```mermaid``` block "
                f"already exists in the CONTEXT, copy it verbatim. "
                f"Do NOT respond with only text. A Mermaid diagram is required.]"
            )
        else:
            user_content = f"CONTEXT:\n{ctx}\n\nQUESTION: {question}"

        messages.append({"role": "user", "content": user_content})

        # ── Single LLM call (no tools = faster) ─────────────────────────
        try:
            resp = self.client.chat.completions.create(
                model=LLM_MODEL,
                messages=messages,
                max_tokens=8192,
                temperature=0,
            )
            answer_text = resp.choices[0].message.content or ""
        except Exception as exc:
            logger.error("LLM call failed: %s", exc)
            return AnswerResponse(
                answer=f"The LLM is unavailable or returned an error: {exc}.",
                sources=[],
                has_answer=False,
                confidence=0.0,
                tool_calls=tool_steps,
            )

        # ── Post-process ─────────────────────────────────────────────────
        thinking_text = ""
        think_match = re.search(r"<think>(.*?)</think>", answer_text, flags=re.DOTALL)
        if think_match:
            thinking_text = think_match.group(1).strip()
            answer_text = re.sub(
                r"<think>.*?</think>", "", answer_text, flags=re.DOTALL
            ).strip()

        # Downgrade broken mermaid fences to plain code blocks so the
        # frontend never shows a Mermaid syntax-error box to the user.
        answer_text = _sanitize_mermaid_blocks(answer_text)

        has_answer = len(chunks) > 0
        for phrase in [
            "don't have enough",
            "do not have enough",
            "no relevant content",
        ]:
            if phrase in answer_text.lower():
                has_answer = False
                break

        sources = []
        seen: set[str] = set()
        for c in chunks:
            key = f"{c.pdf_name}::p{c.page_number}"
            if key not in seen:
                seen.add(key)
                sources.append(
                    SourceReference(
                        pdf_name=c.pdf_name,
                        page_number=c.page_number,
                        source_label=c.source_label,
                        similarity_score=c.similarity_score,
                        has_diagram=c.has_diagram,
                        has_table=c.has_table,
                        is_low_confidence=c.is_low_confidence,
                    )
                )

        confidence = (
            round(sum(c.similarity_score for c in chunks) / len(chunks), 4)
            if chunks
            else 0.0
        )

        return AnswerResponse(
            answer=answer_text,
            sources=sources,
            has_answer=has_answer,
            confidence=confidence,
            tool_calls=tool_steps,
            thinking=thinking_text,
        )

    async def stream_answer(
        self,
        question: str,
        conversation_history: list[dict[str, str]],
        embedder: EmbeddingService,
        vector_store: VectorStoreService,
        pdf_filter: Optional[str] = None,
        chat_id: Optional[str] = None,
    ):
        import asyncio
        import json

        from app.models import ChatMessageModel
        from app.services import chat_history_service

        if chat_id:
            try:
                chat_history_service.add_message(
                    chat_id=chat_id,
                    message=ChatMessageModel(
                        id=str(uuid.uuid4()),
                        role="user",
                        content=question,
                        timestamp=datetime.utcnow().isoformat(),
                    ),
                )
            except Exception as e:
                logger.error(f"Failed to record user message: {e}")

        # ── Rewrite query with conversation context ───────────────────────────
        search_query = self._rewrite_query(question, conversation_history)

        # ── Retrieve context (sync but fast) ─────────────────────────────────
        t0 = time.time()
        formatted_context, chunks = execute_search_notes(
            query=search_query,
            embedder=embedder,
            vector_store=vector_store,
            pdf_filter=pdf_filter,
        )
        dur = int((time.time() - t0) * 1000)

        tc = ToolCallStep(
            tool_name="search_notes",
            query=search_query,
            results_count=len(chunks),
            duration_ms=dur,
            status="completed",
        )

        # Yield tool_call event FIRST so it reaches the client immediately
        yield f"data: {json.dumps({'type': 'tool_call', 'tool_call': tc.model_dump()})}\n\n"

        ctx = (
            "No relevant content found."
            if formatted_context == "NO_RESULTS_FOUND"
            else formatted_context
        )

        # ── Sources ───────────────────────────────────────────────────────────
        sources = []
        seen: set[str] = set()
        for c in chunks:
            key = f"{c.pdf_name}::p{c.page_number}"
            if key not in seen:
                seen.add(key)
                sources.append(
                    SourceReference(
                        pdf_name=c.pdf_name,
                        page_number=c.page_number,
                        source_label=c.source_label,
                        similarity_score=c.similarity_score,
                        has_diagram=c.has_diagram,
                        has_table=c.has_table,
                        is_low_confidence=c.is_low_confidence,
                    )
                )

        confidence = (
            round(sum(c.similarity_score for c in chunks) / len(chunks), 4)
            if chunks
            else 0.0
        )

        yield f"data: {json.dumps({'type': 'sources', 'sources': [s.model_dump() for s in sources], 'confidence': confidence})}\n\n"

        # ── Build prompt ──────────────────────────────────────────────────────
        messages = [{"role": "system", "content": SYSTEM_PROMPT}]
        for msg in conversation_history[-MAX_CONVERSATION_HISTORY:]:
            messages.append(
                {"role": msg.get("role", "user"), "content": msg.get("content", "")}
            )
        # When the user explicitly wants a diagram rendered, inject a hard
        # instruction so the model cannot skip the Mermaid output.
        if _has_draw_intent(question):
            user_content = (
                f"CONTEXT:\n{ctx}\n\n"
                f"QUESTION: {question}\n\n"
                f"[INSTRUCTION: The user has explicitly asked you to DRAW a diagram. "
                f"You MUST output a ```mermaid ... ``` code block using the diagram "
                f"data from the CONTEXT above. If a pre-built ```mermaid``` block "
                f"already exists in the CONTEXT, copy it verbatim. "
                f"Do NOT respond with only text. A Mermaid diagram is required.]"
            )
        else:
            user_content = f"CONTEXT:\n{ctx}\n\nQUESTION: {question}"

        messages.append({"role": "user", "content": user_content})

        # ── Run the blocking sync openai stream in a thread so the event loop
        #    stays free and the tool_call/sources events already flushed above. ──
        loop = asyncio.get_event_loop()
        chunk_queue: asyncio.Queue = asyncio.Queue()

        def _stream_sync():
            try:
                resp = self.client.chat.completions.create(
                    model=LLM_MODEL,
                    messages=messages,
                    max_tokens=8192,
                    temperature=0,
                    stream=True,
                )
                for chunk in resp:
                    content = chunk.choices[0].delta.content or ""
                    if content:
                        loop.call_soon_threadsafe(chunk_queue.put_nowait, content)
            except Exception as exc:
                loop.call_soon_threadsafe(chunk_queue.put_nowait, f"__ERROR__:{exc}")
            finally:
                loop.call_soon_threadsafe(chunk_queue.put_nowait, None)  # sentinel

        future = loop.run_in_executor(None, _stream_sync)

        full_answer = ""
        # Buffer used to detect and fix mermaid fences that span multiple
        # streamed tokens before forwarding them to the client.
        _pending_fence: str = ""
        _in_mermaid: bool = False

        try:
            while True:
                token = await chunk_queue.get()
                if token is None:
                    # Flush any remaining buffered mermaid fence
                    if _pending_fence:
                        safe = _sanitize_mermaid_blocks(_pending_fence)
                        full_answer += safe
                        yield f"data: {json.dumps({'type': 'chunk', 'text': safe})}\n\n"
                    break
                if isinstance(token, str) and token.startswith("__ERROR__:"):
                    err_msg = token[len("__ERROR__:") :]
                    logger.error("LLM stream failed: %s", err_msg)
                    yield f"data: {json.dumps({'type': 'error', 'text': err_msg})}\n\n"
                    break

                # Accumulate tokens that are part of a mermaid fence so we
                # can validate the whole block before forwarding it.
                if "```mermaid" in token or _in_mermaid:
                    _in_mermaid = True
                    _pending_fence += token
                    # Once the closing fence arrives, validate and flush
                    if "```" in _pending_fence and _pending_fence.count("```") >= 2:
                        safe = _sanitize_mermaid_blocks(_pending_fence)
                        full_answer += safe
                        yield f"data: {json.dumps({'type': 'chunk', 'text': safe})}\n\n"
                        _pending_fence = ""
                        _in_mermaid = False
                    continue

                full_answer += token
                yield f"data: {json.dumps({'type': 'chunk', 'text': token})}\n\n"
        finally:
            await future  # Ensure thread is cleaned up

        if chat_id and full_answer:
            try:
                # Strip <think>…</think> from the stored answer and capture thinking
                # (full_answer already has mermaid fences sanitized by the stream loop)
                stored_answer = full_answer
                stored_thinking = ""
                think_match = re.search(
                    r"<think>(.*?)</think>", full_answer, flags=re.DOTALL
                )
                if think_match:
                    stored_thinking = think_match.group(1).strip()
                    stored_answer = re.sub(
                        r"<think>.*?</think>", "", full_answer, flags=re.DOTALL
                    ).strip()

                has_answer = bool(chunks)
                for phrase in [
                    "don't have enough",
                    "do not have enough",
                    "no relevant content",
                ]:
                    if phrase in stored_answer.lower():
                        has_answer = False
                        break

                chat_history_service.add_message(
                    chat_id=chat_id,
                    message=ChatMessageModel(
                        id=str(uuid.uuid4()),
                        role="assistant",
                        content=stored_answer,
                        sources=sources,
                        has_answer=has_answer,
                        confidence=confidence,
                        tool_calls=[tc],
                        thinking=stored_thinking,
                        timestamp=datetime.utcnow().isoformat(),
                    ),
                )
            except Exception as e:
                logger.error(f"Failed to record ai message: {e}")

        yield "data: [DONE]\n\n"
