// Tata letak lembar storyboard Codex (docs/kontrak-aset.md 10.9): susunan grid dan kanvas, teks prompt lembar, dan
// potong untuk susunan baru. Fungsi murni saja: tanpa server, Topview, atau Codex.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodePng, encodePng } from '../server/png.mjs';
import { cutRect, sheetCells } from '../server/sheet-crop.mjs';
import { sheetGrid, sheetLayout, sheetOf, sheetPanel } from '../server/plan.mjs';

// Tiga ukuran image_gen; sama dengan CODEX_CANVASES di server/codex-image.mjs (jalur itu diuji di lembar-susun.test.mjs).
const CANVASES = [
  { ratio: '1:1', width: 1024, height: 1024 },
  { ratio: '3:2', width: 1536, height: 1024 },
  { ratio: '2:3', width: 1024, height: 1536 },
];
const table = (frameRatio) => Array.from({ length: 9 }, (_, i) => Object.values(sheetLayout(i + 1, frameRatio, CANVASES)).join(' '));

test('susunan lembar Codex untuk frame 16:9: sel landscape di semua jumlah frame', () => {
  assert.deepEqual(table('16:9'), [
    '1 1 3:2', // 1 frame: 1536 x 1024
    '1 2 1:1', // 2 frame: 1 kolom x 2 baris di 1024 x 1024, sel 1024 x 512 (dulu 2 x 1, sel tegak 768 x 1024)
    '1 3 2:3', // 3 frame: 1 kolom x 3 baris di 1024 x 1536, sel 1024 x 512 (dulu 3 x 1, sel 512 x 1024)
    '2 2 3:2', // 4 frame: sel 768 x 512, tidak berubah
    '2 3 1:1', // 5 dan 6 frame: 2 kolom x 3 baris di 1024 x 1024, sel 512 x 341 (dulu 3 x 2, sel persegi 512 x 512)
    '2 3 1:1',
    '3 3 3:2', // 7 sampai 9 frame: sel 512 x 341, tidak berubah
    '3 3 3:2',
    '3 3 3:2',
  ]);
  // Rasio yang tidak terbaca dianggap 16:9, seperti sheetRatio.
  assert.deepEqual(table('auto'), table('16:9'));
});

test('susunan lembar Codex untuk frame 9:16 dan 1:1: sama dengan tabel lama, kecuali 3 frame 1:1', () => {
  assert.deepEqual(table('9:16'), ['1 1 2:3', '2 1 1:1', '3 1 3:2', '2 2 2:3', '3 2 1:1', '3 2 1:1', '3 3 2:3', '3 3 2:3', '3 3 2:3']);
  // 2 frame 1:1 tidak punya susunan yang cocok (sel 3:4 paling dekat); 3 frame memakai 2 x 2 dengan satu sel kosong,
  // bukan 3 x 1 bersel 512 x 1024.
  assert.deepEqual(table('1:1'), ['1 1 1:1', '2 1 3:2', '2 2 1:1', '2 2 1:1', '3 2 3:2', '3 2 3:2', '3 3 1:1', '3 3 1:1', '3 3 1:1']);
});

test('aturan pilih: yang rasio selnya cocok dulu, lalu frame terbesar; seri dimenangkan sel kosong paling sedikit', () => {
  // 2 frame 16:9: sel 1024 x 768 (1 x 2 di 1024 x 1536) memuat frame lebih besar, tetapi rasionya 4:3, di luar batas 1,2
  // kali; yang dipilih sel 1024 x 512.
  assert.deepEqual(sheetLayout(2, '16:9', CANVASES), { columns: 1, rows: 2, ratio: '1:1' });
  // 9 frame 16:9: 3 x 3 di 1536 x 1024 dan 2 x 5 di 1024 x 1536 memuat frame sama besar (512 x 288); 3 x 3 tanpa sel kosong.
  assert.deepEqual(sheetLayout(9, '16:9', CANVASES), { columns: 3, rows: 3, ratio: '3:2' });
  // Satu kanvas saja dan tidak ada sel yang cocok: dipilih yang rasionya terdekat (sel 1536 x 512, bukan 768 x 1024).
  assert.deepEqual(sheetLayout(2, '16:9', [CANVASES[1]]), { columns: 1, rows: 2, ratio: '3:2' });
  assert.deepEqual(sheetLayout(0, '16:9', CANVASES), { columns: 1, rows: 1, ratio: '3:2' }, 'tanpa frame tidak melempar galat');
});

const panel = (id, extra = {}) => ({ id, title: `Panel ${id}`, prompt: `Isi ${id}.`, assetIds: [], images: [], ...extra });

