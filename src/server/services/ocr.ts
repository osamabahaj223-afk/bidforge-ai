export interface OcrPageResult {
  text: string;
  confidence: number;
  requiresManualReview: boolean;
  provider: string;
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

export function createConfiguredOcrAdapter(): OcrAdapter {
  const endpoint = process.env.OCR_ENDPOINT_URL?.trim();
  const apiKey = process.env.OCR_API_KEY?.trim();

  if (endpoint && isSafeOcrEndpoint(endpoint)) {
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

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiModel = process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-2.5-flash';

  if (geminiApiKey) {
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

  return {
    name: 'ocr-unavailable-manual-review',
    async extractWithMetadata(pageNumber: number): Promise<OcrPageResult> {
      return {
        text: `[MANUAL_REVIEW_REQUIRED page=${pageNumber}] No OCR provider configured (set OCR_ENDPOINT_URL or GEMINI_API_KEY for Arabic/English OCR). Transcribe manually or upload a text-based document.`,
        confidence: 0,
        requiresManualReview: true,
        provider: 'ocr-unavailable-manual-review',
      };
    },
    async extractScannedPage(pageNumber: number): Promise<string> {
      const result = await this.extractWithMetadata!(pageNumber, Buffer.alloc(0));
      return result.text;
    },
  };
}
