// Pola tata letak lembar Codex dan potongan berasio frame (docs/kontrak-aset.md 10.10). Laporan Ay 29 Nov 2026: lembar
// Codex 6 frame (2 x 3 di 1:1) keluar 1254 x 1254 dengan frame 3:2 karena Codex mengisi sel penuh, jadi potongannya
// 3:2 dan bar 2.39:1 memakan 18,6% atas bawah. Fungsi murni, rencana Codex lewat server sungguhan, dan satu generate
// lembar Codex lewat runCodexImage tiruan (codex-runner.mjs diganti untuk codex-image.mjs saja). Tanpa Codex asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as aset from '../public/js/aset.js';
import { decodePng, encodePng } from '../server/png.mjs';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { noise } from './fixtures/tandai-proyek.mjs';

// runCodexImage dan getCodexStatus tiruan hanya untuk codex-image.mjs; sisa codex-runner.mjs tetap asli.
const RUNNER = pathToFileURL(path.resolve(import.meta.dirname, '../server/codex-runner.mjs')).href;
const STUB = `data:text/javascript,${encodeURIComponent(`
import fs from 'node:fs';
import path from 'node:path';
export * from ${JSON.stringify(RUNNER)};
export const getCodexStatus = async () => ({ state: 'ready' });
export async function runCodexImage({ prompt, images }) {
  globalThis.codexStub.calls.push({ prompt, images: images.map((file) => ({ name: path.basename(file), bytes: fs.readFileSync(file) })) });
  return { ok: true, bytes: globalThis.codexStub.result, extension: 'png', source: 'tiruan', ms: 1, threadId: null };
}`)}`;
register(`data:text/javascript,${encodeURIComponent(`export function resolve(s, c, next) { return s === './codex-runner.mjs' && c.parentURL?.endsWith('/server/codex-image.mjs') ? { url: ${JSON.stringify(STUB)}, shortCircuit: true } : next(s, c); }`)}`);
globalThis.codexStub = { calls: [], result: null };

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const CANVASES = [
  { ratio: '1:1', width: 1024, height: 1024 },
  { ratio: '3:2', width: 1536, height: 1024 },
  { ratio: '2:3', width: 1024, height: 1536 },
];

let fake;
let app;
let dataDir;
let mv;
let sceneId;
let plan;
let crop;
let compose;
let codexImage;
let serial = 0;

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
const upload = async (route) =>
  (await fetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: encodePng(noise(48, 48, 3, (serial += 1))) })).json();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Persegi panjang berasio 16:9 sampai pembulatan satu piksel. */
const isWide = ({ width, height }) => Math.abs(width * 9 - height * 16) <= 16;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-pola-'));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.CODEX_HOME = dataDir;
  app = await import('../server/index.mjs');
  await app.ready;
  plan = await import('../server/plan.mjs');
  crop = await import('../server/sheet-crop.mjs');
  compose = await import('../server/sheet-compose.mjs');
  codexImage = await import('../server/codex-image.mjs');
  mv = (await api('POST', '/api/projects', { title: 'Pola lembar' })).data.projectId;
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji pola.', aspectRatio: '16:9', cinemaBars: true, cinemaBarsRatio: '2.39:1' });
  sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Induk Codex dengan `count` sub berprompt; `assetIds` dipasang di sub pertama. */
async function codexParent(title, count, assetIds = []) {
  const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title, prompt: `Adegan ${title}.`, model: 'codex' });
  const items = Array.from({ length: count }, (_, index) => ({ title: `${title} ${index + 1}`, prompt: `Shot ${index + 1}.` }));
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: panelId })).data.panelIds;
  if (assetIds.length) await api('PATCH', inProject(`/panels/${subs[0]}`), { assetIds });
  return { panelId, subs };
}

async function character(name, faces) {
  const { asset } = (await api('POST', inProject('/assets'), { kind: 'character', name, description: `${name}, red jacket.` })).data;
  await upload(inProject(`/assets/${asset.id}/images`));
  for (let n = 0; n < faces; n += 1) await upload(inProject(`/assets/${asset.id}/faces`));
  return asset;
}

