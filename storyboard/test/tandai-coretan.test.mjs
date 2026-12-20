// Tandai coretan (docs/kontrak-tandai.md bagian 14): validasi goresan, kotak pelingkup, tempel ber-mask, petunjuk area,
// dan logika layar. Fungsi murni, tanpa server, Codex, Topview, atau Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MARK_LIMITS,
  cropFor,
  maskBounds,
  maskBox,
  maskCoverage,
  maskGuide,
  maskProblem,
  maskShapeProblem,
  maskWeights,
  pasteMark,
  sideRange,
} from '../server/mark-image.mjs';
import {
  MARK_LIMITS as CLIENT_LIMITS,
  addStrokePoint,
  draftMode,
  draftProblems,
  markBody,
  markFromRecord,
  maskBoxFor,
  strokeLimitProblem,
} from '../public/js/tandai.js';
import { noise, solid } from './fixtures/tandai-proyek.mjs';

const [W, H] = [400, 300];
const EYES = { strokes: [{ points: [[150, 120], [175, 118], [200, 122]], radius: 10 }] };
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const brushed = (over = {}) => ({ strokes: [{ points: [[150, 120]], radius: 10, ...over }] });

test('bentuk coretan: field dikenal, bilangan bulat, jari-jari dan jumlah dalam batas', () => {
  assert.equal(maskShapeProblem(EYES), null);
  assert.equal(maskShapeProblem({ strokes: [{ points: [[0, 0]], radius: 8, erase: true }] }), null);
  for (const bad of [null, [], 'x', {}, { strokes: 'x' }, { strokes: [], extra: 1 }, { strokes: [null] }, { strokes: [[1, 2]] }]) {
    assert.ok(maskShapeProblem(bad), JSON.stringify(bad));
  }
  assert.match(maskShapeProblem({ strokes: [] }), /kosong/);
  for (const over of [{ points: [] }, { points: [[1]] }, { points: [[1.5, 2]] }, { points: [[-1, 2]] }, { points: [['1', 2]] }, { erase: 'ya' }, { warna: 'merah' }]) {
    assert.ok(maskShapeProblem(brushed(over)), JSON.stringify(over));
  }
  assert.match(maskShapeProblem(brushed({ radius: 7 })), /Jari-jari kuas harus bilangan bulat 8 sampai 96 px/);
  assert.match(maskShapeProblem(brushed({ radius: 97 })), /8 sampai 96/);
  assert.match(maskShapeProblem(brushed({ radius: 10.5 })), /8 sampai 96/);
  const many = { strokes: Array.from({ length: MARK_LIMITS.maskStrokesMax + 1 }, () => ({ points: [[10, 10]], radius: 8 })) };
  assert.match(maskShapeProblem(many), /paling banyak 100 goresan, ini 101/);
  const dense = { strokes: [{ points: Array.from({ length: MARK_LIMITS.maskPointsMax + 1 }, (_, i) => [i % 300, 5]), radius: 8 }] };
  assert.match(maskShapeProblem(dense), /paling banyak 4000 titik, ini 4001/);
});

