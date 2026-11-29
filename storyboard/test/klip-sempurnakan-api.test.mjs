// Sempurnakan Prompt gerak klip lewat API (POST claude/clip-polish, kontrak-claude.md bagian 4.8). Server sungguhan,
// MCP Topview tiruan, dan `claude` tiruan. Tidak ada panggilan Claude atau Topview asli, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const realFetch = globalThis.fetch;

let fake;
let app;
let dataDir;
let logFile;
let projectId;
let sceneId;
let clipId;
let characterId;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route) => `/api/projects/${projectId}${route}`;
const project = async () => (await api('GET', inProject(''))).data;
const clipOf = async () => (await project()).scenes.flatMap((scene) => scene.clips).find((item) => item.id === clipId);
const polish = (body) => api('POST', inProject('/claude/clip-polish'), body);

async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

async function run(output) {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
  const { status, data } = await polish({ clipId });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.job.kind, 'clip-polish');
  assert.equal(data.job.clipId, clipId);
  return (await waitFor(() => api('GET', `/api/claude/jobs/${data.job.id}`), ({ data: d }) => d.job.status !== 'running', 'job selesai')).data.job;
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-clip-polish-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  // Token tiruan untuk MCP tiruan, bukan auth.json asli.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('persiapan: proyek, satu Karakter di panel, klip tanpa canvas ditolak dengan alasan', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  const scene = (await project()).scenes[4];
  sceneId = scene.id;
  const made = await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  characterId = (await project()).assets.find((asset) => asset.name === 'Vinka').id;
  const panel = scene.panels[0];
  assert.equal((await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `@{${characterId}} raises her fist.`, assetIds: [characterId] })).status, 200);
  clipId = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  const refused = await polish({ clipId });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Canvas tujuan belum dipilih/);
  assert.equal(fakeCalls(logFile).length, 0, 'Claude tidak dipanggil');
});

test('persiapan: canvas dan gambar panel di canvas yang sama', async () => {
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  const panelIds = (await project()).scenes[4].panels.map((item) => item.id);
  assert.equal((await api('POST', inProject('/generate'), { panelIds })).status, 200);
  await waitFor(project, (data) => data.scenes[4].panels.every((item) => item.images.length && !item.job), 'gambar panel jadi');
  const panel = (await project()).scenes[4].panels[0];
  // Klip dibuat sebelum ada gambar, jadi masih teks ke video; sekarang dari gambar panel dengan frame awal.
  await api('PATCH', inProject(`/clips/${clipId}`), { mode: 'image_to_video', prompt: `@{${characterId}} turns.`, startFrame: { panelId: panel.id, imageId: panel.activeImageId } });
});

test('klip tidak dikenal: 404', async () => {
  const { status } = await polish({ clipId: 'vc_ffffffffffff' });
  assert.equal(status, 404);
});

test('draf Prompt adegan + Prompt gerak: token dipertahankan, klip tidak berubah, bahan berisi struktur scene dan jatah', async () => {
  const scenePrompt = `@{${characterId}} raises her fist in a bright hall, short black hair.`;
  // Tanpa kata lambat: tempo klip normal memicu tulis ulang (diuji di bagian akhir berkas ini).
  const prompt = `@{${characterId}} gently turns her head toward the camera, static medium shot, she ends with a small smile.`;
  const job = await run({ scenePrompt, prompt, notes: '' });
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.result.scenePrompt, scenePrompt);
  assert.equal(job.result.prompt, prompt);
  assert.ok(job.result.chars <= job.result.limit);
  assert.equal((await clipOf()).prompt, `@{${characterId}} turns.`, 'draf tidak disimpan di server');
  assert.equal((await clipOf()).scenePrompt, '');
  const stdin = fakeCalls(logFile).at(-1).stdin;
  assert.match(stdin, /Susun ulang isi KLIP SASARAN dari struktur cerita scene/);
  assert.match(stdin, /Struktur cerita scene \(semua panel berurutan/);
  assert.match(stdin, /\[frame awal klip\]/);
  assert.match(stdin, /Jatah nyata gabungan scenePrompt \+ prompt sesudah token dirender: [\d.]+ karakter/);
  assert.match(stdin, /- Panjang: scenePrompt paling banyak [\d.]+ karakter dan prompt paling banyak [\d.]+ karakter, dihitung seperti yang kamu tulis/);
  assert.match(stdin, new RegExp(`@\\{${characterId}\\} = Vinka: Short black hair\\.`));
  assert.match(stdin, /Acuan wajah: /);
});

