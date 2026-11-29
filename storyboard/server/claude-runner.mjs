// Pemanggil `claude -p` (Claude Code yang terpasang, login Ay yang ada).
// Kontrak: docs/kontrak-claude.md bagian 1, 2, dan 7.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_TIMEOUT_MS } from './config.mjs';
import { log } from './bus.mjs';
import { missingProfile, withProfile } from './claude-profile.mjs';

const HEAD_ARGS = ['-p', '--output-format', 'json'];
const BASE_ARGS = [
  '--no-session-persistence',
  '--safe-mode',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--permission-prompts', 'none',
];
const STATUS_TIMEOUT_MS = 10_000;
const KILL_GRACE_MS = 3_000;
const OUTPUT_LIMIT = 2 * 1024 * 1024;
const DETAIL_MAX = 500;
const RAW_MAX = 20_000;

// Pesan belum login di `-p` belum pernah terlihat (P0), jadi polanya dibuat longgar dan mudah diganti di sini.
// Batas pemakaian: pesan asli 27 Nov 2026 "You've hit your Fable limit · resets Nov 30, 6pm ..." tidak memuat
// "usage limit", jadi "hit your <paling banyak dua kata> limit" ikut ditangkap, juga tanpa status 429.
const USAGE_LIMIT_PATTERN = /usage limit|rate limit|limit reached|limit will reset|hit your (?:[\w-]+ ){0,2}limit|out of (extra )?usage|quota/i;
const NOT_LOGGED_IN_PATTERN = /not logged in|please run \/login|invalid api key|authenticat|oauth/i;

const MESSAGES = {
  'not-installed': 'Claude Code tidak ditemukan di komputer ini.',
  'not-logged-in': 'Claude Code belum login.',
  timeout: 'Claude belum selesai dalam batas waktu.',
  'usage-limit': 'Batas pemakaian Claude sudah tercapai.',
  'invalid-output': 'Jawaban Claude tidak bisa dibaca.',
  // Jawaban terbaca, tetapi prompt akhirnya lewat batas Topview (Sempurnakan klip, sesudah satu kali tulis ulang).
  'too-long': 'Tulisan Claude terlalu panjang.',
  cancelled: 'Dibatalkan.',
  failed: 'Claude Code berhenti dengan galat.',
};

export function claudeError(code, { detail = null, raw = null } = {}) {
  return {
    code,
    message: MESSAGES[code],
    detail: detail ? String(detail).trim().slice(0, DETAIL_MAX) || null : null,
    raw: raw === null ? null : String(raw).slice(0, RAW_MAX),
  };
}

export function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Windows: spawn tanpa shell hanya bisa menjalankan .exe (skrip tanpa ekstensi: ENOENT, .cmd: EINVAL), jadi skrip
 * `name` dan shim .cmd/.ps1 tidak pernah dipilih. Urutan: `name.exe` di direktori PATH, lalu `preferred` (path utuh),
 * lalu biner asli di sebelah shim npm (`npmExes`, relatif ke direktori PATH yang berisi `name.cmd`), lalu
 * ~/.local/bin/`name.exe`. Dipakai juga codex-runner.mjs.
 */
export function findWindowsExe(name, { npmExes = [], preferred = [] } = {}) {
  const dirs = (process.env.PATH || '').split(';').filter(Boolean);
  const onPath = dirs.map((dir) => path.join(dir, `${name}.exe`));
  const npm = dirs.filter((dir) => isExecutable(path.join(dir, `${name}.cmd`))).flatMap((dir) => npmExes.map((rel) => path.join(dir, rel)));
  return [...onPath, ...preferred, ...npm, path.join(os.homedir(), '.local', 'bin', `${name}.exe`)].find(isExecutable) || null;
}

/**
 * STORYBOARD_CLAUDE_BIN, lalu PATH, lalu ~/.local/bin/claude. Aplikasi yang dibuka
 * dari menu desktop sering tidak mewarisi PATH terminal, karena itu urutan terakhir.
 * Variabel yang diisi tapi salah tidak dilewati diam-diam ke PATH.
 * Windows mencari claude.exe (findWindowsExe); `platform` hanya untuk tes.
 */
