// Perbarui lembar dari gambar sub (docs/kontrak-sub-adegan.md bagian 10): fungsi susun murni dengan PNG sintetis warna
// polos, lalu rute sub-sheets lewat server sungguhan. Tanpa Topview, Claude, atau Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { freePort } from './free-port.mjs';
import { NO_COST, costLines, projectCost } from '../public/js/biaya.js';
import { subSheetNotice, subSheetSource } from '../public/js/pohon.js';
import { decodePng, encodePng } from '../server/png.mjs';

// Modul layar dimuat langsung di Node, seperti test/perintah-ui.test.mjs.
const vendor = pathToFileURL(path.resolve(import.meta.dirname, '../node_modules/htm/preact/standalone.module.js')).href;
register(`data:text/javascript,export function resolve(s, c, next) { return next(s === '/vendor/preact-htm.js' ? ${JSON.stringify(vendor)} : s, c); }`);
const { cropTargets, sheetTargets } = await import('../public/js/gallery-view.js');
const { sheetCaption } = await import('../public/js/komponen.js');

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const WHITE = [255, 255, 255];
const GREY = [208, 208, 208];
const RED = [200, 30, 30];
const GREEN = [30, 160, 60];
const BLUE = [30, 60, 200];
const YELLOW = [220, 200, 40];

let app;
let store;
let dataDir;
let ID;
let serial = 0;
// Modul server dimuat di before(), sesudah STORYBOARD_DATA_DIR dan STORYBOARD_PORT disetel: sheet-compose.mjs memuat
// plan.mjs, yang memuat config.mjs, dan config membaca kedua variabel itu saat dimuat.
let CELL_LONG;
let EMPTY_CELL;
let GUTTER;
let SHEET_FIT;
let blankSheet;
let cellSize;
let placeFrame;
let sheetSize;
let sheetGrid;

// ---------- Fungsi murni ----------

function flat(width, height, color) {
  const data = Buffer.alloc(width * height * color.length);
  for (let i = 0; i < width * height; i += 1) data.set(color, i * color.length);
  return { width, height, channels: color.length, data };
}
const pixel = (image, x, y) => [...image.data.subarray((y * image.width + x) * image.channels, (y * image.width + x) * image.channels + 3)];
const center = (cell) => [cell.x + Math.floor(cell.width / 2), cell.y + Math.floor(cell.height / 2)];
/** Semua piksel kotak `box` berwarna `color`. */
function assertBox(image, box, color, label) {
  for (let y = box.y; y < box.y + box.height; y += 1) {
    for (let x = box.x; x < box.x + box.width; x += 1) {
      const got = pixel(image, x, y);
      if (got[0] !== color[0] || got[1] !== color[1] || got[2] !== color[2]) assert.fail(`${label}: piksel (${x}, ${y}) ${got}, seharusnya ${color}`);
    }
  }
}

test('ukuran sel dan lembar: sisi panjang sel 768, rasio tak terbaca dianggap 16:9, satu sub memakai grid 1 x 1', () => {
  assert.deepEqual([CELL_LONG, GUTTER, EMPTY_CELL], [768, 16, GREY[0]]);
  assert.deepEqual(cellSize('16:9'), { width: 768, height: 432 });
  assert.deepEqual(cellSize('9:16'), { width: 432, height: 768 });
  assert.deepEqual(cellSize('1:1'), { width: 768, height: 768 });
  assert.deepEqual(cellSize('auto'), { width: 768, height: 432 });
  assert.deepEqual(cellSize(null), { width: 768, height: 432 });
  assert.deepEqual(sheetGrid(1), { columns: 1, rows: 1 });
  assert.deepEqual(sheetSize(sheetGrid(1), '16:9'), { width: 800, height: 464 });
  assert.deepEqual(sheetSize(sheetGrid(6), '16:9'), { width: 2368, height: 912 });
  assert.deepEqual(sheetSize(sheetGrid(9), '1:1'), { width: 2368, height: 2368 }, 'lembar terbesar');
});

test('lembar kosong: gutter dan tepi luar putih, sel sub abu terang urut kiri ke kanan lalu atas ke bawah, sel sisa grid putih', () => {
  const { image, cells } = blankSheet({ columns: 3, rows: 2 }, '16:9', 5);
  assert.deepEqual([image.width, image.height, image.channels], [2368, 912, 3]);
  assert.deepEqual(cells.map((c) => [c.x, c.y, c.width, c.height]), [
    [16, 16, 768, 432], [800, 16, 768, 432], [1584, 16, 768, 432],
    [16, 464, 768, 432], [800, 464, 768, 432],
  ]);
  for (const [index, cell] of cells.entries()) assertBox(image, cell, GREY, `sel ${index + 1}`);
  assertBox(image, { x: 1584, y: 464, width: 768, height: 432 }, WHITE, 'sel ke-6 tidak dipakai');
  assertBox(image, { x: 0, y: 0, width: 2368, height: 16 }, WHITE, 'tepi atas');
  assertBox(image, { x: 0, y: 896, width: 2368, height: 16 }, WHITE, 'tepi bawah');
  assertBox(image, { x: 0, y: 0, width: 16, height: 912 }, WHITE, 'tepi kiri');
  assertBox(image, { x: 2352, y: 0, width: 16, height: 912 }, WHITE, 'tepi kanan');
  assertBox(image, { x: 784, y: 0, width: 16, height: 912 }, WHITE, 'gutter tegak pertama');
  assertBox(image, { x: 0, y: 448, width: 2368, height: 16 }, WHITE, 'gutter mendatar');
});

