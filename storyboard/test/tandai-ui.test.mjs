// TD5: logika Tandai di klien (public/js/tandai.js). Fungsi murni, tanpa server, Codex, atau Claude.
// Bentuk job dan rekaman versi mengikuti docs/kontrak-tandai.md bagian 5 dan 6 (jalur tandai).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MARK_LIMITS,
  activeMarkJob,
  boxAfterKey,
  boxPlace,
  boxStyle,
  containStyle,
  cornerBox,
  cropFor,
  defaultBox,
  draftForOpen,
  draftProblems,
  drawnBox,
  failedMarkJob,
  fitBox,
  isMarkJob,
  liveDraft,
  markBody,
  markCaption,
  markFailure,
  markFromRecord,
  maxSideText,
  modeContent,
  pendingResult,
  placeDrawn,
  resizeBox,
  resultOfMark,
  sideRange,
  thumbStyle,
  versionNumber,
} from '../public/js/tandai.js';
import { MARK_LIMITS as SERVER_LIMITS, boxProblem, cropFor as serverCropFor, sideRange as serverSideRange } from '../server/mark-image.mjs';

// Gambar panel Koridor versi 14 di data Ay: 1672 x 941.
const NATURAL = { w: 1672, h: 941 };
const RANGE = sideRange(NATURAL);
const inside = (box, natural = NATURAL) => box.x >= 0 && box.y >= 0 && box.x + box.side <= natural.w && box.y + box.side <= natural.h;
const whole = (box) => [box.x, box.y, box.side].every(Number.isInteger);

test('batas sisi tanda dihitung dari gambar: 120 px sampai setengah sisi pendek; batas dari server dipakai apa adanya', () => {
  assert.equal(MARK_LIMITS.minSide, 120);
  assert.equal(MARK_LIMITS.maxSideRatio, 0.5);
  assert.deepEqual(RANGE, { min: 120, max: 470 });
  assert.deepEqual(sideRange({ w: 1280, h: 720 }), { min: 120, max: 360 });
  assert.deepEqual(sideRange({ w: 941, h: 1672 }), { min: 120, max: 470 }, 'gambar tegak memakai lebarnya');
  assert.deepEqual(sideRange({ w: 200, h: 100 }), { min: 120, max: 50 }, 'max < min: gambar terlalu kecil untuk ditandai');
  // Contoh kontrak bagian 2 dengan angka awal server (0.77): rentang { min: 120, max: 724 }.
  assert.deepEqual(sideRange(NATURAL, { minSide: 120, maxSideRatio: 0.77 }), { min: 120, max: 724 });
  assert.equal(maxSideText(NATURAL), 'setengah tinggi gambar');
  assert.equal(maxSideText({ w: 941, h: 1672 }), 'setengah lebar gambar');
  assert.equal(maxSideText(NATURAL, { maxSideRatio: 0.77 }), '77% tinggi gambar');
});

test('potongan yang dikirim: contoh kontrak bagian 2, tepi gambar, dan kotak terbesar tidak keluar dari gambar', () => {
  // "kotak { x: 385, y: 0, side: 300 }: pad = 45, crop = { x: 340, y: 0, side: 390 }"
  assert.deepEqual(cropFor({ x: 385, y: 0, side: 300 }, NATURAL), { x: 340, y: 0, side: 390 });
  assert.deepEqual(cropFor({ x: 0, y: 0, side: 300 }, NATURAL), { x: 0, y: 0, side: 390 }, 'sudut kiri atas: digeser masuk');
  assert.deepEqual(cropFor({ x: 1372, y: 641, side: 300 }, NATURAL), { x: 1282, y: 551, side: 390 }, 'sudut kanan bawah');
  assert.deepEqual(cropFor({ x: 600, y: 300, side: 200 }, NATURAL), { x: 570, y: 270, side: 260 });
  // Ruang konteks dibatasi floor((sisi pendek - sisi kotak) / 2), supaya potongan tidak lebih besar dari gambar.
  const server = { minSide: 120, maxSideRatio: 0.77, contextRatio: 0.15 };
  assert.deepEqual(cropFor({ x: 400, y: 100, side: 724 }, NATURAL, server), { x: 292, y: 0, side: 940 });
  for (const box of [{ x: 0, y: 0, side: 120 }, { x: 1202, y: 471, side: 470 }, { x: 700, y: 200, side: 333 }]) {
    const crop = cropFor(box, NATURAL);
    assert.ok(whole(crop) && inside(crop), JSON.stringify(crop));
    assert.ok(crop.x <= box.x && crop.y <= box.y && crop.x + crop.side >= box.x + box.side && crop.y + crop.side >= box.y + box.side, 'potongan memuat kotak');
  }
});

