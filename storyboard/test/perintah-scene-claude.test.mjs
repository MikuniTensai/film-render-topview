// Perintah ke Claude untuk semua adegan scene (POST claude/scene-command lalu POST scenes/<sid>/panel-plan dan
// DELETE panels/<pid>), docs/kontrak-mention-wajah.md bagian 12. Server sungguhan dan `claude` tiruan. Tidak ada
// panggilan Claude atau Topview asli.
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
const ID = 'pr_5ce4e5ce4e52';
const fixture = greatToGrowV7(ID);
const [afris, vinka, , , kay] = fixture.assets;
const intro = fixture.scenes.find((scene) => scene.title === 'Intro');
const INVENTED = 'as_ffffffffffff';

let app;
let dataDir;
let logFile;
let sceneCommandFromClaude;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const command = (body) => api('POST', inProject('/claude/scene-command'), body);
const plan = (sceneId, body) => api('POST', inProject(`/scenes/${sceneId}/panel-plan`), body);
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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-perintah-'));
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
  ({ sceneCommandFromClaude } = await import('../server/claude-content.mjs'));
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Proyek kecil buatan tangan untuk aturan perapian; id mengikuti pola MENTION_PATTERN.
const KAY = 'as_000000000001';
const PROP = 'as_000000000003';
const LAMP = 'as_000000000004';
const small = {
  assets: [
    { id: KAY, kind: 'character', name: 'Kay', outfits: [] },
    { id: PROP, kind: 'prop', name: 'Kunci', outfits: [] },
    { id: LAMP, kind: 'prop', name: 'Lampu', outfits: [] },
  ],
};
const op = (type, panelId, fields = {}) => ({ type, panelId, title: '', prompt: '', reason: '', ...fields });
const smallScene = {
  panels: [
    { id: 'pn_a', title: 'Kunci', prompt: `@{${PROP}} di meja`, assetIds: [PROP], images: [{ id: 'i1' }, { id: 'i2' }] },
    { id: 'pn_b', title: 'Kay', prompt: `@{${KAY}} duduk`, assetIds: [KAY], images: [] },
    { id: 'pn_c', title: 'Kosong', prompt: 'Ruang kosong.', assetIds: [], images: [] },
  ],
};

test('rapikan rencana: id karangan dibuang, tag tervalidasi, sebutan Ay tidak boleh hilang, operasi ganda dibuang', () => {
  const { draft } = sceneCommandFromClaude(
    {
      summary: ' Merapikan scene. ',
      operations: [
        op('ubah', 'pn_c', { prompt: `Ruang kosong, @{${KAY}} masuk, @{${INVENTED}} di bawah @{${LAMP}}.`, reason: 'lebih jelas' }),
        op('ubah', 'pn_b', { prompt: 'Seseorang duduk.' }),
        op('hapus', 'pn_a', { reason: 'dobel' }),
        op('hapus', 'pn_a', { reason: 'lagi' }),
        op('ubah', 'pn_karangan', { prompt: 'x' }),
        op('hapus', 'pn_karangan2'),
        op('tambah', 'pn_b', { title: '@{as_000000000001} berdiri', prompt: `Close-up @{${KAY}} memegang @{${PROP}}.` }),
        op('tambah', 'pn_tidakada', { title: 'Akhir', prompt: 'Wide shot ruangan.' }),
        op('ubah', 'pn_c', { title: 'Lagi' }),
      ],
      order: [],
    },
    { project: small, scene: smallScene },
  );
  assert.equal(draft.summary, 'Merapikan scene.');
  assert.equal(draft.order, null);
  assert.deepEqual(draft.operations, [
    {
      type: 'ubah',
      panelId: 'pn_c',
      title: null,
      prompt: `Ruang kosong, @{${KAY}} masuk, di bawah Lampu.`,
      reason: 'lebih jelas',
      added: [KAY],
      notes: ['1 sebutan dengan id aset yang tidak ada di proyek ini dibuang.', 'Lampu ditulis sebagai nama biasa karena belum dipilih di scene ini.'],
    },
    { type: 'hapus', panelId: 'pn_a', reason: 'dobel', images: 2 },
    { type: 'tambah', after: 'pn_b', under: null, title: 'Kay berdiri', prompt: `Close-up @{${KAY}} memegang @{${PROP}}.`, added: [KAY, PROP], notes: [] },
    {
      type: 'tambah',
      after: null,
      under: null,
      title: 'Akhir',
      prompt: 'Wide shot ruangan.',
      added: [],
      notes: ['Panel acuan dari Claude tidak ada di scene ini, jadi adegan ditaruh di akhir scene.'],
    },
  ]);
  assert.deepEqual(draft.notes, [
    'Operasi 2 (ubah) untuk Panel 02 dibuang: Claude menghapus sebutan Kay dari Prompt visual. Sebutan yang sudah ada harus tetap utuh.',
    'Operasi 4 (hapus) untuk Panel 01 dibuang: panel itu sudah punya operasi lain.',
    'Operasi 9 (ubah) untuk Panel 03 dibuang: panel itu sudah punya operasi lain.',
    '2 operasi dengan id panel yang tidak ada di scene ini dibuang.',
  ]);
});

