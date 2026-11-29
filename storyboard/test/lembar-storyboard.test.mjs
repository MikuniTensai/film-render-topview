// Lembar storyboard per scene (docs/kontrak-aset.md bagian 10): fungsi murni di server/plan.mjs, lalu alur HTTP dengan
// server sungguhan, MCP Topview tiruan, dan Codex tiruan (test/fake-codex.mjs). Tidak ada Topview atau Codex asli, tidak
// ada kredit, tidak ada jatah Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetInputCount, blockedText, referenceNotice, referenceSummary } from '../public/js/aset.js';
import { projectCost } from '../public/js/biaya.js';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
// server/plan.mjs dimuat sesudah lingkungan tes siap (before): config.mjs membaca folder data dan port saat dimuat.
let SHEET_FRAMES_MAX, sheetFrames, sheetGrid, sheetPanel, sheetRatio;

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const SEEDREAM_RATIOS = ['auto', '9:16', '3:4', '2:3', '1:1', '3:2', '4:3', '16:9', '21:9'];
const STYLE = 'Gaya uji: soundstage putih mutiara.';

// ---------- Fungsi murni ----------

const panelLike = (id, prompt, extra = {}) => ({ id, title: `Panel ${id}`, prompt, assetIds: [], ...extra });

test('sheetFrames: urut scene, panel tanpa Prompt visual dilewati, lebih dari batas dipotong dari belakang', () => {
  const panels = [panelLike('a', 'satu'), panelLike('b', '  '), ...Array.from({ length: 10 }, (_, i) => panelLike(`p${i}`, `frame ${i}`))];
  const { frames, skipped } = sheetFrames({ panels });
  assert.equal(SHEET_FRAMES_MAX, 9);
  assert.deepEqual(frames.map((panel) => panel.id), ['a', 'p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  assert.deepEqual(skipped, [
    { panelId: 'b', title: 'Panel b', reason: 'empty' },
    { panelId: 'p8', title: 'Panel p8', reason: 'over' },
    { panelId: 'p9', title: 'Panel p9', reason: 'over' },
  ]);
});

test('sheetGrid dan sheetRatio: paling banyak 3 kolom, rasio model terdekat dengan grid frame', () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 9].map((n) => Object.values(sheetGrid(n))), [[2, 1], [3, 1], [2, 2], [3, 2], [3, 2], [3, 3], [3, 3]]);
  // 3 x 3 frame 16:9 tetap 16:9; 3 x 2 frame 16:9 (8:3) paling dekat 21:9; 2 x 2 frame 9:16 tetap 9:16.
  assert.equal(sheetRatio(SEEDREAM_RATIOS, '16:9', sheetGrid(9)), '16:9');
  assert.equal(sheetRatio(SEEDREAM_RATIOS, '16:9', sheetGrid(6)), '21:9');
  assert.equal(sheetRatio(SEEDREAM_RATIOS, '9:16', sheetGrid(4)), '9:16');
  assert.equal(sheetRatio(['auto', '9:16', '1:1', '16:9'], '16:9', sheetGrid(2)), '16:9');
  assert.equal(sheetRatio(['auto'], '16:9', sheetGrid(4)), null, '"auto" tidak bisa dibandingkan');
  assert.equal(sheetRatio(undefined, '16:9', sheetGrid(4)), null);
});

test('sheetPanel: satu permintaan grid bernomor, satu baris per frame, aset gabungan tanpa duplikat', () => {
  const frames = [
    panelLike('a', '@{as_aaaaaaaaaaaa} berjalan\n di koridor.', { title: ' Masuk ', assetIds: ['as_aaaaaaaaaaaa'] }),
    panelLike('b', 'Close-up @{as_bbbbbbbbbbbb}.', { title: '', assetIds: ['as_bbbbbbbbbbbb', 'as_aaaaaaaaaaaa'] }),
  ];
  const sheet = sheetPanel(frames, sheetGrid(2));
  const lines = sheet.prompt.split('\n');
  assert.match(lines[0], /^One storyboard sheet image: a grid of 2 numbered frames, 2 columns by 1 rows/);
  // Laporan Ay 27 Nov 2026: wajah bergeser dan orang tambahan mirip karakter. Kalimat tanpa nama, token tetap satu per acuan.
  assert.match(lines[0], /Every referenced character keeps exactly the face of their reference images in every frame/);
  assert.match(lines[0], /Do not add extra people who look like a referenced character; a person without a reference image must look clearly different/);
  assert.deepEqual(lines.slice(1), ['Frame 1 (Masuk): @{as_aaaaaaaaaaaa} berjalan di koridor.', 'Frame 2: Close-up @{as_bbbbbbbbbbbb}.']);
  assert.deepEqual(sheet.assetIds, ['as_aaaaaaaaaaaa', 'as_bbbbbbbbbbbb']);
});

