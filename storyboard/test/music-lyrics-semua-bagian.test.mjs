// Tulis lirik dengan Claude merevisi semua bagian lirik yang ada, berapa pun jumlah scene (keputusan Ay no. 46,
// docs/kontrak-musik.md bagian 4.6). Server sungguhan, `claude` tiruan, tanpa Topview. Tidak ada panggilan Claude asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { sectionsFromClaude } from '../server/lyrics.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;

let app;
let dataDir;
let logFile;
let mv;
let kay;
let scenes;
let saved;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const inProject = (route = '', id = mv) => `/api/projects/${id}${route}`;

async function waitJob(jobId) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${jobId}`);
    if (data.job.status !== 'running') return data.job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job ${jobId} tidak selesai`);
}

async function runDraft(output, id = mv) {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
  const { status, data } = await api('POST', inProject('/claude/music-lyrics', id), { instruction: 'Great To Grow berarti Hebat untuk Bertumbuh.' });
  assert.equal(status, 200, JSON.stringify(data));
  return waitJob(data.job.id);
}

const sceneIdOf = (section) => (scenes.some((scene) => scene.id === section.fromSceneId) ? section.fromSceneId : '');
const draftOf = (sections) => ({
  sections: sections.map((section) => ({
    label: section.label,
    sectionId: section.id,
    sceneId: sceneIdOf(section),
    singers: [],
    lines: [{ text: `Bertumbuh di ${section.label}`, singers: [] }],
  })),
});

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-lirik-semua-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-ada';
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  // Keadaan proyek Ay 26 Nov: lirik 12 bagian, scene tinggal 2 (Intro, Verse 1), 10 bagian menunjuk scene yang sudah dihapus.
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  kay = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Kay' })).data.asset;
  const fromScenes = (await api('POST', inProject('/music/lyrics-from-scenes'))).data.sections;
  const sections = [...fromScenes, { label: 'Dance Break', lines: [] }, { label: 'Outro', lines: [{ text: 'Great to grow' }] }];
  assert.equal(sections.length, 12, 'templat memberi 10 bagian berlirik, ditambah 2 bagian tanpa scene');
  sections[6] = { ...sections[6], voiceAssetId: kay.id, singers: [kay.id] };
  const put = await api('PUT', inProject('/music/lyrics'), { sections });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  for (const scene of (await api('GET', inProject())).data.scenes.slice(2)) {
    assert.equal((await api('DELETE', inProject(`/scenes/${scene.id}`))).status, 200);
  }
  scenes = (await api('GET', inProject())).data.scenes;
  assert.equal(scenes.length, 2);
  saved = (await api('GET', inProject('/music'))).data.music.lyrics;
  assert.equal(saved.sections.filter((section) => sceneIdOf(section)).length, 2);
  const bars = { [saved.sections[1].id]: 8, [saved.sections[6].id]: 16, [saved.sections[11].id]: 4 };
  assert.equal((await api('PATCH', inProject('/music/timing'), { bars })).status, 200);
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('2 scene, 12 bagian: prompt memuat ke-12 bagian sebagai wajib; draf 12 bagian menempel ke id, suara acuan, scene, dan bar lama', async () => {
  assertFakeClaude();
  const job = await runDraft(draftOf(saved.sections));
  assert.equal(job.status, 'done', JSON.stringify(job.error));

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /revisi atas Lirik lagu sekarang \(12 bagian\)/);
  assert.match(call.stdin, /Setiap bagian Lirik lagu sekarang wajib muncul tepat satu kali/);
  assert.match(call.stdin, /Isi baris boleh berubah mengikuti arahan tambahan, termasuk tema dan makna lagu/);
  assert.match(call.stdin, /Jaga pengulangannya konsisten/);
  assert.match(call.stdin, /Pertahankan pembagian vokal/);
  assert.doesNotMatch(call.stdin, /Satu bagian untuk satu scene/);
  for (const section of saved.sections) {
    const scene = sceneIdOf(section) || '"" \\(tanpa scene\\)';
    assert.match(call.stdin, new RegExp(`\\[${section.label}\\] sectionId ${section.id}, sceneId ${scene}, `), section.label);
  }
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  const item = schema.properties.sections.items;
  assert.ok(item.required.includes('sectionId'));
  assert.deepEqual(item.properties.sectionId.enum, ['', ...saved.sections.map((section) => section.id)]);
  assert.deepEqual(item.properties.sceneId.enum, ['', ...scenes.map((scene) => scene.id)]);

  const result = job.result.sections;
  assert.deepEqual(result.map((section) => section.id), saved.sections.map((section) => section.id));
  assert.deepEqual(result.map((section) => section.label), saved.sections.map((section) => section.label));
  assert.deepEqual(result.map((section) => section.fromSceneId), saved.sections.map((section) => sceneIdOf(section) || null));
  assert.equal(result[6].voiceAssetId, kay.id);
  // Daftar "Tidak ada di tulisan Claude" di layar = bagian sekarang yang id-nya tidak ada di draf (musik-view.js).
  assert.deepEqual(saved.sections.filter((section) => !result.some((item) => item.id === section.id)), []);

  const put = await api('PUT', inProject('/music/lyrics'), { sections: result });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  assert.deepEqual(put.data.lyrics.sections.map((section) => section.id), saved.sections.map((section) => section.id));
  assert.equal(put.data.lyrics.sections[6].voiceAssetId, kay.id);
  const music = (await api('GET', inProject('/music'))).data.music;
  assert.deepEqual(music.timing.bars, { [saved.sections[1].id]: 8, [saved.sections[6].id]: 16, [saved.sections[11].id]: 4 });
  saved = music.lyrics;
});