test('susun: tiap gambar masuk ke selnya sendiri, skala naik dan turun, sel tanpa gambar tetap abu, hasil bisa ditulis sebagai PNG', () => {
  const { image, cells } = blankSheet({ columns: 2, rows: 2 }, '16:9', 4);
  placeFrame(image, cells[0], flat(160, 90, RED)); // lebih kecil dari sel: skala naik
  placeFrame(image, cells[1], flat(1536, 864, GREEN)); // lebih besar: skala turun
  placeFrame(image, cells[3], flat(768, 432, BLUE)); // tepat seukuran sel
  assertBox(image, cells[0], RED, 'sel 1');
  assertBox(image, cells[1], GREEN, 'sel 2');
  assertBox(image, cells[2], GREY, 'sel 3 tanpa gambar');
  assertBox(image, cells[3], BLUE, 'sel 4');
  assertBox(image, { x: 784, y: 0, width: 16, height: image.height }, WHITE, 'gutter tegak tidak tersentuh');
  assertBox(image, { x: 0, y: 448, width: image.width, height: 16 }, WHITE, 'gutter mendatar tidak tersentuh');
  const back = decodePng(encodePng(image));
  assert.deepEqual([back.width, back.height, back.channels], [1584, 912, 3]);
  assert.ok(back.data.equals(image.data), 'piksel sama sesudah ditulis dan dibaca lagi');
});

test('cover: tiap gambar menutup selnya penuh; yang lebih sempit dipotong atas bawah, yang lebih lebar kiri kanan, yang serasio utuh; sel kosong tetap abu', () => {
  assert.equal(SHEET_FIT, 'cover');
  const { image, cells } = blankSheet({ columns: 2, rows: 2 }, '16:9', 4);
  /** Gambar tiga pita: `edge` di kedua ujung, GREEN di tengah sepanjang `keep` mulai `from`, mendatar atau tegak. */
  const banded = (width, height, from, keep, across) => {
    const out = flat(width, height, RED);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = across ? x : y;
        out.data.set(at < from ? RED : at < from + keep ? GREEN : BLUE, (y * width + x) * 3);
      }
    }
    return out;
  };
  // Persegi 400 x 400 di sel 16:9 (768 x 432): lebar penuh, yang dipakai 225 baris tengah (87 sampai 311). Pita merah di
  // atas dan biru di bawah tepat di bagian yang terpotong, jadi sel seluruhnya hijau.
  placeFrame(image, cells[0], banded(400, 400, 87, 225, false));
  assertBox(image, cells[0], GREEN, 'sumber lebih sempit dari sel: potong atas bawah');
  // Sangat lebar 1600 x 300: tinggi penuh, yang dipakai 533 kolom tengah (533 sampai 1065).
  placeFrame(image, cells[1], banded(1600, 300, 533, 533, true));
  assertBox(image, cells[1], GREEN, 'sumber lebih lebar dari sel: potong kiri kanan');
  // Serasio dengan sel: empat kuadran berwarna, keempat sudutnya tepat di sudut sel, jadi tidak ada yang terpotong.
  const quad = flat(320, 180, RED);
  for (let y = 0; y < 180; y += 1) {
    for (let x = 0; x < 320; x += 1) quad.data.set(y < 90 ? (x < 160 ? RED : GREEN) : x < 160 ? BLUE : YELLOW, (y * 320 + x) * 3);
  }
  placeFrame(image, cells[2], quad);
  const { x, y, width, height } = cells[2];
  assert.deepEqual([pixel(image, x, y), pixel(image, x + width - 1, y), pixel(image, x, y + height - 1), pixel(image, x + width - 1, y + height - 1)], [RED, GREEN, BLUE, YELLOW]);
  // Tidak ada piksel putih (pita kosong) di dalam sel yang terisi: semua frame sama besar dengan selnya.
  for (const [index, cell] of cells.slice(0, 3).entries()) {
    for (let row = cell.y; row < cell.y + cell.height; row += 1) {
      for (let col = cell.x; col < cell.x + cell.width; col += 1) {
        if (pixel(image, col, row).every((value) => value === 255)) assert.fail(`sel ${index + 1}: piksel putih di (${col}, ${row})`);
      }
    }
  }
  assertBox(image, cells[3], GREY, 'sel 4 tanpa gambar');
  assertBox(image, { x: 784, y: 0, width: 16, height: image.height }, WHITE, 'gutter tegak tidak tersentuh');
  assertBox(image, { x: 0, y: 448, width: image.width, height: 16 }, WHITE, 'gutter mendatar tidak tersentuh');
  // Gambar RGBA yang transparan penuh menjadi putih, bukan hitam.
  const clear = blankSheet({ columns: 1, rows: 1 }, '16:9', 1);
  placeFrame(clear.image, clear.cells[0], flat(160, 90, [10, 20, 30, 0]));
  assertBox(clear.image, clear.cells[0], WHITE, 'transparan');
});