test('rumus kotak dan potongan di klien sama dengan server (server/mark-image.mjs), dan kotak dari layar selalu sah di server', () => {
  // Batas cadangan klien (dipakai sebelum GET marks/options menjawab) tidak boleh menyimpang dari batas server.
  for (const key of Object.keys(MARK_LIMITS)) assert.equal(MARK_LIMITS[key], SERVER_LIMITS[key], key);
  const accepted = (box, natural) => assert.equal(boxProblem(box, natural.w, natural.h), null, JSON.stringify({ natural, box }));
  let compared = 0;
  // Mendatar, tegak, persegi, ukuran gambar panel Ay, tepat di batas terkecil (sisi pendek 240), dan terlalu kecil.
  for (const [w, h] of [[1672, 941], [941, 1672], [1280, 720], [720, 1280], [1376, 768], [1024, 1024], [241, 240], [240, 239], [200, 100]]) {
    const natural = { w, h };
    const range = sideRange(natural);
    assert.deepEqual(range, serverSideRange(w, h), `rentang sisi ${w} x ${h}`);
    if (range.max < range.min) continue;
    const middle = Math.round((range.min + range.max) / 2);
    for (const side of new Set([range.min, range.min + 1, middle, range.max - 1, range.max])) {
      // Letak dari luar gambar sampai lewat tepi seberang: fitBox menggesernya masuk, seperti seretan di layar.
      for (const fx of [-0.2, 0, 0.013, 0.25, 0.5, 0.77, 1, 1.3]) {
        for (const fy of [-0.2, 0, 0.013, 0.25, 0.5, 0.77, 1, 1.3]) {
          const box = fitBox({ x: fx * (w - side), y: fy * (h - side), side }, natural, range);
          accepted(box, natural);
          assert.deepEqual(cropFor(box, natural), serverCropFor(box, w, h), `potongan ${JSON.stringify({ natural, box })}`);
          compared += 1;
        }
      }
    }
    // Jalan lain yang menghasilkan kotak di layar: tombol Tambah tanda, seretan di luar batas, keyboard, penggeser, pegangan sudut.
    const start = defaultBox(natural, range);
    const made = [
      start,
      placeDrawn({ x: 3, y: 5, side: 7 }, natural, range).box,
      placeDrawn({ x: w - 10, y: h - 10, side: 5000 }, natural, range).box,
      resizeBox(start, 1, natural, range),
      resizeBox(start, 99999, natural, range),
      cornerBox(start, { x: w * 2, y: h * 2 }, natural, range),
      ...['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-'].flatMap((key) => [false, true].map((shift) => boxAfterKey(start, key, shift, natural, range))),
    ];
    for (const box of made) {
      accepted(box, natural);
      assert.deepEqual(cropFor(box, natural), serverCropFor(box, w, h));
    }
  }
  assert.ok(compared >= 7 * 4 * 64, `${compared} kotak dibandingkan`);
});

