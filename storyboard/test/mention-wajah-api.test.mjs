// Sebutan @aset dan detail wajah Character lewat HTTP (docs/kontrak-mention-wajah.md):
// server sungguhan, MCP Topview tiruan. Tidak ada panggilan Topview asli, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { referenceNotice } from '../public/js/aset.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

let fake;
let app;
let bus;
let dataDir;
let mv;
let canvasId;
const events = [];
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

async function upload(route, bytes, name = 'wajah.png') {
  const response = await realFetch(`${BASE}${route}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: bytes,
  });
  return { status: response.status, data: await response.json() };
}

const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const calls = (name) => fake.callsTo(name);
const submits = () => calls('submit_topview_canvas_generation_task');
const panelAt = async (sceneIndex) => (await project()).scenes[sceneIndex].panels[0];
const token = (assetId) => `@{${assetId}}`;
// Peringatan batas acuan di dialog Generate, dari angka rencana yang sama dengan GenerateAssets (public/js/aset-view.js).
const noticeOf = (item) => referenceNotice(item.modelName, item.inputs.length + item.droppedFaces, item.references.length, item.referenceMax);

async function character(name, faces = 0) {
  const { data } = await api('POST', inProject('/assets'), { kind: 'character', name, description: `${name} in chrome jacket.` });
  let asset = (await upload(inProject(`/assets/${data.asset.id}/images`), PNG, 'utama.png')).data.asset;
  for (let i = 0; i < faces; i += 1) asset = (await upload(inProject(`/assets/${asset.id}/faces`), PNG)).data.asset;
  return asset;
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

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-mention-wajah-'));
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
  bus = await import('../server/bus.mjs');
  bus.bus.on('event', (event) => events.push(event));
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  canvasId = (await api('POST', inProject('/canvases'), { name: 'Great To Grow' })).data.canvasId;
  // Bar sinema (bawaan tercentang sejak 28 Nov 2026) dimatikan: berkas ini memeriksa susunan prompt sebutan dan acuan
  // tanpa kalimat bar. Kalimat itu diuji di bar-sinema.test.mjs.
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Detail wajah: unggah, urutkan, hapus ----------

let rina;
test('detail wajah: unggah PNG dan JPEG ke Character, disajikan /asset-images; kategori lain, jenis lain, dan kelebihan ditolak', async () => {
  rina = await character('Rina');
  const first = await upload(inProject(`/assets/${rina.id}/faces`), PNG, 'C:\\foto\\wajah kiri.png');
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const second = await upload(inProject(`/assets/${rina.id}/faces`), JPEG, 'wajah.jpg');
  assert.equal(second.status, 200);
  const faces = second.data.asset.faceImages;
  assert.deepEqual(faces.map((item) => [item.mime, item.originalName]), [['image/png', 'wajah kiri.png'], ['image/jpeg', 'wajah.jpg']]);
  assert.match(faces[1].file, /^ai_[0-9a-f]{12}\.jpg$/);
  assert.equal(second.data.asset.images.length, 1, 'gambar utama tidak berubah');
  const served = await realFetch(`${BASE}/asset-images/${mv}/${faces[0].file}`);
  assert.equal(served.status, 200);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

  const { data } = await api('POST', inProject('/assets'), { kind: 'prop', name: 'Kunci' });
  const prop = await upload(inProject(`/assets/${data.asset.id}/faces`), PNG);
  assert.equal(prop.status, 400);
  assert.match(prop.data.error, /hanya untuk aset Karakter/);
  const gif = await upload(inProject(`/assets/${rina.id}/faces`), Buffer.from('GIF89a....'));
  assert.equal(gif.status, 415);
  assert.equal((await upload(inProject('/assets/as_000000000000/faces'), PNG)).status, 404);

  await upload(inProject(`/assets/${rina.id}/faces`), PNG);
  await upload(inProject(`/assets/${rina.id}/faces`), PNG);
  const fifth = await upload(inProject(`/assets/${rina.id}/faces`), PNG);
  assert.equal(fifth.status, 400);
  assert.match(fifth.data.error, /Maksimal 4 detail wajah/);
  rina = (await project()).assets.find((item) => item.id === rina.id);
  assert.equal(rina.faceImages.length, 4);
});

test('detail wajah: urutkan harus permutasi lengkap; hapus memindah berkas ke trash proyek', async () => {
  const ids = rina.faceImages.map((item) => item.id);
  const reversed = [...ids].reverse();
  const ordered = await api('POST', inProject(`/assets/${rina.id}/faces/order`), { faceImageIds: reversed });
  assert.equal(ordered.status, 200);
  assert.deepEqual(ordered.data.asset.faceImages.map((item) => item.id), reversed);
  for (const bad of [ids.slice(1), [...ids.slice(1), ids[1]], [...ids.slice(1), 'ai_000000000000'], 'x']) {
    assert.equal((await api('POST', inProject(`/assets/${rina.id}/faces/order`), { faceImageIds: bad })).status, 400);
  }

  // Sisakan dua detail wajah: urutan sekarang [ids[3], ids[2], ids[1], ids[0]].
  for (const id of [ids[3], ids[0]]) {
    const face = rina.faceImages.find((item) => item.id === id);
    const removed = await api('DELETE', inProject(`/assets/${rina.id}/faces/${id}`));
    assert.equal(removed.status, 200);
    assert.ok(fs.existsSync(path.join(dataDir, 'projects', mv, 'trash', face.file)));
    assert.ok(!fs.existsSync(path.join(dataDir, 'projects', mv, 'assets', face.file)));
  }
  assert.equal((await api('DELETE', inProject(`/assets/${rina.id}/faces/${ids[0]}`))).status, 404);
  rina = (await project()).assets.find((item) => item.id === rina.id);
  assert.deepEqual(rina.faceImages.map((item) => item.id), [ids[2], ids[1]]);
});

// ---------- Sebutan @ menyinkronkan assetIds panel ----------

test('sebutan @: menambah dan melepas aset panel, aset pilihan manual tetap, id asing dan aset yang masih disebut ditolak', async () => {
  const panel = await panelAt(0);
  const { data } = await api('POST', inProject('/assets'), { kind: 'environment', name: 'Studio' });
  const studio = data.asset;
  const patch = (body) => api('PATCH', inProject(`/panels/${panel.id}`), body);

  assert.equal((await patch({ assetIds: [studio.id] })).status, 200);
  let saved = (await patch({ prompt: `${token(rina.id)} menari di tengah studio.` })).data.panel;
  assert.deepEqual(saved.assetIds, [studio.id, rina.id]);

  // Nama aset berubah: token tetap id, prompt tidak perlu diubah.
  await api('PATCH', inProject(`/assets/${rina.id}`), { name: 'Rina Putri' });
  assert.equal((await panelAt(0)).prompt, `${token(rina.id)} menari di tengah studio.`);

  const dropped = await patch({ assetIds: [studio.id] });
  assert.equal(dropped.status, 400);
  assert.match(dropped.data.error, /Rina Putri masih disebut di prompt/);

  const foreign = await patch({ prompt: `${token('as_999999999999')} menari.` });
  assert.equal(foreign.status, 400);
  assert.match(foreign.data.error, /tidak ada di proyek ini/);
  assert.equal((await panelAt(0)).prompt, `${token(rina.id)} menari di tengah studio.`, 'prompt tidak berubah saat ditolak');

  saved = (await patch({ prompt: 'Penari menari di tengah studio.' })).data.panel;
  assert.deepEqual(saved.assetIds, [studio.id], 'sebutan dihapus melepas aset itu, pilihan manual tetap');

  // Prompt dan assetIds dalam satu patch: assetIds yang dikirim dipakai, sebutan ditambahkan.
  saved = (await patch({ prompt: `${token(rina.id)} sendirian.`, assetIds: [] })).data.panel;
  assert.deepEqual(saved.assetIds, [rina.id]);
  saved = (await patch({ prompt: 'Kosong.' })).data.panel;
  assert.deepEqual(saved.assetIds, []);
});

// ---------- Pasang detail wajah ke canvas ----------

test('pasang Character dengan detail wajah: kartu dan gambar utama seperti biasa, lalu tiap detail wajah jadi media node sendiri di baris aset', async () => {
  const before = fake.state.calls.length;
  const { status, data } = await api('POST', inProject(`/assets/${rina.id}/topview`));
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual(
    fake.state.calls.slice(before).map((call) => call.name),
    [
      'get_topview_canvas_state',
      'create_topview_canvas_asset_node',
      'prepare_topview_canvas_media_upload',
      'create_topview_canvas_media_node',
      'set_topview_canvas_node_parent',
      'update_topview_canvas_asset_node',
      'get_topview_canvas_state',
      'prepare_topview_canvas_media_upload',
      'create_topview_canvas_media_node',
      'prepare_topview_canvas_media_upload',
      'create_topview_canvas_media_node',
    ],
  );
  const mapping = data.asset.topview[canvasId];
  const faceNodes = rina.faceImages.map((face) => mapping.faceNodes[face.id]);
  assert.ok(faceNodes.every((nodeId) => /^node_media_\d+$/.test(nodeId)));
  assert.equal(new Set([...faceNodes, mapping.mediaNodeId]).size, 3);
  const media = calls('create_topview_canvas_media_node').slice(-2).map((call) => call.args);
  assert.deepEqual(media.map((args) => args.title), ['Rina Putri, detail wajah 1', 'Rina Putri, detail wajah 2']);
  assert.ok(media.every((args) => args.y === -630), 'detail wajah di baris aset');
  assert.notEqual(media[0].x, media[1].x, 'dua detail wajah tidak menumpuk');
  // Kartu aset tetap satu gambar utama.
  assert.deepEqual(calls('update_topview_canvas_asset_node').at(-1).args.patch, { primaryReferenceIds: [mapping.mediaNodeId], coverReferenceId: mapping.mediaNodeId });

  const again = fake.state.calls.length;
  await api('POST', inProject(`/assets/${rina.id}/topview`));
  assert.ok(!fake.state.calls.slice(again).some((call) => call.name === 'prepare_topview_canvas_media_upload'), 'pasang ulang tidak mengunggah ulang');
});

// ---------- Generate: komposisi prompt dan jumlah acuan ----------

test('generate dengan sebutan: satu token di prompt, input kartu + detail wajah urut faceImages, perkiraan menghitung semua gambar', async () => {
  const panel = await panelAt(1);
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `${token(rina.id)} melompat, ${token(rina.id)} tersenyum.` });
  const mapping = (await project()).assets.find((item) => item.id === rina.id).topview[canvasId];
  const faceNodes = rina.faceImages.map((face) => mapping.faceNodes[face.id]);

  const estimatesBefore = calls('topview_estimate_task_credits').length;
  const { data } = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] });
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.equal(item.taskType, 'image_edit');
  assert.deepEqual(item.references[0].faceNodeIds, faceNodes);
  assert.ok(item.prompt.startsWith(`<<@${mapping.shortCode}>> melompat, Rina Putri tersenyum.\n\nIdentity reference Rina Putri: `), item.prompt);
  assert.match(item.prompt, /Face close-up references for Rina Putri: 2 images\./);
  assert.equal(item.prompt.split(`<<@${mapping.shortCode}>>`).length, 2, 'token hanya sekali');
  assert.equal(calls('topview_estimate_task_credits').slice(estimatesBefore)[0].args.req.inputImageCount, 3);

  await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  const saved = await waitForPanel(panel.id, (value) => !value.job && value.images.length === 1, 'panel bersebutan selesai');
  const { args } = submits().at(-1);
  assert.deepEqual(args.inputs, [
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: mapping.nodeId, selection: 'primary' }, mention: { shortCode: mapping.shortCode } },
    ...faceNodes.map((nodeId) => ({ role: 'reference_image', source: { kind: 'canvas_node', nodeId } })),
  ]);
  assert.deepEqual(saved.images[0].referenceNodeIds, [mapping.nodeId, ...faceNodes]);
});

test('detail wajah baru sesudah dipasang menahan generate sampai dipasang lagi; pasang ulang hanya mengirim yang baru', async () => {
  const panel = await panelAt(1);
  const added = (await upload(inProject(`/assets/${rina.id}/faces`), PNG)).data.asset.faceImages.at(-1);
  const blocked = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(blocked.referenceIssues.map((issue) => issue.code), ['no-faces']);
  assert.match(blocked.problems.join(' '), /detail wajah yang belum dikirim ke canvas/);
  const refused = await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  assert.equal(refused.status, 400);

  const before = calls('create_topview_canvas_media_node').length;
  const mounted = (await api('POST', inProject(`/assets/${rina.id}/topview`))).data.asset;
  assert.equal(calls('create_topview_canvas_media_node').length, before + 1);
  assert.ok(mounted.topview[canvasId].faceNodes[added.id]);
  const ready = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(ready.problems, []);
  assert.equal(ready.inputs.length, 4);
});

let cast;

test('batas acuan dari capabilities (16) dihitung per gambar: 4 Character x (1 + 4 detail wajah) = 20, dibagi rata jadi 3 detail wajah per Character, generate tetap jalan', async () => {
  const panel = await panelAt(2);
  cast = [];
  for (const name of ['A', 'B', 'C', 'D']) {
    const asset = await character(name, 4);
    assert.equal((await api('POST', inProject(`/assets/${asset.id}/topview`))).status, 200);
    cast.push(asset);
  }
  // Tiga Character lengkap (15 gambar) masih muat, tidak ada yang dibuang.
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: cast.slice(0, 3).map((asset) => token(asset.id)).join(' dan ') + ' berpose.' });
  const fits = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.equal(fits.inputs.length, 15);
  assert.equal(fits.droppedFaces, 0);
  assert.deepEqual(fits.problems, []);

  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: cast.map((asset) => token(asset.id)).join(' dan ') + ' berpose.' });
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.droppedFaces, 4);
  assert.equal(item.inputs.length, 16);
  assert.deepEqual(item.references.map((ref) => ref.faceNodeIds.length), [3, 3, 3, 3]);
  assert.match(item.prompt, /Face close-up references for A: 3 images\./);
  assert.match(item.prompt, /Face close-up references for D: 3 images\./);

  const submitCount = submits().length;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
  await waitForPanel(panel.id, (value) => !value.job && value.images.length === 1, 'panel 16 acuan selesai');
  const { args } = submits().at(-1);
  assert.equal(submits().length, submitCount + 1);
  assert.equal(args.inputs.length, 16);
  // Keempat gambar utama tetap terkirim.
  assert.equal(args.inputs.filter((input) => input.mention).length, 4);
});

test('batas acuan: putaran yang tidak cukup mendahulukan yang disebut lebih dulu, detail wajah diambil dari urutan pertama; gambar utama melebihi batas tetap ditahan', async () => {
  const edit = fake.state.models.find((item) => item.model === 'gpt-image-2' && item.taskType === 'image_edit');
  const panel = await panelAt(2);
  try {
    // Batas 13: 4 gambar utama, sisa 9 = dua putaran penuh (8) lalu satu untuk A, yang disebut pertama.
    edit.inputRoles[0].max = 13;
    await api('GET', inProject('/models?refresh=1'));
    const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
    assert.deepEqual(item.problems, []);
    assert.equal(item.droppedFaces, 7);
    assert.deepEqual(item.references.map((ref) => ref.faceNodeIds.length), [3, 2, 2, 2]);
    const project = (await api('GET', inProject())).data;
    const c = project.assets.find((asset) => asset.id === cast[2].id);
    assert.deepEqual(
      item.references[2].faceNodeIds,
      c.faceImages.slice(0, 2).map((face) => c.topview[canvasId].faceNodes[face.id]),
      'dua detail wajah pertama C yang ikut',
    );

    // Batas 3: empat gambar utama tidak muat walau semua detail wajah dibuang.
    edit.inputRoles[0].max = 3;
    await api('GET', inProject('/models?refresh=1'));
    const blocked = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
    assert.ok(
      blocked.problems.includes(
        'Panel ini punya 4 acuan gambar tanpa detail wajah, GPT Image 2 menerima paling banyak 3. Kurangi aset yang di-@ atau dipilih di panel ini, atau kirim tanpa acuan.',
      ),
      blocked.problems.join(' | '),
    );
    assert.equal(noticeOf(blocked).blocked, true);
    assert.equal(noticeOf(blocked).title, 'Acuan melebihi batas GPT Image 2: 20 gambar, batasnya 3.');
    const submitCount = submits().length;
    assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 400);
    assert.equal(submits().length, submitCount);
  } finally {
    edit.inputRoles[0].max = 16;
    await api('GET', inProject('/models?refresh=1'));
  }
});

// ---------- Batas acuan efektif: tabel yang diketahui dan belajar dari galat ----------

const limitsFile = () => path.join(dataDir, 'reference-limits.json');
const REFUSED = (n) => `The parameter \`image\` specified in the request are not valid: number of reference images cannot exceed ${n}. credits have been refunded`;

test('kasus Ay: Seedream 5.5 dibatasi 10 walau capabilities menyebut 16; 14 acuan jadi 10, sisa 4 tempat dibagi bergilir, gambar utama dan Gaya tetap', async () => {
  const panel = await panelAt(3);
  const afris = await character('Afris', 4);
  const others = [];
  for (const name of ['Bima', 'Citra', 'Dewi', 'Eka']) others.push(await character(name, 1));
  const { data } = await api('POST', inProject('/assets'), { kind: 'environment', name: 'Koridor', description: 'Long corridor.' });
  const koridor = (await upload(inProject(`/assets/${data.asset.id}/images`), PNG, 'koridor.png')).data.asset;
  const visual = [afris, ...others, koridor];
  for (const asset of visual) assert.equal((await api('POST', inProject(`/assets/${asset.id}/topview`))).status, 200);
  const gaya = (await api('POST', inProject('/assets'), { kind: 'style', name: 'Gaya', description: 'Pastel film look.' })).data.asset;
  const prompt = [...visual, gaya].map((asset) => token(asset.id)).join(' ') + ' di koridor.';
  assert.equal((await api('PATCH', inProject(`/panels/${panel.id}`), { model: 'seedream-5.5', prompt })).status, 200);

  const seedream = (await api('GET', inProject('/models'))).data.models.find((item) => item.model === 'seedream-5.5');
  assert.equal(seedream.tasks.image_edit.roles[0].max, 10, 'GET models menyajikan batas efektif');

  const estimatesBefore = calls('topview_estimate_task_credits').length;
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.referenceMax, 10);
  assert.equal(item.droppedFaces, 4);
  assert.equal(item.inputs.length, 10);
  // 6 gambar utama, sisa 4: putaran pertama cukup untuk empat yang disebut lebih dulu, Eka tidak kebagian.
  assert.deepEqual(item.references.map((ref) => [ref.name, ref.faceNodeIds.length]), [['Afris', 1], ['Bima', 1], ['Citra', 1], ['Dewi', 1], ['Eka', 0], ['Koridor', 0]]);
  assert.deepEqual(item.textOnlyAssets.map((entry) => entry.name), ['Gaya']);
  assert.match(item.prompt, /Face close-up references for Afris: 1 image\./);
  assert.match(item.prompt, /Face close-up references for Dewi: 1 image\./);
  assert.doesNotMatch(item.prompt, /Face close-up references for Eka/);
  assert.match(item.prompt, /Pastel film look\./);
  assert.equal(calls('topview_estimate_task_credits').slice(estimatesBefore)[0].args.req.inputImageCount, 10);

  const submitCount = submits().length;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
  await waitForPanel(panel.id, (value) => !value.job && value.images.length === 1, 'panel Seedream 10 acuan selesai');
  const { args } = submits().at(-1);
  assert.equal(submits().length, submitCount + 1);
  assert.equal(args.inputs.length, 10);
  assert.equal(args.inputs.filter((input) => input.mention).length, 6, 'keenam gambar utama terkirim');
});

test('bagi rata, kasus Ay 25 Nov 2026: 5 Character x (1 + 4 detail wajah) = 25 di Seedream 5.5 (batas 10), tiap Character terkirim gambar utama lalu detail wajah pertamanya', async () => {
  const panel = await panelAt(3);
  const fifth = await character('E', 4);
  assert.equal((await api('POST', inProject(`/assets/${fifth.id}/topview`))).status, 200);
  const five = [...cast, fifth];
  const prompt = five.map((asset) => token(asset.id)).join(' dan ') + ' berpose.';
  assert.equal((await api('PATCH', inProject(`/panels/${panel.id}`), { model: 'seedream-5.5', prompt })).status, 200);

  const assets = (await project()).assets;
  const expected = five.flatMap(({ id }) => {
    const asset = assets.find((entry) => entry.id === id);
    const mapping = asset.topview[canvasId];
    return [
      { role: 'reference_image', source: { kind: 'canvas_node', nodeId: mapping.nodeId, selection: 'primary' }, mention: { shortCode: mapping.shortCode } },
      { role: 'reference_image', source: { kind: 'canvas_node', nodeId: mapping.faceNodes[asset.faceImages[0].id] } },
    ];
  });
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.referenceMax, 10);
  assert.equal(item.droppedFaces, 15);
  assert.deepEqual(item.inputs, expected);
  for (const { name } of five) assert.match(item.prompt, new RegExp(`Face close-up references for ${name}: 1 image\\.`));
  assert.equal(noticeOf(item).title, 'Detail wajah dibagi otomatis, batas Seedream 5.5 10 gambar acuan.');
  assert.match(noticeOf(item).lines[0], /^15 detail wajah tidak dikirim\. /);

  const submitCount = submits().length;
  const images = panel.images.length;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
  await waitForPanel(panel.id, (value) => !value.job && value.images.length === images + 1, 'panel 5 Character selesai');
  assert.equal(submits().length, submitCount + 1);
  assert.deepEqual(submits().at(-1).args.inputs, expected);
});

