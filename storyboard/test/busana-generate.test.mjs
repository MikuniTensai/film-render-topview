// BS3: acuan generate panel dengan setelan (docs/kontrak-busana.md bagian 4), tabel 5.2 RENCANA-BUSANA sebagai kasus.
// Server sungguhan, Topview tiruan (hanya pratinjau; tidak ada submit Topview di berkas ini), Codex tiruan.
// Kartu setelan di canvas ditulis langsung lewat store (pemasangan asli diuji di busana-topview.test.mjs).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import * as client from '../public/js/aset.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MEMBERS = ['Afris', 'Vinka', 'lila', 'Fara', 'Kay'];

let fake;
let app;
let store;
let dataDir;
let codexLog;
let mv;
let canvasId;
let panelId;
const member = {}; // nama -> { asset, outfit }
let putih;
let koridor;
let kotak;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const upload = async (route) => (await fetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG })).json();
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const at = (name) => `@{${member[name].asset.id}}`;
const atOutfit = (name, outfit) => `@{${member[name].asset.id}/${outfit.id}}`;
const codexCalls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

async function setPanel(model, prompt) {
  const { status, data } = await api('PATCH', inProject(`/panels/${panelId}`), { model, prompt, assetIds: [] });
  assert.equal(status, 200, JSON.stringify(data));
}
async function preview(model, prompt) {
  await setPanel(model, prompt);
  const { status, data } = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.equal(status, 200, JSON.stringify(data));
  await sameAsClient(data.items[0]);
  return data.items[0];
}

/** BS8: hitungan acuan dan prompt akhir di panel (public/js/aset.js) sama dengan rencana server untuk tiap skenario. */
async function sameAsClient(item) {
  const p = await project();
  const scene = p.scenes[0];
  const panel = scene.panels.find((candidate) => candidate.id === panelId);
  let mentions;
  let faces;
  if (item.engine === 'codex') {
    let key;
    ({ mentions, faces, key } = client.codexMentions(p, panel));
    assert.equal(client.finalPrompt(p, scene, panel, mentions, faces, key).prompt, item.composedPrompt, 'prompt Codex klien = server');
  } else {
    const model = { tasks: { image_edit: { roles: [{ role: 'reference_image', max: item.referenceMax }] } } };
    mentions = client.panelMentions(p, panel, model);
    faces = client.sentFaces(p, mentions, item.referenceMax, panel.prompt);
    assert.deepEqual([...mentions.values()], item.references.map((ref) => ref.shortCode), 'acuan Topview klien = server');
    assert.equal(client.finalPrompt(p, scene, panel, mentions, faces).prompt, item.prompt, 'prompt Topview klien = server');
  }
  assert.deepEqual([...mentions.keys()], item.references.map((ref) => ref.assetId));
  assert.deepEqual(item.references.map((ref) => faces.get(ref.assetId)), item.references.map((ref) => ref.faceNodeIds.length), 'detail wajah klien = server');
}
const sentFaces = (item) => item.references.reduce((sum, ref) => sum + ref.faceNodeIds.length, 0);