export function resolveBin(platform = process.platform) {
  const fromEnv = process.env.STORYBOARD_CLAUDE_BIN;
  if (fromEnv) return isExecutable(fromEnv) ? fromEnv : null;
  if (platform === 'win32') {
    return findWindowsExe('claude', { npmExes: [path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')] });
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir && isExecutable(path.join(dir, 'claude'))) return path.join(dir, 'claude');
  }
  const local = path.join(os.homedir(), '.local', 'bin', 'claude');
  return isExecutable(local) ? local : null;
}

// Selalu memakai login Claude Code, tidak pernah API key (keputusan Ay no. 12).
// Login yang dipakai adalah milik profil terpilih (kontrak bagian 9); codex-runner punya lingkungannya sendiri.
function childEnv() {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return withProfile(env);
}

/** Menjalankan satu proses tanpa shell. Selalu resolve, tidak pernah reject. Dipakai juga codex-runner.mjs. */
export function runProcess(bin, args, { input = '', timeoutMs, signal, cwd, env = childEnv() }) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let spawnError = null;
    let killTimer = null;
    let settled = false;

    let child;
    try {
      child = spawn(bin, args, { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ spawnError: err });
      return;
    }
    const stop = () => {
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      stop();
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length < OUTPUT_LIMIT) stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < OUTPUT_LIMIT) stderr += chunk;
    });
    // Proses yang keluar sebelum membaca stdin memicu EPIPE; hasilnya tetap dibaca dari exit.
    child.stdin.on('error', () => {});
    child.on('error', (err) => {
      spawnError = err;
    });
    child.on('close', (code, exitSignal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, exitSignal, stdout, stderr, timedOut, aborted, spawnError, pid: child.pid });
    });
    child.stdin.end(input);
  });
}

/** GET /api/claude/status. Dari `auth status` hanya `loggedIn` yang dibaca. */
export async function getStatus() {
  const bin = resolveBin();
  if (!bin) return { state: 'not-installed', version: null };
  const missing = missingProfile();
  if (missing) return { state: 'failed', version: null, detail: missing };
  const opts = { timeoutMs: STATUS_TIMEOUT_MS, cwd: os.tmpdir() };
  const version = await runProcess(bin, ['--version'], opts);
  if (version.spawnError) return { state: 'not-installed', version: null };
  const versionText = version.code === 0 ? version.stdout.trim().split('\n')[0].slice(0, 100) : null;
  const auth = await runProcess(bin, ['auth', 'status', '--json'], opts);
  let loggedIn;
  try {
    loggedIn = JSON.parse(auth.stdout).loggedIn;
  } catch {
    loggedIn = undefined;
  }
  if (loggedIn === true) return { state: 'ready', version: versionText };
  if (loggedIn === false) return { state: 'not-logged-in', version: versionText };
  const detail = (auth.stderr || auth.stdout || '').trim().slice(0, DETAIL_MAX) || null;
  return { state: 'failed', version: versionText, detail };
}

function classifyText(text, apiStatus) {
  if (apiStatus === 429 || USAGE_LIMIT_PATTERN.test(text)) return 'usage-limit';
  if (apiStatus === 401 || apiStatus === 403 || NOT_LOGGED_IN_PATTERN.test(text)) return 'not-logged-in';
  return 'failed';
}

/** Urutan klasifikasi kontrak bagian 2. Mengembalikan { output, model } atau { error }. */
export function classify(run) {
  if (run.spawnError && ['ENOENT', 'EACCES'].includes(run.spawnError.code)) return { error: claudeError('not-installed') };
  if (run.aborted) return { error: claudeError('cancelled') };
  if (run.timedOut) return { error: claudeError('timeout') };
  if (run.spawnError) return { error: claudeError('failed', { detail: run.spawnError.message }) };

  let parsed;
  try {
    parsed = JSON.parse(run.stdout.trim());
  } catch {
    parsed = undefined;
  }
  if (parsed === undefined || parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (run.code !== 0) {
      const text = `${run.stderr}\n${run.stdout}`;
      return { error: claudeError(classifyText(text), { detail: run.stderr || run.stdout }) };
    }
    return { error: claudeError('invalid-output', { raw: run.stdout }) };
  }
  if (parsed.is_error === true || parsed.subtype !== 'success' || run.code !== 0) {
    const resultText = typeof parsed.result === 'string' ? parsed.result : '';
    const code = classifyText(`${resultText}\n${run.stderr}`, parsed.api_error_status);
    return { error: claudeError(code, { detail: resultText || run.stderr }) };
  }
  const output = parsed.structured_output;
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { error: claudeError('invalid-output', { raw: typeof parsed.result === 'string' ? parsed.result : run.stdout }) };
  }
  const model = parsed.modelUsage && typeof parsed.modelUsage === 'object' ? Object.keys(parsed.modelUsage)[0] || null : null;
  return { output, model };
}

/**
 * Validasi ulang keluaran terhadap subset JSON Schema yang dipakai kontrak
 * (object, string, integer, array). Teks di-trim dulu. Mengembalikan nilai
 * yang sudah di-trim, atau null bila tidak cocok. Tidak pernah memotong.
 */