test('kotak selalu bilangan bulat, persegi, di dalam gambar, dan di dalam batas', () => {
  assert.deepEqual(fitBox({ x: 385, y: 0, side: 300 }, NATURAL, RANGE), { x: 385, y: 0, side: 300 });
  assert.deepEqual(fitBox({ x: -40.4, y: 900, side: 300.6 }, NATURAL, RANGE), { x: 0, y: 640, side: 301 });
  assert.deepEqual(fitBox({ x: 1600, y: 10, side: 50 }, NATURAL, RANGE), { x: 1552, y: 10, side: 120 }, 'terlalu kecil diperbesar lalu digeser masuk');
  assert.deepEqual(fitBox({ x: 1400, y: 600, side: 900 }, NATURAL, RANGE), { x: 1202, y: 471, side: 470 }, 'terlalu besar diperkecil');
  for (const box of [{ x: 0, y: 0, side: 1 }, { x: 5000, y: 5000, side: 5000 }, { x: 10.5, y: 20.5, side: 200.5 }]) {
    const fitted = fitBox(box, NATURAL, RANGE);
    assert.ok(whole(fitted) && inside(fitted) && fitted.side >= RANGE.min && fitted.side <= RANGE.max, JSON.stringify(fitted));
  }
});

test('menyeret membuat kotak persegi ke arah seretan dan berhenti di tepi gambar', () => {
  assert.deepEqual(drawnBox({ x: 400, y: 100 }, { x: 700, y: 250 }, NATURAL), { x: 400, y: 100, side: 300 });
  assert.deepEqual(drawnBox({ x: 400, y: 300 }, { x: 250, y: 100 }, NATURAL), { x: 200, y: 100, side: 200 }, 'ke kiri atas');
  assert.deepEqual(drawnBox({ x: 400, y: 300 }, { x: 600, y: 250 }, NATURAL), { x: 400, y: 100, side: 200 }, 'ke kanan atas');
  assert.deepEqual(drawnBox({ x: 1600, y: 100 }, { x: 2000, y: 600 }, NATURAL), { x: 1600, y: 100, side: 72 }, 'tepi kanan');
  assert.deepEqual(drawnBox({ x: 300, y: 50 }, { x: 0, y: -400 }, NATURAL), { x: 250, y: 0, side: 50 }, 'tepi atas');
});

test('seretan di luar batas disesuaikan, bukan ditolak, dan catatannya menyebut ukuran yang diseret', () => {
  assert.deepEqual(placeDrawn({ x: 215, y: 72, side: 84 }, NATURAL, RANGE), { box: { x: 215, y: 72, side: 120 }, note: { kind: 'kecil', drawn: 84 } });
  assert.deepEqual(placeDrawn({ x: 330, y: 0, side: 620 }, NATURAL, RANGE), { box: { x: 330, y: 0, side: 470 }, note: { kind: 'besar', drawn: 620 } });
  assert.deepEqual(placeDrawn({ x: 385, y: 0, side: 300 }, NATURAL, RANGE), { box: { x: 385, y: 0, side: 300 }, note: null });
  assert.equal(placeDrawn({ x: 0, y: 0, side: 120 }, NATURAL, RANGE).note, null, 'tepat di batas terkecil');
  assert.equal(placeDrawn({ x: 0, y: 0, side: 470 }, NATURAL, RANGE).note, null, 'tepat di batas terbesar');
});

test('ubah ukuran: penggeser menjaga titik tengah, pegangan sudut menjaga sudut kiri atas, keduanya berhenti di batas', () => {
  const box = { x: 385, y: 100, side: 300 };
  assert.deepEqual(resizeBox(box, 200, NATURAL, RANGE), { x: 435, y: 150, side: 200 });
  assert.deepEqual(resizeBox(box, 9999, NATURAL, RANGE), { x: 300, y: 15, side: 470 });
  assert.deepEqual(resizeBox(box, 1, NATURAL, RANGE), { x: 475, y: 190, side: 120 });
  assert.deepEqual(resizeBox({ x: 385, y: 0, side: 300 }, 400, NATURAL, RANGE), { x: 335, y: 0, side: 400 }, 'di tepi atas kotak digeser masuk');

  assert.deepEqual(cornerBox(box, { x: 785, y: 300 }, NATURAL, RANGE), { x: 385, y: 100, side: 400 });
  assert.deepEqual(cornerBox(box, { x: 400, y: 110 }, NATURAL, RANGE), { x: 385, y: 100, side: 120 });
  assert.deepEqual(cornerBox(box, { x: 3000, y: 3000 }, NATURAL, RANGE), { x: 385, y: 100, side: 470 });
  assert.deepEqual(cornerBox({ x: 1400, y: 700, side: 200 }, { x: 3000, y: 3000 }, NATURAL, RANGE), { x: 1400, y: 700, side: 241 }, 'berhenti di tepi bawah gambar');
});

