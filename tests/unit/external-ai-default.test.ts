import { afterEach, describe, expect, it } from 'vitest';
import { externalInferenceAllowed, getConfig } from '@/server/config';

const saved = process.env.AI_ALLOW_EXTERNAL_INFERENCE;

afterEach(() => {
  if (saved === undefined) delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
  else process.env.AI_ALLOW_EXTERNAL_INFERENCE = saved;
});

describe('external AI on the server', () => {
  it('is allowed when the setting is missing, empty or true', () => {
    expect(externalInferenceAllowed(undefined)).toBe(true);
    expect(externalInferenceAllowed('')).toBe(true);
    expect(externalInferenceAllowed('true')).toBe(true);
    expect(externalInferenceAllowed(' TRUE ')).toBe(true);
  });

  it('is switched off only by an explicit false', () => {
    for (const off of ['false', 'FALSE', ' false ', '0', 'no', 'off']) {
      expect(externalInferenceAllowed(off)).toBe(false);
    }
  });

  it('is on in the config when the variable is not set', () => {
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    expect(getConfig().aiAllowExternalInference).toBe(true);
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'false';
    expect(getConfig().aiAllowExternalInference).toBe(false);
  });
});
