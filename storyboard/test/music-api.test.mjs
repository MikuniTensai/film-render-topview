// MU3 lewat HTTP: lirik, kunci, kompilasi, draf musik, dan audio acuan pada server sungguhan melawan MCP Topview
// tiruan. Proyeknya berbentuk data Ay (12 scene, 6 aset) dan dimuat dari versi 6. Tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MUSIC_CONFIG, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV6 } from './fixtures/proyek-gtg.mjs';
import { wavBytes } from './fixtures/audio-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_a7a7a7a7a7a7';
const fixture = greatToGrowV6(ID);
const [afris, vinka, lila, , , style] = fixture.assets;
const AUTH = JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } });
const WAV = wavBytes(3);

let fake;
let app;
let dataDir;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
async function upload(route, bytes, type = 'audio/wav') {
  const response = await fetch(`${BASE}${inProject(route)}`, { method: 'POST', headers: { 'Content-Type': type }, body: bytes });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '', id = ID) => `/api/projects/${id}${route}`;
const music = async () => (await api('GET', inProject('/music'))).data.music;
const putLyrics = (sections) => api('PUT', inProject('/music/lyrics'), { sections });
const compiled = (model) => api('GET', inProject(`/music/lyrics/compiled${model ? `?${new URLSearchParams({ model })}` : ''}`));
const musicEvents = () => events.filter((event) => event.type === 'music').map((event) => event.data.changed);
const musicFiles = (sub = 'music') => fs.readdirSync(path.join(dataDir, 'projects', ID, sub));
/** Mengganti konfigurasi musik tiruan lalu memaksa server membacanya lagi. */
async function setMusicConfig(change) {
  fake.state.musicConfig = structuredClone(MUSIC_CONFIG);
  change?.(fake.state.musicConfig.models);
  return (await api('GET', inProject('/music-models?refresh=1'))).data.models;
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-musik-'));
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

test('Topview belum terhubung: teks lirik tetap tersusun, batas model tidak ditebak, daftar model 401', async () => {
  await api('POST', '/api/topview/logout');
  const { status, data } = await compiled();
  assert.equal(status, 200);
  assert.deepEqual([data.model, data.modelName, data.modelSource, data.limit], [null, null, null, null]);
  assert.ok(data.problems.some((problem) => /Topview belum terhubung/.test(problem)));
  const models = await api('GET', inProject('/music-models'));
  assert.equal(models.status, 401);
  assert.equal(models.data.code, 'NOT_CONNECTED');
  assert.match((await api('GET', inProject('/music/reference-options'))).data.note, /Topview belum terhubung/);
  fs.writeFileSync(path.join(dataDir, 'auth.json'), AUTH);
});

test('model musik dibaca dari konfigurasi Topview: nama dan batas mengikuti jawaban, tidak ada daftar tetap', async () => {
  const first = await api('GET', inProject('/music-models'));
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.models.map((model) => [model.submitModel, model.limits.lyrics, model.limits.styles]), [['Topview Music', 5000, 1000], ['Minimax Music 2.6', 3500, 2000]]);
  assert.deepEqual(fake.callsTo('topview_get_generation_config').at(-1).args.req, { type: 'music', taskType: 'ai_music', includeRawConfig: true });
  // Daftar diganti di Topview: jawaban server ikut berubah.
  const changed = await setMusicConfig((models) => {
    models[1].submitModel = 'Lagu Uji 9';
    models[1].displayName = 'Lagu Uji 9';
    models[1].raw.parameters.maxLyricsLength = 100;
    models.shift();
  });
  assert.deepEqual(changed.map((model) => [model.submitModel, model.limits.lyrics]), [['Lagu Uji 9', 100]]);
  await setMusicConfig();
  assert.equal((await api('GET', inProject('/music-models', 'pr_000000000000'))).status, 404);
});

test('ambil dari lirik scene: draf 12 bagian, tidak disimpan, lirik scene tidak berubah', async () => {
  const { status, data } = await api('POST', inProject('/music/lyrics-from-scenes'));
  assert.equal(status, 200);
  assert.equal(data.sections.length, 12);
  assert.deepEqual([data.sections[0].label, data.sections.at(-1).label], ['Intro', 'Outro']);
  assert.deepEqual((await music()).lyrics, { sections: [], lockedAt: null, sha: null });
  const project = (await api('GET', inProject())).data;
  assert.deepEqual(project.scenes.map((scene) => scene.lyrics), fixture.scenes.map((scene) => scene.lyrics));
});

