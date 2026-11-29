// B1 (aset ke kartu aset Topview), B2 (generate dengan acuan), G1 (model per panel)
// lewat HTTP: server sungguhan, MCP Topview tiruan. Tidak ada panggilan Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { FACE_LOCK_TEXT } from '../public/js/aset.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let fake;
let app;
let dataDir;
let mv;
let canvasId;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const calls = (name) => fake.callsTo(name);
const submits = () => calls('submit_topview_canvas_generation_task');
const toolNames = () => fake.state.calls.map((call) => call.name);
const panelAt = async (sceneIndex) => (await project()).scenes[sceneIndex].panels[0];
const assetOf = async (assetId) => (await project()).assets.find((item) => item.id === assetId);

async function newAsset(body, { image = false } = {}) {
  const { data } = await api('POST', inProject('/assets'), body);
  if (!image) return data.asset;
  const response = await realFetch(`${BASE}${inProject(`/assets/${data.asset.id}/images`)}?name=acuan.png`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: PNG,
  });
  return (await response.json()).asset;
}

async function waitForPanel(panelId, predicate, label) {
  const deadline = Date.now() + 15_000;
  let panel;
  while (Date.now() < deadline) {
    panel = (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
    if (predicate(panel)) return panel;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Keadaan terakhir: ${JSON.stringify(panel?.job)}`);
}
const done = (count) => (panel) => !panel.job && panel.images.length === count;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-aset-topview-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  canvasId = (await api('POST', inProject('/canvases'), { name: 'Great To Grow' })).data.canvasId;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- G1 dan B2: snapshot panel tanpa aset ----------

test('G1: daftar model memuat task per model, storyboard tidak ikut, capabilities diminta untuk dua task', async () => {
  const { data } = await api('GET', inProject('/models'));
  assert.deepEqual(data.models.map((item) => item.model), ['seedream-5.5', 'imagen-4', 'gpt-image-2']);
  assert.deepEqual(data.models.filter((item) => item.preferred).map((item) => item.model), ['gpt-image-2']);
  const seedream = data.models[0];
  assert.deepEqual(Object.keys(seedream.tasks).sort(), ['image_edit', 'text_to_image']);
  // Capabilities tiruan menyebut 16; tabel batas yang diketahui (reference-limits.mjs) menurunkannya ke 10.
  assert.deepEqual(seedream.tasks.image_edit.roles, [{ role: 'reference_image', min: 1, max: 10 }]);
  // Bentuk lama untuk UI tetap ada dan sama dengan text_to_image.
  assert.deepEqual(seedream.enums, seedream.tasks.text_to_image.enums);
  assert.deepEqual(Object.keys(data.models[1].tasks), ['text_to_image']);
  assert.deepEqual(calls('get_topview_canvas_generation_capabilities').at(-1).args.taskTypes, ['text_to_image', 'image_edit']);
});

test('B2/G1: panel tanpa model dan tanpa aset mengirim argumen submit yang sama persis dengan sebelumnya', async () => {
  const panel = await panelAt(0);
  await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  const saved = await waitForPanel(panel.id, done(1), 'panel polos selesai');
  const { args } = submits().at(-1);
  assert.deepEqual(Object.keys(args).sort(), ['canvasId', 'capabilityVersion', 'commandId', 'layout', 'mediaType', 'model', 'parameters', 'prompt', 'taskType']);
  assert.equal(args.taskType, 'text_to_image');
  // Proyek baru memakai GPT Image 2 (keputusan Ay 25 Nov 2026) dengan parameter wajibnya.
  assert.equal(args.model, 'gpt-image-2');
  assert.deepEqual(args.parameters, { aspectRatio: '16:9', resolution: '1K', quality: 'medium' });
  const [image] = saved.images;
  assert.equal(image.taskType, 'text_to_image');
  assert.deepEqual(image.assetIds, []);
  assert.deepEqual(image.referenceNodeIds, []);
  const estimate = calls('topview_estimate_task_credits');
  assert.equal(estimate.length, 0, 'generate langsung tanpa preview tidak memanggil perkiraan');
});

// ---------- B1: pasang ke canvas ----------

let m1; // character dengan gambar
test('B1: pasang aset Character: kartu dibuat di baris aset, gambar utama diunggah dan dilekatkan, urutan tool benar', async () => {
  m1 = await newAsset({ kind: 'character', name: 'M1 penari', description: 'Woman in chrome jacket.' }, { image: true });
  const before = fake.state.calls.length;
  const { status, data } = await api('POST', inProject(`/assets/${m1.id}/topview`));
  assert.equal(status, 200, JSON.stringify(data));

  const sequence = fake.state.calls.slice(before).map((call) => call.name);
  assert.deepEqual(sequence, [
    'get_topview_canvas_state',
    'create_topview_canvas_asset_node',
    'prepare_topview_canvas_media_upload',
    'create_topview_canvas_media_node',
    'set_topview_canvas_node_parent',
    'update_topview_canvas_asset_node',
  ]);
  const create = calls('create_topview_canvas_asset_node').at(-1).args;
  assert.deepEqual(
    { ...create, x: undefined },
    { canvasId, assetKind: 'character', title: 'M1 penari', description: 'Woman in chrome jacket.', mentionName: 'M1_penari', x: undefined, y: -630 },
  );
  assert.equal('height' in create, false);

  const mapping = data.asset.topview[canvasId];
  assert.equal(mapping.nodeId, 'node_asset_1');
  assert.equal(mapping.shortCode, 'chr_1');
  assert.equal(mapping.consistencyStatus, 'projected');
  assert.equal(mapping.height, 688,'tinggi kartu dibaca dari jawaban, bukan ditebak');
  assert.equal(mapping.primaryImageId, m1.activeImageId);
  assert.equal(mapping.error, null);

  const parent = calls('set_topview_canvas_node_parent').at(-1).args;
  assert.deepEqual({ parentId: parent.parentId, x: parent.x, y: parent.y }, { parentId: 'node_asset_1', x: 12, y: 80 });
  const update = calls('update_topview_canvas_asset_node').at(-1).args;
  assert.deepEqual(update.patch, { primaryReferenceIds: [mapping.mediaNodeId], coverReferenceId: mapping.mediaNodeId });
});

test('B1: pasang ulang ke canvas yang sama tidak membuat kartu baru dan tidak mengunggah ulang', async () => {
  const before = fake.state.calls.length;
  const { status } = await api('POST', inProject(`/assets/${m1.id}/topview`));
  assert.equal(status, 200);
  const names = fake.state.calls.slice(before).map((call) => call.name);
  assert.ok(!names.includes('create_topview_canvas_asset_node'));
  assert.ok(!names.includes('prepare_topview_canvas_media_upload'));
});

test('B1: Prop menjadi object, aset tanpa gambar tidak mengunggah apa pun', async () => {
  const key = await newAsset({ kind: 'prop', name: 'Kunci krom', description: 'Chrome key.' });
  const before = calls('prepare_topview_canvas_media_upload').length;
  const { data } = await api('POST', inProject(`/assets/${key.id}/topview`));
  assert.equal(calls('create_topview_canvas_asset_node').at(-1).args.assetKind, 'object');
  assert.equal(calls('prepare_topview_canvas_media_upload').length, before);
  assert.equal(data.asset.topview[canvasId].primaryImageId, null);
});

test('B1: ubah nama dan deskripsi memperbarui kartu; ubah kategori saja tidak memanggil Topview', async () => {
  const before = calls('update_topview_canvas_asset_node').length;
  await api('PATCH', inProject(`/assets/${m1.id}`), { name: 'M1', description: 'Woman in a chrome jacket, short hair.' });
  const update = calls('update_topview_canvas_asset_node').at(-1);
  assert.equal(calls('update_topview_canvas_asset_node').length, before + 1);
  assert.deepEqual(update.args.patch, { title: 'M1', description: 'Woman in a chrome jacket, short hair.', mentionName: 'M1' });

  const count = fake.state.calls.length;
  const custom = await newAsset({ kind: 'custom', name: 'Lain' });
  await api('PATCH', inProject(`/assets/${custom.id}`), { kind: 'environment' });
  assert.equal(fake.state.calls.length, count, 'aset belum terpasang dan PATCH kategori tidak menyentuh Topview');
});

test('B1: PUT gagal: tidak ada media node, galat tersimpan, coba lagi meminta alamat unggah baru', async () => {
  const m2 = await newAsset({ kind: 'character', name: 'M2' }, { image: true });
  fake.state.putFailuresLeft = 1;
  const prepares = calls('prepare_topview_canvas_media_upload').length;
  const mediaNodes = calls('create_topview_canvas_media_node').length;
  const failed = await api('POST', inProject(`/assets/${m2.id}/topview`));
  assert.equal(failed.status, 502);
  assert.match(failed.data.error, /Unggah gambar ke Topview ditolak \(HTTP 503\)/);
  assert.doesNotMatch(failed.data.error, /rahasia-unggah|unggah\.test/);
  assert.equal(calls('create_topview_canvas_media_node').length, mediaNodes);
  const stuck = (await assetOf(m2.id)).topview[canvasId];
  assert.ok(stuck.nodeId, 'kartu sudah dibuat dan disimpan');
  assert.equal(stuck.primaryImageId, null);
  assert.match(stuck.error, /HTTP 503/);

  const creates = calls('create_topview_canvas_asset_node').length;
  const retry = await api('POST', inProject(`/assets/${m2.id}/topview`));
  assert.equal(retry.status, 200);
  assert.equal(calls('create_topview_canvas_asset_node').length, creates, 'coba lagi tidak membuat kartu kedua');
  assert.equal(calls('prepare_topview_canvas_media_upload').length, prepares + 2);
  assert.equal(retry.data.asset.topview[canvasId].error, null);
  assert.equal(retry.data.asset.topview[canvasId].primaryImageId, m2.activeImageId);
});

test('B1: ganti canvas di Pengaturan membuat pemetaan baru, pemetaan lama tetap', async () => {
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  const { data } = await api('POST', inProject(`/assets/${m1.id}/topview`));
  assert.ok(data.asset.topview.canvas_lama.nodeId);
  assert.notEqual(data.asset.topview.canvas_lama.nodeId, data.asset.topview[canvasId].nodeId);
  assert.equal(data.asset.topview[canvasId].nodeId, 'node_asset_1');
  await api('PATCH', inProject('/settings'), { canvasId, canvasName: 'Great To Grow' });
});

test('B1: uploadUrl bertanda tangan tidak tersimpan di project.json maupun log.jsonl', async () => {
  await app.ready;
  await new Promise((resolve) => setTimeout(resolve, 50));
  const projectJson = fs.readFileSync(path.join(dataDir, 'projects', mv, 'project.json'), 'utf8');
  const logJson = fs.readFileSync(path.join(dataDir, 'log.jsonl'), 'utf8');
  for (const text of [projectJson, logJson]) {
    assert.doesNotMatch(text, /rahasia-unggah/);
    assert.doesNotMatch(text, /unggah\.test/);
  }
});

// ---------- B2: generate dengan acuan ----------

test('B2: panel dengan Character terpasang dan Style: image_edit, satu acuan, token dan kalimat peran di prompt, Style hanya teks', async () => {
  const style = await newAsset({ kind: 'style', name: 'Krom', description: 'Pearl white soundstage, chrome accents.' });
  const panel = await panelAt(1);
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [m1.id, style.id] });

  const estimatesBefore = calls('topview_estimate_task_credits').length;
  const { data } = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] });
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.equal(item.taskType, 'image_edit');
  assert.deepEqual(item.references, [{ assetId: m1.id, name: 'M1', kind: 'character', nodeId: 'node_asset_1', shortCode: 'chr_1', faceNodeIds: [] }]);
  assert.deepEqual(item.textOnlyAssets.map((asset) => asset.code), ['style']);
  assert.match(item.prompt, /\n\nIdentity reference <<@chr_1>>: Woman in a chrome jacket, short hair\.\n\n/);
  // Karakter acuan: paragraf kunci wajah paling akhir (kontrak-kunci-wajah.md), sesudah gaya visual.
  assert.ok(item.prompt.endsWith(`Pearl white soundstage, chrome accents.\n\n${FACE_LOCK_TEXT}`));
  assert.doesNotMatch(item.prompt, /<<@sty/);
  assert.equal(item.estimate, 0.4);
  const estimate = calls('topview_estimate_task_credits').slice(estimatesBefore);
  assert.equal(estimate.length, 1);
  assert.deepEqual(
    { taskType: estimate[0].args.req.taskType, inputImageCount: estimate[0].args.req.inputImageCount, model: estimate[0].args.req.model },
    { taskType: 'image_edit', inputImageCount: 1, model: 'gpt-image-2' },
  );
  assert.deepEqual([estimate[0].args.req.resolution, estimate[0].args.req.quality], ['1K', 'medium']);

  await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  const saved = await waitForPanel(panel.id, done(1), 'panel beracuan selesai');
  const { args } = submits().at(-1);
  assert.equal(args.taskType, 'image_edit');
  assert.deepEqual(args.inputs, [
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_asset_1', selection: 'primary' }, mention: { shortCode: 'chr_1' } },
  ]);
  const [image] = saved.images;
  assert.equal(image.taskType, 'image_edit');
  assert.equal(image.model, 'gpt-image-2');
  assert.deepEqual(args.parameters, { aspectRatio: '16:9', resolution: '1K', quality: 'medium' });
  assert.deepEqual(image.assetIds, [m1.id, style.id]);
  assert.deepEqual(image.referenceNodeIds, ['node_asset_1']);
});

test('B2: aset visual belum terpasang menahan generate; "kirim tanpa acuan" mengirim text_to_image', async () => {
  const m3 = await newAsset({ kind: 'character', name: 'M3', description: 'Man in white suit.' }, { image: true });
  const panel = await panelAt(2);
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [m3.id] });
  const { data } = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] });
  const [item] = data.items;
  assert.equal(item.canSendWithoutReferences, true);
  assert.deepEqual(item.referenceIssues.map((issue) => issue.code), ['not-mounted']);
  assert.match(item.problems[0], /Aset "M3" belum terpasang di canvas/);

  const before = submits().length;
  const refused = await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  assert.equal(refused.status, 400);
  assert.equal(submits().length, before);

  const bad = await api('POST', inProject('/generate'), { panelIds: [panel.id], withoutReferences: ['pn_000000000000'] });
  assert.equal(bad.status, 400);

  const textOnly = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id], withoutReferences: [panel.id] });
  assert.deepEqual(textOnly.data.items[0].problems, []);
  assert.equal(textOnly.data.items[0].withoutReferences, true);
  assert.equal(textOnly.data.items[0].taskType, 'text_to_image');
  await api('POST', inProject('/generate'), { panelIds: [panel.id], withoutReferences: [panel.id] });
  await waitForPanel(panel.id, done(1), 'panel tanpa acuan selesai');
  const { args } = submits().at(-1);
  assert.equal(args.taskType, 'text_to_image');
  assert.equal('inputs' in args, false);
  assert.match(args.prompt, /Man in white suit\./);
});

test('B1/B2: kartu menunggu Topview (pending_projection) menahan generate sampai projected', async () => {
  fake.state.assetProjection = 'pending_projection';
  const m4 = await newAsset({ kind: 'environment', name: 'Koridor pilar' }, { image: true });
  const mounted = await api('POST', inProject(`/assets/${m4.id}/topview`));
  fake.state.assetProjection = 'projected';
  const mapping = mounted.data.asset.topview[canvasId];
  assert.equal(mapping.consistencyStatus, 'pending_projection');
  assert.equal(mapping.shortCode, null);

  const panel = await panelAt(3);
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [m4.id] });
  const waiting = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(waiting.referenceIssues.map((issue) => issue.code), ['pending']);
  assert.match(waiting.problems[0], /menunggu Topview/);

  // Topview selesai memproyeksikan: preview berikutnya membaca status lewat node details (baca saja).
  const node = fake.state.nodes.find((item) => item.id === mapping.nodeId);
  Object.assign(node, { consistencyStatus: 'projected', shortCode: node.code });
  const ready = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(ready.problems, []);
  assert.equal(ready.taskType, 'image_edit');
  assert.equal(ready.inputs[0].source.selection, 'primary');
  assert.match(ready.prompt, /Environment reference <<@env_\d+>>\./);
  assert.ok(calls('get_topview_canvas_node_details').length > 0);
});

test('B1: rute segarkan status membaca shortCode setelah kartu projected', async () => {
  fake.state.assetProjection = 'pending_projection';
  const env = await newAsset({ kind: 'environment', name: 'Soundstage' });
  const mounted = (await api('POST', inProject(`/assets/${env.id}/topview`))).data.asset.topview[canvasId];
  fake.state.assetProjection = 'projected';
  assert.equal(mounted.consistencyStatus, 'pending_projection');
  const node = fake.state.nodes.find((item) => item.id === mounted.nodeId);
  Object.assign(node, { consistencyStatus: 'projected', shortCode: node.code });
  const { status, data } = await api('POST', inProject(`/assets/${env.id}/topview/refresh`));
  assert.equal(status, 200);
  assert.equal(data.asset.topview[canvasId].consistencyStatus, 'projected');
  assert.equal(data.asset.topview[canvasId].shortCode, node.code);
});

test('B2/G1: model panel tanpa image_edit menawarkan kirim tanpa acuan, tidak mengganti model diam-diam', async () => {
  const panel = await panelAt(4);
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [m1.id], model: 'imagen-4' });
  const [item] = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items;
  assert.equal(item.model, 'imagen-4');
  assert.equal(item.modelSource, 'panel');
  assert.equal(item.canSendWithoutReferences, true);
  assert.match(item.problems[0], /Imagen 4 tidak menerima gambar acuan/);

  await api('POST', inProject('/generate'), { panelIds: [panel.id], withoutReferences: [panel.id] });
  await waitForPanel(panel.id, done(1), 'panel imagen selesai');
  const { args } = submits().at(-1);
  assert.equal(args.model, 'imagen-4');
  assert.equal(args.taskType, 'text_to_image');
  // Imagen 4 tidak punya pilihan resolusi: resolusi proyek tidak ikut terkirim.
  assert.deepEqual(args.parameters, { aspectRatio: '16:9' });
});

test('B2: acuan melebihi batas role dari capabilities menghentikan submit dengan pesan', async () => {
  const edit = fake.state.models.find((item) => item.model === 'gpt-image-2' && item.taskType === 'image_edit');
  edit.inputRoles[0].max = 1;
  // Capabilities di-cache 5 menit; tombol muat ulang daftar model memakai refresh=1.
  await api('GET', inProject('/models?refresh=1'));
  try {
    const twin = await newAsset({ kind: 'character', name: 'M5' }, { image: true });
    await api('POST', inProject(`/assets/${twin.id}/topview`));
    const panel = await panelAt(5);
    await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [m1.id, twin.id] });
    const [item] = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items;
    assert.match(item.problems.join(' '), /2 acuan gambar, GPT Image 2 menerima paling banyak 1/);
    const before = submits().length;
    assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 400);
    assert.equal(submits().length, before);
  } finally {
    edit.inputRoles[0].max = 16;
    await api('GET', inProject('/models?refresh=1'));
  }
});

test('G1: model panel yang tidak ada di capabilities ditandai masalah, tidak diganti', async () => {
  const panel = await panelAt(6);
  await api('PATCH', inProject(`/panels/${panel.id}`), { model: 'model-hilang' });
  const [item] = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items;
  assert.equal(item.modelName, 'model-hilang');
  assert.match(item.problems[0], /Model "model-hilang" tidak ada di daftar Topview\. Pilih model lain di panel ini\./);
  // Kosongkan: kembali ikut model proyek.
  await api('PATCH', inProject(`/panels/${panel.id}`), { model: '' });
  assert.equal((await panelAt(6)).model, null);
  const [back] = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items;
  assert.equal(back.model, 'gpt-image-2');
  assert.equal(back.modelSource, 'project');
});

// ---------- KA2: tidak pernah menghapus node ----------

test('B1: hapus aset yang terpasang hanya melepas pemetaan; tidak ada tool hapus yang dipanggil sepanjang tes', async () => {
  const { status } = await api('DELETE', inProject(`/assets/${m1.id}?confirm=1`));
  assert.equal(status, 200);
  assert.ok(fake.state.nodes.some((node) => node.id === 'node_asset_1'), 'kartu tetap ada di canvas');
  assert.deepEqual(toolNames().filter((name) => /delete/.test(name)), []);
});

// ---------- Model gambar proyek baru (keputusan Ay 25 Nov 2026) ----------

test('proyek baru mengikuti model preferred Topview dari daftar terakhir; proyek lama tidak berubah', async () => {
  const setPreferred = (model) => {
    for (const item of fake.state.models) if (item.mediaType === 'image') item.preferred = item.model === model;
  };
  setPreferred('imagen-4');
  await api('GET', inProject('/models?refresh=1'));
  try {
    const id = (await api('POST', '/api/projects', { title: 'Ikut preferred' })).data.projectId;
    const { settings } = (await api('GET', `/api/projects/${id}`)).data;
    // Imagen 4 tidak punya pilihan resolusi dan kualitas.
    assert.deepEqual([settings.model, settings.resolution, settings.quality], ['imagen-4', null, null]);
    assert.equal((await project()).settings.model, 'gpt-image-2');
  } finally {
    setPreferred('gpt-image-2');
    await api('GET', inProject('/models?refresh=1'));
  }
  const id = (await api('POST', '/api/projects', { title: 'GPT Image 2' })).data.projectId;
  const { settings } = (await api('GET', `/api/projects/${id}`)).data;
  assert.deepEqual([settings.model, settings.resolution, settings.quality], ['gpt-image-2', '1K', 'medium']);
});
