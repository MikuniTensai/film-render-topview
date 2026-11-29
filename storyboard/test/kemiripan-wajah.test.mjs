// Aturan cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md): pemetaan persen, label, wajah tidak terukur, Karakter
// yang diukur, dan langkah murni mesin ukur. Tanpa model dan tanpa jaringan; satu tes di akhir memakai model asli dan
// dilewati bila bobotnya belum diunduh (`npm run model:wajah`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DETECTION_MIN,
  OTHER_BELOW,
  PERCENT_ANCHORS,
  PROFILE_FROM,
  SIDE_MIN,
  SIMILAR_FROM,
  UNSURE_FROM,
  faceProblem,
  scoreImage,
  scoreRegion,
  similarityPercent,
  similarityStatus,
  similarityTargets,
} from '../server/face-score.mjs';
import { alignFace, alignMatrix, createEngine, decodeImage, decodeYunet, facing, mergeScales, nms, resize, roundEven, toPlanes } from '../server/face-engine.mjs';
import { FACE_MODELS } from '../server/face-models.mjs';
import { encodePng } from '../server/png.mjs';
import { cutRect } from '../server/sheet-crop.mjs';
import { SIMILARITY_LABEL, similarityCharacterIds, similarityFailure, similarityRow } from '../public/js/kemiripan.js';

const face = (scores, extra = {}) => ({ det: 0.95, side: 120, facing: 0.05, frame: null, scores, ...extra });

// ---------- Persen dan label ----------

test('persen: titik jangkar Nisa, lurus di antaranya, rata di luar ujung', () => {
  assert.deepEqual(PERCENT_ANCHORS, [[0.1, 5], [0.36, 50], [0.45, 70], [0.62, 90], [0.75, 99]]);
  for (const [score, percent] of PERCENT_ANCHORS) assert.equal(similarityPercent(score), percent);
  assert.equal(similarityPercent(-0.2), 5);
  assert.equal(similarityPercent(0), 5);
  assert.equal(similarityPercent(0.9), 99);
  assert.equal(similarityPercent(1), 99);
  assert.equal(similarityPercent(0.23), 28); // tengah 0,10 dan 0,36: 5 + 0,5 x 45 = 27,5
  assert.equal(similarityPercent(0.405), 60); // tengah 0,36 dan 0,45
  assert.equal(similarityPercent(0.535), 80); // tengah 0,45 dan 0,62
});

test('persen tidak pernah turun saat skor naik, dan tidak pernah 0 atau 100', () => {
  let last = 0;
  for (let score = -1; score <= 1.0001; score += 0.001) {
    const percent = similarityPercent(score);
    assert.ok(percent >= last, `turun di skor ${score}`);
    assert.ok(percent >= 5 && percent <= 99);
    last = percent;
  }
});

test('label memakai ambang uji: mirip dari 0,45, ragu dari 0,36, sisanya tidak mirip', () => {
  assert.deepEqual([SIMILAR_FROM, UNSURE_FROM], [0.45, 0.36]);
  assert.equal(similarityStatus(0.45), 'mirip');
  assert.equal(similarityStatus(0.4499), 'ragu');
  assert.equal(similarityStatus(0.36), 'ragu');
  assert.equal(similarityStatus(0.3599), 'tidak-mirip');
  assert.equal(similarityStatus(-0.1), 'tidak-mirip');
});

// ---------- Tidak terukur ----------

test('wajah tidak terukur: deteksi lemah, sisi di bawah 40 px, atau menyamping', () => {
  assert.deepEqual([DETECTION_MIN, SIDE_MIN, PROFILE_FROM], [0.8, 40, 0.5]);
  assert.equal(faceProblem({ det: 0.8, side: 40, facing: 0.49 }), null);
  assert.equal(faceProblem({ det: 0.79, side: 200, facing: 0 }), 'deteksi-lemah');
  assert.equal(faceProblem({ det: 0.95, side: 39.9, facing: 0 }), 'wajah-kecil');
  assert.equal(faceProblem({ det: 0.95, side: 200, facing: 0.5 }), 'menyamping');
  assert.equal(faceProblem({ det: 0.5, side: 10, facing: 3 }), 'deteksi-lemah'); // sebab pertama yang disebut
});

