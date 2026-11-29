// Sub adegan (docs/kontrak-sub-adegan.md): pohon panel, lembar induk dari sub, potong grid ke sub, hapus induk,
// panel-plan, dan Claude tiruan untuk draf sub. Server sungguhan; tanpa Topview, Claude, atau Codex asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV7 } from './fixtures/proyek-gtg.mjs';
import * as pohon from '../public/js/pohon.js';
import { stripSlots } from '../public/js/strip.js';
import { decodePng, encodePng } from '../server/png.mjs';
import { cutRect, sheetCells } from '../server/sheet-crop.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_5ab5ab5ab5ab';

let app;
let dataDir;
let logFile;
let plan;
let store;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const readScene = async (sceneId) => (await api('GET', inProject())).data.scenes.find((scene) => scene.id === sceneId);
const items = (n, label) => Array.from({ length: n }, (_, i) => ({ title: `${label} ${i + 1}`, prompt: `Shot ${label} ${i + 1}, sudut berbeda.` }));

async function newScene() {
  const { data } = await api('POST', inProject('/scenes'));
  return data.sceneId;
}
async function addRoots(sceneId, n) {
  const { data } = await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(n, 'Utama') });
  return data.panelIds;
}

async function waitJob(jobId) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${jobId}`);
    if (data.job.status !== 'running') return data.job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job ${jobId} tidak selesai`);
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-sub-adegan-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  // Bar sinema (bawaan tercentang sejak 28 Nov 2026) dimatikan: berkas ini memeriksa ukuran dan warna potongan apa
  // adanya. Potongan ber-bar diuji di bar-sinema.test.mjs.
  const seed = greatToGrowV7(ID);
  seed.settings.cinemaBars = false;
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(seed, null, 2));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  plan = await import('../server/plan.mjs');
  store = await import('../server/store.mjs');
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Fungsi murni ----------

const flat = (list) => list.map(([id, parentId]) => ({ id, ...(parentId ? { parentId } : {}), title: id, prompt: `p ${id}`, images: [] }));

test('urutan pohon: sub tepat sesudah induknya, saudara tetap berurutan, induk rusak dan lingkaran jadi panel utama', () => {
  const panels = flat([['b'], ['a1', 'a'], ['a'], ['a11', 'a1'], ['a2', 'a'], ['x', 'hilang'], ['c1', 'c2'], ['c2', 'c1']]);
  const ordered = plan.treeOrder(panels);
  assert.deepEqual(ordered.map((p) => p.id), ['b', 'a', 'a1', 'a11', 'a2', 'x', 'c1', 'c2']);
  assert.equal(ordered.find((p) => p.id === 'x').parentId, undefined, 'induk yang tidak ada dihapus');
  assert.equal(ordered.find((p) => p.id === 'c1').parentId, undefined, 'lingkaran diputus di panel pertamanya');
  assert.equal(ordered.find((p) => p.id === 'c2').parentId, 'c1');
  // Nomor server dan klien sama.
  const rows = pohon.panelTree(ordered);
  assert.deepEqual(rows.map((r) => [r.panel.id, r.code, r.depth, r.kids]), [
    ['b', '01', 1, 0], ['a', '02', 1, 2], ['a1', '02.1', 2, 1], ['a11', '02.1.1', 3, 0], ['a2', '02.2', 2, 0], ['x', '03', 1, 0], ['c1', '04', 1, 1], ['c2', '04.1', 2, 0],
  ]);
  for (const row of rows) assert.equal(plan.panelCode(ordered, row.panel), row.code, row.panel.id);
  assert.deepEqual(plan.descendantIds(ordered, 'a'), ['a1', 'a11', 'a2']);
  assert.equal(plan.depthOf(ordered, ordered.find((p) => p.id === 'a11')), 3);
  assert.deepEqual(pohon.visibleRows(rows, { a: true }).map((r) => r.panel.id), ['b', 'a', 'x', 'c1', 'c2'], 'lipat induk menyembunyikan semua turunannya');
  assert.deepEqual(pohon.visibleRows(rows, { a1: true }).map((r) => r.panel.id), ['b', 'a', 'a1', 'a2', 'x', 'c1', 'c2']);
});