test('cover di sel tegak dan persegi: rasio sel mengikuti panel, bukan dipaksa 16:9', () => {
  // Gambar 16:9 di sel 9:16 (432 x 768): yang dipakai kolom tengah, sel tetap terisi penuh.
  const tall = blankSheet({ columns: 1, rows: 1 }, '9:16', 1);
  assert.deepEqual([tall.cells[0].width, tall.cells[0].height], [432, 768]);
  placeFrame(tall.image, tall.cells[0], flat(1600, 900, RED));
  assertBox(tall.image, tall.cells[0], RED, 'sel 9:16');
  const square = blankSheet({ columns: 1, rows: 1 }, '1:1', 1);
  placeFrame(square.image, square.cells[0], flat(300, 500, BLUE));
  assertBox(square.image, square.cells[0], BLUE, 'sel 1:1');
});

test('keterangan layar: hitungan sel dan pesan sesudah tombol ditekan', () => {
  const sub = (id, images) => ({ id, parentId: 'a', images: Array.from({ length: images }, (_, n) => ({ id: `${id}-${n}` })) });
  const panels = [{ id: 'a', images: [] }, sub('a1', 2), sub('a2', 0), sub('a3', 1), { id: 'a31', parentId: 'a3', images: [{ id: 'x' }] }, { id: 'b', images: [] }];
  assert.deepEqual(subSheetSource(panels, panels[0]), { frames: 3, filled: 2 }, 'cucu tidak dihitung');
  assert.deepEqual(subSheetSource(panels, panels[5]), { frames: 0, filled: 0 }, 'panel tanpa sub: tombol tidak tampil');
  assert.equal(subSheetNotice('01', { unchanged: false, frames: 6, empty: 0, over: 0 }), 'Lembar Panel 01 diperbarui dari gambar 6 sub adegan.');
  assert.equal(
    subSheetNotice('02.1', { unchanged: false, frames: 6, empty: 2, over: 0 }),
    'Lembar Panel 02.1 diperbarui dari gambar 4 sub adegan. 2 sel kosong karena sub adegannya belum punya gambar.',
  );
  assert.match(subSheetNotice('01', { unchanged: false, frames: 9, empty: 0, over: 2 }), /2 sub adegan sesudah yang ke-9 tidak ikut\.$/);
  assert.equal(subSheetNotice('01', { unchanged: true, frames: 6, empty: 0, over: 0 }), 'Lembar Panel 01 sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru.');
  // Sub yang gambar aktifnya dipindah server disebut jumlahnya, juga bila lembarnya sendiri tidak berubah.
  assert.equal(
    subSheetNotice('01', { unchanged: false, frames: 6, empty: 1, over: 0, moved: 4 }),
    'Lembar Panel 01 diperbarui dari gambar 5 sub adegan. Gambar aktif 4 sub adegan dipindah ke yang terbaru. 1 sel kosong karena sub adegannya belum punya gambar.',
  );
  assert.equal(
    subSheetNotice('01', { unchanged: true, frames: 6, empty: 0, over: 0, moved: 1 }),
    'Lembar Panel 01 sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru. Gambar aktif 1 sub adegan dipindah ke yang terbaru.',
  );
  assert.equal(subSheetNotice('01', { unchanged: false, frames: 6, empty: 0, over: 0, moved: 0 }), 'Lembar Panel 01 diperbarui dari gambar 6 sub adegan.');
});

// ---------- Lewat HTTP ----------

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const project = async () => (await api('GET', inProject())).data;
const findPanel = async (panelId) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
const imagesDir = () => path.join(dataDir, 'projects', ID, 'images');
const trashDir = () => path.join(dataDir, 'projects', ID, 'trash');
const compose = (panelId) => api('POST', inProject(`/panels/${panelId}/sub-sheets`));
const sheetPixels = async (panelId, imageId) => decodePng(fs.readFileSync(path.join(imagesDir(), (await findPanel(panelId)).images.find((item) => item.id === imageId).file)));

/** Scene baru berisi satu panel induk dan `count` sub kosong (tanpa Prompt visual). */
async function family(count) {
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const parent = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  const subs = [];
  for (let i = 0; i < count; i += 1) subs.push((await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: parent })).data.panelId);
  return { sceneId, parent, subs };
}

/** Versi gambar baru di panel: berkas ditulis ke folder gambar proyek, rekaman lewat store seperti antrean generate. */
function addImage(panelId, bytes, { activate = true, extension = 'png', extra = {} } = {}) {
  serial += 1;
  const id = `img_${String(serial).padStart(12, '0')}`;
  const file = `${id}.${extension}`;
  fs.writeFileSync(path.join(imagesDir(), file), bytes);
  store.addPanelImage(panelId, { id, file, bytes: bytes.length, model: 'm', modelName: 'M', parameters: { aspectRatio: '16:9' }, prompt: 'p', assetIds: [], outfitIds: {}, canvasId: null, nodeId: null, taskId: null, createdAt: new Date().toISOString(), cost: { quota: 'codex', estimate: null, actual: null }, ...extra }, { activate });
  return id;
}
const png = (color, width = 160, height = 90) => encodePng(flat(width, height, color));

/**
 * Lembar sintetis 2 kolom x 1 baris (gutter dan tepi putih, tiap frame satu warna) sebagai versi baru di panel induk,
 * seperti lembar hasil generate dari dua sub. `at`: waktu lembar digenerate.
 */
