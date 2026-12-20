// Frame klip yang node canvas-nya tidak terbaca (laporan Ay 29 Nov 2026: lembar gabungan yang baru diunggah ditolak
// "sudah tidak ada di canvas Topview. Generate ulang panel itu."). Server sungguhan melawan MCP Topview tiruan yang bisa
// menyembunyikan node baru dari detail node, menghapus node, dan menggagalkan pembuatan node. Tanpa Topview asli dan
// tanpa kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { RGBA } from './fixtures/png-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const realFetch = globalThis.fetch;

let fake;
let app;
let dataDir;
let projectId;
let sceneId;
let sheetId;
let subIds;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route) => `/api/projects/${projectId}${route}`;
const project = async () => (await api('GET', inProject(''))).data;
const panelOf = async (id) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === id);
const imageOf = async (panelId) => (await panelOf(panelId)).images.at(-1);
const count = (name) => fake.callsTo(name).length;
const submits = () => fake.callsTo('submit_topview_canvas_generation_task').filter((call) => call.args.mediaType === 'video');
const dropNode = (nodeId) => {
  fake.state.nodes = fake.state.nodes.filter((node) => node.id !== nodeId);
};
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

/** Klip baru dengan frame awal `frame` (panelId + imageId). */
async function clipWith(panelId, imageId, extra = {}) {
  const id = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  const patched = await api('PATCH', inProject(`/clips/${id}`), { prompt: 'The door opens.', startFrame: { panelId, imageId }, params: { duration: 4, resolution: 480 }, ...extra });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  return id;
}
const preview = (clipIds) => api('POST', inProject('/video/preview'), { clipIds });
async function send(clipIds) {
  const shown = await preview(clipIds);
  assert.equal(shown.status, 200, JSON.stringify(shown.data));
  return { shown, sent: await api('POST', inProject('/video/generate'), { clipIds, previewId: shown.data.previewId }) };
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-node-unggah-'));
  // Token tiruan untuk MCP tiruan, bukan auth.json asli.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.STORYBOARD_FRESH_NODE_MS = '20';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(RGBA, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('persiapan: dua sub bergambar Topview dan lembar gabungan dari gambar sub', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  sceneId = (await project()).scenes[2].id;
  sheetId = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {})).data.panelId;
  await api('PATCH', inProject(`/panels/${sheetId}`), { title: 'Berkas rahasia: foto orang yang dicari' });
  subIds = [];
  for (const title of ['Map dibuka', 'Foto diperlihatkan']) {
    const id = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: sheetId })).data.panelId;
    await api('PATCH', inProject(`/panels/${id}`), { title, prompt: title });
    subIds.push(id);
  }
  assert.equal((await api('POST', inProject('/generate'), { panelIds: subIds })).status, 200);
  await waitFor(project, (data) => subIds.every((id) => data.scenes[2].panels.find((item) => item.id === id)?.images.length), 'gambar sub jadi');
  assert.equal((await api('POST', inProject(`/panels/${sheetId}/sub-sheets`))).status, 200);
  assert.equal((await imageOf(sheetId)).taskType, 'compose');
});

test('kasus Ay: node unggahan baru tidak pernah terbaca di detail node; klip tetap terkirim memakai jawaban pembuatan node', async () => {
  const sheet = await imageOf(sheetId);
  // Lembar sebagai frame awal i2v ditahan sejak kontrak-video.md butir 15, jadi lembar dikirim sebagai gambar acuan.
  const clipId = await clipWith(sheetId, sheet.id, { mode: 'video_edit' });
  fake.state.mediaDetailsLag = Infinity;
  const before = submits().length;
  const { shown, sent } = await send([clipId]);
  fake.state.mediaDetailsLag = 0;
  assert.equal(shown.data.items[0].inputs[0].source.kind, 'codex_upload');
  // Sebelum perbaikan: 409 preview-stale "... sudah tidak ada di canvas Topview. Generate ulang panel itu."
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const stored = (await panelOf(sheetId)).images.find((image) => image.id === sheet.id);
  assert.match(stored.nodeId, /^node_media_/);
  const submit = await waitFor(() => submits()[before], Boolean, 'submit video');
  assert.deepEqual(submit.args.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: stored.nodeId }, mention: { shortCode: fake.state.nodes.find((node) => node.id === stored.nodeId).shortCode } });
  assert.match(submit.args.prompt, /^Visual reference <<@img_\d+>>\./);
  // Pembacaan ulang dicoba sebelum memercayai jawaban pembuatan node (1 + 2 kali coba ulang).
  const reads = fake.callsTo('get_topview_canvas_node_details').filter((call) => call.args.nodeIds.includes(stored.nodeId));
  assert.ok(reads.length >= 3, String(reads.length));
});

