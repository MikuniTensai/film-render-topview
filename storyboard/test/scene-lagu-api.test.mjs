// Susun scene dari lirik (SL1) dan simpan banyak rentang sekaligus (SL2) lewat HTTP, docs/kontrak-scene-lagu.md bagian 3.
// Server sungguhan, MCP Topview tiruan, lagu WAV buatan sendiri. Tidak ada kredit dan tidak ada panggilan Topview di rute ini.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { ayArrangeV9, imageIds } from './fixtures/scene-lagu.mjs';
import { wavBytes } from './fixtures/audio-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_5a5a5a5a5a5a';
const fixture = ayArrangeV9(ID);
const AUTH = JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } });

let fake;
let app;
let dataDir;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}/api/projects/${ID}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const project = async () => (await api('GET', '')).data;
const preview = async () => (await api('POST', '/scene-arrangement/preview')).data;
const arrange = (previewId, extra = {}) => api('POST', '/scene-arrangement', { previewId, ...extra });
const undo = (undoId) => api('POST', '/scene-arrangement/undo', { undoId });
const eventsOf = (type, from) => events.slice(from).filter((event) => event.type === type && (event.data.projectId ?? event.data.id) === ID);

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-scene-lagu-'));
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(fixture, null, 2));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), AUTH);
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  app = await import('../server/index.mjs');
  await app.ready;
  (await import('../server/bus.mjs')).bus.on('event', (event) => events.push(event));
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let applied; // jawaban terapkan pertama, dipakai tes urungkan

test('terapkan di lirik terkunci: 12 scene urut lagu, gambar Intro dan Verse 1 utuh, kunci dan sidik lirik tetap', async () => {
  assert.equal((await api('POST', '/music/lyrics/lock')).status, 200);
  const locked = (await project()).music.lyrics;
  const before = await project();
  const plan = await preview();
  assert.match(plan.previewId, /^sa_[0-9a-f]{16}$/);
  assert.equal(plan.changeCount, 10);
  assert.deepEqual(plan.rows.map((row) => row.action), ['keep', 'keep', ...Array(10).fill('create')]);

  const from = events.length;
  const response = await arrange(plan.previewId);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  applied = response.data;
  assert.equal(applied.created.length, 10);
  assert.equal(eventsOf('project', from).length, 1);
  assert.equal(eventsOf('music', from).length, 1);

  const after = await project();
  const { sections } = after.music.lyrics;
  assert.equal(after.scenes.length, 12);
  assert.deepEqual(after.scenes.map((scene) => scene.title), sections.map((section) => section.label));
  for (const index of [0, 1]) {
    assert.equal(after.scenes[index].id, before.scenes[index].id);
    assert.deepEqual(imageIds(after.scenes[index]), imageIds(before.scenes[index]));
  }
  assert.deepEqual([imageIds(after.scenes[0]).length, imageIds(after.scenes[1]).length], [11, 2]);
  assert.deepEqual(sections.map((section) => section.fromSceneId), after.scenes.map((scene) => scene.id));
  assert.equal(after.music.lyrics.lockedAt, locked.lockedAt);
  assert.equal(after.music.lyrics.sha, locked.sha);
  const created = after.scenes[2];
  assert.equal(created.lyrics, sections[2].lines.map((line) => line.text).join('\n'));
  assert.deepEqual(created.panels.map((panel) => [panel.title, panel.images.length, panel.prompt]), [['Panel 1', 0, '']]);
  // Lirik terkunci tetap menolak PUT lirik biasa.
  assert.equal((await api('PUT', '/music/lyrics', { sections: [] })).status, 409);
});

test('idempoten: pratinjau sesudah terapkan berisi 0 perubahan; pratinjau sekali pakai', async () => {
  const plan = await preview();
  assert.equal(plan.changeCount, 0);
  assert.ok(plan.rows.every((row) => row.action === 'keep'));
  assert.equal((await arrange(plan.previewId)).status, 200);
  const again = await arrange(plan.previewId);
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'arrange-stale');
});

test('scene baru berbentuk sama dengan Tambah scene, kecuali panel pertamanya', async () => {
  const { data } = await api('POST', '/scenes');
  const blank = data.project.scenes.find((scene) => scene.id === data.sceneId);
  const created = (await project()).scenes[2];
  assert.deepEqual(Object.keys(created).sort(), Object.keys(blank).sort());
  const { data: withPanel } = await api('POST', `/scenes/${blank.id}/panels`);
  const panel = withPanel.project.scenes.find((scene) => scene.id === blank.id).panels[0];
  assert.deepEqual(Object.keys(created.panels[0]).sort(), Object.keys(panel).sort());
  assert.equal((await api('DELETE', `/scenes/${blank.id}`)).status, 200);
});

