// Bar hitam sinema (docs/kontrak-bar-sinema.md): fungsi bar di piksel, setelan proyek dan bawaannya untuk proyek lama,
// kalimat komposisi di prompt, lalu alur HTTP: gambar panel dan potongan lembar ber-bar dengan berkas asli tersimpan,
// berkas bukan PNG, hapus versi, lembar susunan, "Jadikan aset", dan hasil Tandai, serta "Prompt akhir" di panel (panel
// tunggal dan lembar) terhadap rencana server. Server sungguhan dan MCP Topview tiruan; tanpa kredit, tanpa Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as versi from '../public/js/versi.js';
import {
  CODEX_CANVASES,
  FINAL_PROMPT_MAX,
  finalPrompt,
  panelFinalPrompt,
  promptLimitText,
  requestedRatio,
  sheetGrid,
  sheetLayout,
  sheetPanelOf,
} from '../public/js/aset.js';
import { blackBars, letterbox, letterboxPng } from '../server/letterbox.mjs';
import { cropFor, cropForCodex } from '../server/mark-image.mjs';
import { decodePng, encodePng } from '../server/png.mjs';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { JPEG, ayLikeV9, noise, solid, writeProject } from './fixtures/tandai-proyek.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const OLD_ID = 'pr_ba5ba5ba5ba5';
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const realFetch = globalThis.fetch;
const FRAME = 16 / 9;
const bandOf = (band) => ({ band, frame: FRAME });

// server/plan.mjs, store.mjs, sheet-compose.mjs, mark-result.mjs, dan codex-image.mjs dimuat sesudah lingkungan tes
// siap (before): config.mjs membaca folder data dan port saat dimuat.
let plan;
let store;
let compose;
let markResult;
let codexImage;
let bus;
let fake;
let app;
let dataDir;
let mv;
let oldDir;
let oldText;
// Jawaban unduhan Topview tiruan berikutnya; tiap tes mengisinya.
let download = { bytes: TINY, type: 'image/png' };
const logs = [];

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '', id = mv) => `/api/projects/${id}${route}`;
const project = async (id = mv) => (await api('GET', inProject('', id))).data;
const findPanel = async (panelId) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
const imagesDir = () => path.join(dataDir, 'projects', mv, 'images');
const trashDir = () => path.join(dataDir, 'projects', mv, 'trash');
const readImage = (file) => decodePng(fs.readFileSync(path.join(imagesDir(), file)));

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

async function newPanel(sceneId, title, prompt) {
  const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title, prompt });
  return panelId;
}

async function generate(panelId, count = 1) {
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  return waitForPanel(panelId, (panel) => !panel.job && panel.images.length === count, `gambar ke-${count}`);
}

/** Baris `from` sampai `from + count` hitam pekat: RGB 0, dan alfa 255 di gambar RGBA. */
function assertBlackRows(image, from, count, label) {
  const { width, channels, data } = image;
  for (let at = from * width * channels; at < (from + count) * width * channels; at += channels) {
    if (data[at] || data[at + 1] || data[at + 2] || (channels === 4 && data[at + 3] !== 255)) assert.fail(`${label}: piksel di byte ${at} tidak hitam pekat`);
  }
}