function addSheet(parent, subs, colors, at) {
  const [cw, ch, gap] = [160, 90, 10];
  const image = flat(gap * 3 + cw * 2, gap * 2 + ch, WHITE);
  colors.forEach((color, index) => {
    for (let y = gap; y < gap + ch; y += 1) {
      for (let x = 0; x < cw; x += 1) image.data.set(color, (y * image.width + gap + index * (cw + gap) + x) * 3);
    }
  });
  return addImage(parent, encodePng(image), { extra: { createdAt: at, storyboard: { panelIds: subs, frames: 2, columns: 2, rows: 1, subs: true } } });
}
/** Warna tengah tiap sel lembar susunan dua sub. */
const cellColors = async (parent, imageId) => {
  const pixels = await sheetPixels(parent, imageId);
  return blankSheet({ columns: 2, rows: 1 }, '16:9', 2).cells.map((cell) => pixel(pixels, ...center(cell)));
};
const cropOfSheet = async (sub, sheetId) => (await findPanel(sub)).images.find((image) => image.cropOf?.imageId === sheetId);
const actives = async (subs) => Promise.all(subs.map(async (id) => (await findPanel(id)).activeImageId));

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-lembar-susun-'));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  // Pratinjau panel Codex mengecek status Codex: diarahkan ke berkas yang tidak ada, jadi Codex asli tidak pernah dipanggil.
  process.env.STORYBOARD_CODEX_BIN = path.join(dataDir, 'codex-tidak-ada');
  process.env.CODEX_HOME = dataDir;
  app = await import('../server/index.mjs');
  await app.ready;
  store = await import('../server/store.mjs');
  ({ CELL_LONG, EMPTY_CELL, GUTTER, SHEET_FIT, blankSheet, cellSize, placeFrame, sheetSize } = await import('../server/sheet-compose.mjs'));
  ({ sheetGrid } = await import('../server/plan.mjs'));
  ID = (await api('POST', '/api/projects', { title: 'Lembar susun' })).data.projectId;
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('sumber tiap sel: gambar aktif sub, versi terbaru bila tidak ada yang aktif, sel kosong untuk sub tanpa gambar; lembar jadi gambar aktif induk', async () => {
  const { parent, subs } = await family(3);
  const old = addImage(parent, png(BLUE)); // induk sudah punya gambar aktif sendiri
  const red = addImage(subs[0], png(RED));
  addImage(subs[0], png(GREEN));
  assert.equal((await api('PATCH', inProject(`/panels/${subs[0]}`), { activeImageId: red })).status, 200); // yang terpilih bukan yang terbaru
  addImage(subs[1], png(BLUE), { activate: false });
  const yellow = addImage(subs[1], png(YELLOW), { activate: false }); // tidak ada yang aktif: versi terbaru
  assert.equal((await findPanel(subs[1])).activeImageId, null);
  const costBefore = projectCost(await project());

  const made = await compose(parent);
  assert.equal(made.status, 200);
  assert.deepEqual({ ...made.data, imageId: null }, { imageId: null, unchanged: false, frames: 3, empty: 1, over: 0, moved: 1 });
  const panel = await findPanel(parent);
  assert.equal(panel.images.length, 2);
  const sheet = panel.images.at(-1);
  assert.equal(sheet.id, made.data.imageId);
  assert.equal(panel.activeImageId, sheet.id, 'lembar susunan menggantikan gambar aktif induk');
  assert.notEqual(panel.activeImageId, old);
  assert.deepEqual(sheet.storyboard, { panelIds: subs, frames: 3, columns: 3, rows: 1, subs: true });
  assert.deepEqual(sheet.composedOf, [{ panelId: subs[0], imageId: red }, { panelId: subs[1], imageId: yellow }, null]);
  assert.equal(sheet.composedFit, 'cover');
  // Gambar aktif yang bukan potongan dipakai apa adanya; sub tanpa gambar aktif mendapat versi terbarunya sebagai aktif.
  assert.deepEqual([(await findPanel(subs[0])).activeImageId, (await findPanel(subs[1])).activeImageId], [red, yellow]);
  assert.deepEqual([sheet.canvasId, sheet.nodeId, sheet.taskId, sheet.model, sheet.prompt], [null, null, null, null, '']);
  assert.deepEqual(sheet.parameters, { aspectRatio: '2368:464' });
  assert.match(sheet.file, /^img_[0-9a-f]{12}\.png$/);

  const pixels = await sheetPixels(parent, sheet.id);
  assert.deepEqual([pixels.width, pixels.height, pixels.channels], [2368, 464, 3]);
  assert.equal(sheet.bytes, fs.statSync(path.join(imagesDir(), sheet.file)).size);
  const cells = blankSheet({ columns: 3, rows: 1 }, '16:9', 3).cells;
  assert.deepEqual(cells.map((cell) => pixel(pixels, ...center(cell))), [RED, YELLOW, GREY], 'urutan sel = urutan sub');
  assert.deepEqual(pixel(pixels, 8, 8), WHITE, 'tepi luar putih');
  assert.deepEqual(pixel(pixels, 792, 200), WHITE, 'gutter putih');

  // Biaya: bukan pesanan, dan detailnya tidak mengaku "tidak tercatat".
  assert.deepEqual(projectCost(await project()), costBefore);
  assert.deepEqual(costLines(sheet.cost), { estimate: NO_COST, actual: null, reason: null });
  assert.equal(sheetCaption(sheet), ' · lembar storyboard 3 frame, disusun dari gambar sub adegan');
});