test('urungkan: urutan, judul, lirik, dan tautan kembali; scene baru kosong dilepas, yang sudah berisi tetap', async () => {
  // Susunan terakhir di atas tidak mengubah apa pun; buat keadaan baru: lepas kunci, susun ulang dari 2 scene.
  const start = await project();
  const original = ayArrangeV9(ID);
  // Kembali ke keadaan awal lewat urungkan pertama tidak bisa lagi (ada susunan yang lebih baru).
  assert.equal((await undo(applied.undoId)).status, 409);

  for (const scene of start.scenes.slice(2)) assert.equal((await api('DELETE', `/scenes/${scene.id}`)).status, 200);
  await api('PATCH', `/scenes/${original.scenes[1].id}`, { lyrics: 'lirik lama Verse 1' });
  const plan = await preview();
  assert.deepEqual(plan.rows.slice(0, 2).map((row) => row.action), ['keep', 'update']);
  const before = await project();
  const done = (await arrange(plan.previewId)).data;
  const filled = done.created[3];
  await api('PATCH', `/panels/${done.project.scenes.find((scene) => scene.id === filled).panels[0].id}`, { prompt: 'sudah diisi Ay' });

  const from = events.length;
  const response = await undo(done.undoId);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(eventsOf('project', from).length, 1);
  assert.deepEqual(response.data.kept.map((item) => item.sceneId), [filled]);
  assert.equal(response.data.released.length, 9);
  const after = await project();
  assert.deepEqual(after.scenes.map((scene) => scene.id), [...before.scenes.map((scene) => scene.id), filled]);
  assert.equal(after.scenes[1].lyrics, 'lirik lama Verse 1');
  const links = Object.fromEntries(after.music.lyrics.sections.map((section) => [section.id, section.fromSceneId]));
  const linkedBefore = Object.fromEntries(before.music.lyrics.sections.map((section) => [section.id, section.fromSceneId]));
  const filledSection = after.music.lyrics.sections.find((section) => section.fromSceneId === filled);
  assert.ok(filledSection, 'scene baru yang berisi tetap bertaut');
  // Tautan lama boleh menunjuk scene yang sudah dihapus (hapus scene tidak mengosongkannya); dikembalikan apa adanya.
  assert.deepEqual({ ...links, [filledSection.id]: linkedBefore[filledSection.id] }, linkedBefore);
  assert.equal((await undo(done.undoId)).status, 409);
});

test('urungkan tidak menimpa judul atau lirik yang Ay sunting sesudah terapkan', async () => {
  const verse = ayArrangeV9(ID).scenes[1];
  await api('PATCH', `/scenes/${verse.id}`, { lyrics: 'lirik lama lagi' });
  const done = (await arrange((await preview()).previewId)).data;
  await api('PATCH', `/scenes/${verse.id}`, { lyrics: 'disunting sesudah susun' });
  const result = (await undo(done.undoId)).data;
  assert.deepEqual(result.edited.map((item) => item.sceneId), [verse.id]);
  assert.equal((await project()).scenes.find((scene) => scene.id === verse.id).lyrics, 'disunting sesudah susun');
});

test('keepLyrics: lirik scene itu tidak disamakan, judul dan urutan tetap diterapkan', async () => {
  const verse = ayArrangeV9(ID).scenes[1];
  const plan = await preview();
  assert.equal(plan.rows.find((row) => row.sceneId === verse.id).action, 'update');
  assert.equal((await arrange(plan.previewId, { keepLyrics: 'bukan daftar' })).status, 400);
  // 400 tidak memakai pratinjau; tetap bisa diterapkan.
  const done = await arrange(plan.previewId, { keepLyrics: [verse.id] });
  assert.equal(done.status, 200);
  assert.equal((await project()).scenes.find((scene) => scene.id === verse.id).lyrics, 'disunting sesudah susun');
  assert.equal((await project()).scenes.length, 12);
});

test('pratinjau usang: lirik scene berubah sesudah pratinjau, 409 dan tidak ada yang berubah', async () => {
  const verse = ayArrangeV9(ID).scenes[1];
  const plan = await preview();
  await api('PATCH', `/scenes/${verse.id}`, { lyrics: 'berubah lagi' });
  const before = await project();
  const response = await arrange(plan.previewId);
  assert.equal(response.status, 409);
  assert.equal(response.data.code, 'arrange-stale');
  const after = await project();
  assert.deepEqual(after.scenes, before.scenes);
  assert.deepEqual(after.music.lyrics, before.music.lyrics);
  // Perubahan yang tidak menentukan rencana (prompt panel) tidak membuat pratinjau usang.
  const fresh = await preview();
  await api('PATCH', `/panels/${after.scenes[0].panels[0].id}`, { prompt: 'prompt Intro diganti' });
  assert.equal((await arrange(fresh.previewId)).status, 200);
});