/** Baris `count` mulai `outFrom` di `out` sama persis dengan baris mulai `srcFrom` (kolom `left` ke kanan) di `src`. */
function assertSameRows(out, outFrom, src, srcFrom, count, left = 0, label = '') {
  const bytes = out.width * out.channels;
  for (let row = 0; row < count; row += 1) {
    const a = out.data.subarray((outFrom + row) * bytes, (outFrom + row + 1) * bytes);
    const start = ((srcFrom + row) * src.width + left) * src.channels;
    if (!a.equals(src.data.subarray(start, start + bytes))) assert.fail(`${label}: baris ${outFrom + row} berbeda dari sumber`);
  }
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-bar-sinema-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  // Proyek lama berbentuk data Ay (skema 9): setelannya tidak punya isian bar sinema.
  oldDir = writeProject(dataDir, ayLikeV9(OLD_ID));
  oldText = fs.readFileSync(path.join(oldDir, 'project.json'), 'utf8');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(download.bytes, { status: 200, headers: { 'Content-Type': download.type } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  plan = await import('../server/plan.mjs');
  store = await import('../server/store.mjs');
  compose = await import('../server/sheet-compose.mjs');
  markResult = await import('../server/mark-result.mjs');
  codexImage = await import('../server/codex-image.mjs');
  ({ bus } = await import('../server/bus.mjs'));
  bus.on('event', (event) => event.type === 'log' && logs.push(event.data));
  mv = (await api('POST', '/api/projects', { title: 'Bar sinema' })).data.projectId;
  await api('POST', inProject('/canvases'), { name: 'Bar sinema' });
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji.', aspectRatio: '16:9' });
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Fungsi bar di piksel ----------

test('ukuran bar per rasio pada gambar 16:9: ukuran tetap, bar hitam penuh, bagian tengah tidak berubah (RGB)', (t) => {
  const source = noise(320, 180, 3);
  // Tinggi pita = round(320 / rasio); sisanya dibagi dua, bar bawah mendapat piksel ganjil.
  for (const [ratio, band, top, bottom] of [['2.39:1', 2.39, 23, 23], ['2:1', 2, 10, 10], ['1.85:1', 1.85, 3, 4]]) {
    const boxed = letterbox(source, bandOf(band));
    assert.deepEqual([boxed.image.width, boxed.image.height, boxed.image.channels, boxed.top, boxed.bottom], [320, 180, 3, top, bottom], ratio);
    assertBlackRows(boxed.image, 0, top, `${ratio} bar atas`);
    assertBlackRows(boxed.image, 180 - bottom, bottom, `${ratio} bar bawah`);
    assertSameRows(boxed.image, top, source, top, 180 - top - bottom, 0, `${ratio} tengah`);
    const visible = 320 / (180 - top - bottom);
    assert.ok(Math.abs(visible - band) < 0.02, `${ratio}: bagian terlihat ${visible.toFixed(3)}`);
    t.diagnostic(`${ratio} pada 320 x 180: bar atas ${top} px, bawah ${bottom} px, bagian terlihat 320 x ${180 - top - bottom} (${visible.toFixed(3)}:1)`);
  }
  assert.ok(!source.data.subarray(0, 320 * 3 * 23).every((byte) => byte === 0), 'gambar sumber tidak ikut diubah');
  // Ukuran yang biasa diberi model: 1920 x 1080 dan 1376 x 768 (beda 0,8% dari 16:9, tetap dianggap berasio frame).
  const hd = letterbox(solid(1920, 1080, [9, 9, 9]), bandOf(2.39));
  assert.deepEqual([hd.image.width, hd.image.height, hd.top, hd.bottom], [1920, 1080, 138, 139]);
  const near = letterbox(solid(1376, 768, [9, 9, 9]), bandOf(2.39));
  assert.deepEqual([near.image.width, near.image.height, near.top, near.bottom], [1376, 768, 96, 96]);
});

test('PNG RGBA: bar hitam pekat (alfa 255), bagian tengah termasuk alfanya tidak berubah', () => {
  const source = noise(320, 180, 4, 5);
  const boxed = letterbox(source, bandOf(2.39));
  assert.deepEqual([boxed.image.channels, boxed.top, boxed.bottom], [4, 23, 23]);
  assertBlackRows(boxed.image, 0, 23, 'bar atas RGBA');
  assertBlackRows(boxed.image, 157, 23, 'bar bawah RGBA');
  assertSameRows(boxed.image, 23, source, 23, 134, 0, 'tengah RGBA');
  // Lewat berkas: hasilnya PNG RGBA yang sama sesudah dibaca ulang.
  const viaFile = letterboxPng(encodePng(source), bandOf(2.39));
  assert.deepEqual([viaFile.top, viaFile.bottom, viaFile.width, viaFile.height], [23, 23, 320, 180]);
  assert.ok(decodePng(viaFile.bytes).data.equals(boxed.image.data));
});

test('sumber yang tidak berasio frame: pita tengah selebar gambar diberi bar sampai 16:9, tidak ada hasil kotak', (t) => {
  // Potongan lembar persegi (lembar lama berframe persegi): pita tengah 512 x 214 di kanvas 512 x 288.
  const square = noise(512, 512, 3, 7);
  const a = letterbox(square, bandOf(2.39));
  assert.deepEqual([a.image.width, a.image.height, a.top, a.bottom], [512, 288, 37, 37]);
  assertBlackRows(a.image, 0, 37, 'persegi atas');
  assertBlackRows(a.image, 251, 37, 'persegi bawah');
  assertSameRows(a.image, 37, square, 149, 214, 0, 'persegi tengah'); // 149 = floor((512 - 214) / 2)
  // Hasil 3:2 (ukuran image_gen Codex): pita 150 x 63 dari tengah, kanvas 150 x 84.
  const wide32 = noise(150, 100, 3, 8);
  const b = letterbox(wide32, bandOf(2.39));
  assert.deepEqual([b.image.width, b.image.height, b.top, b.bottom], [150, 84, 10, 11]);
  assertSameRows(b.image, 10, wide32, 18, 63, 0, '3:2 tengah');
  // Sel yang lebih lebar daripada pita: kiri dan kanannya yang dipotong, tinggi pita utuh.
  const strip = noise(300, 100, 3, 9);
  const c = letterbox(strip, bandOf(2.39));
  assert.deepEqual([c.image.width, c.image.height, c.top, c.bottom], [239, 134, 17, 17]);
  assertSameRows(c.image, 17, strip, 0, 100, 30, 'sel lebar tengah'); // 30 = floor((300 - 239) / 2)
  for (const [name, out] of [['persegi 512 x 512', a], ['3:2 150 x 100', b], ['sel lebar 300 x 100', c]]) {
    const ratio = out.image.width / out.image.height;
    assert.ok(Math.abs(ratio - FRAME) < 0.02, `${name}: hasil ${ratio.toFixed(3)}`);
    t.diagnostic(`${name} menjadi ${out.image.width} x ${out.image.height}, bar atas ${out.top} px, bawah ${out.bottom} px`);
  }
});

test('gambar terlalu kecil dan berkas bukan PNG: tidak diolah, alasannya dikembalikan', () => {
  assert.equal(letterbox(solid(1, 1, [1, 1, 1]), bandOf(2.39)), null);
  assert.equal(letterbox(solid(40, 22, [1, 1, 1]), bandOf(1.85)), null, 'bar 1.85:1 di 40 x 22 kurang dari 1 px');
  assert.deepEqual(letterboxPng(TINY, bandOf(2.39)), { skipped: 'Gambar 1 x 1 terlalu kecil untuk diberi bar.' });
  const jpeg = letterboxPng(JPEG, bandOf(2.39));
  assert.equal(typeof jpeg.skipped, 'string');
  assert.equal(jpeg.bytes, undefined);
  // blackBars: hanya baris yang diminta, sumber tidak berubah.
  const source = noise(8, 6, 3);
  const barred = blackBars(source, 1, 2);
  assertBlackRows(barred, 0, 1, 'atas');
  assertBlackRows(barred, 4, 2, 'bawah');
  assertSameRows(barred, 1, source, 1, 3);
  assert.notEqual(barred.data, source.data);
});

// ---------- Setelan dan kalimat prompt ----------

test('setelan: tanpa isian berarti tercentang 2.39:1; persen bar per rasio; frame tegak atau persegi tanpa bar', (t) => {
  assert.deepEqual(plan.CINEMA_RATIOS, ['2.39:1', '2:1', '1.85:1']);
  assert.deepEqual(plan.cinemaSettings({}), { enabled: true, ratio: '2.39:1' }, 'proyek lama tanpa isian');
  assert.deepEqual(plan.cinemaSettings({ cinemaBars: false, cinemaBarsRatio: '2:1' }), { enabled: false, ratio: '2:1' });
  assert.deepEqual(plan.cinemaSettings({ cinemaBarsRatio: '21:9' }), { enabled: true, ratio: '2.39:1' }, 'rasio tidak dikenal kembali ke bawaan');
  const percent = (settings, frame) => plan.cinemaBand(settings, frame)?.percent ?? null;
  assert.deepEqual(
    ['2.39:1', '2:1', '1.85:1'].map((ratio) => percent({ cinemaBarsRatio: ratio }, '16:9')),
    [12.8, 5.6, 2],
  );
  assert.equal(percent({}, '4:3'), 22.1);
  assert.equal(percent({}, '21:9'), 1.2, 'frame landscape yang hampir selebar pita mendapat bar tipis');
  for (const frame of ['9:16', '1:1', '3:4', 'auto', null, '2.39:1', '3:1']) assert.equal(plan.cinemaBand({}, frame), null, `frame ${frame}`);
  assert.equal(plan.cinemaBand({ cinemaBars: false }, '16:9'), null);
  assert.equal(plan.cinemaSentence(null), '');
  for (const ratio of plan.CINEMA_RATIOS) {
    const band = plan.cinemaBand({ cinemaBarsRatio: ratio }, '16:9');
    const sentence = plan.cinemaSentence(band);
    assert.ok(sentence.startsWith(`Compose for a ${ratio} cinema crop: the top and bottom ${band.percent}% of the image will be covered by black bars afterwards`), sentence);
    assert.equal(sentence.split('. ').length, 1, 'satu kalimat');
    assert.doesNotMatch(sentence, /\b(very|extremely|must|absolutely|strictly)\b|!/i, 'tanpa kata penguat');
    assert.ok(plan.cinemaSentence(band, true).startsWith(`Compose every frame for a ${ratio} cinema crop: the top and bottom ${band.percent}% of each frame`));
    t.diagnostic(`kalimat panel ${ratio}: ${sentence}`);
  }
  t.diagnostic(`kalimat lembar 2.39:1: ${plan.cinemaSentence(plan.cinemaBand({}, '16:9'), true)}`);
});

test('salinan klien sama dengan server: setelan, pita, kalimat, dan prompt akhir di panel', () => {
  assert.deepEqual(versi.CINEMA_RATIOS, plan.CINEMA_RATIOS);
  for (const settings of [{}, { cinemaBars: false }, { cinemaBars: true, cinemaBarsRatio: '2:1' }, { cinemaBarsRatio: '1.85:1' }, { cinemaBarsRatio: 'x' }]) {
    assert.deepEqual(versi.cinemaSettings(settings), plan.cinemaSettings(settings));
    for (const frame of ['16:9', '4:3', '9:16', '1:1', 'auto', null]) {
      const server = plan.cinemaBand(settings, frame);
      assert.deepEqual(versi.cinemaBand(settings, frame), server);
      for (const sheet of [false, true]) assert.equal(versi.cinemaSentence(server, sheet), plan.cinemaSentence(server, sheet));
    }
  }
  const sentence = plan.cinemaSentence(plan.cinemaBand({}, '16:9'));
  assert.equal(versi.cinemaCharsText(sentence), plan.cinemaCharsText(sentence));
  assert.equal(plan.cinemaCharsText(sentence), `Kalimat bar sinema menyumbang ${sentence.length + 2} karakter; centangnya ada di Pengaturan.`);
  // Pratinjau "Prompt akhir" di panel menyisipkan kalimat yang sama, di tempat yang sama dengan server.
  const proj = { settings: { stylePrompt: 'Gaya uji.', aspectRatio: '16:9' }, assets: [{ id: 'as_000000000001', kind: 'prop', name: 'Kunci', description: 'Chrome key.', images: [] }] };
  const panel = { prompt: 'Tangan memegang kunci.', assetIds: ['as_000000000001'], aspectRatio: null };
  const client = finalPrompt(proj, { styleOverride: '' }, panel);
  assert.equal(client.prompt, plan.composePrompt(proj, { styleOverride: '' }, panel, null, null, null, sentence));
  assert.equal(client.prompt, `Tangan memegang kunci.\n\n${sentence}\n\nChrome key.\n\nGaya uji.`);
  assert.equal(client.cinema, sentence);
  assert.equal(finalPrompt({ ...proj, settings: { ...proj.settings, cinemaBars: false } }, { styleOverride: '' }, panel).prompt, 'Tangan memegang kunci.\n\nChrome key.\n\nGaya uji.');
  assert.equal(finalPrompt(proj, { styleOverride: '' }, { ...panel, aspectRatio: '9:16' }).cinema, '', 'panel tegak tanpa kalimat bar');
  // Keterangan di layar.
  assert.equal(versi.barsCaption({}), '');
  assert.equal(versi.barsCaption({ cinemaBars: { ratio: '2.39:1', top: 23, bottom: 23 } }), ' · bar sinema 2.39:1');
  assert.equal(versi.barsCaption({ cinemaBars: { ratio: '2.39:1', skipped: 'x' } }), ' · bar sinema 2.39:1 belum menempel di berkas ini');
  assert.equal(versi.barsProblem({ cinemaBars: { ratio: '2.39:1', top: 1, bottom: 1 } }), null);
  assert.equal(
    versi.barsProblem({ cinemaBars: { ratio: '2.39:1', skipped: 'Berkas JPG tidak bisa diolah di server (hanya PNG).' } }),
    'Bar sinema 2.39:1 belum menempel di berkas ini. Berkas JPG tidak bisa diolah di server (hanya PNG). Gambarnya disimpan apa adanya.',
  );
  assert.match(versi.cinemaPlanText({ cinema: { ratio: '2.39:1', percent: 12.8 } }), /^Bar sinema 2\.39:1: hasilnya diberi bar hitam atas dan bawah \(masing-masing 12,8% tinggi gambar\)\. Berkas asli tanpa bar tetap disimpan\.$/);
  assert.match(versi.cinemaPlanText({ cinema: { ratio: '2:1', percent: 5.6 }, storyboard: {} }), /lembarnya disimpan apa adanya, potongan tiap frame diberi bar/);
  assert.equal(versi.cinemaPlanText({}), null);
});

test('lembar susunan memakai cover: bar gambar sub tidak hilang, dan menipis tepat ke 12,8% bila sel lebih pendek', (t) => {
  // Rasio bar pada sel: baris hitam di atas sel dibagi tinggi sel. Batas longgar 1,5 poin untuk sambungan skala.
  const barShare = (picture, cellRatio) => {
    const grid = { columns: 1, rows: 1 };
    const { image, cells } = compose.blankSheet(grid, cellRatio, 1);
    compose.placeFrame(image, cells[0], picture);
    const [cell] = cells;
    const middle = cell.x + Math.floor(cell.width / 2);
    const dark = (row) => image.data[((cell.y + row) * image.width + middle) * 3] < 40;
    let top = 0;
    while (top < cell.height && dark(top)) top += 1;
    let bottom = 0;
    while (bottom < cell.height && dark(cell.height - 1 - bottom)) bottom += 1;
    return { top: (top / cell.height) * 100, bottom: (bottom / cell.height) * 100, cell };
  };
  const barred = (width, height, frame) => letterbox(solid(width, height, [200, 180, 160]), { band: 2.39, frame }).image;
  // Sel dan gambar sama-sama 16:9 (kasus biasa): cover tidak memotong, bar tetap 12,8%.
  const same = barShare(barred(640, 360, FRAME), '16:9');
  assert.ok(Math.abs(same.top - 12.8) < 1.5 && Math.abs(same.bottom - 12.8) < 1.5, JSON.stringify(same));
  // Gambar 4:3 ber-bar (22,1% per sisi) di sel 16:9: cover memotong atas dan bawah, bar menipis menjadi 12,8%.
  const tall = barShare(barred(640, 480, 4 / 3), '16:9');
  assert.ok(Math.abs(tall.top - 12.8) < 1.5 && Math.abs(tall.bottom - 12.8) < 1.5, JSON.stringify(tall));
  // Gambar 16:9 ber-bar di sel 4:3: cover memotong kiri dan kanan, tebal bar terhadap tinggi tetap 12,8%.
  const narrow = barShare(barred(640, 360, FRAME), '4:3');
  assert.ok(Math.abs(narrow.top - 12.8) < 1.5 && Math.abs(narrow.bottom - 12.8) < 1.5, JSON.stringify(narrow));
  t.diagnostic(`bar di sel: sama rasio ${same.top.toFixed(1)}%/${same.bottom.toFixed(1)}%, gambar 4:3 di sel 16:9 ${tall.top.toFixed(1)}%/${tall.bottom.toFixed(1)}%, gambar 16:9 di sel 4:3 ${narrow.top.toFixed(1)}%/${narrow.bottom.toFixed(1)}%`);
});

// ---------- Rute setelan dan pratinjau ----------

test('proyek lama tanpa isian: tidak ditulis ulang, pratinjau memakai bawaan tercentang 2.39:1', async () => {
  assert.equal(fs.readFileSync(path.join(oldDir, 'project.json'), 'utf8'), oldText, 'tidak ada migrasi untuk bawaan ini');
  const old = await project(OLD_ID);
  assert.equal(old.version, 9);
  assert.equal('cinemaBars' in old.settings, false);
  assert.equal('cinemaBarsRatio' in old.settings, false);
  const chorus = old.scenes.find((scene) => scene.title === 'Chorus').panels[0];
  const { status, data } = await api('POST', inProject('/generate/preview', OLD_ID), { panelIds: [chorus.id] });
  assert.equal(status, 200, JSON.stringify(data));
  const [item] = data.items;
  assert.deepEqual(item.cinema, { ratio: '2.39:1', percent: 12.8 });
  assert.ok(item.prompt.includes(plan.cinemaSentence(plan.cinemaBand({}, '16:9'))), item.prompt);
  assert.equal('cinemaBars' in (await project(OLD_ID)).settings, false, 'bawaan dipakai tanpa menyimpan isian ke proyek lama');
});

let sceneId;
let single;

test('rute setelan: nilai tidak sah 400, rasio dan centang tersimpan dan mengubah kalimat di pratinjau', async (t) => {
  sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  single = await newPanel(sceneId, 'Tunggal', 'Seorang penari berdiri di tengah panggung.');
  const preview = async () => (await api('POST', inProject('/generate/preview'), { panelIds: [single] })).data.items[0];
  const sentenceOf = (ratio) => plan.cinemaSentence(plan.cinemaBand({ cinemaBarsRatio: ratio }, '16:9'));

  let item = await preview();
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.cinema, { ratio: '2.39:1', percent: 12.8 }, 'proyek baru: bawaan tercentang 2.39:1');
  assert.equal(item.prompt, `Seorang penari berdiri di tengah panggung.\n\n${sentenceOf('2.39:1')}\n\nGaya uji.`);
  t.diagnostic(`prompt panel dengan bar sinema 2.39:1:\n${item.prompt}`);

  for (const [patch, message] of [
    [{ cinemaBars: 'ya' }, 'Isian "cinemaBars" harus true atau false.'],
    [{ cinemaBars: 1 }, 'Isian "cinemaBars" harus true atau false.'],
    [{ cinemaBars: null }, 'Isian "cinemaBars" harus true atau false.'],
    [{ cinemaBarsRatio: '21:9' }, 'Rasio bar sinema harus salah satu dari: 2.39:1, 2:1, 1.85:1.'],
    [{ cinemaBarsRatio: null }, 'Rasio bar sinema harus salah satu dari: 2.39:1, 2:1, 1.85:1.'],
  ]) {
    const res = await api('PATCH', inProject('/settings'), patch);
    assert.deepEqual([res.status, res.data.error], [400, message], JSON.stringify(patch));
  }
  assert.equal('cinemaBars' in (await project()).settings, false, 'nilai yang ditolak tidak tersimpan');

  for (const [ratio, percent] of [['2:1', 5.6], ['1.85:1', 2]]) {
    assert.equal((await api('PATCH', inProject('/settings'), { cinemaBarsRatio: ratio })).status, 200);
    item = await preview();
    assert.deepEqual(item.cinema, { ratio, percent });
    assert.ok(item.prompt.includes(sentenceOf(ratio)));
  }
  assert.equal((await api('PATCH', inProject('/settings'), { cinemaBars: false })).status, 200);
  item = await preview();
  assert.equal('cinema' in item, false);
  assert.equal(item.prompt, 'Seorang penari berdiri di tengah panggung.\n\nGaya uji.', 'centang mati: prompt seperti sebelum fitur ini');
  // Panel tegak di proyek bercentang: tanpa kalimat dan tanpa bar.
  await api('PATCH', inProject('/settings'), { cinemaBars: true, cinemaBarsRatio: '2.39:1' });
  await api('PATCH', inProject(`/panels/${single}`), { aspectRatio: '9:16' });
  item = await preview();
  assert.equal('cinema' in item, false);
  assert.doesNotMatch(item.prompt, /cinema crop/);
  await api('PATCH', inProject(`/panels/${single}`), { aspectRatio: null });
  assert.deepEqual((await project()).settings.cinemaBars, true);
});

// ---------- Generate: gambar panel ----------

test('generate gambar panel: berkas utama ber-bar 16:9, berkas asli tersimpan, rekaman mencatat keduanya', async () => {
  const source = noise(320, 180, 3, 21);
  download = { bytes: encodePng(source), type: 'image/png' };
  const panel = await generate(single, 1);
  const [image] = panel.images;
  assert.equal(panel.activeImageId, image.id);
  assert.deepEqual(image.cinemaBars, { ratio: '2.39:1', top: 23, bottom: 23 });
  assert.equal(image.file, `${image.id}.png`);
  assert.equal(image.unboxedFile, `${image.id}-asli.png`);
  const boxed = readImage(image.file);
  assert.deepEqual([boxed.width, boxed.height], [320, 180]);
  assertBlackRows(boxed, 0, 23, 'bar atas');
  assertBlackRows(boxed, 157, 23, 'bar bawah');
  assertSameRows(boxed, 23, source, 23, 134, 0, 'tengah');
  assert.ok(fs.readFileSync(path.join(imagesDir(), image.unboxedFile)).equals(download.bytes), 'berkas asli tanpa bar sama persis dengan unduhan');
  assert.equal(image.bytes, fs.statSync(path.join(imagesDir(), image.file)).size, '`bytes` ukuran berkas utama');
  assert.ok(image.prompt.includes('Compose for a 2.39:1 cinema crop'));
  assert.ok(logs.some((entry) => entry.message.includes(`tersimpan (${image.file}). Bar sinema 2.39:1 ditempel; asli tanpa bar di ${image.unboxedFile}.`)), 'log menyebut bar dan berkas asli');
  // Berkas asli bisa dibuka lewat rute gambar yang sama.
  const served = await realFetch(`${BASE}/images/${mv}/${image.unboxedFile}`);
  assert.equal(served.status, 200);
});

test('JPEG dan WebP dari Topview: disimpan tanpa bar, bertanda jujur di rekaman, dan tercatat di log', async () => {
  for (const [type, extension, count] of [['image/jpeg', 'jpg', 2], ['image/webp', 'webp', 3]]) {
    download = { bytes: Buffer.concat([JPEG, Buffer.from(type)]), type };
    const before = logs.length;
    const panel = await generate(single, count);
    const image = panel.images.at(-1);
    assert.equal(image.file, `${image.id}.${extension}`);
    assert.deepEqual(image.cinemaBars, { ratio: '2.39:1', skipped: `Berkas ${extension.toUpperCase()} tidak bisa diolah di server (hanya PNG).` });
    assert.equal('unboxedFile' in image, false);
    assert.ok(fs.readFileSync(path.join(imagesDir(), image.file)).equals(download.bytes), 'berkas disimpan apa adanya');
    assert.ok(!fs.existsSync(path.join(imagesDir(), `${image.id}-asli.png`)));
    const warn = logs.slice(before).find((entry) => entry.level === 'warn' && entry.message.includes('bar sinema 2.39:1 tidak ditempel'));
    assert.ok(warn, 'ada baris log peringatan');
    assert.ok(warn.message.includes(image.file) && warn.message.includes('berkas disimpan apa adanya'), warn.message);
    assert.equal(versi.barsCaption(image), ' · bar sinema 2.39:1 belum menempel di berkas ini');
    assert.ok(versi.barsProblem(image).startsWith('Bar sinema 2.39:1 belum menempel di berkas ini.'));
  }
  // PNG yang terlalu kecil diperlakukan sama: disimpan apa adanya dengan alasan.
  download = { bytes: TINY, type: 'image/png' };
  const tiny = (await generate(single, 4)).images.at(-1);
  assert.deepEqual(tiny.cinemaBars, { ratio: '2.39:1', skipped: 'Gambar 1 x 1 terlalu kecil untuk diberi bar.' });
  assert.ok(fs.readFileSync(path.join(imagesDir(), tiny.file)).equals(TINY));
});

test('centang mati: hasil disimpan apa adanya tanpa isian tambahan; hapus versi ber-bar memindah kedua berkasnya', async () => {
  const source = encodePng(noise(320, 180, 3, 22));
  download = { bytes: source, type: 'image/png' };
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
  const plain = (await generate(single, 5)).images.at(-1);
  assert.equal('cinemaBars' in plain, false);
  assert.equal('unboxedFile' in plain, false);
  assert.ok(fs.readFileSync(path.join(imagesDir(), plain.file)).equals(source));
  await api('PATCH', inProject('/settings'), { cinemaBars: true });

  const [barred] = (await findPanel(single)).images;
  assert.ok(barred.unboxedFile);
  // "Jadikan aset" menyalin berkas asli tanpa bar, supaya acuan aset tidak membawa bar hitam.
  const made = await api('POST', inProject('/assets'), { kind: 'prop', name: 'Dari panel', fromImage: { panelId: single, imageId: barred.id } });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const copied = fs.readFileSync(path.join(dataDir, 'projects', mv, 'assets', made.data.asset.images[0].file));
  assert.ok(copied.equals(fs.readFileSync(path.join(imagesDir(), barred.unboxedFile))));

  assert.equal((await api('DELETE', inProject(`/panels/${single}/images/${barred.id}`))).status, 200);
  for (const file of [barred.file, barred.unboxedFile]) {
    assert.ok(!fs.existsSync(path.join(imagesDir(), file)), `${file} keluar dari images/`);
    assert.ok(fs.existsSync(path.join(trashDir(), file)), `${file} ada di trash/`);
  }
});

// ---------- Generate: lembar induk dan potongannya ----------

/** Lembar 640 x 360 berisi 2 x 2 frame 288 x 162 (16:9) acak dengan gutter putih. */
function syntheticSheet() {
  const sheet = solid(640, 360, [255, 255, 255]);
  const frames = [];
  for (let index = 0; index < 4; index += 1) {
    const frame = noise(288, 162, 3, 40 + index);
    // Piksel acak yang kebetulan hampir putih digelapkan supaya tidak terbaca sebagai gutter.
    for (let at = 0; at < frame.data.length; at += 1) if (frame.data[at] > 230) frame.data[at] = 230;
    const x = 16 + (index % 2) * 320;
    const y = 9 + Math.floor(index / 2) * 180;
    for (let row = 0; row < 162; row += 1) frame.data.copy(sheet.data, ((y + row) * 640 + x) * 3, row * 288 * 3, (row + 1) * 288 * 3);
    frames.push(frame);
  }
  return { sheet, frames };
}

let parent;
let subs;

test('generate lembar induk: lembar disimpan apa adanya, potongan tiap sub 16:9 ber-bar dengan potongan asli tersimpan', async (t) => {
  parent = await newPanel(sceneId, 'Induk', 'Adegan latihan.');
  const items = ['Buka', 'Lompat', 'Putar', 'Tutup'].map((title) => ({ title, prompt: `Shot ${title}.` }));
  subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: parent })).data.panelIds;
  assert.equal((await findPanel(parent)).storyboardSheet, true);
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [parent] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.cinema, { ratio: '2.39:1', percent: 12.8 });
  const [head] = item.prompt.split('\n');
  assert.ok(head.includes(plan.cinemaSentence(plan.cinemaBand({}, '16:9'), true)), head);
  assert.match(head, /one landscape 16:9 picture.*Compose every frame for a 2\.39:1 cinema crop.*Each frame has its frame number/s, 'sesudah kalimat bentuk frame, sebelum kalimat nomor frame');
  assert.doesNotMatch(item.prompt, /Compose for a 2\.39:1 cinema crop/, 'kalimat panel tunggal tidak ikut di lembar');
  t.diagnostic(`kepala prompt lembar dengan bar sinema:\n${head}`);

  const { sheet, frames } = syntheticSheet();
  download = { bytes: encodePng(sheet), type: 'image/png' };
  const done = await generate(parent, 1);
  const [image] = done.images;
  assert.equal('cinemaBars' in image, false, 'lembar tidak diberi bar');
  assert.equal('unboxedFile' in image, false);
  assert.ok(fs.readFileSync(path.join(imagesDir(), image.file)).equals(download.bytes), 'lembar disimpan apa adanya');

  for (const [index, id] of subs.entries()) {
    const sub = await waitForPanel(id, (panel) => panel.images.some((item) => item.cropOf), `potongan sub ${index + 1}`);
    const crop = sub.images.find((item) => item.cropOf);
    assert.equal(sub.activeImageId, crop.id);
    assert.deepEqual([crop.cropOf.imageId, crop.cropOf.frame, crop.cropOf.approx], [image.id, index + 1, false]);
    assert.deepEqual(crop.cropOf.box, { x: 16 + (index % 2) * 320, y: 9 + Math.floor(index / 2) * 180, width: 288, height: 162 });
    // Pita 288 x 121 (round(288 / 2.39)); bar atas 20 px, bawah 21 px.
    assert.deepEqual(crop.cinemaBars, { ratio: '2.39:1', top: 20, bottom: 21 });
    assert.equal(crop.unboxedFile, `${crop.id}-asli.png`);
    const boxed = readImage(crop.file);
    assert.deepEqual([boxed.width, boxed.height], [288, 162], 'potongan 16:9, bukan kotak');
    assertBlackRows(boxed, 0, 20, `sub ${index + 1} bar atas`);
    assertBlackRows(boxed, 141, 21, `sub ${index + 1} bar bawah`);
    assertSameRows(boxed, 20, frames[index], 20, 121, 0, `sub ${index + 1} tengah`);
    assert.ok(readImage(crop.unboxedFile).data.equals(frames[index].data), 'potongan asli tanpa bar tersimpan utuh');
    assert.equal(crop.bytes, fs.statSync(path.join(imagesDir(), crop.file)).size);
  }
});