test('idempoten: sumber yang sama tidak membuat versi baru dan mengaktifkan lagi lembarnya; sumber atau rasio berubah membuat versi baru', async () => {
  const { parent, subs } = await family(2);
  const old = addImage(parent, png(BLUE));
  addImage(subs[0], png(RED));
  const first = (await compose(parent)).data;
  assert.equal(first.unchanged, false);
  assert.equal(first.empty, 1);

  const again = await compose(parent);
  assert.deepEqual(again.data, { ...first, unchanged: true });
  assert.equal((await findPanel(parent)).images.length, 2);

  // Ay memilih versi lama di induk, lalu menekan tombol lagi: lembar yang sama dijadikan aktif, tanpa versi baru.
  await api('PATCH', inProject(`/panels/${parent}`), { activeImageId: old });
  const back = await compose(parent);
  assert.deepEqual(back.data, { ...first, unchanged: true });
  const kept = await findPanel(parent);
  assert.deepEqual([kept.images.length, kept.activeImageId], [2, first.imageId]);

  // Sub ke-2 mendapat gambar: sumber berubah, versi baru.
  const green = addImage(subs[1], png(GREEN));
  const second = (await compose(parent)).data;
  assert.deepEqual({ ...second, imageId: null }, { imageId: null, unchanged: false, frames: 2, empty: 0, over: 0, moved: 0 });
  assert.notEqual(second.imageId, first.imageId);
  const panel = await findPanel(parent);
  assert.deepEqual([panel.images.length, panel.activeImageId], [3, second.imageId]);
  assert.equal(panel.images.at(-1).composedOf[1].imageId, green);

  // Rasio panel induk diganti: sumber sama tetapi sel berubah bentuk, jadi lembarnya dibuat ulang.
  await api('PATCH', inProject(`/panels/${parent}`), { aspectRatio: '1:1' });
  const square = (await compose(parent)).data;
  assert.equal(square.unchanged, false);
  const pixels = await sheetPixels(parent, square.imageId);
  assert.deepEqual([pixels.width, pixels.height], [1584, 800]);
  assert.equal((await compose(parent)).data.unchanged, true);
});

test('lembar susunan lama tanpa penanda cara susun (contain) disusun ulang, bukan "tidak berubah"; gambar sub berasio lain menutup selnya', async () => {
  const { parent, subs } = await family(2);
  addImage(subs[0], png(RED, 400, 400)); // persegi: di lembar lama ada pita putih kiri kanan
  addImage(subs[1], png(GREEN));
  const first = (await compose(parent)).data;
  assert.equal((await compose(parent)).data.unchanged, true);
  // Rekaman seperti buatan installer 28 Nov 15:29: sumber dan ukuran sama, tanpa `composedFit`.
  delete store.findPanel(ID, parent).panel.images.at(-1).composedFit;
  const redo = (await compose(parent)).data;
  assert.deepEqual({ ...redo, imageId: null }, { imageId: null, unchanged: false, frames: 2, empty: 0, over: 0, moved: 0 });
  assert.notEqual(redo.imageId, first.imageId);
  const panel = await findPanel(parent);
  assert.deepEqual([panel.images.length, panel.activeImageId, panel.images.at(-1).composedFit], [2, redo.imageId, 'cover']);
  assert.equal((await compose(parent)).data.unchanged, true, 'lembar baru berpenanda: tidak berubah');
  // Sel 1 tertutup penuh oleh gambar persegi: sudut-sudut sel berwarna gambar, bukan putih.
  const pixels = await sheetPixels(parent, redo.imageId);
  const [cell] = blankSheet({ columns: 2, rows: 1 }, '16:9', 2).cells;
  assertBox(pixels, cell, RED, 'sel 1');
});

// ---------- Sumber "terbaru, kecuali Tandai" (kontrak-sub-adegan.md bagian 11) ----------

