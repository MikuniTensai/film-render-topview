// Tandai dengan aset objek (docs/kontrak-tandai.md bagian 12): Prop, Lokasi, dan Lainnya sebagai sasaran tanda dengan
// cakupan "object". Server sungguhan; Codex dan Claude tiruan. Tidak ada Codex, Claude, atau Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_CLAUDE } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { STYLE, changedOutside, noise, seedMarkProject } from './fixtures/tandai-proyek.mjs';
import { decodePng, encodePng } from '../server/png.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000002';
const BOX = { x: 100, y: 80, side: 120 };
const AT = '2026-11-27T03:00:00.000Z';

let app;
let dataDir;
let codexHome;
let codexLog;
let seed;
let objects;
let markTextPrompt;

const objectAsset = (id, kind, name, description, imageId) => ({
  id,
  kind,
  name,
  description,
  prompt: '',
  images: imageId ? [{ id: imageId, file: `${imageId}.png`, mime: 'image/png', bytes: 3, source: 'upload', from: null, originalName: `${name}.png`, createdAt: AT }] : [],
  activeImageId: imageId,
  faceImages: [],
  job: null,
  draft: null,
  topview: {},
  outfits: [],
  mainOutfitId: null,
  createdAt: AT,
  updatedAt: AT,
});

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const marksRoute = (tail) => inProject(`/panels/${seed.intro.id}/marks${tail}`);
const execCalls = () =>
  fs.existsSync(codexLog)
    ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((call) => call.argv?.includes('exec'))
    : [];
const body = (mark) => ({ imageId: seed.images.source.id, marks: [{ box: BOX, ...mark }] });
async function plan(mark) {
  const { status, data } = await api('POST', marksRoute('/preview'), body(mark));
  assert.equal(status, 200, JSON.stringify(data));
  return data.plan;
}
// Status login Codex tiruan bisa tidak terbaca di sebagian PC (mis. Windows tanpa shim); masalah itu bukan bahan tes ini.
const ownProblems = (planned) => planned.problems.filter((problem) => !/Codex/.test(problem));

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-objek-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-objek-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  seed = seedMarkProject(dataDir, ID);
  objects = {
    mic: objectAsset('as_0b0b0b0b0b01', 'prop', 'Mikrofon Emas', 'Mikrofon genggam berlapis emas dengan kisi hitam.', 'ai_0b0b0b0b0b11'),
    chair: objectAsset('as_0b0b0b0b0b02', 'prop', 'Kursi Kantor', '', 'ai_0b0b0b0b0b12'),
    hall: objectAsset('as_0b0b0b0b0b03', 'environment', 'Koridor Kantor', 'Koridor kaca dengan lantai abu-abu mengilap.', 'ai_0b0b0b0b0b13'),
    logo: objectAsset('as_0b0b0b0b0b04', 'custom', 'Logo Panggung', 'Logo GTG putih.', null),
  };
  seed.project.assets.push(...Object.values(objects));
  // Kursi tercatat di gambar asal: ia lebih dulu di kelompok Prop.
  seed.images.source.assetIds.push(objects.chair.id);
  fs.writeFileSync(path.join(seed.dir, 'project.json'), JSON.stringify(seed.project, null, 2));
  for (const asset of Object.values(objects)) for (const image of asset.images) fs.writeFileSync(path.join(seed.dir, 'assets', image.file), 'isi');

  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-dipakai';
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.STORYBOARD_CLAUDE_BIN = FAKE_CLAUDE;
  process.env.CODEX_HOME = codexHome;
  process.env.FAKE_CODEX_LOG = codexLog;
  process.env.FAKE_CODEX_MODE = 'success';
  process.env.FAKE_CODEX_RESULT = path.join(codexHome, 'hasil-uji.png');
  fs.writeFileSync(process.env.FAKE_CODEX_RESULT, encodePng(noise(256, 256, 3, 53)));
  app = await import('../server/index.mjs');
  await app.ready;
  ({ markTextPrompt } = await import('../server/claude-content.mjs'));
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: tes ini hanya memakai Codex dan Claude tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.equal(path.resolve(process.env.STORYBOARD_CLAUDE_BIN), FAKE_CLAUDE);
});

