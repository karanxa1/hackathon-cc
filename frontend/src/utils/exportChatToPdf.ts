/**
 * exportChatToPdf.ts — Plain-text PDF export using jsPDF text API.
 * No html2canvas, no DOM rendering, no URI issues.
 */

import type { ChatMessage } from "../types";

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const LINE_H = 5;
const MAX_W = PAGE_W - MARGIN * 2;

function wrapText(pdf: any, text: string, maxW: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") {
      lines.push("");
      continue;
    }
    const wrapped = pdf.splitTextToSize(raw, maxW) as string[];
    lines.push(...wrapped);
  }
  return lines;
}

export async function exportChatToPdf(messages: ChatMessage[]): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });

  let y = MARGIN;

  const checkPage = (needed: number) => {
    if (y + needed > PAGE_H - MARGIN) {
      pdf.addPage();
      y = MARGIN;
    }
  };

  // ── Header ──
  pdf.setFontSize(16);
  pdf.setFont("helvetica", "bold");
  pdf.text("NexusAI — Chat Export", MARGIN, y);
  y += 7;

  pdf.setFontSize(9);
  pdf.setFont("helvetica", "normal");
  const now = new Date();
  pdf.text(
    `${messages.length} messages · ${now.toLocaleDateString()} ${now.toLocaleTimeString()}`,
    MARGIN,
    y
  );
  y += 4;

  pdf.setDrawColor(16, 185, 129);
  pdf.setLineWidth(0.5);
  pdf.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 8;

  // ── Messages ──
  for (const msg of messages) {
    const label = msg.role === "user" ? "YOU" : "AI";

    checkPage(12);
    pdf.setFontSize(8);
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(msg.role === "user" ? 37 : 16, msg.role === "user" ? 99 : 185, msg.role === "user" ? 235 : 129);
    pdf.text(`── ${label} ──`, MARGIN, y);
    y += 5;

    // Tool calls
    if (msg.tool_calls?.length) {
      pdf.setFontSize(7);
      pdf.setFont("helvetica", "italic");
      pdf.setTextColor(100, 100, 100);
      for (const tc of msg.tool_calls) {
        checkPage(5);
        pdf.text(
          `[${tc.tool_name}] "${tc.query}" → ${tc.results_count} results (${tc.duration_ms}ms)`,
          MARGIN + 2,
          y
        );
        y += 4;
      }
      y += 1;
    }

    // Thinking
    if (msg.thinking?.trim()) {
      pdf.setFontSize(7);
      pdf.setFont("helvetica", "italic");
      pdf.setTextColor(120, 120, 120);
      const thinkLines = wrapText(pdf, msg.thinking.trim(), MAX_W - 4);
      for (const line of thinkLines) {
        checkPage(4);
        pdf.text(line, MARGIN + 2, y);
        y += 3.5;
      }
      y += 2;
    }

    // Content — plain text, preserving code blocks as-is
    pdf.setFontSize(9);
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(30, 30, 30);

    const contentLines = wrapText(pdf, msg.content, MAX_W);
    for (const line of contentLines) {
      checkPage(LINE_H);
      pdf.text(line, MARGIN, y);
      y += LINE_H;
    }

    // Sources
    if (msg.sources?.length) {
      y += 1;
      pdf.setFontSize(7);
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(80, 80, 80);
      checkPage(5);
      pdf.text("Sources:", MARGIN, y);
      y += 3.5;
      for (const src of msg.sources) {
        checkPage(4);
        const score = Math.round((src.similarity_score ?? 0) * 100);
        pdf.text(
          `• ${src.pdf_name} p.${src.page_number ?? "?"} (${score}%)`,
          MARGIN + 2,
          y
        );
        y += 3.5;
      }
    }

    // Confidence
    if (msg.confidence && msg.confidence > 0) {
      checkPage(4);
      pdf.setFontSize(7);
      pdf.setTextColor(80, 80, 80);
      pdf.text(`Confidence: ${Math.round(msg.confidence * 100)}%`, MARGIN, y);
      y += 4;
    }

    y += 4;
  }

  pdf.save(`nexusai-chat-${Date.now()}.pdf`);
}