test('node unggahan terlambat terbaca: dibaca ulang dan dipakai tanpa unggah ganda', async () => {
  const image = await imageOf(subIds[0]);
  // Gambar Topview sub pertama dijadikan "lokal" dengan menghapus nodenya; unggahan barunya terlambat satu pembacaan.
  dropNode(image.nodeId);
  const clipId = await clipWith(subIds[0], image.id);
  fake.state.mediaDetailsLag = 1;
  const uploads = count('prepare_topview_canvas_media_upload');
  const { shown, sent } = await send([clipId]);
  fake.state.mediaDetailsLag = 0;
  assert.ok(shown.data.items[0].notes.some((note) => /tidak terbaca lagi di canvas Topview \(mungkin dihapus atau diarsipkan\); gambarnya di PC ini diunggah ulang saat klip dikirim \(tanpa kredit\)/.test(note)), shown.data.items[0].notes.join('\n'));
  assert.deepEqual(shown.data.items[0].problems, []);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1);
  assert.notEqual((await panelOf(subIds[0])).images.find((item) => item.id === image.id).nodeId, image.nodeId, 'nodeId baru tersimpan');
});

test('lembar yang node-nya dihapus di canvas: diunggah ulang dari PC ini, bukan disuruh generate ulang', async () => {
  const sheet = (await panelOf(sheetId)).images.at(-1);
  assert.ok(sheet.nodeId);
  dropNode(sheet.nodeId);
  const clipId = await clipWith(sheetId, sheet.id, { mode: 'video_edit' });
  const { shown, sent } = await send([clipId]);
  const item = shown.data.items[0];
  assert.deepEqual(item.problems, []);
  assert.doesNotMatch(item.notes.join(), /Generate ulang/);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const stored = (await panelOf(sheetId)).images.find((image) => image.id === sheet.id);
  assert.notEqual(stored.nodeId, sheet.nodeId);
  assert.ok(fake.state.nodes.some((node) => node.id === stored.nodeId));
});

test('canvas proyek diganti: gambar dari canvas lama diunggah ke canvas baru, klip berikutnya tanpa unggah ulang', async () => {
  const image = await imageOf(subIds[1]);
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_baru', canvasName: 'Canvas baru' });
  try {
    const first = await clipWith(subIds[1], image.id);
    const uploads = count('prepare_topview_canvas_media_upload');
    const { shown, sent } = await send([first]);
    assert.ok(shown.data.items[0].notes.some((note) => /ada di canvas lain; gambarnya di PC ini diunggah ke canvas proyek saat klip dikirim/.test(note)));
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1);
    const stored = (await panelOf(subIds[1])).images.find((item) => item.id === image.id);
    assert.equal(stored.canvasId, 'canvas_baru');
    const second = await clipWith(subIds[1], image.id);
    const again = await preview([second]);
    assert.deepEqual(again.data.items[0].inputs[0].source, { kind: 'canvas_node', nodeId: stored.nodeId });
  } finally {
    await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  }
});