test('simpan lirik: penyanyi per bagian dan per baris, id dari server dan dipertahankan di simpan berikutnya', async () => {
  const draft = (await api('POST', inProject('/music/lyrics-from-scenes'))).data.sections;
  draft[0].singers = ['semua'];
  draft[1].singers = [afris.id, vinka.id];
  draft[1].voiceAssetId = lila.id;
  draft[1].lines[1].singers = [vinka.id];
  draft[2].fromSceneId = 'sc_tidak_ada';
  events.length = 0;
  const saved = await putLyrics(draft);
  assert.equal(saved.status, 200);
  const { lyrics } = saved.data;
  assert.equal(lyrics.sections.length, 12);
  assert.ok(lyrics.sections.every((section) => /^ls_[0-9a-f]{12}$/.test(section.id) && section.lines.every((line) => /^ll_[0-9a-f]{12}$/.test(line.id))));
  assert.match(lyrics.sha, /^[0-9a-f]{64}$/);
  assert.deepEqual(lyrics.sections[0].singers, ['semua']);
  assert.deepEqual([lyrics.sections[1].singers, lyrics.sections[1].voiceAssetId, lyrics.sections[1].lines[1].singers], [[afris.id, vinka.id], lila.id, [vinka.id]]);
  assert.equal(lyrics.sections[1].fromSceneId, fixture.scenes[1].id);
  assert.equal(lyrics.sections[2].fromSceneId, null);
  assert.deepEqual(musicEvents(), [], 'simpan teks tidak memancarkan event');

  const edited = structuredClone(lyrics.sections);
  edited[0].lines[0].text = '  B! P! A! (ayo!)  ';
  edited[3].id = 'ls_ffffffffffff';
  edited.push({ label: 'Tag', lines: [{ text: 'Level up', id: edited[0].lines[0].id }] });
  const again = (await putLyrics(edited)).data.lyrics;
  assert.deepEqual(again.sections.slice(0, 3).map((section) => section.id), lyrics.sections.slice(0, 3).map((section) => section.id));
  assert.equal(again.sections[0].lines[0].id, lyrics.sections[0].lines[0].id);
  assert.equal(again.sections[0].lines[0].text, 'B! P! A! (ayo!)');
  assert.notEqual(again.sections[3].id, 'ls_ffffffffffff');
  assert.notEqual(again.sections[12].lines[0].id, lyrics.sections[0].lines[0].id, 'id ganda diganti id baru');
  assert.deepEqual([again.sections[12].singers, again.sections[12].voiceAssetId, again.sections[12].lines[0].singers], [[], null, null]);
  assert.notEqual(again.sha, lyrics.sha);
  assert.deepEqual((await music()).lyrics, again);
  await putLyrics(lyrics.sections);
});

test('lirik tidak sah ditolak 400 dengan letak salahnya, dan tidak ada yang tersimpan', async () => {
  const before = (await music()).lyrics;
  const base = () => structuredClone(before.sections);
  const cases = [
    [(s) => (s[1].singers = [style.id]), /Bagian 2: penyanyi harus aset Karakter/],
    [(s) => (s[1].singers = ['semua', afris.id]), /Bagian 2: "semua" tidak digabung/],
    [(s) => (s[1].singers = [afris.id, afris.id]), /Bagian 2: penyanyi harus daftar tanpa duplikat/],
    [(s) => (s[2].label = 'Reff [2]'), /Bagian 3: label tidak boleh memuat kurung siku/],
    [(s) => (s[2].label = '  '), /Bagian 3: label tidak boleh kosong/],
    [(s) => (s[0].lines[1].text = 'satu\ndua'), /Bagian 1 baris 2 harus satu baris/],
    [(s) => (s[0].lines[1].text = 'x'.repeat(301)), /Bagian 1 baris 2 terlalu panjang/],
    [(s) => (s[0].lines[0].singers = []), /Bagian 1 baris 1: penyanyi baris/],
    [(s) => (s[4].voiceAssetId = style.id), /Bagian 5: suara acuan harus aset Karakter/],
    [(s) => (s[4].lines = Array.from({ length: 81 }, () => ({ text: 'la' }))), /Bagian 5: baris harus daftar, paling banyak 80/],
    [(s) => s.push(...Array.from({ length: 49 }, () => ({ label: 'X', lines: [] }))), /paling banyak 60/],
  ];
  for (const [change, message] of cases) {
    const sections = base();
    change(sections);
    const { status, data } = await putLyrics(sections);
    assert.equal(status, 400, String(message));
    assert.match(data.error, message);
  }
  assert.equal((await putLyrics('bukan daftar')).status, 400);
  assert.deepEqual((await music()).lyrics, before);
});

