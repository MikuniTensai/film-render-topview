// Varian lembar storyboard (docs/kontrak-sub-adegan.md bagian 13): jumlah varian 1 sampai 12, N job yang dikerjakan
// berurutan (arahan variasinya di test/varian-arahan.test.mjs), varian tidak dipotong dan tidak mengganti gambar aktif, "Pakai lembar ini", "Hapus varian
// lain", gagal sebagian, dan batal. Server sungguhan dan MCP Topview tiruan; bagian Codex memakai Codex tiruan
// (test/fake-codex.mjs) dan dilewati di mesin yang tidak bisa menjalankannya. Tanpa kredit, tanpa jatah Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { advance, collectJobs, emptyMemo } from '../public/js/antrean.js';
import * as versi from '../public/js/versi.js';
import { decodePng, encodePng } from '../server/png.mjs';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { noise, solid } from './fixtures/tandai-proyek.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const realFetch = globalThis.fetch;
const COUNT_ERROR = 'Jumlah varian harus bilangan bulat 1 sampai 12.';
const SUBS_ERROR = 'Varian hanya untuk lembar storyboard dari sub adegan: centang lembar storyboard di panel yang punya sub adegan.';

// server/store.mjs dimuat sesudah lingkungan tes siap (before): config.mjs membaca folder data dan port saat dimuat.
let store;
let fake;
let app;
let dataDir;
let codexLog;
let mv;
let sceneId;
let parent;
let subs;
let download;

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
const submits = () => fake.callsTo('submit_topview_canvas_generation_task');
const imagesDir = () => path.join(dataDir, 'projects', mv, 'images');
const trashDir = () => path.join(dataDir, 'projects', mv, 'trash');
const variantsOf = (panel, batchId) => panel.images.filter((image) => image.variantOf?.batchId === batchId);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForPanel(panelId, predicate, label) {
  const deadline = Date.now() + 20_000;
  let panel;
  while (Date.now() < deadline) {
    panel = await findPanel(panelId);
    if (predicate(panel)) return panel;
    await sleep(15);
  }
  throw new Error(`Menunggu "${label}" habis waktu. Keadaan terakhir: ${JSON.stringify({ job: panel?.job, variants: panel?.variants, images: panel?.images.length })}`);
}

async function waitFor(check, label) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await sleep(10);
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

/** Lembar 640 x 360 berisi 2 x 2 frame 288 x 162 (16:9) acak dengan gutter putih. */
function syntheticSheet(seed) {
  const sheet = solid(640, 360, [255, 255, 255]);
  for (let index = 0; index < 4; index += 1) {
    const frame = noise(288, 162, 3, seed + index);
    for (let at = 0; at < frame.data.length; at += 1) if (frame.data[at] > 230) frame.data[at] = 230;
    const x = 16 + (index % 2) * 320;
    const y = 9 + Math.floor(index / 2) * 180;
    for (let row = 0; row < 162; row += 1) frame.data.copy(sheet.data, ((y + row) * 640 + x) * 3, row * 288 * 3, (row + 1) * 288 * 3);
  }
  return encodePng(sheet);
}

async function newParent(title, count = 4) {
  const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title, prompt: `Adegan ${title}.` });
  const items = Array.from({ length: count }, (_, index) => ({ title: `${title} ${index + 1}`, prompt: `Shot ${title} ${index + 1}.` }));
  const ids = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: panelId })).data.panelIds;
  return { panelId, subs: ids };
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-varian-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  codexLog = path.join(dataDir, 'codex-panggilan.jsonl');
  download = syntheticSheet(100);
  fs.writeFileSync(path.join(dataDir, 'lembar-codex.png'), syntheticSheet(900));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  // Panel Codex memakai Codex tiruan, tidak pernah Codex di PATH.
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.CODEX_HOME = dataDir;
  process.env.FAKE_CODEX_LOG = codexLog;
  process.env.FAKE_CODEX_MODE = 'success';
  process.env.FAKE_CODEX_RESULT = path.join(dataDir, 'lembar-codex.png');
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(download, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  store = await import('../server/store.mjs');
  mv = (await api('POST', '/api/projects', { title: 'Varian' })).data.projectId;
  await api('POST', inProject('/canvases'), { name: 'Varian' });
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji.', aspectRatio: '16:9' });
  sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  ({ panelId: parent, subs } = await newParent('Induk'));
});