test('sheetOf: Codex memakai sheetLayout dan membawa rasio kanvas; Topview tetap tabel grid lama', () => {
  const panels = [panel('a', { storyboardSheet: true }), ...Array.from({ length: 6 }, (_, i) => panel(`a${i + 1}`, { parentId: 'a' }))];
  const codex = sheetOf({ panels }, panels[0], { frameRatio: '16:9', canvases: CANVASES });
  assert.deepEqual([codex.grid, codex.ratio], [{ columns: 2, rows: 3 }, '1:1']);
  assert.deepEqual([codex.info.columns, codex.info.rows, codex.info.frames, codex.info.subs], [2, 3, 6, true]);
  assert.match(codex.panel.prompt, /^One storyboard sheet image: a grid of 6 numbered frames, 2 columns by 3 rows/);
  const topview = sheetOf({ panels }, panels[0], { frameRatio: '16:9' });
  assert.deepEqual([topview.grid, topview.ratio], [sheetGrid(6), null]);
  assert.deepEqual([topview.info.columns, topview.info.rows], [3, 2]);
  assert.match(topview.panel.prompt, /3 columns by 2 rows/);
  assert.match(topview.panel.prompt, /one landscape 16:9 picture/, 'kalimat bentuk frame berlaku untuk dua jalur');
});

test('prompt lembar menyebut bentuk frame dari rasionya dan tidak lagi meminta gutter tipis rata', () => {
  const frames = [panel('a'), panel('b')];
  const head = (ratio) => sheetPanel(frames, { columns: 1, rows: 2 }, ratio).prompt.split('\n')[0];
  assert.equal(
    head('16:9'),
    'One storyboard sheet image: a grid of 2 numbered frames, 1 columns by 2 rows, read left to right and top to bottom. ' +
      'Every frame is a separate shot of the same scene and one landscape 16:9 picture; all frames are the same size. ' +
      'White gutters separate the frames: where a grid cell is not 16:9, the frame keeps its 16:9 shape and the rest of the cell stays white. ' +
      'Each frame has its frame number small in its top-left corner. Keep the same characters, wardrobe, and visual style in every frame. ' +
      'Every referenced character keeps exactly the face of their reference images in every frame, also in side views and small or blurred figures. ' +
      'Do not add extra people who look like a referenced character; a person without a reference image must look clearly different from every referenced character. ' +
      'No captions, titles, or any other text besides the frame numbers. No watermark.',
  );
  assert.match(head('9:16'), /and one portrait 9:16 picture; .* the frame keeps its 9:16 shape/);
  assert.match(head('1:1'), /and one square 1:1 picture;/);
  // Rasio yang tidak terbaca tidak disebut: tidak ada bentuk yang dikarang.
  for (const ratio of ['auto', null, undefined]) {
    assert.match(head(ratio), /Every frame is a separate shot of the same scene; all frames are the same size and shape, separated by white gutters\. Each frame has its frame number/);
    assert.ok(!/landscape|portrait|square/.test(head(ratio)));
  }
  for (const ratio of ['16:9', '9:16', '1:1', 'auto']) assert.ok(!head(ratio).includes('thin even'), `tanpa "thin even" untuk ${ratio}`);
  assert.deepEqual(sheetPanel(frames, { columns: 1, rows: 2 }, '16:9').prompt.split('\n').slice(1), ['Frame 1 (Panel a): Isi a.', 'Frame 2 (Panel b): Isi b.']);
});

// ---------- Potong untuk susunan baru ----------

/**
 * Lembar sintetis `width` x `height` berlatar putih: frame ke-n berasio `ratio` di tengah sel grid-nya, berjarak
 * paling sedikit `pad` piksel dari tepi sel, tiap frame satu warna. Hasil: `{ image, boxes }`.
 */
function sheetWith({ width, height, columns, rows, frames, ratio, pad }) {
  const data = Buffer.alloc(width * height * 3, 255);
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  const frameWidth = Math.floor(Math.min(cellWidth - 2 * pad, (cellHeight - 2 * pad) * ratio));
  const frameHeight = Math.round(frameWidth / ratio);
  const boxes = Array.from({ length: frames }, (_, index) => ({
    x: Math.round((index % columns) * cellWidth + (cellWidth - frameWidth) / 2),
    y: Math.round(Math.floor(index / columns) * cellHeight + (cellHeight - frameHeight) / 2),
    width: frameWidth,
    height: frameHeight,
    color: [30 + index * 22, 190 - index * 18, 70 + index * 17], // sampai 9 frame tetap di 0..255 dan bukan putih
  }));
  for (const box of boxes) {
    for (let y = box.y; y < box.y + box.height; y += 1) {
      for (let x = box.x; x < box.x + box.width; x += 1) data.set(box.color, (y * width + x) * 3);
    }
  }
  return { image: { width, height, channels: 3, data }, boxes };
}