/** Kartu setelan dan detail wajah dianggap sudah dipasang di canvas tiruan (pemetaan saja). */
function mount(assetId, outfitId, index) {
  const { asset, outfit } = store.findOutfit(mv, assetId, outfitId);
  store.setOutfitTopview(mv, assetId, outfitId, canvasId, { nodeId: `node_setelan_${index}`, shortCode: `chr_s${index}`, consistencyStatus: 'projected', primaryImageId: outfit.activeImageId });
  store.setAssetTopview(mv, assetId, canvasId, { faceNodes: Object.fromEntries(asset.faceImages.map((face, n) => [face.id, `node_wajah_${index}_${n}`])) });
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-generate-'));
  codexLog = path.join(dataDir, 'codex.jsonl');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    STORYBOARD_MCP_URL: fake.url,
    STORYBOARD_CODEX_BIN: path.join(HERE, 'fake-codex.mjs'),
    CODEX_HOME: dataDir,
    FAKE_CODEX_LOG: codexLog,
    FAKE_CODEX_MODE: 'success',
  });
  app = await import('../server/index.mjs');
  store = await import('../server/store.mjs');
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  canvasId = (await api('POST', inProject('/canvases'), { name: 'GTG' })).data.canvasId;
  await api('PATCH', inProject('/settings'), { model: 'seedream-5.5', resolution: '1K' });
  for (const [index, name] of MEMBERS.entries()) {
    const asset = (await api('POST', inProject('/assets'), { kind: 'character', name, description: `${name}, member ${index + 1}.` })).data.asset;
    await upload(inProject(`/assets/${asset.id}/images`));
    await upload(inProject(`/assets/${asset.id}/faces`));
    const outfit = (await api('POST', inProject(`/assets/${asset.id}/outfits`), { name: 'Glam hitam', description: 'Black leather jacket, black hijab.' })).data.asset.outfits[0];
    member[name] = { asset, outfit };
  }
  koridor = (await api('POST', inProject('/assets'), { kind: 'environment', name: 'Koridor' })).data.asset;
  kotak = (await api('POST', inProject('/assets'), { kind: 'prop', name: 'Kotak' })).data.asset;
  for (const asset of [koridor, kotak]) await upload(inProject(`/assets/${asset.id}/images`));
  panelId = (await project()).scenes[0].panels[0].id;
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('tanpa setelan: rencana v7 (Codex 5 gambar utama, 5 detail wajah tidak ikut), references tanpa isian setelan', async () => {
  const item = await preview('codex', `${MEMBERS.map(at).join(' ')} berjalan.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs.length, 5);
  assert.equal(item.droppedFaces, 5);
  assert.ok(item.references.every((ref) => !('outfitId' in ref)));
  assert.doesNotMatch(item.composedPrompt, /Wardrobe|wardrobe/);
});

test('setelan utama otomatis dari unggahan pertama; Codex 5 member bersetelan: 5 gambar setelan, detail wajah tidak ikut, jalan dengan catatan', async () => {
  for (const name of MEMBERS) {
    const { asset, outfit } = member[name];
    const updated = await upload(inProject(`/assets/${asset.id}/outfits/${outfit.id}/images`));
    member[name].outfit = updated.asset.outfits[0];
    assert.equal(updated.asset.mainOutfitId, outfit.id);
  }
  const item = await preview('codex', `${MEMBERS.map(at).join(' ')} berjalan.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs.length, 5);
  assert.equal(item.droppedFaces, 5);
  // Sejak 27 Nov 2026 detail wajah yang tidak ikut dihitung dialog dari droppedFaces, bukan dicatat di notes.
  assert.deepEqual(item.notes, []);
  assert.deepEqual(item.inputs.map((input) => input.file), MEMBERS.map((name) => member[name].outfit.images[0].file), 'gambar setelan menggantikan gambar utama');
  assert.equal(item.inputs[0].text, '<<@image1>> is Afris: main character reference, wardrobe "Glam hitam".');
  assert.deepEqual(item.references.map((ref) => [ref.outfitName, ref.outfitSource]), MEMBERS.map(() => ['Glam hitam', 'main']));
  assert.match(item.composedPrompt, /Identity and wardrobe reference Afris: Afris, member 1\. Wardrobe "Glam hitam": Black leather jacket, black hijab\./);
});

test('Codex 5 member bersetelan + @Koridor bergambar: 6 acuan, ditahan dengan pesan menyebut setelan', async () => {
  const item = await preview('codex', `${MEMBERS.map(at).join(' ')} di @{${koridor.id}}.`);
  assert.equal(item.problems.length, 1);
  assert.match(item.problems[0], /^Panel ini punya 6 aset bergambar \(5 di antaranya setelan\), Codex \(image_gen\) menerima paling banyak 5/);
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 400);
  assert.equal(codexCalls().length, 0);
});

