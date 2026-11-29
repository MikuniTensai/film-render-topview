// Tambah adegan dengan Claude (POST claude/scene-panels lalu POST scenes/<sid>/panels dengan items),
// docs/kontrak-mention-wajah.md bagian 11. Server sungguhan dan `claude` tiruan. Tidak ada panggilan Claude atau Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV7 } from './fixtures/proyek-gtg.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_5ce4e5ce4e51';
const fixture = greatToGrowV7(ID);
const [afris, vinka] = fixture.assets;
const style = fixture.assets.find((asset) => asset.kind === 'style');
const intro = fixture.scenes.find((scene) => scene.title === 'Intro');
const INVENTED = 'as_ffffffffffff';

let app;
let dataDir;
let logFile;
// Modul server dimuat sesudah STORYBOARD_DATA_DIR diisi, supaya config.mjs tidak menunjuk data asli.
let scenePanelsFromClaude;
let sheetFramesProblem;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const write = (body) => api('POST', inProject('/claude/scene-panels'), body);
const addItems = (sceneId, items) => api('POST', inProject(`/scenes/${sceneId}/panels`), { items });
const readScene = async (sceneId) => (await api('GET', inProject())).data.scenes.find((scene) => scene.id === sceneId);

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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-scene-panels-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(fixture, null, 2));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  ({ scenePanelsFromClaude } = await import('../server/claude-content.mjs'));
  ({ sheetFramesProblem } = await import('../server/plan.mjs'));
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Proyek kecil buatan tangan; id mengikuti pola MENTION_PATTERN.
const KAY = 'as_000000000001';
const PROP = 'as_000000000003';
const LAMP = 'as_000000000004';
const project = {
  assets: [
    { id: KAY, kind: 'character', name: 'Kay', outfits: [] },
    { id: PROP, kind: 'prop', name: 'Kunci', outfits: [] },
    { id: LAMP, kind: 'prop', name: 'Lampu', outfits: [] },
  ],
};
const scene = { panels: [{ title: 'Kunci', prompt: `@{${PROP}} di meja`, assetIds: [PROP] }] };

test('rapikan adegan: tag Karakter otomatis, aset scene boleh, aset lain jadi nama, id karangan dibuang', () => {
  const made = scenePanelsFromClaude(
    {
      panels: [
        { title: 'Kay masuk', prompt: `Wide shot, @{${KAY}} masuk ruangan, @{${INVENTED}} lampu redup.` },
        { title: '@{as_000000000001} meraih kunci', prompt: `Close-up tangan @{${KAY}} meraih @{${PROP}} di bawah @{${LAMP}}.` },
      ],
    },
    { project, scene, count: 2 },
  );
  assert.deepEqual(made.draft.panels, [
    { title: 'Kay masuk', prompt: `Wide shot, @{${KAY}} masuk ruangan, lampu redup.`, added: [KAY], notes: ['1 sebutan dengan id aset yang tidak ada di proyek ini dibuang.'] },
    {
      title: 'Kay meraih kunci',
      prompt: `Close-up tangan @{${KAY}} meraih @{${PROP}} di bawah Lampu.`,
      added: [KAY, PROP],
      notes: ['Lampu ditulis sebagai nama biasa karena belum dipilih di scene ini.'],
    },
  ]);
  assert.deepEqual(made.draft.notes, []);
});

test('adegan yang kosong sesudah dirapikan dibuang dengan catatan; semua kosong berarti gagal; lebihan dipotong', () => {
  const made = scenePanelsFromClaude(
    { panels: [{ title: 'x', prompt: `@{${INVENTED}}` }, { title: 'Pagi', prompt: 'Kota pagi.' }, { title: 'Lebih', prompt: 'Tidak diminta.' }] },
    { project, scene, count: 2 },
  );
  assert.deepEqual(made.draft.panels.map((item) => item.title), ['Pagi']);
  assert.deepEqual(made.draft.notes, ['Adegan 1 dari Claude dibuang: Claude mengirim Prompt visual kosong.']);
  const none = scenePanelsFromClaude({ panels: [{ title: 'x', prompt: `@{${INVENTED}}` }] }, { project, scene, count: 1 });
  assert.match(none.problem, /Adegan 1 dari Claude dibuang/);
});

test('batas 8 aset per adegan: Karakter kesembilan jadi nama biasa', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `as_2000000000${String(i).padStart(2, '0')}`, kind: 'character', name: `M${i + 1}`, outfits: [] }));
  const made = scenePanelsFromClaude(
    { panels: [{ title: 'Semua', prompt: many.map((asset) => `@{${asset.id}}`).join(' ') }] },
    { project: { assets: many }, scene: { panels: [] }, count: 1 },
  );
  assert.equal(made.draft.panels[0].added.length, 8);
  assert.ok(made.draft.panels[0].prompt.endsWith(' M9'));
  assert.match(made.draft.panels[0].notes[0], /M9 ditulis sebagai nama biasa karena panel sudah memakai 8 aset/);
});

test('penahanan lembar storyboard menyarankan Tambah adegan dengan Claude', () => {
  assert.match(sheetFramesProblem({ frames: 1 }), /Isi Prompt visual panel lain, pakai "Tambah adegan dengan Claude" di scene ini, atau matikan centang/);
});

test('jumlah di luar 1 sampai 8 dan scene tanpa bahan: 400 sebelum Claude dipanggil; scene tidak ada: 404', async () => {
  assertFakeClaude();
  for (const count of [0, 9, 2.5, '3', undefined]) {
    const refused = await write({ sceneId: intro.id, count });
    assert.equal(refused.status, 400, `count ${count}`);
    assert.match(refused.data.error, /Jumlah adegan baru harus bilangan bulat 1 sampai 8/);
  }
  const { data } = await api('POST', inProject('/scenes'));
  const blank = await write({ sceneId: data.sceneId, count: 3 });
  assert.equal(blank.status, 400);
  assert.match(blank.data.error, /Isi Konsep, Lirik, atau Catatan adegan scene ini/);
  assert.equal((await write({ sceneId: 'sc_tidakada', count: 3 })).status, 404);
  assert.equal(fakeCalls(logFile).length, 0);
});

