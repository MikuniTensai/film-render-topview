// Pemanggil `codex exec` (Codex CLI yang terpasang, login ChatGPT Ay) untuk satu gambar panel.
// Tanpa shell, satu folder sementara per job, dan Codex hanya boleh menulis di folder itu.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findWindowsExe, isExecutable, runProcess } from './claude-runner.mjs';

const STATUS_TIMEOUT_MS = 10_000;
const DETAIL_MAX = 500;
export const RESULT_NAME = 'hasil.png';
const LAST_MESSAGE_NAME = 'pesan-terakhir.txt';

// Pesan batas pemakaian dan login kedaluwarsa `codex exec` belum pernah terlihat di aplikasi ini,
// jadi polanya longgar. Pesan asli Codex selalu ikut dikutip ke panel.
const USAGE_LIMIT_PATTERN = /usage limit|rate limit|limit reached|too many requests|\b429\b|quota|try again (in|at|later)/i;
const NOT_LOGGED_IN_PATTERN = /not logged in|codex login|unauthori[sz]ed|\b401\b|(login|session|token) (has )?expired|sign in again/i;

const MESSAGES = {
  'not-installed': 'Codex CLI tidak ditemukan di PC ini.',
  'not-logged-in': 'Codex belum login. Jalankan "codex login" di terminal, lalu generate lagi.',
  'usage-limit': 'Jatah Codex sedang habis (usage atau rate limit). Coba lagi setelah jatahnya pulih.',
  timeout: 'Codex belum selesai dalam batas waktu.',
  cancelled: 'Dibatalkan.',
  'no-image': 'Codex selesai tanpa gambar.',
  failed: 'Codex berhenti dengan galat.',
};

export function codexError(code, detail = null) {
  const text = detail ? String(detail).trim().slice(-DETAIL_MAX) : '';
  return { code, message: MESSAGES[code], detail: text || null };
}

/** Teks galat untuk panel: pesan aplikasi, lalu kutipan Codex bila ada. */
export const errorText = (error) => (error.detail ? `${error.message} Pesan Codex: "${error.detail}"` : error.message);

// Biner asli paket npm @openai/codex untuk Windows: di dalam paket (npm bersarang) atau diangkat ke node_modules.
const CODEX_NPM_EXES = ['x64', 'arm64'].flatMap((arch) => {
  const triple = arch === 'x64' ? 'x86_64-pc-windows-msvc' : 'aarch64-pc-windows-msvc';
  const vendor = path.join(`codex-win32-${arch}`, 'vendor', triple, 'bin', 'codex.exe');
  return [path.join('node_modules', '@openai', 'codex', 'node_modules', '@openai', vendor), path.join('node_modules', '@openai', vendor)];
});

/** Codex mandiri dari install.ps1: ~/.codex/packages/standalone/releases/<auto-update-version>/bin/codex.exe. */
function standaloneCodex() {
  const root = path.join(os.homedir(), '.codex', 'packages', 'standalone');
  try {
    const release = fs.readFileSync(path.join(root, 'auto-update-version'), 'utf8').trim();
    return release && !/[\\/]|\.\./.test(release) ? [path.join(root, 'releases', release, 'bin', 'codex.exe')] : [];
  } catch {
    return [];
  }
}

/**
 * STORYBOARD_CODEX_BIN, lalu PATH, lalu ~/.local/bin/codex (aplikasi dari menu desktop sering
 * tidak mewarisi PATH terminal). Variabel yang diisi tapi salah tidak dilewati diam-diam ke PATH.
 * Windows mencari codex.exe (findWindowsExe). Codex mandiri didahulukan dari salinan npm, karena
 * codex-code-mode-host.exe salinan npm melewati batas path 260 karakter Windows sehingga image_gen tidak bisa jalan
 * (catatan di shim ~/.local/bin/codex.cmd PC Ay). `platform` hanya untuk tes.
 */
export function resolveCodexBin(platform = process.platform) {
  const fromEnv = process.env.STORYBOARD_CODEX_BIN;
  if (fromEnv) return isExecutable(fromEnv) ? fromEnv : null;
  if (platform === 'win32') return findWindowsExe('codex', { npmExes: CODEX_NPM_EXES, preferred: standaloneCodex() });
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir && isExecutable(path.join(dir, 'codex'))) return path.join(dir, 'codex');
  }
  const local = path.join(os.homedir(), '.local', 'bin', 'codex');
  return isExecutable(local) ? local : null;
}

// Selalu memakai login Codex yang tersimpan (jatah langganan Ay), tidak pernah API key berbayar dari lingkungan.
function childEnv() {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  return env;
}