test('data lama tanpa parentId: urutan, nomor, frame lembar, dan nomor strip sama dengan sebelum sub adegan', () => {
  const panels = flat([['p1'], ['p2'], ['p3']]);
  assert.deepEqual(plan.treeOrder([...panels]).map((p) => p.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(pohon.panelTree(panels).map((r) => r.code), ['01', '02', '03']);
  const scene = { id: 's', title: 'S', panels };
  const sheet = plan.sheetOf(scene, { ...panels[0], storyboardSheet: true });
  assert.deepEqual(sheet.info.panelIds, ['p1', 'p2', 'p3']);
  assert.equal(sheet.info.subs, undefined, 'lembar lama tidak bertanda subs');
  assert.deepEqual(stripSlots([scene]).map((s) => s.num), ['01.1', '01.2', '01.3']);
});

test('lembar induk memakai sub langsungnya; sub tanpa sub memakai saudara sejajarnya; klien menghitung sama', () => {
  const panels = flat([['a'], ['a1', 'a'], ['a2', 'a'], ['a21', 'a2'], ['a3', 'a'], ['b']]);
  panels.find((p) => p.id === 'a3').prompt = '  ';
  const scene = { id: 's', title: 'S', panels };
  const parent = plan.sheetOf(scene, { ...panels[0], storyboardSheet: true });
  assert.deepEqual(parent.info.panelIds, ['a1', 'a2']);
  assert.equal(parent.info.subs, true);
  assert.deepEqual(parent.info.skipped, [{ panelId: 'a3', title: 'a3', reason: 'empty' }]);
  assert.match(parent.panel.prompt, /^One storyboard sheet image: a grid of 2 numbered frames/);
  const sub = plan.sheetOf(scene, { ...panels[1], storyboardSheet: true });
  assert.deepEqual(sub.info.panelIds, ['a1', 'a2'], 'a1 tanpa sub: saudara sejajar di bawah a');
  assert.deepEqual(plan.sheetOf(scene, { ...panels[5], storyboardSheet: true }).info.panelIds, ['a', 'b'], 'panel utama: hanya panel utama');
  const client = pohon.sheetSource(panels, panels[0]);
  assert.deepEqual([client.frames.map((p) => p.id), client.subs], [['a1', 'a2'], true]);
  assert.match(plan.sheetFramesProblem({ frames: 1, subs: true }), /paling sedikit 2 sub adegan berisi Prompt visual di panel ini/);
});

// Lembar sintetis: latar putih, gutter putih, tiap frame satu warna. `gutter` 0 berarti frame menempel tanpa gutter.
function syntheticSheet({ columns, rows, frames, cell = [90, 60], gutter = 10, border = 8 }) {
  const [cw, ch] = cell;
  const width = border * 2 + columns * cw + (columns - 1) * gutter;
  const height = border * 2 + rows * ch + (rows - 1) * gutter;
  const data = Buffer.alloc(width * height * 3, 255);
  const boxes = [];
  for (let i = 0; i < frames; i += 1) {
    const x0 = border + (i % columns) * (cw + gutter);
    const y0 = border + Math.floor(i / columns) * (ch + gutter);
    const color = [20 + i * 30, 200 - i * 20, 60 + i * 15];
    for (let y = y0; y < y0 + ch; y += 1) {
      for (let x = x0; x < x0 + cw; x += 1) data.set(color, (y * width + x) * 3);
    }
    boxes.push({ x: x0, y: y0, width: cw, height: ch, color });
  }
  return { image: { width, height, channels: 3, data }, boxes };
}

test('potong grid: gutter dan tepi putih dibuang, 5 frame di grid 3 x 2 menjadi 5 kotak tepat, urut kiri ke kanan', () => {
  const { image, boxes } = syntheticSheet({ columns: 3, rows: 2, frames: 5 });
  const { cells, approx } = sheetCells(image, { frames: 5, columns: 3, rows: 2 });
  assert.equal(approx, false);
  assert.deepEqual(cells, boxes.map(({ x, y, width, height }) => ({ x, y, width, height })));
  // Isi potongan satu warna penuh, lewat encode dan decode PNG.
  const piece = decodePng(encodePng(cutRect(image, cells[4])));
  assert.deepEqual([piece.width, piece.height], [90, 60]);
  for (let i = 0; i < piece.data.length; i += 3) assert.deepEqual([...piece.data.subarray(i, i + 3)], boxes[4].color);
});

test('potong grid tanpa gutter: batas dibagi rata dan ditandai kira-kira', () => {
  const { image } = syntheticSheet({ columns: 2, rows: 2, frames: 4, gutter: 0, border: 0 });
  const { cells, approx } = sheetCells(image, { frames: 4, columns: 2, rows: 2 });
  assert.equal(approx, true);
  assert.deepEqual(cells.map((c) => [c.x, c.y, c.width, c.height]), [[0, 0, 90, 60], [90, 0, 90, 60], [0, 60, 90, 60], [90, 60, 90, 60]]);
});

// ---------- Lewat HTTP ----------

test('buat sub dari draf: 4 sub di bawah induk, induk otomatis lembar storyboard, urutan pohon tersimpan', async () => {
  const sceneId = await newScene();
  const [a, b] = await addRoots(sceneId, 2);
  const made = await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(4, 'A'), parentId: a });
  assert.equal(made.status, 200);
  assert.equal(made.data.panelIds.length, 4);
  const scene = await readScene(sceneId);
  assert.deepEqual(scene.panels.map((p) => p.id), [a, ...made.data.panelIds, b], 'sub tepat sesudah induk, sebelum panel utama berikutnya');
  assert.equal(scene.panels[0].storyboardSheet, true);
  assert.deepEqual(scene.panels.slice(1, 5).map((p) => [p.parentId, p.title]), [[a, 'A 1'], [a, 'A 2'], [a, 'A 3'], [a, 'A 4']]);
  assert.deepEqual(pohon.panelTree(scene.panels).map((r) => r.code), ['01', '01.1', '01.2', '01.3', '01.4', '02']);
  // Centang induk milik Ay sesudah sub pertama: dimatikan lalu menambah sub manual tidak menyalakannya lagi.
  await api('PATCH', inProject(`/panels/${a}`), { storyboardSheet: false });
  const manual = await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: a });
  assert.equal(manual.status, 200);
  const after = await readScene(sceneId);
  assert.equal(after.panels[0].storyboardSheet, undefined);
  assert.deepEqual([after.panels[5].id, after.panels[5].title, after.panels[5].parentId], [manual.data.panelId, 'Sub 5', a]);
  // Lembar induk dari sub-subnya.
  const sheet = plan.sheetOf(after, { ...after.panels[0], storyboardSheet: true });
  assert.deepEqual(sheet.info.panelIds, made.data.panelIds, 'sub kosong (manual) dilewati');
  assert.equal(sheet.info.subs, true);
});

