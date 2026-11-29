// Uji serang Vinka 29 Nov 2026 untuk wajah aset sebagai acuan utama klip video (kontrak-video.md butir 14): shortCode
// yang tidak dikembalikan Topview, kirim ganda, satu wajah dipakai dua klip, dua Karakter dengan unggah gagal di
// tengah, dan satu token per acuan. Server sungguhan melawan MCP Topview tiruan; tanpa Topview asli dan tanpa kredit.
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
let panelId;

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
const uploads = () => fake.callsTo('prepare_topview_canvas_media_upload').length;
const submits = () => fake.callsTo('submit_topview_canvas_generation_task').filter((call) => call.args.mediaType === 'video');
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

/** Karakter dengan satu gambar wajah, tanpa kartu di canvas (seperti aset lama Ay). */
async function character(name) {
  const asset = (await api('POST', inProject('/assets'), { kind: 'character', name, description: `${name} description.` })).data.asset;
  const face = await realFetch(`${BASE}${inProject(`/assets/${asset.id}/faces`)}?name=wajah-${name}.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: RGBA });
  assert.equal(face.status, 200);
  return asset;
}
async function clipFor(assets) {
  await api('PATCH', inProject(`/panels/${panelId}`), {
    prompt: assets.map((asset) => `@{${asset.id}} walks in.`).join(' '),
    assetIds: assets.map((asset) => asset.id),
  });
  const image = (await panelOf(panelId)).images.at(-1);
  const id = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  const patched = await api('PATCH', inProject(`/clips/${id}`), {
    mode: 'video_edit',
    prompt: 'The door opens.',
    startFrame: { panelId, imageId: image.id },
    params: { duration: 4, resolution: 480 },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  return id;
}
const preview = (clipIds) => api('POST', inProject('/video/preview'), { clipIds });
const generate = (clipIds, previewId) => api('POST', inProject('/video/generate'), { clipIds, previewId });
const mappingOf = async (assetId) => (await project()).assets.find((asset) => asset.id === assetId).topview?.canvas_vinka || {};

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-vinka-wajah-'));
  // Token tiruan untuk MCP tiruan, bukan auth.json asli.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    STORYBOARD_MCP_URL: fake.url,
    STORYBOARD_POLL_MS: '30',
    STORYBOARD_FRESH_NODE_MS: '20',
  });
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(RGBA, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  projectId = (await api('POST', '/api/projects', { title: 'MV Vinka', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_vinka', canvasName: 'Canvas Vinka' });
  sceneId = (await project()).scenes[0].id;
  panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {})).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title: 'Pintu', prompt: 'A door.' });
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panelId] })).status, 200);
  await waitFor(() => panelOf(panelId), (panel) => panel?.images.length, 'gambar panel jadi');
});

after(async () => {
  globalThis.fetch = realFetch;
  fake.state.mediaNoShortCode = false;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Diubah Tia 29 Nov 2026 (perbaikan BUG-W1, keputusan Nisa "jangan tolak 409 terus-menerus"): wajah tanpa shortCode
// dikirim sebagai gambar acuan tanpa token, dengan catatan; nodeId dan "tanpa shortCode" (null) tercatat.
test('V-W1 Topview tidak mengembalikan shortCode wajah: kiriman tetap jalan, wajah tanpa token, node tercatat', async () => {
  const rina = await character('Rina');
  const clipId = await clipFor([rina]);
  const shown = await preview([clipId]);
  assert.equal(shown.data.items[0].inputs[0].source.kind, 'face_upload');
  const [up, sub] = [uploads(), submits().length];
  fake.state.mediaNoShortCode = true;
  const sent = await generate([clipId], shown.data.previewId);
  fake.state.mediaNoShortCode = false;
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(uploads(), up + 1);
  const submit = await waitFor(() => submits()[sub], Boolean, 'submit video');
  const mapping = await mappingOf(rina.id);
  const [faceNode] = Object.values(mapping.faceNodes || {});
  assert.ok(faceNode, 'nodeId wajah tercatat');
  assert.deepEqual(mapping.faceCodes, { [faceNode]: null }, 'tercatat tanpa shortCode');
  assert.deepEqual(submit.args.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: faceNode } });
  const again = (await preview([clipId])).data.items[0];
  assert.ok(again.notes.includes('Topview tidak memberi shortCode untuk wajah aset Rina, jadi wajahnya dikirim sebagai gambar acuan tanpa token dan teks merujuk namanya.'), again.notes.join('\n'));
});

// Kontrak butir 14: "Sekali per gambar wajah; kiriman berikutnya langsung canvas_node". Bila Topview tetap tidak memberi
// shortCode (jawaban create maupun detail node), tiap kiriman mengunggah wajah yang sama lagi ke canvas.
test('V-W2 sesudah V-W1: kiriman ulang tidak mengunggah wajah yang sama lagi', async () => {
  const asset = (await project()).assets.find((item) => item.name === 'Rina');
  const clipId = await clipFor([asset]);
  fake.state.mediaNoShortCode = true;
  try {
    const before = uploads();
    for (let round = 0; round < 2; round += 1) {
      const shown = await preview([clipId]);
      await generate([clipId], shown.data.previewId);
    }
    const nodes = Object.keys((await mappingOf(asset.id)).faceNodes || {}).length;
    assert.equal(uploads(), before, `wajah Rina diunggah ${uploads() - before} kali lagi; node wajah tercatat ${nodes}`);
  } finally {
    fake.state.mediaNoShortCode = false;
  }
});

// Submit tetap satu (lulus), tetapi kedua permintaan sempat mengunggah wajah: node wajah kedua yatim di canvas.
test('V-W3 kirim ganda dengan previewId yang sama (klik dua kali): satu unggah wajah dan satu submit', async () => {
  const dodi = await character('Dodi');
  const clipId = await clipFor([dodi]);
  const shown = await preview([clipId]);
  assert.equal(shown.data.items[0].inputs[0].source.kind, 'face_upload');
  const [up, sub] = [uploads(), submits().length];
  const results = await Promise.all([generate([clipId], shown.data.previewId), generate([clipId], shown.data.previewId)]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const statuses = results.map((result) => result.status).sort();
  assert.equal(submits().length - sub, 1, `submit video ${submits().length - sub} kali; status ${statuses.join(', ')}`);
  assert.equal(uploads() - up, 1, `wajah diunggah ${uploads() - up} kali`);
});

test('V-W4 dua klip dengan Karakter yang sama dalam satu kiriman: wajah diunggah sekali, kedua klip memakai node yang sama', async () => {
  const sari = await character('Sari');
  const clips = [await clipFor([sari]), await clipFor([sari])];
  const shown = await preview(clips);
  assert.deepEqual(shown.data.items.map((item) => item.problems), [[], []]);
  const [up, sub] = [uploads(), submits().length];
  const sent = await generate(clips, shown.data.previewId);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(uploads(), up + 1);
  await waitFor(async () => submits().length, (count) => count === sub + 2, 'dua submit');
  const faceNode = Object.values((await mappingOf(sari.id)).faceNodes)[0];
  for (const call of submits().slice(sub)) assert.equal(call.args.inputs[0].source.nodeId, faceNode);
});

test('V-W5 dua Karakter tanpa shortCode, unggah wajah kedua gagal: 502, wajah pertama tersimpan, kirim ulang hanya mengunggah yang gagal', async () => {
  const tari = await character('Tari');
  const umar = await character('Umar');
  const clipId = await clipFor([tari, umar]);
  const shown = await preview([clipId]);
  assert.deepEqual(shown.data.items[0].inputs.slice(0, 2).map((input) => input.source.kind), ['face_upload', 'face_upload']);
  const [up, sub] = [uploads(), submits().length];
  fake.state.createMediaFailAfter = 1;
  const sent = await generate([clipId], shown.data.previewId);
  fake.state.createMediaFailAfter = null;
  assert.equal(sent.status, 502, JSON.stringify(sent.data));
  assert.match(sent.data.error, /^Wajah aset Umar gagal diunggah ke canvas Topview: .*Belum ada klip yang dikirim dan tidak ada kredit terpakai\. 1 wajah lain sudah terunggah dan tersimpan, jadi tidak diunggah ulang\.$/);
  assert.equal(submits().length, sub);
  assert.equal(Object.keys((await mappingOf(tari.id)).faceCodes || {}).length, 1, 'shortCode wajah Tari tersimpan');
  const after = uploads();
  const again = await preview([clipId]);
  assert.equal(again.data.items[0].inputs[0].source.kind, 'canvas_node');
  const retry = await generate([clipId], again.data.previewId);
  assert.equal(retry.status, 200, JSON.stringify(retry.data));
  assert.equal(uploads(), after + 1, 'hanya wajah Umar yang diunggah lagi');
});

test('V-W6 satu token per acuan: tiap input bermention muncul tepat sekali di prompt yang sampai di Topview, wajah di depan frame', async () => {
  const sub = submits().length;
  const tari = (await project()).assets.find((item) => item.name === 'Tari');
  const umar = (await project()).assets.find((item) => item.name === 'Umar');
  const clipId = await clipFor([tari, umar]);
  const shown = await preview([clipId]);
  const sent = await generate([clipId], shown.data.previewId);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const call = await waitFor(() => submits()[sub], Boolean, 'submit');
  const { inputs, prompt } = call.args;
  const codes = inputs.map((input) => input.mention?.shortCode).filter(Boolean);
  for (const code of codes) assert.equal(prompt.split(`<<@${code}>>`).length - 1, 1, `token ${code} di prompt:\n${prompt}`);
  const tokens = [...prompt.matchAll(/<<@([^>]+)>>/g)].map((match) => match[1]);
  assert.deepEqual([...tokens].sort(), [...codes].sort());
  const faceNodes = [tari, umar].map(async (asset) => Object.values((await mappingOf(asset.id)).faceNodes)[0]);
  assert.deepEqual(inputs.slice(0, 2).map((input) => input.source.nodeId), await Promise.all(faceNodes));
  assert.equal(inputs[2].role, 'reference_image');
  assert.match(prompt, /Scene reference <<@[^>]+>>: composition, action and setting only; the faces in it are not identity references\./);
});