export function conform(value, schema) {
  if (schema.type === 'string') {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (schema.minLength !== undefined && text.length < schema.minLength) return null;
    if (schema.maxLength !== undefined && text.length > schema.maxLength) return null;
    if (schema.enum && !schema.enum.includes(text)) return null;
    return text;
  }
  if (schema.type === 'integer') {
    if (!Number.isInteger(value)) return null;
    if (schema.minimum !== undefined && value < schema.minimum) return null;
    if (schema.maximum !== undefined && value > schema.maximum) return null;
    return value;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return null;
    if (schema.minItems !== undefined && value.length < schema.minItems) return null;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return null;
    const items = value.map((item) => conform(item, schema.items));
    return items.includes(null) ? null : items;
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (schema.additionalProperties === false && keys.some((key) => !Object.hasOwn(schema.properties, key))) return null;
    if ((schema.required || []).some((key) => !Object.hasOwn(value, key))) return null;
    const out = {};
    for (const key of keys) {
      const next = conform(value[key], schema.properties[key]);
      if (next === null) return null;
      out[key] = next;
    }
    return out;
  }
  throw new Error(`Tipe schema tidak didukung: ${schema.type}`);
}

// Satu proses `claude -p` pada satu waktu untuk seluruh aplikasi.
let queue = Promise.resolve();

/**
 * Tanpa `readDir`: tanpa tool sama sekali. Dengan `readDir`: hanya Read, dan folder itu satu-satunya
 * tambahan di luar cwd kosong. Baca di luar keduanya butuh izin, yang ditolak `--permission-prompts none`.
 */
const toolArgs = (readDir) => (readDir ? ['--tools', 'Read', '--add-dir', readDir] : ['--tools', '']);

/**
 * Satu panggilan `claude -p`. `prompt` berisi teks pengguna dan hanya dikirim
 * lewat stdin. `readDir`: folder gambar yang boleh dibaca Claude (lihat toolArgs).
 * `meta` hanya untuk log: { jobId, kind, projectId, sceneId, panelId }.
 * Hasil: { ok: true, output, model, ms } atau { ok: false, error, ms }.
 */
export function runClaude({ schema, systemPrompt, prompt, signal, readDir = null, meta = {}, timeoutMs = CLAUDE_TIMEOUT_MS }) {
  const turn = queue.then(() => runOnce({ schema, systemPrompt, prompt, signal, readDir, meta, timeoutMs }));
  queue = turn.catch(() => {});
  return turn;
}

async function runOnce({ schema, systemPrompt, prompt, signal, readDir, meta, timeoutMs }) {
  const started = Date.now();
  let result;
  let stderr = '';
  if (signal?.aborted) {
    result = { error: claudeError('cancelled') };
  } else {
    const bin = resolveBin();
    const missing = missingProfile();
    if (!bin) {
      result = { error: claudeError('not-installed') };
    } else if (missing) {
      result = { error: claudeError('failed', { detail: missing }) };
    } else {
      // Folder kosong baru: tidak ada CLAUDE.md proyek atau berkas Ay di sekitarnya.
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-claude-'));
      const args = [...HEAD_ARGS, ...toolArgs(readDir), ...BASE_ARGS, '--json-schema', JSON.stringify(schema), '--system-prompt', systemPrompt];
      const run = await runProcess(bin, args, { input: prompt, timeoutMs, signal, cwd });
      stderr = run.stderr || '';
      result = classify(run);
      if (result.output) {
        const output = conform(result.output, schema);
        result = output
          ? { output, model: result.model }
          : { error: claudeError('invalid-output', { raw: JSON.stringify(result.output) }) };
      }
    }
  }
  const ms = Date.now() - started;
  const outcome = result.error ? result.error.code : 'done';
  const level = result.error ? (outcome === 'cancelled' ? 'info' : 'warn') : 'info';
  log(level, `Claude (${meta.kind || 'panggilan'}): ${outcome === 'done' ? 'selesai' : result.error.message}`, {
    projectId: meta.projectId,
    detail: {
      claude: {
        jobId: meta.jobId || null,
        kind: meta.kind || null,
        sceneId: meta.sceneId || null,
        panelId: meta.panelId || null,
        ms,
        outcome,
        code: result.error ? result.error.code : null,
        model: result.model || null,
        cliVersion: meta.cliVersion || null,
        stderr: stderr.trim().slice(0, DETAIL_MAX) || null,
      },
    },
  });
  return result.error ? { ok: false, error: result.error, ms } : { ok: true, output: result.output, model: result.model, ms };
}
