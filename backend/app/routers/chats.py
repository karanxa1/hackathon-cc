from typing import List

from fastapi import APIRouter, HTTPException

from app.models import ChatSession, ChatSessionSummary, CreateChatRequest
from app.services import chat_history_service

router = APIRouter(prefix="/chats", tags=["chats"])


@router.post("", response_model=ChatSession)
async def create_chat(request: CreateChatRequest):
    return chat_history_service.create_chat(request.title)


@router.get("", response_model=List[ChatSessionSummary])
async def get_chats():
    return chat_history_service.get_chats()


@router.get("/{chat_id}", response_model=ChatSession)
async def get_chat(chat_id: str):
    session = chat_history_service.get_chat(chat_id)
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    return session


@router.delete("/{chat_id}")
async def delete_chat(chat_id: str):
    success = chat_history_service.delete_chat(chat_id)
    if not success:
        raise HTTPException(status_code=404, detail="Chat session not found or could not be deleted")
    return {"status": "success"}