test('unggah gagal di tengah dua klip: tidak ada submit, unggahan yang berhasil tersimpan, kirim ulang tanpa unggah ganda', async () => {
  const a = await imageOf(subIds[0]);
  const b = await imageOf(subIds[1]);
  // Keduanya dipaksa perlu diunggah: node dihapus dari canvas lama.
  dropNode((await panelOf(subIds[0])).images.find((item) => item.id === a.id).nodeId);
  dropNode((await panelOf(subIds[1])).images.find((item) => item.id === b.id).nodeId);
  const clips = [await clipWith(subIds[0], a.id), await clipWith(subIds[1], b.id)];
  const before = submits().length;
  const shown = await preview(clips);
  // Pembuatan node pertama berhasil, yang kedua gagal.
  fake.state.createMediaFailAfter = 1;
  const sent = await api('POST', inProject('/video/generate'), { clipIds: clips, previewId: shown.data.previewId });
  fake.state.createMediaFailAfter = null;
  assert.equal(sent.status, 502, JSON.stringify(sent.data));
  assert.match(sent.data.error, /gagal diunggah ke canvas Topview: .*Belum ada klip yang dikirim dan tidak ada kredit terpakai\. 1 gambar lain sudah terunggah dan tersimpan, jadi tidak diunggah ulang\./);
  assert.equal(submits().length, before);
  const uploads = count('prepare_topview_canvas_media_upload');
  const retry = await send(clips);
  assert.equal(retry.sent.status, 200, JSON.stringify(retry.sent.data));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1, 'hanya gambar yang gagal yang diunggah lagi');
});

test('kartu aset dan detail wajah yang node-nya dihapus di canvas: tidak dikirim, catatan menyebut sebabnya', async () => {
  const vinka = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' })).data.asset;
  await realFetch(`${BASE}${inProject(`/assets/${vinka.id}/images`)}?name=vinka.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: RGBA });
  await realFetch(`${BASE}${inProject(`/assets/${vinka.id}/faces`)}?name=wajah.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: RGBA });
  const mounted = await api('POST', inProject(`/assets/${vinka.id}/topview`));
  assert.equal(mounted.status, 200, JSON.stringify(mounted.data));
  const mapping = mounted.data.asset.topview.canvas_lama;
  const card = fake.state.nodes.find((item) => item.id === mapping.nodeId);
  Object.assign(card, { consistencyStatus: 'projected', shortCode: card.shortCode || card.code });
  await api('PATCH', inProject(`/panels/${subIds[0]}`), { prompt: `@{${vinka.id}} opens the folder.`, assetIds: [vinka.id] });
  const image = await imageOf(subIds[0]);
  const clipId = await clipWith(subIds[0], image.id, { mode: 'video_edit' });

  // Sejak 29 Nov 2026 gambar wajah aset jadi acuan utama, kartu jadi acuan busana (kontrak-video.md butir 14).
  const live = (await preview([clipId])).data.items[0];
  assert.deepEqual(live.inputDetails.filter((input) => input.assetId).map((input) => input.face), ['face', 'card']);

  // Node wajah tidak terbaca: tetap dikirim (node media unggahan belum tentu muncul di detail node; butir 8), memakai
  // shortCode yang dicatat saat diunggah.
  dropNode(Object.values(mapping.faceNodes)[0]);
  const unread = (await preview([clipId])).data.items[0];
  assert.deepEqual(unread.inputDetails.filter((input) => input.assetId).map((input) => input.face), ['face', 'card']);

  // Kartu dihapus: wajah aset tetap terkirim (keputusan Nisa 29 Nov 2026, kontrak-video.md 14), kartu busana tidak,
  // catatan menyebut busana hanya dari teks. Klip tidak ditahan.
  dropNode(mapping.nodeId);
  const noCard = (await preview([clipId])).data.items[0];
  assert.deepEqual(noCard.problems, []);
  assert.deepEqual(noCard.inputDetails.filter((input) => input.assetId).map((input) => input.face), ['face']);
  assert.ok(noCard.notes.includes('Kartu aset Vinka tidak terbaca di canvas Topview; busana Vinka hanya dari teks, wajahnya tetap dari gambar wajah aset.'), noCard.notes.join('\n'));
  assert.doesNotMatch(noCard.prompt, new RegExp(`<<@${card.shortCode}>>`));
});