test('tidak terukur bukan 0%: tanpa skor dan tanpa persen, dengan sebabnya', () => {
  const none = scoreRegion([], ['a'], { a: null });
  assert.deepEqual(none, [{ assetId: 'a', status: 'tidak-terukur', reason: 'tanpa-wajah' }]);
  const small = scoreRegion([face({ a: 0.9 }, { side: 30 })], ['a'], { a: null });
  assert.deepEqual(small, [{ assetId: 'a', status: 'tidak-terukur', reason: 'wajah-kecil' }]);
  const weak = scoreRegion([face({ a: 0.9 }, { det: 0.72 }), face({ a: 0.9 }, { det: 0.75, side: 20 })], ['a'], { a: null });
  assert.equal(weak[0].reason, 'deteksi-lemah');
  const profile = scoreRegion([face({ a: 0.2 }, { facing: 2.5 })], ['a'], { a: null });
  assert.equal(profile[0].reason, 'menyamping');
  for (const [item] of [none, small, weak, profile]) assert.ok(!('score' in item) && !('percent' in item));
});

test('acuan yang tidak terbaca: Karakter itu tidak terukur dengan sebab acuannya', () => {
  const [item] = scoreRegion([face({})], ['a'], { a: 'Tidak ada wajah menghadap kamera yang terbaca di detail wajah.' });
  assert.deepEqual(item, { assetId: 'a', status: 'tidak-terukur', reason: 'acuan', detail: 'Tidak ada wajah menghadap kamera yang terbaca di detail wajah.' });
});

// ---------- Nilai per Karakter ----------

test('satu wajah untuk satu Karakter: pasangan berskor tertinggi dipasangkan dulu', () => {
  const faces = [face({ vinka: 0.3, yusuf: 0.25 }), face({ vinka: 0.1, yusuf: 0.62 })];
  assert.deepEqual(scoreRegion(faces, ['vinka', 'yusuf'], { vinka: null, yusuf: null }), [
    { assetId: 'vinka', status: 'tidak-mirip', score: 0.3, percent: 40 },
    { assetId: 'yusuf', status: 'mirip', score: 0.62, percent: 90 },
  ]);
  // Satu wajah, dua Karakter: wajah itu hanya dihitung untuk yang paling cocok.
  assert.deepEqual(scoreRegion([face({ vinka: 0.5, yusuf: 0.47 })], ['vinka', 'yusuf'], { vinka: null, yusuf: null }), [
    { assetId: 'vinka', status: 'mirip', score: 0.5, percent: 76 },
    { assetId: 'yusuf', status: 'tidak-terukur', reason: 'tanpa-pasangan' },
  ]);
});

test('wajah tidak terukur tidak ikut dipasangkan walau skornya tinggi', () => {
  const faces = [face({ a: 0.9 }, { side: 20 }), face({ a: 0.4 })];
  assert.deepEqual(scoreRegion(faces, ['a'], { a: null }), [{ assetId: 'a', status: 'ragu', score: 0.4, percent: 59 }]);
});

test('Karakter yang tidak kebagian wajah: sebabnya wajah tidak terukur yang ada, bukan "lebih cocok dengan Karakter lain"', () => {
  // Satu wajah depan cocok dengan a; wajah kedua menyamping, mungkin milik b.
  const faces = [face({ a: 0.7, b: 0.1 }), face({ a: 0.2, b: 0.3 }, { facing: 1.4 })];
  assert.deepEqual(scoreRegion(faces, ['a', 'b'], { a: null, b: null })[1], { assetId: 'b', status: 'tidak-terukur', reason: 'menyamping' });
});