test('lembar disusun dari gambar sub yang ber-bar: bar ikut di tiap sel; potongan manual dari Galeri juga ber-bar', async () => {
  const composed = await api('POST', inProject(`/panels/${parent}/sub-sheets`));
  assert.equal(composed.status, 200, JSON.stringify(composed.data));
  assert.deepEqual([composed.data.frames, composed.data.empty], [4, 0]);
  const sheetImage = (await findPanel(parent)).images.find((item) => item.id === composed.data.imageId);
  assert.equal('cinemaBars' in sheetImage, false, 'lembar susunan sendiri tidak diberi bar tambahan');
  const picture = readImage(sheetImage.file);
  const { cells } = compose.blankSheet({ columns: 2, rows: 2 }, '16:9', 4);
  for (const [index, cell] of cells.entries()) {
    const pixel = (row) => picture.data.subarray(((cell.y + row) * picture.width + cell.x + 100) * 3, ((cell.y + row) * picture.width + cell.x + 100) * 3 + 3);
    // Bar potongan 20 dan 21 dari 162 baris, jadi sekitar 53 dan 56 dari 432 baris sel.
    for (const row of [5, 40, cell.height - 45, cell.height - 6]) assert.ok(Math.max(...pixel(row)) < 30, `sel ${index + 1} baris ${row} bagian dari bar`);
    assert.ok(Math.max(...pixel(Math.floor(cell.height / 2))) > 30, `sel ${index + 1} tengah berisi gambar`);
  }

  // Potongan sub ke-3 dihapus lalu dipotong ulang lewat tombol Galeri: tetap ber-bar, berkas asli tersimpan.
  const third = (await findPanel(subs[2])).images.find((item) => item.cropOf);
  await api('DELETE', inProject(`/panels/${subs[2]}/images/${third.id}`));
  assert.ok(fs.existsSync(path.join(trashDir(), third.unboxedFile)), 'potongan asli ikut ke trash');
  const sheetId = third.cropOf.imageId;
  const redo = await api('POST', inProject(`/panels/${parent}/images/${sheetId}/crops`));
  assert.deepEqual(redo.data.panelIds, [subs[2]]);
  const again = (await findPanel(subs[2])).images.find((item) => item.cropOf);
  assert.deepEqual(again.cinemaBars, { ratio: '2.39:1', top: 20, bottom: 21 });
  assert.ok(fs.existsSync(path.join(imagesDir(), again.unboxedFile)));
});