test('token Ay yang hilang menggagalkan job sebagai invalid-output', async () => {
  const job = await run({ scenePrompt: 'A member in a hall.', prompt: 'She turns her head.' });
  assert.equal(job.status, 'failed');
  assert.equal(job.error.code, 'invalid-output');
  assert.match(job.error.detail, /Claude menghapus sebutan Vinka dari Prompt adegan dan Prompt gerak/);
});

test('bagian otomatis di atas 4000 tetap jalan; Pakai membuat pratinjau tanpa masalah', async () => {
  // Prompt panel frame dibuat sangat panjang, seperti laporan Ay (4.019 karakter sebelum Prompt gerak).
  const panelId = (await clipOf()).startFrame.panelId;
  // Di bawah batas isian panel 3.500, di atas 4.000 sesudah gaya, deskripsi, dan kunci wajah ditambahkan.
  const long = `@{${characterId}} raises her fist. ${'Long panel detail. '.repeat(178)}`.trim();
  assert.equal((await api('PATCH', inProject(`/panels/${panelId}`), { prompt: long })).status, 200);
  const before = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.match(before.data.items[0].problems.join(), /Prompt akhir \d+ karakter, batas Topview 4000/);

  const job = await run({ scenePrompt: `@{${characterId}} raises her fist in a bright hall.`, prompt: `@{${characterId}} turns.` });
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  const used = await api('PATCH', inProject(`/clips/${clipId}`), { scenePrompt: job.result.scenePrompt, prompt: job.result.prompt });
  assert.equal(used.status, 200, JSON.stringify(used.data));
  const after = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal(after.status, 200, JSON.stringify(after.data));
  assert.deepEqual(after.data.items[0].problems, []);
  assert.ok(after.data.items[0].prompt.length <= 4000);
  assert.doesNotMatch(after.data.items[0].prompt, /Long panel detail/);
});

test('bagian tetap saja di atas 4000: 400 dengan porsi dan saran, Claude tidak dipanggil', async () => {
  const calls = fakeCalls(logFile).length;
  const { sceneId: ownScene } = (await project()).scenes.map((scene) => ({ sceneId: scene.id, has: scene.clips.some((clip) => clip.id === clipId) })).find((item) => item.has);
  // Gaya 2.000 (batas isian) ditambah lirik panjang yang ikut paragraf Audio saat suara bawaan nyala.
  await api('PATCH', inProject('/settings'), { stylePrompt: 'S'.repeat(2000) });
  await api('PATCH', inProject(`/scenes/${ownScene}`), { lyrics: 'la '.repeat(700).trim() });
  await api('PATCH', inProject(`/clips/${clipId}`), { params: { nativeAudio: true } });
  const { status, data } = await polish({ clipId });
  await api('PATCH', inProject('/settings'), { stylePrompt: '' });
  await api('PATCH', inProject(`/scenes/${ownScene}`), { lyrics: '' });
  await api('PATCH', inProject(`/clips/${clipId}`), { params: {} });
  assert.equal(status, 400, JSON.stringify(data));
  assert.match(data.error, /Bagian tetap prompt akhir klip ini sudah [\d.]+ karakter dari batas Topview 4\.000 \(.*audio [\d.]+, gaya visual 2\.000.*\)/);
  assert.match(data.error, /Pendekkan gaya visual scene atau proyek, matikan kunci wajah di Pengaturan, atau matikan suara bawaan klip ini\./);
  assert.equal(fakeCalls(logFile).length, calls);
});

// ---------- Tulisan kepanjangan: tulis ulang sekali, lalu galat too-long (laporan Ay 29 Nov 2026, 4.222 karakter) ----------