test('keyboard: panah 1% sisi pendek, Shift 5%, plus dan minus 2%, tombol lain dibiarkan', () => {
  const box = { x: 385, y: 100, side: 300 };
  assert.deepEqual(boxAfterKey(box, 'ArrowRight', false, NATURAL, RANGE), { x: 394, y: 100, side: 300 });
  assert.deepEqual(boxAfterKey(box, 'ArrowLeft', true, NATURAL, RANGE), { x: 338, y: 100, side: 300 });
  assert.deepEqual(boxAfterKey(box, 'ArrowDown', false, NATURAL, RANGE), { x: 385, y: 109, side: 300 });
  assert.deepEqual(boxAfterKey({ x: 385, y: 4, side: 300 }, 'ArrowUp', true, NATURAL, RANGE), { x: 385, y: 0, side: 300 }, 'berhenti di tepi');
  assert.deepEqual(boxAfterKey(box, '+', true, NATURAL, RANGE), { x: 376, y: 91, side: 319 });
  assert.deepEqual(boxAfterKey(box, '=', false, NATURAL, RANGE), { x: 376, y: 91, side: 319 }, 'tombol plus tanpa Shift');
  assert.deepEqual(boxAfterKey(box, '-', false, NATURAL, RANGE), { x: 395, y: 110, side: 281 });
  assert.equal(boxAfterKey({ x: 0, y: 0, side: 470 }, '+', false, NATURAL, RANGE).side, 470);
  assert.equal(boxAfterKey({ x: 0, y: 0, side: 120 }, '-', false, NATURAL, RANGE).side, 120);
  for (const key of ['Tab', 'Enter', ' ', 'a', 'Delete', 'Escape']) assert.equal(boxAfterKey(box, key, false, NATURAL, RANGE), null, key);
});

test('tanda dari tombol Tambah tanda duduk di dalam gambar untuk semua ukuran gambar panel Ay', () => {
  assert.deepEqual(defaultBox(NATURAL, RANGE), { x: 695, y: 220, side: 282 });
  for (const natural of [{ w: 1280, h: 720 }, { w: 1360, h: 768 }, { w: 1376, h: 768 }, NATURAL, { w: 720, h: 1280 }]) {
    const range = sideRange(natural);
    const box = defaultBox(natural, range);
    assert.ok(whole(box) && inside(box, natural) && box.side >= range.min && box.side <= range.max, JSON.stringify({ natural, box }));
  }
});

test('letak kotak di layar, gambar kecil isi kotak, lapisan di bingkai panel, dan letak dalam kata', () => {
  assert.deepEqual(boxStyle({ x: 385, y: 0, side: 300 }, NATURAL), { left: '23.026%', top: '0.000%', width: '17.943%' });
  assert.deepEqual(thumbStyle({ x: 385, y: 0, side: 300 }, NATURAL, '/images/pr_1/img_1.png'), {
    backgroundImage: 'url("/images/pr_1/img_1.png")',
    backgroundSize: '557.333% 313.667%',
    backgroundPosition: '28.061% 0.000%',
  });
  assert.equal(thumbStyle({ x: 0, y: 0, side: 100 }, { w: 200, h: 100 }, 'a').backgroundPosition, '0.000% 0%', 'kotak setinggi gambar tidak membagi nol');
  assert.equal(thumbStyle({ x: 0, y: 0, side: 100 }, NATURAL, 'a");x:url(b').backgroundImage, 'url("a\\");x:url(b")', 'tanda kutip di alamat tidak keluar dari url()');
  // Bingkai 16:9 dengan gambar 16:9 hampir persis; bingkai 9:16 dengan gambar mendatar diberi ruang atas dan bawah.
  assert.deepEqual(containStyle(1672 / 941, NATURAL), { left: '0.000%', top: '0.000%', width: '100.000%', height: '100.000%' });
  assert.deepEqual(containStyle(9 / 16, { w: 1600, h: 900 }), { left: '0.000%', top: '34.180%', width: '100.000%', height: '31.641%' });
  assert.deepEqual(containStyle(16 / 9, { w: 900, h: 1600 }), { left: '34.180%', top: '0.000%', width: '31.641%', height: '100.000%' });
  assert.equal(boxPlace({ x: 385, y: 0, side: 300 }, NATURAL), 'di kiri atas');
  assert.equal(boxPlace({ x: 695, y: 320, side: 282 }, NATURAL), 'di tengah gambar');
  assert.equal(boxPlace({ x: 1300, y: 600, side: 300 }, NATURAL), 'di kanan bawah');
  assert.equal(boxPlace({ x: 700, y: 0, side: 200 }, NATURAL), 'di tengah atas');
});