test('bertingkat 3, batas kedalaman 5, batas 9 sub per induk, induk dari scene lain ditolak', async () => {
  const sceneId = await newScene();
  const [a] = await addRoots(sceneId, 1);
  const level2 = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(3, 'A'), parentId: a })).data.panelIds;
  const level3 = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(3, 'A1'), parentId: level2[0] })).data.panelIds;
  const scene = await readScene(sceneId);
  assert.deepEqual(scene.panels.map((p) => p.id), [a, level2[0], ...level3, level2[1], level2[2]]);
  assert.deepEqual(pohon.panelTree(scene.panels).map((r) => r.code), ['01', '01.1', '01.1.1', '01.1.2', '01.1.3', '01.2', '01.3']);
  assert.equal(scene.panels.find((p) => p.id === level2[0]).storyboardSheet, true, 'sub yang punya sub juga jadi induk lembar');

  let deepest = level3[0];
  for (const depth of [4, 5]) {
    const res = await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: deepest });
    assert.equal(res.status, 200, `tingkat ${depth}`);
    deepest = res.data.panelId;
  }
  const tooDeep = await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: deepest });
  assert.equal(tooDeep.status, 400);
  assert.match(tooDeep.data.error, /paling dalam 5 tingkat/);

  const full = await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(7, 'B'), parentId: a });
  assert.equal(full.status, 400, '3 + 7 lebih dari 9');
  assert.match(full.data.error, /paling banyak punya 9 sub adegan/);
  const other = await newScene();
  const foreign = await api('POST', inProject(`/scenes/${other}/panels`), { parentId: a });
  assert.equal(foreign.status, 404);
  assert.deepEqual((await readScene(other)).panels, [], 'tidak ada yang dibuat');
});

