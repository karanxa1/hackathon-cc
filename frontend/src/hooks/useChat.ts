import { useState, useCallback, useRef, useEffect } from "react";
import type { ChatMessage, ConversationMessage } from "../types";
import { streamQuestion, getChatHistory, createChat } from "../api/client";

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

interface UseChatReturn {
  messages: ChatMessage[];
  isLoading: boolean;
  liveSearchQuery: string | null;
  pdfFilter: string | null;
  setPdfFilter: (filter: string | null) => void;
  sendMessage: (
    content: string,
    onChatCreated?: (chatId: string) => void,
  ) => Promise<string | void>;
  clearMessages: () => void;
  error: string | null;
}

export function useChat(chatId?: string | null): UseChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [liveSearchQuery, setLiveSearchQuery] = useState<string | null>(null);
  const [pdfFilter, setPdfFilter] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // When we just created a chat and navigate to its URL, skip re-fetching
  // so the live streaming state (tool calls, thinking, sources) isn't lost.
  const skipFetchRef = useRef<string | null>(null);

  // Load chat history when chatId changes
  useEffect(() => {
    if (chatId) {
      if (skipFetchRef.current === chatId) {
        skipFetchRef.current = null;
        return;
      }
      setIsLoading(true);
      getChatHistory(chatId)
        .then((session) => {
          // Coerce timestamp strings → Date objects so the rest of the UI
          // never has to handle the string/Date union after a reload.
          const hydrated = (session.messages || []).map((m) => ({
            ...m,
            timestamp:
              m.timestamp instanceof Date
                ? m.timestamp
                : new Date(m.timestamp as string),
          }));
          setMessages(hydrated);
          setError(null);
        })
        .catch((err) => {
          setError(err.message || "Failed to load chat history");
        })
        .finally(() => {
          setIsLoading(false);
        });
    } else {
      setMessages([]);
    }
  }, [chatId]);

  // Keep a ref to the current messages so the async sendMessage always
  // has access to the latest list without needing it in the dependency array.
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;

  const sendMessage = useCallback(
    async (content: string, onChatCreated?: (chatId: string) => void) => {
      if (!content.trim() || isLoading) return;

      setError(null);
      let newChatId: string | undefined;

      // 1. Append the user message to state
      const userMessage: ChatMessage = {
        id: generateId(),
        role: "user",
        content: content.trim(),
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, userMessage]);

      // 2. Build the conversation_history from the existing messages (before this one)
      // Only keep the last few exchanges as context
      const currentMessages = messagesRef.current;
      const conversationHistory: ConversationMessage[] = currentMessages.map(
        (msg) => ({
          role: msg.role,
          content: msg.content,
        }),
      );

      // 3. Call the backend
      setIsLoading(true);

      setLiveSearchQuery(null);

      try {
        let activeChatId = chatId;
        if (!activeChatId) {
          const title =
            content.trim().substring(0, 30) +
            (content.length > 30 ? "..." : "");
          const newSession = await createChat({ title });
          activeChatId = newSession.id;
          newChatId = activeChatId;
          // Mark this ID so the useEffect won't re-fetch and overwrite streaming state
          skipFetchRef.current = activeChatId;
          if (onChatCreated) {
            onChatCreated(activeChatId);
          }
        }

        // 4. Create an empty placeholder message
        const assistantId = generateId();
        let assistantMessage: ChatMessage = {
          id: assistantId,
          role: "assistant",
          content: "",
          sources: [],
          has_answer: true,
          confidence: 0,
          tool_calls: [],
          thinking: "",
          timestamp: new Date(),
        };

        setMessages((prev) => [...prev, assistantMessage]);

        // 5. Stream the response
        let rawContent = "";

        await streamQuestion(
          {
            question: content.trim(),
            conversation_history: conversationHistory,
            pdf_filter: pdfFilter,
            chat_id: activeChatId || undefined,
          },
          (event) => {
            if (event.type === "tool_call") {
              // Surface the search query so TypingIndicator can show it live
              setLiveSearchQuery(event.tool_call?.query ?? null);
              assistantMessage = {
                ...assistantMessage,
                tool_calls: [
                  ...(assistantMessage.tool_calls || []),
                  event.tool_call,
                ],
              };
            } else if (event.type === "sources") {
              assistantMessage = {
                ...assistantMessage,
                sources: event.sources,
                confidence: event.confidence,
              };
            } else if (event.type === "chunk") {
              rawContent += event.text;

              // Extract thinking logic
              let displayContent = rawContent;
              let thinkingText = "";

              const closedThinkMatch = rawContent.match(
                /<think>([\s\S]*?)<\/think>/,
              );
              if (closedThinkMatch) {
                thinkingText = closedThinkMatch[1].trim();
                displayContent = rawContent
                  .replace(/<think>[\s\S]*?<\/think>/, "")
                  .trim();
              } else {
                const openThinkMatch = rawContent.match(/<think>([\s\S]*)/);
                if (openThinkMatch) {
                  thinkingText = openThinkMatch[1].trim();
                  displayContent = rawContent
                    .replace(/<think>[\s\S]*/, "")
                    .trim();
                }
              }

              // Also check for "no answer" patterns in displayContent
              let hasAnswer = true;
              const lowerContent = displayContent.toLowerCase();
              if (
                lowerContent.includes("don't have enough") ||
                lowerContent.includes("do not have enough") ||
                lowerContent.includes("no relevant content") ||
                displayContent.startsWith("I don't") ||
                displayContent.startsWith("I could not") ||
                displayContent.startsWith("I'm sorry")
              ) {
                hasAnswer = false;
              }

              assistantMessage = {
                ...assistantMessage,
                content: displayContent,
                thinking: thinkingText,
                has_answer: hasAnswer,
              };
            } else if (event.type === "error") {
              assistantMessage = {
                ...assistantMessage,
                content: event.text,
                has_answer: false,
              };
            }

            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? assistantMessage : m)),
            );
          },
        );
      } catch (err: unknown) {
        let errorContent =
          "Failed to get a response. Please check that the backend is running.";

        if (err instanceof Error) {
          // Axios errors have a response property
          const axiosErr = err as { response?: { data?: { detail?: string } } };
          if (axiosErr.response?.data?.detail) {
            errorContent = axiosErr.response.data.detail;
          } else if (err.message) {
            errorContent = err.message;
          }
        }

        setError(errorContent);

        // Still append an error message to the chat so the user sees it inline
        const errorMessage: ChatMessage = {
          id: generateId(),
          role: "assistant",
          content: errorContent,
          has_answer: false,
          confidence: 0,
          timestamp: new Date(),
        };

        setMessages((prev) => [...prev, errorMessage]);
      } finally {
        setIsLoading(false);
        setLiveSearchQuery(null);
      }
      return newChatId;
    },
    [isLoading, pdfFilter, chatId],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
    setLiveSearchQuery(null);
  }, []);

  return {
    messages,
    isLoading,
    liveSearchQuery,
    pdfFilter,
    setPdfFilter,
    sendMessage,
    clearMessages,
    error,
  };
}
