import net from 'node:net';
import { getConfig } from '../config';

/**
 * ClamAV's clamd daemon, spoken to directly over its socket protocol (no extra package). A file is
 * streamed with INSTREAM in chunks; clamd answers "stream: OK" or "stream: <signature> FOUND".
 *
 * When the scanner is switched on, it fails closed: an infected file is quarantined, and a file that
 * cannot be scanned (clamd down, a timeout, a size limit, any error) is refused, never let through.
 * The built-in checks in file-guard.ts still run first.
 */
export type ScanOutcome =
  | { status: 'disabled' }
  | { status: 'clean'; engine: 'clamd' }
  | { status: 'infected'; engine: 'clamd'; signature: string }
  | { status: 'error'; engine: 'clamd'; reason: string };

const CHUNK = 64 * 1024;

interface ClamdTarget {
  host: string;
  port: number;
  socket?: string;
  timeoutMs: number;
}

function target(): ClamdTarget {
  const cfg = getConfig();
  return { host: cfg.clamdHost, port: cfg.clamdPort, socket: cfg.clamdSocket, timeoutMs: cfg.clamdTimeoutMs };
}

/** Sends one z-terminated command (and optional stream body) and returns clamd's reply without the NUL. */
function clamdCommand(t: ClamdTarget, command: string, body?: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = t.socket ? net.createConnection({ path: t.socket }) : net.createConnection({ host: t.host, port: t.port });
    const chunks: Buffer[] = [];
    let done = false;
    const finish = (err: Error | null, value?: string) => {
      if (done) return;
      done = true;
      sock.destroy();
      if (err) reject(err);
      else resolve(value ?? '');
    };
    sock.setTimeout(t.timeoutMs, () => finish(new Error('clamd did not answer in time')));
    sock.on('error', (err) => finish(err));
    sock.on('data', (d) => {
      chunks.push(d);
      const all = Buffer.concat(chunks);
      const nul = all.indexOf(0);
      if (nul >= 0) finish(null, all.subarray(0, nul).toString('utf8').trim());
    });
    sock.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8').replace(/\0+$/, '').trim()));
    sock.on('connect', () => {
      sock.write(`z${command}\0`);
      if (body) {
        for (let i = 0; i < body.length; i += CHUNK) {
          const part = body.subarray(i, i + CHUNK);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(part.length, 0);
          sock.write(len);
          sock.write(part);
        }
        sock.write(Buffer.alloc(4)); // zero-length chunk ends the stream
      }
    });
  });
}

/** Parses an INSTREAM reply. Exported for tests. */
export function parseScanReply(reply: string): ScanOutcome {
  const text = reply.replace(/^stream:\s*/i, '').trim();
  if (/^OK$/i.test(text)) return { status: 'clean', engine: 'clamd' };
  const found = /^(.+?)\s+FOUND$/i.exec(text);
  if (found) return { status: 'infected', engine: 'clamd', signature: found[1]!.trim().slice(0, 200) };
  return { status: 'error', engine: 'clamd', reason: text ? text.slice(0, 200) : 'empty reply from clamd' };
}

export async function scanBuffer(buffer: Buffer): Promise<ScanOutcome> {
  if (getConfig().malwareScanner !== 'clamd') return { status: 'disabled' };
  try {
    return parseScanReply(await clamdCommand(target(), 'INSTREAM', buffer));
  } catch (err) {
    return { status: 'error', engine: 'clamd', reason: (err as Error).message.slice(0, 200) };
  }
}

export interface ClamdStatus {
  reachable: boolean;
  /** "ClamAV 1.4.1" */
  engine?: string;
  /** Signature database version and date, as clamd reports them. */
  signatureVersion?: string;
  signatureDate?: string;
  error?: string;
}

/** PING and VERSION, for System health. */
export async function clamdStatus(): Promise<ClamdStatus> {
  const t = target();
  try {
    const pong = await clamdCommand({ ...t, timeoutMs: Math.min(t.timeoutMs, 5000) }, 'PING');
    if (pong !== 'PONG') return { reachable: false, error: `unexpected reply: ${pong.slice(0, 80)}` };
    const version = await clamdCommand({ ...t, timeoutMs: Math.min(t.timeoutMs, 5000) }, 'VERSION');
    // "ClamAV 1.4.1/27500/Sat Dec 20 09:23:54 2026"
    const [engine, signatureVersion, signatureDate] = version.split('/');
    return { reachable: true, engine: engine?.trim(), signatureVersion: signatureVersion?.trim(), signatureDate: signatureDate?.trim() };
  } catch (err) {
    return { reachable: false, error: (err as Error).message.slice(0, 200) };
  }
}