test('wajah orang lain (foto di layar, figuran) tidak dihitung sebagai Karakter yang tidak mirip', () => {
  assert.equal(OTHER_BELOW, 0.15);
  const refs = { yusuf: null, siswandi: null };
  // Close-up foto di monitor: satu-satunya wajah bukan Karakter panel itu (data Ay: skor 0,05 ke Yusuf).
  assert.deepEqual(scoreRegion([face({ yusuf: 0.0505 })], ['yusuf'], refs), [{ assetId: 'yusuf', status: 'tidak-terukur', reason: 'wajah-lain' }]);
  // Yusuf terukur, wajah kedua adalah foto di monitor: Siswandi tidak terukur, bukan "tidak mirip -0,03".
  assert.deepEqual(scoreRegion([face({ yusuf: 0.5287, siswandi: 0.34 }), face({ yusuf: 0.08, siswandi: -0.0318 })], ['yusuf', 'siswandi'], refs), [
    { assetId: 'yusuf', status: 'mirip', score: 0.5287, percent: 79 },
    { assetId: 'siswandi', status: 'tidak-terukur', reason: 'wajah-lain' },
  ]);
  // Satu wajah orang lain, dua Karakter: keduanya "wajah lain", bukan "lebih cocok dengan Karakter lain".
  assert.deepEqual(scoreRegion([face({ yusuf: 0.02, siswandi: -0.05 })], ['siswandi', 'yusuf'], refs).map((item) => item.reason), ['wajah-lain', 'wajah-lain']);
  // Tepat di batas tetap dinilai: Karakter yang bergeser di data uji paling rendah 0,21.
  assert.equal(scoreRegion([face({ yusuf: 0.15 })], ['yusuf'], refs)[0].status, 'tidak-mirip');
  assert.equal(scoreRegion([face({ yusuf: 0.1499 })], ['yusuf'], refs)[0].reason, 'wajah-lain');
  // Ada wajah tidak terukur yang mungkin miliknya: sebab itu yang disebut, seperti sebelumnya.
  assert.equal(scoreRegion([face({ siswandi: -0.24 }), face({ siswandi: 0.4 }, { facing: 0.67 })], ['siswandi'], refs)[0].reason, 'menyamping');
});

test('lembar storyboard: nilai per frame; ringkasan berisi terlemah, terbaik, dan jumlah frame terukur', () => {
  const targets = { characterIds: ['a', 'b'], frames: [
    { frame: 1, panelId: 'pn_1', characterIds: ['a'] },
    { frame: 2, panelId: 'pn_2', characterIds: [] },
    { frame: 3, panelId: 'pn_3', characterIds: ['a', 'b'] },
  ] };
  const faces = [face({ a: 0.7, b: 0.1 }, { frame: 1 }), face({ a: 0.38, b: 0.2 }, { frame: 3 }), face({ a: 0.9, b: 0.9 }, { frame: null })];
  const record = scoreImage({ faces, references: { a: null, b: null } }, targets);
  assert.equal(record.faces, 3);
  assert.deepEqual(record.frames.map((item) => item.frame), [1, 3]); // frame tanpa Karakter tidak ditulis
  assert.deepEqual(record.frames[0].characters, [{ assetId: 'a', status: 'mirip', score: 0.7, percent: 96 }]);
  assert.deepEqual(record.frames[1].characters, [
    { assetId: 'a', status: 'ragu', score: 0.38, percent: 54 },
    { assetId: 'b', status: 'tidak-terukur', reason: 'tanpa-pasangan' },
  ]);
  assert.deepEqual(record.characters, [
    { assetId: 'a', status: 'ragu', score: 0.38, percent: 54, frame: 3, best: { score: 0.7, percent: 96, frame: 1 }, measured: 2, expected: 2 },
    { assetId: 'b', status: 'tidak-terukur', reason: 'tanpa-pasangan', measured: 0, expected: 1 },
  ]);
});

test('ringkasan lembar: frame tidak terukur tidak menurunkan label, dan sebab yang berbeda per frame disebut begitu', () => {
  // Bentuk data Ay (img_f756fb01dddc): Siswandi 0,82 di frame 6, wajah kecil di frame 1, foto orang lain di frame 3.
  const targets = { characterIds: ['s', 'y'], frames: [
    { frame: 1, panelId: 'pn_1', characterIds: ['s', 'y'] },
    { frame: 2, panelId: 'pn_2', characterIds: ['y'] },
    { frame: 3, panelId: 'pn_3', characterIds: ['y', 's'] },
    { frame: 6, panelId: 'pn_6', characterIds: ['s'] },
  ] };
  const faces = [
    face({ s: -0.03, y: -0.02 }, { frame: 1, side: 39 }),
    face({ s: 0.03, y: 0.0505 }, { frame: 2 }),
    face({ s: 0.34, y: 0.5287 }, { frame: 3 }),
    face({ s: -0.0318, y: 0.08 }, { frame: 3 }),
    face({ s: 0.8151, y: 0.19 }, { frame: 6 }),
  ];
  assert.deepEqual(scoreImage({ faces, references: { s: null, y: null } }, targets).characters, [
    { assetId: 's', status: 'mirip', score: 0.8151, percent: 99, frame: 6, best: { score: 0.8151, percent: 99, frame: 6 }, measured: 1, expected: 3 },
    { assetId: 'y', status: 'mirip', score: 0.5287, percent: 79, frame: 3, best: { score: 0.5287, percent: 79, frame: 3 }, measured: 1, expected: 3 },
  ]);
  // Tidak terukur di semua frame dengan sebab berbeda: "beragam", rinciannya di per frame.
  const onlyYusuf = { characterIds: ['y'], frames: targets.frames.slice(0, 2).map((item) => ({ ...item, characterIds: ['y'] })) };
  assert.deepEqual(scoreImage({ faces: faces.slice(0, 2), references: { y: null } }, onlyYusuf).characters, [
    { assetId: 'y', status: 'tidak-terukur', reason: 'beragam', measured: 0, expected: 2 },
  ]);
});

