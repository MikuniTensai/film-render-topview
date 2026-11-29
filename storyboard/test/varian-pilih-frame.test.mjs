// Pilih frame per sub dari varian lembar storyboard (docs/kontrak-sub-adegan.md bagian 13.6): kotak frame untuk
// thumbnail tanpa memotong berkas, satu frame jadi gambar aktif satu sub, potongan yang ada dipakai lagi, sub hasil
// Tandai ikut diganti, lembar bukan PNG ditolak, dan "Perbarui lembar dari gambar sub" memakai pilihan itu. Server
// sungguhan dengan varian yang ditaruh langsung lewat store; tanpa Topview, Claude, atau Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as versi from '../public/js/versi.js';
import { decodePng, encodePng } from '../server/png.mjs';
import { cutRect } from '../server/sheet-crop.mjs';
import { freePort } from './free-port.mjs';
import { noise, solid } from './fixtures/tandai-proyek.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const BATCH = 'vb_0000000000aa';
// Lembar 640 x 360, 2 x 2 frame 288 x 162 (16:9) dengan gutter putih: kotak yang diharapkan dari sheetCells.
const BOXES = [
  { x: 16, y: 9, width: 288, height: 162 },
  { x: 336, y: 9, width: 288, height: 162 },
  { x: 16, y: 189, width: 288, height: 162 },
  { x: 336, y: 189, width: 288, height: 162 },
];

let app;
let store;
let dataDir;
let mv;
let sceneId;
let parent;
let subs;
let variants;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const findPanel = async (panelId) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
const imagesDir = () => path.join(dataDir, 'projects', mv, 'images');
const pick = (imageId, subId) => api('POST', inProject(`/panels/${parent}/images/${imageId}/frames/${subId}`));
const snapshot = async () => Promise.all(subs.map(async (id) => {
  const sub = await findPanel(id);
  return { active: sub.activeImageId, images: sub.images.map((image) => image.id) };
}));

function sheetPicture(seed) {
  const sheet = solid(640, 360, [255, 255, 255]);
  BOXES.forEach((box, index) => {
    const frame = noise(box.width, box.height, 3, seed + index);
    for (let at = 0; at < frame.data.length; at += 1) if (frame.data[at] > 230) frame.data[at] = 230;
    for (let row = 0; row < box.height; row += 1) frame.data.copy(sheet.data, ((box.y + row) * 640 + box.x) * 3, row * box.width * 3, (row + 1) * box.width * 3);
  });
  return sheet;
}