test('A1: sub yang aktif di potongan lama dipindah ke potongan lembar terbaru, juga bila lembar lamanya sudah dihapus dan potongannya tanpa catatan waktu', async () => {
  const { parent, subs } = await family(2);
  // Lembar lama dipotong otomatis dan potongannya jadi gambar aktif sub. Lalu keadaan data Ay 28 Nov: lembar itu dihapus
  // dari induk, dan potongannya (buatan build lama) belum membawa `sheetAt`.
  const old = addSheet(parent, subs, [RED, GREEN], '2026-11-27T12:38:00.000Z');
  await store.copySheetToFrames(ID, parent, old);
  const oldCrops = await Promise.all(subs.map((id) => cropOfSheet(id, old)));
  assert.deepEqual(await actives(subs), oldCrops.map((crop) => crop.id));
  for (const id of subs) delete store.findPanel(ID, id).panel.images[0].cropOf.sheetAt;
  assert.equal((await api('DELETE', inProject(`/panels/${parent}/images/${old}`))).status, 200);
  // Lembar baru: potongannya masuk sebagai versi baru tanpa jadi aktif. Build sebelum putaran ini berperilaku begitu;
  // di sini keadaan itu dibuat lewat potong manual.
  const fresh = addSheet(parent, subs, [BLUE, YELLOW], '2026-11-28T07:30:00.000Z');
  assert.deepEqual((await api('POST', inProject(`/panels/${parent}/images/${fresh}/crops`))).data.panelIds, subs);
  assert.deepEqual(await actives(subs), oldCrops.map((crop) => crop.id), 'potong manual tidak memindah gambar aktif');
  const freshCrops = await Promise.all(subs.map((id) => cropOfSheet(id, fresh)));
  assert.equal(freshCrops[0].cropOf.sheetAt, '2026-11-28T07:30:00.000Z', 'potongan baru mencatat waktu lembarnya');

  const made = (await compose(parent)).data;
  assert.deepEqual({ ...made, imageId: null }, { imageId: null, unchanged: false, frames: 2, empty: 0, over: 0, moved: 2 });
  assert.deepEqual(await cellColors(parent, made.imageId), [BLUE, YELLOW], 'lembar memakai potongan terbaru, bukan yang tadinya aktif');
  assert.deepEqual(await actives(subs), freshCrops.map((crop) => crop.id), 'gambar aktif sub dipindah ke potongan terbaru');
  assert.deepEqual((await findPanel(parent)).images.at(-1).composedOf.map((item) => item.imageId), freshCrops.map((crop) => crop.id));
  assert.deepEqual((await compose(parent)).data, { ...made, unchanged: true, moved: 0 }, 'tekan lagi: tidak berubah, tidak ada yang dipindah');
});

test('A1: potongan terbaru dinilai dari waktu lembarnya, bukan waktu potong: lembar lama yang dipotong belakangan tidak menang, juga sesudah kedua lembar dihapus', async () => {
  const { parent, subs } = await family(2);
  const older = addSheet(parent, subs, [RED, GREEN], '2026-11-27T10:00:00.000Z');
  const newer = addSheet(parent, subs, [BLUE, YELLOW], '2026-11-28T10:00:00.000Z');
  await store.copySheetToFrames(ID, parent, newer); // potongan lembar baru lebih dulu
  assert.deepEqual((await api('POST', inProject(`/panels/${parent}/images/${older}/crops`))).data.panelIds, subs); // lembar lama dipotong belakangan
  const olderCrops = await Promise.all(subs.map((id) => cropOfSheet(id, older)));
  const newerCrops = await Promise.all(subs.map((id) => cropOfSheet(id, newer)));
  assert.ok(olderCrops[0].createdAt >= newerCrops[0].createdAt, 'potongan lembar lama dibuat belakangan');
  assert.deepEqual((await findPanel(subs[0])).images.map((image) => image.id), [newerCrops[0].id, olderCrops[0].id], 'dan letaknya paling belakang di sub');
  assert.deepEqual(await actives(subs), newerCrops.map((crop) => crop.id), 'potong manual tidak menimpa potongan yang lebih baru');
  // Ay memilih potongan lama di sub pertama; tombol memindahkannya ke potongan lembar terbaru.
  await api('PATCH', inProject(`/panels/${subs[0]}`), { activeImageId: olderCrops[0].id });
  const made = (await compose(parent)).data;
  assert.deepEqual([made.unchanged, made.moved], [false, 1]);
  assert.deepEqual(await cellColors(parent, made.imageId), [BLUE, YELLOW]);
  assert.deepEqual(await actives(subs), newerCrops.map((crop) => crop.id));
  // Kedua lembar dihapus dari induk: urutannya tetap terbaca dari `cropOf.sheetAt` di potongan.
  for (const id of [older, newer]) assert.equal((await api('DELETE', inProject(`/panels/${parent}/images/${id}`))).status, 200);
  await api('PATCH', inProject(`/panels/${subs[1]}`), { activeImageId: olderCrops[1].id });
  const after = (await compose(parent)).data;
  assert.deepEqual([after.unchanged, after.moved, after.imageId], [true, 1, made.imageId]);
  assert.deepEqual(await actives(subs), newerCrops.map((crop) => crop.id));
});

test('A1 dan A2: hasil Tandai dan gambar yang dibuat di sub itu sendiri tetap dipakai, walau ada potongan dari lembar yang lebih baru', async () => {
  const { parent, subs } = await family(2);
  await store.copySheetToFrames(ID, parent, addSheet(parent, subs, [RED, GREEN], '2026-11-28T08:00:00.000Z'));
  const marked = addImage(subs[0], png(YELLOW), { extra: { taskType: 'mark', mark: { fromImageId: 'img_asal', decision: 'used', decidedAt: null, marks: [] } } });
  const own = addImage(subs[1], png(BLUE)); // generate di sub itu sendiri
  // Lembar yang lebih baru lagi dipotong otomatis: potongannya masuk sebagai versi, dua gambar aktif itu tidak diganti.
  const later = addSheet(parent, subs, [GREEN, RED], '2026-11-28T09:00:00.000Z');
  await store.copySheetToFrames(ID, parent, later);
  assert.ok(await cropOfSheet(subs[0], later), 'potongan lembar baru tetap masuk');
  assert.deepEqual(await actives(subs), [marked, own], 'potong otomatis tidak mengganti gambar aktif yang bukan potongan');
  const made = (await compose(parent)).data;
  assert.equal(made.moved, 0);
  assert.deepEqual(await cellColors(parent, made.imageId), [YELLOW, BLUE]);
  assert.deepEqual(await actives(subs), [marked, own]);
});

