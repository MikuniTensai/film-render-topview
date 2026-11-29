// Buat klip per sub, rekomendasi durasi di pratinjau, dan tempo klip lewat server sungguhan melawan MCP Topview tiruan
// (keluhan Ay 29 Nov 2026, kontrak-video.md butir 15). Tidak ada Topview asli, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { RGBA } from './fixtures/png-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const realFetch = globalThis.fetch;
const TEMPO_NORMAL = 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.';

let fake;
let app;
let dataDir;
let projectId;
let sceneId;
let sheetId;
let subIds;
let vinka;
let subClipIds;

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
const sceneOf = async () => (await project()).scenes.find((scene) => scene.id === sceneId);
const preview = (clipIds) => api('POST', inProject('/video/preview'), { clipIds });
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-klip-per-sub-'));
  // Token tiruan untuk MCP tiruan, bukan auth.json asli.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(RGBA, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('persiapan: lembar 6 sub bergambar, tiga sub dengan Karakter, sub pertama berdialog', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  sceneId = (await project()).scenes[0].id;
  vinka = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' })).data.asset.id;
  sheetId = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {})).data.panelId;
  await api('PATCH', inProject(`/panels/${sheetId}`), { title: 'Ngobrol di lobi' });
  subIds = [];
  for (let index = 0; index < 6; index += 1) {
    const id = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: sheetId })).data.panelId;
    const prompt = index === 0 ? `@{${vinka}} says "Kita mulai sekarang ya."` : index % 2 === 0 ? `@{${vinka}} walks to the desk.` : 'The lobby door swings.';
    const patched = await api('PATCH', inProject(`/panels/${id}`), { title: `Beat ${index + 1}`, prompt });
    assert.equal(patched.status, 200, JSON.stringify(patched.data));
    subIds.push(id);
  }
  assert.equal((await api('POST', inProject('/generate'), { panelIds: subIds })).status, 200);
  await waitFor(sceneOf, (scene) => subIds.every((id) => scene.panels.find((item) => item.id === id)?.activeImageId), 'gambar sub jadi');
  const composed = await api('POST', inProject(`/panels/${sheetId}/sub-sheets`));
  assert.equal(composed.status, 200, JSON.stringify(composed.data));
  const sheet = (await sceneOf()).panels.find((item) => item.id === sheetId);
  assert.equal(sheet.images.find((image) => image.id === sheet.activeImageId).storyboard.frames, 6);
});

test('klip baru tidak memilih lembar sebagai frame', async () => {
  const { data } = await api('POST', inProject(`/scenes/${sceneId}/clips`), {});
  const clip = (await sceneOf()).clips.find((item) => item.id === data.clipId);
  assert.notEqual(clip.startFrame?.panelId, sheetId);
  assert.equal(clip.tempo, 'normal');
  await api('DELETE', inProject(`/clips/${data.clipId}`));
});

test('klip baru: frame = panel berikutnya yang belum dipakai klip, mode dihitung dari frame itu juga', async () => {
  const add = async (body) => {
    const { status, data } = await api('POST', inProject(`/scenes/${sceneId}/clips`), body);
    assert.equal(status, 200, JSON.stringify(data));
    return (await sceneOf()).clips.find((item) => item.id === data.clipId);
  };
  // Sub 1, 3, 5 menyebut Vinka; sub 2, 4, 6 tanpa Karakter.
  const made = [await add({ faceMode: true }), await add({ faceMode: true }), await add({ faceMode: true }), await add({}), await add({ faceMode: true, mode: 'image_to_video' })];
  assert.deepEqual(made.map((clip) => clip.startFrame.panelId), subIds.slice(0, 5));
  assert.deepEqual(made.map((clip) => clip.mode), ['video_edit', 'image_to_video', 'video_edit', 'image_to_video', 'image_to_video']);
  // Semua panel sudah dipakai: kembali ke panel pertama.
  const sixth = await add({ faceMode: true });
  assert.equal(sixth.startFrame.panelId, subIds[5]);
  const seventh = await add({ faceMode: true });
  assert.deepEqual([seventh.startFrame.panelId, seventh.mode], [subIds[0], 'video_edit']);
  for (const clip of [...made, sixth, seventh]) await api('DELETE', inProject(`/clips/${clip.id}`));
});

