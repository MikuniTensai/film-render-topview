// Sempurnakan Judul panel dan Prompt visual dengan Claude (POST claude/panel-polish), docs/kontrak-mention-wajah.md
// bagian 10. Server sungguhan dan `claude` tiruan. Tidak ada panggilan Claude atau Topview asli.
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
const ID = 'pr_e2e2e2e2e2e2';
const fixture = greatToGrowV7(ID);
const [afris, vinka] = fixture.assets;
const target = fixture.scenes.flatMap((scene) => scene.panels).find((panel) => !panel.assetIds.length);
const INVENTED = 'as_ffffffffffff';

let app;
let dataDir;
let logFile;
// Modul server dimuat sesudah STORYBOARD_DATA_DIR diisi, supaya config.mjs tidak menunjuk data asli.
let panelPolishFromClaude;
let panelPolishPrompt;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const write = (body) => api('POST', inProject('/claude/panel-polish'), body);
const patchPanel = (patch) => api('PATCH', inProject(`/panels/${target.id}`), patch);
const readPanel = async () =>
  (await api('GET', inProject())).data.scenes.flatMap((scene) => scene.panels).find((panel) => panel.id === target.id);

async function waitJob(jobId) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${jobId}`);
    if (data.job.status !== 'running') return data.job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job ${jobId} tidak selesai`);
}

async function run(output) {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
  const { status, data } = await write({ panelId: target.id });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.job.kind, 'panel-polish');
  assert.equal(data.job.panelId, target.id);
  return waitJob(data.job.id);
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-panel-polish-'));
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
  ({ panelPolishFromClaude, panelPolishPrompt } = await import('../server/claude-content.mjs'));
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Proyek kecil buatan tangan untuk aturan token; id mengikuti pola MENTION_PATTERN.
const KAY = 'as_000000000001';
const LILA = 'as_000000000002';
const PROP = 'as_000000000003';
const GLAM = 'os_000000000001';
const DRAFT = 'os_000000000002';
const project = {
  assets: [
    {
      id: KAY,
      kind: 'character',
      name: 'Kay',
      mainOutfitId: GLAM,
      outfits: [
        { id: GLAM, name: 'Glam hitam', activeImageId: 'ai_1' },
        { id: DRAFT, name: 'Draf', activeImageId: null },
      ],
    },
    { id: LILA, kind: 'character', name: 'lila', outfits: [] },
    { id: PROP, kind: 'prop', name: 'Kunci', outfits: [] },
  ],
};
const panelOf = (prompt, assetIds = []) => ({ title: 'Panel 1', prompt, assetIds });

test('tag otomatis: karakter yang muncul ditandai, aset yang baru disebut dicatat di added', () => {
  const made = panelPolishFromClaude(
    { title: 'Kay dan lila menari', prompt: `@{${KAY}} dan @{${LILA}} menari di panggung, kamera rendah, cahaya hangat.` },
    { project, panel: panelOf('Kay dan lila menari') },
  );
  assert.deepEqual(made.draft, {
    title: 'Kay dan lila menari',
    prompt: `@{${KAY}} dan @{${LILA}} menari di panggung, kamera rendah, cahaya hangat.`,
    added: [KAY, LILA],
    notes: [],
  });
});

test('id karangan dibuang, token di judul jadi nama, prop yang belum dipilih jadi nama biasa', () => {
  const made = panelPolishFromClaude(
    { title: `@{${KAY}} memegang kunci`, prompt: `@{${KAY}} memegang @{${PROP}} di samping @{${INVENTED}} , latar putih.` },
    { project, panel: panelOf('Kay memegang kunci') },
  );
  assert.equal(made.draft.title, 'Kay memegang kunci');
  assert.equal(made.draft.prompt, `@{${KAY}} memegang Kunci di samping, latar putih.`);
  assert.deepEqual(made.draft.added, [KAY]);
  assert.deepEqual(made.draft.notes, [
    '1 sebutan dengan id aset yang tidak ada di proyek ini dibuang.',
    'Kunci ditulis sebagai nama biasa karena belum dipilih di panel ini.',
  ]);
  // Prop yang sudah dipilih di panel boleh disebut.
  const chosen = panelPolishFromClaude({ title: 'x', prompt: `Close-up @{${PROP}}.` }, { project, panel: panelOf('', [PROP]) });
  assert.equal(chosen.draft.prompt, `Close-up @{${PROP}}.`);
  assert.deepEqual(chosen.draft.added, []);
});

test('tag lama Ay tetap utuh: hilang berarti gagal, setelan pilihan Ay menang atas setelan usulan Claude', () => {
  const mine = `@{${KAY}/${GLAM}} memimpin barisan`;
  const lost = panelPolishFromClaude({ title: 'Barisan', prompt: 'Kay memimpin barisan.' }, { project, panel: panelOf(mine, [KAY]) });
  assert.match(lost.problem, /menghapus sebutan Kay/);

  const kept = panelPolishFromClaude(
    { title: 'Barisan', prompt: `Wide shot, ${mine}, lalu @{${KAY}} menoleh.` },
    { project, panel: panelOf(mine, [KAY]) },
  );
  assert.equal(kept.draft.prompt, `Wide shot, ${mine}, lalu ${`@{${KAY}/${GLAM}}`} menoleh.`);
  assert.deepEqual(kept.draft.added, []);

  // Setelan tanpa gambar diturunkan ke setelan utama; token kedua mengikuti token pertama.
  const draft = panelPolishFromClaude(
    { title: 'x', prompt: `@{${KAY}/${DRAFT}} berdiri, @{${KAY}/${GLAM}} tersenyum.` },
    { project, panel: panelOf('Kay berdiri') },
  );
  assert.equal(draft.draft.prompt, `@{${KAY}} berdiri, @{${KAY}} tersenyum.`);
  assert.deepEqual(draft.draft.notes, ['Setelan yang belum bergambar untuk Kay diganti setelan utama.']);
});