/** `codex login status`: keluar 0 dengan "Logged in ..." berarti siap. */
export async function getCodexStatus() {
  const bin = resolveCodexBin();
  if (!bin) return { state: 'not-installed' };
  const run = await runProcess(bin, ['login', 'status'], { timeoutMs: STATUS_TIMEOUT_MS, cwd: os.tmpdir(), env: childEnv() });
  if (run.spawnError) return { state: 'not-installed' };
  const text = `${run.stdout}\n${run.stderr}`.trim();
  if (run.timedOut) return { state: 'failed', detail: '"codex login status" tidak menjawab dalam 10 detik.' };
  if (run.code === 0 && /logged in/i.test(text) && !/not logged in/i.test(text)) return { state: 'ready' };
  return { state: 'not-logged-in', detail: text.slice(0, DETAIL_MAX) || null };
}

/**
 * Argumen `codex exec`. Prompt lewat stdin (tanpa argumen posisi), jadi `--image` boleh terakhir
 * walau opsinya menerima banyak nilai.
 * --json: baris peristiwa, dibaca untuk thread_id dan pesan galat.
 * --sandbox workspace-write + --cd folder job: perintah Codex hanya boleh menulis di folder sementara itu.
 * --skip-git-repo-check: folder job bukan repo git.
 * --output-last-message: kutipan bila Codex selesai tanpa gambar.
 */
export function codexArgs(jobDir, images) {
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox', 'workspace-write',
    '--cd', jobDir,
    '--output-last-message', path.join(jobDir, LAST_MESSAGE_NAME),
    '--color', 'never',
    ...images.flatMap((file) => ['--image', file]),
  ];
}

/**
 * thread_id dan pesan galat dari keluaran `--json`.
 * shortcut: nama peristiwa (thread.started, error, turn.failed) dari bentuk `codex exec --json` yang dikenal,
 * belum dicocokkan dengan keluaran 0.172.0 asli; baris yang tidak dikenal dilewati.
 */
export function readEvents(stdout) {
  let threadId = null;
  const errors = [];
  for (const line of stdout.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'thread.started' && typeof event.thread_id === 'string') threadId = event.thread_id;
    if (event.type === 'error' && event.message) errors.push(String(event.message));
    if (event.type === 'turn.failed' && event.error?.message) errors.push(String(event.error.message));
  }
  return { threadId, errors };
}

/** PNG atau JPEG menurut byte awal; selain itu null. */
export function imageKind(bytes) {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

async function readImage(file) {
  try {
    const bytes = await fsp.readFile(file);
    const extension = imageKind(bytes);
    return extension ? { bytes, extension, file } : null;
  } catch {
    return null;
  }
}

async function newestImage(dir, sinceMs, depth = 2) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const found = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && depth > 0) {
      const inner = await newestImage(full, sinceMs, depth - 1);
      if (inner) found.push(inner);
    } else if (entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name)) {
      const stat = await fsp.stat(full);
      if (stat.mtimeMs >= sinceMs) found.push({ file: full, mtimeMs: stat.mtimeMs });
    }
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const item of found) {
    const image = await readImage(item.file);
    if (image) return { ...image, mtimeMs: item.mtimeMs };
  }
  return null;
}

const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

/** `exec-*.png` terbaru di $CODEX_HOME/generated_images/<id sesi>/ yang dibuat sejak `sinceMs`. */
async function newestExecImage(sinceMs) {
  const root = path.join(codexHome(), 'generated_images');
  let sessions;
  try {
    sessions = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return null;
  }
  const found = [];
  for (const session of sessions.filter((entry) => entry.isDirectory())) {
    const dir = path.join(root, session.name);
    const stat = await fsp.stat(dir).catch(() => null);
    if (!stat || stat.mtimeMs < sinceMs) continue; // folder sesi lama tidak dibuka
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (!/^exec-.*\.png$/i.test(name)) continue;
      const file = path.join(dir, name);
      const fileStat = await fsp.stat(file).catch(() => null);
      if (fileStat && fileStat.mtimeMs >= sinceMs) found.push({ file, mtimeMs: fileStat.mtimeMs });
    }
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const item of found) {
    const image = await readImage(item.file);
    if (image) return image;
  }
  return null;
}

/**
 * Hasil gambar, dicari berurutan:
 * 1. path yang diminta di prompt (agen Codex menyalin hasil ke sana, terbukti di uji nyata 25 Nov 2026);
 * 2. gambar baru lain di folder job;
 * 3. folder sesi ini $CODEX_HOME/generated_images/<thread_id>/ (tempat asli image_gen menurut CATATAN.md);
 * 4. exec-*.png terbaru di generated_images/ yang dibuat setelah job mulai.
 * shortcut: cadangan 4 bisa mengambil gambar sesi `codex exec` lain milik Ay yang selesai di waktu yang sama;
 * hanya dipakai bila thread_id tidak terbaca dari --json. Hapus cadangan ini bila thread_id selalu ada.
 * `ownOnly`: hanya langkah 1 sampai 3 (folder job dan folder sesi job ini), tanpa cadangan 4.
 */
