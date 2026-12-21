import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { GET as getSystemHealth } from '@/app/api/admin/system-health/route';
import { clamdStatus, parseScanReply, scanBuffer } from '@/server/security/antivirus';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

/**
 * A stand-in for clamd that speaks its real socket protocol (z-commands, INSTREAM chunks with 4-byte
 * big-endian lengths, NUL-terminated replies). It reports a file as infected when it contains MARKER.
 */
const MARKER = 'BIDFORGE-CLAMAV-TEST-MARKER-7f3a';
type Mode = 'normal' | 'error' | 'silent';

function startFakeClamd(mode: () => Mode): Promise<{ port: number; close: () => Promise<void>; streams: number[] }> {
  const streams: number[] = [];
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let command: string | null = null;
    const body: Buffer[] = [];
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (command === null) {
        const nul = buf.indexOf(0);
        if (nul < 0) return;
        command = buf.subarray(1, nul).toString('utf8');
        buf = buf.subarray(nul + 1);
        if (mode() === 'silent') return;
        if (command === 'PING') return void sock.end('PONG\0');
        if (command === 'VERSION') return void sock.end(`ClamAV 1.4.1/27500/${new Date().toUTCString().replace(',', '')}\0`);
      }
      if (command !== 'INSTREAM') return;
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (len === 0) {
          const file = Buffer.concat(body);
          streams.push(file.length);
          if (mode() === 'error') return void sock.end('INSTREAM size limit exceeded. ERROR\0');
          return void sock.end(file.includes(Buffer.from(MARKER)) ? 'stream: BidForge.Test.Marker FOUND\0' : 'stream: OK\0');
        }
        if (buf.length < 4 + len) return;
        body.push(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
      }
    });
    sock.on('error', () => undefined);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve({ port, streams, close: () => new Promise((r) => server.close(() => r())) });
    })
  );
}

function useClamd(port: number, timeoutMs = 3000) {
  process.env.MALWARE_SCANNER = 'clamd';
  process.env.CLAMD_HOST = '127.0.0.1';
  process.env.CLAMD_PORT = String(port);
  process.env.CLAMD_TIMEOUT_MS = String(timeoutMs);
}
function clearClamd() {
  for (const k of ['MALWARE_SCANNER', 'CLAMD_HOST', 'CLAMD_PORT', 'CLAMD_TIMEOUT_MS', 'CLAMD_SOCKET']) delete process.env[k];
}

describe('ClamAV reply parsing', () => {
  it('reads clean, infected and error replies', () => {
    expect(parseScanReply('stream: OK')).toEqual({ status: 'clean', engine: 'clamd' });
    expect(parseScanReply('stream: Win.Test.EICAR_HDB-1 FOUND')).toEqual({ status: 'infected', engine: 'clamd', signature: 'Win.Test.EICAR_HDB-1' });
    expect(parseScanReply('INSTREAM size limit exceeded. ERROR').status).toBe('error');
    expect(parseScanReply('').status).toBe('error');
  });
});

describe('ClamAV scanning (protocol stand-in)', () => {
  let mode: Mode = 'normal';
  let fake: Awaited<ReturnType<typeof startFakeClamd>>;
  beforeEach(async () => {
    mode = 'normal';
    fake = await startFakeClamd(() => mode);
    useClamd(fake.port);
  });
  afterEach(async () => {
    clearClamd();
    await fake.close();
  });

  it('is off unless MALWARE_SCANNER is clamd, and treats the old clamav_icap value as clamd', async () => {
    clearClamd();
    expect(await scanBuffer(Buffer.from('hello'))).toEqual({ status: 'disabled' });
    process.env.MALWARE_SCANNER = 'clamav_icap';
    process.env.CLAMD_HOST = '127.0.0.1';
    process.env.CLAMD_PORT = String(fake.port);
    expect((await scanBuffer(Buffer.from('hello'))).status).toBe('clean');
  });

  it('streams large files in chunks and passes clean ones', async () => {
    const big = Buffer.alloc(300 * 1024, 'a');
    expect(await scanBuffer(big)).toEqual({ status: 'clean', engine: 'clamd' });
    expect(fake.streams.at(-1)).toBe(big.length);
  });

  it('quarantines an infected file and refuses one it could not scan', async () => {
    const infected = await inspectUploadedFile('notes.txt', Buffer.from(`Meeting notes ${MARKER}`));
    expect(infected).toMatchObject({ ok: false, scanStatus: 'quarantined', code: 'antivirus_infected' });
    expect(infected.reason).toContain('BidForge.Test.Marker');

    mode = 'error';
    expect(await inspectUploadedFile('notes.txt', Buffer.from('clean text'))).toMatchObject({ ok: false, scanStatus: 'failed', code: 'antivirus_unavailable' });
  });

  it('fails closed when clamd is down or does not answer', async () => {
    mode = 'silent';
    useClamd(fake.port, 300);
    expect(await inspectUploadedFile('notes.txt', Buffer.from('clean text'))).toMatchObject({ ok: false, code: 'antivirus_unavailable' });
    await fake.close();
    const free = await startFakeClamd(() => 'normal');
    const port = free.port;
    await free.close(); // nothing listens on this port now
    useClamd(port);
    const res = await inspectUploadedFile('notes.txt', Buffer.from('clean text'));
    expect(res).toMatchObject({ ok: false, code: 'antivirus_unavailable' });
    fake = await startFakeClamd(() => mode); // for afterEach
  });

  it('still runs the built-in rules first', async () => {
    const exe = Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.alloc(100)]);
    expect(await inspectUploadedFile('tender.txt', exe)).toMatchObject({ ok: false, scanStatus: 'quarantined' });
    expect(fake.streams).toHaveLength(0);
  });

  it('reports the engine and signatures for System health', async () => {
    const s = await clamdStatus();
    expect(s).toMatchObject({ reachable: true, engine: 'ClamAV 1.4.1', signatureVersion: '27500' });
  });
});

