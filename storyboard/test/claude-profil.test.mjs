// Profil Claude Code (kontrak-claude bagian 9): daftar dari nama folder di home, pilihan tersimpan di folder data,
// dan CLAUDE_CONFIG_DIR yang sampai ke proses anak. Tidak ada panggilan ke Claude asli.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_CLAUDE, assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';

const SERVER = fileURLToPath(new URL('../server/index.mjs', import.meta.url));
const RUNNER_URL = new URL('../server/claude-runner.mjs', import.meta.url).href;
// Tiruan `claude` adalah skrip ber-shebang; spawn tanpa shell tidak bisa menjalankannya di Windows.
const NO_FAKE = spawnSync(FAKE_CLAUDE, ['--version']).error ? 'claude tiruan tidak bisa dijalankan di sistem ini' : false;
const PORT = await freePort();
let app;
let runner;
let root;
let home;
let dataDir;
let logFile;

const schema = { type: 'object', additionalProperties: false, required: ['note'], properties: { note: { type: 'string', maxLength: 2000 } } };
const dirOf = (id) => path.join(home, id);
const profileFile = () => path.join(dataDir, 'claude-profile.json');

async function api(method, route, body, port = PORT) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const choose = (profile, port) => api('PUT', '/api/claude/profile', { profile }, port);

// Proses anak sungguhan dengan lingkungan bawaan runProcess, yang juga dipakai runClaude dan getStatus.
const PRINT_ENV = 'process.stdout.write(JSON.stringify({ dir: process.env.CLAUDE_CONFIG_DIR ?? null, apiKey: "ANTHROPIC_API_KEY" in process.env }))';
async function childSees() {
  const run = await runner.runProcess(process.execPath, ['-e', PRINT_ENV], { timeoutMs: 10_000 });
  assert.equal(run.code, 0, run.stderr);
  return JSON.parse(run.stdout);
}

// Proses baru memuat runner dari awal, seperti server yang baru dijalankan, lalu melaporkan lingkungan proses anaknya.
const FRESH = `import { runProcess } from ${JSON.stringify(RUNNER_URL)};
const run = await runProcess(process.execPath, ['-e', ${JSON.stringify(PRINT_ENV)}], { timeoutMs: 10000 });
process.stdout.write(run.stdout);`;
async function freshChildSees(env = {}) {
  const run = await runner.runProcess(process.execPath, ['--input-type=module', '-e', FRESH], { timeoutMs: 20_000, env: { ...process.env, ...env } });
  assert.equal(run.code, 0, run.stderr);
  return JSON.parse(run.stdout);
}

/** Server sungguhan sebagai proses terpisah, dengan folder data dan home uji yang sama. */
async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, STORYBOARD_PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => String(chunk).includes('Storyboard berjalan') && resolve());
    child.once('exit', (code) => reject(new Error(`Server uji berhenti sebelum siap (kode ${code}).`)));
  });
  const stop = () =>
    new Promise((resolve) => {
      child.once('exit', resolve);
      child.kill();
    });
  return { port, stop };
}

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-profil-'));
  home = path.join(root, 'home');
  dataDir = path.join(root, 'data');
  logFile = path.join(root, 'fake-calls.jsonl');
  // Tiga profil, ditambah folder dan berkas yang namanya mirip tapi bukan profil.
  for (const dir of ['.claude', '.claude-kerja', '.claude-cadangan', '.claudex', '.claude-', '.claude-a.b', 'claude-kerja']) {
    fs.mkdirSync(dirOf(dir), { recursive: true });
  }
  for (const file of ['.claude.json', '.claude-berkas']) fs.writeFileSync(dirOf(file), '{}');
  // os.homedir() membaca HOME (Linux, macOS) atau USERPROFILE (Windows).
  Object.assign(process.env, {
    HOME: home,
    USERPROFILE: home,
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    FAKE_CLAUDE_LOG: logFile,
    FAKE_CLAUDE_STATE: path.join(root, 'fake-state'),
  });
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  runner = await import('../server/claude-runner.mjs');
});

