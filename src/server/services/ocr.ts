import { createLocalTesseractAdapter, LOCAL_OCR_PROVIDER } from './ocr-local';

export interface OcrPageResult {
  text: string;
  /** 0..1. For Tesseract this is the mean word confidence, weighted by word length. */
  confidence: number;
  requiresManualReview: boolean;
  provider: string;
  /** Main script of the text read: 'arabic', 'latin', 'mixed' or 'none'. */
  language?: string;
  /** Anything the reader should know about how the page was read. */
  note?: string;
  /** True when the OCR engine itself is missing, so another configured engine may be tried. */
  unavailable?: boolean;
}

export interface OcrAdapter {
  readonly name: string;
  extractScannedPage(pageNumber: number, buffer: Buffer, mimeType?: string): Promise<string>;
  extractWithMetadata?(pageNumber: number, buffer: Buffer, mimeType?: string): Promise<OcrPageResult>;
}

function isSafeOcrEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function createEndpointAdapter(endpoint: string, apiKey: string | undefined): OcrAdapter {
    return {
      name: 'configured-ocr-endpoint',
      async extractWithMetadata(pageNumber: number, buffer: Buffer, mimeType = 'application/pdf'): Promise<OcrPageResult> {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 30_000);
          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
              },
              body: JSON.stringify({
                pageNumber,
                mimeType,
                languages: ['ara', 'eng'],
                contentBase64: buffer.toString('base64'),
              }),
              signal: controller.signal,
            });
            if (!res.ok) {
              return {
                text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] OCR endpoint returned HTTP ${res.status}.`,
                confidence: 0,
                requiresManualReview: true,
                provider: 'configured-ocr-endpoint',
              };
            }
            const json = (await res.json()) as { text?: string; confidence?: number };
            const text = String(json.text ?? '').trim();
            const confidence = typeof json.confidence === 'number' ? json.confidence : 0.75;
            if (!text) {
              return {
                text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] OCR returned empty text.`,
                confidence: 0,
                requiresManualReview: true,
                provider: 'configured-ocr-endpoint',
              };
            }
            return {
              text,
              confidence,
              requiresManualReview: confidence < 0.6,
              provider: 'configured-ocr-endpoint',
            };
          } finally {
            clearTimeout(timer);
          }
        } catch {
          return {
            text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] OCR request failed or timed out.`,
            confidence: 0,
            requiresManualReview: true,
            provider: 'configured-ocr-endpoint',
          };
        }
      },
      async extractScannedPage(pageNumber: number, buffer: Buffer, mimeType = 'application/pdf'): Promise<string> {
        const result = await this.extractWithMetadata!(pageNumber, buffer, mimeType);
        return result.text;
      },
    };
}

function createGeminiAdapter(geminiApiKey: string, geminiModel: string): OcrAdapter {
    return {
      name: 'gemini-vision-ocr',
      async extractWithMetadata(pageNumber: number, buffer: Buffer, mimeType = 'application/pdf'): Promise<OcrPageResult> {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 30_000);
          try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`;
            const res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': geminiApiKey,
              },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text:
                          `Extract all visible Arabic and English text verbatim from page ${pageNumber}. ` +
                          `Preserve table structure using pipe-delimited rows (col1 | col2 | col3). ` +
                          `Do NOT invent, summarize, translate, or guess unreadable or missing data. ` +
                          `Return strict JSON with keys {"text": string, "confidence": number} where confidence is between 0 and 1.`,
                      },
                      {
                        inline_data: {
                          mime_type: mimeType,
                          data: buffer.toString('base64'),
                        },
                      },
                    ],
                  },
                ],
                generationConfig: {
                  temperature: 0,
                  responseMimeType: 'application/json',
                },
              }),
              signal: controller.signal,
            });

            if (!res.ok) {
              return {
                text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] Gemini Vision OCR returned HTTP ${res.status}.`,
                confidence: 0,
                requiresManualReview: true,
                provider: 'gemini-vision-ocr',
              };
            }

            const payload = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
            if (!rawText) {
              return {
                text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] Gemini Vision OCR returned empty content.`,
                confidence: 0,
                requiresManualReview: true,
                provider: 'gemini-vision-ocr',
              };
            }

            let extractedText = rawText;
            let confidence = 0.75;
            try {
              const parsed = JSON.parse(rawText) as { text?: string; confidence?: number };
              if (typeof parsed.text === 'string') extractedText = parsed.text.trim();
              if (typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)) {
                confidence = Math.max(0, Math.min(1, parsed.confidence));
              }
            } catch {
              // If Gemini returned plain text instead of JSON, keep rawText with default confidence
            }

            if (!extractedText) {
              return {
                text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] Gemini Vision OCR returned empty text.`,
                confidence: 0,
                requiresManualReview: true,
                provider: 'gemini-vision-ocr',
              };
            }

            return {
              text: extractedText,
              confidence,
              requiresManualReview: confidence < 0.6,
              provider: 'gemini-vision-ocr',
            };
          } finally {
            clearTimeout(timer);
          }
        } catch {
          return {
            text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] Gemini Vision OCR request failed or timed out.`,
            confidence: 0,
            requiresManualReview: true,
            provider: 'gemini-vision-ocr',
          };
        }
      },
      async extractScannedPage(pageNumber: number, buffer: Buffer, mimeType = 'application/pdf'): Promise<string> {
        const result = await this.extractWithMetadata!(pageNumber, buffer, mimeType);
        return result.text;
      },
    };
}

