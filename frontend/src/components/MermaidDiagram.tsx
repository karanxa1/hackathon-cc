import { useEffect, useRef, useState } from "react";
import mermaid from "mermaid";

// ── Initialise mermaid once ───────────────────────────────────────────────────

// Only initialise once — calling mermaid.initialize() more than once
// (e.g. on Vite HMR reload) resets its internal state and causes
// subsequent render() calls to fail.
let _mermaidReady = false;
if (!_mermaidReady) {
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
  _mermaidReady = true;
}



// ── Sanitiser ─────────────────────────────────────────────────────────────────

/**
 * Convert LLM-generated mermaid text into valid syntax.
 *
 * LLMs routinely produce several categories of broken syntax:
 *
 *   1. Spaces in node IDs         `Activity A[label]`           → `Activity_A[Activity A]`
 *   2. Parens in node IDs         `Check (ok){label}`           → `Check_ok{label}`
 *   3. Quoted arrow labels        `A -->|"FS"| B`               → `A -- FS --> B`
 *   4. Bracket-in-paren shape     `A(["text"])`                 → `A[text]`
 *   5. Dangling arrows            `A -->`  (no target)          → line dropped
 *   6. Hyphen / slash / dot in ID `finish-to-start`             → `finish_to_start`
 *   7. Fully-quoted node IDs      `"Define overall system"`     → `Define_overall_system["Define overall system"]`
 *   8. Quoted IDs on arrow lines  `"A" --> "B"`                 → `A[A] --> B[B]`
 *   9. Empty source node          `"" --> "Target"`             → line dropped
 *  10. Inline-label arrow form    `A -- label --> B`            → preserved correctly
 */