test('kotak pelingkup: memuat semua goresan ditambah transisi, persegi, dijepit ke batas sisi dan ke dalam gambar', () => {
  // Batas goresan [140, 211) x [108, 133): lebar 71, ditambah 2 x 6 = 83, naik ke sisi terkecil 120, ruang dibagi rata.
  assert.deepEqual(maskBox(EYES, W, H), { box: { x: 116, y: 61, side: 120 } });
  // Di sudut gambar: digeser masuk, tidak keluar.
  assert.deepEqual(maskBox({ strokes: [{ points: [[0, 0]], radius: 8 }] }, W, H), { box: { x: 0, y: 0, side: 120 } });
  assert.deepEqual(maskBox({ strokes: [{ points: [[399, 299]], radius: 8 }] }, W, H), { box: { x: 280, y: 180, side: 120 } });
  // Lebar 118 + 2 x 6 = 130. Lebar 147 + 12 lewat batas 150, jadi sisi 150 (coretan tetap muat).
  assert.equal(maskBox({ strokes: [{ points: [[100, 100], [201, 100]], radius: 8 }] }, W, H).box.side, 130);
  assert.equal(maskBox({ strokes: [{ points: [[100, 100], [230, 100]], radius: 8 }] }, W, H).box.side, 150);
  assert.equal(maskBox({ strokes: [{ points: [[100, 100], [233, 100]], radius: 8 }] }, W, H).box.side, 150);
  assert.match(maskBox({ strokes: [{ points: [[10, 10], [300, 10]], radius: 8 }] }, W, H).problem, /terlalu lebar: 307 px, paling besar 150 px/);
  assert.match(maskBox({ strokes: [{ points: [[10, 10]], radius: 8, erase: true }] }, W, H).problem, /hanya berisi penghapus/);

  // Acak: kotak selalu sah dan semua piksel tercoret ada di dalamnya.
  let state = 7;
  const next = (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state % n;
  };
  for (let round = 0; round < 200; round += 1) {
    const strokes = Array.from({ length: 1 + next(3) }, () => ({
      points: Array.from({ length: 1 + next(4) }, () => [60 + next(90), 40 + next(90)]),
      radius: 8 + next(20),
    }));
    const mask = { strokes };
    const placed = maskBox(mask, W, H);
    if (placed.problem) continue;
    const { box } = placed;
    const range = sideRange(W, H);
    assert.ok(box.side >= range.min && box.side <= range.max && box.x >= 0 && box.y >= 0 && box.x + box.side <= W && box.y + box.side <= H, JSON.stringify(box));
    const big = { x: 0, y: 0, side: Math.max(W, H) };
    const all = maskBounds(mask, big);
    assert.ok(all.x0 >= box.x && all.y0 >= box.y && all.x1 <= box.x + box.side && all.y1 <= box.y + box.side, `${JSON.stringify(all)} di ${JSON.stringify(box)}`);
    // Layar menghitung kotak yang sama.
    assert.deepEqual(maskBoxFor(strokes, { w: W, h: H }, range), placed);
  }
});

test('masalah coretan untuk gambar ini: keluar gambar, terlalu lebar, kosong sesudah penghapus', () => {
  assert.equal(maskProblem(EYES, W, H), null);
  assert.match(maskProblem(brushed({ points: [[400, 10]] }), W, H), /keluar dari gambar/);
  assert.match(maskProblem({ strokes: [{ points: [[10, 10], [300, 10]], radius: 8 }] }, W, H), /terlalu lebar/);
  const erased = { strokes: [{ points: [[100, 100]], radius: 8 }, { points: [[100, 100]], radius: 20, erase: true }] };
  assert.match(maskProblem(erased, W, H), /kosong: semua goresan kuas sudah terhapus/);
  // Bentuk yang salah tetap dijawab lebih dulu.
  assert.equal(maskProblem({ strokes: [] }, W, H), 'Coretan tanda kosong. Coret dulu bagian yang mau diubah.');
});

test('cakupan: jarak ke ruas goresan, penghapus mengosongkan urut goresan', () => {
  const box = { x: 0, y: 0, side: 60 };
  const dot = maskCoverage({ strokes: [{ points: [[30, 30]], radius: 8 }] }, box);
  const at = (cover, x, y) => cover[y * box.side + x];
  assert.equal(at(dot, 30, 30), 1);
  assert.equal(at(dot, 38, 30), 1, 'tepat sejauh jari-jari');
  assert.equal(at(dot, 39, 30), 0);
  assert.equal(at(dot, 36, 36), 0, 'diagonal 8,5 px');
  const line = maskCoverage({ strokes: [{ points: [[10, 30], [50, 30]], radius: 8 }] }, box);
  assert.equal(at(line, 30, 22), 1);
  assert.equal(at(line, 30, 21), 0);
  const holed = maskCoverage({ strokes: [{ points: [[10, 30], [50, 30]], radius: 8 }, { points: [[30, 30]], radius: 8, erase: true }, { points: [[30, 30]], radius: 8 }] }, box);
  assert.equal(at(holed, 30, 30), 1, 'goresan sesudah penghapus mengisi lagi');
  const bitten = maskCoverage({ strokes: [{ points: [[10, 30], [50, 30]], radius: 8 }, { points: [[30, 30]], radius: 8, erase: true }] }, box);
  assert.equal(at(bitten, 30, 30), 0);
  assert.equal(at(bitten, 12, 30), 1);
});