test('options: aset objek per kelompok (Prop, Lokasi, Lainnya), yang tercatat di gambar lebih dulu, acuan gambar utama', async () => {
  const { status, data } = await api('GET', marksRoute(`/options?imageId=${seed.images.source.id}`));
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual(
    data.objects.map((item) => [item.name, item.kind, item.inImage]),
    [['Kursi Kantor', 'prop', true], ['Mikrofon Emas', 'prop', false], ['Koridor Kantor', 'environment', false], ['Logo Panggung', 'custom', false]],
  );
  const mic = data.objects.find((item) => item.assetId === objects.mic.id);
  assert.deepEqual(mic.reference, { kind: 'main', imageId: 'ai_0b0b0b0b0b11', file: 'ai_0b0b0b0b0b11.png' });
  assert.equal(mic.problem, null);
  const logo = data.objects.find((item) => item.assetId === objects.logo.id);
  assert.equal(logo.reference, null);
  assert.match(logo.problem, /Logo Panggung belum punya gambar utama, jadi isi tanda tidak punya acuan/);
  assert.ok(!data.objects.some((item) => item.assetId === seed.style.id), 'aset Gaya tidak ditawarkan');
  assert.equal(data.characters.length, 5, 'daftar Karakter tidak berubah');
});

test('pratinjau Prop: cakupan bawaan "object", lampiran potongan + gambar utama, teks edit memakai deskripsi aset', async () => {
  const planned = await plan({ assetId: objects.mic.id, instruction: '  pegang di tangan kanan ' });
  assert.deepEqual(ownProblems(planned), []);
  const [mark] = planned.marks;
  assert.equal(mark.scope, 'object');
  assert.equal(mark.assetName, 'Mikrofon Emas');
  assert.equal(mark.outfitId, null);
  assert.deepEqual(mark.inputs, [
    { role: 'crop', text: 'The image to edit: a square crop of a music video still.' },
    {
      role: 'object', kind: 'main', imageId: 'ai_0b0b0b0b0b11', file: 'ai_0b0b0b0b0b11.png',
      text: 'Object reference for "Mikrofon Emas": main asset image. Use it for the look of the object only.',
    },
  ]);
  const lines = mark.composedPrompt.split('\n');
  assert.match(lines[0], /^Edit attachment 1\. The area to edit is the square from \d+% to \d+% of the width/);
  assert.match(lines[1], /^Replace what is inside that area with "Mikrofon Emas" so that it matches attachment 2/);
  assert.equal(lines[2], 'Do not change any person, inside or outside that area: face, body, clothing, and pose stay exactly as they are.');
  assert.ok(lines.includes('Additional instruction: pegang di tangan kanan'));
  assert.equal(lines.at(-1), 'Description of "Mikrofon Emas": Mikrofon genggam berlapis emas dengan kisi hitam.');
  assert.ok(!mark.composedPrompt.includes(STYLE), 'aturan gaya proyek tidak ikut teks objek');
  assert.match(mark.prompt, /2\. Object reference for "Mikrofon Emas"/);
  assert.match(planned.planSha, /^[0-9a-f]{64}$/);

  // Prop tanpa deskripsi: baris deskripsi tidak ditulis.
  const chair = (await plan({ assetId: objects.chair.id, scope: 'object' })).marks[0];
  assert.ok(!chair.composedPrompt.includes('Description of'));
});

test('pratinjau Lokasi: latar di dalam kotak diganti, orang di dalam kotak diminta tetap', async () => {
  const [mark] = (await plan({ assetId: objects.hall.id })).marks;
  assert.equal(mark.inputs[1].text, 'Location reference for "Koridor Kantor": main asset image. Use it for the look of the place only.');
  assert.match(mark.composedPrompt, /replace the setting \(background, walls, floor, and set pieces\) with the location "Koridor Kantor"/);
  assert.match(mark.composedPrompt, /Do not change any person, inside or outside that area/);
});

test('aset Lainnya tanpa gambar utama: ditahan di problems, teks tidak disusun, kirim ditolak tanpa proses Codex', async () => {
  const planned = await plan({ assetId: objects.logo.id });
  assert.match(planned.problems[0], /Logo Panggung belum punya gambar utama/);
  assert.deepEqual(planned.marks[0].inputs.map((item) => item.role), ['crop']);
  assert.equal(planned.marks[0].composedPrompt, null);
  assert.equal(planned.marks[0].prompt, null);
  const sent = await api('POST', marksRoute(''), { ...body({ assetId: objects.logo.id }), confirm: true, planSha: planned.planSha });
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /Logo Panggung belum punya gambar utama/);
  assert.equal(execCalls().length, 0);
});