// ---------- Karakter yang diukur ----------

const project = {
  assets: [
    { id: 'as_vinka', kind: 'character', name: 'Vinka', faceImages: [{ id: 'ai_1', file: 'ai_1.png' }] },
    { id: 'as_yusuf', kind: 'character', name: 'Yusuf', faceImages: [{ id: 'ai_2', file: 'ai_2.png' }] },
    { id: 'as_tanpa', kind: 'character', name: 'Tanpa wajah', faceImages: [] },
    { id: 'as_lab', kind: 'environment', name: 'Lab', faceImages: [{ id: 'ai_3', file: 'ai_3.png' }] },
  ],
  scenes: [{ panels: [
    { id: 'pn_induk', assetIds: ['as_lab'] },
    { id: 'pn_sub1', parentId: 'pn_induk', assetIds: ['as_vinka', 'as_lab'] },
    { id: 'pn_sub2', parentId: 'pn_induk', assetIds: ['as_yusuf', 'as_tanpa'] },
    { id: 'pn_kosong', assetIds: [] },
  ] }],
};
const panelOf = (id) => project.scenes[0].panels.find((item) => item.id === id);

test('Karakter yang diukur: hanya Karakter panel yang punya detail wajah', () => {
  assert.deepEqual(similarityTargets(project, panelOf('pn_sub1'), { id: 'img_1' }), { characterIds: ['as_vinka'], frames: null });
  assert.deepEqual(similarityTargets(project, panelOf('pn_sub2'), { id: 'img_1', cropOf: { imageId: 'img_0' } }), { characterIds: ['as_yusuf'], frames: null });
});

test('panel tanpa Karakter, atau hanya Karakter tanpa detail wajah, tidak diukur sama sekali', () => {
  assert.equal(similarityTargets(project, panelOf('pn_kosong'), { id: 'img_1' }), null);
  assert.equal(similarityTargets(project, panelOf('pn_induk'), { id: 'img_1' }), null); // hanya Lokasi
  assert.equal(similarityTargets({ ...project, assets: project.assets.slice(2) }, panelOf('pn_sub2'), { id: 'img_1' }), null);
});

test('lembar storyboard: Karakter per frame dari panel frame-nya, frame yang panelnya dihapus kosong', () => {
  const sheet = { id: 'img_s', storyboard: { panelIds: ['pn_sub1', 'pn_sub2', 'pn_hilang'], frames: 3, columns: 3, rows: 1, subs: true } };
  assert.deepEqual(similarityTargets(project, panelOf('pn_induk'), sheet), {
    characterIds: ['as_vinka', 'as_yusuf'],
    frames: [
      { frame: 1, panelId: 'pn_sub1', characterIds: ['as_vinka'] },
      { frame: 2, panelId: 'pn_sub2', characterIds: ['as_yusuf'] },
      { frame: 3, panelId: 'pn_hilang', characterIds: [] },
    ],
  });
});

test('layar memakai daftar Karakter yang sama dengan server', () => {
  const images = [{ id: 'img_1' }, { id: 'img_s', storyboard: { panelIds: ['pn_sub1', 'pn_sub2', 'pn_hilang'] } }];
  for (const panel of project.scenes[0].panels) {
    for (const image of images) {
      assert.deepEqual(similarityCharacterIds(project, panel, image), similarityTargets(project, panel, image)?.characterIds ?? []);
    }
  }
});