// ---------- Draf, job, dan versi hasil ----------

const FARA = 'as_b0a0c5dd35df';
const record = (id, extra = {}) => ({ id, box: { x: 385, y: 0, side: 300 }, crop: { x: 340, y: 0, side: 390 }, assetId: FARA, assetName: 'Fara', scope: 'face', instruction: '', outfitId: null, ...extra });
const job = (status, extra = {}) => ({ engine: 'codex', kind: 'mark', status, fromImageId: 'img_14', marks: [record('mk_1')], planSha: 'x', ...extra });
const plain = (id) => ({ id, file: `${id}.png`, modelName: 'Codex', parameters: { aspectRatio: '16:9' } });
const made = (id, markId, decision = null, fromImageId = 'img_14') => ({ ...plain(id), mark: { fromImageId, decision, decidedAt: null, marks: [record(markId)] } });
const panelOf = (images, extra = {}) => ({ id: 'pn_1', images, activeImageId: 'img_14', job: null, ...extra });
const mark = (extra = {}) => ({ box: { x: 385, y: 0, side: 300 }, assetId: FARA, target: 'character', withOutfit: false, instruction: '', note: null, ...extra });
const draft = (extra = {}) => ({ imageId: 'img_14', mark: mark(), undo: null, notice: null, sentId: null, ...extra });

test('badan pratinjau dan kirim: larik marks berisi tepat satu tanda, cakupan dari centang setelan, instruksi dirapikan', () => {
  assert.deepEqual(markBody('img_14', mark()), { imageId: 'img_14', marks: [{ box: { x: 385, y: 0, side: 300 }, assetId: FARA, scope: 'face', instruction: '' }] });
  assert.deepEqual(markBody('img_14', mark({ withOutfit: true, instruction: '  bentuk hijab jangan diubah \n' })).marks, [
    { box: { x: 385, y: 0, side: 300 }, assetId: FARA, scope: 'region', instruction: 'bentuk hijab jangan diubah' },
  ]);
  // Rekaman versi atau job kembali ke bentuk isian untuk "Tandai lagi bagian ini".
  const back = markFromRecord(record('mk_1', { scope: 'region', instruction: 'x' }));
  assert.deepEqual(back, mark({ withOutfit: true, instruction: 'x' }));
  assert.deepEqual(markBody('img_15', back).marks[0].scope, 'region');
});

test('job tandai dikenali dari kind "mark"; job Generate tidak', () => {
  assert.equal(isMarkJob(job('running')), true);
  assert.equal(isMarkJob({ engine: 'codex', status: 'running' }), false);
  assert.equal(isMarkJob(null), false);
  assert.equal(activeMarkJob(panelOf([], { job: job('queued') })).status, 'queued');
  assert.equal(activeMarkJob(panelOf([], { job: job('failed') })), null);
  assert.equal(failedMarkJob(panelOf([], { job: job('failed') })).status, 'failed');
  assert.equal(failedMarkJob(panelOf([], { job: { engine: 'codex', status: 'failed' } })), null, 'Generate yang gagal bukan urusan Tandai');
});