test('Codex 3 member bersetelan: 3 setelan + 2 detail wajah (dua yang di-@ pertama), 1 tidak ikut', async () => {
  const item = await preview('codex', `${['lila', 'Afris', 'Kay'].map(at).join(' ')} menari.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs.length, 5);
  assert.equal(item.droppedFaces, 1);
  assert.deepEqual(item.references.map((ref) => [ref.name, ref.faceNodeIds.length]), [['lila', 1], ['Afris', 1], ['Kay', 0]]);
});

test('Codex 2 member bersetelan: 4 gambar, tanpa catatan', async () => {
  const item = await preview('codex', `${at('Vinka')} dan ${at('Fara')}.`);
  assert.deepEqual([item.inputs.length, item.droppedFaces, item.notes, item.problems], [4, 0, [], []]);
});

test('Codex close-up @Afris · Seragam putih: setelan dari token, 1 setelan + 1 detail wajah', async () => {
  const { asset } = member.Afris;
  putih = (await api('POST', inProject(`/assets/${asset.id}/outfits`), { name: 'Seragam putih' })).data.asset.outfits[1];
  putih = (await upload(inProject(`/assets/${asset.id}/outfits/${putih.id}/images`))).asset.outfits[1];
  const item = await preview('codex', `Close-up ${atOutfit('Afris', putih)} tersenyum.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs.length, 2);
  assert.equal(item.inputs[0].file, putih.images[0].file);
  assert.deepEqual([item.references[0].outfitName, item.references[0].outfitSource], ['Seragam putih', 'token']);
  assert.ok(
    item.composedPrompt.startsWith(
      [
        'Reference images, in attachment order:',
        '1. <<@image1>> is Afris: main character reference, wardrobe "Seragam putih".',
        '2. <<@image2>> is a face close-up of Afris, the same person as <<@image1>>.',
        "Wherever this prompt names a referenced person or object, draw exactly the one in its reference images. A face close-up decides that person's face.",
        '',
        'Close-up <<@image1>> tersenyum.',
      ].join('\n'),
    ),
    item.composedPrompt,
  );
});