test('bagi rata: 3 Character x 4 detail wajah di batas 10 jadi 3 gambar utama + 7 detail wajah, kelebihan ke yang disebut pertama di prompt; Character tanpa detail wajah tidak memakai giliran', async () => {
  const panel = await panelAt(3);
  const [a, b, c] = cast;
  const patch = (body) => api('PATCH', inProject(`/panels/${panel.id}`), body);
  const preview = async () => (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];

  // C disebut pertama di prompt, tapi urutan aset panel tetap A, B, C.
  const saved = await patch({ prompt: `${token(c.id)} di depan, ${token(a.id)} dan ${token(b.id)} di belakang.`, assetIds: [a.id, b.id, c.id] });
  assert.deepEqual(saved.data.panel.assetIds, [a.id, b.id, c.id]);
  const item = await preview();
  assert.deepEqual(item.problems, []);
  assert.equal(item.droppedFaces, 5);
  assert.deepEqual(item.references.map((ref) => [ref.name, ref.faceNodeIds.length]), [['A', 2], ['B', 2], ['C', 3]]);
  // Urutan kirim tetap berkelompok per aset menurut urutan aset panel: gambar utama lalu detail wajahnya.
  const codes = item.references.map((ref) => ref.shortCode);
  assert.deepEqual(
    item.inputs.map((input) => input.mention?.shortCode ?? 'wajah'),
    [codes[0], 'wajah', 'wajah', codes[1], 'wajah', 'wajah', codes[2], 'wajah', 'wajah', 'wajah'],
  );

  // Polos disebut paling awal tapi tidak punya detail wajah: 4 gambar utama, sisa 6 tetap dibagi ke C, A, B.
  const polos = await character('Polos');
  assert.equal((await api('POST', inProject(`/assets/${polos.id}/topview`))).status, 200);
  await patch({ prompt: `${token(polos.id)} menonton ${token(c.id)}, ${token(a.id)} dan ${token(b.id)}.`, assetIds: [a.id, b.id, c.id, polos.id] });
  const withPolos = await preview();
  assert.equal(withPolos.inputs.length, 10);
  assert.deepEqual(withPolos.references.map((ref) => [ref.name, ref.faceNodeIds.length]), [['A', 2], ['B', 2], ['C', 2], ['Polos', 0]]);

  // Di bawah batas tidak ada yang dipangkas: A lengkap = 5 gambar.
  await patch({ prompt: `${token(a.id)} sendirian.` });
  const fits = await preview();
  assert.equal(fits.droppedFaces, 0);
  assert.deepEqual(fits.references.map((ref) => [ref.name, ref.faceNodeIds.length]), [['A', 4]]);
  assert.equal(noticeOf(fits), null);
});