test('kompilasi lirik: teks utuh, jumlah karakter, batas dari model yang diminta, lirik belum dikunci menahan kirim', async () => {
  const minimax = (await compiled('Minimax Music 2.6')).data;
  assert.deepEqual([minimax.model, minimax.modelSource, minimax.limit, minimax.singerMarkers], ['Minimax Music 2.6', 'query', 3500, true]);
  assert.ok(minimax.text.startsWith('[Intro]\nB! P! A! (hey!)\n'));
  assert.equal(minimax.chars, minimax.text.length);
  assert.equal(minimax.chars, 1838);
  assert.deepEqual(minimax.problems, ['Lirik belum dikunci. Kunci lirik sebelum membuat musik.']);

  const first = (await compiled()).data;
  assert.deepEqual([first.model, first.modelSource, first.limit], ['Topview Music', 'first', 5000]);
  await api('PATCH', inProject('/music/draft'), { model: 'Minimax Music 2.6' });
  assert.deepEqual([(await compiled()).data.modelSource, (await compiled()).data.limit], ['draft', 3500]);

  const unknown = await compiled('Model Hilang');
  assert.equal(unknown.status, 400);
  assert.match(unknown.data.error, /Model musik "Model Hilang" tidak ada di daftar Topview/);
  await api('PATCH', inProject('/music/draft'), { model: 'Model Hilang' });
  const stale = (await compiled()).data;
  assert.equal(stale.limit, null);
  assert.ok(stale.problems.some((problem) => /"Model Hilang" tidak ada lagi di daftar Topview/.test(problem)));
  await api('PATCH', inProject('/music/draft'), { model: null });
});

test('lirik di atas batas model menahan kirim dan tidak dipotong; batas yang tidak dikirim Topview tidak ditebak', async () => {
  await setMusicConfig((models) => {
    models[0].raw.parameters.maxLyricsLength = 1000;
    delete models[1].raw.parameters.maxLyricsLength;
  });
  const over = (await compiled()).data;
  assert.equal(over.chars, 1838);
  assert.ok(over.problems.includes('Lirik 1.838 karakter, Topview Music menerima paling banyak 1.000.'));
  const blind = (await compiled('Minimax Music 2.6')).data;
  assert.equal(blind.limit, null);
  assert.ok(blind.problems.includes('Batas lirik Minimax Music 2.6 tidak terbaca dari Topview.'));
  await setMusicConfig();
});

test('kunci lirik: terkunci tidak bisa diubah (409), buka kunci membolehkan lagi, lirik kosong tidak bisa dikunci', async () => {
  events.length = 0;
  const before = (await music()).lyrics;
  const locked = await api('POST', inProject('/music/lyrics/lock'));
  assert.equal(locked.status, 200);
  assert.ok(Date.parse(locked.data.lyrics.lockedAt) > 0);
  assert.equal(locked.data.lyrics.sha, before.sha);
  assert.deepEqual(locked.data.staleTrackIds, []);
  assert.deepEqual(musicEvents(), ['lyrics']);
  assert.deepEqual((await compiled()).data.problems, []);

  const rejected = await putLyrics(before.sections);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.data.code, 'lyrics-locked');
  assert.equal((await api('POST', inProject('/music/lyrics/lock'))).status, 400);
  assert.deepEqual((await music()).lyrics.sections, before.sections);

  const unlocked = await api('POST', inProject('/music/lyrics/unlock'));
  assert.deepEqual([unlocked.data.lyrics.lockedAt, unlocked.data.lyrics.sha], [null, before.sha]);
  assert.equal((await api('POST', inProject('/music/lyrics/unlock'))).status, 400);
  assert.equal((await putLyrics(before.sections)).status, 200);

  const empty = (await api('POST', '/api/projects', { title: 'Kosong' })).data.projectId;
  const refused = await api('POST', inProject('/music/lyrics/lock', empty));
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Lirik masih kosong/);
});