// ---------- Teks di layar ----------

test('baris hasil: label teks, persen berkata "kira-kira", skor mentah, dan sebab tidak terukur', () => {
  assert.deepEqual(Object.values(SIMILARITY_LABEL), ['Mirip', 'Ragu', 'Tidak mirip', 'Tidak terukur']);
  assert.deepEqual(similarityRow({ assetId: 'as_vinka', status: 'mirip', score: 0.6234, percent: 90 }, project.assets), {
    key: 'as_vinka', name: 'Vinka', status: 'mirip', label: 'Mirip', value: 'kira-kira 90%', detail: 'skor 0,62',
  });
  // Ringkasan lembar: terlemah dan terbaik dengan frame-nya, dan berapa frame yang terukur.
  const sheet = similarityRow({ assetId: 'as_vinka', status: 'tidak-mirip', score: 0.2301, percent: 28, frame: 4, best: { score: 0.8151, percent: 99, frame: 6 }, measured: 3, expected: 5 }, project.assets);
  assert.deepEqual([sheet.label, sheet.value, sheet.detail], ['Tidak mirip', 'terlemah kira-kira 28%, terbaik kira-kira 99%', 'skor 0,23 di frame 4 dan 0,82 di frame 6. Terukur di 3 dari 5 frame.']);
  const single = similarityRow({ assetId: 'as_vinka', status: 'mirip', score: 0.8151, percent: 99, frame: 6, best: { score: 0.8151, percent: 99, frame: 6 }, measured: 1, expected: 3 }, project.assets);
  assert.deepEqual([single.value, single.detail], ['kira-kira 99%', 'skor 0,82 di frame 6. Terukur di 1 dari 3 frame.']);
  const never = similarityRow({ assetId: 'as_yusuf', status: 'tidak-terukur', reason: 'beragam', measured: 0, expected: 2 }, project.assets);
  assert.deepEqual([never.value, never.detail], [null, 'sebabnya berbeda per frame. Tidak terukur di 2 dari 2 frame.']);
  assert.equal(similarityRow({ assetId: 'as_yusuf', status: 'tidak-terukur', reason: 'wajah-lain' }, project.assets).detail, 'wajah yang ada jauh berbeda dari detail wajahnya, kemungkinan wajah orang lain');
  // Rekaman aturan lama (belum diukur ulang) tetap terbaca.
  assert.equal(similarityRow({ assetId: 'as_vinka', status: 'ragu', score: 0.38, percent: 54, frame: 3 }, project.assets).detail, 'skor 0,38, terendah di frame 3');
  const unmeasured = similarityRow({ assetId: 'as_yusuf', status: 'tidak-terukur', reason: 'wajah-kecil' }, project.assets);
  assert.deepEqual([unmeasured.label, unmeasured.value, unmeasured.detail], ['Tidak terukur', null, 'wajahnya lebih kecil dari 40 piksel']);
  assert.equal(similarityRow({ assetId: 'as_hapus', status: 'mirip', score: 0.5, percent: 76 }, project.assets).name, 'Karakter yang sudah dihapus');
  assert.match(similarityFailure({ error: 'Model wajah x.onnx tidak ada di C:\\models.' }), /^Cek kemiripan wajah gagal\. Model wajah x\.onnx tidak ada .+ Gambarnya tidak terpengaruh\.$/);
});

// ---------- Langkah murni mesin ukur ----------

test('roundEven: setengah dibulatkan ke genap seperti round() Python', () => {
  assert.deepEqual([0.5, 1.5, 2.5, 3.5, 2.4, 2.6, 719.5].map(roundEven), [0, 2, 2, 4, 2, 3, 720]);
});

test('resize: ukuran sama tidak mengubah piksel, alfa dibuang, perkecil 2 kali merata-rata empat piksel', () => {
  const data = Buffer.from([10, 20, 30, 255, 50, 60, 70, 0, 90, 100, 110, 255, 130, 140, 150, 255]);
  const image = { width: 2, height: 2, channels: 4, data };
  assert.deepEqual([...resize(image, 2, 2).data], [10, 20, 30, 50, 60, 70, 90, 100, 110, 130, 140, 150]);
  assert.deepEqual([...resize(image, 1, 1).data], [70, 80, 90]);
});