test('A2: potong otomatis menggantikan gambar aktif sub yang juga potongan; lembar baru jadi gambar aktif induk hanya bila gambar aktifnya kosong atau juga lembar', async () => {
  const { parent, subs } = await family(2);
  await store.copySheetToFrames(ID, parent, addSheet(parent, subs, [RED, GREEN], '2026-11-28T08:00:00.000Z'));
  const second = addSheet(parent, subs, [BLUE, YELLOW], '2026-11-28T09:00:00.000Z');
  await store.copySheetToFrames(ID, parent, second);
  const crops = await Promise.all(subs.map((id) => cropOfSheet(id, second)));
  assert.deepEqual(await actives(subs), crops.map((crop) => crop.id), 'potongan lembar baru menggantikan potongan lama sebagai gambar aktif');
  assert.equal((await findPanel(subs[0])).images.length, 2, 'potongan lama tetap ada sebagai versi');

  const live = () => store.findPanel(ID, parent).panel;
  const fromSubs = { subs: true };
  assert.equal(store.sheetActivates({ activeImageId: null, images: [] }, fromSubs), true, 'induk belum punya gambar aktif');
  assert.equal(store.sheetActivates(live(), fromSubs), true, 'gambar aktif induk juga lembar');
  assert.equal(store.sheetActivates(live(), {}), false, 'lembar lama (frame dari panel sejajar) tetap aturan lama');
  const plain = addImage(parent, png(RED));
  assert.equal(live().activeImageId, plain);
  assert.equal(store.sheetActivates(live(), fromSubs), false, 'gambar aktif bukan lembar (frame klip) tidak diganti');
  const composed = (await compose(parent)).data.imageId;
  assert.equal(live().activeImageId, composed);
  assert.equal(store.sheetActivates(live(), fromSubs), true, 'lembar susunan juga dihitung lembar');
});

test('B: rencana lembar Codex memilih grid dan kanvas bersama dan prompt menyebut bentuk frame (pratinjau saja, Codex tidak dijalankan)', async () => {
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const parent = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  const shots = (count, from = 0) => Array.from({ length: count }, (_, i) => ({ title: `Shot ${from + i + 1}`, prompt: `Shot ${from + i + 1}.` }));
  const preview = async () => (await api('POST', inProject('/generate/preview'), { panelIds: [parent] })).data.items[0];
  const layout = (item) => [item.storyboard.frames, item.storyboard.columns, item.storyboard.rows, item.parameters.aspectRatio];
  await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: shots(3), parentId: parent });
  await api('PATCH', inProject(`/panels/${parent}`), { model: 'codex' });

  const three = await preview();
  assert.equal(three.engine, 'codex');
  assert.equal(three.storyboard.subs, true);
  assert.deepEqual(layout(three), [3, 1, 3, '2:3'], '3 frame 16:9: 1 kolom x 3 baris di 1024 x 1536');
  assert.match(three.prompt, /Aspect ratio: 2:3 \(portrait\)/);

  await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: shots(3, 3), parentId: parent });
  const six = await preview();
  assert.deepEqual(layout(six), [6, 2, 3, '1:1'], '6 frame 16:9: 2 kolom x 3 baris di 1024 x 1024 (dulu 3 x 2 di 1536 x 1024, sel persegi)');
  // Baris pertama prompt lembar sesudah daftar acuan (pola tata letak, kontrak-aset.md 10.10).
  const head = six.composedPrompt.split('\n').find((line) => line.startsWith('One storyboard sheet image'));
  assert.match(head, /^One storyboard sheet image: a grid of 6 numbered frames, 2 columns by 3 rows, read left to right and top to bottom\./);
  assert.match(head, /Every frame is a separate shot of the same scene and one landscape 16:9 picture; all frames are the same size\./);
  assert.ok(!head.includes('thin even'), 'kalimat gutter lama tidak ada lagi');
  assert.match(six.prompt, /Aspect ratio: 1:1 \(square\)/);

  // Rasio sel mengikuti rasio panel induk: frame tegak tetap 3 kolom x 2 baris.
  await api('PATCH', inProject(`/panels/${parent}`), { aspectRatio: '9:16' });
  const tall = await preview();
  assert.deepEqual(layout(tall), [6, 3, 2, '1:1']);
  assert.match(tall.composedPrompt, /one portrait 9:16 picture/);
});