test('draf musik: style, pilihan, dan model tersimpan; isian tidak sah dan acuan yang belum ada ditolak', async () => {
  const saved = await api('PATCH', inProject('/music/draft'), { styles: 'K-pop, 124 BPM', instrumental: true, enhancePrompt: true, singerMarkers: false, model: ' Minimax Music 2.6 ' });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.draft, { model: 'Minimax Music 2.6', styles: 'K-pop, 124 BPM', instrumental: true, enhancePrompt: true, singerMarkers: false, reference: null });
  assert.deepEqual((await music()).draft, saved.data.draft);
  assert.equal((await compiled()).data.singerMarkers, false);

  for (const [body, status, message] of [
    [{ tempo: 124 }, 400, /tidak dikenal: tempo/],
    [{ instrumental: 'ya' }, 400, /"instrumental" harus benar atau salah/],
    [{ styles: 'x'.repeat(4001) }, 400, /terlalu panjang/],
    [{ reference: { kind: 'unggah', referenceId: 'mr_000000000000' } }, 404, /Audio acuan tidak ditemukan/],
    [{ reference: { kind: 'karakter', assetId: afris.id } }, 400, /"Afris" belum punya rekaman suara yang berizin/],
    [{ reference: { kind: 'karakter', assetId: style.id } }, 400, /hanya dari aset Karakter/],
    [{ reference: { kind: 'tautan' } }, 400, /harus unggah atau karakter/],
  ]) {
    const { status: got, data } = await api('PATCH', inProject('/music/draft'), body);
    assert.equal(got, status, JSON.stringify(body).slice(0, 60));
    assert.match(data.error, message);
  }
  assert.deepEqual((await music()).draft, saved.data.draft);
  await api('PATCH', inProject('/music/draft'), { model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true });
});

test('audio acuan: unggah WAV, pilih di draf, kecocokan per model dari konfigurasi, belum bisa dikirim, hapus ke trash', async () => {
  events.length = 0;
  const { status, data } = await upload('/music/references?name=..%2Fsuara%20grup.wav', WAV);
  assert.equal(status, 200);
  const { reference } = data;
  assert.match(reference.id, /^mr_[0-9a-f]{12}$/);
  assert.deepEqual(
    { ...reference, id: 'x', createdAt: 'x' },
    { id: 'x', file: `${reference.id}.wav`, mime: 'audio/wav', bytes: WAV.length, durationSec: 3, originalName: 'suara grup.wav', clipStart: null, clipEnd: null, topview: {}, createdAt: 'x' },
  );
  assert.deepEqual(musicFiles(), [reference.file]);
  assert.deepEqual(musicEvents(), ['references']);

  const chosen = await api('PATCH', inProject('/music/draft'), { reference: { kind: 'unggah', referenceId: reference.id, lain: 1 } });
  assert.deepEqual(chosen.data.draft.reference, { kind: 'unggah', referenceId: reference.id });
  const options = (await api('GET', inProject('/music/reference-options'))).data;
  assert.equal(options.sendable, false);
  assert.match(options.note, /belum bisa dikirim ke Topview lewat aplikasi/);
  assert.equal(options.items.length, 1);
  assert.deepEqual({ ...options.items[0], fits: null }, { kind: 'unggah', id: reference.id, name: 'suara grup.wav', mime: 'audio/wav', bytes: WAV.length, durationSec: 3, selected: true, fits: null });
  assert.deepEqual(options.items[0].fits, [
    { submitModel: 'Topview Music', displayName: 'Topview Music', problems: ['Terlalu pendek untuk Topview Music: 3 detik, paling sedikit 20 detik.'] },
    { submitModel: 'Minimax Music 2.6', displayName: 'Minimax Music 2.6', problems: ['Terlalu pendek untuk Minimax Music 2.6: 3 detik, paling sedikit 6 detik.'] },
  ]);

  const removed = await api('DELETE', inProject(`/music/references/${reference.id}`));
  assert.deepEqual([removed.status, removed.data.ok, removed.data.draft.reference], [200, true, null]);
  assert.deepEqual(musicFiles(), []);
  assert.ok(musicFiles('trash').includes(reference.file));
  assert.equal((await api('DELETE', inProject(`/music/references/${reference.id}`))).status, 404);
  assert.deepEqual((await music()).references, []);
});