/** Kotak hasil sheetCells sama persis dengan kotak frame yang digambar, dan isi potongannya satu warna. */
function assertCut(layout, label) {
  const { image, boxes } = sheetWith(layout);
  const { cells, approx } = sheetCells(image, layout);
  assert.equal(approx, false, `${label}: gutter ditemukan`);
  assert.deepEqual(cells, boxes.map(({ x, y, width, height }) => ({ x, y, width, height })), label);
  boxes.forEach((box, index) => {
    const piece = decodePng(encodePng(cutRect(image, cells[index])));
    for (let i = 0; i < piece.data.length; i += 3) {
      if (piece.data[i] !== box.color[0] || piece.data[i + 1] !== box.color[1] || piece.data[i + 2] !== box.color[2]) assert.fail(`${label}: frame ${index + 1} berisi piksel selain warnanya`);
    }
  });
  return boxes;
}

test('potong 2 kolom x 3 baris berisi 5 frame 16:9 di 1024 x 1024: pita putih tebal antarbaris terbuang, sel ke-6 yang kosong tidak ikut', () => {
  const layout = { width: 1024, height: 1024, columns: 2, rows: 3, frames: 5, ratio: 16 / 9, pad: 8 };
  const boxes = assertCut(layout, 'jarak tepi 8 px');
  // Sel 512 x 341 lebih tinggi daripada frame 16:9 (496 x 279), jadi antarbaris ada pita putih lebih dari 60 px,
  // sedangkan gutter antarkolom hanya 16 px.
  assert.deepEqual([boxes[0].width, boxes[0].height, boxes[1].x - (boxes[0].x + boxes[0].width)], [496, 279, 16]);
  assert.ok(boxes[2].y - (boxes[0].y + boxes[0].height) > 60);
  assert.equal(boxes.length, 5);
  // Model yang memberi jarak lebih lebar (14 px) masih terpotong tepat.
  assertCut({ ...layout, pad: 14 }, 'jarak tepi 14 px');
  assertCut({ ...layout, frames: 6 }, '6 frame');
});

test('potong 1 kolom: 2 baris di 1024 x 1024 dan 3 baris di 1024 x 1536, frame 16:9 di sel 2:1 dengan pita putih kiri kanan', () => {
  const two = assertCut({ width: 1024, height: 1024, columns: 1, rows: 2, frames: 2, ratio: 16 / 9, pad: 8 }, '1 x 2');
  // Sel 1024 x 512 lebih lebar daripada frame 16:9: pita putih 72 px di kiri dan 71 px di kanan terbuang.
  assert.deepEqual([two[0].x, two[0].width, two[0].height], [72, 881, 496]);
  assertCut({ width: 1024, height: 1536, columns: 1, rows: 3, frames: 3, ratio: 16 / 9, pad: 8 }, '1 x 3');
});

test('potong susunan yang tidak berubah (2 x 2 dan 3 x 3 di 1536 x 1024) dengan frame 16:9 di sel 3:2, termasuk 7 frame', () => {
  assertCut({ width: 1536, height: 1024, columns: 2, rows: 2, frames: 4, ratio: 16 / 9, pad: 8 }, '2 x 2');
  assertCut({ width: 1536, height: 1024, columns: 3, rows: 3, frames: 9, ratio: 16 / 9, pad: 6 }, '3 x 3');
  assertCut({ width: 1536, height: 1024, columns: 3, rows: 3, frames: 7, ratio: 16 / 9, pad: 6 }, '3 x 3 berisi 7 frame');
});

test('batas pemotong: tepi putih di sisi luar lembar dibuang paling banyak 15% bentang, lebih dari itu tersisa di potongan', () => {
  // Frame jauh lebih kecil daripada selnya (jarak 40 px di sel 512 x 341): tepi atas baris pertama melebihi 15% bentang
  // dari tepi lembar sampai gutter pertama, jadi potongan baris pertama masih membawa beberapa baris putih.
  const { image, boxes } = sheetWith({ width: 1024, height: 1024, columns: 2, rows: 3, frames: 6, ratio: 16 / 9, pad: 40 });
  const { cells } = sheetCells(image, { frames: 6, columns: 2, rows: 3 });
  const limit = Math.floor((boxes[0].y + boxes[0].height) * 0.15);
  assert.ok(boxes[0].y > limit, `tepi atas ${boxes[0].y} px, batas ${limit} px`);
  assert.equal(cells[0].y, limit);
  assert.deepEqual([cells[2].y, cells[2].height], [boxes[2].y, boxes[2].height], 'baris tengah tetap tepat: gutter di kedua sisinya terbuang utuh');
  assert.deepEqual([cells[0].x, cells[0].width], [boxes[0].x, boxes[0].width], 'tepi kiri 40 px masih di dalam batas');
});
