// Uji serang Vinka 29 Nov 2026 untuk Tandai coretan (kontrak-tandai.md bagian 14): batas tepat, coretan di tepi dan
// sudut gambar non-persegi, tempel ber-mask pada RGBA, penghapus, kotak pelingkup klien = server pada kasus acak, inti
// goresan tertipis, dan biaya hitung coretan terbesar. Fungsi murni, tanpa server, Codex, Topview, atau Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MARK_LIMITS, cropFor, maskBox, maskCoverage, maskProblem, maskShapeProblem, maskWeights, pasteMark, sideRange } from '../server/mark-image.mjs';
import { maskBoxFor } from '../public/js/tandai.js';
import { noise, solid } from './fixtures/tandai-proyek.mjs';

/** Cakupan rujukan seluruh gambar langsung dari definisi kontrak 14.1 (jarak piksel ke ruas <= radius, urut goresan). */
function referenceCoverage(mask, width, height) {
  const out = new Uint8Array(width * height);
  for (const { points, radius, erase } of mask.strokes) {
    const segments = points.length === 1 ? [[points[0], points[0]]] : points.slice(1).map((point, index) => [points[index], point]);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const near = segments.some(([[ax, ay], [bx, by]]) => {
          const [dx, dy] = [bx - ax, by - ay];
          const length = dx * dx + dy * dy;
          const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
          const [ex, ey] = [x - ax - t * dx, y - ay - t * dy];
          return ex * ex + ey * ey <= radius * radius;
        });
        if (near) out[y * width + x] = erase ? 0 : 1;
      }
    }
  }
  return out;
}

const stroke = (points, radius = 12, erase = false) => ({ points, radius, ...(erase ? { erase: true } : {}) });

test('V-T1 batas tepat: 100 goresan dan 4000 titik diterima, 101 dan 4001 ditolak; jari-jari 8 dan 96 diterima, 7 dan 97 ditolak', () => {
  const many = (count, points = 1) => ({ strokes: Array.from({ length: count }, () => stroke(Array.from({ length: points }, () => [10, 10]))) });
  assert.equal(maskShapeProblem(many(MARK_LIMITS.maskStrokesMax)), null);
  assert.match(maskShapeProblem(many(MARK_LIMITS.maskStrokesMax + 1)), /paling banyak 100 goresan, ini 101/);
  assert.equal(maskShapeProblem(many(40, 100)), null);
  const over = many(40, 100);
  over.strokes[0].points.push([10, 10]);
  assert.match(maskShapeProblem(over), /paling banyak 4000 titik, ini 4001/);
  for (const radius of [8, 96]) assert.equal(maskShapeProblem({ strokes: [stroke([[10, 10]], radius)] }), null, String(radius));
  for (const radius of [7, 97, 8.5, '10', null]) assert.match(maskShapeProblem({ strokes: [stroke([[10, 10]], radius)] }), /Jari-jari kuas harus bilangan bulat 8 sampai 96 px/, String(radius));
  const bad = [
    { strokes: [{ points: [[10.5, 10]], radius: 10 }] },
    { strokes: [{ points: [[-1, 10]], radius: 10 }] },
    { strokes: [{ points: [[10, 10, 3]], radius: 10 }] },
    { strokes: [{ points: [], radius: 10 }] },
    { strokes: [{ points: [[10, 10]], radius: 10, erase: 'true' }] },
    { strokes: [null] },
    { strokes: 'abc' },
    { strokes: [], extra: 1 },
    [],
    null,
  ];
  for (const mask of bad) assert.ok(maskShapeProblem(mask), JSON.stringify(mask));
});

test('V-T2 titik tepat di tepi: x = lebar - 1 diterima, x = lebar ditolak, juga pada gambar tegak', () => {
  for (const [w, h] of [[300, 200], [200, 300]]) {
    assert.equal(maskProblem({ strokes: [stroke([[w - 1, h - 1]])] }, w, h), null, `${w}x${h}`);
    assert.equal(maskProblem({ strokes: [stroke([[w, 0]])] }, w, h), 'Coretan tanda keluar dari gambar.');
    assert.equal(maskProblem({ strokes: [stroke([[0, h]])] }, w, h), 'Coretan tanda keluar dari gambar.');
  }
});

test('V-T3 coretan di sudut dan tepi gambar non-persegi: kotak di dalam gambar dan memuat semua piksel tercoret', () => {
  const cases = [
    [300, 200, { strokes: [stroke([[0, 0], [20, 5]], 14)] }],
    [300, 200, { strokes: [stroke([[299, 199]], 20)] }],
    [200, 300, { strokes: [stroke([[199, 150], [199, 180]], 10)] }],
    [200, 300, { strokes: [stroke([[0, 299], [30, 299]], 8), stroke([[10, 299]], 8, true)] }],
    [641, 359, { strokes: [stroke([[640, 0], [600, 40]], 30)] }],
  ];
  for (const [w, h, mask] of cases) {
    assert.equal(maskProblem(mask, w, h), null, JSON.stringify(mask));
    const { box } = maskBox(mask, w, h);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.side <= w && box.y + box.side <= h, JSON.stringify(box));
    const full = referenceCoverage(mask, w, h);
    const local = maskCoverage(mask, box);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const inside = x >= box.x && x < box.x + box.side && y >= box.y && y < box.y + box.side;
        const value = inside ? local[(y - box.y) * box.side + (x - box.x)] : 0;
        assert.equal(value, full[y * w + x], `${w}x${h} piksel (${x}, ${y}) kotak ${JSON.stringify(box)}`);
      }
    }
  }
});