// ---------- Hasil Tandai ----------

/** Menaruh gambar di panel tanpa generate, lalu menjalankan penyimpan hasil Tandai dengan hasil persegi merah. */
async function markOn(panelId, image, box) {
  const id = store.newId('img');
  const file = `${id}.png`;
  fs.writeFileSync(path.join(imagesDir(), file), encodePng(image.picture));
  store.addPanelImage(panelId, { id, file, model: 'm', modelName: 'M', taskType: 'text_to_image', parameters: { aspectRatio: '16:9' }, prompt: 'asal', assetIds: [], outfitIds: {}, createdAt: new Date().toISOString(), cost: null, ...image.fields });
  const found = store.findPanel(mv, panelId);
  const origin = found.panel.images.find((item) => item.id === id);
  const source = decodePng(fs.readFileSync(path.join(imagesDir(), file)));
  const crop = cropFor(box, source.width, source.height);
  const mark = { id: store.newId('mk'), box, crop, assetId: null, assetName: 'Uji', scope: 'face', instruction: '', outfitId: null, prompt: 'p', attachments: [] };
  const failures = [];
  await markResult.storeMarkResult({
    projectId: mv, panelId, job: { fromImageId: id }, mark, origin, source,
    sent: encodePng(cropForCodex(source, crop)),
    bytes: encodePng(solid(256, 256, [220, 20, 20])),
    extension: 'png', who: 'Codex',
    image: { model: 'codex', modelName: 'Codex', cost: { quota: 'codex', estimate: null, actual: null } },
    record: {}, spent: 'Uji.', fail: (code, message) => failures.push([code, message]),
  });
  assert.deepEqual(failures, []);
  return { source, result: (await findPanel(panelId)).images.at(-1) };
}