describe('ClamAV on the upload route and System health', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  let mode: Mode = 'normal';
  let fake: Awaited<ReturnType<typeof startFakeClamd>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    mode = 'normal';
    fake = await startFakeClamd(() => mode);
    useClamd(fake.port);
  });
  afterEach(async () => {
    clearClamd();
    await fake.close();
    await ctx.cleanup();
  });

  async function upload(name: string, bytes: Buffer) {
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(bytes)], name));
    return uploadFile(
      buildAuthedRequest({ url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/files', userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh', formData: fd }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
  }

  it('refuses an infected upload, stores nothing and audits the rejection', async () => {
    const before = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM source_files WHERE tenant_id = 'ten_demo_riyadh'`);
    const zip = new JSZip();
    zip.file('scope.txt', `Scope ${MARKER}`);
    const res = await upload('tender.zip', await zip.generateAsync({ type: 'nodebuffer' }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('antivirus_infected');
    const after = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM source_files WHERE tenant_id = 'ten_demo_riyadh'`);
    expect(Number(after!.n)).toBe(Number(before!.n));
    const audit = await ctx.db.queryOne<{ metadata_json: string }>(
      `SELECT metadata_json FROM audit_events WHERE tenant_id = 'ten_demo_riyadh' AND event_type = 'file.upload_rejected' ORDER BY created_at DESC LIMIT 1`
    );
    expect(audit!.metadata_json).toContain('antivirus_infected');
  });

  it('accepts a clean upload', async () => {
    const res = await upload('scope.txt', Buffer.from('The supplier shall provide helpdesk support.'));
    expect(res.status).toBe(201);
  });

  it('shows the scanner in System health, and an error when it does not answer', async () => {
    const url = 'http://localhost:3000/api/admin/system-health';
    const ok = await (await getSystemHealth(buildAuthedRequest({ url, method: 'GET', userId: 'usr_admin_a', tenantId: 'ten_demo_riyadh' }))).json();
    expect(ok.checks.find((c: { key: string }) => c.key === 'malware_scanning')).toMatchObject({ status: 'ok' });
    await fake.close();
    const free = await startFakeClamd(() => 'normal');
    const port = free.port;
    await free.close();
    useClamd(port);
    const down = await (await getSystemHealth(buildAuthedRequest({ url, method: 'GET', userId: 'usr_admin_a', tenantId: 'ten_demo_riyadh' }))).json();
    expect(down.checks.find((c: { key: string }) => c.key === 'malware_scanning')).toMatchObject({ status: 'error' });
    expect(down.status).toBe('error');
    fake = await startFakeClamd(() => mode);
  });
});

/**
 * Against a real clamd: set CLAMD_TEST_PORT (and CLAMD_TEST_HOST) to a running daemon whose database
 * includes the BidForge test signature:
 *   BidForge.Test.Marker:0:*:424944464f5247452d434c414d41562d544553542d4d41524b45522d37663361
 * saved as bidforge-test.ndb in its DatabaseDirectory.
 */
describe.runIf(Boolean(process.env.CLAMD_TEST_PORT))('ClamAV scanning (real clamd)', () => {
  beforeEach(() => {
    process.env.MALWARE_SCANNER = 'clamd';
    process.env.CLAMD_HOST = process.env.CLAMD_TEST_HOST ?? '127.0.0.1';
    process.env.CLAMD_PORT = process.env.CLAMD_TEST_PORT!;
  });
  afterEach(() => clearClamd());

  it('answers PING and VERSION', async () => {
    const s = await clamdStatus();
    expect(s.reachable).toBe(true);
    expect(s.engine).toMatch(/^ClamAV /);
  });

  it('passes a clean file and finds the test signature, also inside a ZIP', async () => {
    expect((await scanBuffer(Buffer.from('clean tender text'))).status).toBe('clean');
    expect(await scanBuffer(Buffer.from(`x ${MARKER} y`))).toMatchObject({ status: 'infected', signature: expect.stringContaining('BidForge.Test.Marker') });
    const zip = new JSZip();
    zip.file('inner/scope.txt', `Scope ${MARKER}`);
    const res = await inspectUploadedFile('tender.zip', await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    expect(res).toMatchObject({ ok: false, code: 'antivirus_infected' });
  });
});