/** Rencana Codex server (status siap) dan prompt akhir yang dihitung layar untuk panel yang sama. */
async function bothSides(panelId) {
  const p = await project();
  const scene = p.scenes.find((item) => item.panels.some((panel) => panel.id === panelId));
  const panel = scene.panels.find((item) => item.id === panelId);
  return { planned: codexImage.planCodexPanel(mv, panelId, { state: 'ready' }), client: aset.panelFinalPrompt(p, scene, panel, null), p, scene, panel };
}

// ---------- Pola tata letak ----------

test('pola tata letak 2 sampai 9 frame 16:9: seukuran kanvas lembar, satu kotak 16:9 di tengah tiap sel, sisanya putih', (t) => {
  const rows = [];
  for (let frames = 2; frames <= 9; frames += 1) {
    const layout = plan.sheetLayout(frames, '16:9', CANVASES);
    const canvas = CANVASES.find((item) => item.ratio === layout.ratio);
    const { image, boxes } = compose.layoutGuide(canvas, layout, '16:9', frames);
    const png = decodePng(encodePng(image));
    assert.deepEqual([png.width, png.height], [canvas.width, canvas.height], `${frames} frame: ukuran kanvas`);
    assert.equal(boxes.length, frames);
    const cellWidth = (canvas.width - compose.GUTTER * (layout.columns + 1)) / layout.columns;
    const cellHeight = (canvas.height - compose.GUTTER * (layout.rows + 1)) / layout.rows;
    boxes.forEach((box, index) => {
      const label = `${frames} frame, kotak ${index + 1}`;
      assert.ok(isWide(box), `${label}: ${box.width} x ${box.height} berasio 16:9`);
      const cell = {
        x: compose.GUTTER + (index % layout.columns) * (cellWidth + compose.GUTTER),
        y: compose.GUTTER + Math.floor(index / layout.columns) * (cellHeight + compose.GUTTER),
      };
      // Kotak terbesar yang muat: menyentuh dua sisi sel, di tengahnya.
      assert.ok(Math.abs(box.width - cellWidth) <= 1 || Math.abs(box.height - cellHeight) <= 1, `${label}: kotak terbesar di sel`);
      assert.ok(Math.abs(box.x + box.width / 2 - (cell.x + cellWidth / 2)) <= 1, `${label}: tengah mendatar`);
      assert.ok(Math.abs(box.y + box.height / 2 - (cell.y + cellHeight / 2)) <= 1, `${label}: tengah tegak`);
      const at = (x, y) => png.data[(y * png.width + x) * 3];
      assert.equal(at(box.x, box.y), compose.GUIDE_LINE, `${label}: garis tepi`);
      assert.equal(at(box.x + Math.floor(box.width / 2), box.y + Math.floor(box.height / 2)), compose.GUIDE_FILL, `${label}: isi abu terang`);
    });
    // Semua piksel di luar kotak putih: jumlah piksel bukan putih sama dengan luas kotak.
    let colored = 0;
    for (let i = 0; i < png.data.length; i += 3) if (png.data[i] !== 255) colored += 1;
    assert.equal(colored, boxes.reduce((sum, box) => sum + box.width * box.height, 0), `${frames} frame: luar kotak putih`);
    rows.push(`${frames}: ${layout.columns} x ${layout.rows} di ${canvas.width} x ${canvas.height}, kotak ${boxes[0].width} x ${boxes[0].height}`);
  }
  // Kasus Ay: 6 frame 2 x 3 di 1024 x 1024.
  const six = compose.layoutGuide(CANVASES[0], { columns: 2, rows: 3 }, '16:9', 6).boxes;
  assert.deepEqual(six.slice(0, 3), [{ x: 16, y: 39, width: 488, height: 275 }, { x: 520, y: 39, width: 488, height: 275 }, { x: 16, y: 375, width: 488, height: 275 }]);
  // Frame tegak juga memakai bentuknya sendiri.
  const tall = compose.layoutGuide(CANVASES[0], { columns: 3, rows: 2 }, '9:16', 6).boxes[0];
  assert.ok(Math.abs(tall.width * 16 - tall.height * 9) <= 16, `9:16: ${tall.width} x ${tall.height}`);
  t.diagnostic(rows.join('; '));
});

// ---------- Potong berasio frame ----------

/**
 * Lembar tiruan `width` x `height` grid `columns` x `rows` bergutter putih `gutter`: tiap frame noise (tanpa putih)
 * yang mengisi `fill` dari sel ('cell' penuh, atau 'wide' kotak 16:9 di tengah sel). Hasil `{ image, boxes }`.
 */
