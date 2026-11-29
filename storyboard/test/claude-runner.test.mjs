// P1: pemanggil `claude -p` melawan tiruan. Tidak ada panggilan ke Claude asli.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAKE_CLAUDE, assertFakeClaude, fakeCalls, isAlive, useFakeClaude } from './claude-helper.mjs';

let runner;
let dataDir;
let logFile;
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['note'],
  properties: { note: { type: 'string', maxLength: 2000 } },
};
const run = (prompt = 'Tulis catatan.', extra = {}) => {
  assertFakeClaude();
  return runner.runClaude({ schema, systemPrompt: 'Sistem uji.', prompt, ...extra });
};
const setMode = (modes) => {
  process.env.FAKE_CLAUDE_MODES = modes;
  fs.rmSync(process.env.FAKE_CLAUDE_STATE, { force: true });
};

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-runner-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_STATE = path.join(dataDir, 'fake-state');
  useFakeClaude();
  runner = await import('../server/claude-runner.mjs');
});

beforeEach(() => {
  setMode('success');
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_AUTH;
  fs.rmSync(logFile, { force: true });
});

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test('penjaga: helper menolak STORYBOARD_CLAUDE_BIN yang bukan tiruan', () => {
  const saved = process.env.STORYBOARD_CLAUDE_BIN;
  process.env.STORYBOARD_CLAUDE_BIN = path.join(os.homedir(), '.local', 'bin', 'claude');
  assert.throws(assertFakeClaude, /Tes tidak boleh memanggil Claude asli/);
  delete process.env.STORYBOARD_CLAUDE_BIN;
  assert.throws(assertFakeClaude);
  process.env.STORYBOARD_CLAUDE_BIN = saved;
  assertFakeClaude();
});