test('versi hasil yang belum diputuskan: decision null, yang terbaru, dan bukan gambar aktif', () => {
  const images = [plain('img_13'), plain('img_14'), made('img_15', 'mk_1', 'kept'), made('img_16', 'mk_2'), made('img_17', 'mk_3')];
  assert.equal(pendingResult(panelOf(images)).id, 'img_17');
  assert.equal(pendingResult(panelOf(images.slice(0, 4))).id, 'img_16');
  assert.equal(pendingResult(panelOf(images.slice(0, 3))), null, 'kept sudah diputuskan');
  assert.equal(pendingResult(panelOf([plain('img_14'), made('img_15', 'mk_1', 'used')], { activeImageId: 'img_15' })), null);
  assert.equal(pendingResult(panelOf([plain('img_14'), made('img_15', 'mk_1')], { activeImageId: 'img_15' })), null, 'versi aktif tidak ditanyakan lagi');
  assert.equal(pendingResult(panelOf([plain('img_14')])), null, 'gambar tanpa mark bukan hasil tandai');
  assert.equal(versionNumber(panelOf(images), 'img_16'), 4);
  assert.equal(versionNumber(panelOf(images), 'img_sudah_dihapus'), 0);
  assert.equal(resultOfMark(panelOf(images), 'mk_2').id, 'img_16');
  assert.equal(resultOfMark(panelOf(images), 'mk_9'), null);
  assert.equal(markCaption(panelOf(images), images[3]), ' · 1 bagian dibuat ulang dari versi 2');
  assert.equal(markCaption(panelOf(images), made('img_18', 'mk_4', null, 'img_sudah_dihapus')), ' · 1 bagian dibuat ulang');
  assert.equal(markCaption(panelOf(images), images[0]), '');
});

test('event panel tidak menimpa isian tanda: draf bertahan selama job antre, berjalan, gagal, dan dibatalkan', () => {
  const typed = draft({ mark: mark({ instruction: '<img src=x onerror=alert(1)>' }), sentId: 'mk_1' });
  const images = [plain('img_13'), plain('img_14')];
  // Urutan event `panel` yang dikirim server untuk satu job: antre, berjalan, lalu gagal atau batal (job null).
  for (const state of [job('queued'), job('running'), job('failed', { errorCode: 'usage-limit', error: 'x' }), null, { engine: 'codex', status: 'running' }]) {
    const after = liveDraft(typed, panelOf(images, { job: state }));
    assert.equal(after, typed, `draf yang sama sesudah event job ${state?.status || 'null'}`);
    assert.equal(after.mark.instruction, '<img src=x onerror=alert(1)>');
  }
  // Versi lain masuk (Generate biasa) tidak menyentuh draf.
  assert.equal(liveDraft(typed, panelOf([...images, plain('img_15')])), typed);
  // Draf baru hilang saat tandanya sudah menjadi versi, atau saat gambar asalnya dihapus.
  assert.equal(liveDraft(typed, panelOf([...images, made('img_15', 'mk_1')])), null);
  assert.equal(liveDraft(typed, panelOf([plain('img_13')])), null);
  assert.equal(liveDraft(null, panelOf(images)), null);
});