test('hasil Tandai: gambar asal ber-bar tetap ber-bar walau kotak menyentuh bar; gambar asal tanpa bar mengikuti setelan', async () => {
  const markPanel = await newPanel(sceneId, 'Tandai', 'Panel untuk Tandai.');
  const box = { x: 200, y: 0, side: 150 }; // menyentuh bar atas
  // 1. Gambar asal ber-bar (640 x 360, bar 46 dan 46).
  const base = noise(640, 360, 3, 60);
  const first = letterbox(base, bandOf(2.39));
  assert.deepEqual([first.top, first.bottom], [46, 46]);
  const a = await markOn(markPanel, { picture: first.image, fields: { cinemaBars: { ratio: '2.39:1', top: 46, bottom: 46 }, unboxedFile: 'tidak-dipakai.png' } }, box);
  assert.deepEqual(a.result.cinemaBars, { ratio: '2.39:1', top: 46, bottom: 46 });
  assert.equal('unboxedFile' in a.result, false, 'tempelan dibuat di atas gambar ber-bar, jadi tidak ada versi tanpa bar');
  const pastedA = readImage(a.result.file);
  assertBlackRows(pastedA, 0, 46, 'bar atas sesudah tempel');
  assertBlackRows(pastedA, 314, 46, 'bar bawah sesudah tempel');
  const redAt = (image, x, y) => image.data[(y * image.width + x) * 3] > 150 && image.data[(y * image.width + x) * 3 + 1] < 90;
  assert.ok(redAt(pastedA, 275, 100), 'isi kotak di bawah bar memang diganti');
  assert.equal(a.result.mark.decision, null);

  // 2. Gambar asal tanpa bar berasio frame, centang hidup: hasil ber-bar, tempelan tanpa bar disimpan sebagai berkas asli.
  const b = await markOn(markPanel, { picture: base, fields: {} }, box);
  assert.deepEqual(b.result.cinemaBars, { ratio: '2.39:1', top: 46, bottom: 46 });
  assert.equal(b.result.unboxedFile, `${b.result.id}-asli.png`);
  assertBlackRows(readImage(b.result.file), 0, 46, 'bar atas hasil');
  const unboxed = readImage(b.result.unboxedFile);
  assert.deepEqual([unboxed.width, unboxed.height], [640, 360]);
  assert.ok(redAt(unboxed, 275, 20), 'berkas asli memuat tempelan sampai ke tepi atas');

  // 3. Gambar asal tanpa bar yang tidak berasio frame (400 x 300): ukuran tidak diubah, bertanda belum menempel.
  const c = await markOn(markPanel, { picture: noise(400, 300, 3, 61), fields: {} }, { x: 100, y: 50, side: 130 });
  assert.deepEqual(c.result.cinemaBars, { ratio: '2.39:1', skipped: 'Gambar asal 400 x 300 tidak berasio frame, jadi hasil Tandai dibiarkan tanpa bar supaya kotak tandanya tetap pas.' });
  const pastedC = readImage(c.result.file);
  assert.deepEqual([pastedC.width, pastedC.height], [400, 300]);
  assert.ok(logs.some((entry) => entry.level === 'warn' && entry.message.includes(`tidak ditempel ke hasil tandai ${c.result.file}`)));

  // 4. Centang mati: hasil Tandai dari gambar tanpa bar tidak diberi apa-apa.
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
  const d = await markOn(markPanel, { picture: base, fields: {} }, box);
  assert.equal('cinemaBars' in d.result, false);
  assert.equal('unboxedFile' in d.result, false);
  await api('PATCH', inProject('/settings'), { cinemaBars: true });
});