// ---------- Alur HTTP ----------

let fake;
let app;
let dataDir;
let codexLog;
let mv;
let canvasId;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const findPanel = async (panelId) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
const patchPanel = (panelId, patch) => api('PATCH', inProject(`/panels/${panelId}`), patch);
const preview = async (panelId) => (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0];
const submits = () => fake.callsTo('submit_topview_canvas_generation_task');

async function character(name) {
  const { data } = await api('POST', inProject('/assets'), { kind: 'character', name, description: `${name} in chrome jacket.` });
  const response = await realFetch(`${BASE}${inProject(`/assets/${data.asset.id}/images`)}?name=utama.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  const asset = (await response.json()).asset;
  assert.equal((await api('POST', inProject(`/assets/${asset.id}/topview`))).status, 200);
  return asset;
}

async function newScene(prompts) {
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const ids = [];
  for (const [title, prompt] of prompts) {
    const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
    await patchPanel(panelId, { title, prompt });
    ids.push(panelId);
  }
  return ids;
}

async function waitForPanel(panelId, predicate, label) {
  const deadline = Date.now() + 15_000;
  let panel;
  while (Date.now() < deadline) {
    panel = await findPanel(panelId);
    if (predicate(panel)) return panel;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Keadaan terakhir: ${JSON.stringify(panel?.job)}`);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-lembar-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  // Panel Codex memakai Codex tiruan, tidak pernah Codex di PATH.
  codexLog = path.join(dataDir, 'codex-panggilan.jsonl');
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.CODEX_HOME = dataDir;
  process.env.FAKE_CODEX_LOG = codexLog;
  process.env.FAKE_CODEX_MODE = 'success';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  ({ SHEET_FRAMES_MAX, sheetFrames, sheetGrid, sheetPanel, sheetRatio } = await import('../server/plan.mjs'));
  mv = (await api('POST', '/api/projects', { title: 'Lembar', template: 'great-to-grow' })).data.projectId;
  canvasId = (await api('POST', inProject('/canvases'), { name: 'Lembar' })).data.canvasId;
  await api('PATCH', inProject('/settings'), { stylePrompt: STYLE, aspectRatio: '16:9' });
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let rina;
let bima;
let scenePanels;

test('centang tersimpan per panel sebagai field opsional: true menyimpan, false menghapus, nilai lain 400', async () => {
  rina = await character('Rina');
  bima = await character('Bima');
  scenePanels = await newScene([
    ['Masuk', `@{${rina.id}} berjalan masuk ke panggung.`],
    ['Jeda', ''],
    ['Lompat', `@{${bima.id}} melompat, @{${rina.id}} tertawa.`],
  ]);
  const [first] = scenePanels;
  assert.equal('storyboardSheet' in (await findPanel(first)), false, 'data tanpa field berarti tidak dicentang');
  assert.equal((await patchPanel(first, { storyboardSheet: 'ya' })).status, 400);
  assert.equal((await patchPanel(first, { storyboardSheet: true })).data.panel.storyboardSheet, true);
  assert.equal((await findPanel(first)).storyboardSheet, true, 'tetap ada saat proyek dibaca ulang');
  await patchPanel(first, { storyboardSheet: false });
  assert.equal('storyboardSheet' in (await findPanel(first)), false);
});

test('pratinjau lembar: frame dari panel scene urut, panel kosong dilewati dan disebut, gaya sekali, acuan gabungan', async () => {
  const [first, empty, third] = scenePanels;
  await patchPanel(first, { storyboardSheet: true });
  const item = await preview(first);
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.storyboard, {
    panelIds: [first, third],
    frames: 2,
    columns: 2,
    rows: 1,
    skipped: [{ panelId: empty, title: 'Jeda', reason: 'empty' }],
  });
  assert.ok(item.notes.includes('Lembar storyboard melewati panel tanpa Prompt visual: Jeda.'), JSON.stringify(item.notes));
  assert.equal(item.taskType, 'image_edit');
  assert.deepEqual(item.references.map((ref) => ref.name), ['Rina', 'Bima']);
  assert.equal(item.inputs.length, 2);
  const codes = Object.fromEntries((await project()).assets.map((asset) => [asset.id, asset.topview[canvasId]?.shortCode]));
  const lines = item.prompt.split('\n');
  assert.match(lines[0], /grid of 2 numbered frames, 2 columns by 1 rows/);
  assert.equal(lines[1], `Frame 1 (Masuk): <<@${codes[rina.id]}>> berjalan masuk ke panggung.`);
  assert.equal(lines[2], `Frame 2 (Lompat): <<@${codes[bima.id]}>> melompat, Rina tertawa.`);
  assert.equal(item.prompt.split(STYLE).length, 2, 'gaya proyek hanya sekali');
  // Model proyek (GPT Image 2 tiruan) hanya punya 9:16, 1:1, 16:9: grid 2 x 1 frame 16:9 paling dekat 16:9.
  assert.equal(item.parameters.aspectRatio, '16:9');
});