test('lembar induk dipotong ke sub yang benar (otomatis dan lewat tombol), idempoten, salinan utuh ditolak', async () => {
  const sceneId = await newScene();
  const [a] = await addRoots(sceneId, 1);
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(5, 'A'), parentId: a })).data.panelIds;
  // Sub ke-2 sudah punya gambar aktif: potongan masuk sebagai versi baru tanpa mengganti gambar aktif.
  const { image, boxes } = syntheticSheet({ columns: 3, rows: 2, frames: 5 });
  const imagesDir = path.join(dataDir, 'projects', ID, 'images');
  fs.writeFileSync(path.join(imagesDir, 'img_000000000a02.png'), encodePng(cutRect(image, boxes[0])));
  store.addPanelImage(subs[1], { id: 'img_000000000a02', file: 'img_000000000a02.png', model: 'm', modelName: 'M', parameters: {}, prompt: 'lama', assetIds: [], createdAt: new Date().toISOString(), cost: null });
  fs.writeFileSync(path.join(imagesDir, 'img_00000000a5ee.png'), encodePng(image));
  const storyboard = { panelIds: subs, frames: 5, columns: 3, rows: 2, subs: true };
  store.addPanelImage(a, { id: 'img_00000000a5ee', file: 'img_00000000a5ee.png', model: 'm', modelName: 'Codex', parameters: { aspectRatio: '3:2' }, prompt: 'grid', assetIds: [], outfitIds: {}, createdAt: new Date().toISOString(), cost: { quota: 'codex' }, storyboard }, { activate: true });

  await store.copySheetToFrames(ID, a, 'img_00000000a5ee');
  let scene = await readScene(sceneId);
  const byId = (id) => scene.panels.find((p) => p.id === id);
  subs.forEach((id, frame) => {
    const crop = byId(id).images.find((img) => img.cropOf);
    assert.ok(crop, `sub ${frame + 1} mendapat potongan`);
    assert.deepEqual([crop.cropOf.panelId, crop.cropOf.imageId, crop.cropOf.frame, crop.cropOf.approx], [a, 'img_00000000a5ee', frame + 1, false]);
    assert.equal(crop.storyboard, undefined, 'potongan bukan lembar');
    assert.deepEqual([crop.canvasId, crop.nodeId, crop.taskId], [null, null, null]);
    // Frame lembar tiruan 90 x 60 (3:2) dipotong ke rasio frame proyek 16:9 (kontrak-aset.md 10.10): 90 x 51.
    const pixels = decodePng(fs.readFileSync(path.join(imagesDir, crop.file)));
    assert.deepEqual([pixels.width, pixels.height, ...pixels.data.subarray(0, 3)], [90, 51, ...boxes[frame].color], `warna frame ${frame + 1}`);
    assert.equal(byId(id).activeImageId, frame === 1 ? 'img_000000000a02' : crop.id);
  });
  assert.equal(byId(a).images.length, 1, 'lembar tidak disalin utuh ke induk atau sub');
  assert.ok(subs.every((id) => !byId(id).images.some((img) => img.copyOf)), 'tidak ada salinan utuh untuk lembar induk');

  const again = await api('POST', inProject(`/panels/${a}/images/img_00000000a5ee/crops`));
  assert.deepEqual([again.status, again.data.panelIds], [200, []], 'sub yang sudah punya potongan dilewati');
  // Potongan sub ke-3 dihapus lalu dipotong ulang lewat tombol: hanya sub itu.
  const third = byId(subs[2]).images.find((img) => img.cropOf);
  await api('DELETE', inProject(`/panels/${subs[2]}/images/${third.id}`));
  const redo = await api('POST', inProject(`/panels/${a}/images/img_00000000a5ee/crops`));
  assert.deepEqual(redo.data.panelIds, [subs[2]]);
  const copies = await api('POST', inProject(`/panels/${a}/images/img_00000000a5ee/sheet-copies`));
  assert.equal(copies.status, 400);
  assert.match(copies.data.error, /dipotong ke sub adegan/);
  scene = await readScene(sceneId);
  const notSheet = await api('POST', inProject(`/panels/${subs[0]}/images/${byId(subs[0]).images[0].id}/crops`));
  assert.equal(notSheet.status, 400);
});

