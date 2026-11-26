// Tulis lirik dengan Claude (POST claude/music-lyrics) dan perkiraan waktu (PATCH music/timing), docs/kontrak-musik.md
// bagian 4.6 dan 12. Server sungguhan, `claude` tiruan, tanpa Topview. Tidak ada panggilan Claude atau Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;

let app;
let dataDir;
let logFile;
let mv;
let afris;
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

const inProject = (route = '') => `/api/projects/${mv}${route}`;
const write = (body = {}) => api('POST', inProject('/claude/music-lyrics'), body);
const lyrics = async () => (await api('GET', inProject('/music'))).data.music.lyrics;

async function waitJob(jobId) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${jobId}`);
    if (data.job.status !== 'running') return data.job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job ${jobId} tidak selesai`);
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-lirik-claude-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-ada';
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris', description: 'Leader, main vocal.' })).data.asset;
  kay = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Kay' })).data.asset;
  assert.equal((await api('PUT', inProject(`/assets/${afris.id}/voice`), { description: 'suara tinggi' })).status, 200);
  scenes = (await api('GET', inProject())).data.scenes;
  const draft = (await api('POST', inProject('/music/lyrics-from-scenes'))).data.sections;
  draft[0] = { ...draft[0], singers: ['semua'], voiceAssetId: afris.id };
  draft[1] = { ...draft[1], singers: [kay.id] };
  const put = await api('PUT', inProject('/music/lyrics'), { sections: draft });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  saved = put.data.lyrics;
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('draf lirik hanya di job.result: id dan suara acuan bagian dari scene yang sama tetap, penyanyi dan teks dirapikan', async () => {
  assertFakeClaude();
  const output = {
    sections: [
      {
        label: 'Intro [baru]',
        sectionId: '',
        sceneId: scenes[0].id,
        singers: ['semua', afris.id],
        lines: [
          { text: 'B! P! A!\n(hey!)', singers: [] },
          { text: 'Level up, let us go', singers: [kay.id, kay.id] },
        ],
      },
      { label: 'Jembatan', sectionId: '', sceneId: '', singers: [], lines: [] },
    ],
  };
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
  const { status, data } = await write({ instruction: 'Chorus lebih pendek' });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.job.kind, 'music-lyrics');
  const job = await waitJob(data.job.id);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.deepEqual(job.result.sections, [
    {
      id: saved.sections[0].id,
      label: 'Intro baru',
      singers: ['semua'],
      voiceAssetId: afris.id,
      fromSceneId: scenes[0].id,
      lines: [
        { text: 'B! P! A! (hey!)', singers: null },
        { text: 'Level up, let us go', singers: [kay.id] },
      ],
    },
    { label: 'Jembatan', singers: [], voiceAssetId: null, fromSceneId: null, lines: [] },
  ]);
  assert.deepEqual(await lyrics(), saved, 'lirik tersimpan tidak berubah sebelum Ay memakai draf');

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, new RegExp(`--- Scene 01 \\(sceneId ${scenes[0].id}\\) ---`));
  assert.match(call.stdin, new RegExp(`- ${afris.id}: Afris\\. Leader, main vocal\\. Suara: suara tinggi`));
  assert.match(call.stdin, new RegExp(`\\[Intro\\] sectionId ${saved.sections[0].id}, sceneId sc_[0-9a-f]{12}, penyanyi bagian: semua\\nsemua: `));
  assert.match(call.stdin, new RegExp(`\\[${saved.sections[1].label}\\] sectionId ${saved.sections[1].id}, sceneId sc_[0-9a-f]{12}, penyanyi bagian: Kay\\nKay: `));
  assert.match(call.stdin, /Arahan tambahan:\nChorus lebih pendek/);
  assert.match(call.stdin, /Jaga pengulangannya konsisten/);
  // Lirik sudah ada, jadi prompt meminta revisi semua bagian, bukan satu bagian per scene (keputusan Ay no. 46).
  assert.match(call.stdin, /tetap bagian terpisah\./);
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  const section = schema.properties.sections.items;
  assert.deepEqual(section.properties.singers.items.enum, ['semua', afris.id, kay.id]);
  assert.deepEqual(section.properties.sceneId.enum, ['', ...scenes.map((scene) => scene.id)]);
  assert.equal(section.properties.lines.items.properties.text.maxLength, 300);
  assert.equal(schema.properties.sections.maxItems, 60);

  // "Ganti dengan tulisan Claude" = PUT apa adanya: bagian yang dipasangkan memakai id lama.
  const put = await api('PUT', inProject('/music/lyrics'), { sections: job.result.sections });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  assert.equal(put.data.lyrics.sections[0].id, saved.sections[0].id);
  assert.equal(put.data.lyrics.sections.length, 2);
  saved = put.data.lyrics;
});

test('lirik terkunci: Claude tidak dipanggil (409), PUT draf juga 409; buka kunci membolehkan lagi', async () => {
  const calls = fakeCalls(logFile).length;
  assert.equal((await api('POST', inProject('/music/lyrics/lock'))).status, 200);
  const locked = await write();
  assert.equal(locked.status, 409);
  assert.equal(locked.data.code, 'lyrics-locked');
  assert.equal((await api('PUT', inProject('/music/lyrics'), { sections: [{ label: 'X', lines: [] }] })).status, 409);
  assert.equal(fakeCalls(logFile).length, calls);
  assert.equal((await api('POST', inProject('/music/lyrics/unlock'))).status, 200);
});

test('jawaban di luar schema (penyanyi bukan Karakter proyek) gagal invalid-output, lirik tidak berubah; arahan terlalu panjang 400', async () => {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({ sections: [{ label: 'Intro', sectionId: '', sceneId: '', singers: ['as_000000000000'], lines: [] }] });
  const job = await waitJob((await write()).data.job.id);
  assert.equal(job.status, 'failed');
  assert.equal(job.error.code, 'invalid-output');
  assert.equal(job.result, null);
  assert.deepEqual(await lyrics(), saved);

  const calls = fakeCalls(logFile).length;
  assert.equal((await write({ instruction: 'x'.repeat(1001) })).status, 400);
  assert.equal((await api('POST', '/api/projects/pr_000000000000/claude/music-lyrics', {})).status, 404);
  assert.equal(fakeCalls(logFile).length, calls);
});

test('batas pemakaian Claude: job gagal usage-limit, lirik tidak berubah', async () => {
  process.env.FAKE_CLAUDE_MODES = 'usage-limit';
  try {
    const job = await waitJob((await write()).data.job.id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error.code, 'usage-limit');
  } finally {
    process.env.FAKE_CLAUDE_MODES = 'success';
  }
  assert.deepEqual(await lyrics(), saved);
});

test('PATCH music/timing: tempo dan bar tersimpan walau lirik terkunci, tanpa event; isian tidak sah 400', async () => {
  const id = saved.sections[0].id;
  const ok = await api('PATCH', inProject('/music/timing'), { tempo: 124, bars: { [id]: 12 } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.timing, { tempo: 124, bars: { [id]: 12 } });
  assert.equal((await api('POST', inProject('/music/lyrics/lock'))).status, 200);
  assert.deepEqual((await api('PATCH', inProject('/music/timing'), { bars: { [id]: null } })).data.timing, { tempo: 124, bars: {} });
  assert.deepEqual((await api('GET', inProject('/music'))).data.music.timing, { tempo: 124, bars: {} });
  for (const body of [{ tempo: 300 }, { bars: { [id]: 1.5 } }, { warna: 1 }, []]) {
    assert.equal((await api('PATCH', inProject('/music/timing'), body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('POST', inProject('/music/lyrics/unlock'))).status, 200);
});