test('rasio lembar mengikuti pilihan model: Seedream 5.5 punya 21:9 untuk grid 2 x 1', async () => {
  const [first] = scenePanels;
  await patchPanel(first, { model: 'seedream-5.5' });
  const item = await preview(first);
  assert.deepEqual(item.problems, []);
  assert.equal(item.parameters.aspectRatio, '21:9');
  await patchPanel(first, { model: null });
});

test('generate lembar: prompt yang dikirim sama dengan pratinjau, gambar ditandai storyboard; gambar aktif yang ada tidak diganti', async () => {
  const [first, , third] = scenePanels;
  // Panel sudah punya gambar biasa lebih dulu.
  await patchPanel(first, { storyboardSheet: false });
  await api('POST', inProject('/generate'), { panelIds: [first] });
  const normal = await waitForPanel(first, (panel) => !panel.job && panel.images.length === 1, 'gambar biasa');
  assert.equal(normal.images[0].storyboard, undefined);
  const activeBefore = normal.activeImageId;

  await patchPanel(first, { storyboardSheet: true });
  const planned = await preview(first);
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [first] })).status, 200);
  const saved = await waitForPanel(first, (panel) => !panel.job && panel.images.length === 2, 'lembar storyboard');
  assert.equal(submits().at(-1).args.prompt, planned.prompt);
  assert.equal(submits().at(-1).args.parameters.aspectRatio, planned.parameters.aspectRatio);
  assert.deepEqual(saved.images[1].storyboard, { panelIds: [first, third], frames: 2, columns: 2, rows: 1 });
  assert.equal(saved.activeImageId, activeBefore, 'lembar hanya acuan, frame klip tetap');
  assert.deepEqual(saved.images[1].assetIds, [rina.id, bima.id]);

  // Permintaan Ay 27 Nov 2026: lembar tampil juga di panel frame lain (kontrak-aset.md 10.8).
  const sheet = saved.images[1];
  const other = await waitForPanel(third, (panel) => panel.images.length === 1, 'salinan lembar di frame 2');
  const copy = other.images[0];
  assert.deepEqual(copy.copyOf, { panelId: first, imageId: sheet.id });
  assert.notEqual(copy.id, sheet.id);
  assert.notEqual(copy.file, sheet.file, 'berkas sendiri, bukan berkas bersama');
  assert.deepEqual(copy.storyboard, sheet.storyboard);
  assert.equal(copy.prompt, sheet.prompt);
  assert.deepEqual([copy.canvasId, copy.nodeId, copy.taskId], [null, null, null], 'node canvas tetap milik gambar asli');
  assert.equal(other.activeImageId, copy.id, 'panel tanpa gambar aktif langsung menampilkan lembar');
  const imageFile = (image) => path.join(dataDir, 'projects', mv, 'images', image.file);
  assert.deepEqual(fs.readFileSync(imageFile(copy)), fs.readFileSync(imageFile(sheet)));
  // Tombol untuk lembar lama: tidak membuat salinan kedua.
  const again = await api('POST', inProject(`/panels/${first}/images/${sheet.id}/sheet-copies`));
  assert.equal(again.status, 200);
  assert.deepEqual(again.data.panelIds, []);
  assert.equal((await findPanel(third)).images.length, 1);
  // Bukan lembar asli: gambar biasa dan salinan ditolak.
  assert.equal((await api('POST', inProject(`/panels/${first}/images/${saved.images[0].id}/sheet-copies`))).status, 400);
  assert.equal((await api('POST', inProject(`/panels/${third}/images/${copy.id}/sheet-copies`))).status, 400);
  // Biaya: salinan bukan pesanan baru.
  const cost = projectCost(await project());
  const orders = (await project()).scenes.flatMap((scene) => scene.panels).flatMap((panel) => panel.images).filter((image) => !image.copyOf).length;
  assert.equal(cost.orders, orders);
});

