// Sempurnakan Prompt gerak klip (kontrak-claude.md bagian 4.8): penolakan yang belum dites Tia (401 Topview belum
// terhubung, 409 clip-busy, 409 busy dengan jobId, dua permintaan bersamaan), batal, dan draf usang. Server sungguhan,
// MCP Topview tiruan, `claude` tiruan; port acak, data di os.tmpdir. Tidak ada Claude atau Topview asli. Ditulis Vinka.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeTopview } from './fake-topview.mjs';
import { fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;

let fake;
let app;
let store;
let dataDir;
let logFile;
let stateFile;
let projectId;
let clipId;
let characterId;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route) => `/api/projects/${projectId}${route}`;
const clipOf = async () => (await api('GET', inProject(''))).data.scenes.flatMap((scene) => scene.clips).find((item) => item.id === clipId);
const polish = () => api('POST', inProject('/claude/clip-polish'), { clipId });
const jobOf = async (id) => (await api('GET', `/api/claude/jobs/${id}`)).data.job;

async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last)}`);
}
const settled = (id) => waitFor(() => jobOf(id), (job) => job.status !== 'running', 'job selesai');

function mode(modes, output, delay = '1500') {
  fs.rmSync(stateFile, { force: true });
  process.env.FAKE_CLAUDE_MODES = modes;
  process.env.FAKE_CLAUDE_DELAY_MS = delay;
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-vinka-ksc-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  stateFile = path.join(dataDir, 'fake-state.txt');
  // Sengaja tanpa auth.json di awal: tes pertama membuktikan 401. Token tiruan ditulis sesudahnya (bukan auth.json Ay).
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_STATE = stateFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  store = await import('../server/store.mjs');
});

after(async () => {
  for (const key of ['FAKE_CLAUDE_OUTPUT', 'FAKE_CLAUDE_MODES', 'FAKE_CLAUDE_DELAY_MS', 'FAKE_CLAUDE_STATE']) delete process.env[key];
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('persiapan: klip teks ke video dengan token Karakter di Prompt gerak', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'Uji Vinka KSC', template: 'kosong', settings: { aspectRatio: '16:9' } })).data.projectId;
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  characterId = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' })).data.asset.id;
  const made = await api('POST', inProject(`/scenes/${sceneId}/clips`), { mode: 'text_to_video' });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  clipId = made.data.clipId;
  const patched = await api('PATCH', inProject(`/clips/${clipId}`), { mode: 'text_to_video', prompt: `@{${characterId}} turns.` });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_vinka', canvasName: 'Canvas Vinka' });
});

test('Topview belum terhubung: 401 sebelum job dibuat, Claude tidak dipanggil', async () => {
  const { status, data } = await polish();
  assert.equal(status, 401, JSON.stringify(data));
  assert.equal(fakeCalls(logFile).length, 0);
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
});

test('jalur dasar sesudah terhubung: draf dibuat, klip tidak berubah', async () => {
  // Sejak Prompt adegan (29 Nov 2026) jawaban Claude wajib membawa scenePrompt (diubah Tia).
  mode('success', { scenePrompt: `@{${characterId}} stands in a park.`, prompt: `@{${characterId}} slowly turns toward the camera, static medium shot, ends with a small smile.` });
  const { status, data } = await polish();
  assert.equal(status, 200, JSON.stringify(data));
  const job = await settled(data.job.id);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal((await clipOf()).prompt, `@{${characterId}} turns.`);
});

test('klip sedang dibuat: 409 clip-busy tanpa memanggil Claude; job klip gagal tidak menahan', async () => {
  const calls = fakeCalls(logFile).length;
  store.setClipJob(clipId, { status: 'running', stage: 'polling', queuedAt: new Date().toISOString() });
  const busy = await polish();
  assert.equal(busy.status, 409, JSON.stringify(busy.data));
  assert.equal(busy.data.code, 'clip-busy');
  store.setClipJob(clipId, { status: 'queued', queuedAt: new Date().toISOString() });
  assert.equal((await polish()).status, 409, 'antre juga dihitung sedang dibuat');
  assert.equal(fakeCalls(logFile).length, calls);

  store.setClipJob(clipId, { status: 'failed', error: 'gagal uji' });
  mode('success', { scenePrompt: `@{${characterId}} stands.`, prompt: `@{${characterId}} turns slowly.` });
  const allowed = await polish();
  assert.equal(allowed.status, 200, JSON.stringify(allowed.data));
  await settled(allowed.data.job.id);
  store.setClipJob(clipId, null);
});

test('Claude sibuk: 409 busy membawa jobId job yang berjalan', async () => {
  mode('slow', { prompt: `@{${characterId}} turns slowly.` });
  const first = await polish();
  assert.equal(first.status, 200);
  const second = await polish();
  assert.equal(second.status, 409, JSON.stringify(second.data));
  assert.equal(second.data.code, 'busy');
  assert.equal(second.data.jobId, first.data.job.id);
  await settled(first.data.job.id);
});

test('dua klik bersamaan: tepat satu job, yang lain 409 busy', async () => {
  mode('slow', { prompt: `@{${characterId}} turns slowly.` });
  const results = await Promise.all([polish(), polish(), polish()]);
  const ok = results.filter((r) => r.status === 200);
  assert.equal(ok.length, 1, JSON.stringify(results.map((r) => [r.status, r.data?.code])));
  assert.ok(results.filter((r) => r.status === 409).every((r) => r.data.code === 'busy'));
  await settled(ok[0].data.job.id);
});

test('batal saat Claude menulis: job cancelled, Prompt gerak tetap', async () => {
  mode('slow', { prompt: `@{${characterId}} turns slowly.` }, '4000');
  const { data } = await polish();
  await waitFor(() => Promise.resolve(fakeCalls(logFile).length), () => true, 'proses jalan');
  const cancelled = await api('POST', `/api/claude/jobs/${data.job.id}/cancel`);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  const job = await settled(data.job.id);
  assert.equal(job.status, 'cancelled');
  assert.equal(job.result, null);
  assert.equal((await clipOf()).prompt, `@{${characterId}} turns.`);
  // Claude bebas lagi sesudah batal.
  mode('success', { scenePrompt: `@{${characterId}} stands.`, prompt: `@{${characterId}} turns slowly.` });
  const again = await polish();
  assert.equal(again.status, 200, JSON.stringify(again.data));
  await settled(again.data.job.id);
});

test('Prompt gerak diubah selama Claude menulis: draf membawa teks yang dibaca Claude, layar bisa menolak draf usang', async () => {
  mode('slow', { scenePrompt: `@{${characterId}} stands.`, prompt: `@{${characterId}} turns slowly.` });
  const { data } = await polish();
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: 'She waves both hands.' });
  const job = await settled(data.job.id);
  // BUG-KSC-4 diperbaiki (Tia): job.result.basePrompt = teks yang dibaca Claude; layar membandingkannya dengan klip.
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.result.prompt, `@{${characterId}} turns slowly.`);
  assert.equal(job.result.basePrompt, `@{${characterId}} turns.`);
  assert.equal(job.result.baseScenePrompt, '');
  assert.notEqual(job.result.basePrompt, (await clipOf()).prompt);
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: `@{${characterId}} turns.` });
});

// BUG-KSC-3 (sedang): hapus aset menulis ulang sebutannya jadi nama biasa di prompt PANEL (store.deleteAsset), tetapi
// tidak di Prompt gerak klip. Sejak fitur ini Prompt gerak memegang token, jadi sesudah Karakter dihapus subjek kalimat
// hilang diam-diam dari editor (toDisplay) dan dari prompt ke Topview (renderMentions membuang token tak dikenal).
test('BUG-KSC-3: hapus aset menjadikan sebutannya di Prompt gerak nama biasa, sama dengan prompt panel', async () => {
  const afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris', description: 'Tall.' })).data.asset.id;
  const scene = (await api('GET', inProject(''))).data.scenes[0];
  const panelId = (await api('POST', inProject(`/scenes/${scene.id}/panels`), {})).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt: `@{${afris}} stands.` });
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: `@{${afris}} waves.` });
  const removed = await api('DELETE', inProject(`/assets/${afris}?confirm=1`));
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  const after = (await api('GET', inProject(''))).data;
  const panelPrompt = after.scenes[0].panels.find((item) => item.id === panelId).prompt;
  const clipPrompt = after.scenes[0].clips.find((item) => item.id === clipId).prompt;
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: `@{${characterId}} turns.` });
  assert.equal(panelPrompt, 'Afris stands.', 'pembanding: prompt panel ditulis ulang');
  assert.equal(clipPrompt, 'Afris waves.');
});

// Akibat BUG-KSC-3 di Sempurnakan: token ke aset yang sudah dihapus tidak terlihat di editor (toDisplay membuangnya) dan dibuang
// server saat dikirim (renderMentions), tetapi clipPolishFromClaude tetap mewajibkannya. Bila Claude tidak menyalinnya,
// job gagal dengan pesan berisi token mentah yang tidak pernah dilihat Ay.
test('BUG-KSC-3b: token aset terhapus di Prompt gerak tidak boleh menggagalkan draf', async () => {
  // Impor dinamis: config.mjs membaca port dan folder data saat dimuat, jadi tidak boleh sebelum before().
  const { clipPolishFromClaude } = await import('../server/claude-content.mjs');
  const project = { assets: [{ id: 'as_aaaaaaaaaaaa', kind: 'character', name: 'Vinka' }] };
  const clip = { prompt: '@{as_aaaaaaaaaaaa} turns, @{as_dddddddddddd} watches.' };
  const made = clipPolishFromClaude(
    { scenePrompt: 'A park.', prompt: '@{as_aaaaaaaaaaaa} turns slowly toward the camera.' },
    { project, clip, characterIds: ['as_aaaaaaaaaaaa'], measure: ({ scenePrompt, prompt }) => scenePrompt.length + prompt.length },
  );
  assert.equal(made.problem, undefined, made.problem);
});