test('ditolak tanpa membuat lembar: panel tanpa sub, sub tanpa gambar, gambar sub bukan PNG (nomor pohon sub disebut), berkas hilang', async () => {
  const lone = (await family(0)).parent;
  const none = await compose(lone);
  assert.equal(none.status, 400);
  assert.match(none.data.error, /belum punya sub adegan/);

  const { parent, subs } = await family(4);
  const bare = await compose(parent);
  assert.equal(bare.status, 400);
  assert.match(bare.data.error, /Belum ada sub adegan yang punya gambar/);

  addImage(subs[0], png(RED));
  addImage(subs[1], Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]), { extension: 'jpg' });
  addImage(subs[2], Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]), { extension: 'webp' });
  const gone = addImage(subs[3], png(GREEN));
  fs.rmSync(path.join(imagesDir(), `${gone}.png`));
  const filesBefore = fs.readdirSync(imagesDir()).sort();
  const trashBefore = fs.readdirSync(trashDir()).sort();
  const bad = await compose(parent);
  assert.equal(bad.status, 400);
  const scene = (await project()).scenes.find((item) => item.panels.some((panel) => panel.id === parent));
  assert.equal(scene.panels[0].id, parent, 'induk panel pertama scene: nomor pohonnya 01');
  assert.equal(
    bad.data.error,
    'Lembar belum bisa disusun. Sub adegan 01.2: Berkas ini JPEG, bukan PNG. Sub adegan 01.3: Berkas ini WebP, bukan PNG. Sub adegan 01.4: berkas gambarnya tidak ada di folder proyek. Jadikan versi PNG yang bisa dibaca sebagai gambar aktif sub adegan itu, lalu coba lagi.',
  );
  assert.equal((await findPanel(parent)).images.length, 0, 'tidak ada lembar setengah jadi');
  assert.deepEqual(fs.readdirSync(imagesDir()).sort(), filesBefore);
  assert.deepEqual(fs.readdirSync(trashDir()).sort(), trashBefore);

  // PNG yang kepalanya sah tetapi isinya rusak: ditolak dengan nomor sub yang sama caranya.
  const { parent: other, subs: kids } = await family(1);
  const broken = png(RED);
  broken[broken.length - 20] ^= 0xff;
  addImage(kids[0], broken);
  const rusak = await compose(other);
  assert.equal(rusak.status, 400);
  assert.match(rusak.data.error, /^Lembar belum bisa disusun\. Sub adegan 01\.1: Berkas PNG rusak/);
  assert.equal((await findPanel(other)).images.length, 0);

  assert.equal((await compose('pn_000000000000')).status, 404);
});

test('tidak dipotong balik: rute potong dan salin menolak, antrean tidak memotongnya, Galeri tidak menawarkan potong atau pasang', async () => {
  const { parent, subs } = await family(2);
  addImage(subs[0], png(RED));
  addImage(subs[1], png(GREEN));
  const { imageId } = (await compose(parent)).data;
  const crops = await api('POST', inProject(`/panels/${parent}/images/${imageId}/crops`));
  assert.equal(crops.status, 400);
  assert.match(crops.data.error, /disusun dari gambar sub adegan, jadi tidak dipotong atau disalin balik/);
  const copies = await api('POST', inProject(`/panels/${parent}/images/${imageId}/sheet-copies`));
  assert.equal(copies.status, 400);
  assert.match(copies.data.error, /disusun dari gambar sub adegan/);
  await store.copySheetToFrames(ID, parent, imageId);
  const all = (await project()).scenes.flatMap((scene) => scene.panels);
  const byId = (id) => all.find((panel) => panel.id === id);
  assert.deepEqual(subs.map((id) => byId(id).images.length), [1, 1], 'sub tidak mendapat potongan atau salinan');
  const sheet = byId(parent).images.at(-1);
  const find = (id) => ({ panel: byId(id) });
  assert.deepEqual(cropTargets(sheet, find), []);
  assert.deepEqual(sheetTargets(byId(parent), sheet, find), []);
  // Lembar hasil generate dengan sub yang sama masih ditawarkan untuk dipotong.
  assert.equal(cropTargets({ ...sheet, composedOf: undefined }, find).length, 2);
});

test('balapan: gambar aktif sub berganti atau sub dihapus selagi lembar disusun ditolak tanpa lembar basi; dua permintaan serentak membuat satu lembar', async () => {
  const { parent, subs } = await family(3);
  addImage(subs[0], png(RED));
  const green = addImage(subs[1], png(GREEN));
  const filesBefore = fs.readdirSync(imagesDir()).length;
  const trashBefore = fs.readdirSync(trashDir()).length;
  const pending = store.composeSubSheet(ID, parent); // berhenti di pembacaan berkas pertama
  const blue = addImage(subs[0], png(BLUE)); // gambar aktif sub ke-1 berganti sebelum lembar tersimpan
  await assert.rejects(pending, /Gambar sub adegan berubah selagi lembar disusun/);
  assert.equal((await findPanel(parent)).images.length, 0);
  assert.equal(fs.readdirSync(imagesDir()).length, filesBefore + 1, 'hanya gambar baru sub; lembar basi tidak tinggal di images/');
  assert.equal(fs.readdirSync(trashDir()).length, trashBefore + 1, 'lembar basi dipindah ke trash/');

  // Sub ke-3 (tanpa gambar) dihapus selagi lembar disusun: jumlah sel berubah.
  const racing = store.composeSubSheet(ID, parent);
  await store.deletePanel(ID, subs[2]);
  await assert.rejects(racing, /Gambar sub adegan berubah selagi lembar disusun/);
  assert.equal((await findPanel(parent)).images.length, 0);

  const [a, b] = await Promise.all([compose(parent), compose(parent)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(a.data.imageId, b.data.imageId);
  assert.deepEqual([a.data.unchanged, b.data.unchanged].sort(), [false, true]);
  const panel = await findPanel(parent);
  assert.equal(panel.images.length, 1);
  assert.deepEqual(panel.images[0].composedOf, [{ panelId: subs[0], imageId: blue }, { panelId: subs[1], imageId: green }]);
});