test('salinan lembar aman terhadap hapus: hapus lembar asli tidak menyentuh salinan, rute membuat ulang salinan yang dihapus', async () => {
  const [a, b] = await newScene([
    ['Satu', `@{${rina.id}} menoleh.`],
    ['Dua', `@{${bima.id}} melambai.`],
  ]);
  await patchPanel(a, { storyboardSheet: true });
  await api('POST', inProject('/generate'), { panelIds: [a] });
  const own = await waitForPanel(a, (panel) => !panel.job && panel.images.length === 1, 'lembar');
  const sheet = own.images[0];
  const copy = (await waitForPanel(b, (panel) => panel.images.length === 1, 'salinan')).images[0];
  const imagesDir = path.join(dataDir, 'projects', mv, 'images');
  const trash = path.join(dataDir, 'projects', mv, 'trash');

  // Hapus salinan: hanya berkas salinan yang pindah ke trash; rute memasangnya lagi sebagai salinan baru.
  assert.equal((await api('DELETE', inProject(`/panels/${b}/images/${copy.id}`))).status, 200);
  assert.ok(fs.existsSync(path.join(trash, copy.file)));
  assert.ok(fs.existsSync(path.join(imagesDir, sheet.file)));
  const made = await api('POST', inProject(`/panels/${a}/images/${sheet.id}/sheet-copies`));
  assert.deepEqual(made.data.panelIds, [b]);
  const second = (await findPanel(b)).images[0];
  assert.notEqual(second.file, copy.file);

  // Hapus lembar asli: salinan di panel lain tetap utuh dan tetap terlayani.
  assert.equal((await api('DELETE', inProject(`/panels/${a}/images/${sheet.id}`))).status, 200);
  assert.ok(fs.existsSync(path.join(trash, sheet.file)));
  assert.ok(fs.existsSync(path.join(imagesDir, second.file)));
  const served = await realFetch(`${BASE}/images/${mv}/${second.file}`);
  assert.equal(served.status, 200);
});

test('generate lembar di panel tanpa gambar: lembar jadi gambar aktif supaya langsung terlihat', async () => {
  const [, third] = await newScene([
    ['Awal', `@{${rina.id}} berdiri.`],
    ['Akhir', `@{${bima.id}} duduk.`],
  ]);
  await patchPanel(third, { storyboardSheet: true });
  await api('POST', inProject('/generate'), { panelIds: [third] });
  const saved = await waitForPanel(third, (panel) => !panel.job && panel.images.length === 1, 'lembar pertama');
  assert.equal(saved.activeImageId, saved.images[0].id);
  assert.equal(saved.images[0].storyboard.frames, 2);
});

