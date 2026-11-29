// Klip video dengan acuan wajah lewat server storyboard sungguhan melawan MCP Topview tiruan (kontrak-video.md butir 10).
// Diuji independen oleh Vinka 29 Nov 2026: prompt yang benar-benar terkirim, sakelar kunci wajah, dan preview-stale
// saat prompt PANEL (bukan klip) diubah sesudah pratinjau. Tidak ada Topview asli dan tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

let PORT = await freePort();
// 4317 port NiteMovie milik Ay; jangan pernah dipakai tes.
while (PORT === 4317) PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.from('mdat-isi-video')]);

let fake;
let app;
let dataDir;
let projectId;
let sceneId;
let panel;
let clipId;
let vinka;
let cardCode;
const realFetch = globalThis.fetch;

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
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}
const submits = () => fake.callsTo('submit_topview_canvas_generation_task').filter((call) => call.args.mediaType === 'video');
const count = (text, needle) => text.split(needle).length - 1;
const preview = async () => (await api('POST', inProject('/video/preview'), { clipIds: [clipId] })).data;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-vinka-ktw-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) {
      const video = /\.mp4\?/.test(url);
      return Promise.resolve(new Response(video ? MP4 : PNG, { status: 200, headers: { 'Content-Type': video ? 'video/mp4' : 'image/png' } }));
    }
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  // Folder data sementara milik tes ini sendiri (os.tmpdir), sama dengan video-api.test.mjs.
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('persiapan: panel bergambar di canvas, Karakter berkartu + 2 detail wajah, klip video_edit', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'KTW', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama', stylePrompt: 'GAYA-UJI' });
  const scene = (await project()).scenes[4];
  sceneId = scene.id;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [scene.panels[0].id] })).status, 200);
  await waitFor(project, (data) => data.scenes[4].panels[0].images.length && !data.scenes[4].panels[0].job, 'gambar panel jadi');

  vinka = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' })).data.asset;
  await realFetch(`${BASE}${inProject(`/assets/${vinka.id}/images`)}?name=vinka.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  for (const n of [1, 2]) await realFetch(`${BASE}${inProject(`/assets/${vinka.id}/faces`)}?name=wajah${n}.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  const mounted = await api('POST', inProject(`/assets/${vinka.id}/topview`));
  assert.equal(mounted.status, 200, JSON.stringify(mounted.data));
  const mapping = mounted.data.asset.topview.canvas_lama;
  assert.equal(Object.keys(mapping.faceNodes || {}).length, 2, JSON.stringify(mapping));
  const node = fake.state.nodes.find((item) => item.id === mapping.nodeId);
  Object.assign(node, { consistencyStatus: 'projected', shortCode: node.shortCode || node.code });
  cardCode = node.shortCode;

  panel = (await project()).scenes[4].panels[0];
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [vinka.id], prompt: `@{${vinka.id}} dances in the hall, @{${vinka.id}} smiles.` });
  clipId = (await api('POST', inProject(`/scenes/${sceneId}/clips`), { mode: 'video_edit' })).data.clipId;
  const patched = await api('PATCH', inProject(`/clips/${clipId}`), {
    prompt: `@{${vinka.id}} spins once.`,
    params: { duration: 4, resolution: 480 },
    startFrame: { panelId: panel.id, imageId: panel.activeImageId },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
});

// Diubah Tia 29 Nov 2026 (permintaan Ay: wajah dari aset, scene hanya pendukung; kontrak-video.md butir 14): gambar
// wajah aset pertama jadi acuan utama bermention, kartu aset jadi acuan busana, frame jadi acuan adegan.
test('pratinjau video_edit: wajah aset acuan utama bermention, kartu jadi acuan busana, frame pendukung, kunci wajah ke aset', async () => {
  const mapping = (await project()).assets.find((asset) => asset.id === vinka.id).topview.canvas_lama;
  const faceNode = Object.values(mapping.faceNodes)[0];
  const faceCode = mapping.faceCodes[faceNode];
  assert.ok(faceCode, 'shortCode wajah dicatat saat diunggah');
  const item = (await preview()).items[0];
  assert.deepEqual(item.problems, []);
  assert.doesNotMatch(item.prompt, /@\{/);
  assert.equal(count(item.prompt, `<<@${faceCode}>>`), 1, item.prompt);
  assert.equal(count(item.prompt, `<<@${cardCode}>>`), 1, item.prompt);
  assert.match(item.prompt, /^Scene reference <<@img_\d+>>: composition, action and setting only; the faces in it are not identity references\./);
  assert.match(item.prompt, new RegExp(`<<@${faceCode}>> dances in the hall, Vinka smiles\\.`));
  assert.match(item.prompt, new RegExp(`Wardrobe reference <<@${cardCode}>>: outfit and body of Vinka only; Vinka's face comes from the face reference\\.`));
  assert.match(item.prompt, /\n\nVinka spins once\.\n\n/);
  assert.match(item.prompt, /Face close-up references for Vinka: 2 images\./);
  assert.match(item.prompt, /GAYA-UJI\n\nFace lock, overriding any camera, motion or light direction: every character keeps the exact face structure of their own character face reference, not the faces drawn in the scene or storyboard frames,/);
  assert.equal(count(item.prompt, '<<@'), item.inputs.filter((input) => input.mention).length);
  assert.deepEqual(
    item.inputDetails.filter((input) => input.face).map((input) => [input.face, input.title]),
    [['face', 'Wajah aset Vinka'], ['card', 'Busana Vinka'], ['detail', 'Detail wajah Vinka 2']],
  );
  assert.deepEqual(item.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: faceNode }, mention: { shortCode: faceCode } });
});

test('prompt PANEL diubah sesudah pratinjau: kirim ditolak 409 preview-stale, tanpa submit', async () => {
  const before = submits().length;
  const { previewId } = await preview();
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `@{${vinka.id}} dances in the hall in slow motion.` });
  const refused = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId });
  assert.equal(refused.status, 409, JSON.stringify(refused.data));
  assert.equal(refused.data.code, 'preview-stale');
  assert.equal(submits().length, before);
});

test('sakelar kunci wajah dimatikan sesudah pratinjau: preview-stale; pratinjau baru tanpa paragraf kunci', async () => {
  const { previewId } = await preview();
  await api('PATCH', inProject('/settings'), { faceLock: false });
  const refused = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId });
  assert.equal(refused.status, 409);
  const item = (await preview()).items[0];
  assert.doesNotMatch(item.prompt, /Face lock/);
  assert.equal(item.inputDetails.filter((input) => input.face === 'card').length, 1);
  await api('PATCH', inProject('/settings'), { faceLock: true });
});

test('dikirim: prompt yang sampai di Topview tiruan sama dengan pratinjau, tanpa @{, kartu berselection primary', async () => {
  const data = await preview();
  const item = data.items[0];
  const sent = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  await waitFor(project, (p) => p.scenes[4].clips.find((c) => c.id === clipId)?.videos.length === 1, 'klip jadi');
  const args = submits().at(-1).args;
  assert.equal(args.prompt, item.prompt);
  assert.doesNotMatch(args.prompt, /@\{/);
  assert.match(args.prompt, /Face lock/);
  const card = args.inputs.find((input) => input.mention?.shortCode === cardCode);
  assert.equal(card.source.selection, 'primary');
  assert.equal(args.inputs.filter((input) => input.role === 'reference_image').length, 4);
});
