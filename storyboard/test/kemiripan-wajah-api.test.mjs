// Alur cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md): gambar selesai digenerate (Topview dan Codex), diukur
// otomatis di latar, hasilnya datang lewat event. Server storyboard sungguhan, Topview tiruan, Codex tiruan, dan mesin
// ukur tiruan: tidak ada model ONNX, tidak ada jaringan, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let fake;
let app;
let face;
let dataDir;
let codexHome;
let projectId;
let vinka; // Karakter berdetail wajah
let tanpaWajah; // Karakter tanpa detail wajah
let panels;
const realFetch = globalThis.fetch;
const events = []; // { type, data } dari /api/events
const jobs = []; // job yang diterima mesin ukur tiruan
let measurer; // perilaku mesin ukur tiruan, diganti per tes

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '') => `/api/projects/${projectId}${route}`;
const project = async () => (await api('GET', inProject())).data;
const panelOf = async (panelId) => (await project()).scenes.flatMap((scene) => scene.panels).find((panel) => panel.id === panelId);
const upload = (route) => realFetch(`${BASE}${inProject(route)}?name=wajah.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });

async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job ?? last?.images?.map((image) => image.similarity))}`);
}
const measured = (panel) => panel.images.length > 0 && !panel.job && panel.images.every((image) => image.similarity);
const oneFace = (job, score) => ({ faces: [{ box: [0, 0, 120, 120], det: 0.95, side: 120, facing: 0.05, frame: null, scores: Object.fromEntries(job.characters.map(({ id }) => [id, score])) }], references: Object.fromEntries(job.characters.map(({ id }) => [id, null])), ms: 7 });

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-kemiripan-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-kemiripan-codex-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.CODEX_HOME = codexHome;
  process.env.FAKE_CODEX_MODE = 'success';
  // spawn-windows.mjs mematikan ukur otomatis untuk tes lain; di sini justru itu yang diuji.
  process.env.STORYBOARD_FACE_CHECK = 'on';
  // Folder model yang tidak ada: bila mesin ukur tiruan terlepas, hasilnya "model tidak ada", bukan model asli.
  process.env.STORYBOARD_FACE_MODELS_DIR = path.join(dataDir, 'tanpa-model');
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  face = await import('../server/face-similarity.mjs');
  face.setFaceMeasurer(async (job) => {
    jobs.push(job);
    return measurer(job);
  });
  const { bus } = await import('../server/bus.mjs');
  bus.on('event', ({ type, data }) => events.push({ type, data: structuredClone(data) }));

  projectId = (await api('POST', '/api/projects', { title: 'Kemiripan', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  vinka = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Jas lab.' })).data.asset;
  for (const kind of ['images', 'faces']) assert.equal((await upload(`/assets/${vinka.id}/${kind}`)).status, 200);
  tanpaWajah = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Figuran', description: 'Kemeja biru.' })).data.asset;
  assert.equal((await upload(`/assets/${tanpaWajah.id}/images`)).status, 200);
  vinka = (await project()).assets.find((asset) => asset.id === vinka.id);
  panels = (await project()).scenes.flatMap((scene) => scene.panels).map((panel) => panel.id);
});

after(async () => {
  globalThis.fetch = realFetch;
  face?.setFaceMeasurer();
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('Topview: gambar tersimpan dulu, lalu diukur di latar dan hasilnya datang lewat event panel', async () => {
  const [panelId] = panels;
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt: `@{${vinka.id}} menulis rumus di papan.` });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  measurer = async (job) => {
    await held;
    return oneFace(job, 0.62);
  };
  events.length = 0;
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId], withoutReferences: [panelId] });
  assert.equal(sent.status, 200);

  // Selama mesin ukur masih bekerja: job generate sudah selesai dan gambarnya sudah jadi gambar aktif.
  const saved = await waitFor(() => panelOf(panelId), (panel) => panel.images.length === 1 && !panel.job && jobs.length === 1, 'gambar tersimpan');
  assert.equal(saved.activeImageId, saved.images[0].id);
  assert.equal(saved.images[0].similarity, undefined);
  assert.deepEqual(events.filter((event) => event.type === 'similarity').at(-1).data, { projectId, imageIds: [saved.images[0].id] });

  release();
  const panel = await waitFor(() => panelOf(panelId), measured, 'hasil ukur');
  const { measuredAt, ...similarity } = panel.images[0].similarity;
  assert.match(measuredAt, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(similarity, {
    status: 'done',
    model: 'yunet-2026may+sface-2021dec',
    scoring: 2,
    ms: 7,
    faces: 1,
    characters: [{ assetId: vinka.id, status: 'mirip', score: 0.62, percent: 90 }],
  });
  // Mesin ukur menerima berkas gambar itu dan detail wajah Karakter panel, tanpa lembar.
  assert.equal(jobs[0].file, path.join(dataDir, 'projects', projectId, 'images', panel.images[0].file));
  assert.deepEqual(jobs[0].characters, [{ id: vinka.id, files: [path.join(dataDir, 'projects', projectId, 'assets', vinka.faceImages[0].file)] }]);
  assert.equal(jobs[0].sheet, null);
  // Event: panel membawa hasilnya, dan daftar "sedang diukur" kembali kosong.
  const last = events.filter((event) => event.type === 'panel' && event.data.id === panelId).at(-1);
  assert.equal(last.data.images[0].similarity.status, 'done');
  assert.deepEqual(events.filter((event) => event.type === 'similarity').at(-1).data, { projectId, imageIds: [] });
});

