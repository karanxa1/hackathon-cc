import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from app.config import DATA_DIR
from app.models import ChatMessageModel, ChatSession, ChatSessionSummary

CHATS_DIR = DATA_DIR / "chats"
CHATS_DIR.mkdir(parents=True, exist_ok=True)


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def _get_chat_path(chat_id: str) -> Path:
    return CHATS_DIR / f"{chat_id}.json"


def _save_chat(session: ChatSession):
    path = _get_chat_path(session.id)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(session.model_dump(), f, indent=2)


def create_chat(title: str = "New Chat") -> ChatSession:
    chat_id = str(uuid.uuid4())
    now_str = _utcnow()
    session = ChatSession(
        id=chat_id,
        title=title,
        created_at=now_str,
        updated_at=now_str,
        messages=[],
    )
    _save_chat(session)
    return session


def get_chats() -> list[ChatSessionSummary]:
    summaries = []
    for file_path in CHATS_DIR.glob("*.json"):
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                summaries.append(
                    ChatSessionSummary(
                        id=data.get("id"),
                        title=data.get("title", "New Chat"),
                        created_at=data.get("created_at", data.get("updated_at", "")),
                        updated_at=data.get("updated_at", ""),
                    )
                )
        except Exception:
            pass
    summaries.sort(key=lambda x: x.updated_at, reverse=True)
    return summaries


def get_chat(chat_id: str) -> ChatSession | None:
    path = _get_chat_path(chat_id)
    if not path.exists():
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            # Back-fill created_at for chats saved before this field existed
            if not data.get("created_at"):
                data["created_at"] = data.get("updated_at", "")
            return ChatSession(**data)
    except Exception:
        return None


def delete_chat(chat_id: str) -> bool:
    path = _get_chat_path(chat_id)
    if path.exists():
        try:
            path.unlink()
            return True
        except Exception:
            return False
    return False


def add_message(chat_id: str, message: ChatMessageModel):
    session = get_chat(chat_id)
    if not session:
        return
    session.messages.append(message)
    session.updated_at = _utcnow()
    # Update title from the first user message if it's still the default
    if message.role == "user" and session.title in ("New Chat", ""):
        session.title = message.content[:30] + (
            "..." if len(message.content) > 30 else ""
        )
    _save_chat(session)