/** Satu varian lembar disimpan seperti hasil antrean generate: versi di induk, tidak aktif, tidak dipotong. */
function addVariant(index, total, { file, bytes }) {
  const id = `img_7a0000000${String(index).padStart(3, '0')}`;
  fs.writeFileSync(path.join(imagesDir(), file ?? `${id}.png`), bytes);
  store.addPanelImage(
    parent,
    {
      id,
      file: file ?? `${id}.png`,
      model: 'topview-uji',
      modelName: 'Uji',
      taskType: 'text2image',
      parameters: {},
      prompt: `Lembar varian ${index}.`,
      assetIds: [],
      outfitIds: {},
      createdAt: new Date().toISOString(),
      cost: null,
      storyboard: { panelIds: subs, frames: 4, columns: 2, rows: 2, subs: true },
      variantOf: { batchId: BATCH, index, total, directed: true },
    },
    { activate: false },
  );
  return id;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-pilih-frame-'));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  app = await import('../server/index.mjs');
  await app.ready;
  store = await import('../server/store.mjs');
  mv = (await api('POST', '/api/projects', { title: 'Pilih frame' })).data.projectId;
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji.', aspectRatio: '16:9' });
  sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  parent = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${parent}`), { title: 'Induk', prompt: 'Adegan induk.' });
  const items = [1, 2, 3, 4].map((n) => ({ title: `Sub ${n}`, prompt: `Shot ${n}.` }));
  subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: parent })).data.panelIds;
  fs.mkdirSync(imagesDir(), { recursive: true });
  variants = [100, 200, 300].map((seed, index) => addVariant(index + 1, 3, { bytes: encodePng(sheetPicture(seed)) }));
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('kotak frame: dihitung dari lembar varian tanpa membuat berkas potongan', async () => {
  const filesBefore = fs.readdirSync(imagesDir()).length;
  const before = await snapshot();
  const { status, data } = await api('GET', inProject(`/panels/${parent}/images/${variants[0]}/frames`));
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual(data, {
    width: 640,
    height: 360,
    approx: false,
    frames: subs.map((panelId, index) => ({ panelId, frame: index + 1, box: BOXES[index] })),
  });
  // Diminta lagi: jawaban sama (dari memori).
  assert.deepEqual((await api('GET', inProject(`/panels/${parent}/images/${variants[0]}/frames`))).data, data);
  assert.equal(fs.readdirSync(imagesDir()).length, filesBefore, 'tidak ada berkas baru');
  assert.deepEqual(await snapshot(), before, 'sub tidak berubah');

  // Gaya crop CSS di klien dari kotak yang sama.
  assert.deepEqual(versi.frameCropStyle(data, data.frames[3].box), {
    frame: { aspectRatio: '288 / 162' },
    image: { width: '222.2222%', left: '-116.6667%', top: '-116.6667%' },
  });
});

test('pilih sel dari varian yang belum dipotong: hanya frame sub itu dipotong dan jadi gambar aktifnya, sub lain dan lembar induk tetap', async () => {
  const before = await snapshot();
  const parentActive = (await findPanel(parent)).activeImageId;
  const res = await pick(variants[2], subs[1]);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.panelId, subs[1]);
  assert.equal(res.data.cropped, true);
  const sub = await findPanel(subs[1]);
  const crop = sub.images.find((image) => image.id === res.data.imageId);
  assert.deepEqual([crop.cropOf.imageId, crop.cropOf.frame, crop.cropOf.box], [variants[2], 2, BOXES[1]]);
  assert.equal(sub.activeImageId, crop.id);
  assert.deepEqual(sub.images.map((image) => image.id), [...before[1].images, crop.id], 'satu versi baru');
  // Isi potongan sama dengan frame 2 lembar varian 3 (berkas tanpa bar bila bar sinema ditempel).
  const sheet = decodePng(fs.readFileSync(path.join(imagesDir(), `${variants[2]}.png`)));
  const picture = decodePng(fs.readFileSync(path.join(imagesDir(), crop.unboxedFile ?? crop.file)));
  assert.ok(picture.data.equals(cutRect(sheet, BOXES[1]).data), 'piksel potongan = frame 2');
  for (const index of [0, 2, 3]) assert.deepEqual((await snapshot())[index], before[index], `sub ${index + 1} tidak berubah`);
  assert.equal((await findPanel(parent)).activeImageId, parentActive, 'lembar induk tidak berubah');

  // Layar: baris sub 2 menandai varian 3; sub lain belum punya gambar aktif.
  const [group] = versi.variantGroups(await findPanel(parent));
  const rows = versi.frameRows((await project()).scenes[0].panels, group);
  assert.deepEqual(rows.map((row) => [row.frame, row.active?.id ?? null, row.current]), [
    [1, null, 'Belum punya gambar aktif'],
    [2, variants[2], null],
    [3, null, 'Belum punya gambar aktif'],
    [4, null, 'Belum punya gambar aktif'],
  ]);
});

test('pilih ulang sel yang sudah dipotong: potongan lama dipakai lagi, tidak dipotong ulang', async () => {
  const first = (await pick(variants[2], subs[1])).data;
  assert.equal(first.cropped, false);
  const countBefore = (await findPanel(subs[1])).images.length;
  const other = await pick(variants[0], subs[1]);
  assert.equal(other.data.cropped, true, 'varian 1 untuk sub 2 belum pernah dipotong');
  assert.equal((await findPanel(subs[1])).activeImageId, other.data.imageId);
  const filesBefore = fs.readdirSync(imagesDir()).length;
  const back = await pick(variants[2], subs[1]);
  assert.deepEqual([back.status, back.data.cropped, back.data.imageId], [200, false, first.imageId]);
  const sub = await findPanel(subs[1]);
  assert.equal(sub.images.length, countBefore + 1, 'hanya potongan varian 1 yang bertambah');
  assert.equal(fs.readdirSync(imagesDir()).length, filesBefore, 'tidak ada berkas baru');
  assert.equal(sub.activeImageId, first.imageId);
  const sheetAt = (id) => sub.images.find((image) => image.id === id).cropOf.sheetAt;
  assert.ok(sheetAt(first.imageId) > sheetAt(other.data.imageId), 'pilihan terakhir tercatat paling baru');
});

test('sub yang memakai hasil Tandai tetap diganti bila Ay memilih selnya; hasil Tandai tetap di deretan versi', async () => {
  fs.writeFileSync(path.join(imagesDir(), 'img_7a0da17a0da1.png'), encodePng(noise(320, 180, 3, 78)));
  store.addPanelImage(subs[2], {
    id: 'img_7a0da17a0da1',
    file: 'img_7a0da17a0da1.png',
    model: 'codex',
    modelName: 'Codex',
    taskType: 'mark',
    parameters: {},
    prompt: '',
    assetIds: [],
    outfitIds: {},
    createdAt: new Date().toISOString(),
    cost: null,
    mark: { fromImageId: 'x', decision: 'used', decidedAt: null, marks: [] },
  });
  const [group] = versi.variantGroups(await findPanel(parent));
  assert.equal(versi.frameRows((await project()).scenes[0].panels, group)[2].current, 'Sekarang memakai hasil Tandai');
  const res = await pick(variants[1], subs[2]);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const sub = await findPanel(subs[2]);
  assert.equal(sub.activeImageId, res.data.imageId);
  assert.ok(sub.images.some((image) => image.id === 'img_7a0da17a0da1'), 'hasil Tandai tetap ada');
  // Kembali ke hasil Tandai lewat deretan versi tetap bisa.
  await api('PATCH', inProject(`/panels/${subs[2]}`), { activeImageId: 'img_7a0da17a0da1' });
  assert.equal((await findPanel(subs[2])).activeImageId, 'img_7a0da17a0da1');
  await pick(variants[1], subs[2]);
});

test('lembar induk tidak diganti diam-diam: catatan muncul, lalu "Perbarui lembar dari gambar sub" memakai pilihan campuran', async () => {
  await api('POST', inProject(`/panels/${parent}/images/${variants[0]}/use`));
  // "Pakai lembar ini" memindah sub berpotongan ke varian 1; pilih ulang campuran sesudahnya.
  await pick(variants[2], subs[1]);
  await pick(variants[1], subs[2]);
  let panel = await findPanel(parent);
  assert.equal(panel.activeImageId, variants[0]);
  const [group] = versi.variantGroups(panel);
  const rows = versi.frameRows((await project()).scenes[0].panels, group);
  assert.deepEqual(rows.map((row) => row.active.variantOf.index), [1, 3, 2, 1]);
  const active = panel.images.find((image) => image.id === panel.activeImageId);
  assert.equal(
    versi.sheetOutdatedNote(rows, active),
    'Gambar aktif sub sekarang diambil dari varian 1, 2, dan 3. Lembar induk masih varian 1. Tekan "Perbarui lembar dari gambar sub" bila lembarnya perlu disusun dari pilihan ini.',
  );

  const composed = await api('POST', inProject(`/panels/${parent}/sub-sheets`));
  assert.equal(composed.status, 200, JSON.stringify(composed.data));
  assert.equal(composed.data.moved, 0, 'pilihan tidak dipindah ke potongan lain');
  panel = await findPanel(parent);
  const sheet = panel.images.find((image) => image.id === composed.data.imageId);
  const subsNow = await Promise.all(subs.map(findPanel));
  assert.deepEqual(sheet.composedOf.map((cell) => cell.imageId), subsNow.map((sub) => sub.activeImageId));
  assert.equal(versi.sheetOutdatedNote(rows, sheet), null, 'lembar susunan sudah memuat pilihan');
  assert.equal(versi.sheetOutdatedNote(rows.map((row) => ({ ...row, active: null })), active), null, 'tanpa pilihan dari kelompok ini');
});

test('galat: lembar bukan PNG ditolak tanpa mengubah sub; sub di luar lembar, gambar tidak ada, dan gambar bukan lembar sub', async () => {
  const jpeg = addVariant(4, 4, { file: 'img_7a0000000004.jpg', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]) });
  const before = await snapshot();
  const message = 'Lembar ini belum bisa dipotong. Berkas ini JPEG, bukan PNG.';
  const boxes = await api('GET', inProject(`/panels/${parent}/images/${jpeg}/frames`));
  assert.deepEqual([boxes.status, boxes.data.error], [400, message]);
  const picked = await pick(jpeg, subs[0]);
  assert.deepEqual([picked.status, picked.data.error], [400, message]);
  assert.deepEqual(await snapshot(), before, 'sub tidak berubah');

  const outside = await pick(variants[0], parent);
  assert.deepEqual([outside.status, outside.data.error], [400, 'Sub adegan ini bukan frame lembar ini.']);
  assert.equal((await pick('img_000000000000', subs[0])).status, 404);
  const crop = (await findPanel(subs[0])).images.find((image) => image.cropOf);
  const notSheet = await api('POST', inProject(`/panels/${subs[0]}/images/${crop.id}/frames/${subs[0]}`));
  assert.deepEqual([notSheet.status, notSheet.data.error], [400, 'Gambar ini bukan lembar storyboard sub adegan.']);
});