beforeEach(async () => {
  assertFakeClaude();
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.FAKE_CLAUDE_LOGGED_OUT_DIR;
  process.env.FAKE_CLAUDE_MODES = 'success';
  fs.rmSync(logFile, { force: true });
  assert.equal((await choose(null)).status, 200);
});

after(async () => {
  await app?.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('daftar profil: hanya folder .claude dan .claude-<nama> di home, tanpa path lengkap', async () => {
  const { status, data } = await api('GET', '/api/claude/profile');
  assert.equal(status, 200);
  assert.deepEqual(data, { profiles: ['.claude', '.claude-cadangan', '.claude-kerja'], selected: null, inherited: '.claude' });

  process.env.CLAUDE_CONFIG_DIR = dirOf('.claude-kerja');
  const inherited = (await api('GET', '/api/claude/profile')).data;
  assert.equal(inherited.inherited, '.claude-kerja');
  assert.ok(!JSON.stringify(inherited).includes(path.basename(root)), 'path folder profil tidak boleh sampai ke klien');
  process.env.CLAUDE_CONFIG_DIR = path.join(root, 'di-luar-home');
  assert.equal((await api('GET', '/api/claude/profile')).data.inherited, null);
});

test('tanpa pilihan: lingkungan proses anak sama seperti sebelum ada fitur profil', async () => {
  // Server yang belum pernah menyimpan pilihan: folder data kosong, tanpa claude-profile.json.
  const empty = path.join(root, 'data-kosong');
  fs.mkdirSync(empty);
  const env = { STORYBOARD_DATA_DIR: empty };
  assert.deepEqual(await freshChildSees(env), { dir: null, apiKey: false });
  assert.deepEqual(await freshChildSees({ ...env, CLAUDE_CONFIG_DIR: 'dari-lingkungan', ANTHROPIC_API_KEY: 'jangan-terkirim' }), {
    dir: 'dari-lingkungan',
    apiKey: false,
  });
  assert.deepEqual(fs.readdirSync(empty), [], 'membaca pilihan tidak boleh membuat berkas');

  // Pilihan yang dikosongkan lagi (null) berperilaku sama.
  assert.deepEqual(await childSees(), { dir: null, apiKey: false });
  process.env.CLAUDE_CONFIG_DIR = 'dari-lingkungan';
  assert.deepEqual(await childSees(), { dir: 'dari-lingkungan', apiKey: false });
});

test('profil terpilih sampai ke proses anak sebagai CLAUDE_CONFIG_DIR; profil bawaan menghapus variabel itu', async () => {
  process.env.CLAUDE_CONFIG_DIR = 'dari-lingkungan';
  const picked = await choose('.claude-kerja');
  assert.equal(picked.status, 200);
  assert.equal(picked.data.selected, '.claude-kerja');
  assert.deepEqual(await childSees(), { dir: dirOf('.claude-kerja'), apiKey: false });

  assert.equal((await choose('.claude')).data.selected, '.claude');
  assert.deepEqual(await childSees(), { dir: null, apiKey: false });

  assert.equal((await choose(null)).data.selected, null);
  assert.deepEqual(await childSees(), { dir: 'dari-lingkungan', apiKey: false });
});

test('id di luar daftar ditolak (400), pilihan lama tetap', async () => {
  await choose('.claude-kerja');
  const saved = fs.readFileSync(profileFile(), 'utf8');
  const bad = [
    'kerja',
    '.claude-tidak-ada',
    '.claudex',
    '.claude-',
    '.claude-a.b',
    '.claude-berkas',
    '.claude-kerja/',
    '../home/.claude-kerja',
    dirOf('.claude-kerja'),
    '',
    5,
    ['.claude-kerja'],
    { id: '.claude-kerja' },
  ];
  for (const profile of bad) {
    const { status, data } = await choose(profile);
    assert.equal(status, 400, JSON.stringify(profile));
    assert.equal(data.error, 'Profil Claude Code tidak dikenal.');
  }
  assert.equal((await api('PUT', '/api/claude/profile', {})).status, 400, 'tanpa isian profile');
  assert.equal(fs.readFileSync(profileFile(), 'utf8'), saved);
  assert.equal((await api('GET', '/api/claude/profile')).data.selected, '.claude-kerja');
  assert.deepEqual(await childSees(), { dir: dirOf('.claude-kerja'), apiKey: false });
});

test('pilihan tersimpan dan dipakai lagi setelah server hidup ulang', async () => {
  const first = await startServer();
  try {
    assert.equal((await choose('.claude-cadangan', first.port)).status, 200);
  } finally {
    await first.stop();
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(profileFile(), 'utf8')), { profile: '.claude-cadangan' });

  const second = await startServer();
  try {
    assert.equal((await api('GET', '/api/claude/profile', undefined, second.port)).data.selected, '.claude-cadangan');
  } finally {
    await second.stop();
  }
  assert.deepEqual(await freshChildSees(), { dir: dirOf('.claude-cadangan'), apiKey: false });
});

test('folder profil terpilih sudah dihapus: gagal tanpa menjalankan claude dan tanpa membuat folder itu lagi', async () => {
  const gone = dirOf('.claude-sementara');
  fs.mkdirSync(gone);
  assert.equal((await choose('.claude-sementara')).status, 200);
  fs.rmdirSync(gone);

  const { data } = await api('GET', '/api/claude/status');
  assert.equal(data.state, 'failed');
  assert.match(data.detail, /"\.claude-sementara" tidak ada lagi/);
  const result = await runner.runClaude({ schema, systemPrompt: 'Sistem uji.', prompt: 'Tulis catatan.' });
  assert.equal(result.error.code, 'failed');
  assert.match(result.error.detail, /"\.claude-sementara" tidak ada lagi/);
  assert.deepEqual(fakeCalls(logFile), []);
  assert.ok(!fs.existsSync(gone));

  const state = (await api('GET', '/api/claude/profile')).data;
  assert.equal(state.selected, '.claude-sementara');
  assert.ok(!state.profiles.includes('.claude-sementara'));
});

test('runClaude dan cek status memakai profil terpilih (lewat claude tiruan)', { skip: NO_FAKE }, async () => {
  process.env.FAKE_CLAUDE_LOGGED_OUT_DIR = dirOf('.claude-cadangan');
  await choose('.claude-kerja');
  assert.equal((await api('GET', '/api/claude/status')).data.state, 'ready');
  const result = await runner.runClaude({ schema, systemPrompt: 'Sistem uji.', prompt: 'Tulis catatan.' });
  assert.equal(result.ok, true);
  assert.equal(fakeCalls(logFile).at(-1).configDir, dirOf('.claude-kerja'));

  await choose('.claude-cadangan');
  assert.equal((await api('GET', '/api/claude/status')).data.state, 'not-logged-in');
  await choose('.claude');
  process.env.CLAUDE_CONFIG_DIR = dirOf('.claude-cadangan');
  assert.equal((await api('GET', '/api/claude/status')).data.state, 'ready', 'profil bawaan tidak mewarisi CLAUDE_CONFIG_DIR aplikasi');
});

test('ganti profil ditolak selama job Claude berjalan (409 busy)', { skip: NO_FAKE }, async () => {
  process.env.FAKE_CLAUDE_MODES = 'slow';
  process.env.FAKE_CLAUDE_DELAY_MS = '2000';
  const answers = { title: 'Video uji', videoType: 'mv', videoTypeLabel: '', source: 'lirik', story: '', sceneCount: null, aspectRatio: '16:9', stylePrompt: '' };
  const { data } = await api('POST', '/api/claude/survey', { kind: 'style', answers });
  const busy = await choose('.claude-kerja');
  assert.equal(busy.status, 409);
  assert.equal(busy.data.code, 'busy');
  assert.equal(busy.data.jobId, data.job.id);
  assert.equal((await api('GET', '/api/claude/profile')).data.selected, null);

  assert.equal((await api('POST', `/api/claude/jobs/${data.job.id}/cancel`)).status, 200);
  assert.equal((await choose('.claude-kerja')).status, 200);
});