test('Claude menghilangkan bagian: draf tetap dipasangkan, bagian yang hilang tetap terdaftar', async () => {
  const kept = saved.sections.filter((section) => section.label !== 'Bridge');
  assert.equal(kept.length, 11);
  const job = await runDraft(draftOf(kept));
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  const result = job.result.sections;
  assert.deepEqual(result.map((section) => section.id), kept.map((section) => section.id));
  const missing = saved.sections.filter((section) => !result.some((item) => item.id === section.id));
  assert.deepEqual(missing.map((section) => section.label), ['Bridge']);
});

test('sectionId yang bukan bagian proyek ini: job gagal invalid-output, lirik tidak berubah', async () => {
  const output = draftOf(saved.sections);
  output.sections[3].sectionId = 'ls_000000000000';
  const job = await runDraft(output);
  assert.equal(job.status, 'failed');
  assert.equal(job.error.code, 'invalid-output');
  assert.deepEqual((await api('GET', inProject('/music'))).data.music.lyrics, saved);
});

test('lirik kosong: tetap satu bagian per scene, sectionId hanya ""', async () => {
  const empty = (await api('POST', '/api/projects', { title: 'Lirik kosong', template: 'great-to-grow' })).data.projectId;
  const emptyScenes = (await api('GET', inProject('', empty))).data.scenes;
  const output = {
    sections: emptyScenes.map((scene) => ({ label: scene.title, sectionId: '', sceneId: scene.id, singers: [], lines: [{ text: 'Baris', singers: [] }] })),
  };
  const job = await runDraft(output, empty);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /Satu bagian untuk satu scene, urut seperti daftar scene/);
  assert.match(call.stdin, /tetap bagian terpisah sesuai scene-nya/);
  assert.doesNotMatch(call.stdin, /wajib muncul tepat satu kali/);
  assert.match(call.stdin, /Lirik lagu sekarang \(penyanyi: baris\):\n\(kosong\)/);
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  assert.deepEqual(schema.properties.sections.items.properties.sectionId.enum, ['']);
  assert.deepEqual(job.result.sections.map((section) => section.fromSceneId), emptyScenes.map((scene) => scene.id));
  assert.ok(job.result.sections.every((section) => !('id' in section)));
});

// ---------- sectionsFromClaude tanpa server ----------

const stored = [
  { id: 'ls_a', label: 'Chorus', singers: [], voiceAssetId: 'as_1', fromSceneId: null, lines: [] },
  { id: 'ls_b', label: 'Verse', singers: [], voiceAssetId: null, fromSceneId: 'sc_1', lines: [] },
  { id: 'ls_c', label: 'Chorus', singers: [], voiceAssetId: 'as_2', fromSceneId: null, lines: [] },
];
const drafted = (label, sectionId, sceneId = '') => ({ label, sectionId, sceneId, singers: [], lines: [] });

test('judul kembar: sectionId membedakan dua Chorus walau urutannya ditukar; tanpa sectionId label dipakai bergiliran', () => {
  const swapped = sectionsFromClaude([drafted('Chorus', 'ls_c'), drafted('Chorus', 'ls_a')], stored);
  assert.deepEqual(swapped.map((section) => [section.id, section.voiceAssetId]), [['ls_c', 'as_2'], ['ls_a', 'as_1']]);
  const byLabel = sectionsFromClaude([drafted('Chorus', ''), drafted('Chorus', ''), drafted('Chorus', '')], stored);
  assert.deepEqual(byLabel.map((section) => section.id), ['ls_a', 'ls_c', undefined]);
});

test('sectionId tidak dikenal atau ganda diabaikan dengan aman; bagian baru di depan tidak merebut pasangan scene', () => {
  const unknown = sectionsFromClaude([drafted('Lain', 'ls_zzz'), drafted('Lain', 'ls_a'), drafted('Chorus', 'ls_a')], stored);
  assert.deepEqual(unknown.map((section) => section.id), [undefined, 'ls_a', 'ls_c']);
  const newFirst = sectionsFromClaude([drafted('Verse baru', '', 'sc_1'), drafted('Verse', 'ls_b', 'sc_1')], stored);
  assert.deepEqual(newFirst.map((section) => section.id), [undefined, 'ls_b']);
  assert.deepEqual(newFirst.map((section) => section.fromSceneId), ['sc_1', 'sc_1']);
});