test('bagian dihapus dari lirik: scene bergambar jadi tanpa bagian dan tetap ada; scene kosong hanya ditawarkan hapus', async () => {
  await api('POST', '/music/lyrics/unlock');
  const current = await project();
  const verse = ayArrangeV9(ID).scenes[1];
  const outro = current.scenes.at(-1);
  const sections = current.music.lyrics.sections.filter((section) => ![verse.id, outro.id].includes(section.fromSceneId));
  assert.equal((await api('PUT', '/music/lyrics', { sections })).status, 200);
  const outroRow = async () => (await preview()).rows.find((row) => row.sceneId === outro.id);
  assert.deepEqual([(await outroRow()).action, (await outroRow()).offerDelete], ['orphan', false], 'scene Outro masih berlirik, jadi bukan scene kosong');
  await api('PATCH', `/scenes/${outro.id}`, { lyrics: '' });
  const plan = await preview();
  const verseRow = plan.rows.find((row) => row.sceneId === verse.id);
  assert.deepEqual([verseRow.action, verseRow.offerDelete, verseRow.images], ['orphan', false, 2]);
  assert.deepEqual(plan.rows.filter((row) => row.offerDelete).map((row) => row.sceneId), [outro.id]);
  assert.equal((await arrange(plan.previewId)).status, 200);
  assert.ok((await project()).scenes.some((scene) => scene.id === outro.id), 'tawaran hapus tidak dijalankan server');
  const after = await project();
  assert.equal(after.scenes.length, 12);
  assert.ok(after.scenes.some((scene) => scene.id === verse.id));
  assert.equal(imageIds(after.scenes.find((scene) => scene.id === verse.id)).length, 2);
});

test('lirik kosong: pratinjau 400', async () => {
  const lyrics = (await project()).music.lyrics.sections;
  assert.equal((await api('PUT', '/music/lyrics', { sections: [] })).status, 200);
  const response = await api('POST', '/scene-arrangement/preview');
  assert.equal(response.status, 400);
  assert.match(response.data.error, /Lirik masih kosong/);
  assert.equal((await api('PUT', '/music/lyrics', { sections: lyrics })).status, 200);
});

// ---------- SL2: simpan banyak rentang sekaligus ----------

test('rentang sekaligus: semua atau tidak sama sekali, tumpang tindih menyebut dua scene, event music sekali', async () => {
  const upload = await fetch(`${BASE}/api/projects/${ID}/music/tracks?title=Uji`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wavBytes(120) });
  const { track } = await upload.json();
  assert.equal(track.durationSec, 120);
  const { scenes } = await project();
  const put = (body) => api('PUT', `/music/tracks/${track.id}/ranges`, body);
  const step = 120000 / scenes.length;
  const all = Object.fromEntries(scenes.map((scene, i) => [scene.id, { startMs: Math.round(i * step), endMs: Math.round((i + 1) * step) }]));

  for (const [body, pattern] of [
    [{}, /kosong/],
    [{ ...all, [scenes[3].id]: { startMs: 5, endMs: 5 } }, /selesai harus sesudah/],
    [{ ...all, [scenes[3].id]: { startMs: 1.5, endMs: 9000 } }, /bilangan bulat/],
    [{ [scenes[0].id]: { startMs: 0, endMs: 120001 } }, /melewati akhir lagu/],
    [{ sc_ffffffffffff: { startMs: 0, endMs: 10 } }, /Scene tidak ditemukan/],
    [{ [scenes[0].id]: { startMs: 0, endMs: 6000 }, [scenes[1].id]: { startMs: 5000, endMs: 9000 } }, new RegExp(`"${scenes[0].title}" dan "${scenes[1].title}" tumpang tindih`)],
  ]) {
    const response = await put(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match(response.data.error, pattern);
  }
  assert.deepEqual((await project()).music.tracks[0].ranges, {}, 'kiriman yang ditolak tidak menyimpan apa pun');

  const from = events.length;
  const saved = await put(all);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.ranges, all);
  assert.equal(eventsOf('music', from).length, 1);

  // null menghapus satu, yang tidak disebut tetap.
  const removed = await put({ [scenes[0].id]: null });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.ranges[scenes[0].id], undefined);
  assert.deepEqual(removed.data.ranges[scenes[1].id], all[scenes[1].id]);
});

test('lirik turunan memakai rentang yang disimpan lewat rute baru', async () => {
  const current = await project();
  const track = current.music.tracks[0];
  await api('POST', `/music/tracks/${track.id}/activate`);
  const scene = current.scenes[2];
  const section = current.music.lyrics.sections.find((item) => item.fromSceneId === scene.id);
  const derived = (await api('GET', `/scenes/${scene.id}/derived`)).data;
  assert.deepEqual(derived.range, track.ranges[scene.id]);
  assert.deepEqual(derived.lines.map((line) => line.text), section.lines.map((line) => line.text));
  assert.ok(derived.lines.every((line) => line.startMs >= derived.range.startMs && line.endMs <= derived.range.endMs));
});

test('tidak ada panggilan generate atau submit ke Topview tiruan', () => {
  const calls = fake.state.calls.map((call) => call.name);
  assert.ok(!calls.some((name) => /submit|generate/i.test(name)), calls.join(', '));
});
