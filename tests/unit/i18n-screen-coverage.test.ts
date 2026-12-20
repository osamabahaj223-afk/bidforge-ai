import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Catches screen text that is written as plain English instead of going through tr().
 *
 * The catalogue test in i18n-arabic.test.ts only sees text that already calls tr(). A merge on
 * 17 Dec 2026 replaced about 15 screens with copies that had no tr() at all, and that test stayed
 * green. This test reads every screen file and fails when English sits directly in the JSX, either
 * as text between tags or in a text prop (label, title, placeholder, description, hint,
 * aria-label, alt).
 */

const SRC = path.resolve(__dirname, '../../src');

/**
 * Screens that have not been translated yet. Each one shows English in Arabic mode. Remove a file
 * from this list once its text goes through tr(); do not add a file without a reason.
 */
const NOT_YET_TRANSLATED: Record<string, string> = {
  'components/bid/ProposalBuilderPanel.tsx': 'Guided proposal builder, added 16 Dec 2026, never translated',
  'components/bid/ReviewTab.tsx': 'Pending confirmations and leave-delegate approval, added 16 Dec 2026',
  'components/RichSectionView.tsx': 'Confirmation markers, added 16 Dec 2026',
  'components/ui/Skeleton.tsx': 'Screen-reader "Loading…" in a server component without the language context',
};

/** Files that must keep using tr(): the screens the 17 Dec merge stripped. */
const RESTORED_SCREENS = [
  'app/error.tsx',
  'app/global-error.tsx',
  'app/layout.tsx',
  'app/not-found.tsx',
  'components/AccountSecurityClient.tsx',
  'components/AdminClient.tsx',
  'components/AppShell.tsx',
  'components/DashboardClient.tsx',
  'components/KnowledgeClient.tsx',
  'components/LoginForm.tsx',
  'components/bid/BidAgentPanel.tsx',
  'components/bid/BidTrackingPanel.tsx',
  'components/bid/DraftingTab.tsx',
  'components/bid/EnvelopePanel.tsx',
  'components/bid/SubmissionReadinessPanel.tsx',
  'components/bid/TenderAssistantPanel.tsx',
];

const TEXT_PROPS = /\b(?:label|title|placeholder|description|hint|aria-label|alt)="([^"]*[a-z]{2}[^"]*)"/g;
const JSX_TEXT = />([^<>{}]*[A-Za-z]{2}[^<>{}]*)</g;
/** Looks like code (generics, arrows, comments) rather than words a person reads. */
const CODE_LIKE = /[();=|[\]\\]|=>|&&|\*\/|\/\*|^\s*,|^\s*\w+(?:\.\w+)*\s*$|\bReact\.\w|\bvoid,|\bconst\b|\bfunction\b|\breturn\b/;

function screenFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...screenFiles(full));
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function untranslatedText(source: string): string[] {
  const src = source.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');
  const hits: string[] = [];
  for (const m of src.matchAll(JSX_TEXT)) {
    const text = m[1]!.trim();
    if (!/[a-z]{2}/.test(text) || CODE_LIKE.test(text)) continue;
    hits.push(text.replace(/\s+/g, ' '));
  }
  for (const m of src.matchAll(TEXT_PROPS)) hits.push(m[1]!);
  return hits;
}

describe('screen text goes through tr()', () => {
  it('spots plain English in JSX and leaves translated text and code alone', () => {
    expect(untranslatedText('<p>Upload files</p>')).toEqual(['Upload files']);
    expect(untranslatedText('<Field label="Issue date" />')).toEqual(['Issue date']);
    expect(untranslatedText("<p>{tr('Upload files')}</p>")).toEqual([]);
    expect(untranslatedText("<Field label={tr('Issue date')} />")).toEqual([]);
    expect(untranslatedText('async function load(): Promise<void> { return; }')).toEqual([]);
    expect(untranslatedText('<Field placeholder="OPP-2026-102" />')).toEqual([]);
    expect(untranslatedText('const x: Record<string, { a: string }> = { a: 1 }, b: <T,>() => 1;')).toEqual([]);
  });

  it('has no plain English on any screen outside the not-yet-translated list', () => {
    const found: string[] = [];
    for (const file of [...screenFiles(path.join(SRC, 'components')), ...screenFiles(path.join(SRC, 'app'))]) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel in NOT_YET_TRANSLATED) continue;
      for (const text of untranslatedText(fs.readFileSync(file, 'utf8'))) found.push(`${rel}: ${text}`);
    }
    expect(found).toEqual([]);
  });

  it('keeps the not-yet-translated list honest', () => {
    for (const rel of Object.keys(NOT_YET_TRANSLATED)) {
      const file = path.join(SRC, rel);
      expect(fs.existsSync(file), `${rel} no longer exists; remove it from the list`).toBe(true);
      expect(untranslatedText(fs.readFileSync(file, 'utf8')).length, `${rel} is translated now; remove it from the list`).toBeGreaterThan(0);
    }
  });

  it('keeps Arabic on the screens the 17 Dec merge stripped', () => {
    for (const rel of RESTORED_SCREENS) {
      const src = fs.readFileSync(path.join(SRC, rel), 'utf8');
      expect(/\btr\(/.test(src), `${rel} has no tr() calls`).toBe(true);
    }
  });
});

describe('server text shown on the restored screens', () => {
  it('has Arabic for the readiness and envelope notes', async () => {
    const { makeTr } = await import('@/lib/i18n/translate');
    const { DISCLAIMER } = await import('@/lib/saudi-tender/catalogue');
    const { ENVELOPE_DISCLAIMER } = await import('@/lib/gulf-tender/envelopes');
    const { ENVELOPE_MODE_TEXT } = await import('@/lib/gulf-tender/countries');
    const ar = makeTr('ar');
    for (const text of [DISCLAIMER, ENVELOPE_DISCLAIMER, ...Object.values(ENVELOPE_MODE_TEXT)]) {
      expect(ar(text)).not.toBe(text);
      expect(ar(text)).toMatch(/[\u0600-\u06FF]/);
    }
    expect(ar('Social insurance (GOSI) certificate is not ready yet.')).toMatch(/غير جاهز/);
  });
});