test('unggah audio ditolak tanpa meninggalkan berkas: bukan audio, isi palsu, kosong, tipe salah, ffprobe tidak ada, lebih dari 10', async () => {
  const fakeMp3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(200)]);
  for (const [bytes, type, status, message] of [
    [Buffer.from('ini teks, bukan audio'), 'audio/mpeg', 415, /Hanya audio MP3, WAV, atau M4A/],
    [fakeMp3, 'audio/mpeg', 415, /tidak terbaca sebagai audio/],
    [Buffer.alloc(0), 'audio/wav', 400, /Berkas kosong/],
    [WAV, 'text/plain', 415, /Content-Type audio/],
    [WAV, 'application/json', 415, /Content-Type audio/],
  ]) {
    const { status: got, data } = await upload('/music/references', bytes, type);
    assert.equal(got, status, String(message));
    assert.match(data.error, message);
  }
  process.env.STORYBOARD_FFPROBE = path.join(dataDir, 'tidak-ada-ffprobe');
  const missing = await upload('/music/references', WAV);
  delete process.env.STORYBOARD_FFPROBE;
  assert.equal(missing.status, 503);
  assert.match(missing.data.error, /ffprobe tidak ditemukan/);
  assert.deepEqual(musicFiles(), []);
  assert.equal((await upload('/music/references', WAV, 'audio/wav', )).status, 200);
  assert.equal((await upload('/music/references', WAV, 'application/octet-stream')).status, 200);
  for (let count = 2; count < 10; count += 1) assert.equal((await upload('/music/references', WAV)).status, 200);
  const full = await upload('/music/references', WAV);
  assert.equal(full.status, 400);
  assert.match(full.data.error, /Maksimal 10 audio acuan per proyek/);
  assert.equal(musicFiles().length, 10);
});

test('aset penyanyi dihapus: dilepas dari lirik dan lip sync, lirik terkunci tetap terkunci, tercatat di log', async () => {
  await api('POST', inProject('/music/lyrics/lock'));
  const before = (await music()).lyrics;
  events.length = 0;
  assert.equal((await api('DELETE', inProject(`/assets/${afris.id}?confirm=1`))).status, 200);
  let { lyrics } = await music();
  assert.deepEqual(lyrics.sections[1].singers, [vinka.id]);
  assert.equal(lyrics.lockedAt, before.lockedAt);
  assert.equal(lyrics.sha, before.sha, 'penyanyi tidak ikut sidik lirik');
  assert.deepEqual(musicEvents(), ['lyrics']);
  assert.ok(events.some((event) => event.type === 'log' && event.data.message === 'Aset "Afris" dilepas dari penyanyi lirik: Verse 1.'));

  await api('DELETE', inProject(`/assets/${vinka.id}?confirm=1`));
  await api('DELETE', inProject(`/assets/${lila.id}?confirm=1`));
  ({ lyrics } = await music());
  assert.deepEqual([lyrics.sections[1].singers, lyrics.sections[1].lines[1].singers, lyrics.sections[1].voiceAssetId], [[], null, null]);
  assert.deepEqual(lyrics.sections[0].singers, ['semua']);
  // Aset yang tidak dipakai lirik tidak memancarkan event musik.
  events.length = 0;
  await api('DELETE', inProject(`/assets/${style.id}?confirm=1`));
  assert.deepEqual(musicEvents(), []);
});

test('rute musik hanya membaca konfigurasi Topview: tidak ada submit, generate, unggah, atau klon suara', () => {
  const names = [...new Set(fake.state.calls.map((call) => call.name))];
  assert.ok(names.includes('topview_get_generation_config'));
  assert.deepEqual(names.filter((name) => /generate_|submit|clone|upload|create_/.test(name)), []);
});