function createManualReviewAdapter(reason: string): OcrAdapter {
  return {
    name: 'ocr-unavailable-manual-review',
    async extractWithMetadata(pageNumber: number): Promise<OcrPageResult> {
      return {
        text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] ${reason}`,
        confidence: 0,
        requiresManualReview: true,
        provider: 'ocr-unavailable-manual-review',
      };
    },
    async extractScannedPage(pageNumber: number): Promise<string> {
      return (await this.extractWithMetadata!(pageNumber, Buffer.alloc(0))).text;
    },
  };
}

/** Tries the first engine, and the next only when the first is not installed at all. */
function firstAvailable(primary: OcrAdapter, fallback: OcrAdapter): OcrAdapter {
  async function extractWithMetadata(pageNumber: number, buffer: Buffer, mimeType?: string): Promise<OcrPageResult> {
    const first = await primary.extractWithMetadata!(pageNumber, buffer, mimeType);
    if (!first.unavailable) return first;
    return fallback.extractWithMetadata!(pageNumber, buffer, mimeType);
  }
  return {
    name: primary.name,
    extractWithMetadata,
    async extractScannedPage(pageNumber, buffer, mimeType) {
      return (await extractWithMetadata(pageNumber, buffer, mimeType)).text;
    },
  };
}

function isLocalEndpoint(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname;
    return host === '127.0.0.1' || host === 'localhost';
  } catch {
    return false;
  }
}

/**
 * Picks the OCR engine. Tender documents are confidential, so by default they are read on this
 * server with Tesseract (Arabic + English). Sending pages to an outside service needs two explicit
 * settings: OCR_PROVIDER=gemini (or an OCR_ENDPOINT_URL on another host) and OCR_ALLOW_EXTERNAL=true.
 *
 * OCR_PROVIDER: auto (default) | local | endpoint | gemini | off
 *   auto      OCR_ENDPOINT_URL when it is set and allowed, else local Tesseract.
 *   local     local Tesseract only.
 *   endpoint  the OCR_ENDPOINT_URL service only.
 *   gemini    Google Gemini Vision (needs GEMINI_API_KEY and OCR_ALLOW_EXTERNAL=true).
 *   off       no OCR; scanned pages are marked for manual review.
 */
export interface OcrWorkspacePolicy {
  /** The workspace allows text to leave Saudi Arabia for an outside service (ocr-policy.ts). */
  externalAllowed: boolean;
  /** Why not, in the workspace admin's terms, when externalAllowed is false. */
  reason?: string;
}

export function createConfiguredOcrAdapter(workspace?: OcrWorkspacePolicy): OcrAdapter {
  const mode = (process.env.OCR_PROVIDER?.trim().toLowerCase() || 'auto') as
    | 'auto'
    | 'local'
    | 'endpoint'
    | 'gemini'
    | 'off';
  // Outside OCR needs the server switch AND, when the caller knows the workspace, that workspace's
  // consent: the same switches that gate outside AI (Data location and the external AI notice).
  const serverAllowsExternal = process.env.OCR_ALLOW_EXTERNAL?.trim().toLowerCase() === 'true';
  const workspaceBlocks = workspace !== undefined && !workspace.externalAllowed;
  const allowExternal = serverAllowsExternal && !workspaceBlocks;
  const workspaceNote = workspaceBlocks
    ? `Outside OCR is off for this workspace${workspace?.reason ? ` (${workspace.reason})` : ''}.`
    : null;
  const endpoint = process.env.OCR_ENDPOINT_URL?.trim();
  const apiKey = process.env.OCR_API_KEY?.trim();
  const noOcr = createManualReviewAdapter(
    'No OCR engine is available. Install Tesseract with Arabic and English data, or transcribe this page by hand.'
  );

  if (mode === 'off') {
    return createManualReviewAdapter('OCR is switched off on this server. Transcribe this page by hand or upload a text-based copy.');
  }

  if (mode === 'gemini') {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (workspaceNote) {
      // Local Tesseract still reads the page on this server when it is installed.
      return firstAvailable(createLocalTesseractAdapter(), createManualReviewAdapter(`${workspaceNote} Transcribe this page by hand.`));
    }
    if (!allowExternal || !key) {
      return createManualReviewAdapter(
        'Outside OCR is not allowed (set OCR_ALLOW_EXTERNAL=true and GEMINI_API_KEY to send scanned pages to Google). Transcribe this page by hand.'
      );
    }
    return createGeminiAdapter(key, process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-2.5-flash');
  }

  const endpointAllowed =
    Boolean(endpoint) && isSafeOcrEndpoint(endpoint!) && (isLocalEndpoint(endpoint!) || allowExternal);
  if (mode === 'endpoint') {
    return endpointAllowed
      ? createEndpointAdapter(endpoint!, apiKey)
      : createManualReviewAdapter(
          workspaceNote && endpoint && !isLocalEndpoint(endpoint)
            ? `${workspaceNote} Transcribe this page by hand.`
            : 'The OCR service is not set up or not allowed (a service on another host needs OCR_ALLOW_EXTERNAL=true). Transcribe this page by hand.'
        );
  }
  if (mode === 'auto' && endpointAllowed) return createEndpointAdapter(endpoint!, apiKey);

  return firstAvailable(createLocalTesseractAdapter(), noOcr);
}

export { LOCAL_OCR_PROVIDER };
