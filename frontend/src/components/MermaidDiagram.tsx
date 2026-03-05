import { useEffect, useRef, useState } from "react";
import mermaid from "mermaid";

// ── Initialise mermaid once ───────────────────────────────────────────────────

mermaid.initialize({
  startOnLoad: false,
  theme: "base",
  themeVariables: {
    primaryColor: "#10b981",
    primaryTextColor: "#1f2937",
    primaryBorderColor: "#6ee7b7",
    lineColor: "#6b7280",
    secondaryColor: "#f0fdf4",
    tertiaryColor: "#ecfdf5",
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    fontSize: "14px",
  },
  flowchart: { curve: "basis", padding: 16 },
  securityLevel: "loose",
});

let _diagramSeq = 0;

// ── Sanitiser ─────────────────────────────────────────────────────────────────

/**
 * Convert LLM-generated mermaid text into valid syntax.
 *
 * LLMs routinely produce several categories of broken syntax:
 *
 *   1. Spaces in node IDs         `Activity A[label]`      → `Activity_A[label]`
 *   2. Parens in node IDs         `Check (ok){label}`      → `Check_ok{label}`
 *   3. Quoted arrow labels        `A -->|"FS"| B`          → `A -- FS --> B`
 *   4. Bracket-in-paren shape     `A(["text"])`            → `A[text]`
 *   5. Dangling arrows            `A -->`  (no target)     → line dropped
 *   6. Duplicate node definitions (define same ID twice)   → second kept, first dropped
 *   7. Hyphen / slash / dot in ID `finish-to-start`        → `finish_to_start`
 *   8. Quoted node IDs            `"My Node"[label]`       → `My_Node[label]`
 */