/** Cakupan menurut rumus kontrak, diuji per piksel (cara hitung sebelum BUG-T1). */
function coverageByPixel(mask, box) {
  const out = new Uint8Array(box.side * box.side);
  for (const { points, radius, erase } of mask.strokes) {
    for (let k = 0; k < Math.max(1, points.length - 1); k += 1) {
      const [ax, ay] = points[k];
      const [bx, by] = points[Math.min(k + 1, points.length - 1)];
      const [dx, dy] = [bx - ax, by - ay];
      const length = dx * dx + dy * dy;
      for (let j = 0; j < box.side; j += 1) {
        for (let i = 0; i < box.side; i += 1) {
          const [px, py] = [box.x + i - ax, box.y + j - ay];
          const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
          const [ex, ey] = [px - t * dx, py - t * dy];
          if (ex * ex + ey * ey <= radius * radius) out[j * box.side + i] = erase ? 0 : 1;
        }
      }
    }
  }
  return out;
}

test('BUG-T1: cakupan per rentang baris sama persis dengan uji per piksel (acak, tegak, mendatar, titik tunggal, penghapus, tepi gambar)', () => {
  let state = 3;
  const next = (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state % n;
  };
  const fixed = [
    { strokes: [{ points: [[100, 50], [100, 200]], radius: 8 }, { points: [[30, 120], [260, 120]], radius: 17 }] },
    { strokes: [{ points: [[0, 0], [0, 0], [5, 3]], radius: 9 }, { points: [[399, 299]], radius: 96 }] },
    { strokes: [{ points: [[150, 120], [151, 121], [190, 160]], radius: 33 }, { points: [[160, 130], [161, 200]], radius: 11, erase: true }] },
  ];
  const random = Array.from({ length: 60 }, () => ({
    strokes: Array.from({ length: 1 + next(4) }, () => ({
      points: Array.from({ length: 1 + next(5) }, () => [next(W), next(H)]),
      radius: 8 + next(89),
      ...(next(4) === 0 ? { erase: true } : {}),
    })),
  }));
  let checked = 0;
  for (const mask of [...fixed, ...random]) {
    // Kotak di sekitar goresan pertama, juga yang menempel tepi gambar; tanpa syarat batas sisi supaya banyak bentuk teruji.
    const [x, y] = mask.strokes[0].points[0];
    for (const side of [120, 150]) {
      const box = { x: Math.max(0, Math.min(W - side, x - 60)), y: Math.max(0, Math.min(H - side, y - 60)), side };
      assert.deepEqual(maskCoverage(mask, box), coverageByPixel(mask, box), JSON.stringify({ mask, box }).slice(0, 200));
      checked += 1;
    }
  }
  assert.equal(checked, 126);
});