// Putusan Ay 28 Nov 2026 (kontrak-sub-adegan.md bagian 11), lewat antrean generate sungguhan dengan Topview tiruan.
test('lembar dari sub adegan: lembar baru menggantikan gambar aktif yang juga lembar dan potongannya menggantikan potongan; gambar buatan sub sendiri dan gambar biasa induk tidak diganti; tombol susun memakai potongan lembar terbaru', async () => {
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const parent = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await patchPanel(parent, { title: 'Induk', prompt: `@{${rina.id}} dan @{${bima.id}} di panggung.` });
  const items = [{ title: 'Satu', prompt: `@{${rina.id}} menoleh.` }, { title: 'Dua', prompt: `@{${bima.id}} melambai.` }];
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: parent })).data.panelIds;
  const generate = async (id, count, label) => {
    assert.equal((await api('POST', inProject('/generate'), { panelIds: [id] })).status, 200, label);
    return waitForPanel(id, (panel) => !panel.job && panel.images.length === count, label);
  };
  const cropOf = (sheetId) => (image) => image.cropOf?.imageId === sheetId;
  const cropFrom = async (sub, sheetId, label) => (await waitForPanel(sub, (panel) => panel.images.some(cropOf(sheetId)), label)).images.find(cropOf(sheetId));
  const cropsFrom = async (sheetId, label) => [await cropFrom(subs[0], sheetId, `${label} sub 1`), await cropFrom(subs[1], sheetId, `${label} sub 2`)];
  const actives = async () => [(await findPanel(subs[0])).activeImageId, (await findPanel(subs[1])).activeImageId];

  // Lembar pertama: induk dan sub belum punya gambar aktif, jadi lembar dan potongannya langsung aktif.
  const one = await generate(parent, 1, 'lembar 1');
  const sheet1 = one.images[0];
  assert.deepEqual([sheet1.storyboard.subs, sheet1.storyboard.panelIds, one.activeImageId], [true, subs, sheet1.id]);
  const crops1 = await cropsFrom(sheet1.id, 'potongan lembar 1');
  assert.deepEqual(await actives(), crops1.map((crop) => crop.id));
  assert.equal(crops1[0].cropOf.sheetAt, sheet1.createdAt, 'potongan mencatat waktu lembarnya');

  // Lembar kedua: gambar aktif induk lembar dan gambar aktif sub potongan, jadi semuanya pindah ke yang baru.
  const two = await generate(parent, 2, 'lembar 2');
  const sheet2 = two.images[1];
  assert.equal(two.activeImageId, sheet2.id, 'lembar baru menggantikan gambar aktif yang juga lembar');
  const crops2 = await cropsFrom(sheet2.id, 'potongan lembar 2');
  assert.deepEqual(await actives(), crops2.map((crop) => crop.id), 'potongan baru menggantikan gambar aktif yang juga potongan');

  // Sub pertama di-generate sendiri: gambar itu bertahan sebagai gambar aktif saat lembar berikutnya dipotong.
  const own = (await generate(subs[0], 3, 'gambar buatan sub sendiri')).images[2];
  assert.equal(own.cropOf, undefined);
  const three = await generate(parent, 3, 'lembar 3');
  const crops3 = await cropsFrom(three.images[2].id, 'potongan lembar 3');
  assert.deepEqual(await actives(), [own.id, crops3[1].id], 'gambar aktif yang bukan potongan tidak diganti');

  // Induk diberi gambar biasa (calon frame klip): lembar berikutnya tidak menggantikannya.
  await patchPanel(parent, { storyboardSheet: false });
  const plain = (await generate(parent, 4, 'gambar biasa induk')).images[3];
  assert.equal(plain.storyboard, undefined);
  await patchPanel(parent, { storyboardSheet: true });
  const four = await generate(parent, 5, 'lembar 4');
  const sheet4 = four.images[4];
  assert.equal(four.activeImageId, plain.id, 'gambar aktif induk yang bukan lembar tidak diganti');
  const crops4 = await cropsFrom(sheet4.id, 'potongan lembar 4');
  assert.deepEqual(await actives(), [own.id, crops4[1].id]);

  // Lembar pertama dipotong ulang dari Galeri sesudah potongannya dihapus: potongan itu tidak jadi gambar aktif.
  assert.equal((await api('DELETE', inProject(`/panels/${subs[1]}/images/${crops1[1].id}`))).status, 200);
  assert.deepEqual((await api('POST', inProject(`/panels/${parent}/images/${sheet1.id}/crops`))).data.panelIds, [subs[1]]);
  const late = (await findPanel(subs[1])).images.at(-1);
  assert.equal(late.cropOf.imageId, sheet1.id);
  assert.deepEqual(await actives(), [own.id, crops4[1].id], 'lembar lama yang dipotong belakangan tidak menimpa potongan terbaru');

  // Tombol susun: sub kedua dipilih balik ke potongan lembar lama, lalu dipindah ke potongan lembar yang paling baru
  // digenerate (lembar 4), bukan ke potongan yang paling akhir dibuat. Sub pertama tetap gambar buatannya sendiri.
  await patchPanel(subs[1], { activeImageId: late.id });
  const composed = await api('POST', inProject(`/panels/${parent}/sub-sheets`));
  assert.equal(composed.status, 200);
  assert.deepEqual([composed.data.unchanged, composed.data.moved], [false, 1]);
  const done = await findPanel(parent);
  assert.equal(done.activeImageId, composed.data.imageId, 'lembar susunan jadi gambar aktif induk');
  assert.deepEqual(done.images.at(-1).composedOf, [{ panelId: subs[0], imageId: own.id }, { panelId: subs[1], imageId: crops4[1].id }]);
  assert.deepEqual(await actives(), [own.id, crops4[1].id]);
});

