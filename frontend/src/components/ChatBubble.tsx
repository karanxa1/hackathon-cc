import type { ChatMessage, ToolCallStep, SourceReference } from "../types";
import {
  Bot,
  User,
  FileText,
  TriangleAlert,
  Grid3x3,
  CircleDot,
  Search,
  CheckCircle2,
  Clock,
  BrainCircuit,
  ChevronDown,
  BookOpen,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import MermaidDiagram from "./MermaidDiagram";

interface Props {
  message: ChatMessage;
}

/** Custom renderer — strips raw markdown symbols, renders as clean HTML */
const mdComponents: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
  h1: ({ children }) => <p className="font-bold text-base mb-1">{children}</p>,
  h2: ({ children }) => <p className="font-semibold mb-1">{children}</p>,
  h3: ({ children }) => <p className="font-semibold text-sm mb-1">{children}</p>,
  ul: ({ children }) => (
    <ul className="mb-2 space-y-0.5 pl-4 list-none">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 space-y-0.5 pl-4 list-decimal">{children}</ol>
  ),
  li: ({ children }) => (
    <li className="leading-relaxed flex gap-1.5 items-baseline">
      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-current flex-shrink-0 opacity-50" />
      <span>{children}</span>
    </li>
  ),
  strong: ({ children }) => (
    <span className="font-semibold text-surface-900 dark:text-white">{children}</span>
  ),
  em: ({ children }) => <span className="italic">{children}</span>,
  code: ({ className, children }) => {
    const language = /language-(\w+)/.exec(className || "")?.[1] ?? "";
    const codeStr = String(children).replace(/\n$/, "");

    // Direct match: proper ```mermaid fence
    if (language === "mermaid") {
      return <MermaidDiagram code={codeStr} />;
    }

    // Fallback: content starts with "mermaid\n" (LLM put word on its own line)
    // or content starts with a known diagram keyword (fence lost its language tag)
    const mermaidKeywords = /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|mindmap|timeline|gitGraph|erDiagram|pie|xychart|quadrantChart)\b/i;
    const trimmed = codeStr.trimStart();

    if (trimmed.startsWith("mermaid\n") || trimmed.startsWith("mermaid\r\n")) {
      // Strip the leading "mermaid" line and render the rest
      const mermaidCode = trimmed.replace(/^mermaid\s*\n/, "").trim();
      if (mermaidCode && mermaidKeywords.test(mermaidCode)) {
        return <MermaidDiagram code={mermaidCode} />;
      }
    }

    // Content itself is a mermaid diagram (fence had no language or was "text")
    if ((!language || language === "text") && mermaidKeywords.test(trimmed)) {
      return <MermaidDiagram code={trimmed} />;
    }

    // Inline code (no className means inline)
    if (!className) {
      return (
        <code className="px-1.5 py-0.5 rounded bg-surface-100 dark:bg-white/10 font-mono text-[12px] text-primary-700 dark:text-emerald-300">
          {children}
        </code>
      );
    }
    // Fenced code block — rendered inside <pre>, keep raw <code>
    return <code className={className}>{children}</code>;
  },
  pre: ({ children }) => {
    // react-markdown v10 wraps fenced code blocks in <pre><code>...</code></pre>.
    // Our `code` component returns <MermaidDiagram> for mermaid blocks, but
    // react-markdown may still wrap it in <pre>, hiding the rendered diagram.
    // We need to detect mermaid blocks here and pass through directly.

    const child = Array.isArray(children) ? children[0] : children;

    if (child && typeof child === "object" && "props" in child) {
      const childProps = (child as any).props;
      const childType = (child as any).type;

      // Case 1: code component already returned a MermaidDiagram
      if (childType === MermaidDiagram) {
        return <>{child}</>;
      }

      // Case 2: The child is a <code> with language-mermaid className
      // (react-markdown may pass the element before our code component runs)
      const childClass = childProps?.className || "";
      if (/language-mermaid/i.test(childClass)) {
        const rawCode = String(childProps?.children || "").replace(/\n$/, "");
        return <MermaidDiagram code={rawCode} />;
      }

      // Case 3: The child's rendered content contains mermaid keywords
      // This handles cases where the language tag was lost
      const rawText = String(childProps?.children || "").trimStart();
      const mermaidKeywords = /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|mindmap|timeline|gitGraph|erDiagram|pie|xychart|quadrantChart)\b/i;

      // Check if content starts with "mermaid\n" (LLM puts word on its own line)
      if (rawText.startsWith("mermaid\n") || rawText.startsWith("mermaid\r\n")) {
        const mermaidCode = rawText.replace(/^mermaid\s*\n/, "").trim();
        if (mermaidCode && mermaidKeywords.test(mermaidCode)) {
          return <MermaidDiagram code={mermaidCode} />;
        }
      }

      // Direct keyword match
      if (mermaidKeywords.test(rawText)) {
        return <MermaidDiagram code={rawText.replace(/\n$/, "")} />;
      }
    }

    return (
      <pre className="my-2 p-3 rounded-xl bg-surface-800 dark:bg-black/80 text-surface-100 text-xs font-mono overflow-x-auto">
        {children}
      </pre>
    );
  },
  hr: () => <hr className="my-3 border-surface-200 dark:border-white/10" />,
  blockquote: ({ children }) => (
    <blockquote className="pl-3 border-l-2 border-primary-300 dark:border-emerald-500/40 text-surface-600 dark:text-white/60 italic mb-2">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3 w-full overflow-x-auto rounded border border-surface-200 dark:border-white/10">
      <table className="w-full text-left text-[13px] whitespace-nowrap">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-surface-100 dark:bg-white/5 border-b border-surface-200 dark:border-white/10">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-surface-200 dark:divide-white/10">{children}</tbody>,
  tr: ({ children }) => <tr className="hover:bg-surface-50 dark:hover:bg-white/[0.02] transition-colors">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-2 font-semibold text-surface-900 dark:text-gray-100">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 text-surface-700 dark:text-gray-300">{children}</td>,
};