test('rapikan urutan: id karangan dibuang, panel yang tidak disebut menyusul, urutan sama berarti null; lebih dari 8 tambah dipotong', () => {
  const base = { summary: 'x', operations: [] };
  const moved = sceneCommandFromClaude({ ...base, order: ['pn_c', 'pn_x', 'pn_a', 'pn_c'] }, { project: small, scene: smallScene }).draft;
  assert.deepEqual(moved.order, ['pn_c', 'pn_a', 'pn_b']);
  assert.deepEqual(moved.notes, ['Id panel karangan atau ganda di urutan dari Claude dibuang.']);
  const same = sceneCommandFromClaude({ ...base, order: ['pn_a', 'pn_b'] }, { project: small, scene: smallScene }).draft;
  assert.equal(same.order, null);
  const many = sceneCommandFromClaude(
    { ...base, order: [], operations: Array.from({ length: 9 }, (_, i) => op('tambah', '', { title: `T${i}`, prompt: 'Wide shot.' })) },
    { project: small, scene: smallScene },
  ).draft;
  assert.equal(many.operations.length, 8);
  assert.deepEqual(many.notes, ['Operasi 9 (tambah) dibuang: paling banyak 8 adegan baru.']);
});

test('perintah kosong, terlalu panjang, atau scene tidak ada: ditolak sebelum Claude dipanggil', async () => {
  assertFakeClaude();
  for (const instruction of ['', '   ', undefined, 42]) {
    const refused = await command({ sceneId: intro.id, instruction });
    assert.equal(refused.status, 400, `instruction ${instruction}`);
    assert.match(refused.data.error, /Tulis perintah untuk Claude dulu/);
  }
  const long = await command({ sceneId: intro.id, instruction: 'a'.repeat(1001) });
  assert.equal(long.status, 400);
  assert.match(long.data.error, /Perintah maksimal 1000 karakter/);
  assert.equal((await command({ sceneId: 'sc_tidakada', instruction: 'rapikan' })).status, 404);
  assert.equal(fakeCalls(logFile).length, 0);
});

test('alur penuh: rencana ubah, hapus, tambah dari Claude; yang dicentang diterapkan, hapus lewat DELETE', async () => {
  // Intro: panel bergambar dari fixture, lalu dua panel tambahan.
  const added = await api('POST', inProject(`/scenes/${intro.id}/panels`), {
    items: [
      { title: 'Lorong', prompt: 'Wide shot lorong putih.' },
      { title: 'Dobel', prompt: `Close-up @{${afris.id}} berjalan.` },
    ],
  });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const before = await readScene(intro.id);
  const [p1, p2, p3] = before.panels;
  assert.equal(p1.images.length, 11);

  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({
    summary: 'Lorong diperjelas, adegan dobel dihapus, dan close-up Kay ditambahkan sesudah panel pertama.',
    operations: [
      op('ubah', p1.id, { prompt: 'Lima member berjalan tanpa nama.' }),
      op('ubah', p2.id, { title: 'Lorong senja', prompt: `Wide shot lorong putih saat senja, @{${vinka.id}} berdiri di ujung.` }),
      op('hapus', p3.id, { reason: 'Dobel dengan panel pertama.' }),
      op('tambah', p1.id, { title: 'Close-up Kay', prompt: `Close-up @{${kay.id}} tersenyum, @{${INVENTED}} cahaya samping.` }),
      op('ubah', 'pn_000000karang', { prompt: 'x' }),
    ],
    order: [],
  });
  const started = await command({ sceneId: intro.id, instruction: 'Perjelas lorong, hapus yang dobel, tambah close-up Kay.' });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.job.kind, 'scene-command');
  assert.equal(started.data.job.sceneId, intro.id);
  const job = await waitJob(started.data.job.id);
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.instruction, 'Perjelas lorong, hapus yang dobel, tambah close-up Kay.');
  assert.deepEqual(
    job.result.operations.map((item) => [item.type, item.panelId ?? item.after, item.title ?? null]),
    [
      ['ubah', p2.id, 'Lorong senja'],
      ['hapus', p3.id, null],
      ['tambah', p1.id, 'Close-up Kay'],
    ],
  );
  assert.equal(job.result.operations[2].prompt, `Close-up @{${kay.id}} tersenyum, cahaya samping.`);
  assert.match(job.result.notes[0], /Operasi 1 \(ubah\) untuk Panel 01 dibuang: Claude menghapus sebutan Afris, Vinka, lila, Fara, Kay/);
  assert.equal(job.result.notes[1], '1 operasi dengan id panel yang tidak ada di scene ini dibuang.');
  assert.deepEqual(await readScene(intro.id), before, 'rencana belum mengubah apa pun');

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /--- PERINTAH AY ---\nPerjelas lorong, hapus yang dobel, tambah close-up Kay\./);
  assert.ok(call.stdin.includes(`--- Panel 01, id ${p1.id} ---`), 'id panel disebut');
  assert.match(call.stdin, /Sudah punya gambar: ya, 11 versi/);
  assert.match(call.stdin, /Aset terpilih: Afris, Vinka, lila, Fara, Kay/);
  assert.ok(call.stdin.includes(`@{${afris.id}} = Afris (character`), 'Karakter proyek ditawarkan sebagai token');
  assert.match(call.stdin, /Jangan mengarang nama orang/);
  assert.ok(!call.stdin.includes('Gaya visual default proyek'), 'gaya proyek tidak diulang');
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  assert.deepEqual(schema.properties.operations.items.properties.type.enum, ['ubah', 'hapus', 'tambah']);

  // Ay melepas centang hapus; layar mengirim ubah dan tambah lewat panel-plan, tanpa hapus.
  const [ubah, , tambah] = job.result.operations;
  const applied = await plan(intro.id, {
    edits: [{ panelId: ubah.panelId, title: ubah.title, prompt: ubah.prompt }],
    adds: [{ title: tambah.title, prompt: tambah.prompt, after: tambah.after }],
    order: null,
  });
  assert.equal(applied.status, 200, JSON.stringify(applied.data));
  assert.equal(applied.data.panelIds.length, 1);
  const after1 = await readScene(intro.id);
  assert.deepEqual(after1.panels.map((panel) => panel.id), [p1.id, applied.data.panelIds[0], p2.id, p3.id]);
  assert.deepEqual([after1.panels[1].title, after1.panels[1].assetIds], ['Close-up Kay', [kay.id]]);
  assert.deepEqual([after1.panels[2].title, after1.panels[2].prompt, after1.panels[2].assetIds], ['Lorong senja', ubah.prompt, [vinka.id]]);
  assert.deepEqual(after1.panels[0], p1, 'panel bergambar tidak tersentuh');

  // Hapus yang dicentang memakai DELETE biasa (yang ditunda dan bisa diurungkan di layar).
  assert.equal((await api('DELETE', inProject(`/panels/${p3.id}`))).status, 200);
  assert.deepEqual((await readScene(intro.id)).panels.map((panel) => panel.id), [p1.id, applied.data.panelIds[0], p2.id]);
});