test('teks acuan di dialog: hitungan gambar dari jumlah aset, catatan detail wajah tidak menyuruh memperbaiki', () => {
  const refs = ['Vinka', 'Nasabah Key', 'Yusuf', 'ITEM CADEB'].map((name) => ({ name }));
  // Kasus Ay 27 Nov: 4 aset, Vinka mengirim 1 detail wajah, jadi 5 gambar.
  assert.equal(referenceSummary(refs, 5), '5 gambar acuan dari 4 aset ikut dikirim: Vinka, Nasabah Key, Yusuf, ITEM CADEB.');
  assert.equal(referenceSummary(refs, 4), '4 gambar acuan ikut dikirim: Vinka, Nasabah Key, Yusuf, ITEM CADEB.');
  assert.equal(referenceSummary([], 0), null);
  const notice = referenceNotice('Codex', 6, 4, 5, 2);
  assert.equal(notice.blocked, false);
  assert.equal(notice.title, 'Detail wajah dibagi otomatis, batas Codex 5 gambar acuan.');
  assert.match(notice.lines[0], /^1 detail wajah tidak dikirim\. /);
  assert.equal(notice.lines[1], 'Generate tetap jalan, tidak ada yang perlu diubah.');
  assert.ok(!notice.lines.join(' ').includes('Kurangi'), 'catatan informatif tanpa perintah memperbaiki');
  // Satu penyebab: pesan menunjuknya langsung. Lebih dari satu: menunjuk baris "Dilewati", bukan catatan.
  assert.equal(blockedText([{ problems: ['Prompt panel masih kosong.'], notes: ['catatan'] }]), 'Belum bisa dikirim: Prompt panel masih kosong.');
  assert.match(blockedText([{ problems: ['a'] }, { problems: ['b'] }]), /bertanda "Dilewati" di atas; catatan lain hanya informasi/);
});