function ToolCallChips({ toolCalls }: { toolCalls: ToolCallStep[] }) {
  return (
    <details className="mb-2 group" open>
      <summary className="cursor-pointer flex items-center gap-2 text-[11px] font-medium opacity-60 hover:opacity-100 transition-opacity list-none select-none mb-1.5">
        <Search className="h-3.5 w-3.5" />
        <span>
          {toolCalls.length} tool call{toolCalls.length !== 1 ? "s" : ""}
        </span>
        <ChevronDown className="h-3 w-3 ml-auto group-open:rotate-180 transition-transform" />
      </summary>
      <div className="space-y-1">
        {toolCalls.map((tc, i) => (
          <div
            key={i}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] bg-primary-50 border border-primary-100 dark:bg-emerald-500/[0.06] dark:border-emerald-500/15"
          >
            <Search className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0" />
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {tc.tool_name === "search_notes" ? "Searched notes" : tc.tool_name}
            </span>
            {tc.query && (
              <span
                className="text-surface-500 dark:text-white/40 truncate max-w-[180px]"
                title={tc.query}
              >
                "{tc.query}"
              </span>
            )}
            <span className="ml-auto flex items-center gap-2 flex-shrink-0">
              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                {tc.results_count} result{tc.results_count !== 1 ? "s" : ""}
              </span>
              <Clock className="h-3 w-3 opacity-30 ml-1" />
              <span className="opacity-50">
                {tc.duration_ms < 1000
                  ? `${tc.duration_ms}ms`
                  : `${(tc.duration_ms / 1000).toFixed(1)}s`}
              </span>
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}

function ThinkingBlock({ thinking }: { thinking: string }) {
  return (
    <details className="mb-2 group">
      <summary className="cursor-pointer flex items-center gap-2 text-[11px] font-medium opacity-60 hover:opacity-100 transition-opacity list-none select-none mb-1.5 text-surface-700 dark:text-surface-200">
        <BrainCircuit className="h-3.5 w-3.5" />
        <span>Thinking…</span>
        <ChevronDown className="h-3 w-3 ml-auto group-open:rotate-180 transition-transform" />
      </summary>
      <div className="pl-4 pr-3 py-2 text-[12px] text-surface-500 dark:text-white/40 border-l-2 border-primary-200 dark:border-emerald-500/20 whitespace-pre-wrap font-mono italic leading-relaxed">
        {thinking}
      </div>
    </details>
  );
}

function SourceBadges({ sources }: { sources: SourceReference[] }) {
  return (
    <div className="mt-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-surface-400 dark:text-white/25 mb-1.5 flex items-center gap-1">
        <BookOpen className="h-3 w-3" /> Sources
      </p>
      <div className="flex flex-wrap gap-1.5">
        {sources.map((src, i) => {
          const conf = src.similarity_score ?? 0;
          const isHigh = conf >= 0.7;
          return (
            <span
              key={i}
              title={`Similarity: ${Math.round(conf * 100)}%`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium border ${
                isHigh
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/[0.10] dark:border-emerald-500/20 dark:text-emerald-400"
                  : "bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-500/[0.08] dark:border-amber-500/20 dark:text-amber-400"
              }`}
            >
              <FileText className="h-3 w-3 flex-shrink-0" />
              <span className="max-w-[130px] truncate">{src.pdf_name}</span>
              <span className="font-bold">p.{src.page_number ?? "?"}</span>
              <span className="opacity-60">· {Math.round(conf * 100)}%</span>
              {src.has_diagram && (
                <span title="Contains diagram">
                  <Grid3x3 className="h-3 w-3 opacity-60" />
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default function ChatBubble({ message }: Props) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end gap-3 py-2 animate-fade-in">
        <div className="message-bubble-user">
          <div className="text-sm leading-relaxed text-surface-900 dark:text-gray-100">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>{message.content}</ReactMarkdown>
          </div>
        </div>
        <div className="glass-icon h-8 w-8 flex-shrink-0 self-end">
          <User className="relative h-4 w-4 text-primary-600 dark:text-emerald-400" />
        </div>
      </div>
    );
  }

  const noAnswer =
    !message.has_answer ||
    message.content.startsWith("I don't") ||
    message.content.startsWith("I could not") ||
    message.content.startsWith("I'm sorry");

  const hasToolCalls = (message.tool_calls?.length ?? 0) > 0;
  const hasSources = (message.sources?.length ?? 0) > 0;
  const hasThinking = !!message.thinking?.trim();

  return (
    <div className="flex gap-3 py-2 animate-fade-in">
      <div className="glass-icon h-8 w-8 flex-shrink-0 self-start">
        <Bot className="relative h-4 w-4 text-primary-600 dark:text-emerald-400" />
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        {/* Tool calls */}
        {hasToolCalls && <ToolCallChips toolCalls={message.tool_calls!} />}

        {/* Thinking */}
        {hasThinking && <ThinkingBlock thinking={message.thinking!} />}

        {/* Main content */}
        <div className={noAnswer ? "message-bubble-no-answer" : "message-bubble-assistant"}>
          <div className="text-sm leading-relaxed text-surface-800 dark:text-gray-100">
            {message.content ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>{message.content}</ReactMarkdown>
            ) : (
              <span className="opacity-40 italic text-xs">Thinking…</span>
            )}
          </div>
        </div>

        {/* Sources */}
        {hasSources && <SourceBadges sources={message.sources!} />}

        {/* Confidence */}
        {message.confidence !== undefined && message.confidence > 0 && (
          <div className="flex items-center gap-1.5 text-[10px] pl-0.5">
            <CircleDot className="h-3 w-3 opacity-40" />
            <span
              className={
                message.confidence >= 0.7
                  ? "confidence-high"
                  : message.confidence >= 0.4
                    ? "confidence-medium"
                    : "confidence-low"
              }
            >
              {Math.round(message.confidence * 100)}% confidence
            </span>
          </div>
        )}

        {/* No answer warning */}
        {noAnswer && message.content && (
          <div className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
            <TriangleAlert className="h-3 w-3" />
            <span>Could not find a relevant answer in your documents</span>
          </div>
        )}
      </div>
    </div>
  );
}