test('panel-plan semua-atau-tidak: satu isian salah atau scene berubah, tidak ada yang tersimpan', async () => {
  const before = await readScene(intro.id);
  const [p1, p2] = before.panels;
  const good = { panelId: p2.id, title: 'Harusnya tidak tersimpan' };
  const badAdd = await plan(intro.id, { edits: [good], adds: [{ title: 'X', prompt: `@{${INVENTED}} berdiri.`, after: null }], order: null });
  assert.equal(badAdd.status, 400);
  assert.match(badAdd.data.error, /Prompt menyebut aset yang tidak ada di proyek ini/);
  const stale = await plan(intro.id, { edits: [good], adds: [], order: [p2.id, p1.id] });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'scene-changed');
  const gone = await plan(intro.id, { edits: [good, { panelId: 'pn_000000hilang', title: 'x' }], adds: [], order: null });
  assert.equal(gone.status, 409);
  const badAnchor = await plan(intro.id, { edits: [], adds: [{ title: 'Y', prompt: 'Wide.', after: 'pn_000000hilang' }], order: null });
  assert.equal(badAnchor.status, 409);
  const twice = await plan(intro.id, { edits: [good, good], adds: [], order: null });
  assert.equal(twice.status, 400);
  assert.equal((await plan(intro.id, { edits: [], adds: [], order: null })).status, 400);
  assert.deepEqual(await readScene(intro.id), before);

  // Urutan lengkap diterima; dua tambah sesudah panel yang sama tetap berurutan.
  const order = [...before.panels.map((panel) => panel.id)].reverse();
  const ok = await plan(intro.id, {
    edits: [],
    adds: [
      { title: 'A', prompt: 'Wide A.', after: p1.id },
      { title: 'B', prompt: 'Wide B.', after: p1.id },
    ],
    order,
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual((await readScene(intro.id)).panels.map((panel) => panel.id), [...order, ...ok.data.panelIds]);
});

test('JSON rusak dan batas pemakaian: job gagal, panel scene tidak berubah', async () => {
  const before = await readScene(intro.id);
  for (const [mode, code] of [
    ['broken-json', 'invalid-output'],
    ['usage-limit', 'usage-limit'],
  ]) {
    process.env.FAKE_CLAUDE_MODES = mode;
    const { data } = await command({ sceneId: intro.id, instruction: 'rapikan' });
    const job = await waitJob(data.job.id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error.code, code);
  }
  process.env.FAKE_CLAUDE_MODES = 'success';
  assert.deepEqual(await readScene(intro.id), before);
});