test('lembar storyboard dengan Codex: prompt grid sama, acuan gabungan dibatasi 5, detail wajah bergilir, susunan 1 x 3 di kanvas 2:3', async () => {
  const upload = (assetId) =>
    realFetch(`${BASE}${inProject(`/assets/${assetId}/faces`)}?name=wajah.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  const [vinka, key, yusuf, item] = [await character('Vinka'), await character('Key'), await character('Yusuf'), await character('Item')];
  await upload(vinka.id);
  await upload(vinka.id);
  await upload(yusuf.id);
  // 4 gambar utama + 3 detail wajah = 7 gambar, batas image_gen 5: satu tempat wajah, untuk yang disebut pertama (Vinka).
  // Pola tata letak lembar (kontrak-aset.md 10.10) tidak menggeser detail wajah, jadi di sini tidak ikut.
  const [first, second, third] = await newScene([
    ['Baca', `@{${vinka.id}} membaca hologram @{${key.id}}.`],
    ['Masuk', `@{${vinka.id}} memasukkan kunci, @{${yusuf.id}} menunggu.`],
    ['Reset', `@{${yusuf.id}} mereset @{${item.id}}.`],
  ]);
  await patchPanel(first, { model: 'codex' });
  // Gambar biasa dulu: lembar sesudahnya tidak boleh mengganti gambar aktif.
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [first] })).status, 200);
  const normal = await waitForPanel(first, (panel) => !panel.job && panel.images.length === 1, 'gambar Codex biasa');
  assert.equal(normal.images[0].storyboard, undefined);

  await patchPanel(first, { storyboardSheet: true });
  const planned = await preview(first);
  assert.equal(planned.engine, 'codex');
  assert.deepEqual(planned.problems, []);
  assert.deepEqual(planned.storyboard, { panelIds: [first, second, third], frames: 3, columns: 1, rows: 3, skipped: [] });
  assert.deepEqual(planned.references.map((ref) => ref.name), ['Vinka', 'Key', 'Yusuf', 'Item']);
  assert.equal(planned.inputs.length, 5);
  assert.equal(planned.referenceMax, 5);
  assert.equal(planned.droppedFaces, 2);
  assert.deepEqual(planned.references.map((ref) => ref.faceNodeIds.length), [1, 0, 0, 0]);
  assert.ok(planned.inputs.every((input) => !input.layout), 'tempat penuh: pola tidak ikut');
  // Detail wajah tidak dicatat dobel (dialog menghitungnya dari droppedFaces); yang dicatat hanya pola yang tidak ikut.
  assert.deepEqual(planned.notes, ['Pola grid 16:9 tidak ikut karena 5 lampiran terpakai untuk acuan aset; potongan tetap diambil 16:9 dari tengah sel.']);
  // Sejak 28 Nov 2026 grid dan kanvas Codex dipilih bersama (sheetLayout): 3 frame 16:9 menjadi 1 kolom x 3 baris di
  // 1024 x 1536, sel 1024 x 512. Dulu 3 x 1 di 1536 x 1024, sel tegak 512 x 1024.
  assert.equal(planned.parameters.aspectRatio, '2:3');
  // Kasus Ay 27 Nov 2026: tiap lampiran diberi nama dan peran di prompt gambar, jadi nama polos di frame 2 dan 3
  // ("Vinka", "Yusuf") terikat ke gambarnya.
  const [refKey, grid] = planned.composedPrompt.split('\n\n');
  assert.deepEqual(refKey.split('\n').slice(0, 6), [
    'Reference images, in attachment order:',
    '1. <<@image1>> is Vinka: main character reference.',
    '2. <<@image2>> is a face close-up of Vinka, the same person as <<@image1>>.',
    '3. <<@image3>> is Key: main character reference.',
    '4. <<@image4>> is Yusuf: main character reference.',
    '5. <<@image5>> is Item: main character reference.',
  ]);
  assert.deepEqual(planned.inputs.map((input) => input.text), refKey.split('\n').slice(1, 6).map((line) => line.slice(3)), 'daftar instruksi = daftar di prompt');
  const lines = grid.split('\n');
  assert.match(lines[0], /grid of 3 numbered frames, 1 columns by 3 rows/);
  assert.match(lines[0], /one landscape 16:9 picture; all frames are the same size/);
  assert.equal(lines[1], 'Frame 1 (Baca): <<@image1>> membaca hologram <<@image3>>.');
  assert.equal(lines[2], 'Frame 2 (Masuk): Vinka memasukkan kunci, <<@image4>> menunggu.');
  assert.match(planned.prompt, /^Create exactly one image with the image_gen tool: one storyboard sheet of a music video/);
  assert.match(planned.prompt, /Aspect ratio: 2:3 \(portrait\)/);
  assert.equal(referenceSummary(planned.references, assetInputCount(planned.inputs)), '5 gambar acuan dari 4 aset ikut dikirim: Vinka, Key, Yusuf, Item.');

  assert.equal((await api('POST', inProject('/generate'), { panelIds: [first] })).status, 200);
  const saved = await waitForPanel(first, (panel) => !panel.job && panel.images.length === 2, 'lembar Codex');
  const sheet = saved.images[1];
  assert.deepEqual(sheet.storyboard, { panelIds: [first, second, third], frames: 3, columns: 1, rows: 3 });
  assert.equal(sheet.model, 'codex');
  assert.equal(sheet.parameters.aspectRatio, '2:3');
  assert.equal(sheet.prompt, planned.composedPrompt);
  assert.deepEqual(sheet.assetIds, [vinka.id, key.id, yusuf.id, item.id]);
  assert.equal(sheet.cost.quota, 'codex');
  assert.equal(saved.activeImageId, normal.activeImageId, 'lembar hanya acuan, frame klip tetap');
  const call = fs.readFileSync(codexLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).at(-1);
  assert.equal(call.images.length, 5);
  assert.ok(call.stdin.includes('one storyboard sheet of a music video'));
  assert.ok(call.stdin.includes(planned.composedPrompt));
  assert.match(call.stdin, /Pass the image prompt below to image_gen in full, including the reference list at its top\./);
  // Panel frame lain mendapat salinan lembar Codex; panel pertama tetap memegang gambar aktif lamanya.
  for (const id of [second, third]) {
    const other = await waitForPanel(id, (panel) => panel.images.length === 1, 'salinan lembar Codex');
    assert.deepEqual(other.images[0].copyOf, { panelId: first, imageId: sheet.id });
    assert.equal(other.images[0].cost.quota, 'codex');
    assert.equal(other.activeImageId, other.images[0].id);
  }
});

test('lembar ditahan: kurang dari 2 frame dan acuan melebihi batas model', async () => {
  const [lonely] = await newScene([['Sendiri', 'Satu-satunya panel berisi.'], ['Kosong', '']]);
  await patchPanel(lonely, { storyboardSheet: true });
  const single = await preview(lonely);
  assert.match(single.problems.join(' '), /butuh paling sedikit 2 panel berisi Prompt visual di scene ini, sekarang 1/);
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [lonely] })).status, 400);

  // Codex memakai aturan frame yang sama, tanpa penahanan "hanya Topview".
  await patchPanel(lonely, { model: 'codex' });
  const codex = await preview(lonely);
  assert.equal(codex.engine, 'codex');
  assert.ok(codex.problems.includes(single.problems[0]), JSON.stringify(codex.problems));
  assert.ok(!codex.problems.some((problem) => /Lembar storyboard baru bisa dibuat dengan model Topview/.test(problem)), JSON.stringify(codex.problems));

  // 11 Karakter di tiga frame, batas Seedream 5.5 yang diketahui 10 (reference-limits.mjs).
  const cast = [];
  for (let i = 0; i < 11; i += 1) cast.push(await character(`C${i}`));
  const [crowded] = await newScene([
    ['Ramai 1', cast.slice(0, 4).map((asset) => `@{${asset.id}}`).join(' ')],
    ['Ramai 2', cast.slice(4, 8).map((asset) => `@{${asset.id}}`).join(' ')],
    ['Ramai 3', cast.slice(8).map((asset) => `@{${asset.id}}`).join(' ')],
  ]);
  await patchPanel(crowded, { storyboardSheet: true, model: 'seedream-5.5' });
  const blocked = await preview(crowded);
  assert.match(blocked.problems.join(' '), /Lembar storyboard ini punya 11 acuan gambar dari panel-panel scene, Seedream 5\.5 menerima paling banyak 10/);
  const before = submits().length;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [crowded] })).status, 400);
  assert.equal(submits().length, before, 'tidak ada submit');
});

test('tanpa centang: rencana panel tidak membawa field storyboard (data lama tetap sama)', async () => {
  const [first] = scenePanels;
  await patchPanel(first, { storyboardSheet: false });
  const item = await preview(first);
  assert.equal('storyboard' in item, false);
  assert.ok(!item.prompt.includes('storyboard sheet'));
});
