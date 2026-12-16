import { createHash } from "node:crypto";
import { HttpError } from "./middleware.js";

let pdfJsPromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | undefined;

async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      if (!(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker) {
        try {
          // @ts-expect-error pdfjs-dist legacy worker has no separate .d.ts file; dynamic import keeps cold start lean while allowing Vercel NFT to trace it.
          const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
          (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
        } catch (error) {
          console.warn("Could not preload pdfjsWorker:", error instanceof Error ? error.message : String(error));
        }
      }
      return import("pdfjs-dist/legacy/build/pdf.mjs");
    })();
  }
  return pdfJsPromise;
}

const MAX_PDF_PAGES = 60;
const MAX_EXTRACTED_CHARS = 180_000;
const MAX_CHUNK_CHARS = 12_000;
const MAX_CHUNKS_TO_PROCESS = 6;

export type PdfExtractionResult = {
  text: string;
  pageCount: number;
  extractedPages: number;
  truncated: boolean;
  contentHash: string;
};

type PdfTextItem = {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
};

function extractPageText(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = "";
  let lastY: number | null = null;
  let lastFontSize = 12;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = rawItem as PdfTextItem;
    const text = typeof item.str === "string" ? item.str : "";
    const transform = Array.isArray(item.transform) ? item.transform : null;
    const y = transform && typeof transform[5] === "number" ? transform[5] : null;
    const fontSize = transform && typeof transform[0] === "number" && Math.abs(transform[0]) > 0
      ? Math.abs(transform[0])
      : lastFontSize;

    if (y !== null && lastY !== null) {
      const yDelta = Math.abs(y - lastY);
      if (yDelta > Math.max(fontSize, lastFontSize) * 1.6) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        lines.push("");
        currentLine = "";
      } else if (yDelta > 2) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = "";
      }
    }

    if (text) {
      if (currentLine && !currentLine.endsWith(" ") && !text.startsWith(" ")) {
        currentLine += " ";
      }
      currentLine += text;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = "";
    }

    if (y !== null) lastY = y;
    lastFontSize = fontSize;
  }

  if (currentLine.trim()) lines.push(currentLine.trim());

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function classifyPdfError(error: unknown): HttpError {
  console.error("PDF extraction error:", error);
  const name = error instanceof Error ? error.name : "";
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = rawMessage.toLowerCase();

  if (message.includes("worker") || message.includes("cannot find module")) {
    return new HttpError(
      500,
      process.env.NODE_ENV === "production"
        ? "PDF parser worker failed to initialize on the server."
        : `PDF parser worker failed to initialize: ${rawMessage}`,
      "PDF_WORKER_ERROR",
    );
  }
  if (name === "PasswordException" || message.includes("password")) {
    return new HttpError(
      400,
      "This PDF is password-protected. Please upload an unlocked PDF.",
      "PASSWORD_PROTECTED_PDF",
    );
  }
  if (
    name === "InvalidPDFException" ||
    name === "FormatError" ||
    name === "MissingPDFException" ||
    message.includes("invalid pdf") ||
    message.includes("badly formed")
  ) {
    return new HttpError(
      400,
      "The uploaded PDF appears to be corrupted or unreadable.",
      "CORRUPTED_PDF",
    );
  }
  return new HttpError(
    400,
    process.env.NODE_ENV === "production"
      ? "Could not read the uploaded PDF. Please verify the file and try again."
      : `Could not read the uploaded PDF (${name || "Error"}: ${rawMessage}).`,
    "PDF_EXTRACTION_FAILED",
  );
}

export async function extractPdfText(buffer: Buffer): Promise<PdfExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new HttpError(400, "The uploaded PDF file is empty.", "EMPTY_PDF");
  }

  const signature = buffer.subarray(0, 5).toString("ascii");
  if (signature !== "%PDF-") {
    throw new HttpError(400, "The uploaded file is not a valid PDF.", "INVALID_PDF");
  }

  const contentHash = createHash("sha256").update(buffer).digest("hex");

  const { getDocument } = await loadPdfJs();
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  let pdfDocument: Awaited<typeof loadingTask.promise>;
  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    throw classifyPdfError(error);
  }

  try {
    const pageCount = pdfDocument.numPages;
    if (pageCount === 0) {
      throw new HttpError(400, "The uploaded PDF contains no pages.", "EMPTY_PDF");
    }

    const pagesToRead = Math.min(pageCount, MAX_PDF_PAGES);
    const pageSegments: string[] = [];
    let totalChars = 0;
    let truncated = pageCount > MAX_PDF_PAGES;

    for (let pageNumber = 1; pageNumber <= pagesToRead; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = extractPageText(textContent.items);
      if (!pageText) continue;

      const formattedPage = `[Page ${pageNumber}]\n${pageText}`;
      if (totalChars + formattedPage.length > MAX_EXTRACTED_CHARS) {
        const remaining = MAX_EXTRACTED_CHARS - totalChars;
        if (remaining > 200) {
          pageSegments.push(formattedPage.slice(0, remaining).trimEnd());
        }
        truncated = true;
        break;
      }

      pageSegments.push(formattedPage);
      totalChars += formattedPage.length;
    }

    const fullText = pageSegments.join("\n\n").trim();
    const meaningfulChars = fullText.replace(/\[Page \d+\]/g, "").replace(/\s+/g, "").length;
    if (meaningfulChars < 20) {
      throw new HttpError(
        422,
        "No selectable text was found in this PDF. It may be a scanned or image-only PDF, which requires OCR.",
        "SCANNED_OR_EMPTY_PDF",
      );
    }

    return {
      text: fullText,
      pageCount,
      extractedPages: pageSegments.length,
      truncated,
      contentHash,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw classifyPdfError(error);
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

export function splitTextIntoChunks(text: string, maxChunkChars = MAX_CHUNK_CHARS): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkChars) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      for (let offset = 0; offset < trimmed.length; offset += maxChunkChars) {
        chunks.push(trimmed.slice(offset, offset + maxChunkChars));
      }
      continue;
    }

    const candidate = current ? `${current}\n\n${trimmed}` : trimmed;
    if (candidate.length > maxChunkChars) {
      if (current) chunks.push(current.trim());
      current = trimmed;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.slice(0, MAX_CHUNKS_TO_PROCESS);
}