test('hapus induk: semua turunan ikut, gambarnya pindah ke trash; ditolak bila satu sub sedang dibuat', async () => {
  const sceneId = await newScene();
  const [a, b] = await addRoots(sceneId, 2);
  const level2 = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(2, 'A'), parentId: a })).data.panelIds;
  const level3 = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(2, 'A1'), parentId: level2[0] })).data.panelIds;
  const imagesDir = path.join(dataDir, 'projects', ID, 'images');
  fs.writeFileSync(path.join(imagesDir, 'img_0000000de1e7.png'), encodePng(syntheticSheet({ columns: 1, rows: 1, frames: 1 }).image));
  store.addPanelImage(level3[1], { id: 'img_0000000de1e7', file: 'img_0000000de1e7.png', model: 'm', modelName: 'M', parameters: {}, prompt: 'x', assetIds: [], createdAt: new Date().toISOString(), cost: null });

  store.setPanelJob(level3[0], { status: 'running', engine: 'codex' });
  const busy = await api('DELETE', inProject(`/panels/${a}`));
  assert.equal(busy.status, 400);
  assert.match(busy.data.error, /sub adegan panel ini sedang membuat gambar/);
  store.setPanelJob(level3[0], null);

  const gone = await api('DELETE', inProject(`/panels/${a}`));
  assert.equal(gone.status, 200);
  assert.deepEqual((await readScene(sceneId)).panels.map((p) => p.id), [b]);
  assert.ok(fs.existsSync(path.join(dataDir, 'projects', ID, 'trash', 'img_0000000de1e7.png')), 'gambar sub cucu ada di trash');
  // Hapus sub saja tidak menyentuh induk dan saudaranya.
  const [c] = await addRoots(sceneId, 1);
  const kids = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(3, 'C'), parentId: c })).data.panelIds;
  await api('DELETE', inProject(`/panels/${kids[1]}`));
  assert.deepEqual((await readScene(sceneId)).panels.map((p) => p.id), [b, c, kids[0], kids[2]]);
});

test('panel-plan tidak merusak pohon: urutan Claude dikembalikan ke urutan pohon, tambah sesudah sub jadi sub sejajar', async () => {
  const sceneId = await newScene();
  const [a, b] = await addRoots(sceneId, 2);
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(2, 'A'), parentId: a })).data.panelIds;
  // Urutan dari Claude menaruh b di depan dan sub kedua sebelum sub pertama, terpisah dari induknya.
  const res = await api('POST', inProject(`/scenes/${sceneId}/panel-plan`), {
    edits: [{ panelId: subs[0], title: 'Diubah' }],
    adds: [{ title: 'Sisipan', prompt: 'Close-up tangan.', after: subs[0] }, { title: 'Akhir', prompt: 'Wide.', after: null }],
    order: [b, subs[1], a, subs[0]],
  });
  assert.equal(res.status, 200);
  const [inserted, last] = res.data.panelIds;
  const scene = await readScene(sceneId);
  assert.deepEqual(scene.panels.map((p) => p.id), [b, a, subs[1], subs[0], inserted, last]);
  assert.deepEqual(scene.panels.map((p) => p.parentId ?? null), [null, null, a, a, a, null]);
  assert.deepEqual(pohon.panelTree(scene.panels).map((r) => r.code), ['01', '02', '02.1', '02.2', '02.3', '03']);
});