test('Seedream 5.5 (batas 10): 5 member bersetelan = 5 kartu setelan + 5 detail wajah, tanpa catatan', async () => {
  for (const [index, name] of MEMBERS.entries()) mount(member[name].asset.id, member[name].outfit.id, index + 1);
  const item = await preview('seedream-5.5', `${MEMBERS.map(at).join(' ')} berjalan.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.referenceMax, 10);
  assert.equal(item.inputs.length, 10);
  assert.equal(item.droppedFaces, 0);
  assert.deepEqual(item.references.map((ref) => ref.shortCode), ['chr_s1', 'chr_s2', 'chr_s3', 'chr_s4', 'chr_s5']);
  assert.deepEqual(item.inputs[1], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_wajah_1_0' } });
  assert.match(item.prompt, /^<<@chr_s1>> <<@chr_s2>> <<@chr_s3>> <<@chr_s4>> <<@chr_s5>> berjalan\./);
});

test('Seedream 5.5: 5 member bersetelan + @Koridor = 6 kartu + 4 detail wajah, member yang di-@ terakhir tidak membawa wajah', async () => {
  store.setAssetTopview(mv, koridor.id, canvasId, { nodeId: 'node_koridor', shortCode: 'env_1', consistencyStatus: 'projected', primaryImageId: (await project()).assets.find((item) => item.id === koridor.id).activeImageId });
  const item = await preview('seedream-5.5', `${MEMBERS.map(at).join(' ')} di @{${koridor.id}}.`);
  assert.deepEqual(item.problems, []);
  assert.equal(item.inputs.length, 10);
  assert.equal(item.droppedFaces, 1);
  assert.deepEqual(item.references.find((ref) => ref.name === 'Kay').faceNodeIds, []);
});

test('Seedream 5.5: dua member dengan 4 detail wajah = 5 kartu + 5 wajah putaran pertama, 6 tidak ikut', async () => {
  for (const name of ['Afris', 'Vinka']) {
    const { asset } = member[name];
    for (let i = 0; i < 3; i += 1) await upload(inProject(`/assets/${asset.id}/faces`));
  }
  for (const [index, name] of MEMBERS.entries()) mount(member[name].asset.id, member[name].outfit.id, index + 1);
  const item = await preview('seedream-5.5', `${MEMBERS.map(at).join(' ')} berjalan.`);
  assert.deepEqual(item.problems, []);
  assert.deepEqual([item.inputs.length, item.droppedFaces], [10, 6]);
});

test('Seedream 5.5: 3 member bersetelan (1 wajah masing-masing) + Lokasi + Prop = 5 kartu + 3 wajah', async () => {
  store.setAssetTopview(mv, kotak.id, canvasId, { nodeId: 'node_kotak', shortCode: 'obj_1', consistencyStatus: 'projected', primaryImageId: (await project()).assets.find((item) => item.id === kotak.id).activeImageId });
  const item = await preview('seedream-5.5', `${['lila', 'Fara', 'Kay'].map(at).join(' ')} membuka @{${kotak.id}} di @{${koridor.id}}.`);
  assert.deepEqual(item.problems, []);
  assert.deepEqual([item.references.length, sentFaces(item), item.inputs.length, item.droppedFaces], [5, 3, 8, 0]);
});

test('status setelan di canvas menahan Topview tapi tidak Codex; setelan tanpa gambar menahan keduanya', async () => {
  const { asset } = member.Afris;
  const prompt = `Close-up ${atOutfit('Afris', putih)}.`;
  let item = await preview('seedream-5.5', prompt);
  assert.equal(item.referenceIssues[0].code, 'outfit-not-mounted');
  assert.equal(item.problems[0], 'Setelan "Seragam putih" milik Afris belum dipasang ke canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.');
  store.setOutfitTopview(mv, asset.id, putih.id, canvasId, { nodeId: 'node_putih', consistencyStatus: 'processing' });
  assert.equal((await preview('seedream-5.5', prompt)).referenceIssues[0].code, 'outfit-pending');
  store.setOutfitTopview(mv, asset.id, putih.id, canvasId, { shortCode: 'chr_p', consistencyStatus: 'projected', primaryImageId: 'ai_lama0000000' });
  assert.equal((await preview('seedream-5.5', prompt)).referenceIssues[0].code, 'outfit-no-primary');
  item = await preview('codex', prompt);
  assert.deepEqual(item.problems, [], 'Codex memakai berkas lokal, tidak terkena status canvas');

  // Semua versi Seragam putih dihapus sesudah tokennya ditulis: generate ditahan di Topview dan Codex.
  await api('DELETE', inProject(`/assets/${asset.id}/outfits/${putih.id}/images/${putih.images[0].id}`));
  item = await preview('codex', `${prompt} `);
  assert.match(item.problems[0], /^Setelan "Seragam putih" milik Afris belum punya gambar/);
  item = await preview('seedream-5.5', `${prompt} `);
  assert.equal(item.referenceIssues[0].code, 'outfit-no-image');
  const textOnly = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], withoutReferences: [panelId] })).data.items[0];
  assert.deepEqual(textOnly.problems, []);
  assert.match(textOnly.prompt, /Afris, member 1\. Wardrobe "Seragam putih"\./, 'kirim tanpa acuan tetap membawa busana lewat teks');
});

test('prompt akhir lewat 4000 karena deskripsi setelan: pesan menyebut sumbangan aset dan setelan terpisah', async () => {
  const { asset, outfit } = member.lila;
  await api('PATCH', inProject(`/assets/${asset.id}/outfits/${outfit.id}`), { description: 'x'.repeat(600) });
  await api('PATCH', inProject('/settings'), { stylePrompt: 'y'.repeat(2000) });
  const item = await preview('seedream-5.5', `${at('lila')} ${'z'.repeat(1400)}`);
  const problem = item.problems.find((text) => text.startsWith('Prompt akhir'));
  assert.match(problem, /Deskripsi aset menyumbang \d+ karakter, deskripsi setelan \d+\./);
  await api('PATCH', inProject('/settings'), { stylePrompt: '' });
  await api('PATCH', inProject(`/assets/${asset.id}/outfits/${outfit.id}`), { description: 'Black leather jacket, black hijab.' });
});

test('gambar Codex mencatat outfitIds; ganti setelan utama sesudahnya tidak mengubah rekaman', async () => {
  const { asset, outfit } = member.Fara;
  await setPanel('codex', `${at('Fara')} dan ${at('Kay')} menari.`);
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const deadline = Date.now() + 15_000;
  let panel;
  while (Date.now() < deadline) {
    panel = (await project()).scenes[0].panels[0];
    if (!panel.job && panel.images.length) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  const image = panel.images.at(-1);
  assert.deepEqual(image.outfitIds, { [asset.id]: outfit.id, [member.Kay.asset.id]: member.Kay.outfit.id });
  assert.deepEqual(codexCalls().at(-1).images.slice(0, 1).map((file) => path.basename(file)), [outfit.images[0].file]);
  await api('PATCH', inProject(`/assets/${asset.id}`), { mainOutfitId: null });
  assert.deepEqual((await project()).scenes[0].panels[0].images.at(-1).outfitIds, image.outfitIds);
});
