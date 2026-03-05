import { Bot, Search } from "lucide-react";

interface Props {
  searchQuery?: string;
}

export default function TypingIndicator({ searchQuery }: Props) {
  return (
    <div className="flex items-start gap-3 animate-fade-in py-2">
      <div className="glass-icon h-8 w-8 flex-shrink-0 self-start">
        <Bot className="relative h-4 w-4 text-primary-600 dark:text-emerald-400" />
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        {/* Live search indicator — shown as soon as the tool_call event arrives */}
        {searchQuery ? (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] bg-primary-50 border border-primary-100 dark:bg-emerald-500/[0.06] dark:border-emerald-500/15 animate-fade-in">
            <Search className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0 animate-pulse" />
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              Searching notes
            </span>
            <span
              className="text-surface-500 dark:text-white/40 truncate max-w-[220px]"
              title={searchQuery}
            >
              "{searchQuery}"
            </span>
          </div>
        ) : null}

        {/* Animated dots bubble */}
        <div className="message-bubble-assistant inline-flex items-center gap-2 py-2.5 px-4">
          <div className="flex items-center gap-1.5">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
          <span className="text-xs font-medium text-surface-400 dark:text-white/30 ml-1">
            {searchQuery ? "Generating answer…" : "Thinking…"}
          </span>
        </div>
      </div>
    </div>
  );
}