after(async () => {
  globalThis.fetch = realFetch;
  delete process.env.FAKE_CODEX_RESULT;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Jumlah varian ----------

test('jumlah varian: bilangan bulat 1 sampai 12; rute dan store menolak selain itu tanpa mengantrekan apa pun', async () => {
  const before = submits().length;
  for (const value of [0, 13, -1, 1.5, '3', null, true, 100]) {
    for (const route of ['/generate/preview', '/generate']) {
      const res = await api('POST', inProject(route), { panelIds: [parent], variants: value });
      assert.deepEqual([res.status, res.data.error], [400, COUNT_ERROR], `${route} variants ${JSON.stringify(value)}`);
    }
  }
  assert.throws(() => store.checkVariantCount(13), { message: COUNT_ERROR });
  assert.throws(() => store.checkVariantCount(0), { message: COUNT_ERROR });
  assert.equal(store.checkVariantCount(undefined), 1);
  assert.deepEqual([1, 6, 12].map((value) => store.checkVariantCount(value)), [1, 6, 12]);
  assert.equal(store.VARIANTS_MAX, 12);
  assert.equal(versi.VARIANTS_MAX, store.VARIANTS_MAX, 'salinan klien');
  for (const total of [13, 0, 1, 2.5]) assert.throws(() => store.startVariants(parent, { status: 'queued' }, total), `startVariants ${total}`);
  const untouched = await findPanel(parent);
  assert.equal(untouched.job, null);
  assert.equal('variants' in untouched, false);
  assert.equal(submits().length, before);

  // Lebih dari 1 hanya untuk satu lembar dari sub adegan.
  const two = await api('POST', inProject('/generate'), { panelIds: [parent, subs[0]], variants: 2 });
  assert.deepEqual([two.status, two.data.error], [400, 'Varian hanya untuk satu lembar storyboard sekali kirim.']);
  const plain = await api('POST', inProject('/generate/preview'), { panelIds: [subs[0]], variants: 2 });
  assert.deepEqual([plain.status, plain.data.error], [400, SUBS_ERROR], 'panel biasa');
  // Lembar lama (frame dari panel sejajar, tanpa sub) juga ditolak.
  const lone = await api('POST', '/api/projects', { title: 'Lembar lama' });
  const other = lone.data.projectId;
  const otherScene = (await api('POST', `/api/projects/${other}/scenes`)).data.sceneId;
  const flat = [];
  for (const title of ['Satu', 'Dua']) {
    const id = (await api('POST', `/api/projects/${other}/scenes/${otherScene}/panels`)).data.panelId;
    await api('PATCH', `/api/projects/${other}/panels/${id}`, { title, prompt: `Shot ${title}.` });
    flat.push(id);
  }
  await api('PATCH', `/api/projects/${other}/panels/${flat[0]}`, { storyboardSheet: true });
  const old = await api('POST', `/api/projects/${other}/generate/preview`, { panelIds: [flat[0]], variants: 2 });
  assert.deepEqual([old.status, old.data.error], [400, SUBS_ERROR], 'lembar tanpa sub adegan');
});

test('pratinjau tiap angka 1 sampai 12: rencana satu lembar, total = jumlah varian x biaya satu gambar', async (t) => {
  for (let count = 1; count <= 12; count += 1) {
    const { status, data } = await api('POST', inProject('/generate/preview'), { panelIds: [parent], variants: count });
    assert.equal(status, 200, `variants ${count}: ${JSON.stringify(data)}`);
    const [item] = data.items;
    assert.deepEqual(item.problems, []);
    assert.equal(data.items.length, 1);
    assert.equal(item.variants, count > 1 ? count : undefined);
    assert.ok(Math.abs(data.total - item.estimate * count) < 1e-9, `total ${data.total} untuk ${count} x ${item.estimate}`);
    if (count === 12) t.diagnostic(`12 varian Topview tiruan: ${count} x ${item.estimate} = ${data.total} kredit`);
  }
  const none = (await api('POST', inProject('/generate/preview'), { panelIds: [parent] })).data;
  assert.equal('variants' in none.items[0], false, 'tanpa isian sama dengan 1');
});

test('kalimat perkiraan di dialog: Codex satu per satu dengan waktu dari log, Topview N x biaya', (t) => {
  assert.deepEqual(versi.CODEX_SHEET_SECONDS, { min: 108, max: 135 });
  assert.equal(versi.codexVariantTime(1), '1,8 sampai 2,3 menit');
  assert.equal(versi.codexVariantTime(4), '7,2 sampai 9 menit');
  assert.equal(versi.codexVariantTime(12), '21,6 sampai 27 menit');
  const codex = versi.variantEstimateText('codex', 12);
  assert.match(codex, /^12 varian berarti 12 job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses\./);
  assert.match(codex, /108 sampai 135 detik per job\) butuh kira-kira 21,6 sampai 27 menit, dan memakai jatah Codex 12 kali\./);
  const topview = versi.variantEstimateText('topview', 3, '0,2', '0,6');
  assert.match(topview, /^3 varian berarti 3 pesanan Topview, dikirim satu per satu\. Perkiraan 3 x 0,2 = 0,6 kredit\. Lama per gambar di Topview belum pernah diukur di aplikasi ini\./);
  for (const text of [codex, topview]) assert.match(text, /Varian tidak dipotong ke sub adegan dan tidak mengganti gambar aktif sampai kamu menekan "Pakai lembar ini"\.$/);
  assert.equal(versi.variantEstimateText('codex', 1), 'Satu lembar, seperti biasa: langsung dipotong ke sub adegan.');
  t.diagnostic(`perkiraan 12 varian Codex: ${codex}`);
  t.diagnostic(`perkiraan 3 varian Topview: ${topview}`);
});

// ---------- Satu varian: perilaku lama ----------

let firstSheet;

test('1 varian (dan tanpa isian): lembar langsung dipotong ke sub dan jadi gambar aktif, tanpa tanda varian', async () => {
  const sent = await api('POST', inProject('/generate'), { panelIds: [parent] });
  assert.deepEqual([sent.status, sent.data], [200, { queued: 1 }]);
  let panel = await waitForPanel(parent, (item) => !item.job && item.images.length === 1, 'lembar pertama');
  [firstSheet] = panel.images;
  assert.equal(panel.activeImageId, firstSheet.id);
  assert.equal('variantOf' in firstSheet, false);
  assert.equal('variants' in panel, false);
  for (const id of subs) {
    const sub = await waitForPanel(id, (item) => item.images.some((image) => image.cropOf?.imageId === firstSheet.id), 'potongan lembar pertama');
    assert.equal(sub.activeImageId, sub.images.find((image) => image.cropOf).id);
  }
  download = syntheticSheet(200);
  const one = await api('POST', inProject('/generate'), { panelIds: [parent], variants: 1 });
  assert.deepEqual([one.status, one.data], [200, { queued: 1 }]);
  panel = await waitForPanel(parent, (item) => !item.job && item.images.length === 2, 'lembar kedua');
  const second = panel.images[1];
  assert.equal(panel.activeImageId, second.id, 'lembar dari sub menggantikan gambar aktif yang juga lembar');
  assert.equal('variantOf' in second, false);
  for (const id of subs) {
    const sub = await waitForPanel(id, (item) => item.images.some((image) => image.cropOf?.imageId === second.id), 'potongan lembar kedua');
    assert.equal(sub.activeImageId, sub.images.find((image) => image.cropOf?.imageId === second.id).id);
  }
});

// ---------- Tiga varian ----------

let batch;
let activeBefore;

test('3 varian: tiga pesanan satu per satu, tersimpan sebagai versi bertanda, tidak dipotong, gambar aktif tetap', async (t) => {
  const start = await findPanel(parent);
  activeBefore = start.activeImageId;
  const subImages = new Map();
  for (const id of subs) subImages.set(id, (await findPanel(id)).images.map((image) => image.id));
  const callsBefore = fake.state.calls.length;
  const submitsBefore = submits().length;
  const plan = (await api('POST', inProject('/generate/preview'), { panelIds: [parent], variants: 3 })).data.items[0];
  download = syntheticSheet(300);
  const sent = await api('POST', inProject('/generate'), { panelIds: [parent], variants: 3 });
  assert.deepEqual([sent.status, sent.data], [200, { queued: 1, variants: 3 }]);

  const panel = await waitForPanel(parent, (item) => !item.job && item.images.length === 5, 'tiga varian');
  const made = panel.images.slice(2);
  ({ batchId: batch } = made[0].variantOf);
  assert.match(batch, /^vb_[0-9a-f]{12}$/);
  assert.deepEqual(made.map((image) => image.variantOf), [1, 2, 3].map((index) => ({ batchId: batch, index, total: 3, directed: true })));
  for (const image of made) {
    assert.deepEqual(image.storyboard, { panelIds: subs, frames: 4, columns: 2, rows: 2, subs: true });
    assert.equal('cinemaBars' in image, false, 'lembar varian disimpan apa adanya');
    assert.ok(fs.readFileSync(path.join(imagesDir(), image.file)).equals(download));
    assert.equal(image.prompt, store.variantPrompt(plan.prompt, image.variantOf.index));
  }
  assert.deepEqual(panel.variants, { batchId: batch, total: 3, done: [1, 2, 3], failed: [] });
  assert.equal(panel.activeImageId, activeBefore, 'gambar aktif induk tidak diganti varian');
  for (const id of subs) {
    const sub = await findPanel(id);
    assert.deepEqual(sub.images.map((image) => image.id), subImages.get(id), 'varian tidak dipotong ke sub');
  }

  // N job satu per satu, varian 2 dan 3 berarahan variasi: tiap pesanan baru dikirim sesudah hasil sebelumnya diunduh.
  const prompts = submits().slice(submitsBefore).map((call) => call.args.prompt);
  assert.deepEqual(prompts, [1, 2, 3].map((index) => store.variantPrompt(plan.prompt, index)));
  const order = fake.state.calls.slice(callsBefore).map((call) => call.name).filter((name) => name === 'submit_topview_canvas_generation_task' || name === 'download_topview_canvas_nodes');
  assert.deepEqual(order, ['submit', 'download', 'submit', 'download', 'submit', 'download'].map((name) => (name === 'submit' ? 'submit_topview_canvas_generation_task' : 'download_topview_canvas_nodes')));

  // Layar: satu kelompok, tiga ubin selesai, belum ada yang dipilih.
  const [group] = versi.variantGroups(panel);
  assert.deepEqual(group.tiles.map((tile) => [tile.index, tile.status, tile.image.id]), made.map((image, index) => [index + 1, 'done', image.id]));
  assert.deepEqual([group.total, group.running, group.cancelled, group.chosen], [3, false, false, null]);
  assert.equal(versi.variantSummary(group), '3 varian: 3 selesai');
  t.diagnostic(`rekaman panel.variants: ${JSON.stringify(panel.variants)}`);
  t.diagnostic(`rekaman image.variantOf: ${JSON.stringify(made[1].variantOf)}`);
});

// ---------- Pakai lembar ini ----------

test('"Pakai lembar ini": varian jadi gambar aktif induk dan dipotong ke sub; potongan aktif kecuali di sub bergambar sendiri atau hasil Tandai', async () => {
  const [, , v1, v2, v3] = (await findPanel(parent)).images;
  // Sub 1: gambar aktifnya potongan (dari lembar kedua). Sub 2: gambar buatannya sendiri. Sub 3: hasil Tandai. Sub 4: tanpa gambar.
  download = encodePng(noise(320, 180, 3, 77));
  await api('POST', inProject('/generate'), { panelIds: [subs[1]] });
  const own = (await waitForPanel(subs[1], (item) => !item.job && item.images.some((image) => !image.cropOf), 'gambar sendiri sub 2')).images.at(-1);
  fs.writeFileSync(path.join(imagesDir(), 'img_7a0da17a0da1.png'), encodePng(noise(320, 180, 3, 78)));
  store.addPanelImage(subs[2], { id: 'img_7a0da17a0da1', file: 'img_7a0da17a0da1.png', model: 'codex', modelName: 'Codex', taskType: 'mark', parameters: {}, prompt: '', assetIds: [], outfitIds: {}, createdAt: new Date().toISOString(), cost: null, mark: { fromImageId: 'x', decision: 'used', decidedAt: null, marks: [] } });
  for (const image of (await findPanel(subs[3])).images) await api('DELETE', inProject(`/panels/${subs[3]}/images/${image.id}`));
  assert.equal((await findPanel(subs[3])).activeImageId, null);
  download = syntheticSheet(300);

  const notVariant = await api('POST', inProject(`/panels/${parent}/images/${firstSheet.id}/use`));
  assert.deepEqual([notVariant.status, notVariant.data.error], [400, 'Gambar ini bukan varian lembar storyboard.']);
  assert.equal((await api('POST', inProject(`/panels/${parent}/images/img_000000000000/use`))).status, 404);

  const used = await api('POST', inProject(`/panels/${parent}/images/${v2.id}/use`));
  assert.equal(used.status, 200, JSON.stringify(used.data));
  assert.deepEqual(used.data, { panelIds: [subs[0], subs[3]], problem: null });
  let panel = await findPanel(parent);
  assert.equal(panel.activeImageId, v2.id, 'varian terpilih jadi gambar aktif induk');
  const usedAt = panel.images.find((image) => image.id === v2.id).variantOf.usedAt;
  assert.ok(!Number.isNaN(Date.parse(usedAt)));
  const cropOf = async (id, sheetId) => (await findPanel(id)).images.find((image) => image.cropOf?.imageId === sheetId);
  for (const [index, id] of subs.entries()) {
    const crop = await cropOf(id, v2.id);
    assert.ok(crop, `sub ${index + 1} mendapat potongan varian 2`);
    assert.deepEqual([crop.cropOf.frame, crop.cropOf.sheetAt], [index + 1, usedAt], 'waktu lembar potongan = waktu varian dipilih');
    assert.equal('variantOf' in crop, false, 'potongan bukan varian');
    assert.equal('storyboard' in crop, false);
    assert.deepEqual(crop.cinemaBars, { ratio: '2.39:1', top: 20, bottom: 21 }, 'potongan varian mendapat bar sinema seperti potongan lain');
    const picture = decodePng(fs.readFileSync(path.join(imagesDir(), crop.file)));
    assert.deepEqual([picture.width, picture.height], [288, 162]);
  }
  assert.equal((await findPanel(subs[0])).activeImageId, (await cropOf(subs[0], v2.id)).id, 'sub berpotongan: diganti');
  assert.equal((await findPanel(subs[1])).activeImageId, own.id, 'sub bergambar sendiri: tetap');
  assert.equal((await findPanel(subs[2])).activeImageId, 'img_7a0da17a0da1', 'sub berhasil Tandai: tetap');
  assert.equal((await findPanel(subs[3])).activeImageId, (await cropOf(subs[3], v2.id)).id, 'sub tanpa gambar: diisi');

  // "Perbarui lembar dari gambar sub" memakai potongan varian terpilih untuk sub yang gambar aktifnya potongan.
  const composed = (await api('POST', inProject(`/panels/${parent}/sub-sheets`))).data;
  panel = await findPanel(parent);
  const composedSheet = panel.images.find((image) => image.id === composed.imageId);
  assert.equal(composedSheet.composedOf[0].imageId, (await cropOf(subs[0], v2.id)).id);
  assert.equal(composedSheet.composedOf[1].imageId, own.id);

  // Ganti pilihan ke varian 3, lalu kembali ke varian 2: potongan yang sudah ada dipakai lagi, tidak dipotong ulang.
  const third = await api('POST', inProject(`/panels/${parent}/images/${v3.id}/use`));
  assert.deepEqual(third.data, { panelIds: [subs[0], subs[3]], problem: null });
  assert.equal((await findPanel(parent)).activeImageId, v3.id);
  assert.equal((await findPanel(subs[0])).activeImageId, (await cropOf(subs[0], v3.id)).id);
  const countBefore = (await findPanel(subs[0])).images.length;
  await sleep(5);
  const back = await api('POST', inProject(`/panels/${parent}/images/${v2.id}/use`));
  assert.deepEqual(back.data, { panelIds: [subs[0], subs[3]], problem: null });
  const sub1 = await findPanel(subs[0]);
  assert.equal(sub1.images.length, countBefore, 'tidak ada potongan baru');
  const crop2 = sub1.images.find((image) => image.cropOf?.imageId === v2.id);
  assert.equal(sub1.activeImageId, crop2.id);
  panel = await findPanel(parent);
  const [group] = versi.variantGroups(panel);
  assert.equal(group.chosen.id, v2.id, 'yang terakhir dipakai adalah pilihan kelompok');
  const usedAgain = panel.images.find((image) => image.id === v2.id).variantOf.usedAt;
  assert.ok(usedAgain > usedAt && usedAgain > panel.images.find((image) => image.id === v3.id).variantOf.usedAt);
  assert.equal(crop2.cropOf.sheetAt, usedAgain);
  assert.equal(panel.activeImageId, v2.id);
  assert.equal('usedAt' in v1.variantOf, false);
});

// ---------- Hapus varian lain ----------

test('"Hapus varian lain": varian tak terpilih pindah ke trash, potongannya di sub tetap, yang dipakai tetap ada', async () => {
  let panel = await findPanel(parent);
  const [v1, v2, v3] = variantsOf(panel, batch);
  const [group] = versi.variantGroups(panel);
  assert.equal(
    versi.deleteOthersBody(group, 2),
    '2 varian lain di kelompok ini dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual. Varian 2 yang sedang dipakai tetap ada. Potongan varian yang dihapus di sub adegan tidak ikut terhapus.',
  );
  const notVariant = await api('DELETE', inProject(`/panels/${parent}/images/${firstSheet.id}/other-variants`));
  assert.deepEqual([notVariant.status, notVariant.data.error], [400, 'Gambar ini bukan varian lembar storyboard.']);
  const cropOfThird = (await findPanel(subs[0])).images.find((image) => image.cropOf?.imageId === v3.id);
  assert.ok(cropOfThird);

  const gone = await api('DELETE', inProject(`/panels/${parent}/images/${v2.id}/other-variants`));
  assert.deepEqual([gone.status, gone.data], [200, { deleted: 2 }]);
  panel = await findPanel(parent);
  assert.deepEqual(variantsOf(panel, batch).map((image) => image.id), [v2.id]);
  assert.ok(panel.images.some((image) => image.id === firstSheet.id), 'lembar bukan varian tidak disentuh');
  assert.equal(panel.activeImageId, v2.id);
  for (const image of [v1, v3]) {
    assert.ok(!fs.existsSync(path.join(imagesDir(), image.file)));
    assert.ok(fs.existsSync(path.join(trashDir(), image.file)), `${image.file} ada di trash`);
  }
  assert.ok(fs.existsSync(path.join(imagesDir(), v2.file)));
  assert.ok((await findPanel(subs[0])).images.some((image) => image.id === cropOfThird.id), 'potongan varian yang dihapus tetap ada di sub');
  assert.ok(fs.existsSync(path.join(imagesDir(), cropOfThird.file)));
  assert.deepEqual((await api('DELETE', inProject(`/panels/${parent}/images/${v2.id}/other-variants`))).data, { deleted: 0 }, 'tidak ada lagi yang dihapus');
  // Kelompok yang sebagian gambarnya sudah dihapus: ubin yang hilang tidak ditampilkan.
  assert.deepEqual(versi.variantGroups(panel)[0].tiles.map((tile) => [tile.index, tile.status]), [[2, 'done']]);

  // Hapus versi biasa (tombol di sebelah Tandai) atas lembar bersub: berkasnya ke trash, potongannya di sub tetap.
  const cropOfFirst = (await findPanel(subs[0])).images.find((image) => image.cropOf?.imageId === firstSheet.id);
  assert.ok(cropOfFirst);
  assert.equal((await api('DELETE', inProject(`/panels/${parent}/images/${firstSheet.id}`))).status, 200);
  assert.ok(fs.existsSync(path.join(trashDir(), firstSheet.file)));
  assert.ok((await findPanel(subs[0])).images.some((image) => image.id === cropOfFirst.id), 'potongan lembar yang dihapus tetap ada di sub');
  assert.equal((await findPanel(parent)).activeImageId, v2.id, 'gambar aktif tidak berubah karena yang dihapus bukan gambar aktif');
});

// ---------- Gagal sebagian dan batal ----------

test('gagal sebagian: varian yang gagal di Topview dicatat, sisanya tetap jalan, yang selesai tetap bisa dipakai', async (t) => {
  fake.state.pollsUntilDone = 6;
  const start = await findPanel(parent);
  const submitsBefore = submits().length;
  const sent = await api('POST', inProject('/generate'), { panelIds: [parent], variants: 3 });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  // Selagi varian pertama dibuat: kelompok tercatat, ubin berikutnya menunggu, dan Hapus varian lain belum boleh.
  const running = await waitForPanel(parent, (item) => item.job?.variant?.index === 1 && item.job.status === 'running', 'varian 1 berjalan');
  const live = versi.variantGroups(running)[0];
  assert.deepEqual(live.tiles.map((tile) => [tile.index, tile.status]), [[1, 'running'], [2, 'waiting'], [3, 'waiting']]);
  assert.equal(live.running, true);
  assert.equal(versi.variantSummary(live), '3 varian: 1 berjalan, 2 menunggu');
  // Pesanan kedua dibuat gagal di Topview tiruan begitu terkirim.
  await waitFor(() => submits().length === submitsBefore + 2, 'pesanan varian 2');
  [...fake.state.tasks.values()].at(-1).outcome = 'fail';
  const mid = await findPanel(parent);
  const firstDone = mid.images.find((image) => image.variantOf?.batchId === mid.variants.batchId);
  const busy = await api('DELETE', inProject(`/panels/${parent}/images/${firstDone.id}/other-variants`));
  assert.deepEqual([busy.status, busy.data.error], [400, 'Kelompok varian ini masih dibuat. Tunggu sampai selesai, atau batalkan sisanya dulu.']);

  const panel = await waitForPanel(parent, (item) => !item.job && item.images.length === start.images.length + 2, 'kelompok gagal sebagian selesai');
  fake.state.pollsUntilDone = 2;
  assert.deepEqual(panel.variants, { batchId: panel.variants.batchId, total: 3, done: [1, 3], failed: [{ index: 2, error: 'Konten ditolak oleh model' }] });
  assert.deepEqual(variantsOf(panel, panel.variants.batchId).map((image) => image.variantOf.index), [1, 3]);
  assert.equal(submits().length, submitsBefore + 3, 'varian ketiga tetap dikirim sesudah yang kedua gagal');
  assert.equal(panel.job, null, 'varian yang gagal tidak meninggalkan job gagal di panel');
  const group = versi.variantGroups(panel)[0];
  assert.deepEqual(group.tiles.map((tile) => [tile.index, tile.status, tile.error ?? null]), [[1, 'done', null], [2, 'failed', 'Konten ditolak oleh model'], [3, 'done', null]]);
  assert.equal(versi.variantSummary(group), '3 varian: 2 selesai, 1 gagal');
  assert.equal(versi.variantGroups(panel).length, 2, 'kelompok lama (tinggal satu varian) tetap tampil di bawahnya');
  // Yang selesai tetap bisa dipilih walau ada yang gagal.
  const used = await api('POST', inProject(`/panels/${parent}/images/${group.tiles[2].image.id}/use`));
  assert.equal(used.status, 200);
  assert.equal(used.data.problem, null);
  assert.equal((await findPanel(parent)).activeImageId, group.tiles[2].image.id);
  t.diagnostic(`panel.variants sesudah gagal sebagian: ${JSON.stringify(panel.variants)}`);

  // Antrean: baris varian yang gagal lalu dilewati berakhir "Gagal", bukan "Dibatalkan".
  const proj = (job, variants, images) => ({ id: 'pr_x', scenes: [{ id: 's', panels: [{ id: 'p', title: 'Induk', images, job, variants }] }], assets: [] });
  const job2 = { status: 'running', queuedAt: '2026-11-28T10:00:02.000Z', startedAt: '2026-11-28T10:00:03.000Z', storyboard: {}, variant: { batchId: 'vb_1', index: 2, total: 3 } };
  let step = advance(emptyMemo('pr_x'), collectJobs({ project: proj(job2, { batchId: 'vb_1', total: 3, done: [1], failed: [] }, [{}]) }), '2026-11-28T10:00:04.000Z');
  // Sisa varian yang belum masuk antrean ikut disebut (kontrak-antrean.md bagian 5).
  assert.equal(step.memo.known.values().next().value.detail, 'Varian 2 dari 3, 1 menunggu giliran · Induk');
  const job3 = { ...job2, status: 'queued', queuedAt: '2026-11-28T10:00:09.000Z', startedAt: undefined, variant: { batchId: 'vb_1', index: 3, total: 3 } };
  step = advance(step.memo, collectJobs({ project: proj(job3, { batchId: 'vb_1', total: 3, done: [1], failed: [{ index: 2, error: 'Konten ditolak oleh model' }] }, [{}]) }), '2026-11-28T10:00:10.000Z');
  assert.deepEqual(step.fresh.map((entry) => [entry.status, entry.error]), [['failed', 'Konten ditolak oleh model']]);
});

test('batal: varian yang belum berjalan tidak dikirim; yang sudah terkirim ke Topview tetap selesai', async () => {
  fake.state.pollsUntilDone = 8;
  const start = await findPanel(parent);
  const submitsBefore = submits().length;
  await api('POST', inProject('/generate'), { panelIds: [parent], variants: 4 });
  await waitForPanel(parent, (item) => item.job?.variant?.index === 2 && item.job.status === 'running', 'varian 2 berjalan');
  const cancel = await api('POST', inProject(`/panels/${parent}/cancel`));
  assert.equal(cancel.status, 200, 'batal diterima walau varian 2 sudah terkirim');
  const stopping = await findPanel(parent);
  assert.equal(stopping.variants.cancelled, true);
  if (stopping.job) {
    assert.deepEqual(versi.variantGroups(stopping)[0].tiles.map((tile) => [tile.index, tile.status]), [[1, 'done'], [2, 'running'], [3, 'skipped'], [4, 'skipped']]);
  }
  const panel = await waitForPanel(parent, (item) => !item.job, 'varian 2 selesai');
  fake.state.pollsUntilDone = 2;
  assert.equal(panel.images.length, start.images.length + 2, 'varian 1 dan 2 tersimpan');
  assert.deepEqual([panel.variants.done, panel.variants.failed, panel.variants.cancelled], [[1, 2], [], true]);
  await sleep(150);
  assert.equal(submits().length, submitsBefore + 2, 'varian 3 dan 4 tidak pernah dikirim');
  const group = versi.variantGroups(panel)[0];
  assert.deepEqual(group.tiles.map((tile) => [tile.index, tile.status]), [[1, 'done'], [2, 'done'], [3, 'skipped'], [4, 'skipped']]);
  assert.equal(versi.variantSummary(group), '4 varian: 2 selesai, 2 tidak dijalankan');
  assert.deepEqual([group.running, group.cancelled], [false, true]);
  // Kelompok yang dibatalkan tidak menghalangi memilih atau membuang varian.
  const [keep] = variantsOf(panel, panel.variants.batchId);
  assert.equal((await api('POST', inProject(`/panels/${parent}/images/${keep.id}/use`))).status, 200);
  assert.deepEqual((await api('DELETE', inProject(`/panels/${parent}/images/${keep.id}/other-variants`))).data, { deleted: 1 });
});

test('urutan kelompok di store: selesai, gagal, lalu batal saat antre; job biasa yang sudah terkirim tetap tidak bisa dibatalkan', async () => {
  const { panelId } = await newParent('Urutan', 2);
  const queued = { status: 'queued', queuedAt: new Date().toISOString(), model: 'gpt-image-2', modelName: 'GPT Image 2', prompt: 'p', parameters: {}, inputs: [], storyboard: { frames: 2 } };
  const first = store.startVariants(panelId, queued, 3).job;
  assert.deepEqual(first.variant, { batchId: first.variant.batchId, index: 1, total: 3, directed: true });
  // Varian 1 selesai (isian jalannya job tidak ikut ke varian berikutnya), varian 2 antre.
  const second = store.nextVariant(panelId, { ...first, status: 'downloading', startedAt: 'x', commandId: 'c', nodeId: 'n', taskId: 't' });
  assert.deepEqual(second.variant.index, 2);
  assert.equal(second.status, 'queued');
  for (const key of ['startedAt', 'commandId', 'nodeId', 'taskId', 'stage', 'error', 'errorCode']) assert.equal(key in second, false, key);
  assert.deepEqual([second.prompt, second.model, second.storyboard], [store.variantPrompt(queued.prompt, 2), queued.model, queued.storyboard]);
  // Varian 2 gagal dengan galat yang tidak menghentikan kelompok: dicatat, varian 3 antre.
  const third = store.nextVariant(panelId, second, 'Konten ditolak');
  assert.equal(third.variant.index, 3);
  let panel = await findPanel(panelId);
  assert.deepEqual(panel.variants, { batchId: first.variant.batchId, total: 3, done: [1], failed: [{ index: 2, error: 'Konten ditolak' }] });
  assert.equal(panel.job.variant.index, 3);
  // Batal saat varian 3 masih antre: job dibuang, kelompok ditandai batal.
  assert.equal((await api('POST', inProject(`/panels/${panelId}/cancel`))).status, 200);
  panel = await findPanel(panelId);
  assert.equal(panel.job, null);
  assert.equal(panel.variants.cancelled, true);
  assert.deepEqual(versi.variantGroups(panel)[0].tiles.map((tile) => [tile.index, tile.status]), [[2, 'failed'], [3, 'skipped']], 'varian 1 tercatat selesai tapi gambarnya tidak ada, jadi tidak ditampilkan');
  // Kelompok yang sudah dibatalkan tidak dilanjutkan, dan varian terakhir mengosongkan job.
  assert.equal(store.nextVariant(panelId, third), null);
  // Kelompok lain yang tertinggal di job lama tidak mengacaukan kelompok sekarang.
  const other = store.startVariants(panelId, queued, 2).job;
  assert.equal(store.nextVariant(panelId, third), null, 'job dari kelompok lama diabaikan');
  assert.deepEqual((await findPanel(panelId)).job.variant, other.variant, 'job kelompok sekarang tidak disentuh');
  assert.deepEqual((await findPanel(panelId)).variants.done, []);
  assert.equal(store.nextVariant(panelId, { ...other, variant: { ...other.variant, index: 2 } }), null, 'varian terakhir: kelompok habis');
  panel = await findPanel(panelId);
  assert.deepEqual([panel.job, panel.variants.done], [null, [2]]);

  // Job Topview biasa (bukan varian) yang sudah terkirim: aturan lama, tidak bisa dibatalkan.
  fake.state.pollsUntilDone = 8;
  download = encodePng(noise(320, 180, 3, 79));
  await api('POST', inProject('/generate'), { panelIds: [subs[1]] });
  await waitForPanel(subs[1], (item) => item.job?.status === 'running', 'gambar biasa berjalan');
  const refused = await api('POST', inProject(`/panels/${subs[1]}/cancel`));
  assert.deepEqual([refused.status, refused.data.error], [400, 'Hanya panel yang masih antre yang bisa dibatalkan. Yang sudah terkirim tetap diproses Topview.']);
  await waitForPanel(subs[1], (item) => !item.job, 'gambar biasa selesai');
  fake.state.pollsUntilDone = 2;
  download = syntheticSheet(300);
});

// ---------- Codex ----------

const codexRuns = spawnSync(FAKE_CODEX, ['login', 'status'], { encoding: 'utf8' }).status === 0;
const codexCalls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

test('Codex: N job berarahan variasi satu per satu; gagal sendiri dilewati, batas pemakaian dan batal menghentikan kelompok', async (t) => {
  if (!codexRuns) return t.skip('Codex tiruan (.mjs) tidak bisa dijalankan sebagai perintah di mesin ini; jalankan lewat preload atau di Linux.');
  const { panelId, subs: kids } = await newParent('Codex');
  await api('PATCH', inProject(`/panels/${panelId}`), { model: 'codex' });
  const plan = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 3 })).data;
  assert.deepEqual(plan.items[0].problems, []);
  assert.deepEqual([plan.items[0].engine, plan.items[0].variants, plan.total], ['codex', 3, 0]);

  // Varian 2 dibuat gagal tanpa gambar: mode Codex tiruan diganti begitu panggilan sebelumnya tercatat.
  const base = codexCalls().length;
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId], variants: 3 });
  assert.deepEqual([sent.status, sent.data], [200, { queued: 1, variants: 3 }]);
  await waitFor(() => codexCalls().length === base + 1, 'exec varian 1');
  process.env.FAKE_CODEX_MODE = 'no-image';
  await waitFor(() => codexCalls().length === base + 2, 'exec varian 2');
  process.env.FAKE_CODEX_MODE = 'success';
  let panel = await waitForPanel(panelId, (item) => !item.job && item.variants?.done.length === 2, 'kelompok Codex selesai');
  assert.equal(codexCalls().length, base + 3, 'tiga exec, satu per satu');
  assert.deepEqual(panel.variants.done, [1, 3]);
  assert.deepEqual(panel.variants.failed.map((item) => item.index), [2]);
  assert.match(panel.variants.failed[0].error, /^Codex selesai tanpa gambar/);
  assert.deepEqual(panel.images.map((image) => [image.model, image.variantOf.index, image.cost.quota]), [['codex', 1, 'codex'], ['codex', 3, 'codex']]);
  assert.equal(panel.activeImageId, null, 'varian tidak jadi gambar aktif walau panel belum punya gambar');
  for (const id of kids) assert.equal((await findPanel(id)).images.length, 0, 'varian Codex tidak dipotong ke sub');
  // Prompt gambar varian 1 apa adanya, varian 2 dan 3 diawali arahan variasinya (instruksi lain hanya beda folder job).
  const promptOf = (call) => call.stdin.slice(call.stdin.indexOf('Image prompt:\n') + 'Image prompt:\n'.length);
  const [a, b, c] = codexCalls().slice(base).map(promptOf);
  assert.ok(a.includes('Compose every frame for a 2.39:1 cinema crop'));
  assert.deepEqual([b, c], [store.variantPrompt(a, 2), store.variantPrompt(a, 3)]);

  // Batas pemakaian berlaku untuk semua varian: kelompok berhenti dengan job gagal, tanpa exec berikutnya.
  process.env.FAKE_CODEX_MODE = 'usage-limit';
  await api('POST', inProject('/generate'), { panelIds: [panelId], variants: 3 });
  panel = await waitForPanel(panelId, (item) => item.job?.status === 'failed', 'batas pemakaian');
  assert.deepEqual([panel.job.errorCode, panel.job.variant.index], ['usage-limit', 1]);
  await sleep(200);
  assert.equal(codexCalls().length, base + 4);
  assert.deepEqual(versi.variantGroups(panel)[0].tiles.map((tile) => [tile.index, tile.status]), [[1, 'failed'], [2, 'skipped'], [3, 'skipped']]);

  // Batal saat Codex berjalan: proses dihentikan, sisa varian tidak dijalankan.
  process.env.FAKE_CODEX_MODE = 'slow';
  process.env.FAKE_CODEX_DELAY_MS = '10000';
  await api('POST', inProject('/generate'), { panelIds: [panelId], variants: 3 });
  // Ditunggu sampai Codex tiruan mencatat panggilannya, supaya yang dibatalkan memang proses yang sudah berjalan.
  await waitFor(() => codexCalls().length === base + 5, 'exec lambat mulai');
  await waitForPanel(panelId, (item) => item.job?.status === 'running', 'Codex berjalan');
  assert.equal((await api('POST', inProject(`/panels/${panelId}/cancel`))).status, 200);
  panel = await findPanel(panelId);
  assert.equal(panel.job, null);
  assert.deepEqual([panel.variants.cancelled, panel.variants.done, panel.variants.failed], [true, [], []]);
  await sleep(200);
  assert.equal(codexCalls().length, base + 5, 'tidak ada exec sesudah batal');
  process.env.FAKE_CODEX_MODE = 'success';
  delete process.env.FAKE_CODEX_DELAY_MS;

  // "Pakai lembar ini" pada varian Codex: dipotong ke sub dari lembar 2 x 2 buatan Codex tiruan.
  const [keep] = panel.images;
  if (keep.storyboard.columns === 2 && keep.storyboard.rows === 2) {
    const used = await api('POST', inProject(`/panels/${panelId}/images/${keep.id}/use`));
    assert.deepEqual(used.data, { panelIds: kids, problem: null });
  }
});