test('pas di batas, kasus Ay sesudah datanya dirapikan: 5 Character x (1 + 1 detail wajah) = 10 di Seedream 5.5, semua terkirim tanpa peringatan', async () => {
  const panel = await panelAt(3);
  const five = [];
  for (const name of ['P', 'Q', 'R', 'S', 'T']) {
    const asset = await character(name, 1);
    assert.equal((await api('POST', inProject(`/assets/${asset.id}/topview`))).status, 200);
    five.push(asset);
  }
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: five.map((asset) => token(asset.id)).join(' dan ') + ' berpose.' });
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.referenceMax, 10);
  assert.equal(item.inputs.length, 10);
  assert.equal(item.droppedFaces, 0);
  assert.deepEqual(item.references.map((ref) => ref.faceNodeIds.length), [1, 1, 1, 1, 1]);
  assert.equal(noticeOf(item), null);
});

test('belajar dari galat: "cannot exceed 8" dari GPT Image 2 disimpan di data app, tanpa kirim ulang; generate berikutnya memangkas ke 8', async () => {
  const panel = await panelAt(4);
  const names = cast.map((asset) => token(asset.id)).join(' dan ');
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `GAGAL ${names} berpose.` });
  assert.equal((await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0].inputs.length, 16);

  fake.state.failMessage = REFUSED(8);
  events.length = 0;
  const submitCount = submits().length;
  try {
    assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
    const failed = await waitForPanel(panel.id, (value) => value.job?.status === 'failed', 'panel ditolak batas acuan');
    assert.equal(failed.job.stage, 'generate');
  } finally {
    fake.state.failMessage = 'Konten ditolak oleh model';
  }
  assert.equal(submits().length, submitCount + 1, 'tidak dikirim ulang otomatis');
  assert.equal(JSON.parse(fs.readFileSync(limitsFile(), 'utf8'))['gpt-image-2'].max, 8);
  assert.ok(events.some((event) => event.type === 'models'), 'klien diberi tahu untuk memuat ulang daftar model');
  assert.ok(events.some((event) => event.type === 'log' && /Batas gambar acuan GPT Image 2 disimpan: 8/.test(event.data.message)));

  const gpt = (await api('GET', inProject('/models'))).data.models.find((item) => item.model === 'gpt-image-2');
  assert.equal(gpt.tasks.image_edit.roles[0].max, 8);
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `${names} berpose.` });
  const item = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.referenceMax, 8);
  assert.deepEqual(item.references.map((ref) => ref.faceNodeIds.length), [1, 1, 1, 1]);
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
  await waitForPanel(panel.id, (value) => !value.job && value.images.length === 1, 'panel 8 acuan selesai');
  assert.equal(submits().at(-1).args.inputs.length, 8);
});