// ---------- "Prompt akhir" di panel tanpa aset ----------

/** Prompt akhir yang dihitung PanelAssets (public/js/aset-view.js), dengan model dari rute models proyek seperti modelForPanel. */
function clientFinal(p, scene, panel, models) {
  return panelFinalPrompt(p, scene, panel, models.find((item) => item.model === (panel.model || p.settings.model)) || null);
}

/** Klien dan rencana server untuk satu panel. Codex direncanakan langsung dengan status siap: tanpa menanyai Codex. */
async function bothSides(projectId, panelId) {
  const p = await project(projectId);
  const scene = p.scenes.find((item) => item.panels.some((panel) => panel.id === panelId));
  const panel = scene.panels.find((item) => item.id === panelId);
  const { models } = (await api('GET', inProject('/models', projectId))).data;
  const client = clientFinal(p, scene, panel, models);
  if (panel.model === codexImage.CODEX_MODEL) {
    const planned = codexImage.planCodexPanel(projectId, panelId, { state: 'ready' });
    return { panel, client, server: planned.composedPrompt, planned };
  }
  const { status, data } = await api('POST', inProject('/generate/preview', projectId), { panelIds: [panelId] });
  assert.equal(status, 200, JSON.stringify(data));
  return { panel, client, server: data.items[0].prompt, planned: data.items[0] };
}

test('panel tanpa aset: prompt akhir di layar sama dengan rencana server, Topview dan Codex, bar nyala dan mati', async (t) => {
  const text = 'Penari melompat di bawah lampu sorot.';
  // Keadaan pertama PanelAssets: proyek tanpa aset sama sekali.
  const lone = (await api('POST', '/api/projects', { title: 'Tanpa aset' })).data.projectId;
  await api('POST', inProject('/canvases', lone), { name: 'Tanpa aset' });
  await api('PATCH', inProject('/settings', lone), { stylePrompt: 'Gaya uji.', aspectRatio: '16:9' });
  const loneScene = (await api('POST', inProject('/scenes', lone))).data.sceneId;
  const lonePanel = (await api('POST', inProject(`/scenes/${loneScene}/panels`, lone))).data.panelId;
  await api('PATCH', inProject(`/panels/${lonePanel}`, lone), { title: 'Tanpa aset', prompt: text });
  // Keadaan kedua: proyek punya aset, panel tidak memilih satu pun. Deskripsi aset itu tidak boleh ikut.
  await api('POST', inProject('/assets'), { kind: 'prop', name: 'Tidak dipilih', description: 'Chrome key.' });
  const bare = await newPanel(sceneId, 'Tanpa aset', text);
  assert.equal((await project(lone)).assets.length, 0);
  assert.ok((await project()).assets.length > 0);

  const sentence = plan.cinemaSentence(plan.cinemaBand({}, '16:9'));
  for (const cinemaBars of [true, false]) {
    for (const [projectId, panelId, where] of [[lone, lonePanel, 'proyek tanpa aset'], [mv, bare, 'panel tanpa aset']]) {
      await api('PATCH', inProject('/settings', projectId), { cinemaBars });
      for (const model of [null, codexImage.CODEX_MODEL]) {
        await api('PATCH', inProject(`/panels/${panelId}`, projectId), { model });
        const label = `${where}, ${model ? 'Codex' : 'Topview'}, bar ${cinemaBars ? 'nyala' : 'mati'}`;
        const { panel, client, server, planned } = await bothSides(projectId, panelId);
        assert.deepEqual(panel.assetIds, [], label);
        assert.deepEqual([planned.problems, planned.references, planned.taskType], [[], [], 'text_to_image'], label);
        assert.equal(client.prompt, server, label);
        assert.equal(client.prompt, cinemaBars ? `${text}\n\n${sentence}\n\nGaya uji.` : `${text}\n\nGaya uji.`, label);
        assert.equal(client.cinema, cinemaBars ? sentence : '', label);
        if (model) assert.equal(planned.inputs.length, 0, `${label}: tanpa lampiran, jadi tanpa daftar acuan di awal prompt`);
      }
    }
  }

  // Lewat batas Topview: pesan di layar sama dengan masalah di rencana server, dan tidak menyebut aset. Codex tidak dibatasi 4000.
  await api('PATCH', inProject(`/panels/${bare}`), { prompt: 'Penari melompat di bawah lampu sorot. '.repeat(90).trim(), model: null });
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji panjang. '.repeat(40).trim() });
  for (const cinemaBars of [true, false]) {
    await api('PATCH', inProject('/settings'), { cinemaBars });
    await api('PATCH', inProject(`/panels/${bare}`), { model: null });
    const topview = await bothSides(mv, bare);
    assert.equal(topview.client.prompt, topview.server);
    assert.ok(topview.client.prompt.length > FINAL_PROMPT_MAX, `${topview.client.prompt.length} karakter`);
    const message = promptLimitText(topview.client);
    assert.deepEqual(topview.planned.problems, [message], `bar ${cinemaBars ? 'nyala' : 'mati'}`);
    assert.doesNotMatch(message, /aset/);
    t.diagnostic(`pesan batas panel tanpa aset, bar ${cinemaBars ? 'nyala' : 'mati'}: ${message}`);
    await api('PATCH', inProject(`/panels/${bare}`), { model: codexImage.CODEX_MODEL });
    const codex = await bothSides(mv, bare);
    assert.equal(codex.client.prompt, codex.server);
    assert.deepEqual(codex.planned.problems, []);
  }
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji.', cinemaBars: true });

  // Cabang pesan yang menyebut aset dan setelan juga sama dengan validatePrompt server ditambah kalimat bar.
  for (const [assetChars, outfitChars] of [[0, 0], [120, 0], [300, 90]]) {
    for (const cinema of ['', sentence]) {
      const prompt = 'x'.repeat(FINAL_PROMPT_MAX + 1);
      const server = plan.validatePrompt({ prompt: 'p' }, prompt, assetChars, outfitChars);
      assert.equal(promptLimitText({ prompt, assetChars, outfitChars, cinema }), cinema ? `${server} ${plan.cinemaCharsText(cinema)}` : server);
    }
  }
});