test('tanpa shell: tidak ada exec, execSync, atau shell: true di server', () => {
  for (const file of fs.readdirSync(new URL('../server/', import.meta.url))) {
    const source = fs.readFileSync(new URL(`../server/${file}`, import.meta.url), 'utf8');
    // RegExp.prototype.exec (".exec(") bukan child_process, jadi dikecualikan.
    assert.doesNotMatch(source, /(?<![.\w])exec\(|execSync|execFile|shell: *true/, file);
  }
});

test('argv tetap, prompt hanya lewat stdin, cwd folder kosong baru, tanpa API key', async () => {
  const nasty = 'Lirik $(rm -rf ~) `id`; echo a | cat --tools Bash "kutip" \'satu\'\nbaris baru';
  process.env.ANTHROPIC_API_KEY = 'jangan-terkirim';
  const result = await run(nasty);
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(result.ok, true);
  const [call] = fakeCalls(logFile);
  assert.deepEqual(call.argv, [
    '-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--safe-mode', '--strict-mcp-config',
    '--disable-slash-commands', '--permission-prompts', 'none', '--json-schema', JSON.stringify(schema), '--system-prompt', 'Sistem uji.',
  ]);
  assert.equal(call.stdin, nasty);
  assert.ok(!call.argv.some((arg) => arg.includes('Lirik')));
  assert.equal(call.hasApiKey, false);
  assert.ok(call.cwd.startsWith(path.join(fs.realpathSync(os.tmpdir()), 'storyboard-claude-')), call.cwd);
  assert.deepEqual(fs.readdirSync(call.cwd), []);
  await run();
  assert.notEqual(fakeCalls(logFile)[1].cwd, call.cwd);
});

test('readDir: hanya tool Read ditambah folder itu, sisa argv tetap', async () => {
  const dir = path.join(dataDir, 'gambar');
  assert.equal((await run('Lihat gambar.', { readDir: dir })).ok, true);
  const [call] = fakeCalls(logFile);
  assert.deepEqual(call.argv, [
    '-p', '--output-format', 'json', '--tools', 'Read', '--add-dir', dir, '--no-session-persistence', '--safe-mode',
    '--strict-mcp-config', '--disable-slash-commands', '--permission-prompts', 'none', '--json-schema', JSON.stringify(schema),
    '--system-prompt', 'Sistem uji.',
  ]);
  assert.ok(!call.argv.includes('--allowedTools'), 'Read tidak diizinkan di luar cwd dan readDir');
});

test('keluaran sukses di-trim dan membawa nama model', async () => {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({ note: '  catatan  ' });
  const result = await run();
  assert.deepEqual(result.output, { note: 'catatan' });
  assert.equal(result.model, 'claude-opus-5-5');
});

const codeOf = async () => (await run()).error?.code;

test('klasifikasi galat sesuai kontrak bagian 2', async () => {
  setMode('broken-json');
  const broken = await run();
  assert.equal(broken.error.code, 'invalid-output');
  assert.match(broken.error.raw, /^\{"type":"result"/);

  setMode('schema-unmet');
  const unmet = await run();
  assert.equal(unmet.error.code, 'invalid-output');
  assert.match(unmet.error.raw, /schema/);

  setMode('exit1');
  const exit1 = await run();
  assert.equal(exit1.error.code, 'failed');
  assert.match(exit1.error.detail, /galat tiruan/);

  setMode('not-logged-in');
  assert.equal(await codeOf(), 'not-logged-in');
  setMode('usage-limit');
  assert.equal(await codeOf(), 'usage-limit');
});

// Fungsi murni: tidak menjalankan proses apa pun, jadi jalan juga di sistem yang tidak bisa menjalankan claude tiruan.
test('klasifikasi dari kalimat: batas pemakaian tanpa status 429; belum login dan galat biasa tetap pada golongannya', () => {
  // Pesan yang diterima Ay 27 Nov 2026 saat profil bawaan kena batas.
  const LIMIT = "You've hit your Fable limit · resets Nov 30, 6pm (Asia/Bangkok). Switch to another model to continue.";
  const asJson = (result, extra = {}) => ({ code: 1, stderr: '', stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result, ...extra }) });
  const asStderr = (text) => ({ code: 1, stdout: '', stderr: text });
  const codeFor = (run) => runner.classify(run).error.code;

  assert.equal(codeFor(asJson(LIMIT)), 'usage-limit');
  assert.equal(runner.classify(asJson(LIMIT)).error.detail, LIMIT);
  assert.equal(codeFor(asStderr(LIMIT)), 'usage-limit');
  for (const text of ["You've hit your limit · resets 3pm", "You've hit your weekly limit", 'You have hit your 5-hour limit', 'Claude usage limit reached.']) {
    assert.equal(codeFor(asJson(text)), 'usage-limit', text);
  }
  assert.equal(codeFor(asJson('Galat tanpa kalimat batas.', { api_error_status: 429 })), 'usage-limit');

  for (const text of ['Not logged in · Please run /login', 'Invalid API key · Please run /login', 'OAuth token has expired. Please run /login']) {
    assert.equal(codeFor(asJson(text)), 'not-logged-in', text);
    assert.equal(codeFor(asStderr(text)), 'not-logged-in', text);
  }
  assert.equal(codeFor(asJson('Galat tanpa kalimat login.', { api_error_status: 401 })), 'not-logged-in');

  const ordinary = [
    'API Error: 500 {"type":"error","error":{"type":"api_error","message":"Internal server error"}}',
    'input length and `max_tokens` exceed context limit: 205000 + 21333 > 200000',
    'Could not hit your endpoint, the size limit was exceeded',
    'Request timed out',
  ];
  for (const text of ordinary) {
    assert.equal(codeFor(asJson(text)), 'failed', text);
    assert.equal(codeFor(asStderr(text)), 'failed', text);
  }
  // Jawaban yang tidak ditandai galat tidak dipindai: lirik boleh memuat "hit your limit" tanpa menghentikan antrean.
  const answered = { code: 0, stderr: '', stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: LIMIT }) };
  assert.equal(codeFor(answered), 'invalid-output');
});

test('keluaran lewat batas, properti asing, atau tipe salah menjadi invalid-output, tidak dipotong', async () => {
  for (const output of [{ note: 'x'.repeat(2001) }, { note: 'a', extra: 'b' }, { note: 5 }, {}]) {
    process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
    const result = await run();
    assert.equal(result.error.code, 'invalid-output', JSON.stringify(output));
    assert.equal(result.error.raw, JSON.stringify(output));
  }
});

test('conform: schema bersarang, bilangan bulat, dan array', () => {
  const nested = {
    type: 'object',
    required: ['items', 'n'],
    additionalProperties: false,
    properties: {
      n: { type: 'integer', minimum: 1, maximum: 30 },
      items: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string', minLength: 1, maxLength: 3 } },
    },
  };
  assert.deepEqual(runner.conform({ n: 2, items: [' ab '] }, nested), { n: 2, items: ['ab'] });
  assert.equal(runner.conform({ n: 2, items: ['   '] }, nested), null);
  assert.equal(runner.conform({ n: 2.5, items: ['a'] }, nested), null);
  assert.equal(runner.conform({ n: 2, items: ['a', 'b', 'c'] }, nested), null);
  assert.equal(runner.conform({ n: 31, items: ['a'] }, nested), null);
});

test('batas waktu: proses dihentikan, SIGKILL bila SIGTERM diabaikan, hasil timeout', async () => {
  setMode('stubborn');
  const result = await run('x', { timeoutMs: 200 });
  assert.equal(result.error.code, 'timeout');
  const [call] = fakeCalls(logFile);
  assert.equal(isAlive(call.pid), false);
});