test('Buat klip per sub: lembar 6 frame jadi 6 klip urut frame, frame = gambar sub, mode sesuai Karakter, klip lama tetap', async () => {
  const old = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  const made = await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: sheetId, faceMode: true });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.deepEqual(made.data.skipped, []);
  assert.equal(made.data.clipIds.length, 6);
  subClipIds = made.data.clipIds;
  const scene = await sceneOf();
  assert.ok(scene.clips.some((clip) => clip.id === old), 'klip lama tidak dihapus');
  subClipIds.forEach((id, index) => {
    const clip = scene.clips.find((item) => item.id === id);
    const sub = scene.panels.find((item) => item.id === subIds[index]);
    assert.equal(clip.title, `Beat ${index + 1}`);
    assert.deepEqual(clip.startFrame, { panelId: sub.id, imageId: sub.activeImageId });
    // Sub 1, 3, 5 menyebut Vinka.
    assert.equal(clip.mode, index % 2 === 0 ? 'video_edit' : 'image_to_video', `klip ${index + 1}`);
    assert.equal(clip.tempo, 'normal');
    assert.deepEqual(clip.params, {});
    assert.equal(clip.endFrame, null);
  });
  // Urutan klip scene mengikuti urutan frame lembar.
  assert.deepEqual(scene.clips.map((clip) => clip.id).filter((id) => subClipIds.includes(id)), subClipIds);
  await api('DELETE', inProject(`/clips/${old}`));
});

test('Buat klip per sub tanpa model yang menerima acuan wajah: semua Dari gambar panel', async () => {
  const made = await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: sheetId, faceMode: false });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const scene = await sceneOf();
  assert.deepEqual(made.data.clipIds.map((id) => scene.clips.find((clip) => clip.id === id).mode), Array(6).fill('image_to_video'));
  for (const id of made.data.clipIds) await api('DELETE', inProject(`/clips/${id}`));
});

test('pratinjau klip sub: durasi dari rekomendasi, kalimat tempo normal, dialog dihitung bila suara nyala', async (t) => {
  const first = subClipIds[0];
  assert.equal((await api('PATCH', inProject(`/clips/${first}`), { prompt: `@{${vinka}} turns to the camera and says the line.`, params: { nativeAudio: true } })).status, 200);
  const shown = await preview([first]);
  assert.equal(shown.status, 200, JSON.stringify(shown.data));
  const [item] = shown.data.items;
  assert.deepEqual(item.problems, []);
  // 1 beat aksi 3 detik; dialog 4 kata = 1,6 detik; dijepit ke pilihan terkecil Seedance tiruan (4).
  assert.deepEqual(item.durationAdvice, { recommended: 4, reason: '1 beat aksi + dialog 4 kata', chosen: null, warning: null });
  assert.equal(item.parameters.duration, 4);
  assert.ok(item.notes.includes('Klip ini belum memilih durasi; dipakai 4 detik (rekomendasi).'), item.notes.join('\n'));
  assert.equal(item.tempo, 'normal');
  assert.ok(item.prompt.includes(`\n\n${TEMPO_NORMAL}\n\n`), item.prompt);
  assert.match(item.prompt, /Audio: native sound on\. Dialogue, lips in sync with each speaker: Vinka: "Kita mulai sekarang ya\."/);
  assert.doesNotMatch(item.prompt, /slow(?!\smotion\.)/i);
  // Contoh prompt akhir untuk laporan.
  t.diagnostic(`PROMPT_AKHIR_KLIP_SUB_DIALOG=${JSON.stringify(item.prompt)}`);
});