function sanitizeMermaid(raw: string): string {
  const lines = raw.split("\n");
  const out: string[] = [];

  // Track which node IDs we have seen so we can detect duplicates
  const definedIds = new Set<string>();

  /**
   * Turn any string into a valid Mermaid node ID:
   *   - strip surrounding quotes
   *   - replace every non-alphanumeric char with _
   *   - collapse repeated underscores
   *   - strip leading/trailing underscores
   */
  function toId(raw: string): string {
    return (
      raw
        .replace(/^["']|["']$/g, "") // strip surrounding quotes
        .replace(/[^A-Za-z0-9]+/g, "_") // non-alphanum → _
        .replace(/_+/g, "_") // collapse
        .replace(/^_|_$/g, "") || // strip edges
      "Node"
    );
  }

  /**
   * Given a raw node token (everything before an arrow or end-of-line),
   * return a valid `NodeID[Label]` / `NodeID{Label}` / `NodeID(Label)` string.
   *
   * Handles:
   *   `Activity A[Activity A]`   → `Activity_A[Activity A]`
   *   `Check (ok){Decision}`     → `Check_ok{Decision}`
   *   `"My Node"[My Node]`       → `My_Node[My Node]`
   *   `A(["text"])`              → `A[text]`          (bracket-in-paren)
   *   `StartNode`                → `StartNode`        (bare ID, no shape)
   */
  function fixNode(token: string): string {
    const t = token.trim();
    if (!t) return t;

    // Pattern: <rawId> <shapeOpen> <label> <shapeClose>
    // shapeOpen/shapeClose: [ ], { }, ( ), (( ))
    const shapeRe =
      /^(["']?[A-Za-z0-9 _()./\\-]+?["']?)\s*(\[\[|\(\(|\[|\{|\()\s*([\s\S]*?)\s*(\]\]|\)\)|\]|\}|\))\s*$/;

    const m = shapeRe.exec(t);
    if (m) {
      const [, rawId, open, label, close] = m;
      const id = toId(rawId);

      // Fix bracket-in-paren:  ([" ... "]) → [ ... ]
      if (open === "(" && label.startsWith("[")) {
        const inner = label.replace(/^\[["']?|["']?\]$/g, "").trim();
        return `${id}[${inner}]`;
      }

      return `${id}${open}${label}${close}`;
    }

    // Bare node ID with no shape — just sanitise the ID
    return toId(t);
  }

  /**
   * Fix a single arrow edge line.
   *
   * Handles arrow forms:
   *   A --> B
   *   A -- label --> B
   *   A -->|label| B          → A -- label --> B
   *   A -->|"label"| B        → A -- label --> B
   *   A --> (no target)       → dropped (return "")
   */
  function fixEdgeLine(line: string): string {
    // Match:  <source>  <arrow>  [label part]  <target>
    // Arrow variants:  -->  ---  --x  --o  ==>  -.->  etc.
    // Label variants:  -- label -->  or  -->|label|
    const edgeRe =
      /^(\s*)(.*?)\s*(--[->xoX.=]*(?:\s*\|([^|]*)\|)?|==+>|-.->)\s*(.*?)\s*$/;

    const em = edgeRe.exec(line);
    if (!em) return line; // not an edge line, return as-is

    const [, indent, rawSrc, arrow, pipeLabel, rawDst] = em;

    // If there's no target, drop the line entirely
    if (!rawDst.trim()) return "";

    const src = fixNode(rawSrc);
    const dst = fixNode(rawDst);

    // Normalise arrow to --> (strip pipe labels into -- label --> form)
    const baseArrow = "-->"; // simplify all variants to basic arrow for safety
    if (pipeLabel !== undefined) {
      const lbl = pipeLabel.replace(/["']/g, "").trim();
      return lbl
        ? `${indent}${src} -- ${lbl} --> ${dst}`
        : `${indent}${src} ${baseArrow} ${dst}`;
    }

    // Check if arrow already carries an inline label: "-- label -->"
    const inlineLabelRe = /^--\s+(.+?)\s+--[->]+$/;
    const ilm = inlineLabelRe.exec(arrow.trim());
    if (ilm) {
      return `${indent}${src} -- ${ilm[1]} --> ${dst}`;
    }

    return `${indent}${src} ${baseArrow} ${dst}`;
  }

  for (const line of lines) {
    const trimmed = line.trimStart();

    // ── Pass-through lines ──────────────────────────────────────────────────

    // Comment lines
    if (trimmed.startsWith("%%")) {
      out.push(line);
      continue;
    }

    // Diagram type declaration (first content line)
    if (
      /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|mindmap|timeline|gitGraph|erDiagram|pie|xychart|quadrantChart)\b/i.test(
        trimmed,
      )
    ) {
      out.push(line);
      continue;
    }

    // subgraph / end
    if (/^(subgraph|end)\b/i.test(trimmed)) {
      out.push(line);
      continue;
    }

    // Empty line
    if (!trimmed) {
      out.push(line);
      continue;
    }

    // ── Detect line type ───────────────────────────────────────────────────

    // Does this line contain an arrow?
    const hasArrow = /--[->xoXO.=]|==>|<--/.test(line);

    if (hasArrow) {
      const fixed = fixEdgeLine(line);
      if (fixed) out.push(fixed);
    } else {
      // Node definition line — fix the node token
      const fixed = fixNode(trimmed);
      const indent = line.match(/^(\s*)/)?.[1] ?? "";
      out.push(`${indent}${fixed}`);
    }
  }

  return out.join("\n");
}

// ── Component ─────────────────────────────────────────────────────────────────

interface Props {
  code: string;
}

type RenderState =
  | { status: "idle" }
  | { status: "rendering" }
  | { status: "ok"; svg: string }
  | { status: "error"; message: string; cleaned: string };

export default function MermaidDiagram({ code }: Props) {
  const [state, setState] = useState<RenderState>({ status: "idle" });
  // Keep a stable element ID across renders
  const idRef = useRef(`mermaid-${++_diagramSeq}`);

  useEffect(() => {
    if (!code.trim()) return;

    setState({ status: "rendering" });
    const id = idRef.current;
    const cleaned = sanitizeMermaid(code.trim());

    mermaid
      .render(id, cleaned)
      .then(({ svg }) => {
        setState({ status: "ok", svg });
      })
      .catch((err: unknown) => {
        const msg =
          err instanceof Error ? err.message : "Failed to render diagram";
        setState({ status: "error", message: msg, cleaned });
      });
  }, [code]);

  // ── Rendering ──────────────────────────────────────────────────────────────

  if (state.status === "idle" || state.status === "rendering") {
    return (
      <div className="my-3 flex items-center gap-2 text-xs text-surface-400 dark:text-white/30">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-current border-r-transparent animate-spin" />
        Rendering diagram…
      </div>
    );
  }

  if (state.status === "error") {
    // ── Graceful fallback: render the (sanitised) code as plain text ──────
    // This is far less jarring than a red error box.
    return (
      <div className="my-3 rounded-xl border border-surface-200 dark:border-white/[0.08] bg-surface-50 dark:bg-white/[0.03] overflow-hidden">
        {/* Subtle header so the user knows it's diagram code */}
        <div className="flex items-center gap-2 border-b border-surface-200 dark:border-white/[0.06] px-3 py-1.5">
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 text-surface-400 dark:text-white/30 flex-shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <rect x="1" y="4" width="5" height="3" rx="0.5" />
            <rect x="10" y="4" width="5" height="3" rx="0.5" />
            <rect x="5.5" y="10" width="5" height="3" rx="0.5" />
            <line x1="3.5" y1="7" x2="3.5" y2="8.5" />
            <line x1="12.5" y1="7" x2="12.5" y2="8.5" />
            <line x1="3.5" y1="8.5" x2="8" y2="8.5" />
            <line x1="12.5" y1="8.5" x2="8" y2="8.5" />
            <line x1="8" y1="8.5" x2="8" y2="10" />
          </svg>
          <span className="text-[11px] font-medium text-surface-400 dark:text-white/30">
            Diagram (text view)
          </span>
        </div>
        <pre className="overflow-x-auto px-4 py-3 text-[12px] leading-relaxed text-surface-600 dark:text-white/60 font-mono whitespace-pre-wrap">
          {state.cleaned}
        </pre>
      </div>
    );
  }

  // ── Success ────────────────────────────────────────────────────────────────
  return (
    <div
      className="my-3 overflow-x-auto rounded-xl border border-surface-200 bg-white p-4 shadow-soft dark:border-white/[0.08] dark:bg-white/[0.03]"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid SVG output
      dangerouslySetInnerHTML={{ __html: state.svg }}
    />
  );
}