// ---------- "Prompt akhir" di panel lembar storyboard, dan rasio yang diminta ke model Topview ----------

const upload = (route) => realFetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: TINY }).then((response) => response.json());

/** Karakter bergambar dengan satu detail wajah, kartunya dianggap siap di canvas proyek (pemetaan saja, tanpa Topview). */
async function readyCharacter(name, description) {
  const { asset } = (await api('POST', inProject('/assets'), { kind: 'character', name, description })).data;
  await upload(inProject(`/assets/${asset.id}/images`));
  const { asset: fresh } = await upload(inProject(`/assets/${asset.id}/faces`));
  store.setAssetTopview(mv, asset.id, (await project()).settings.canvasId, {
    nodeId: `node_${asset.id}`,
    shortCode: `chr_${asset.id.slice(3, 9)}`,
    consistencyStatus: 'projected',
    primaryImageId: fresh.activeImageId,
    faceNodes: Object.fromEntries(fresh.faceImages.map((face, n) => [face.id, `node_wajah_${asset.id}_${n}`])),
  });
  return fresh;
}

let sheetCase; // { owner, hold, close }: dipakai tes batas lembar sesudah ini

test('lembar storyboard: prompt akhir di layar sama dengan prompt lembar yang dikirim, Topview dan Codex, bar nyala dan mati', async (t) => {
  const scene = (await api('POST', inProject('/scenes'))).data.sceneId;
  const dancer = await readyCharacter('Penari Lembar', 'Woman, red dress.');
  const key = (await api('POST', inProject('/assets'), { kind: 'prop', name: 'Kunci Lembar', description: 'Small brass key.' })).data.asset;
  const owner = await newPanel(scene, 'Induk lembar', 'Latihan di studio.');
  const items = [['Masuk', 'Penari masuk.'], ['Kunci', 'Tangan memegang kunci.'], ['Tutup', 'Lampu padam.']].map(([title, prompt]) => ({ title, prompt }));
  const [enter, hold, close] = (await api('POST', inProject(`/scenes/${scene}/panels`), { items, parentId: owner })).data.panelIds;
  sheetCase = { owner, hold, close };
  await api('PATCH', inProject(`/panels/${enter}`), { prompt: `@{${dancer.id}} masuk dari kiri.` });
  await api('PATCH', inProject(`/panels/${hold}`), { assetIds: [key.id] });
  // Panel utama kedua: lembarnya dari panel utama scene (sejajar), bukan dari sub.
  const closing = await newPanel(scene, 'Penutup', `@{${dancer.id}} membungkuk.`);
  await api('PATCH', inProject(`/panels/${closing}`), { storyboardSheet: true });
  // Sub bercentang: lembarnya dari sub sejajar di bawah induk yang sama.
  await api('PATCH', inProject(`/panels/${enter}`), { storyboardSheet: true });
  assert.equal((await findPanel(owner)).storyboardSheet, true, 'induk otomatis lembar storyboard');

  const wrong = [];
  for (const cinemaBars of [true, false]) {
    await api('PATCH', inProject('/settings'), { cinemaBars });
    for (const [panelId, where] of [[owner, 'induk dengan sub'], [enter, 'sub bercentang'], [closing, 'panel utama tanpa sub']]) {
      for (const aspectRatio of [null, '9:16']) {
        for (const model of [null, codexImage.CODEX_MODEL]) {
          await api('PATCH', inProject(`/panels/${panelId}`), { model, aspectRatio });
          const label = `${where}, ${model ? 'Codex' : 'Topview'}, rasio ${aspectRatio || '16:9 proyek'}, bar ${cinemaBars ? 'nyala' : 'mati'}`;
          const { client, server, planned } = await bothSides(mv, panelId);
          assert.ok(planned.storyboard, `${label}: server merencanakan lembar`);
          assert.match(server, /One storyboard sheet image: a grid of \d numbered frames/, label);
          assert.ok(server.includes(model ? '<<@image1>>' : `<<@chr_${dancer.id.slice(3, 9)}>>`), `${label}: token acuan ada di prompt lembar`);
          const band = !aspectRatio && cinemaBars;
          assert.equal(server.includes(plan.cinemaSentence(plan.cinemaBand({}, '16:9'), true)), band, `${label}: kalimat bar versi lembar`);
          assert.doesNotMatch(server, /Compose for a /, `${label}: tanpa kalimat bar panel tunggal`);
          if (client.prompt !== server) wrong.push(label);
          if (wrong.length === 1 && wrong[0] === label) t.diagnostic(`beda pertama (${label}):\nklien  ${JSON.stringify(client.prompt.slice(0, 160))}\nserver ${JSON.stringify(server.slice(0, 160))}`);
        }
      }
    }
  }
  t.diagnostic(`${wrong.length} dari 24 keadaan berbeda`);
  assert.deepEqual(wrong, [], 'prompt akhir klien = prompt lembar server');
});

test('lembar storyboard lewat batas Topview: hitungan dan pesan di layar mengikuti prompt lembar; Codex tidak dibatasi 4000', async (t) => {
  const { owner, hold, close } = sheetCase;
  const long = 'Penari berputar pelan di bawah lampu sorot biru. '.repeat(40).trim();
  for (const panelId of [hold, close]) await api('PATCH', inProject(`/panels/${panelId}`), { prompt: long });
  const wrong = [];
  for (const cinemaBars of [true, false]) {
    const bars = `bar ${cinemaBars ? 'nyala' : 'mati'}`;
    await api('PATCH', inProject('/settings'), { cinemaBars });
    await api('PATCH', inProject(`/panels/${owner}`), { model: null, aspectRatio: null });
    const topview = await bothSides(mv, owner);
    assert.ok(topview.server.length > FINAL_PROMPT_MAX, `${topview.server.length} karakter`);
    const limit = topview.planned.problems.filter((problem) => problem.includes('batas Topview'));
    assert.equal(limit.length, 1, bars);
    const shown = topview.client.prompt.length > FINAL_PROMPT_MAX ? promptLimitText(topview.client) : null;
    t.diagnostic(`${bars}: server ${topview.server.length} karakter "${limit[0]}"; layar ${topview.client.prompt.length} karakter ${shown ? `"${shown}"` : 'tanpa pesan batas'}`);
    if (topview.client.prompt.length !== topview.server.length) wrong.push(`${bars}: hitungan`);
    if (shown !== limit[0]) wrong.push(`${bars}: pesan batas`);
    await api('PATCH', inProject(`/panels/${owner}`), { model: codexImage.CODEX_MODEL });
    const codex = await bothSides(mv, owner);
    if (codex.client.prompt !== codex.server) wrong.push(`${bars}: prompt Codex`);
    assert.deepEqual(codex.planned.problems.filter((problem) => problem.includes('batas Topview')), [], `${bars}: Codex tanpa batas 4000`);
  }
  await api('PATCH', inProject('/settings'), { cinemaBars: true });
  await api('PATCH', inProject(`/panels/${owner}`), { model: null });
  assert.deepEqual(wrong, []);
});

