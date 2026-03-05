import { useState, useCallback } from "react";
import { getChats, createChat, deleteChat } from "../api/client";
import type { ChatSessionSummary, ChatSession } from "../types";

export function useChats() {
  const [chats, setChats] = useState<ChatSessionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchChats = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getChats();
      setChats(data);
    } catch (err: any) {
      setError(err.message || "Failed to load chats");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const createNewChat = useCallback(async (initialMessage?: string): Promise<ChatSession | null> => {
    try {
      const title = initialMessage
        ? initialMessage.substring(0, 40) + (initialMessage.length > 40 ? "..." : "")
        : "New Chat";
      const data = await createChat({ title });
      await fetchChats();
      return data;
    } catch (err: any) {
      setError(err.message || "Failed to create chat");
      return null;
    }
  }, [fetchChats]);

  const removeChat = useCallback(async (chatId: string) => {
    try {
      await deleteChat(chatId);
      await fetchChats(); // Refresh the list
      return true;
    } catch (err: any) {
      setError(err.message || "Failed to delete chat");
      return false;
    }
  }, [fetchChats]);

  return {
    chats,
    isLoading,
    error,
    fetchChats,
    createNewChat,
    removeChat,
  };
}
