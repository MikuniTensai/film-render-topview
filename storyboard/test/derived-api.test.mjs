// MU6 lewat HTTP: waktu bagian per versi lagu, rentang scene (potongan kecil MU7 butir 1), lirik dan penyanyi turunan,
// dan centang lip sync per karakter. Server sungguhan, MCP Topview tiruan, lagu WAV buatan sendiri. Tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV6 } from './fixtures/proyek-gtg.mjs';
import { wavBytes } from './fixtures/audio-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_c9c9c9c9c9c9';
const fixture = greatToGrowV6(ID);
const characters = fixture.assets.filter((asset) => asset.kind === 'character');
const [afris, vinka, lila] = characters;
const style = fixture.assets.find((asset) => asset.kind === 'style');
const [scene, otherScene] = fixture.scenes;
const AUTH = JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } });

let fake;
let app;
let dataDir;
let track;
let sections;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const times = (body, trackId = track.id) => api('PUT', inProject(`/music/tracks/${trackId}/section-times`), body);
const setRange = (body, sceneId = scene.id, trackId = track.id) => api('PUT', inProject(`/music/tracks/${trackId}/ranges/${sceneId}`), body);
const derived = async (query = '', sceneId = scene.id) => (await api('GET', inProject(`/scenes/${sceneId}/derived${query}`))).data;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-turunan-'));
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(fixture, null, 2));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), AUTH);
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  app = await import('../server/index.mjs');
  await app.ready;
  (await import('../server/bus.mjs')).bus.on('event', (event) => events.push(event));

  const lyrics = await api('PUT', inProject('/music/lyrics'), {
    sections: [
      { label: 'Intro', singers: [afris.id], lines: [{ text: 'Satu' }, { text: 'Dua' }] },
      { label: 'Verse', singers: ['semua'], lines: [{ text: 'Tiga', singers: [vinka.id] }, { text: 'Empat' }] },
      { label: 'Chorus', singers: [afris.id, vinka.id], lines: [{ text: 'Lima' }] },
    ],
  });
  sections = lyrics.data.lyrics.sections;
  await api('POST', inProject('/music/lyrics/lock'));
  const response = await fetch(`${BASE}${inProject('/music/tracks?title=Uji')}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wavBytes(9) });
  ({ track } = await response.json());
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('waktu bagian: naik sesuai urutan lirik, di dalam lagu, bilangan bulat; bagian tanpa waktu ditandai', async () => {
  const [intro, verse, chorus] = sections.map((section) => section.id);
  for (const [body, status, message] of [
    [{ [intro]: 0, [verse]: 3000, [chorus]: 2000 }, 400, /"Chorus" harus sesudah "Verse"/],
    [{ [intro]: 3000, [verse]: 3000 }, 400, /"Verse" harus sesudah "Intro"/],
    [{ [intro]: 0, [chorus]: 9000 }, 400, /"Chorus" melewati akhir lagu/],
    [{ [intro]: 1.5 }, 400, /bilangan bulat milidetik/],
    [{ [intro]: -1 }, 400, /bilangan bulat milidetik/],
    [{ [intro]: '0' }, 400, /bilangan bulat milidetik/],
    [{ ls_ffffffffffff: 0 }, 400, /Bagian lirik tidak ditemukan: ls_ffffffffffff/],
  ]) {
    const { status: got, data } = await times(body);
    assert.equal(got, status, JSON.stringify(body));
    assert.match(data.error, message);
  }
  assert.equal((await times({}, 'mt_000000000000')).status, 404);

  const gap = await times({ [intro]: 0, [verse]: null, [chorus]: 6000 });
  assert.deepEqual(gap.data, {
    sectionTimes: { [intro]: 0, [chorus]: 6000 },
    problems: ['Bagian belum punya rentang waktu di versi lagu ini: Intro, Verse. Liriknya tidak ikut diturunkan.'],
  });

  events.length = 0;
  const full = await times({ [chorus]: 6000, [verse]: 3000, [intro]: 0 });
  assert.deepEqual(full.data, { sectionTimes: { [intro]: 0, [verse]: 3000, [chorus]: 6000 }, problems: [] });
  assert.deepEqual(events.filter((event) => event.type === 'music').map((event) => event.data.changed), ['tracks']);
  const saved = (await api('GET', inProject('/music'))).data.music.tracks[0].sectionTimes;
  assert.deepEqual(saved, full.data.sectionTimes);
});

test('rentang scene per versi lagu: batas dicek, bisa dihapus, scene dan versi asing 404', async () => {
  for (const [body, message] of [
    [{ startMs: 3000, endMs: 3000 }, /Selesai rentang harus sesudah mulainya/],
    [{ startMs: 0, endMs: 9001 }, /melewati akhir lagu/],
    [{ startMs: 0.5, endMs: 1000 }, /bilangan bulat/],
    [{ startMs: 0 }, /Selesai rentang harus bilangan bulat/],
  ]) {
    const { status, data } = await setRange(body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(data.error, message);
  }
  assert.equal((await setRange({ startMs: 0, endMs: 1000 }, 'sc_ffffffffffff')).status, 404);
  assert.equal((await setRange({ startMs: 0, endMs: 1000 }, scene.id, 'mt_000000000000')).status, 404);

  assert.deepEqual((await setRange({ startMs: 0, endMs: 9000 }, otherScene.id)).data, { range: { startMs: 0, endMs: 9000 } });
  const cleared = await api('DELETE', inProject(`/music/tracks/${track.id}/ranges/${otherScene.id}`));
  assert.deepEqual(cleared.data, { range: null });
  assert.deepEqual((await setRange({ startMs: 0, endMs: 4500 })).data, { range: { startMs: 0, endMs: 4500 } });
  assert.deepEqual((await api('GET', inProject('/music'))).data.music.tracks[0].ranges, { [scene.id]: { startMs: 0, endMs: 4500 } });
});

test('lirik turunan: tanpa lagu aktif, tanpa rentang, rentang sebagian, dan "semua" diurai ke semua Karakter', async () => {
  assert.deepEqual((await derived()).problems, ['Belum ada lagu aktif. Pilih versi lagu dulu.']);
  await api('POST', inProject(`/music/tracks/${track.id}/activate`));
  assert.deepEqual((await derived('', otherScene.id)).problems, ['Scene ini belum punya rentang di versi lagu ini.']);

  const part = await derived();
  assert.equal(part.trackId, track.id);
  assert.deepEqual(part.range, { startMs: 0, endMs: 4500 });
  assert.deepEqual(part.lines.map((item) => [item.text, item.startMs, item.endMs, item.estimated]), [['Satu', 0, 1500, true], ['Dua', 1500, 3000, true], ['Tiga', 3000, 4500, true]]);
  assert.deepEqual(part.partialSections, [{ sectionId: sections[1].id, label: 'Verse', startMs: 3000, endMs: 6000 }]);
  assert.deepEqual(part.singers, [afris.id, vinka.id]);
  assert.deepEqual(part.problems, []);

  await setRange({ startMs: 0, endMs: 6000 });
  assert.deepEqual((await derived()).singers, characters.map((asset) => asset.id), 'baris "semua" masuk rentang');
  assert.deepEqual((await derived(`?track=${track.id}`)).range, { startMs: 0, endMs: 6000 });
  assert.equal((await api('GET', inProject(`/scenes/${scene.id}/derived?track=mt_000000000000`))).status, 404);
  assert.equal((await api('GET', inProject('/scenes/sc_ffffffffffff/derived'))).status, 404);
  await setRange({ startMs: 0, endMs: 4500 });
});

test('centang lip sync hanya untuk Karakter; karakter yang tidak menyanyi di rentang jadi peringatan, tidak ditolak', async () => {
  const prompts = (await api('GET', inProject())).data.scenes.flatMap((item) => item.panels.map((panel) => panel.prompt));
  for (const [body, message] of [
    [{ lipSync: { [style.id]: true } }, /Lip sync hanya untuk aset Karakter/],
    [{ lipSync: { as_ffffffffffff: true } }, /Lip sync hanya untuk aset Karakter/],
    [{ lipSync: { [afris.id]: false } }, /hanya bernilai true/],
    [{ lipSync: [afris.id] }, /harus berupa objek/],
  ]) {
    const { status, data } = await api('PATCH', inProject(`/scenes/${scene.id}`), body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(data.error, message);
  }
  const saved = await api('PATCH', inProject(`/scenes/${scene.id}`), { lipSync: { [afris.id]: true, [lila.id]: true }, note: 'catatan' });
  assert.equal(saved.status, 200);
  const stored = (await api('GET', inProject())).data.scenes[0];
  assert.deepEqual([stored.lipSync, stored.note], [{ [afris.id]: true, [lila.id]: true }, 'catatan']);
  assert.deepEqual((await derived()).problems, ['"lila" dicentang lip sync tapi tidak menyanyi di rentang scene ini.']);
  // Penyanyi dan centang tidak ditulis ke prompt panel gambar (MU6 butir 6).
  assert.deepEqual((await api('GET', inProject())).data.scenes.flatMap((item) => item.panels.map((panel) => panel.prompt)), prompts);
});

test('aset dihapus: centang lip sync dibuang dan event aset menyebut scene yang berubah', async () => {
  events.length = 0;
  assert.equal((await api('DELETE', inProject(`/assets/${lila.id}?confirm=1`))).status, 200);
  const event = events.find((item) => item.type === 'asset').data;
  assert.deepEqual(event.lipSyncSceneIds, [scene.id]);
  assert.deepEqual((await api('GET', inProject())).data.scenes[0].lipSync, { [afris.id]: true });
  assert.deepEqual((await derived()).problems, []);
});

test('lirik diubah sesudah waktu ditandai: versi lagu diberi peringatan "lirik versi lama"', async () => {
  await api('POST', inProject('/music/lyrics/unlock'));
  const edited = structuredClone(sections);
  edited[0].lines[0].text = 'Satu lagi';
  await api('PUT', inProject('/music/lyrics'), { sections: edited });
  assert.ok((await derived()).problems.includes('Versi lagu ini dibuat dari lirik versi lama; waktu bagian bisa tidak cocok.'));
  assert.equal((await derived()).lines[0].text, 'Satu lagi', 'id bagian dan baris tetap, jadi waktu bagian tetap berlaku');
});

test('bagian dari scene memakai rentang scene itu: lirik dan penyanyi turunan tanpa menandai waktu bagian (Ay no. 35)', async () => {
  const drafted = (await api('POST', inProject('/music/lyrics-from-scenes'))).data.sections;
  drafted[0].singers = [vinka.id];
  const saved = await api('PUT', inProject('/music/lyrics'), { sections: drafted });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual((await times({})).data.sectionTimes, {}, 'tidak ada waktu bagian yang ditandai');
  const first = saved.data.lyrics.sections[0];
  assert.equal(first.fromSceneId, scene.id);

  const result = await derived();
  assert.deepEqual(result.range, { startMs: 0, endMs: 4500 });
  assert.deepEqual(result.lines.map((item) => [item.sectionId, item.text]), first.lines.map((item) => [first.id, item.text]));
  assert.equal(result.lines.at(-1).endMs, 4500, 'baris dibagi rata di rentang scene');
  assert.deepEqual(result.partialSections, []);
  assert.deepEqual(result.singers, [vinka.id]);
});