export type LanguageModelCaller = (
  prompt: string,
  systemInstruction?: string,
  options?: { maxTokens?: number },
) => Promise<string>;

const STUDY_GUIDE_SYSTEM_INSTRUCTION = [
  "You are an expert academic tutor creating structured, student-friendly study guides from uploaded course materials.",
  "Strictly use ONLY information supported by the provided source text.",
  "Never invent facts, formulas, dates, or examples not present in the source.",
  "If a requested section has no supporting content in the source, explicitly write: 'Not covered in the uploaded document.'",
].join(" ");

function buildFinalStudyGuidePrompt(title: string, subjectName: string, sourceText: string, truncated: boolean): string {
  const truncationNotice = truncated
    ? "\nNote: The document was partially truncated due to length limits. Base your guide strictly on the provided excerpt and mention if later sections were not included."
    : "";

  return `Create a comprehensive, student-friendly study guide from the source material below.

Title: ${title}
Subject: ${subjectName}${truncationNotice}

Format the study guide using these exact Markdown sections in order:

## 1. Simple Explanation
Explain the main ideas in clear, student-friendly language.

## 2. Chapter-wise & Topic-wise Summary
Organize the material by chapters, headings, or topics found in the source (cite page numbers where helpful).

## 3. Important Definitions
List key terms and their definitions from the source.

## 4. Key Concepts & Formulas
Summarize core concepts, principles, and any formulas/equations present in the source. If no formulas appear, state that explicitly.

## 5. Important Points for Examinations
Highlight high-yield facts, comparisons, or takeaways likely to be tested.

## 6. Short-Answer Questions
Provide 4–6 short-answer questions with concise model answers based only on the source.

## 7. Long-Answer Questions
Provide 2–3 long-answer / essay questions with structured key points for the answer.

## 8. Multiple-Choice Questions (MCQs)
Provide 5 multiple-choice questions (options A, B, C, D) with the correct answer and a one-line explanation for each.

## 9. Quick Revision Notes
Provide a tight bulleted cheat-sheet for last-minute review.

Source material:
${sourceText}`;
}

export async function generateStructuredStudyGuide(params: {
  title: string;
  subjectName: string;
  text: string;
  truncated?: boolean;
  callModel: LanguageModelCaller;
}): Promise<{ summary: string; chunksProcessed: number }> {
  const chunks = splitTextIntoChunks(params.text);
  if (chunks.length === 0) {
    throw new HttpError(400, "No text is available to generate a study guide.", "EMPTY_CONTENT");
  }

  if (chunks.length === 1) {
    const summary = await params.callModel(
      buildFinalStudyGuidePrompt(params.title, params.subjectName, chunks[0], Boolean(params.truncated)),
      STUDY_GUIDE_SYSTEM_INSTRUCTION,
      { maxTokens: 3500 },
    );
    return { summary, chunksProcessed: 1 };
  }

  // Process chunks with bounded concurrency (2) to respect provider rate limits and serverless timeouts.
  const chunkSummaries: string[] = new Array(chunks.length);
  for (let i = 0; i < chunks.length; i += 2) {
    const batch = chunks.slice(i, i + 2).map(async (chunk, batchIndex) => {
      const chunkNumber = i + batchIndex + 1;
      const chunkPrompt = `Extract all key facts, topic headings, definitions, formulas, examples, and exam-relevant details from Section ${chunkNumber} of ${chunks.length} of "${params.title}" (${params.subjectName}). Preserve page numbers like [Page X]. Do not invent anything outside this text.\n\n${chunk}`;
      chunkSummaries[i + batchIndex] = await params.callModel(
        chunkPrompt,
        STUDY_GUIDE_SYSTEM_INSTRUCTION,
        { maxTokens: 1400 },
      );
    });
    await Promise.all(batch);
  }

  const combinedNotes = chunkSummaries
    .map((chunkNote, index) => `--- Section ${index + 1} ---\n${chunkNote}`)
    .join("\n\n");

  const summary = await params.callModel(
    buildFinalStudyGuidePrompt(params.title, params.subjectName, combinedNotes, Boolean(params.truncated)),
    STUDY_GUIDE_SYSTEM_INSTRUCTION,
    { maxTokens: 3500 },
  );

  return { summary, chunksProcessed: chunks.length };
}