test('isi mode Tandai: job, hasil, atau draf; versi yang baru diputuskan lewat event panel tidak membuat mode macet', () => {
  const images = [plain('img_13'), plain('img_14')];
  const edit = { panelId: 'pn_1', view: 'edit', imageId: 'img_14' };
  const sent = draft({ sentId: 'mk_1' });
  const shown = (open, raw, panel) => {
    const { job: running, result, draft: live, lost } = modeContent(open, raw, panel);
    return { job: running?.status ?? null, result: result?.id ?? null, draft: live ? live.imageId : null, lost };
  };
  assert.deepEqual(shown(edit, draft(), panelOf(images)), { job: null, result: null, draft: 'img_14', lost: false });
  assert.deepEqual(shown(edit, sent, panelOf(images, { job: job('running') })), { job: 'running', result: null, draft: 'img_14', lost: false });
  // Job gagal bukan job berjalan: tanda dan isinya tampil lagi.
  assert.deepEqual(shown(edit, sent, panelOf(images, { job: job('failed', { stage: 'mark', errorCode: 'not-square' }) })), { job: null, result: null, draft: 'img_14', lost: false });
  // Job selesai: versi hasil dari tanda yang dikirim tampil untuk diputuskan, drafnya sudah habis.
  const done = [...images, made('img_15', 'mk_1')];
  assert.deepEqual(shown(edit, sent, panelOf(done)), { job: null, result: 'img_15', draft: null, lost: false });

  // Urutan nyata dengan server: event `panel` membawa keputusan lebih dulu dari balasan POST decision. Versi itu
  // tidak lagi menunggu keputusan, jadi mode tidak punya isi (lost) dan tampilan menutupnya.
  const used = panelOf([...images, made('img_15', 'mk_1', 'used')], { activeImageId: 'img_15' });
  const kept = panelOf([...images, made('img_15', 'mk_1', 'kept')]);
  assert.deepEqual(shown(edit, sent, used), { job: null, result: null, draft: null, lost: true });
  assert.deepEqual(shown(edit, sent, kept), { job: null, result: null, draft: null, lost: true });
  // Sesudah ditutup `open` null, dan komponen masih bisa dirender sekali lagi sebelum dilepas: tanpa galat, bukan lost.
  for (const panel of [used, kept, panelOf(images), panelOf(done)]) {
    assert.deepEqual(modeContent(null, sent, panel), { job: null, result: null, draft: null, lost: false });
  }

  // Dibuka dari "Lihat hasil": versi yang ditunjuk tampil walau sudah kept, tetapi tidak bila sudah menjadi gambar aktif.
  const look = { panelId: 'pn_1', view: 'hasil', imageId: 'img_15' };
  assert.deepEqual(shown(look, null, panelOf(done)), { job: null, result: 'img_15', draft: null, lost: false });
  assert.deepEqual(shown(look, null, kept), { job: null, result: 'img_15', draft: null, lost: false });
  assert.deepEqual(shown(look, null, used), { job: null, result: null, draft: null, lost: true });
  assert.deepEqual(shown(look, null, panelOf(images)), { job: null, result: null, draft: null, lost: true }, 'versi hasil dihapus dari tempat lain');
  assert.deepEqual(shown({ ...look, imageId: 'img_14' }, null, panelOf(images)), { job: null, result: null, draft: null, lost: true }, 'bukan versi hasil tandai');
  // Gambar yang ditandai dihapus selagi mode terbuka.
  assert.deepEqual(shown(edit, draft(), panelOf([plain('img_13')])), { job: null, result: null, draft: null, lost: true });
});

test('membuka mode Tandai: lanjut tanda yang belum dikirim, mulai baru di gambar aktif, atau mengenali job dari panel', () => {
  const images = [plain('img_13'), plain('img_14'), plain('img_15')];
  const fresh = { imageId: 'img_14', mark: null, undo: null, notice: null, sentId: null };
  assert.deepEqual(draftForOpen(undefined, panelOf(images)), fresh);
  const kept = draft();
  assert.equal(draftForOpen(kept, panelOf(images)), kept, 'Lanjutkan menandai');
  assert.deepEqual(draftForOpen(draft({ mark: null }), panelOf(images)), fresh, 'draf tanpa tanda mulai baru');
  assert.deepEqual(draftForOpen(kept, panelOf(images, { activeImageId: 'img_15' })), { ...fresh, imageId: 'img_15' }, 'gambar aktif berganti: tanda lama tidak dibawa');
  // Job berjalan yang dikirim sebelum halaman dimuat ulang: tanda dibaca dari panel.job.
  const adopted = draftForOpen(undefined, panelOf(images, { job: job('running', { marks: [record('mk_7', { scope: 'region', instruction: 'jaket tetap' })] }) }));
  assert.deepEqual(adopted, { imageId: 'img_14', mark: mark({ withOutfit: true, instruction: 'jaket tetap' }), undo: null, notice: null, sentId: 'mk_7' });
  const mine = draft({ sentId: 'mk_7', mark: mark({ instruction: 'ketikan saya' }) });
  assert.equal(draftForOpen(mine, panelOf(images, { job: job('running', { marks: [record('mk_7')] }) })), mine, 'job dari tanda ini: isian sendiri dipertahankan');
  // Job gagal: tanda dan isinya masih ada, juga sesudah muat ulang.
  assert.equal(draftForOpen(mine, panelOf(images, { job: job('failed') })), mine);
  assert.equal(draftForOpen(undefined, panelOf(images, { job: job('failed') })).sentId, 'mk_1');
  assert.deepEqual(draftForOpen(undefined, panelOf(images, { job: job('failed', { fromImageId: 'img_13' }) })), fresh, 'job gagal di versi lain tidak dibawa ke gambar aktif');
});