function fakeSheet({ width, height, columns, rows, frames, gutter, fill }) {
  const image = { width, height, channels: 3, data: Buffer.alloc(width * height * 3, 255) };
  const cellWidth = (width - gutter * (columns + 1)) / columns;
  const cellHeight = (height - gutter * (rows + 1)) / rows;
  const boxes = Array.from({ length: frames }, (_, index) => {
    const cell = { x: Math.round(gutter + (index % columns) * (cellWidth + gutter)), y: Math.round(gutter + Math.floor(index / columns) * (cellHeight + gutter)), width: Math.floor(cellWidth), height: Math.floor(cellHeight) };
    if (fill === 'cell') return cell;
    const size = crop.largestRect(cell, 16 / 9);
    return { x: cell.x + Math.floor((cell.width - size.width) / 2), y: cell.y + Math.floor((cell.height - size.height) / 2), ...size };
  });
  boxes.forEach((box, index) => {
    const frame = noise(box.width, box.height, 3, 500 + index);
    for (let i = 0; i < frame.data.length; i += 1) if (frame.data[i] > 220) frame.data[i] = 220;
    for (let row = 0; row < box.height; row += 1) frame.data.copy(image.data, ((box.y + row) * width + box.x) * 3, row * box.width * 3, (row + 1) * box.width * 3);
  });
  return { image, boxes };
}

test('potong lembar yang frame-nya mengisi sel 3:2 penuh (Codex 1254 x 1254, 2 x 3): potongan 16:9 di tengah sel, bukan 3:2', (t) => {
  const grid = { frames: 6, columns: 2, rows: 3 };
  const { image, boxes } = fakeSheet({ width: 1254, height: 1254, ...grid, gutter: 12, fill: 'cell' });
  assert.ok(!isWide(boxes[0]), `sel tiruan ${boxes[0].width} x ${boxes[0].height} memang bukan 16:9`);
  const before = crop.sheetCells(image, grid).cells;
  assert.ok(before.every((cell) => !isWide(cell)), 'tanpa rasio frame potongannya ikut bentuk sel');
  const { cells, approx } = crop.sheetCells(image, grid, 16 / 9);
  assert.equal(approx, false);
  cells.forEach((cell, index) => {
    const box = boxes[index];
    assert.ok(isWide(cell), `frame ${index + 1}: ${cell.width} x ${cell.height}`);
    assert.equal(cell.width, box.width, `frame ${index + 1}: selebar sel`);
    assert.ok(Math.abs(cell.y - box.y - (box.height - cell.height) / 2) <= 1, `frame ${index + 1}: dipotong rata atas bawah`);
  });
  t.diagnostic(`sel ${boxes[0].width} x ${boxes[0].height} -> potongan ${cells[0].width} x ${cells[0].height} (sebelumnya ${before[0].width} x ${before[0].height})`);
});

test('potong lembar yang patuh pola (frame 16:9 di sel, sisa putih) dan yang menyisakan putih di satu sisi: tepat di frame', () => {
  const grid = { frames: 6, columns: 2, rows: 3 };
  for (const size of [1024, 1254]) {
    const { image, boxes } = fakeSheet({ width: size, height: size, ...grid, gutter: 16, fill: 'wide' });
    assert.deepEqual(crop.sheetCells(image, grid, 16 / 9).cells, boxes.map(({ x, y, width, height }) => ({ x, y, width, height })), `${size} px`);
  }
  // Frame jauh dari tepi atas lembar (pita putih melebihi batas buang 15%): putih sisa tidak ikut potongan.
  const { image, boxes } = fakeSheet({ width: 1024, height: 1024, ...grid, gutter: 16, fill: 'wide' });
  const shifted = { ...image, data: Buffer.alloc(image.data.length, 255) };
  image.data.copy(shifted.data, 40 * 1024 * 3, 0, image.data.length - 40 * 1024 * 3);
  const { cells } = crop.sheetCells(shifted, grid, 16 / 9);
  assert.deepEqual(cells[0], { ...boxes[0], y: boxes[0].y + 40 });
  for (const cell of cells) assert.ok(isWide(cell));
  // Tanpa rasio (rasio frame tidak terbaca, ratioValue null): kotak apa adanya, seperti sebelumnya.
  assert.deepEqual(crop.sheetCells(image, grid, null).cells, crop.sheetCells(image, grid).cells);
});