test('pratinjau: durasi 30 detik untuk 1 beat diberi peringatan lambat tanpa menahan; Pakai rekomendasi untuk semua menghapusnya', async () => {
  const ids = subClipIds.slice(0, 3);
  for (const id of ids) assert.equal((await api('PATCH', inProject(`/clips/${id}`), { prompt: 'The lobby is busy.', params: { duration: 30 } })).status, 200);
  const shown = await preview(ids);
  assert.equal(shown.status, 200, JSON.stringify(shown.data));
  for (const item of shown.data.items) {
    assert.equal(item.durationAdvice.chosen, 30);
    assert.equal(item.durationAdvice.warning, 'lambat');
    assert.ok(item.notes.some((note) => new RegExp(`^Durasi 30 detik, rekomendasi ${item.durationAdvice.recommended} detik \\(.+\\): akan terasa lambat\\.$`).test(note)), item.notes.join('\n'));
    assert.deepEqual(item.problems, []);
  }
  // Yang dilakukan tombol "Pakai rekomendasi untuk semua klip": durasi tiap klip = rekomendasinya, lalu pratinjau ulang.
  for (const item of shown.data.items) {
    const patched = await api('PATCH', inProject(`/clips/${item.clipId}`), { params: { ...(await sceneOf()).clips.find((clip) => clip.id === item.clipId).params, duration: item.durationAdvice.recommended } });
    assert.equal(patched.status, 200, JSON.stringify(patched.data));
  }
  const again = await preview(ids);
  for (const item of again.data.items) {
    assert.equal(item.durationAdvice.chosen, item.durationAdvice.recommended);
    assert.equal(item.durationAdvice.warning, null);
    assert.equal(item.parameters.duration, item.durationAdvice.recommended);
  }
});

test('tempo lambat: kalimat slow motion disengaja dan rekomendasi dikali 1,5; nilai lain ditolak', async () => {
  const id = subClipIds[1];
  assert.equal((await api('PATCH', inProject(`/clips/${id}`), { tempo: 'lambat', params: {} })).status, 200);
  const [item] = (await preview([id])).data.items;
  assert.ok(item.prompt.includes('\n\nDeliberate slow motion.\n\n'), item.prompt);
  assert.match(item.durationAdvice.reason, /tempo lambat$/);
  assert.equal(item.durationAdvice.recommended, 5);
  const refused = await api('PATCH', inProject(`/clips/${id}`), { tempo: 'cepat' });
  assert.equal(refused.status, 400);
  assert.equal(refused.data.error, 'Tempo klip harus normal atau lambat.');
});

test('sub tanpa gambar dilewati dengan catatan; panel tanpa sub 400; panel tidak ada 404', async () => {
  const parent = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {})).data.panelId;
  const ready = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: parent })).data.panelId;
  const empty = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: parent })).data.panelId;
  await api('PATCH', inProject(`/panels/${ready}`), { title: 'Ada gambar', prompt: 'A desk.' });
  await api('PATCH', inProject(`/panels/${empty}`), { title: 'Tanpa gambar', prompt: 'A chair.' });
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [ready] })).status, 200);
  await waitFor(sceneOf, (scene) => scene.panels.find((item) => item.id === ready)?.activeImageId, 'gambar sub jadi');
  const made = await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: parent });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.equal(made.data.clipIds.length, 1);
  assert.deepEqual(made.data.skipped, ['Sub "Tanpa gambar" belum punya gambar, jadi dilewati.']);
  const lone = await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: ready });
  assert.equal(lone.status, 400);
  assert.equal(lone.data.error, 'Panel ini tidak punya sub adegan untuk dijadikan klip.');
  assert.equal((await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: 'pn_ffffffffffff' })).status, 404);
});

test('batas klip per scene: sub di atas batas dilewati dengan alasan', async () => {
  let last;
  for (let round = 0; round < 5; round += 1) {
    last = await api('POST', inProject(`/scenes/${sceneId}/sub-clips`), { panelId: sheetId });
    assert.equal(last.status, 200, JSON.stringify(last.data));
    if (last.data.skipped.length) break;
  }
  assert.equal((await sceneOf()).clips.length, 20);
  assert.match(last.data.skipped.at(-1), /^Sub "Beat 6" dilewati: scene sudah punya 20 klip \(batas per scene\)\.$/);
});