test('panel Topview: kalimat bar sinema dari rasio yang diminta ke model, juga bila model mengganti rasio panel', async (t) => {
  // Model tiruan yang tidak punya 16:9: rasio panel diganti default model (resolveParameters), lain per task.
  const swap = { mediaType: 'image', model: 'rasio-ganti', displayName: 'Rasio Ganti', requiredParameters: ['aspectRatio'] };
  fake.state.models.push(
    { ...swap, taskType: 'text_to_image', defaults: { aspectRatio: '4:3' }, parameterEnums: { aspectRatio: ['1:1', '4:3'] }, inputRoles: [] },
    { ...swap, taskType: 'image_edit', defaults: { aspectRatio: '1:1' }, parameterEnums: { aspectRatio: ['1:1', '4:3'] }, inputRoles: [{ role: 'reference_image', mediaKinds: ['image'], min: 1, max: 4 }] },
  );
  assert.equal((await api('GET', `${inProject('/models')}?refresh=1`)).status, 200);
  const scene = (await api('POST', inProject('/scenes'))).data.sceneId;
  const singer = await readyCharacter('Penyanyi Rasio', 'Man, white shirt.');
  const plain = await newPanel(scene, 'Tanpa acuan', 'Panggung kosong berasap.');
  const withRef = await newPanel(scene, 'Dengan acuan', `@{${singer.id}} bernyanyi.`);
  const band = (ratio) => plan.cinemaBand({}, ratio);

  const wrong = [];
  // [panel, model, rasio panel, rasio yang diharapkan diminta ke model]
  for (const [panelId, model, aspectRatio, requested] of [
    [plain, 'rasio-ganti', null, '4:3'],
    [withRef, 'rasio-ganti', null, '1:1'],
    [plain, 'rasio-ganti', '4:3', '4:3'],
    [withRef, 'rasio-ganti', '4:3', '4:3'],
    [plain, 'imagen-4', '4:3', null],
    [plain, 'gpt-image-2', null, '16:9'],
  ]) {
    await api('PATCH', inProject(`/panels/${panelId}`), { model, aspectRatio });
    const label = `${panelId === plain ? 'tanpa acuan' : 'dengan acuan'}, ${model}, rasio panel ${aspectRatio || '16:9 proyek'}`;
    const { client, server, planned } = await bothSides(mv, panelId);
    assert.equal(planned.parameters.aspectRatio, requested ?? undefined, `${label}: rasio yang diminta server`);
    const expected = band(requested ?? aspectRatio);
    assert.deepEqual(planned.cinema ?? null, expected && { ratio: expected.ratio, percent: expected.percent }, `${label}: pita di rencana`);
    assert.equal(server.includes('cinema crop'), Boolean(expected), label);
    if (expected) assert.ok(server.includes(plan.cinemaSentence(expected)), label);
    if (client.prompt !== server) {
      wrong.push(label);
      t.diagnostic(`${label}: klien ${client.cinema ? `"${client.cinema.slice(0, 60)}..."` : 'tanpa kalimat bar'}, server ${expected ? `"${plan.cinemaSentence(expected).slice(0, 60)}..."` : 'tanpa kalimat bar'}`);
    }
  }
  assert.deepEqual(wrong, [], 'kalimat bar di prompt akhir klien = rencana server');
});

test('salinan klien untuk prompt lembar dan rasio model sama dengan server', () => {
  assert.deepEqual(CODEX_CANVASES, codexImage.CODEX_CANVASES);
  for (const ratio of ['16:9', '4:3', '9:16', '1:1', '2.39:1', 'auto', null, '0:1', '16x9']) assert.equal(versi.ratioValue(ratio), plan.ratioValue(ratio), String(ratio));
  for (let count = 0; count <= 10; count += 1) {
    assert.deepEqual(sheetGrid(count), plan.sheetGrid(count), `grid ${count}`);
    for (const frame of ['16:9', '9:16', '1:1', '4:3', '21:9', 'auto', null]) {
      assert.deepEqual(sheetLayout(count, frame, CODEX_CANVASES), plan.sheetLayout(count, frame, codexImage.CODEX_CANVASES), `susunan ${count} frame ${frame}`);
    }
  }

  // Induk dengan sub (satu tanpa Prompt visual, judul kosong, spasi dan baris ganda), sub, panel utama, dan induk 11 sub.
  const id = (n) => `as_${String(n).padStart(12, '0')}`;
  const panels = [
    { id: 'a', title: 'Induk', prompt: 'Induk.', assetIds: [] },
    { id: 'a1', parentId: 'a', title: ' Masuk   kiri ', prompt: `@{${id(1)}}  masuk\n dari kiri.`, assetIds: [id(1)] },
    { id: 'a2', parentId: 'a', title: '', prompt: '   ', assetIds: [id(3)] },
    { id: 'a3', parentId: 'a', title: '', prompt: 'Kunci.', assetIds: [id(2), id(1)] },
    { id: 'b', title: 'Penutup', prompt: 'Penutup.', assetIds: [id(2)] },
    { id: 'c', title: 'Banyak', prompt: 'Banyak.', assetIds: [] },
    ...Array.from({ length: 11 }, (_, n) => ({ id: `c${n}`, parentId: 'c', title: `Shot ${n}`, prompt: `Shot ${n}.`, assetIds: [] })),
  ];
  const scene = { panels };
  let checked = 0;
  for (const panel of panels.slice(0, 7)) {
    for (const storyboardSheet of [true, false]) {
      for (const frameRatio of ['16:9', '9:16', '1:1', 'auto', null]) {
        for (const codex of [false, true]) {
          for (const cinema of ['', plan.cinemaSentence(plan.cinemaBand({}, '16:9'), true)]) {
            const owner = { ...panel, storyboardSheet };
            const server = plan.sheetOf(scene, owner, { frameRatio, canvases: codex ? codexImage.CODEX_CANVASES : null, cinema });
            assert.deepEqual(sheetPanelOf(scene, owner, { frameRatio, canvases: codex ? CODEX_CANVASES : null, cinema }), server?.panel ?? null, `${panel.id} ${storyboardSheet} ${frameRatio} ${codex} ${Boolean(cinema)}`);
            checked += 1;
          }
        }
      }
    }
  }

  // Bagian rasio resolveParameters: rasio yang diminta = parameter aspectRatio, atau rasio panel bila tidak ada.
  const tasks = [
    undefined,
    { enums: {}, defaults: {}, required: [] },
    { enums: {}, defaults: {}, required: ['aspectRatio'] },
    { enums: { aspectRatio: ['1:1', '4:3'] }, defaults: { aspectRatio: '4:3' }, required: ['aspectRatio'] },
    { enums: { aspectRatio: ['1:1', '4:3'] }, defaults: {}, required: ['aspectRatio'] },
    { enums: { aspectRatio: ['1:1'] }, defaults: { aspectRatio: '16:9' }, required: [] },
    { enums: { aspectRatio: [] }, defaults: { aspectRatio: '1:1' }, required: [] },
  ];
  for (const task of tasks) {
    for (const ratio of ['16:9', '4:3', '1:1', 'auto', null]) {
      const server = task ? plan.resolveParameters({ displayName: 'Uji', ...task }, { aspectRatio: ratio }, {}).parameters.aspectRatio || ratio : ratio;
      assert.equal(requestedRatio(task, ratio), server, `${JSON.stringify(task)} ${ratio}`);
    }
  }
  assert.equal(checked, 280);
});
