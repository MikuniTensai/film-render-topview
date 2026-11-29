// Batas waktu `codex exec` saat gambar sudah jadi (laporan Ay 27 Nov 2026: lembar gagal "belum selesai dalam batas
// waktu" padahal image_gen sudah mengembalikan gambar). "Codex" di sini adalah node yang menjalankan `exec.js` di
// folder job, jadi tes jalan di semua sistem, tanpa codex tiruan, tanpa Codex asli, dan tanpa ~/.codex milik Ay.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// `node exec --json ...` dengan cwd folder job menjalankan <folder job>/exec.js. Skrip menulis apa yang diminta
// rencana, lalu diam seperti Codex yang menunggu modelnya, sampai runner menghentikannya.
const SCRIPT = `
const fs = require('node:fs');
const path = require('node:path');
const plan = JSON.parse(process.env.UJI_CODEX);
if (plan.thread) console.log(JSON.stringify({ type: 'thread.started', thread_id: plan.thread }));
for (const [file, base64] of plan.files) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(base64, 'base64'));
}
if (plan.hang) setInterval(() => {}, 1000);
`;
// Cukup longgar supaya skrip sempat menulis berkasnya walau seluruh suite sedang berjalan bersamaan.
const TIMEOUT_MS = 4000;

let root;
let runner;
let codexSummary;
let timedOut; // hasil tiap skenario batas waktu, dijalankan bersamaan di before()

const inSession = (thread, name) => path.join(process.env.CODEX_HOME, 'generated_images', thread, name);

/** Satu runCodexImage. `files(jobDir)`: daftar [path, isi] yang ditulis "Codex" sebelum diam atau keluar. */
function run({ thread = null, files = () => [], hang = true }, { timeoutMs = TIMEOUT_MS, signal } = {}) {
  const jobDir = fs.mkdtempSync(path.join(root, 'job-'));
  fs.writeFileSync(path.join(jobDir, 'exec.js'), SCRIPT);
  // Lingkungan proses anak disalin saat runCodexImage dipanggil, jadi rencana tiap run tidak saling menimpa.
  process.env.UJI_CODEX = JSON.stringify({ thread, hang, files: files(jobDir).map(([file, bytes]) => [file, bytes.toString('base64')]) });
  return runner.runCodexImage({ prompt: 'Prompt uji.', images: [], jobDir, signal, timeoutMs });
}

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-waktu-'));
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: path.join(root, 'data'),
    CODEX_HOME: path.join(root, 'codex-home'),
    STORYBOARD_CODEX_BIN: process.execPath,
  });
  runner = await import('../server/codex-runner.mjs');
  ({ codexSummary } = await import('../server/codex-image.mjs'));
  const scenarios = {
    milikSesi: { thread: 'sesi-a', files: () => [[inSession('sesi-a', 'exec-a.png'), PNG]] },
    sesiLain: { thread: 'sesi-b', files: () => [[inSession('sesi-lain', 'exec-b.png'), PNG]] },
    tanpaThread: { thread: null, files: () => [[inSession('sesi-lain-2', 'exec-c.png'), PNG]] },
    tanpaGambar: { thread: 'sesi-d' },
    terpotong: { thread: 'sesi-e', files: () => [[inSession('sesi-e', 'exec-e.png'), PNG.subarray(0, 40)]] },
    target: { thread: 'sesi-f', files: (jobDir) => [[path.join(jobDir, runner.RESULT_NAME), PNG]] },
  };
  const names = Object.keys(scenarios);
  const results = await Promise.all(names.map((name) => run(scenarios[name])));
  timedOut = Object.fromEntries(names.map((name, index) => [name, results[index]]));
});

after(() => fs.rmSync(root, { recursive: true, force: true }));

test('batas waktu dengan gambar milik sesi job itu: berhasil, gambar dipakai, ditandai timedOut', () => {
  const result = timedOut.milikSesi;
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.timedOut, true);
  assert.equal(result.source, 'codex-home');
  assert.equal(result.threadId, 'sesi-a');
  assert.equal(result.extension, 'png');
  assert.ok(result.bytes.equals(PNG));
  assert.ok(result.ms >= TIMEOUT_MS, `job harus menunggu sampai batas waktu, bukan ${result.ms} ms`);
});

test('batas waktu dengan hasil.png di folder job (Codex macet sesudah menyalin): berhasil dari target', () => {
  assert.equal(timedOut.target.ok, true);
  assert.equal(timedOut.target.timedOut, true);
  assert.equal(timedOut.target.source, 'target');
});

test('batas waktu tanpa gambar tetap timeout', () => {
  assert.equal(timedOut.tanpaGambar.ok, false);
  assert.deepEqual(timedOut.tanpaGambar.error, runner.codexError('timeout'));
  assert.equal(timedOut.tanpaGambar.threadId, 'sesi-d');
});

test('batas waktu: gambar sesi lain tidak terambil, dengan atau tanpa thread_id', () => {
  // Saat keduanya berakhir, folder sesi lain sudah berisi gambar baru, termasuk milik skenario lain di berkas ini.
  for (const name of ['sesi-a/exec-a.png', 'sesi-lain/exec-b.png', 'sesi-lain-2/exec-c.png']) {
    assert.ok(fs.existsSync(path.join(process.env.CODEX_HOME, 'generated_images', name)), name);
  }
  assert.equal(timedOut.sesiLain.ok, false);
  assert.equal(timedOut.sesiLain.error.code, 'timeout');
  assert.equal(timedOut.tanpaThread.ok, false);
  assert.equal(timedOut.tanpaThread.error.code, 'timeout');
  assert.equal(timedOut.tanpaThread.threadId, null);
});

test('batas waktu: gambar yang terpotong tidak dipakai', () => {
  assert.ok(fs.existsSync(inSession('sesi-e', 'exec-e.png')));
  assert.equal(timedOut.terpotong.ok, false);
  assert.equal(timedOut.terpotong.error.code, 'timeout');
});

test('Codex keluar sendiri tanpa thread_id: cadangan gambar terbaru tetap dipakai seperti sebelumnya', async () => {
  const result = await run({ hang: false, files: () => [[inSession('sesi-normal', 'exec-n.png'), PNG]] });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.source, 'codex-home-recent');
  assert.equal(result.timedOut, undefined);
});

test('dibatalkan tetap dibatalkan walau gambar sesi sudah ada', async () => {
  const controller = new AbortController();
  const pending = run({ thread: 'sesi-g', files: () => [[inSession('sesi-g', 'exec-g.png'), PNG]] }, { timeoutMs: 30_000, signal: controller.signal });
  const deadline = Date.now() + 15_000;
  while (!fs.existsSync(inSession('sesi-g', 'exec-g.png')) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(fs.existsSync(inSession('sesi-g', 'exec-g.png')));
  controller.abort();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'cancelled');
});

test('baris log: hasil sesudah batas waktu tidak disebut "selesai"', () => {
  assert.equal(codexSummary({ ok: true, source: 'codex-home' }), 'selesai, hasil dari codex-home');
  const late = codexSummary({ ok: true, source: 'codex-home', timedOut: true });
  assert.match(late, /^gambar sudah jadi, tetapi Codex tidak menutup sesinya sampai batas waktu, jadi prosesnya dihentikan\. Gambar itu dipakai, hasil dari codex-home$/);
  assert.equal(codexSummary({ ok: false, error: runner.codexError('timeout') }), 'Codex belum selesai dalam batas waktu.');
});