test('batas 8 aset panel: karakter baru di atas batas jadi nama biasa', () => {
  const full = Array.from({ length: 8 }, (_, i) => `as_1000000000${String(i).padStart(2, '0')}`);
  const made = panelPolishFromClaude({ title: 'x', prompt: `@{${KAY}} di tengah.` }, { project, panel: panelOf('x', full) });
  assert.equal(made.draft.prompt, 'Kay di tengah.');
  assert.match(made.draft.notes[0], /Kay ditulis sebagai nama biasa karena panel sudah memakai 8 aset/);
});

test('proyek tanpa aset: prompt tetap jalan, tidak ada token yang ditawarkan', () => {
  const scene = { title: 'Intro', concept: '', lyrics: '', note: '', styleOverride: '', panels: [] };
  const empty = { title: 'P', brief: null, settings: { stylePrompt: '' }, assets: [] };
  const text = panelPolishPrompt(empty, scene, { id: 'pn_1', title: 'Pagi', prompt: '', assetIds: [] });
  assert.match(text, /Aset yang boleh disebut \(token = nama\):\n\(tidak ada aset yang bisa disebut\)/);
  const made = panelPolishFromClaude({ title: 'Pagi', prompt: 'Matahari terbit di atas kota.' }, { project: empty, panel: panelOf('') });
  assert.deepEqual(made.draft, { title: 'Pagi', prompt: 'Matahari terbit di atas kota.', added: [], notes: [] });
});

test('judul dan prompt kosong: 400 sebelum Claude dipanggil; panel tidak ada: 404', async () => {
  assertFakeClaude();
  assert.equal((await patchPanel({ title: '', prompt: '' })).status, 200);
  const refused = await write({ panelId: target.id });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Isi Judul panel atau Prompt visual dulu/);
  assert.equal((await write({ panelId: 'pn_tidakada' })).status, 404);
  assert.equal(fakeCalls(logFile).length, 0);
});

test('alur penuh: prompt membawa isian sekarang dan daftar token; draf tidak tersimpan sampai dipakai', async () => {
  const mine = `@{${vinka.id}} berdiri di belakang`;
  assert.equal((await patchPanel({ title: 'Afris lari', prompt: `Afris berlari ke depan, ${mine}` })).status, 200);
  const before = await readPanel();
  assert.deepEqual(before.assetIds, [vinka.id]);

  const job = await run({
    title: 'Afris berlari menuju kamera',
    prompt: `@{${afris.id}} berlari ke arah kamera, ${mine}, @{${INVENTED}} sudut rendah, cahaya pagi keemasan.`,
  });
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.deepEqual(job.result, {
    title: 'Afris berlari menuju kamera',
    prompt: `@{${afris.id}} berlari ke arah kamera, ${mine}, sudut rendah, cahaya pagi keemasan.`,
    added: [afris.id],
    notes: ['1 sebutan dengan id aset yang tidak ada di proyek ini dibuang.'],
    // Teks yang dibaca Claude, untuk menolak draf usang di layar (BUG-KSC-4).
    baseTitle: 'Afris lari',
    basePrompt: `Afris berlari ke depan, ${mine}`,
  });
  const unchanged = await readPanel();
  assert.equal(unchanged.title, before.title);
  assert.equal(unchanged.prompt, before.prompt);

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /Judul panel sekarang: Afris lari\nPrompt visual sekarang:\nAfris berlari ke depan, @\{as_/);
  assert.ok(call.stdin.includes(`@{${afris.id}} = Afris (character`), 'Karakter proyek ditawarkan sebagai token');
  assert.match(call.stdin, /Tandai orang otomatis/);
  assert.match(call.stdin, /bahasa Prompt visual sekarang/);
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  assert.equal(schema.properties.title.maxLength, 120);
  assert.equal(schema.properties.prompt.maxLength, 3500);

  // "Pakai tulisan Claude" = PATCH apa adanya; server menerima dan menambah Afris ke aset panel.
  const used = await patchPanel({ title: job.result.title, prompt: job.result.prompt });
  assert.equal(used.status, 200, JSON.stringify(used.data));
  assert.deepEqual(used.data.panel.assetIds, [vinka.id, afris.id]);
});

test('jawaban yang menghapus sebutan Ay, JSON rusak, dan batas pemakaian: job gagal, panel tidak berubah', async () => {
  const before = await readPanel();
  const lost = await run({ title: 'x', prompt: 'Afris berlari sendirian.' });
  assert.equal(lost.status, 'failed');
  assert.equal(lost.error.code, 'invalid-output');
  assert.match(lost.error.detail, /menghapus sebutan Afris, Vinka/);

  for (const [mode, code] of [
    ['broken-json', 'invalid-output'],
    ['usage-limit', 'usage-limit'],
  ]) {
    process.env.FAKE_CLAUDE_MODES = mode;
    const { data } = await write({ panelId: target.id });
    const job = await waitJob(data.job.id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error.code, code);
  }
  process.env.FAKE_CLAUDE_MODES = 'success';
  assert.deepEqual(await readPanel(), before);
});
