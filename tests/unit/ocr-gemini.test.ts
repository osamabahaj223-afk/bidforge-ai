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
    process.env.OCR_ALLOW_EXTERNAL = 'true';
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

  it('uses Gemini Vision OCR only when OCR_PROVIDER=gemini and outside OCR is allowed', async () => {
    delete process.env.OCR_ENDPOINT_URL;
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.OCR_PROVIDER = 'gemini';
    process.env.OCR_ALLOW_EXTERNAL = 'true';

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
    process.env.OCR_PROVIDER = 'gemini';
    process.env.OCR_ALLOW_EXTERNAL = 'true';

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
    process.env.OCR_PROVIDER = 'gemini';
    process.env.OCR_ALLOW_EXTERNAL = 'true';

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

  it('never sends pages to Gemini or a remote OCR service unless outside OCR is switched on', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.OCR_ENDPOINT_URL = 'https://ocr.example.internal/extract';
    delete process.env.OCR_ALLOW_EXTERNAL;
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    for (const provider of ['gemini', 'endpoint']) {
      process.env.OCR_PROVIDER = provider;
      const res = await createConfiguredOcrAdapter().extractWithMetadata!(1, Buffer.from('x'), 'image/png');
      expect(res.requiresManualReview).toBe(true);
      expect(res.text).toContain('[MANUAL_REVIEW_REQUIRED page=1]');
    }
    process.env.OCR_PROVIDER = 'auto';
    expect(createConfiguredOcrAdapter().name).toBe('local-tesseract');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still allows an OCR service on this machine without the outside switch', () => {
    process.env.OCR_ENDPOINT_URL = 'http://127.0.0.1:8884/ocr';
    delete process.env.OCR_ALLOW_EXTERNAL;
    delete process.env.OCR_PROVIDER;
    expect(createConfiguredOcrAdapter().name).toBe('configured-ocr-endpoint');
  });

  it('marks every scanned page for manual review when OCR is off', async () => {
    process.env.OCR_PROVIDER = 'off';
    const res = await createConfiguredOcrAdapter().extractWithMetadata!(7, Buffer.from('x'), 'application/pdf');
    expect(res.requiresManualReview).toBe(true);
    expect(res.text).toContain('[MANUAL_REVIEW_REQUIRED page=7]');
  });

  it('keeps pages on this server when the workspace has not allowed outside services', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.OCR_ALLOW_EXTERNAL = 'true';
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const blocked = { externalAllowed: false, reason: 'This workspace keeps its data in Saudi Arabia only' };

    process.env.OCR_PROVIDER = 'gemini';
    delete process.env.OCR_ENDPOINT_URL;
    expect(createConfiguredOcrAdapter(blocked).name).not.toBe('gemini-vision-ocr');

    process.env.OCR_PROVIDER = 'endpoint';
    process.env.OCR_ENDPOINT_URL = 'https://ocr.example.internal/extract';
    const res = await createConfiguredOcrAdapter(blocked).extractWithMetadata!(1, Buffer.from('x'), 'image/png');
    expect(res.requiresManualReview).toBe(true);
    expect(res.text).toContain('Saudi Arabia only');

    process.env.OCR_PROVIDER = 'auto';
    expect(createConfiguredOcrAdapter(blocked).name).not.toBe('configured-ocr-endpoint');
    expect(fetchMock).not.toHaveBeenCalled();

    // A service on this machine never leaves the server, so the workspace switch does not apply to it.
    process.env.OCR_ENDPOINT_URL = 'http://127.0.0.1:8884/ocr';
    expect(createConfiguredOcrAdapter(blocked).name).toBe('configured-ocr-endpoint');

    // With the workspace's consent the server switch decides, as before.
    process.env.OCR_PROVIDER = 'gemini';
    expect(createConfiguredOcrAdapter({ externalAllowed: true }).name).toBe('gemini-vision-ocr');
  });
});