test('batal lewat AbortSignal: proses berhenti, hasil cancelled', async () => {
  setMode('stubborn');
  const controller = new AbortController();
  const pending = run('x', { signal: controller.signal });
  await new Promise((resolve) => setTimeout(resolve, 300));
  controller.abort();
  const result = await pending;
  assert.equal(result.error.code, 'cancelled');
  assert.equal(isAlive(fakeCalls(logFile)[0].pid), false);
  const already = await run('x', { signal: AbortSignal.abort() });
  assert.equal(already.error.code, 'cancelled');
});

test('satu panggilan pada satu waktu: dua permintaan serentak tidak tumpang tindih', async () => {
  setMode('slow');
  process.env.FAKE_CLAUDE_DELAY_MS = '300';
  const results = await Promise.all([run('a'), run('b')]);
  assert.ok(results.every((item) => item.ok));
  const [first, second] = fakeCalls(logFile).sort((a, b) => a.start - b.start);
  assert.ok(second.start >= first.end, `tumpang tindih: ${second.start} < ${first.end}`);
});

test('lokasi claude: variabel, lalu PATH, lalu ~/.local/bin; variabel salah tidak jatuh ke PATH', () => {
  const saved = { bin: process.env.STORYBOARD_CLAUDE_BIN, PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const pathDir = fs.mkdtempSync(path.join(dataDir, 'path-'));
  const home = fs.mkdtempSync(path.join(dataDir, 'home-'));
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  fs.symlinkSync(FAKE_CLAUDE, path.join(home, '.local', 'bin', 'claude'));
  try {
    // Hanya resolveBin yang dipanggil di sini: tidak ada proses yang dijalankan.
    delete process.env.STORYBOARD_CLAUDE_BIN;
    // os.homedir() membaca USERPROFILE di Windows. Aturan Linux dan macOS diuji di semua sistem lewat `platform`;
    // aturan Windows ada di lokasi-cli-windows.test.mjs.
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.PATH = pathDir;
    assert.equal(runner.resolveBin('linux'), path.join(home, '.local', 'bin', 'claude'));
    fs.symlinkSync(FAKE_CLAUDE, path.join(pathDir, 'claude'));
    assert.equal(runner.resolveBin('linux'), path.join(pathDir, 'claude'));
    process.env.STORYBOARD_CLAUDE_BIN = FAKE_CLAUDE;
    assert.equal(runner.resolveBin('linux'), FAKE_CLAUDE);
    process.env.STORYBOARD_CLAUDE_BIN = path.join(dataDir, 'tidak-ada');
    assert.equal(runner.resolveBin('linux'), null);
  } finally {
    for (const [key, name] of [['bin', 'STORYBOARD_CLAUDE_BIN'], ['PATH', 'PATH'], ['HOME', 'HOME'], ['USERPROFILE', 'USERPROFILE']]) {
      if (saved[key] === undefined) delete process.env[name];
      else process.env[name] = saved[key];
    }
  }
});

test('claude tidak ditemukan: not-installed tanpa menjalankan apa pun', async () => {
  process.env.STORYBOARD_CLAUDE_BIN = path.join(dataDir, 'tidak-ada');
  try {
    assert.equal((await runner.runClaude({ schema, systemPrompt: 's', prompt: 'p' })).error.code, 'not-installed');
    assert.equal((await runner.getStatus()).state, 'not-installed');
  } finally {
    useFakeClaude();
  }
  assert.deepEqual(fakeCalls(logFile), []);
});

test('status: siap atau belum login, tanpa data akun', async () => {
  const ready = await runner.getStatus();
  assert.deepEqual(ready, { state: 'ready', version: '2.1.331 (Claude Code)' });
  process.env.FAKE_CLAUDE_AUTH = 'logged-out';
  assert.equal((await runner.getStatus()).state, 'not-logged-in');
  assert.doesNotMatch(JSON.stringify(ready), /contoh\.test|Contoh Org/);
});

test('log: satu baris per panggilan tanpa isi prompt', async () => {
  await run('RAHASIA-PROMPT-123', { meta: { jobId: 'cj_000000000000', kind: 'scenes', sceneId: 'sc_x' } });
  setMode('exit1');
  await run('RAHASIA-PROMPT-456');
  const text = fs.readFileSync(path.join(dataDir, 'log.jsonl'), 'utf8');
  assert.doesNotMatch(text, /RAHASIA-PROMPT/);
  const entries = text.trim().split('\n').map((line) => JSON.parse(line)).filter((entry) => entry.detail?.claude);
  const last = entries.at(-1).detail.claude;
  assert.equal(last.outcome, 'failed');
  assert.match(last.stderr, /galat tiruan/);
  assert.ok(entries.some((entry) => entry.detail.claude.jobId === 'cj_000000000000' && entry.detail.claude.outcome === 'done'));
});
