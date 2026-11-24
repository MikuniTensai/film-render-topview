// Penjaga tes: semua tes fitur Claude wajib memakai tiruan, tidak pernah Claude asli.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_CLAUDE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-claude.mjs');

export function assertFakeClaude() {
  const bin = process.env.STORYBOARD_CLAUDE_BIN;
  if (!bin || path.resolve(bin) !== FAKE_CLAUDE) {
    throw new Error(`STORYBOARD_CLAUDE_BIN harus menunjuk ${FAKE_CLAUDE}, bukan ${bin || '(kosong)'}. Tes tidak boleh memanggil Claude asli.`);
  }
}

export function useFakeClaude() {
  process.env.STORYBOARD_CLAUDE_BIN = FAKE_CLAUDE;
  assertFakeClaude();
}

/** Isi berkas log tiruan (satu objek per panggilan -p). */
export function fakeCalls(logFile) {
  if (!fs.existsSync(logFile)) return [];
  return fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