test('BUG-T1: coretan terbesar yang sah dihitung cepat dan langkah berikutnya memakai hasil yang sama', () => {
  const [w, h] = [1672, 941];
  const mask = { strokes: Array.from({ length: 100 }, (_, s) => ({ points: Array.from({ length: 40 }, (_, k) => [700 + ((k * 37 + s * 11) % 270), 300 + ((k * 53 + s * 7) % 270)]), radius: 96 })) };
  let started = performance.now();
  assert.equal(maskProblem(mask, w, h), null);
  const first = performance.now() - started;
  const { box } = maskBox(mask, w, h);
  started = performance.now();
  maskBounds(mask, box);
  maskWeights(mask, box, w, h);
  const again = performance.now() - started;
  // Batas longgar untuk mesin yang sibuk; angka terukur ada di bukti Tia (t1-ukur-*.txt).
  // Runner CI bersama lebih lambat dan waktunya naik turun, jadi batas waktu hanya dijaga di mesin pengembang.
  if (!process.env.CI) {
    assert.ok(first < 1000, `hitungan pertama ${Math.round(first)} ms`);
    assert.ok(again < 500, `langkah berikutnya ${Math.round(again)} ms`);
  }
  assert.equal(maskCoverage(mask, box), maskCoverage({ strokes: structuredClone(mask.strokes) }, box), 'isi sama, larik cache sama');
});

test('bobot tempel: 0 di luar coretan, naik bertahap dari tepi, 1 di dalam; tepi gambar bukan tepi coretan', () => {
  const big = { strokes: [{ points: [[200, 150]], radius: 40 }] };
  const { box } = maskBox(big, W, H);
  const weights = maskWeights(big, box, W, H);
  const cover = maskCoverage(big, box);
  const at = (x, y) => weights[(y - box.y) * box.side + (x - box.x)];
  for (let k = 0; k < weights.length; k += 1) if (!cover[k]) assert.equal(weights[k], 0);
  assert.equal(at(200, 150), 1);
  // Dari tepi kanan ke tengah: naik dan tidak pernah turun.
  const row = Array.from({ length: 41 }, (_, d) => at(240 - d, 150));
  assert.ok(row[0] > 0 && row[0] < 1, `piksel tercoret terluar ${row[0]}`);
  for (let d = 1; d < row.length; d += 1) assert.ok(row[d] >= row[d - 1], `naik di ${d}`);
  assert.equal(row[MARK_LIMITS.maskFeather], 1, 'penuh sejauh maskFeather piksel');
  const graded = [...weights].filter((value) => value > 0 && value < 1);
  assert.ok(new Set(graded.map((value) => value.toFixed(3))).size >= 3, 'lebih dari satu tingkat');

  // Coretan yang menyentuh tepi kiri gambar: kolom 0 berbobot penuh di baris tengah coretan.
  const edge = { strokes: [{ points: [[0, 150]], radius: 30 }] };
  const edgeBox = maskBox(edge, W, H).box;
  const edgeWeights = maskWeights(edge, edgeBox, W, H);
  assert.equal(edgeWeights[(150 - edgeBox.y) * edgeBox.side + 0], 1);
});

test('tempel ber-mask: di luar coretan identik byte dengan gambar asal, di dalam = hasil, tepinya bergradasi', () => {
  for (const channels of [3, 4]) {
    const source = noise(W, H, channels, 41);
    const color = channels === 4 ? [200, 50, 10, 255] : [200, 50, 10];
    const result = solid(1254, 1254, color);
    const { box } = maskBox(EYES, W, H);
    const crop = cropFor(box, W, H);
    const { image, seam } = pasteMark(source, result, box, crop, 'Codex', EYES);
    const cover = maskCoverage(EYES, box);
    const weights = maskWeights(EYES, box, W, H);
    let inside = 0;
    let graded = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const offset = (y * W + x) * channels;
        const local = x >= box.x && x < box.x + box.side && y >= box.y && y < box.y + box.side ? (y - box.y) * box.side + (x - box.x) : -1;
        const pixel = [...image.data.subarray(offset, offset + channels)];
        const before = [...source.data.subarray(offset, offset + channels)];
        if (local < 0 || !cover[local]) {
          assert.deepEqual(pixel, before, `${channels} saluran, di luar coretan (${x}, ${y})`);
          continue;
        }
        if (channels === 4) assert.equal(pixel[3], before[3], 'alfa tidak diubah');
        if (weights[local] === 1) {
          inside += 1;
          assert.deepEqual(pixel.slice(0, 3), [200, 50, 10], `di dalam (${x}, ${y})`);
        } else {
          graded += 1;
          const expected = [0, 1, 2].map((c) => Math.round(before[c] + (color[c] - before[c]) * weights[local]));
          assert.deepEqual(pixel.slice(0, 3), expected, `tepi (${x}, ${y})`);
        }
      }
    }
    assert.ok(inside > 0 && graded > 0, `${inside} penuh, ${graded} bergradasi`);
    assert.ok(seam.mean > 0 && seam.max > 0 && seam.max <= 255, JSON.stringify(seam));
  }
});