export async function findResult(jobDir, threadId, sinceMs, { ownOnly = false } = {}) {
  const target = await readImage(path.join(jobDir, RESULT_NAME));
  if (target) return { ...target, source: 'target' };
  const inJob = await newestImage(jobDir, sinceMs);
  if (inJob) return { ...inJob, source: 'job-dir' };
  if (threadId && /^[\w-]+$/.test(threadId)) {
    const inHome = await newestImage(path.join(codexHome(), 'generated_images', threadId), ownOnly ? sinceMs : 0, 0);
    return inHome ? { ...inHome, source: 'codex-home' } : null;
  }
  if (ownOnly) return null;
  const recent = await newestExecImage(sinceMs);
  return recent ? { ...recent, source: 'codex-home-recent' } : null;
}

// PNG utuh berakhir dengan chunk IEND, JPEG dengan penanda EOI.
const PNG_END = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const isWhole = ({ bytes, extension }) =>
  extension === 'png' ? bytes.subarray(-8).equals(PNG_END) : bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;

function classifyText(text) {
  if (USAGE_LIMIT_PATTERN.test(text)) return 'usage-limit';
  if (NOT_LOGGED_IN_PATTERN.test(text)) return 'not-logged-in';
  return 'failed';
}

/**
 * Satu `codex exec`. `jobDir` folder kosong milik job ini; `images` path gambar acuan.
 * Hasil: { ok: true, bytes, extension, source, threadId, ms } atau { ok: false, error, threadId, ms }.
 * `timedOut: true` pada hasil ok: gambar sudah jadi, tetapi Codex dihentikan karena batas waktu.
 */
export async function runCodexImage({ prompt, images, jobDir, signal, timeoutMs }) {
  const started = Date.now();
  const done = (result) => ({ ...result, ms: Date.now() - started });
  if (signal?.aborted) return done({ ok: false, error: codexError('cancelled'), threadId: null });
  const bin = resolveCodexBin();
  if (!bin) return done({ ok: false, error: codexError('not-installed'), threadId: null });

  // Batas waktu mtime dikurangi sedikit: sebagian sistem berkas membulatkan waktu ke detik.
  const sinceMs = started - 2_000;
  const run = await runProcess(bin, codexArgs(jobDir, images), { input: prompt, timeoutMs, signal, cwd: jobDir, env: childEnv() });
  const { threadId, errors } = readEvents(run.stdout || '');
  if (run.spawnError && ['ENOENT', 'EACCES'].includes(run.spawnError.code)) return done({ ok: false, error: codexError('not-installed'), threadId });
  if (run.aborted) return done({ ok: false, error: codexError('cancelled'), threadId });
  if (run.timedOut) {
    // Codex bisa macet menunggu modelnya sesudah image_gen selesai (27 Nov 2026: gambar jadi di menit ke-2, sesi tidak
    // pernah ditutup). Yang dipakai hanya gambar milik job ini, tanpa cadangan "gambar terbaru" yang bisa milik sesi
    // lain, dan hanya yang utuh, karena prosesnya baru saja dihentikan paksa.
    const late = await findResult(jobDir, threadId, sinceMs, { ownOnly: true });
    if (late && isWhole(late)) return done({ ok: true, bytes: late.bytes, extension: late.extension, source: late.source, threadId, timedOut: true });
    return done({ ok: false, error: codexError('timeout'), threadId });
  }
  if (run.spawnError) return done({ ok: false, error: codexError('failed', run.spawnError.message), threadId });

  // Gambar yang sudah jadi dipakai walau Codex keluar dengan galat sesudahnya.
  const result = await findResult(jobDir, threadId, sinceMs);
  if (result) return done({ ok: true, bytes: result.bytes, extension: result.extension, source: result.source, threadId });

  if (errors.length || run.code !== 0) {
    const detail = errors.join(' | ') || run.stderr || run.stdout;
    return done({ ok: false, error: codexError(classifyText(`${errors.join('\n')}\n${run.stderr}`), detail), threadId });
  }
  let last = '';
  try {
    last = fs.readFileSync(path.join(jobDir, LAST_MESSAGE_NAME), 'utf8');
  } catch {
    // Tanpa pesan terakhir: galatnya tetap "tanpa gambar", hanya tanpa kutipan.
  }
  return done({ ok: false, error: codexError('no-image', last), threadId });
}