test('Codex: hasilnya diukur dengan cara yang sama', async () => {
  const panelId = panels[1];
  await api('PATCH', inProject(`/panels/${panelId}`), { model: 'codex', prompt: `@{${vinka.id}} menoleh ke pintu.` });
  measurer = async (job) => oneFace(job, 0.4);
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panelId] })).status, 200);
  const panel = await waitFor(() => panelOf(panelId), measured, 'hasil ukur Codex');
  assert.equal(panel.images[0].model, 'codex');
  assert.deepEqual(panel.images[0].similarity.characters, [{ assetId: vinka.id, status: 'ragu', score: 0.4, percent: 59 }]);
});

test('gagal ukur tidak menggagalkan generate: gambar tetap ada, sebabnya tercatat, dan bisa diulang', async () => {
  const panelId = panels[2];
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt: `@{${vinka.id}} tersenyum.` });
  measurer = async () => {
    throw Object.assign(new Error('Model wajah face_recognition_sface_2021dec.onnx tidak ada di C:\\models.'), { code: 'no-model' });
  };
  await api('POST', inProject('/generate'), { panelIds: [panelId], withoutReferences: [panelId] });
  const failed = await waitFor(() => panelOf(panelId), measured, 'catatan gagal ukur');
  assert.equal(failed.job, null);
  assert.equal(failed.images.length, 1);
  assert.equal(failed.activeImageId, failed.images[0].id);
  const { measuredAt, ...similarity } = failed.images[0].similarity;
  assert.deepEqual(similarity, { status: 'failed', model: 'yunet-2026may+sface-2021dec', scoring: 2, error: 'Model wajah face_recognition_sface_2021dec.onnx tidak ada di C:\\models.' });
  const logged = (await api('GET', inProject('/log'))).data.filter((entry) => /cek kemiripan wajah .+ gagal/.test(entry.message));
  assert.equal(logged.at(-1).level, 'warn');

  // Yang gagal tidak dicoba lagi sendiri saat panel berubah; diulang lewat tombol.
  const before = jobs.length;
  await api('PATCH', inProject(`/panels/${panelId}`), { title: 'Judul baru' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(jobs.length, before);
  measurer = async (job) => oneFace(job, 0.8);
  const again = await api('POST', inProject(`/panels/${panelId}/images/${failed.images[0].id}/similarity`));
  assert.deepEqual([again.status, again.data], [200, { queued: 1 }]);
  const fixed = await waitFor(() => panelOf(panelId), (panel) => panel.images[0].similarity.status === 'done', 'ukur ulang');
  assert.deepEqual(fixed.images[0].similarity.characters, [{ assetId: vinka.id, status: 'mirip', score: 0.8, percent: 99 }]);
});

test('panel tanpa Karakter, atau hanya Karakter tanpa detail wajah, tidak diukur', async () => {
  const [plain, noFace] = [panels[3], panels[4]];
  await api('PATCH', inProject(`/panels/${noFace}`), { prompt: `@{${tanpaWajah.id}} lewat di lorong.` });
  const before = jobs.length;
  await api('POST', inProject('/generate'), { panelIds: [plain, noFace], withoutReferences: [noFace] });
  for (const panelId of [plain, noFace]) {
    const panel = await waitFor(() => panelOf(panelId), (item) => item.images.length === 1 && !item.job, 'gambar tanpa ukur');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await panelOf(panelId)).images[0].similarity, undefined);
    const asked = await api('POST', inProject(`/panels/${panelId}/images/${panel.images[0].id}/similarity`));
    assert.equal(asked.status, 400);
    assert.match(asked.data.error, /tidak diukur: panelnya tidak memakai Karakter yang punya detail wajah/);
  }
  assert.equal(jobs.length, before);
  assert.equal((await api('POST', inProject(`/panels/${plain}/images/img_000000000000/similarity`))).status, 404);
});