test('alur penuh: usulan 3 adegan, satu dibuang, dua jadi panel baru berurutan di akhir scene', async () => {
  const before = await readScene(intro.id);
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({
    panels: [
      { title: 'Afris menoleh', prompt: `Medium shot, @{${afris.id}} menoleh ke kamera, @{${style.id}} lorong putih.` },
      { title: 'Lorong kosong', prompt: 'Wide shot lorong kosong dari sudut tinggi.' },
      { title: 'Vinka tersenyum', prompt: `Close-up @{${vinka.id}} tersenyum, @{${INVENTED}} cahaya samping.` },
    ],
  });
  const started = await write({ sceneId: intro.id, count: 3 });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.job.kind, 'scene-panels');
  assert.equal(started.data.job.sceneId, intro.id);
  assert.equal(started.data.job.count, 3);
  const job = await waitJob(started.data.job.id);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.deepEqual(
    job.result.panels.map((item) => [item.title, item.prompt, item.added]),
    [
      ['Afris menoleh', `Medium shot, @{${afris.id}} menoleh ke kamera, Gaya MV lorong putih.`, [afris.id]],
      ['Lorong kosong', 'Wide shot lorong kosong dari sudut tinggi.', []],
      ['Vinka tersenyum', `Close-up @{${vinka.id}} tersenyum, cahaya samping.`, [vinka.id]],
    ],
  );
  assert.deepEqual((await readScene(intro.id)).panels, before.panels, 'draf belum membuat panel');

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /Usulkan 3 adegan baru untuk scene ini/);
  assert.match(call.stdin, /Panel yang sudah ada di scene ini, berurutan \(judul: prompt visual\):\n1\. Koridor: Lima member berjalan: Afris, Vinka/);
  assert.ok(call.stdin.includes(`@{${afris.id}} = Afris (character`), 'Karakter proyek ditawarkan sebagai token');
  assert.ok(!call.stdin.includes(`@{${style.id}} =`), 'aset Gaya yang tidak dipakai scene tidak ditawarkan');
  assert.match(call.stdin, /Variasikan shot/);
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  assert.equal(schema.properties.panels.minItems, 3);
  assert.equal(schema.properties.panels.maxItems, 3);
  assert.equal(schema.properties.panels.items.properties.prompt.maxLength, 3500);

  // Ay membuang adegan kedua; "Tambahkan 2 adegan" mengirim sisanya apa adanya.
  const chosen = [job.result.panels[0], job.result.panels[2]].map(({ title, prompt }) => ({ title, prompt }));
  const added = await addItems(intro.id, chosen);
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.equal(added.data.panelIds.length, 2);
  const after = await readScene(intro.id);
  assert.equal(after.panels.length, before.panels.length + 2);
  assert.deepEqual(after.panels.slice(0, before.panels.length).map((panel) => panel.id), before.panels.map((panel) => panel.id));
  const fresh = after.panels.slice(before.panels.length);
  assert.deepEqual(fresh.map((panel) => panel.id), added.data.panelIds);
  assert.deepEqual(
    fresh.map((panel) => [panel.title, panel.assetIds, panel.model, panel.images.length]),
    [
      ['Afris menoleh', [afris.id], null, 0],
      ['Vinka tersenyum', [vinka.id], null, 0],
    ],
  );
  assert.ok(!fresh.some((panel) => panel.title === 'Lorong kosong'), 'adegan yang dibuang tidak dibuat');
});

test('POST panels dengan items: daftar kosong, lebih dari 8, atau satu item salah ditolak tanpa membuat panel', async () => {
  const before = (await readScene(intro.id)).panels.length;
  const ok = { title: 'A', prompt: 'Wide shot.' };
  for (const items of [[], Array.from({ length: 9 }, () => ok), 'bukan daftar']) {
    const refused = await addItems(intro.id, items);
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /Daftar adegan harus berisi 1 sampai 8 item/);
  }
  const unknown = await addItems(intro.id, [ok, { title: 'B', prompt: `@{${INVENTED}} berdiri.` }]);
  assert.equal(unknown.status, 400);
  assert.match(unknown.data.error, /Prompt menyebut aset yang tidak ada di proyek ini/);
  const blank = await addItems(intro.id, [ok, { title: 'C', prompt: '  ' }]);
  assert.equal(blank.status, 400);
  assert.match(blank.data.error, /Adegan 2 belum punya Prompt visual/);
  assert.equal((await readScene(intro.id)).panels.length, before);
  // Tanpa items tetap satu panel kosong seperti tombol Tambah panel.
  const single = await api('POST', inProject(`/scenes/${intro.id}/panels`));
  assert.equal(single.status, 200);
  assert.ok(single.data.panelId);
});

test('JSON rusak dan batas pemakaian: job gagal, panel scene tidak berubah', async () => {
  const before = await readScene(intro.id);
  for (const [mode, code] of [
    ['broken-json', 'invalid-output'],
    ['usage-limit', 'usage-limit'],
  ]) {
    process.env.FAKE_CLAUDE_MODES = mode;
    const { data } = await write({ sceneId: intro.id, count: 2 });
    const job = await waitJob(data.job.id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error.code, code);
  }
  process.env.FAKE_CLAUDE_MODES = 'success';
  assert.deepEqual(await readScene(intro.id), before);
});