function sanitizeMermaid(raw: string): string {
  const lines = raw.split("\n");
  const out: string[] = [];

  /**
   * Turn any raw string into a valid Mermaid node ID:
   *   - strip surrounding whitespace and quotes
   *   - replace every non-alphanumeric char with _
   *   - collapse repeated underscores
   *   - strip leading/trailing underscores
   *   - fall back to "Node" if empty
   */
  function toId(s: string): string {
    return (
      s
        .trim()
        .replace(/^["'\s]+|["'\s]+$/g, "") // strip surrounding quotes/spaces
        .replace(/[^A-Za-z0-9]+/g, "_") // non-alphanum → _
        .replace(/_+/g, "_") // collapse runs
        .replace(/^_+|_+$/g, "") || // strip edges
      "Node"
    );
  }

  /**
   * Derive a human-readable label from a raw token (used when the token is a
   * quoted string or a bare label so we preserve the original text as the
   * visible node label).
   */
  function toLabel(s: string): string {
    return s
      .trim()
      .replace(/^["'\s]+|["'\s]+$/g, "")
      .replace(/&/g, "and")
      .replace(/["]/g, "'")
      .trim();
  }

  /**
   * Parse a raw node token and return a syntactically valid Mermaid node string.
   *
   * The token may be any of:
   *   `Activity A[Activity A]`         → `Activity_A[Activity A]`
   *   `Check (ok){Decision}`           → `Check_ok{Decision}`
   *   `"My Node"[My Node]`             → `My_Node[My Node]`
   *   `"My Node"`       (quoted only)  → `My_Node[My Node]`
   *   `A(["text"])`    (bracket-paren) → `A[text]`
   *   `StartNode`       (bare ID)      → `StartNode`
   *   `""` or empty                    → "" (caller drops)
   */
  function fixNode(token: string): string {
    const t = token.trim();
    if (!t) return "";

    // ── 1. Strip outer quotes around the WHOLE token (quoted-only form) ────
    //    e.g.  `"Define overall system"`  or  `'My Node'`
    //    These have NO shape brackets — the whole thing is just a quoted label.
    const fullyQuotedRe = /^(["'])(.*)\1$/;
    const fqm = fullyQuotedRe.exec(t);
    if (fqm) {
      const label = fqm[2].trim();
      if (!label) return ""; // empty string `""` → drop
      const id = toId(label);
      return `${id}["${label}"]`;
    }

    // ── 2. Token has an explicit shape: <rawId><open><label><close> ─────────
    //    Handles all shape bracket variants: [ ], { }, ( ), [[ ]], (( ))
    const shapeRe =
      /^(["']?[^[{(\]})]*?["']?)\s*(\[\[|\(\(|\[|\{|\()\s*([\s\S]*?)\s*(\]\]|\)\)|\]|\}|\))\s*$/;
    const sm = shapeRe.exec(t);
    if (sm) {
      const [, rawId, open, label, close] = sm;
      const id = toId(rawId);
      if (!id || (id === "Node" && !rawId.trim())) return "";

      // Fix bracket-in-paren shape:  A(["text"])  →  A[text]
      if (open === "(" && /^\[["']?/.test(label)) {
        const inner = label.replace(/^\[["']?|["']?\]$/g, "").trim();
        const cleanInner = inner.replace(/&/g, "and").replace(/["]/g, "'");
        // Quote if inner contains parens or slashes
        if (/[().\/]/.test(cleanInner)) return `${id}["${cleanInner}"]`;
        return `${id}[${cleanInner || label}]`;
      }

      const cleanLabel = label.replace(/&/g, "and").replace(/["]/g, "'");
      // If label contains parens or slashes inside [] wrap in double-quotes
      // so Mermaid doesn't misparse "(" as a shape modifier.
      if (open === "[" && /[().\/]/.test(cleanLabel)) {
        return `${id}["${cleanLabel}"]`;
      }
      return `${id}${open}${cleanLabel}${close}`;
    }

    // ── 3. Bare token — could be a raw label with spaces/hyphens ────────────
    //    e.g.  `Activity A`  or  `Module_A_code_Test`
    const id = toId(t);
    if (!id) return "";
    const label = toLabel(t);
    // If sanitising changed the text, preserve the original as visible label
    if (label && label !== id) {
      return `${id}["${label}"]`;
    }
    return id;
  }

  /**
   * Fix a single arrow / edge line.
   *
   * Supported forms:
   *   A --> B
   *   A -- label --> B
   *   A -->|label| B              → A -- label --> B
   *   A -->|"label"| B            → A -- label --> B
   *   "Quoted A" --> "Quoted B"   → Quoted_A["Quoted A"] --> Quoted_B["Quoted B"]
   *   "" --> "Target"             → dropped (empty source)
   *   A -->                       → dropped (no target)
   */
  function fixEdgeLine(line: string): string {
    const indent = line.match(/^(\s*)/)?.[1] ?? "";

    // ── Split on the arrow, handling all common variants ───────────────────
    // We handle four forms in priority order:
    //   (a)  src -- label --> dst       (inline label, no pipes)
    //   (b)  src -->|label| dst         (pipe label)
    //   (c)  src --> dst                (plain arrow)
    //   (d)  src ==> dst / src -.-> dst (other arrow styles)

    // Form (a): "src -- anything --> dst"  (the -- label --> idiom)
    const inlineLabelRe =
      /^(\s*)([\s\S]*?)\s+--\s+([^-][^>]*?)\s+-->\s+([\s\S]+?)\s*$/;
    const ilm = inlineLabelRe.exec(line);
    if (ilm) {
      const [, ind, rawSrc, lbl, rawDst] = ilm;
      if (!rawSrc.trim() && !rawSrc.includes('"')) return "";
      const src = fixNode(rawSrc);
      const dst = fixNode(rawDst);
      if (!src || !dst) return "";
      return `${ind}${src} -- ${lbl} --> ${dst}`;
    }

    // Form (b): pipe label  -->|label|
    const pipeLabelRe =
      /^(\s*)([\s\S]*?)\s*--[->]*\s*\|\s*([^|]*)\s*\|\s*([\s\S]+?)\s*$/;
    const plm = pipeLabelRe.exec(line);
    if (plm) {
      const [, ind, rawSrc, pipeLabel, rawDst] = plm;
      const src = fixNode(rawSrc);
      const dst = fixNode(rawDst);
      if (!src || !dst) return "";
      const lbl = pipeLabel.replace(/["']/g, "").trim();
      return lbl
        ? `${ind}${src} -- ${lbl} --> ${dst}`
        : `${ind}${src} --> ${dst}`;
    }

    // Form (c) + (d): plain or exotic arrows  -->  ==>  -.->  --x  --o
    const plainArrowRe =
      /^(\s*)([\s\S]*?)\s*(--[->xoXO.=]+|==+>|-\.->)\s*([\s\S]*?)\s*$/;
    const pam = plainArrowRe.exec(line);
    if (pam) {
      const [, ind, rawSrc, , rawDst] = pam;
      if (!rawDst.trim()) return ""; // dangling arrow — drop
      const src = fixNode(rawSrc);
      const dst = fixNode(rawDst);
      if (!src || !dst) return "";
      return `${ind}${src} --> ${dst}`;
    }

    return line; // unrecognised — pass through
  }

  for (const line of lines) {
    const trimmed = line.trimStart();

    // ── Pass-through lines ──────────────────────────────────────────────────

    // Comment lines
    if (trimmed.startsWith("%%")) {
      out.push(line);
      continue;
    }

    // Diagram type declaration (first meaningful line)
    if (
      /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|mindmap|timeline|gitGraph|erDiagram|pie|xychart|quadrantChart)\b/i.test(
        trimmed,
      )
    ) {
      out.push(line);
      continue;
    }

    // subgraph / end / direction keywords
    if (/^(subgraph|end|direction)\b/i.test(trimmed)) {
      out.push(line);
      continue;
    }

    // Empty line
    if (!trimmed) {
      out.push(line);
      continue;
    }

    // ── Detect line type ────────────────────────────────────────────────────

    // An arrow line contains --> or -- ... --> or ==> or -.->
    const hasArrow = /--[->xoXO.=]|==+>|<--|-.->/.test(line);

    if (hasArrow) {
      const fixed = fixEdgeLine(line);
      if (fixed.trim()) out.push(fixed);
    } else {
      // Standalone node definition line
      const fixed = fixNode(trimmed);
      if (fixed.trim()) {
        const indentStr = line.match(/^(\s*)/)?.[1] ?? "";
        out.push(`${indentStr}${fixed}`);
      }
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
  // Keep the last successful SVG so we can show it while re-rendering
  const lastSvgRef = useRef<string | null>(null);

  useEffect(() => {
    if (!code.trim()) return;

    let cancelled = false;

    const preSanitised = code
      .trim()
      .replace(/&amp;/g, "and")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"');

    const cleaned = sanitizeMermaid(preSanitised);
    const uid = `mm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // Only show spinner if there's no previous SVG to display
    if (!lastSvgRef.current) {
      setState({ status: "rendering" });
    }

    const offscreen = document.createElement("div");
    offscreen.style.cssText =
      "position:fixed;left:-9999px;top:0;width:800px;opacity:0;pointer-events:none";
    document.body.appendChild(offscreen);

    mermaid
      .render(uid, cleaned, offscreen)
      .then(({ svg }) => {
        if (!cancelled) {
          lastSvgRef.current = svg;
          setState({ status: "ok", svg });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // If we have a cached SVG, keep showing it silently
        if (lastSvgRef.current) {
          setState({ status: "ok", svg: lastSvgRef.current });
          return;
        }
        // No cached SVG — retry once after 200ms to let Mermaid settle
        // (handles the case where HMR caused a re-init race)
        setTimeout(() => {
          if (cancelled) return;
          mermaid.render(uid + "r", cleaned, offscreen)
            .then(({ svg }) => {
              if (!cancelled) { lastSvgRef.current = svg; setState({ status: "ok", svg }); }
            })
            .catch(() => {
              if (cancelled) return;
              let msg = "Unknown rendering error";
              if (typeof err === "string") msg = err;
              else if (err instanceof Error) msg = err.message;
              else if (err && typeof err === "object" && "str" in err)
                msg = String((err as { str: string }).str);
              console.error("[MermaidDiagram] Render failed:", msg);
              setState({ status: "error", message: msg, cleaned });
            });
        }, 200);
      })
      .finally(() => {
        offscreen.remove();
        document.getElementById(uid)?.remove();
        document.getElementById(`d${uid}`)?.remove();
      });

    return () => { cancelled = true; };
  }, [code]);

  // ── Rendering ──────────────────────────────────────────────────────────────

  if ((state.status === "idle" || state.status === "rendering") && !lastSvgRef.current) {
    return (
      <div className="my-3 flex items-center gap-2 text-xs text-surface-400 dark:text-white/30">
        <span className="inline-block h-3 w-3 rounded-full border-2 border-current border-r-transparent animate-spin" />
        Rendering diagram…
      </div>
    );
  }

  if (state.status === "ok") {
    return (
      <div
        className="my-3 overflow-x-auto rounded-xl border border-surface-200 bg-white p-4 shadow-soft dark:border-white/[0.08] dark:bg-white/[0.03] [&_svg]:max-w-full"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid SVG
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
    );
  }

  // ── Error fallback ────────────────────────────────────────────────────────
  return (
    <div className="my-3 rounded-xl border border-surface-200 dark:border-white/[0.08] bg-surface-50 dark:bg-white/[0.03] overflow-hidden">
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
        <span className="ml-auto text-[10px] text-red-400/60 dark:text-red-400/40 truncate max-w-[300px]">
          {state.status === "error" ? state.message : ""}
        </span>
      </div>
      <pre className="overflow-x-auto px-4 py-3 text-[12px] leading-relaxed text-surface-600 dark:text-white/60 font-mono whitespace-pre-wrap">
        {state.status === "error" ? state.cleaned : ""}
      </pre>
    </div>
  );
}