test('ukur yang belum diukur: gambar gagal dan hasil aturan lama masuk antrean, hasil yang berlaku tidak', async () => {
  const store = await import('../server/store.mjs');
  const first = await panelOf(panels[0]);
  const second = await panelOf(panels[1]);
  // Gambar pertama seolah diukur dengan aturan nilai lama, gambar kedua seolah gagal diukur.
  store.setImageSimilarity(first.id, first.images[0].id, { ...first.images[0].similarity, scoring: 1 });
  store.setImageSimilarity(second.id, second.images[0].id, { status: 'failed', model: 'yunet-2026may+sface-2021dec', scoring: 2, error: 'x' });
  measurer = async (job) => oneFace(job, 0.2);
  const before = jobs.length;
  assert.deepEqual((await api('POST', inProject('/similarity'))).data, { queued: 2 });
  await waitFor(project, (data) => data.scenes.flatMap((scene) => scene.panels).flatMap((panel) => panel.images).every((image) => !image.similarity || (image.similarity.status === 'done' && image.similarity.scoring === 2)), 'semua terukur');
  assert.equal(jobs.length, before + 2);
  assert.deepEqual((await panelOf(panels[0])).images[0].similarity.characters, [{ assetId: vinka.id, status: 'tidak-mirip', score: 0.2, percent: 22 }]);
  assert.deepEqual((await api('POST', inProject('/similarity'))).data, { queued: 0 });
  assert.equal((await api('POST', '/api/projects/pr_000000000000/similarity')).status, 404);
});

test('lembar storyboard diukur per frame; potongannya diukur sendiri dan tidak mewarisi rekaman lembar', async () => {
  const store = await import('../server/store.mjs');
  const { encodePng } = await import('../server/png.mjs');
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const [parent] = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items: [{ title: 'Induk', prompt: 'Lab.' }] })).data.panelIds;
  const subs = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {
    parentId: parent,
    items: [{ title: 'Sub 1', prompt: `@{${vinka.id}} dekat.` }, { title: 'Sub 2', prompt: 'Pintu geser, tanpa orang.' }],
  })).data.panelIds;
  // Lembar 2 x 1: dua frame 90 x 60 berwarna dengan gutter putih 10 px dan tepi 8 px.
  const [width, height] = [8 + 90 + 10 + 90 + 8, 8 + 60 + 8];
  const data = Buffer.alloc(width * height * 3, 255);
  for (const [frame, x0] of [8, 108].entries()) {
    for (let y = 8; y < 68; y += 1) for (let x = x0; x < x0 + 90; x += 1) data.set([40 + frame * 90, 120, 200 - frame * 90], (y * width + x) * 3);
  }
  const file = 'img_0000005e1a8a.png';
  fs.writeFileSync(path.join(dataDir, 'projects', projectId, 'images', file), encodePng({ width, height, channels: 3, data }));
  const before = jobs.length;
  measurer = async (job) => (job.sheet ? { ...oneFace(job, 0.7), faces: [{ ...oneFace(job, 0.7).faces[0], frame: 1 }] } : oneFace(job, 0.5));
  const storyboard = { panelIds: subs, frames: 2, columns: 2, rows: 1, subs: true };
  store.addPanelImage(parent, { id: 'img_0000005e1a8a', file, model: 'codex', modelName: 'Codex', taskType: 'text_to_image', parameters: { aspectRatio: '3:2' }, prompt: 'grid', assetIds: [vinka.id], outfitIds: {}, createdAt: new Date().toISOString(), cost: { quota: 'codex' }, storyboard });
  await store.copySheetToFrames(projectId, parent, 'img_0000005e1a8a');

  const sheet = (await waitFor(() => panelOf(parent), measured, 'lembar terukur')).images[0];
  assert.deepEqual(sheet.similarity.frames, [{ frame: 1, panelId: subs[0], characters: [{ assetId: vinka.id, status: 'mirip', score: 0.7, percent: 96 }] }]);
  assert.deepEqual(sheet.similarity.characters, [
    { assetId: vinka.id, status: 'mirip', score: 0.7, percent: 96, frame: 1, best: { score: 0.7, percent: 96, frame: 1 }, measured: 1, expected: 1 },
  ]);
  const crop = (await waitFor(() => panelOf(subs[0]), measured, 'potongan terukur')).images[0];
  assert.equal(crop.cropOf.imageId, 'img_0000005e1a8a');
  assert.equal(crop.similarity.frames, undefined);
  assert.deepEqual(crop.similarity.characters, [{ assetId: vinka.id, status: 'mirip', score: 0.5, percent: 76 }]);
  // Sub tanpa Karakter: potongannya ada, tetapi tidak diukur.
  assert.equal((await panelOf(subs[1])).images[0].similarity, undefined);
  const sent = jobs.slice(before);
  assert.deepEqual(sent.map((job) => [path.basename(job.file), job.sheet]).sort(), [[crop.file, null], [file, { frames: 2, columns: 2, rows: 1 }]].sort());
});

test('hasil ukur tersimpan di project.json tanpa menaikkan versi skema', async () => {
  await app.stop(); // memastikan project.json selesai ditulis; tes sesudah ini tidak memakai server
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects', projectId, 'project.json'), 'utf8'));
  assert.equal(saved.version, 9);
  const image = saved.scenes.flatMap((scene) => scene.panels).find((panel) => panel.id === panels[2]).images[0];
  assert.deepEqual(Object.keys(image.similarity).sort(), ['characters', 'faces', 'measuredAt', 'model', 'ms', 'scoring', 'status']);
});