test('Claude tiruan: draf sub dengan parentId (2 sampai sisa tempat), prompt memuat panel induk, lalu jadi sub; Tambah adegan tetap satu tingkat', async () => {
  assertFakeClaude();
  const sceneId = await newScene();
  await api('PATCH', inProject(`/scenes/${sceneId}`), { concept: 'Tim berlatih senam pagi.' });
  const [a] = await addRoots(sceneId, 1);
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: items(2, 'A'), parentId: a })).data.panelIds;
  for (const count of [1, 8, 2.5]) {
    const refused = await api('POST', inProject('/claude/scene-panels'), { sceneId, parentId: a, count });
    assert.equal(refused.status, 400, `count ${count}`);
    assert.match(refused.data.error, /Jumlah sub adegan harus bilangan bulat 2 sampai 7/);
  }
  assert.equal((await api('POST', inProject('/claude/scene-panels'), { sceneId, parentId: 'pn_tidakada', count: 3 })).status, 404);

  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({ panels: items(3, 'Shot') });
  const started = await api('POST', inProject('/claude/scene-panels'), { sceneId, parentId: a, count: 3 });
  assert.equal(started.status, 200);
  assert.equal(started.data.job.parentId, a);
  const job = await waitJob(started.data.job.id);
  assert.equal(job.status, 'done');
  assert.deepEqual(job.result.panels.map((p) => p.title), ['Shot 1', 'Shot 2', 'Shot 3']);
  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /Pecah PANEL INDUK menjadi 3 sub adegan/);
  assert.match(call.stdin, /--- PANEL INDUK \(Panel 01\) ---\nJudul: Utama 1/);
  assert.match(call.stdin, /Sub adegan yang sudah ada, berurutan \(judul: prompt visual\):\n1\. A 1: Shot A 1/);
  const made = await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: job.result.panels.map(({ title, prompt }) => ({ title, prompt })), parentId: a });
  assert.equal(made.status, 200);
  const scene = await readScene(sceneId);
  assert.deepEqual(scene.panels.map((p) => p.id), [a, ...subs, ...made.data.panelIds]);

  // Tambah adegan scene: hanya panel utama yang disebut sebagai panel yang dilanjutkan.
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({ panels: items(1, 'Lanjut') });
  const scenePanels = await api('POST', inProject('/claude/scene-panels'), { sceneId, count: 1 });
  assert.equal(scenePanels.data.job.parentId, null);
  await waitJob(scenePanels.data.job.id);
  const sceneCall = fakeCalls(logFile).at(-1);
  assert.match(sceneCall.stdin, /Panel yang sudah ada di scene ini, berurutan \(judul: prompt visual\):\n1\. Utama 1: Shot Utama 1, sudut berbeda\.\nAset yang boleh disebut/);
  delete process.env.FAKE_CLAUDE_OUTPUT;

  // Perintah ke Claude membaca semua panel dengan nomor pohon.
  const command = await api('POST', inProject('/claude/scene-command'), { sceneId, instruction: 'Perjelas cahaya.' });
  await waitJob(command.data.job.id);
  const commandCall = fakeCalls(logFile).at(-1);
  assert.ok(commandCall.stdin.includes(`--- Panel 01.2, id ${subs[1]}, sub adegan dari Panel 01 ---`));
  assert.match(commandCall.stdin, /Hapus panel induk ikut menghapus semua sub adegannya/);
});