test('yang menahan kirim di klien, dan pesan job tandai yang gagal', () => {
  assert.deepEqual(draftProblems(null), ['Buat satu tanda di gambar dulu.']);
  assert.deepEqual(draftProblems(mark({ assetId: null })), ['Tanda 1: pilih karakter atau asetnya.']);
  assert.deepEqual(draftProblems(mark()), []);

  // Bentuk job gagal dari server (kontrak bagian 5): `stage` "codex" untuk galat Codex, "mark" untuk potong dan tempel.
  const codexFailed = (errorCode) => markFailure(job('failed', { stage: 'codex', errorCode, error: 'x' }));
  const markFailed = (errorCode) => markFailure(job('failed', { stage: 'mark', errorCode, error: 'x' }));
  const limit = codexFailed('usage-limit');
  assert.equal(limit.title, 'Codex kena batas pemakaian, bagian bertanda belum dibuat.');
  assert.match(limit.hint, /tidak mencoba ulang sendiri/);
  assert.equal(limit.retry, false);
  const failed = codexFailed('no-image');
  assert.equal(failed.title, 'Codex gagal membuat ulang bagian bertanda.');
  assert.equal(failed.hint, 'Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada.');
  assert.equal(failed.retry, true);
  for (const code of ['timeout', 'interrupted', 'not-installed', 'not-logged-in', 'failed', undefined]) {
    assert.deepEqual(codexFailed(code), failed, String(code));
  }

  // Tahap "mark": satu judul, keterangan per kode. Sebab persisnya pesan server di job.error, jadi tidak diulang di sini.
  const expected = {
    'source-missing': { hint: 'Tandai lagi di versi yang masih ada.', retry: false },
    'bad-source': { hint: 'Tidak ada versi baru dan gambar panel tidak berubah.', retry: false },
    'not-png': { hint: `${failed.hint} Percobaan ini tetap memakai jatah Codex.`, retry: true },
    'bad-result': { hint: `${failed.hint} Percobaan ini tetap memakai jatah Codex.`, retry: true },
    'not-square': { hint: `${failed.hint} Percobaan ini tetap memakai jatah Codex.`, retry: true },
  };
  for (const [code, want] of Object.entries(expected)) {
    assert.deepEqual(markFailed(code), { title: 'Bagian bertanda tidak bisa ditempel ke gambar.', ...want }, code);
  }
  assert.deepEqual(markFailed('kode-baru'), { title: 'Bagian bertanda tidak bisa ditempel ke gambar.', hint: failed.hint, retry: true }, 'kode tahap mark yang belum dikenal');
  // Kode tahap "mark" di luar tahapnya tidak mengubah judul: yang menentukan judul adalah stage.
  assert.equal(codexFailed('not-png').title, 'Codex gagal membuat ulang bagian bertanda.');
});

test('tampilan Tandai merender nama dan instruksi sebagai teks: tidak ada innerHTML, dan tanpa istilah teknis atau em dash di layar', () => {
  for (const file of ['tandai-view.js', 'tandai.js']) {
    const source = fs.readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write/, file);
    assert.doesNotMatch(source, /—/, `${file}: em dash`);
    // Komentar boleh menyebut istilah kontrak; yang diperiksa teks berbahasa Indonesia di dalam string dan templat.
    const text = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(text, /\b(inpaint|masking|feather|seam)\b/i, `${file}: istilah teknis di layar`);
  }
});