test('tanpa mask: tempel sama byte demi byte dengan versi sebelum coretan (sha256 dari HEAD ff2de6d)', () => {
  // Angka diambil dengan menjalankan pasteMark di `git show HEAD:storyboard/server/mark-image.mjs` pada masukan yang sama.
  const result = noise(1254, 1254, 3, 17);
  const cases = [
    [noise(W, H), { x: 100, y: 80, side: 120 }, 'ade8f2d771a9053a10de11fac25db074f2b8656c16ada568064b2c8b30cf4b12', { mean: 63.99, max: 147 }],
    [noise(W, H), { x: 0, y: 0, side: 150 }, 'b3a28aaf7b183e5856d32c23d4b4369af8194775038e3afbcc8aa873706eae44', { mean: 64.89, max: 151 }],
    [noise(W, H), { x: 250, y: 150, side: 150 }, 'eb1417f69c900bffc2ea7c3c674211b784fff75fab79a2edd8211b4116e627e3', { mean: 64.15, max: 152 }],
    [noise(W, H, 4, 5), { x: 133, y: 61, side: 141 }, '1d726dd5aaf0d16cd3a0532ccfe78590c745aa7a08abb9162e9dd1cb3ef52ff2', { mean: 63.97, max: 150 }],
  ];
  for (const [source, box, expected, seam] of cases) {
    const crop = cropFor(box, source.width, source.height);
    const pasted = pasteMark(source, result, box, crop);
    assert.equal(sha(pasted.image.data), expected, JSON.stringify(box));
    assert.deepEqual(pasted.seam, seam);
    assert.deepEqual(pasteMark(source, result, box, crop, 'Codex', null), pasted, 'mask null = tanpa mask');
  }
});

test('petunjuk area: potongan pada ukuran kirim, putih tepat di piksel tercoret, hitam di luar', () => {
  const { box } = maskBox(EYES, W, H);
  const crop = cropFor(box, W, H);
  const guide = maskGuide(EYES, box, crop);
  assert.deepEqual([guide.width, guide.height, guide.channels], [1024, 1024, 3]);
  const values = new Set(guide.data);
  assert.deepEqual([...values].sort((a, b) => a - b), [0, 255]);
  const cover = maskCoverage(EYES, box);
  const pixelOf = (u, v) => guide.data[(v * 1024 + u) * 3];
  const sourceAt = (index, start) => Math.floor(((index + 0.5) * crop.side) / 1024) + start;
  for (let v = 0; v < 1024; v += 7) {
    for (let u = 0; u < 1024; u += 7) {
      const [i, j] = [sourceAt(u, crop.x) - box.x, sourceAt(v, crop.y) - box.y];
      const covered = i >= 0 && j >= 0 && i < box.side && j < box.side && cover[j * box.side + i] === 1;
      assert.equal(pixelOf(u, v), covered ? 255 : 0, `(${u}, ${v})`);
    }
  }
});

// ---------- Logika layar (public/js/tandai.js) ----------

test('layar: batas coretan sama dengan server', () => {
  for (const key of ['brushRadiusMin', 'brushRadiusMax', 'maskFeather', 'maskStrokesMax', 'maskPointsMax']) assert.equal(CLIENT_LIMITS[key], MARK_LIMITS[key], key);
});