// ---------- Rencana Codex ----------

test('rencana lembar Codex: pola ikut sebagai lampiran terakhir hanya di tempat sisa, tidak menggeser detail wajah; layar sama', async (t) => {
  // 3 detail wajah: gambar utama + 3 wajah = 4 lampiran, pola mengisi tempat ke-5.
  const vinka = await character('Vinka Pola', 3);
  const { panelId } = await codexParent('Pola wajah', 4, [vinka.id]);
  const { planned, client } = await bothSides(panelId);
  assert.deepEqual(planned.problems, []);
  assert.deepEqual(planned.parameters, { aspectRatio: '3:2' });
  const last = planned.inputs.at(-1);
  assert.equal(planned.inputs.length, 5, 'gambar utama, 3 detail wajah, pola');
  assert.deepEqual(last.layout, { width: 1536, height: 1024, columns: 2, rows: 2, frames: 4, frameRatio: '16:9' });
  assert.equal(last.text, codexImage.guideText(5));
  assert.equal(planned.droppedFaces, 0);
  assert.ok(planned.composedPrompt.includes(`5. ${codexImage.guideText(5)}`), 'daftar acuan menyebut pola');
  assert.ok(planned.prompt.includes(`5. ${codexImage.guideText(5)}`), 'instruksi Codex menyebut pola');
  assert.ok(planned.notes.includes('Pola grid 16:9 ikut sebagai lampiran 5 dari 5, di tempat yang tidak terpakai acuan aset.'), planned.notes.join(' | '));
  assert.equal(client.prompt, planned.composedPrompt, 'prompt akhir di layar = prompt lembar Codex server');
  assert.equal(aset.codexGuideText(5), codexImage.guideText(5), 'salinan klien');
  // Ringkasan acuan di dialog Generate (laporan Vinka B4): pola bukan gambar milik aset.
  assert.equal(aset.assetInputCount(planned.inputs), 4);
  assert.equal(aset.referenceSummary(planned.references, aset.assetInputCount(planned.inputs)), '4 gambar acuan dari 1 aset ikut dikirim: Vinka Pola.');
  t.diagnostic(`baris pola: ${last.text}`);

  // 4 detail wajah (putusan Ay 29 Nov 2026): kelimanya acuan karakter, pola tidak ikut, tidak ada wajah yang dibuang.
  const rina = await character('Rina Pola', 4);
  const full = await bothSides((await codexParent('Pola wajah penuh', 4, [rina.id])).panelId);
  assert.equal(full.planned.inputs.length, 5);
  assert.ok(full.planned.inputs.every((item) => !item.layout), 'pola tidak menggeser detail wajah');
  assert.deepEqual([full.planned.droppedFaces, full.planned.references[0].faceNodeIds.length], [0, 4]);
  assert.ok(full.planned.notes.includes('Pola grid 16:9 tidak ikut karena 5 lampiran terpakai untuk acuan aset; potongan tetap diambil 16:9 dari tengah sel.'), full.planned.notes.join(' | '));
  assert.equal(full.client.prompt, full.planned.composedPrompt);
  assert.ok(!full.client.prompt.includes('layout guide'));
  assert.equal(aset.referenceSummary(full.planned.references, aset.assetInputCount(full.planned.inputs)), '5 gambar acuan dari 1 aset ikut dikirim: Rina Pola.');
});