test('aset lama tanpa faceCodes: wajah diunggah saat klip dikirim, bermention, tercatat; kiriman berikutnya tanpa unggah ulang', async () => {
  const siswandi = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Siswandi', description: 'Grey hair.' })).data.asset;
  await realFetch(`${BASE}${inProject(`/assets/${siswandi.id}/faces`)}?name=wajah-s.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: RGBA });
  // Tanpa kartu dan tanpa pemetaan canvas sama sekali: seperti aset Ay yang wajahnya belum pernah tercatat shortCode-nya.
  await api('PATCH', inProject(`/panels/${subIds[1]}`), { prompt: `@{${siswandi.id}} shows the photo.`, assetIds: [siswandi.id] });
  const image = await imageOf(subIds[1]);
  const newClip = () => clipWith(subIds[1], image.id, { mode: 'video_edit' });
  const first = await newClip();
  const uploads = count('prepare_topview_canvas_media_upload');
  const shown = await preview([first]);
  const item = shown.data.items[0];
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs[0].source.kind, 'face_upload');
  assert.ok(item.notes.includes('Wajah aset Siswandi diunggah ke canvas saat klip dikirim (tanpa kredit), lalu dipakai sebagai acuan wajah.'), item.notes.join('\n'));
  assert.ok(item.notes.some((note) => /^Kartu aset Siswandi belum bisa dipakai .*busana Siswandi hanya dari teks/.test(note)), item.notes.join('\n'));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads, 'pratinjau tidak mengunggah');

  const before = submits().length;
  const sent = await api('POST', inProject('/video/generate'), { clipIds: [first], previewId: shown.data.previewId });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1);
  const mapping = (await project()).assets.find((asset) => asset.id === siswandi.id).topview.canvas_lama;
  const faceNode = Object.values(mapping.faceNodes)[0];
  const faceCode = mapping.faceCodes[faceNode];
  assert.ok(faceNode && faceCode, JSON.stringify(mapping));
  // Dicari lewat prompt klip ini, bukan submits()[before]: tes sebelumnya mengirim klip tanpa menunggu submit-nya,
  // dan di runner macOS submit itu pernah tiba sesudah `before` dihitung lalu terbaca sebagai milik tes ini.
  const submit = await waitFor(() => submits().slice(before).find((entry) => /shows the photo\./.test(entry.args.prompt)), Boolean, 'submit video');
  assert.deepEqual(submit.args.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: faceNode }, mention: { shortCode: faceCode } });
  assert.match(submit.args.prompt, new RegExp(`<<@${faceCode}>> shows the photo\\.`));

  // Kiriman berikutnya: wajah sudah tercatat, pratinjau langsung canvas_node bermention, tanpa unggah ulang.
  const second = await newClip();
  const again = await preview([second]);
  assert.deepEqual(again.data.items[0].inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: faceNode }, mention: { shortCode: faceCode } });
  const sentAgain = await api('POST', inProject('/video/generate'), { clipIds: [second], previewId: again.data.previewId });
  assert.equal(sentAgain.status, 200, JSON.stringify(sentAgain.data));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1, 'tidak diunggah ulang');
});

test('unggah wajah aset gagal saat dikirim: 502 dengan pesan jelas, tanpa submit dan tanpa kredit', async () => {
  const yusuf = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Yusuf', description: 'Glasses.' })).data.asset;
  await realFetch(`${BASE}${inProject(`/assets/${yusuf.id}/faces`)}?name=wajah-y.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: RGBA });
  await api('PATCH', inProject(`/panels/${subIds[0]}`), { prompt: `@{${yusuf.id}} opens the folder.`, assetIds: [yusuf.id] });
  const image = await imageOf(subIds[0]);
  const clipId = await clipWith(subIds[0], image.id, { mode: 'video_edit' });
  const shown = await preview([clipId]);
  const before = submits().length;
  fake.state.createMediaFailAfter = 0;
  const sent = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: shown.data.previewId });
  fake.state.createMediaFailAfter = null;
  assert.equal(sent.status, 502, JSON.stringify(sent.data));
  assert.match(sent.data.error, /^Wajah aset Yusuf gagal diunggah ke canvas Topview: .*Belum ada klip yang dikirim dan tidak ada kredit terpakai\.$/);
  assert.equal(submits().length, before);
});

test('acuan manual klip yang node-nya hilang: ditahan dengan jalan keluar yang benar', async () => {
  const image = await imageOf(subIds[0]);
  const clipId = await clipWith(subIds[0], image.id, { mode: 'video_edit', references: [{ role: 'reference_image', nodeId: 'node_hilang_123', title: 'Foto lama' }] });
  const shown = await preview([clipId]);
  assert.match(shown.data.items[0].problems.join(), /Gambar acuan "Foto lama" sudah tidak ada di canvas Topview\. Pilih ulang acuan itu dari canvas proyek, atau lepaskan dari klip ini\./);
});
