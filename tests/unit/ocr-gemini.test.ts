import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConfiguredOcrAdapter } from '@/server/services/ocr';

describe('OCR Adapter & Gemini Vision Fallback', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('uses OCR_ENDPOINT_URL when configured, taking precedence over GEMINI_API_KEY', async () => {
    process.env.OCR_ENDPOINT_URL = 'https://ocr.example.internal/extract';
    process.env.GEMINI_API_KEY = 'test-gemini-key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'Custom OCR text', confidence: 0.91 }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = createConfiguredOcrAdapter();
    expect(adapter.name).toBe('configured-ocr-endpoint');
    const res = await adapter.extractWithMetadata!(1, Buffer.from('sample'), 'application/pdf');
    expect(res.text).toBe('Custom OCR text');
    expect(res.requiresManualReview).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://ocr.example.internal/extract',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('falls back to Gemini Vision OCR when OCR_ENDPOINT_URL is unset and GEMINI_API_KEY is set', async () => {
    delete process.env.OCR_ENDPOINT_URL;
    process.env.GEMINI_API_KEY = 'test-gemini-key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    text: 'البند | الوصف | الكمية\n1.1 | توريد أجهزة | 5',
                    confidence: 0.88,
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = createConfiguredOcrAdapter();
    expect(adapter.name).toBe('gemini-vision-ocr');
    const res = await adapter.extractWithMetadata!(2, Buffer.from('img-bytes'), 'image/png');
    expect(res.provider).toBe('gemini-vision-ocr');
    expect(res.confidence).toBe(0.88);
    expect(res.requiresManualReview).toBe(false);
    expect(res.text).toContain('البند | الوصف | الكمية');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-gemini-key');
  });

  it('flags requiresManualReview when Gemini confidence is below 0.6', async () => {
    delete process.env.OCR_ENDPOINT_URL;
    process.env.GEMINI_API_KEY = 'test-gemini-key';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify({ text: 'Blurry scan text', confidence: 0.42 }) }],
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const adapter = createConfiguredOcrAdapter();
    const res = await adapter.extractWithMetadata!(3, Buffer.from('blur'), 'application/pdf');
    expect(res.confidence).toBe(0.42);
    expect(res.requiresManualReview).toBe(true);
  });

  it('falls back to [MANUAL_REVIEW_REQUIRED] when Gemini Vision OCR fails or returns HTTP error', async () => {
    delete process.env.OCR_ENDPOINT_URL;
    process.env.GEMINI_API_KEY = 'test-gemini-key';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
    }) as unknown as typeof fetch;

    const adapter = createConfiguredOcrAdapter();
    const res = await adapter.extractWithMetadata!(4, Buffer.from('bad'), 'application/pdf');
    expect(res.requiresManualReview).toBe(true);
    expect(res.confidence).toBe(0);
    expect(res.text).toContain('[MANUAL_REVIEW_REQUIRED page=4]');
  });
});
