import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Optional reading of AutoCAD DWG files, by converting them to DXF on our own server with
 * LibreDWG's `dwg2dxf` and then reading the DXF.
 *
 * Off unless the server operator switches it on with DWG_READER=libredwg and installs LibreDWG:
 * - Licence: LibreDWG is GPL-3.0. It is run as a separate program, not linked into BidForge AI,
 *   but shipping it inside a product image still brings GPL duties for that program. The owner
 *   decides whether to install it (docs/cad-uploads.md).
 * - Safety: DWG is a complex binary format and LibreDWG parses it in C. It runs with fixed
 *   arguments, no shell, a time limit, a minimal environment and a private temp folder that is
 *   removed afterwards. Nothing is sent to any outside service.
 *
 * When it is off, a DWG upload is refused with a message asking for a DXF or PDF export instead.
 */

export const DWG_MAGIC = /^AC10[0-9]{2}$/;

/** AutoCAD DWG files start with "AC10" and two digits that name the format version. */
export function isDwg(buf: Buffer): boolean {
  return buf.length >= 6 && DWG_MAGIC.test(buf.subarray(0, 6).toString('latin1'));
}

const CONVERT_TIMEOUT_MS = 120_000;
const MAX_DXF_BYTES = 200 * 1024 * 1024;

export type DwgConverter = (input: Buffer) => Promise<Buffer>;

let availability: Promise<string | null> | null = null;

function run(file: string, args: string[], timeoutMs: number, cwd?: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        cwd,
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' } as unknown as NodeJS.ProcessEnv,
        encoding: 'utf8',
      },
      (err: Error | null, stdout: string, stderr: string) => {
        if (err) reject(Object.assign(err, { stderr: String(stderr) }));
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

/** The dwg2dxf program to use, or null when DWG reading is off or the program is missing. */
export function dwgConverterBinary(): Promise<string | null> {
  if ((process.env.DWG_READER ?? '').trim().toLowerCase() !== 'libredwg') return Promise.resolve(null);
  if (!availability) {
    const bin = process.env.DWG2DXF_BIN?.trim() || 'dwg2dxf';
    availability = run(bin, ['--version'], 10_000)
      .then(() => bin)
      .catch(() => null);
  }
  return availability;
}

/** Test hook: forget the cached check, after tests change DWG_READER. */
export function resetDwgConverterCache(): void {
  availability = null;
}

/** Converts a DWG to ASCII DXF with LibreDWG. Throws when reading is off or conversion fails. */
export const convertDwgWithLibreDwg: DwgConverter = async (input) => {
  const bin = await dwgConverterBinary();
  if (!bin) throw new Error('DWG reading is not switched on on this server. Export the drawing to DXF or PDF and upload that.');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bidforge-dwg-'));
  try {
    const inFile = path.join(dir, 'input.dwg');
    const outFile = path.join(dir, 'output.dxf');
    await fs.writeFile(inFile, input, { mode: 0o600 });
    try {
      await run(bin, ['-y', '-o', outFile, inFile], CONVERT_TIMEOUT_MS, dir);
    } catch {
      // dwg2dxf exits non-zero on recoverable warnings too; the output file decides below.
    }
    const stat = await fs.stat(outFile).catch(() => null);
    if (!stat || stat.size === 0) {
      throw new Error('This DWG could not be converted on this server. Export it to DXF or PDF from AutoCAD and upload that.');
    }
    if (stat.size > MAX_DXF_BYTES) throw new Error('This drawing is too large to read. Export the sheets you need to PDF and upload those.');
    return await fs.readFile(outFile);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};