test('batas yang dipelajari hanya turun; gambar utama yang tidak muat setelah semua detail wajah dibuang ditolak sebelum submit', async () => {
  const limits = await import('../server/reference-limits.mjs');
  assert.equal(limits.learnReferenceLimit('gpt-image-2', REFUSED(12)), null);
  assert.equal(limits.learnReferenceLimit('gpt-image-2', 'Konten ditolak oleh model'), null);
  assert.equal(limits.referenceLimit('gpt-image-2'), 8);

  const panel = await panelAt(4);
  const names = cast.map((asset) => token(asset.id)).join(' dan ');
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `GAGAL ${names} berpose.` });
  fake.state.failMessage = REFUSED(3);
  try {
    await api('POST', inProject('/generate'), { panelIds: [panel.id] });
    await waitForPanel(panel.id, (value) => value.job?.status === 'failed', 'panel ditolak batas 3');
  } finally {
    fake.state.failMessage = 'Konten ditolak oleh model';
  }
  assert.equal(limits.referenceLimit('gpt-image-2'), 3);

  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `${names} berpose.` });
  const blocked = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.ok(
    blocked.problems.includes(
      'Panel ini punya 4 acuan gambar tanpa detail wajah, GPT Image 2 menerima paling banyak 3. Kurangi aset yang di-@ atau dipilih di panel ini, atau kirim tanpa acuan.',
    ),
    blocked.problems.join(' | '),
  );
  assert.equal(blocked.canSendWithoutReferences, true);
  const submitCount = submits().length;
  const refused = await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /menerima paling banyak 3/);
  assert.equal(submits().length, submitCount, 'tidak ada submit berbayar');
});

// ---------- Hapus aset yang disebut ----------

test('hapus aset yang disebut: 409, lalu konfirmasi mengganti sebutan dengan nama, kartu dan media node tidak dihapus', async () => {
  const panel = await panelAt(1);
  const blocked = await api('DELETE', inProject(`/assets/${rina.id}`));
  assert.equal(blocked.status, 409);
  assert.ok(blocked.data.panels.some((item) => item.panelId === panel.id));
  events.length = 0;
  const faceFiles = rina.faceImages.map((face) => face.file);
  assert.equal((await api('DELETE', inProject(`/assets/${rina.id}?confirm=1`))).status, 200);
  const after = await panelAt(1);
  assert.equal(after.prompt, 'Rina Putri melompat, Rina Putri tersenyum.');
  assert.deepEqual(after.assetIds, []);
  const event = events.find((item) => item.type === 'asset').data;
  assert.deepEqual(event.rewrittenPrompts, [{ panelId: panel.id, prompt: after.prompt }]);
  for (const file of faceFiles) assert.ok(fs.existsSync(path.join(dataDir, 'projects', mv, 'trash', file)));
  assert.ok(!fake.state.calls.some((call) => /delete/.test(call.name)), 'tidak ada tool hapus Topview');
});