const LONG = () => ({ scenePrompt: `@{${characterId}} ${'a'.repeat(3300)}`, prompt: `@{${characterId}} ${'b'.repeat(1200)}` });
const SHORT = () => ({ scenePrompt: `@{${characterId}} raises her fist in a bright hall.`, prompt: `@{${characterId}} turns.` });

/** Jawaban tiruan per panggilan -p (`outputs`) dan mode per panggilan; penghitungnya baru tiap tes. */
function perCall(outputs, modes = 'success') {
  const state = fs.mkdtempSync(path.join(dataDir, 'state-'));
  process.env.FAKE_CLAUDE_STATE = path.join(state, 'count');
  process.env.FAKE_CLAUDE_OUTPUTS = JSON.stringify(outputs);
  process.env.FAKE_CLAUDE_MODES = modes;
  process.env.FAKE_CLAUDE_DELAY_MS = '1500';
}
function resetCalls() {
  for (const key of ['FAKE_CLAUDE_STATE', 'FAKE_CLAUDE_OUTPUTS', 'FAKE_CLAUDE_DELAY_MS']) delete process.env[key];
  process.env.FAKE_CLAUDE_MODES = 'success';
}
const jobOf = (id) => api('GET', `/api/claude/jobs/${id}`).then(({ data }) => data.job);

test('kepanjangan lalu ringkas: ditulis ulang sekali dalam job yang sama, stdin kedua membawa angka kelebihan', async () => {
  const before = fakeCalls(logFile).length;
  const clipBefore = await clipOf();
  perCall([LONG(), SHORT()]);
  const { data } = await polish({ clipId });
  const job = await waitFor(() => jobOf(data.job.id), (item) => item.status !== 'running', 'job selesai');
  resetCalls();
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.attempt, 2);
  assert.equal(job.result.scenePrompt, SHORT().scenePrompt);
  const calls = fakeCalls(logFile).slice(before);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(calls[0].stdin, /PERCOBAAN KEDUA/);
  const [, total, excess] = calls[1].stdin.match(/PERCOBAAN KEDUA: draf sebelumnya membuat prompt akhir ([\d.]+) karakter, lebih ([\d.]+) dari batas 4\.000/);
  assert.equal(Number(total.replace(/\./g, '')) - 4000, Number(excess.replace(/\./g, '')));
  assert.ok(calls[1].stdin.startsWith(calls[0].stdin), 'bahan yang sama, ditambah permintaan ulang');
  assert.ok(calls[1].stdin.includes(`Draf sebelumnya, prompt:\n${LONG().prompt}`));
  assert.equal((await clipOf()).prompt, clipBefore.prompt, 'draf tidak disimpan di server');
});

test('kepanjangan dua kali: galat too-long dengan angka, draf terakhir ikut di job, klip tidak berubah', async () => {
  const before = fakeCalls(logFile).length;
  const clipBefore = await clipOf();
  perCall([LONG(), LONG()]);
  const { data } = await polish({ clipId });
  const job = await waitFor(() => jobOf(data.job.id), (item) => item.status !== 'running', 'job selesai');
  resetCalls();
  assert.equal(job.status, 'failed');
  assert.equal(job.error.code, 'too-long');
  assert.equal(job.error.message, 'Tulisan Claude terlalu panjang.');
  assert.match(job.error.detail, /^Dengan tulisan Claude, prompt akhir [\d.]+ karakter, lebih [\d.]+ dari batas Topview 4\.000\. Claude sudah diminta menulis ulang lebih ringkas sekali\.$/);
  assert.equal(job.overflow.prompt, LONG().prompt);
  assert.ok(job.overflow.chars > 4000);
  assert.equal(job.result, null);
  assert.equal(fakeCalls(logFile).length - before, 2, 'tidak ada percobaan ketiga');
  const after = await clipOf();
  assert.equal(after.prompt, clipBefore.prompt);
  assert.equal(after.scenePrompt, clipBefore.scenePrompt);
});