test('cakupan dan jenis aset harus cocok: 400 sebelum apa pun dijalankan', async () => {
  const bad = async (mark, pattern, label) => {
    const { status, data } = await api('POST', marksRoute('/preview'), body(mark));
    assert.equal(status, 400, `${label}: ${JSON.stringify(data)}`);
    assert.match(data.error, pattern, label);
  };
  await bad({ assetId: objects.mic.id, scope: 'face' }, /"Mikrofon Emas" bukan Karakter, jadi cakupannya "object"/, 'Prop dengan cakupan wajah');
  await bad({ assetId: seed.members.afris.id, scope: 'object' }, /Cakupan "object" untuk aset Prop, Lokasi, atau Lainnya\. "Afris" Karakter/, 'Karakter dengan cakupan object');
  await bad({ assetId: seed.style.id }, /"Gaya MV" aset Gaya/, 'aset Gaya');
  await bad({ assetId: objects.mic.id, scope: 'benda' }, /"face", "region", atau "object"/, 'cakupan tidak dikenal');
  // Karakter tanpa cakupan tetap "face" seperti sebelumnya.
  assert.equal((await plan({ assetId: seed.members.afris.id })).marks[0].scope, 'face');
});

test('tulis instruksi dengan Claude untuk objek: bahan menyebut jenis dan deskripsi aset, tanpa berkas; cakupan salah 400', async () => {
  const prompt = markTextPrompt(seed.project, objects.hall, { scope: 'object', draft: 'lampu lebih redup', outfit: null });
  assert.match(prompt, /Jenis aset sasaran: Lokasi/);
  assert.match(prompt, /Aset sasaran: Koridor Kantor/);
  assert.match(prompt, /Deskripsi aset: Koridor kaca dengan lantai abu-abu mengilap\./);
  assert.match(prompt, /Cakupan: isi kotak tanda diganti dengan aset ini/);
  assert.match(prompt, /lampu lebih redup/);
  assert.ok(!/ai_0b0b0b0b0b13|\.png|wajah karakter sasaran/.test(prompt), 'tanpa nama berkas dan tanpa aturan wajah');

  const request = { panelId: seed.intro.id, imageId: seed.images.source.id, assetId: objects.mic.id };
  assert.equal((await api('POST', inProject('/claude/mark-text'), { ...request, scope: 'face' })).status, 400);
  const started = await api('POST', inProject('/claude/mark-text'), request);
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.job.scope, 'object', 'cakupan bawaan aset objek');
  // Tunggu job tiruan selesai (berhasil atau gagal) supaya tidak menahan tes lain.
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${started.data.job.id}`);
    if (!['queued', 'running'].includes(data.job?.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
});

test('alur lengkap Prop lewat antrean Codex: lampiran potongan + gambar utama, rekaman cakupan object, di luar kotak 0 piksel berbeda', async () => {
  const project = async () => (await api('GET', inProject())).data;
  const panelOf = async () => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === seed.intro.id);
  const before = await panelOf();
  const planned = await plan({ assetId: objects.mic.id });
  assert.deepEqual(planned.problems, []);
  const sent = await api('POST', marksRoute(''), { ...body({ assetId: objects.mic.id }), confirm: true, planSha: planned.planSha });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.deepEqual(sent.data.job.marks[0].attachments.map((item) => [item.role, item.file]), [['object', 'ai_0b0b0b0b0b11.png']]);

  let panel = before;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline && (panel.job || panel.images.length === before.images.length)) {
    await new Promise((resolve) => setTimeout(resolve, 30));
    panel = await panelOf();
  }
  assert.equal(panel.job, null, JSON.stringify(panel.job));
  assert.equal(panel.images.length, before.images.length + 1);
  assert.equal(panel.activeImageId, before.activeImageId, 'hasil tandai tidak jadi gambar aktif');
  const image = panel.images.at(-1);
  const [record] = image.mark.marks;
  assert.equal(record.scope, 'object');
  assert.equal(record.assetName, 'Mikrofon Emas');
  assert.deepEqual(record.references, [{ role: 'object', kind: 'main', imageId: 'ai_0b0b0b0b0b11', file: 'ai_0b0b0b0b0b11.png' }]);

  const [call] = execCalls();
  assert.equal(call.images.length, 2, 'potongan dan gambar utama aset');
  assert.ok(call.images[1].endsWith('ai_0b0b0b0b0b11.png'));
  assert.match(call.stdin, /2\. Object reference for "Mikrofon Emas"/);
  const read = (name) => decodePng(fs.readFileSync(path.join(seed.dir, 'images', name)));
  assert.equal(changedOutside(read(seed.images.source.file), read(image.file), BOX), 0);
});