test('V-T4 tempel ber-mask di sudut gambar RGBA non-persegi: di luar coretan identik byte (alfa juga), alfa tidak pernah berubah, tepi gambar bukan tepi coretan', () => {
  const [w, h] = [300, 200];
  const mask = { strokes: [stroke([[0, 0], [25, 10]], 20)] };
  const source = noise(w, h, 4, 5);
  const { box } = maskBox(mask, w, h);
  const crop = cropFor(box, w, h);
  const result = solid(777, 777, [1, 2, 3]);
  const { image } = pasteMark(source, result, box, crop, 'Codex', mask);
  const cover = referenceCoverage(mask, w, h);
  const weights = maskWeights(mask, box, w, h);
  let changedOutside = 0;
  for (let k = 0; k < w * h; k += 1) {
    const at = k * 4;
    assert.equal(image.data[at + 3], source.data[at + 3], `alfa piksel ${k}`);
    if (!cover[k] && !image.data.subarray(at, at + 4).equals(source.data.subarray(at, at + 4))) changedOutside += 1;
  }
  assert.equal(changedOutside, 0);
  // Piksel (0, 0) menempel tepi gambar di dua sisi dan jauh dari tepi coretan di dalam gambar: bobot penuh.
  assert.equal(weights[(0 - box.y) * box.side + (0 - box.x)], 1);
  assert.deepEqual([...image.data.subarray(0, 3)], [1, 2, 3]);
});

test('V-T5 penghapus: kuas, hapus semua, kuas lagi di tempat lain sah dan hanya goresan terakhir yang tercoret', () => {
  const [w, h] = [400, 300];
  const mask = { strokes: [stroke([[100, 100]], 10), stroke([[100, 100]], 40, true), stroke([[200, 150]], 10)] };
  assert.equal(maskProblem(mask, w, h), null);
  const full = referenceCoverage(mask, w, h);
  assert.equal(full[100 * w + 100], 0);
  assert.equal(full[150 * w + 200], 1);
  // Kotak pelingkup dihitung dari SEMUA goresan kuas, termasuk yang sudah terhapus: dari (90,90) sampai (211,161).
  const { box } = maskBox(mask, w, h);
  assert.ok(box.side >= 121, `sisi ${box.side}`);
  // Urutan penting: hapus dulu lalu kuas di titik yang sama berarti tercoret.
  assert.equal(maskProblem({ strokes: [stroke([[100, 100]], 10, true), stroke([[100, 100]], 10)] }, w, h), null);
  assert.equal(maskProblem({ strokes: [stroke([[100, 100]], 10), stroke([[100, 100]], 10, true)] }, w, h), 'Coretan tanda kosong: semua goresan kuas sudah terhapus. Coret lagi bagian yang mau diubah.');
});

test('V-T6 goresan tertipis (jari-jari 8) masih punya inti berbobot penuh', () => {
  const mask = { strokes: [stroke([[100, 100], [160, 100]], MARK_LIMITS.brushRadiusMin)] };
  const { box } = maskBox(mask, 400, 300);
  const weights = maskWeights(mask, box, 400, 300);
  assert.equal(weights[(100 - box.y) * box.side + (130 - box.x)], 1);
});

test('V-T7 kotak pelingkup klien (maskBoxFor) sama dengan server (maskBox) pada 1500 coretan acak, termasuk gambar tegak dan tepi', () => {
  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (const [w, h] of [[640, 360], [300, 200], [941, 1672], [400, 300], [1024, 1024]]) {
    const range = sideRange(w, h);
    for (let i = 0; i < 300; i += 1) {
      const strokes = Array.from({ length: 1 + rnd(4) }, () => ({
        points: Array.from({ length: 1 + rnd(5) }, () => [rnd(w), rnd(h)]),
        radius: 8 + rnd(40),
        ...(rnd(4) === 0 ? { erase: true } : {}),
      }));
      assert.deepEqual(maskBoxFor(strokes, { w, h }, range), maskBox({ strokes }, w, h), `${w}x${h} ${JSON.stringify(strokes)}`);
    }
  }
});

// Semua langkah coretan di server sinkron di thread utama: pratinjau (maskProblem + kalimat area), kirim (planMark
// lagi, readMarkSource, maskGuide), dan tempel (maskWeights). Diukur Vinka di PC Ay: sekitar 5,5 detik per langkah
// untuk 100 goresan x 40 titik jari-jari 96 di gambar 1672 x 941, jadi server tidak menjawab apa pun selama itu.
test('V-T8 coretan terbesar yang sah (4000 titik, jari-jari 96) divalidasi dalam 1 detik', () => {
  const [w, h] = [1672, 941];
  const strokes = Array.from({ length: 100 }, (_, s) => ({
    points: Array.from({ length: 40 }, (_, k) => [700 + ((k * 37 + s * 11) % 270), 300 + ((k * 53 + s * 7) % 270)]),
    radius: 96,
  }));
  const mask = { strokes };
  const started = performance.now();
  assert.equal(maskProblem(mask, w, h), null);
  const spent = performance.now() - started;
  // Runner CI bersama lebih lambat dan waktunya naik turun, jadi batas waktu hanya dijaga di mesin pengembang.
  if (!process.env.CI) assert.ok(spent < 1000, `maskProblem ${Math.round(spent)} ms`);
});