test('toPlanes: saluran BGR untuk YuNet dengan tepi nol sampai kelipatan 32, RGB untuk SFace', () => {
  const image = { width: 1, height: 1, channels: 3, data: Buffer.from([1, 2, 3]) };
  const bgr = toPlanes(image, 'bgr', 32);
  assert.deepEqual([bgr.width, bgr.height, bgr.planes.length], [32, 32, 3 * 32 * 32]);
  assert.deepEqual([bgr.planes[0], bgr.planes[1024], bgr.planes[2048], bgr.planes[1]], [3, 2, 1, 0]);
  assert.deepEqual([...toPlanes(image, 'rgb').planes], [1, 2, 3]);
});

/** Keluaran YuNet tiruan ukuran 32 x 32: semua sel nol kecuali yang diisi `cells` ({ stride, index, score, box, kps }). */
function yunetOutputs(cells) {
  const out = {};
  for (const stride of [8, 16, 32]) {
    const count = (32 / stride) ** 2;
    Object.assign(out, { [`cls_${stride}`]: new Float32Array(count), [`obj_${stride}`]: new Float32Array(count), [`bbox_${stride}`]: new Float32Array(count * 4), [`kps_${stride}`]: new Float32Array(count * 10) });
  }
  for (const { stride, index, score, box = [0, 0, 0, 0], kps = new Array(10).fill(0) } of cells) {
    out[`cls_${stride}`][index] = score;
    out[`obj_${stride}`][index] = score;
    out[`bbox_${stride}`].set(box, index * 4);
    out[`kps_${stride}`].set(kps, index * 10);
  }
  return out;
}

test('decodeYunet: skor akar cls x obj, kotak dan titik wajah dari sel dan langkahnya', () => {
  // Sel (baris 1, kolom 2) di langkah 8: pusat (2 + 0,5) x 8 = 20, (1 + 0,25) x 8 = 10; sisi e^0 x 8 = 8.
  const faces = decodeYunet(yunetOutputs([{ stride: 8, index: 6, score: 0.9, box: [0.5, 0.25, 0, 0], kps: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0] }, { stride: 16, index: 0, score: 0.5 }]), 32, 32);
  assert.equal(faces.length, 1); // 0,5 di bawah ambang 0,7
  assert.ok(Math.abs(faces[0].det - 0.9) < 1e-6);
  assert.deepEqual(faces[0].box, [16, 6, 8, 8]);
  assert.deepEqual(faces[0].kps[0], [24, 16]);
  assert.deepEqual(faces[0].kps[1], [16, 8]);
});

test('nms dan mergeScales: kotak bertumpuk tinggal yang skornya tertinggi, kotak terpisah tetap', () => {
  const a = { box: [10, 10, 100, 100], kps: [], det: 0.9 };
  const b = { box: [14, 12, 100, 100], kps: [], det: 0.95 };
  const c = { box: [300, 300, 50, 50], kps: [], det: 0.8 };
  assert.deepEqual(nms([a, b, c]), [b, c]);
  assert.deepEqual(mergeScales([a, c, b]), [b, c]);
  assert.deepEqual(nms([{ ...a, det: Math.fround(0.7) }]), []); // skor float32 tepat di ambang dibuang, seperti NMSBoxes
});

test('alignMatrix: titik yang sudah di tempat pola tidak digeser; skala dan geser dipulihkan', () => {
  const template = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  // Rata-rata pola di OpenCV ditulis 4 angka di belakang koma, jadi hasilnya tidak tepat satu dan nol.
  for (const [value, want] of alignMatrix(template).map((item, i) => [item, [1, 0, 0, 0, 1, 0][i]])) assert.ok(Math.abs(value - want) < 2e-3);
  const moved = template.map(([x, y]) => [x * 3 + 100, y * 3 + 40]);
  const [a, b, tx, c, d, ty] = alignMatrix(moved);
  for (const [value, want] of [[a, 1 / 3], [b, 0], [c, 0], [d, 1 / 3], [tx, -100 / 3], [ty, -40 / 3]]) assert.ok(Math.abs(value - want) < 2e-3, `${value} vs ${want}`);
});

