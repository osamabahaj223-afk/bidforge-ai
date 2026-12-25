import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = path.resolve(__dirname, '../../src/components/bid');
const source = fs.readdirSync(DIR).filter((f) => f.endsWith('.tsx')).map((f) => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');

describe('links that scroll within the bid workspace', () => {
  // With two elements sharing an id the browser stops at the first, which may be the wrong card.
  it('each point at exactly one element', () => {
    const targets = new Set([...source.matchAll(/getElementById\('([\w-]+)'\)/g)].map((m) => m[1]!));
    expect(targets).toContain('approvals-card');
    for (const id of targets) expect(source.split(`id="${id}"`).length - 1, id).toBe(1);
  });

  it('"See approvals below" lands on the approvals card', () => {
    const card = source.slice(source.indexOf('id="approvals-card"'));
    expect(card.match(/title=\{tr\('([^']+)'\)\}/)?.[1]).toBe('Approvals');
  });
});
