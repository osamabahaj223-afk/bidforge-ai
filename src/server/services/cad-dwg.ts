import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Reading AutoCAD DWG files by converting them to DXF with LibreDWG's `dwg2dxf`, then reading the
 * DXF (cad-dxf.ts). Nothing is sent to any outside service.
 *
 * Switched on with DWG_READER (off by default):
 * - `spool` (recommended, used by deploy/docker-compose.yml): LibreDWG runs in its own container,
 *   `dwg-converter`, with no network, a read-only file system, no Linux capabilities, a memory
 *   and process limit, and per-file time, memory and file-size limits. The app and the converter
 *   share only a spool folder (DWG_SPOOL_DIR): the app drops `in/<id>.dwg`, the converter writes
 *   `out/<id>.dxf` or `out/<id>.err`. See deploy/dwg-converter/convert-loop.sh.
 * - `libredwg`: runs `dwg2dxf` (DWG2DXF_BIN) inside the app's own container, with a time limit.
 *   For development only: it has no network or memory isolation.
 *
 * Licence: LibreDWG is GPL-3.0. It is a separate program in a separate container image, never
 * linked into BidForge AI; docs/cad-uploads.md lists what shipping that image requires.
 */

export const DWG_MAGIC = /^AC10[0-9]{2}$/;

/** AutoCAD DWG files start with "AC10" and two digits that name the format version. */
export function isDwg(buf: Buffer): boolean {
  return buf.length >= 6 && DWG_MAGIC.test(buf.subarray(0, 6).toString('latin1'));
}

const LOCAL_TIMEOUT_MS = 120_000;
const DEFAULT_SPOOL_TIMEOUT_MS = 150_000;
/** The converter touches this file every loop; older than this means it is not running. */
const HEARTBEAT_MAX_AGE_MS = 30_000;
const MAX_DXF_BYTES = 200 * 1024 * 1024;
const CANNOT_CONVERT = 'This DWG could not be converted on this server. Export it to DXF or PDF from AutoCAD and upload that.';

export type DwgConverter = (input: Buffer) => Promise<Buffer>;
export type DwgReaderMode = 'off' | 'spool' | 'libredwg';

export class DwgConversionError extends Error {}

export function dwgReaderMode(): DwgReaderMode {
  const v = (process.env.DWG_READER ?? '').trim().toLowerCase();
  return v === 'spool' || v === 'libredwg' ? v : 'off';
}

export function dwgSpoolDir(): string {
  return process.env.DWG_SPOOL_DIR?.trim() || '/data/dwg-spool';
}

function spoolTimeoutMs(): number {
  const n = Number(process.env.DWG_SPOOL_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SPOOL_TIMEOUT_MS;
}

let localBinary: Promise<string | null> | null = null;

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

function localBinaryPath(): Promise<string | null> {
  if (!localBinary) {
    const bin = process.env.DWG2DXF_BIN?.trim() || 'dwg2dxf';
    localBinary = run(bin, ['--version'], 10_000)
      .then(() => bin)
      .catch(() => null);
  }
  return localBinary;
}

async function spoolIsLive(): Promise<boolean> {
  const stat = await fs.stat(path.join(dwgSpoolDir(), 'heartbeat')).catch(() => null);
  return Boolean(stat && Date.now() - stat.mtimeMs < HEARTBEAT_MAX_AGE_MS);
}

/** True when this server can read DWG right now (switched on, and the converter is there). */
export async function dwgReaderAvailable(): Promise<boolean> {
  const mode = dwgReaderMode();
  if (mode === 'spool') return spoolIsLive();
  if (mode === 'libredwg') return (await localBinaryPath()) !== null;
  return false;
}

/** Test hook: forget the cached check, after tests change DWG_READER. */
export function resetDwgConverterCache(): void {
  localBinary = null;
}

async function readDxfOutput(file: string): Promise<Buffer> {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat || stat.size === 0) throw new DwgConversionError(CANNOT_CONVERT);
  if (stat.size > MAX_DXF_BYTES) {
    throw new DwgConversionError('This drawing is too large to read. Export the sheets you need to PDF and upload those.');
  }
  return fs.readFile(file);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Hands the DWG to the isolated converter container through the spool folder. */
export const convertDwgViaSpool: DwgConverter = async (input) => {
  if (!(await spoolIsLive())) {
    throw new DwgConversionError('The DWG converter is not running on this server. Export the drawing to DXF or PDF and upload that.');
  }
  const root = dwgSpoolDir();
  const id = crypto.randomBytes(12).toString('hex');
  const inDir = path.join(root, 'in');
  await fs.mkdir(inDir, { recursive: true });
  const part = path.join(inDir, `${id}.part`);
  const ready = path.join(inDir, `${id}.dwg`);
  const dxf = path.join(root, 'out', `${id}.dxf`);
  const err = path.join(root, 'out', `${id}.err`);
  // Written under another name and then renamed, so the converter never picks up half a file.
  await fs.writeFile(part, input, { mode: 0o600 });
  await fs.rename(part, ready);

  const deadline = Date.now() + spoolTimeoutMs();
  try {
    while (Date.now() < deadline) {
      if (await fs.stat(dxf).catch(() => null)) return await readDxfOutput(dxf);
      if (await fs.stat(err).catch(() => null)) throw new DwgConversionError(CANNOT_CONVERT);
      await sleep(250);
    }
    throw new DwgConversionError('Converting this DWG took too long. Export it to DXF or PDF from AutoCAD and upload that.');
  } finally {
    await Promise.all([part, ready, dxf, err].map((f) => fs.rm(f, { force: true })));
  }
};

/** Development only: runs dwg2dxf in this container. */
export const convertDwgLocally: DwgConverter = async (input) => {
  const bin = await localBinaryPath();
  if (!bin) {
    throw new DwgConversionError('DWG reading is not switched on on this server. Export the drawing to DXF or PDF and upload that.');
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bidforge-dwg-'));
  try {
    const inFile = path.join(dir, 'input.dwg');
    const outFile = path.join(dir, 'output.dxf');
    await fs.writeFile(inFile, input, { mode: 0o600 });
    try {
      await run(bin, ['-y', '-o', outFile, inFile], LOCAL_TIMEOUT_MS, dir);
    } catch {
      // dwg2dxf exits non-zero on recoverable warnings too; the output file decides below.
    }
    return await readDxfOutput(outFile);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

/** Converts a DWG to ASCII DXF with the reader this server has switched on. */
export const convertDwg: DwgConverter = async (input) => {
  const mode = dwgReaderMode();
  if (mode === 'spool') return convertDwgViaSpool(input);
  if (mode === 'libredwg') return convertDwgLocally(input);
  throw new DwgConversionError('DWG reading is not switched on on this server. Export the drawing to DXF or PDF and upload that.');
};