test('layar: titik goresan dibulatkan, dijepit ke gambar, dan titik yang terlalu rapat dilewati', () => {
  const natural = { w: W, h: H };
  let stroke = addStrokePoint({ points: [], radius: 12 }, { x: 10.4, y: -5 }, natural);
  assert.deepEqual(stroke.points, [[10, 0]]);
  const same = addStrokePoint(stroke, { x: 12, y: 1 }, natural);
  assert.equal(same, stroke, 'kurang dari seperempat jari-jari (3 px)');
  stroke = addStrokePoint(stroke, { x: 500, y: 400 }, natural);
  assert.deepEqual(stroke.points, [[10, 0], [399, 299]]);
  assert.equal(stroke.radius, 12);
});

test('layar: batas jumlah goresan dan titik sebelum dikirim', () => {
  const strokes = Array.from({ length: 99 }, () => ({ points: [[1, 1]], radius: 8 }));
  assert.equal(strokeLimitProblem(strokes, { points: [[1, 1]], radius: 8 }), null);
  assert.match(strokeLimitProblem([...strokes, strokes[0]], { points: [[1, 1]], radius: 8 }), /Paling banyak 100 goresan/);
  assert.match(strokeLimitProblem([{ points: Array(3999).fill([1, 1]), radius: 8 }], { points: [[1, 1], [2, 2]], radius: 8 }), /paling banyak 4000 titik/);
});

test('layar: badan kirim coretan tanpa box, badan kotak tidak berubah, Tandai lagi membawa coretan', () => {
  const base = { box: { x: 116, y: 61, side: 120 }, assetId: 'as_1', target: 'character', withOutfit: false, instruction: ' x ', note: null };
  assert.deepEqual(markBody('img_1', base), { imageId: 'img_1', marks: [{ box: base.box, assetId: 'as_1', scope: 'face', instruction: 'x' }] });
  assert.deepEqual(markBody('img_1', { ...base, mask: null }), markBody('img_1', base));
  assert.deepEqual(markBody('img_1', { ...base, mask: EYES }, 'gpt-image-2'), {
    imageId: 'img_1',
    model: 'gpt-image-2',
    marks: [{ mask: EYES, assetId: 'as_1', scope: 'face', instruction: 'x' }],
  });

  const record = { box: base.box, mask: EYES, assetId: 'as_1', scope: 'region', instruction: 'y' };
  const back = markFromRecord(record);
  assert.deepEqual(back.mask, EYES);
  assert.notEqual(back.mask.strokes[0].points, EYES.strokes[0].points, 'salinan, bukan rujukan rekaman');
  assert.equal('mask' in markFromRecord({ ...record, mask: undefined }), false, 'tanda kotak tetap tanpa field mask');
  assert.equal(draftMode({ mark: back }), 'coretan');
  assert.equal(draftMode({ mark: base }), 'kotak');
  assert.equal(draftMode({ mark: back, mode: 'kotak' }), 'kotak');
  assert.equal(draftMode(null), 'kotak');
});

test('layar: yang menahan kirim di mode Coretan', () => {
  const mark = { box: { x: 0, y: 0, side: 120 }, assetId: 'as_1', instruction: '' };
  assert.deepEqual(draftProblems(null, 'coretan'), ['Coret dulu bagian yang mau diubah di gambar.']);
  assert.deepEqual(draftProblems(mark, 'coretan'), ['Coret dulu bagian yang mau diubah di gambar.']);
  assert.deepEqual(draftProblems({ ...mark, mask: EYES }, 'coretan'), []);
  assert.deepEqual(draftProblems({ ...mark, mask: EYES, assetId: null }, 'coretan', 'terlalu lebar'), ['Tanda 1: pilih karakter atau asetnya.', 'terlalu lebar']);
  assert.deepEqual(draftProblems({ ...mark, mask: EYES }, 'coretan', 'terlalu lebar'), ['terlalu lebar']);
  // Mode Kotak tetap seperti sebelumnya.
  assert.deepEqual(draftProblems(null), ['Buat satu tanda di gambar dulu.']);
  assert.deepEqual(draftProblems(mark), []);
});