test('batal saat menulis ulang: job cancelled, klip tidak berubah', async () => {
  const clipBefore = await clipOf();
  perCall([LONG(), SHORT()], 'success,slow');
  const { data } = await polish({ clipId });
  await waitFor(() => jobOf(data.job.id), (item) => item.attempt === 2, 'percobaan kedua');
  const cancelled = await api('POST', `/api/claude/jobs/${data.job.id}/cancel`);
  resetCalls();
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  assert.equal(cancelled.data.job.status, 'cancelled');
  assert.equal(cancelled.data.job.result, null);
  assert.equal((await clipOf()).prompt, clipBefore.prompt);
});

// ---------- Tempo normal: kata lambat memicu tulis ulang sekali (keluhan Ay 29 Nov 2026, kontrak-claude.md 4.8) ----------

const SLOW = () => ({ scenePrompt: `@{${characterId}} raises her fist in slow motion in a bright hall.`, prompt: `@{${characterId}} slowly turns.` });

test('tempo normal: draf dengan kata lambat ditulis ulang sekali; bahan membawa durasi, rekomendasi, dan tempo', async () => {
  const before = fakeCalls(logFile).length;
  perCall([SLOW(), SHORT()]);
  const { data } = await polish({ clipId });
  const job = await waitFor(() => jobOf(data.job.id), (item) => item.status !== 'running', 'job selesai');
  resetCalls();
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.attempt, 2);
  assert.equal(job.result.prompt, SHORT().prompt);
  assert.ok(!job.result.notes.some((note) => /padahal tempo klip normal/.test(note)), job.result.notes.join('\n'));
  const calls = fakeCalls(logFile).slice(before);
  assert.equal(calls.length, 2);
  assert.match(calls[0].stdin, /\nDurasi klip: \d+ detik/);
  assert.match(calls[0].stdin, /\nRekomendasi durasi: \d+ detik \(1 beat aksi/);
  assert.match(calls[0].stdin, /\nTempo klip: normal \(kecepatan nyata, tanpa slow motion\)/);
  assert.match(calls[0].stdin, /Satu klip = satu beat utama, paling banyak dua/);
  assert.match(calls[0].stdin, /Jangan menulis slow, slowly, slow motion, slow-mo, lambat, atau perlahan/);
  assert.match(calls[1].stdin, /PERCOBAAN KEDUA: draf sebelumnya memakai kata "slow", "slowly", padahal tempo klip normal\./);
  assert.ok(calls[1].stdin.startsWith(calls[0].stdin), 'bahan yang sama, ditambah permintaan ulang');
});

test('tempo normal: kata lambat dua kali tetap jadi draf dengan catatan, tanpa percobaan ketiga', async () => {
  const before = fakeCalls(logFile).length;
  perCall([SLOW(), SLOW()]);
  const { data } = await polish({ clipId });
  const job = await waitFor(() => jobOf(data.job.id), (item) => item.status !== 'running', 'job selesai');
  resetCalls();
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.result.prompt, SLOW().prompt, 'kata tidak dihapus diam-diam');
  assert.equal(job.result.notes[0], 'Draf masih memakai "slow", "slowly" padahal tempo klip normal. Hapus kata itu sebelum Pakai, atau pilih tempo Lambat bila memang disengaja.');
  assert.equal(fakeCalls(logFile).length - before, 2);
});

test('tempo lambat: kata lambat diterima tanpa tulis ulang, bahan menyebut tempo lambat', async () => {
  assert.equal((await api('PATCH', inProject(`/clips/${clipId}`), { tempo: 'lambat' })).status, 200);
  try {
    const before = fakeCalls(logFile).length;
    perCall([SLOW(), SHORT()]);
    const { data } = await polish({ clipId });
    const job = await waitFor(() => jobOf(data.job.id), (item) => item.status !== 'running', 'job selesai');
    resetCalls();
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    assert.equal(job.attempt, 1);
    assert.equal(job.result.prompt, SLOW().prompt);
    const calls = fakeCalls(logFile).slice(before);
    assert.equal(calls.length, 1);
    assert.match(calls[0].stdin, /\nTempo klip: lambat \(slow motion disengaja\)/);
    assert.match(calls[0].stdin, /tempo lambat\)/, 'rekomendasi menyebut tempo lambat');
  } finally {
    await api('PATCH', inProject(`/clips/${clipId}`), { tempo: 'normal' });
  }
});