test('rencana lembar Codex tanpa tempat (5 aset bergambar): pola tidak ikut dan alasannya dicatat; panel tunggal tanpa pola', async () => {
  const cast = [];
  for (const name of ['A', 'B', 'C', 'D', 'E']) cast.push((await character(`Penuh ${name}`, 0)).id);
  const { panelId } = await codexParent('Pola penuh', 6, cast);
  const { planned, client } = await bothSides(panelId);
  assert.deepEqual(planned.problems, []);
  assert.equal(planned.inputs.length, 5);
  assert.ok(planned.inputs.every((item) => !item.layout));
  assert.ok(planned.notes.includes('Pola grid 16:9 tidak ikut karena 5 lampiran terpakai untuk acuan aset; potongan tetap diambil 16:9 dari tengah sel.'));
  assert.equal(client.prompt, planned.composedPrompt);

  // Karakter satu gambar tanpa detail wajah (repro Vinka B4): 2 lampiran, ringkasan menyebut 1 gambar dari aset.
  const rani = await character('Rani Pola', 0);
  const one = await bothSides((await codexParent('Pola satu', 4, [rani.id])).panelId);
  assert.equal(one.planned.inputs.length, 2);
  assert.equal(aset.referenceSummary(one.planned.references, aset.assetInputCount(one.planned.inputs)), '1 gambar acuan ikut dikirim: Rani Pola.');

  // Tanpa aset: pola satu-satunya lampiran.
  const bare = await codexParent('Pola kosong', 3);
  const sides = await bothSides(bare.panelId);
  assert.deepEqual(sides.planned.inputs.map((item) => item.layout && [item.layout.width, item.layout.height, item.layout.columns, item.layout.rows]), [[1024, 1536, 1, 3]]);
  assert.equal(sides.client.prompt, sides.planned.composedPrompt);
  assert.match(sides.planned.composedPrompt, /^Reference images, in attachment order:\n1\. <<@image1>> is the layout guide for this sheet/);

  // Panel tunggal Codex (sub tanpa centang lembar): tanpa pola.
  const single = codexImage.planCodexPanel(mv, bare.subs[0], { state: 'ready' });
  assert.equal(single.inputs.length, 0);
  assert.ok(!single.composedPrompt.includes('layout guide'));
  const p = await project();
  const scene = p.scenes[0];
  assert.equal(aset.codexMentions(p, scene.panels.find((item) => item.id === bare.subs[0])).key, '', 'klien juga tanpa pola');
});

// ---------- Generate lembar Codex (runCodexImage tiruan) ----------

test('generate lembar Codex 6 frame: pola 1024 x 1024 terlampir; hasil yang mengisi sel penuh tetap dipotong 16:9 ke tiap sub', async (t) => {
  const { panelId, subs } = await codexParent('Pola generate', 6);
  const { image: sheet } = fakeSheet({ width: 1254, height: 1254, frames: 6, columns: 2, rows: 3, gutter: 12, fill: 'cell' });
  globalThis.codexStub.result = encodePng(sheet);
  const before = globalThis.codexStub.calls.length;
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.deepEqual([sent.status, sent.data], [200, { queued: 1 }]);
  let kids;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    kids = await Promise.all(subs.map(findPanel));
    if (kids.every((kid) => kid.images.some((image) => image.cropOf))) break;
    await sleep(20);
  }
  const [call] = globalThis.codexStub.calls.slice(before);
  assert.ok(call, 'Codex tiruan dipanggil');
  assert.deepEqual(call.images.map((item) => item.name), ['pola-tata-letak.png']);
  const guide = decodePng(call.images[0].bytes);
  const expected = compose.layoutGuide({ width: 1024, height: 1024 }, { columns: 2, rows: 3 }, '16:9', 6).image;
  assert.deepEqual([guide.width, guide.height], [1024, 1024]);
  assert.ok(guide.data.equals(expected.data), 'pola yang dilampirkan sama dengan layoutGuide');
  assert.ok(call.prompt.includes(`1. ${codexImage.guideText(1)}`), 'instruksi menyebut pola');
  const parent = await findPanel(panelId);
  assert.deepEqual(parent.images[0].storyboard, { panelIds: subs, frames: 6, columns: 2, rows: 3, subs: true });
  for (const [index, kid] of kids.entries()) {
    const piece = kid.images.find((image) => image.cropOf);
    assert.ok(piece, `sub ${index + 1} dapat potongan`);
    assert.ok(isWide(piece.cropOf.box), `sub ${index + 1}: kotak ${piece.cropOf.box.width} x ${piece.cropOf.box.height}`);
    const file = decodePng(fs.readFileSync(path.join(dataDir, 'projects', mv, 'images', piece.unboxedFile || piece.file)));
    assert.ok(isWide(file), `sub ${index + 1}: berkas ${file.width} x ${file.height}`);
    if (index === 0) t.diagnostic(`potongan sub 1: ${file.width} x ${file.height}, bar ${JSON.stringify(piece.cinemaBars)}`);
  }
});