// Laporan Ay 27 Nov: perintah "ini ..." dari sebuah sub dijawab Claude dengan panel baru, karena job tidak tahu panel
// yang sedang dibuka. Sekarang panelId ikut ke job, prompt, dan log; tambah dari sub menjadi sub sejajar atau anaknya.
test('Perintah dari panel sub: sasaran "ini" adalah sub itu, ubah boleh melepas sebutan di sub itu, tambah tetap di bawah induk, log mencatat scene dan panel', async () => {
  assertFakeClaude();
  const AFRIS = 'as_000000000027';
  const VINKA = 'as_000000000030';
  const sceneId = await newScene();
  const [a] = await addRoots(sceneId, 2);
  const subs = (
    await api('POST', inProject(`/scenes/${sceneId}/panels`), {
      items: [{ title: 'Lab', prompt: `@{${VINKA}} di meja lab.` }, ...items(1, 'A'), { title: 'Pintu', prompt: `@{${AFRIS}} dan @{${VINKA}} di ambang pintu lab.` }],
      parentId: a,
    })
  ).data.panelIds;
  const door = subs[2];
  assert.deepEqual((await readScene(sceneId)).panels.find((p) => p.id === door).assetIds, [AFRIS, VINKA]);
  const send = (body) => api('POST', inProject('/claude/scene-command'), { sceneId, instruction: 'ini fokus Afris buka pintu, tanpa Vinka', ...body });
  assert.equal((await send({ panelId: 'pn_tidakada' })).status, 404);
  const op = (fields) => ({ type: 'ubah', panelId: '', title: '', prompt: '', reason: '', ...fields });

  // Ubah sub yang dibuka: Claude melepas Vinka; diterima dengan catatan, bukan dibuang seperti panel lain.
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({
    summary: 'Sub ini difokuskan ke Afris.',
    operations: [op({ panelId: door, prompt: `Medium close-up @{${AFRIS}} membuka pintu lab, sendirian di frame.` }), op({ panelId: subs[0], prompt: 'Lab kosong.' })],
    order: [],
  });
  const started = await send({ panelId: door });
  assert.equal(started.status, 200);
  assert.equal(started.data.job.panelId, door);
  const job = await waitJob(started.data.job.id);
  assert.equal(job.status, 'done');
  const call = fakeCalls(logFile).at(-1);
  assert.ok(call.stdin.includes(`--- Panel 01.3, id ${door}, sub adegan dari Panel 01, PANEL YANG SEDANG DIBUKA AY ---`));
  assert.ok(call.stdin.includes(`Ay mengirim perintah ini sambil membuka Panel 01.3 (id ${door}, sub adegan dari Panel 01). Perintah yang menyebut "ini"`));
  assert.ok(call.stdin.includes(`jadi adegan baru tepat sesudah Panel 01.3 sebagai sub adegan sejajar di bawah Panel 01`));
  assert.match(call.stdin, /Utamakan ubah atas panel yang sudah ada/);
  assert.deepEqual(job.result.operations.map((o) => [o.type, o.panelId]), [['ubah', door]]);
  assert.deepEqual(job.result.operations[0].notes, ['Sebutan Vinka dilepas dari panel ini. Asetnya ikut lepas dari panel saat perubahan ini diterapkan.']);
  assert.match(job.result.notes[0], /Operasi 2 \(ubah\) untuk Panel 01\.1 dibuang: Claude menghapus sebutan/);
  const applied = await api('POST', inProject(`/scenes/${sceneId}/panel-plan`), { edits: [{ panelId: door, prompt: job.result.operations[0].prompt }], adds: [] });
  assert.equal(applied.status, 200);
  const changed = (await readScene(sceneId)).panels.find((p) => p.id === door);
  assert.deepEqual([changed.parentId, changed.assetIds], [a, [AFRIS]]);

  // Log: baris Claude dan baris perintah membawa sceneId dan panelId (dulu sceneId null).
  const lines = fs.readFileSync(path.join(dataDir, 'log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const run = lines.find((line) => line.detail?.claude?.jobId === job.id);
  assert.deepEqual([run.detail.claude.sceneId, run.detail.claude.panelId], [sceneId, door]);
  const audit = lines.find((line) => line.detail?.command?.jobId === job.id);
  assert.equal(audit.detail.command.instruction, 'ini fokus Afris buka pintu, tanpa Vinka');
  assert.deepEqual([audit.detail.command.sceneId, audit.detail.command.panelId], [sceneId, door]);
  assert.deepEqual(audit.detail.command.operations.map((o) => [o.type, o.panelId]), [['ubah', door]]);

  // Tambah dari sub: sesudah sub = sub sejajar; place "sub" = anak sub itu, di akhir sub-nya.
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({
    summary: 'Dua adegan baru.',
    operations: [
      op({ type: 'tambah', panelId: door, title: 'Sejajar', prompt: 'Close-up gagang pintu.' }),
      op({ type: 'tambah', panelId: door, title: 'Anak', prompt: 'Detail kunci di tangan.', place: 'sub' }),
    ],
    order: [],
  });
  const adding = await waitJob((await send({ panelId: door, instruction: 'tambah dua adegan di sini' })).data.job.id);
  assert.deepEqual(adding.result.operations.map((o) => [o.after, o.under]), [[door, null], [null, door]]);
  const made = await api('POST', inProject(`/scenes/${sceneId}/panel-plan`), {
    edits: [],
    adds: adding.result.operations.map(({ title, prompt, after, under }) => ({ title, prompt, after, ...(under ? { parentId: under } : {}) })),
  });
  assert.equal(made.status, 200);
  const [sibling, child] = made.data.panelIds;
  const scene = await readScene(sceneId);
  const code = (id) => pohon.panelCode(scene.panels, id);
  assert.deepEqual([code(sibling), code(child)], ['01.4', '01.3.1']);
  assert.equal(scene.panels.find((p) => p.id === sibling).parentId, a);
  assert.equal(scene.panels.find((p) => p.id === door).storyboardSheet, true);
  // parentId dan after bersamaan ditolak tanpa mengubah apa pun.
  const both = await api('POST', inProject(`/scenes/${sceneId}/panel-plan`), { edits: [], adds: [{ title: 'x', prompt: 'y', after: door, parentId: door }] });
  assert.equal(both.status, 400);
  assert.equal((await readScene(sceneId)).panels.length, scene.panels.length);
  delete process.env.FAKE_CLAUDE_OUTPUT;
});