test('alignFace: potongan 112 x 112, luar gambar hitam; facing 0 saat hidung di tengah mata', () => {
  const side = 224;
  const data = Buffer.alloc(side * side * 3, 200);
  const template = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  const inside = alignFace({ width: side, height: side, channels: 3, data }, template.map(([x, y]) => [x * 2, y * 2]));
  assert.deepEqual([inside.width, inside.height, inside.channels, inside.data.length], [112, 112, 3, 112 * 112 * 3]);
  assert.equal(inside.data[(56 * 112 + 56) * 3], 200);
  const outside = alignFace({ width: side, height: side, channels: 3, data }, template.map(([x, y]) => [x + 500, y + 500]));
  assert.equal(outside.data[(56 * 112 + 56) * 3], 0);
  assert.equal(facing([[10, 0], [30, 0], [20, 5]]), 0);
  assert.equal(facing([[10, 0], [30, 0], [40, 5]]), 1);
  assert.equal(facing([[10, 0], [10, 0], [40, 5]]), 9);
});

test('decodeImage: PNG dan JPEG terbaca, berkas lain ditolak dengan alasannya', async () => {
  const png = encodePng({ width: 2, height: 1, channels: 3, data: Buffer.from([255, 0, 0, 0, 0, 255]) });
  assert.deepEqual([...(await decodeImage(png)).data], [255, 0, 0, 0, 0, 255]);
  const { default: jpeg } = await import('jpeg-js');
  const gray = jpeg.encode({ width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4, 128) }, 95).data;
  const decoded = await decodeImage(gray);
  assert.deepEqual([decoded.width, decoded.height, decoded.channels], [8, 8, 3]);
  assert.ok(Math.abs(decoded.data[0] - 128) <= 2);
  // Detail wajah JPEG dipotong tiga dengan cutRect, yang butuh Buffer (bukan Uint8Array polos dari jpeg-js).
  assert.ok(Buffer.isBuffer(decoded.data));
  assert.equal(cutRect(decoded, { x: 2, y: 0, width: 3, height: 8 }).data.length, 3 * 8 * 3);
  await assert.rejects(decodeImage(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), /WebP, bukan PNG/);
  await assert.rejects(decodeImage(Buffer.from([0xff, 0xd8, 0xff, 0x00])), /Berkas JPEG tidak bisa dibaca/);
});

test('model yang tidak ada: galat no-model dengan nama berkas dan foldernya', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-model-kosong-'));
  try {
    await assert.rejects(createEngine(empty), (err) => err.code === 'no-model' && err.message.includes(FACE_MODELS.detector.file) && err.message.includes(empty));
    fs.writeFileSync(path.join(empty, FACE_MODELS.detector.file), 'bukan model');
    await assert.rejects(createEngine(empty), (err) => err.code === 'no-model' && /sha256 tidak cocok/.test(err.message));
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

// ---------- Model asli (dilewati tanpa bobot) ----------

const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const hasModels = Object.values(FACE_MODELS).every((model) => fs.existsSync(path.join(MODELS, model.file)));

test('model asli: YuNet dan SFace termuat dan berjalan pada gambar tanpa wajah', { skip: hasModels ? false : 'bobot model belum diunduh (npm run model:wajah)' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-wajah-asli-'));
  try {
    const data = Buffer.alloc(320 * 180 * 3);
    for (let i = 0; i < data.length; i += 3) data.set([(i / 3) % 256, 90, 160], i);
    const file = path.join(dir, 'polos.png');
    fs.writeFileSync(file, encodePng({ width: 320, height: 180, channels: 3, data }));
    const engine = await createEngine(MODELS);
    const result = await engine.measure({ file, characters: [{ id: 'as_x', files: [file] }], sheet: { frames: 2, columns: 2, rows: 1 } });
    assert.deepEqual(result.faces, []);
    assert.deepEqual(result.references, { as_x: 'Tidak ada wajah menghadap kamera yang terbaca di detail wajah.' });
    assert.ok(Number.isInteger(result.ms));
    // Sidik potongan apa pun: 128 angka dengan panjang 1.
    const vector = await engine.embed({ width: 320, height: 180, channels: 3, data }, { kps: [[100, 60], [140, 60], [120, 85], [105, 105], [135, 105]] });
    assert.equal(vector.length, 128);
    assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-5);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
