#!/usr/bin/env node
// Encrypts and decrypts BidForge backup archives with a password, using only Node's own crypto.
//
//   BACKUP_PASSWORD=... node scripts/backup-crypto.mjs encrypt <archive> <output.bfbak>
//   BACKUP_PASSWORD=... node scripts/backup-crypto.mjs verify  <backup.bfbak>
//   BACKUP_PASSWORD=... node scripts/backup-crypto.mjs decrypt <backup.bfbak> <archive>
//
// Format: "BFBAK1\n" | salt (16) | iv (12) | AES-256-GCM ciphertext | tag (16).
// The key comes from the password with scrypt (N=2^15, r=8, p=1). A wrong password or any change to
// the file fails the tag check, and decrypt then removes its partial output.
// The password is read from the environment only, so it never appears in a command line.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('BFBAK1\n', 'utf8');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES;
const MIN_PASSWORD = 12;

function deriveKey(password, salt) {
  return crypto.scryptSync(password, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

function password() {
  const value = process.env.BACKUP_PASSWORD ?? '';
  if (value.length < MIN_PASSWORD) {
    throw new Error(`The backup password must be at least ${MIN_PASSWORD} characters.`);
  }
  return value;
}

async function encrypt(input, output) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(password(), salt), iv);
  fs.writeFileSync(output, Buffer.concat([MAGIC, salt, iv]), { mode: 0o600 });
  await pipeline(fs.createReadStream(input), cipher, fs.createWriteStream(output, { flags: 'a' }));
  fs.appendFileSync(output, cipher.getAuthTag());
}

async function open(input, sink) {
  const size = fs.statSync(input).size;
  if (size < HEADER_BYTES + TAG_BYTES) throw new Error('This is not a BidForge backup file (too short).');
  const fd = fs.openSync(input, 'r');
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    fs.readSync(fd, header, 0, HEADER_BYTES, 0);
    fs.readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('This is not a BidForge backup file.');
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const iv = header.subarray(MAGIC.length + SALT_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(password(), salt), iv);
  decipher.setAuthTag(tag);
  const body = size - HEADER_BYTES - TAG_BYTES;
  const source =
    body > 0
      ? fs.createReadStream(input, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 })
      : (async function* empty() {})();
  try {
    await pipeline(source, decipher, sink);
  } catch {
    throw new Error('The password is wrong, or the backup file was changed or damaged.');
  }
}

async function main() {
  const [mode, input, output] = process.argv.slice(2);
  if (mode === 'encrypt' && input && output) {
    await encrypt(input, output);
    console.log('Backup encrypted.');
  } else if (mode === 'verify' && input) {
    await open(input, new Writable({ write: (_chunk, _enc, done) => done() }));
    console.log('Backup checked: the password opens it and nothing in it has changed.');
  } else if (mode === 'decrypt' && input && output) {
    try {
      await open(input, fs.createWriteStream(output, { mode: 0o600 }));
    } catch (err) {
      fs.rmSync(output, { force: true });
      throw err;
    }
    console.log('Backup decrypted.');
  } else {
    console.error('Usage: backup-crypto.mjs encrypt <archive> <output> | verify <backup> | decrypt <backup> <archive>');
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
