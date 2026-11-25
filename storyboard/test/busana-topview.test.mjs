// BS4: setelan dipasang ke canvas Topview sebagai kartu Karakter sendiri (docs/kontrak-busana.md bagian 5), lalu
// generate panel Topview memakai kartu setelan. Server sungguhan, MCP Topview tiruan: tanpa kredit, tanpa Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const realFetch = globalThis.fetch;

let fake;
let app;
let dataDir;
let mv;
let canvasId;
let afris;
let glam;
let putih;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const upload = async (route) => (await realFetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG })).json();
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const assetOf = async (id) => (await project()).assets.find((item) => item.id === id);
const calls = (name) => fake.callsTo(name);
const toolNames = () => fake.state.calls.map((call) => call.name);
const mountOutfit = (outfit) => api('POST', inProject(`/assets/${afris.id}/outfits/${outfit.id}/topview`));
const cardNode = (nodeId) => fake.state.nodes.find((node) => node.id === nodeId);

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-topview-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  Object.assign(process.env, { STORYBOARD_DATA_DIR: dataDir, STORYBOARD_PORT: String(PORT), STORYBOARD_MCP_URL: fake.url, STORYBOARD_POLL_MS: '30' });
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  canvasId = (await api('POST', inProject('/canvases'), { name: 'GTG' })).data.canvasId;
  await api('PATCH', inProject('/settings'), { model: 'seedream-5.5', resolution: '1K' });
  afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris', description: 'Perempuan berkerudung.' })).data.asset;
  await upload(inProject(`/assets/${afris.id}/images`));
  afris = (await upload(inProject(`/assets/${afris.id}/faces`))).asset;
  glam = (await api('POST', inProject(`/assets/${afris.id}/outfits`), { name: 'Glam hitam', description: 'Jaket kulit hitam.' })).data.asset.outfits[0];
  glam = (await upload(inProject(`/assets/${afris.id}/outfits/${glam.id}/images`))).asset.outfits[0];
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let firstCard;
test('pasang setelan: satu kartu Karakter "Afris · Glam hitam" dengan gambar setelan di slot, detail wajah aset ikut', async () => {
  const cards = calls('create_topview_canvas_asset_node').length;
  const { status, data } = await mountOutfit(glam);
  assert.equal(status, 200, JSON.stringify(data));
  const created = calls('create_topview_canvas_asset_node').slice(cards);
  assert.equal(created.length, 1, 'kartu aset Afris sendiri tidak dibuat oleh pasang setelan');
  assert.deepEqual(
    { kind: created[0].args.assetKind, title: created[0].args.title, mention: created[0].args.mentionName, description: created[0].args.description },
    { kind: 'character', title: 'Afris · Glam hitam', mention: 'Afris_Glam_hitam', description: 'Perempuan berkerudung.\n\nJaket kulit hitam.' },
  );
  firstCard = data.asset.outfits[0].topview[canvasId];
  assert.deepEqual([firstCard.consistencyStatus, firstCard.primaryImageId, firstCard.error], ['projected', glam.activeImageId, null]);
  assert.match(firstCard.shortCode, /^chr_\d+$/);
  const card = cardNode(firstCard.nodeId);
  assert.deepEqual(card.primaryReferenceIds, [firstCard.mediaNodeId]);
  assert.equal(cardNode(firstCard.mediaNodeId).parentId, firstCard.nodeId);
  const faceNodes = data.asset.topview[canvasId].faceNodes;
  assert.deepEqual(Object.keys(faceNodes), [afris.faceImages[0].id], 'detail wajah aset dikirim sekali');
});

test('pasang kedua: tidak ada kartu baru, tidak ada unggah ulang', async () => {
  const [cards, uploads] = [calls('create_topview_canvas_asset_node').length, calls('prepare_topview_canvas_media_upload').length];
  const { data } = await mountOutfit(glam);
  assert.equal(calls('create_topview_canvas_asset_node').length, cards);
  assert.equal(calls('prepare_topview_canvas_media_upload').length, uploads);
  assert.equal(data.asset.outfits[0].topview[canvasId].nodeId, firstCard.nodeId);
});

test('ganti versi aktif lalu pasang ulang: gambar baru dikirim ke kartu yang sama', async () => {
  const outfit = (await upload(inProject(`/assets/${afris.id}/outfits/${glam.id}/images`))).asset.outfits[0];
  const next = outfit.images[1];
  await api('PATCH', inProject(`/assets/${afris.id}/outfits/${glam.id}`), { activeImageId: next.id });
  const [cards, updates] = [calls('create_topview_canvas_asset_node').length, calls('update_topview_canvas_asset_node').length];
  const { data } = await mountOutfit(glam);
  const mapping = data.asset.outfits[0].topview[canvasId];
  assert.equal(calls('create_topview_canvas_asset_node').length, cards);
  const update = calls('update_topview_canvas_asset_node').slice(updates).at(-1);
  assert.equal(update.args.nodeId, firstCard.nodeId);
  assert.deepEqual(update.args.patch.primaryReferenceIds, [mapping.mediaNodeId]);
  assert.notEqual(mapping.mediaNodeId, firstCard.mediaNodeId);
  assert.equal(mapping.primaryImageId, next.id);
});

test('ganti nama setelan: kartu ditandai textStale, judul diperbarui saat dipasang lagi', async () => {
  const renamed = await api('PATCH', inProject(`/assets/${afris.id}/outfits/${glam.id}`), { name: 'Glam malam' });
  assert.equal(renamed.data.asset.outfits[0].topview[canvasId].textStale, true);
  const updates = calls('update_topview_canvas_asset_node').length;
  const { data } = await mountOutfit(glam);
  const patch = calls('update_topview_canvas_asset_node').slice(updates)[0].args.patch;
  assert.deepEqual(patch, { title: 'Afris · Glam malam', description: 'Perempuan berkerudung.\n\nJaket kulit hitam.', mentionName: 'Afris_Glam_malam' });
  assert.equal(data.asset.outfits[0].topview[canvasId].textStale, false);
});

test('pasang aset (perluasan): kartu aset dan semua setelan bergambar; setelan tanpa gambar dilewati dan ditolak bila dipasang sendiri', async () => {
  putih = (await api('POST', inProject(`/assets/${afris.id}/outfits`), { name: 'Seragam putih' })).data.asset.outfits[1];
  const noImage = await mountOutfit(putih);
  assert.equal(noImage.status, 400);
  assert.match(noImage.data.error, /belum punya gambar/);
  putih = (await upload(inProject(`/assets/${afris.id}/outfits/${putih.id}/images`))).asset.outfits[1];
  const kosong = (await api('POST', inProject(`/assets/${afris.id}/outfits`), { name: 'Kosong' })).data.asset.outfits[2];
  const cards = calls('create_topview_canvas_asset_node').length;
  const { status, data } = await api('POST', inProject(`/assets/${afris.id}/topview`));
  assert.equal(status, 200, JSON.stringify(data));
  const titles = calls('create_topview_canvas_asset_node').slice(cards).map((call) => call.args.title);
  assert.deepEqual(titles, ['Afris', 'Afris · Seragam putih']);
  const asset = await assetOf(afris.id);
  assert.ok(asset.outfits.find((item) => item.id === putih.id).topview[canvasId].nodeId);
  assert.deepEqual(asset.outfits.find((item) => item.id === kosong.id).topview, {});
});

test('generate Topview dengan kartu setelan: input dan token menunjuk kartu setelan, gambar mencatat outfitIds', async () => {
  const panel = (await project()).scenes[1].panels[0];
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `@{${afris.id}/${putih.id}} berdiri di koridor.` });
  const preview = (await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] })).data.items[0];
  assert.deepEqual(preview.problems, []);
  const outfitCard = (await assetOf(afris.id)).outfits.find((item) => item.id === putih.id).topview[canvasId];
  assert.equal(preview.references[0].shortCode, outfitCard.shortCode);
  assert.equal(preview.inputs.length, 2);
  const sent = await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const deadline = Date.now() + 15_000;
  let done;
  while (Date.now() < deadline) {
    done = (await project()).scenes[1].panels[0];
    if (!done.job && done.images.length) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  const { args } = calls('submit_topview_canvas_generation_task').at(-1);
  assert.deepEqual(args.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: outfitCard.nodeId, selection: 'primary' }, mention: { shortCode: outfitCard.shortCode } });
  assert.match(args.prompt, new RegExp(`^<<@${outfitCard.shortCode}>> berdiri di koridor\\.`));
  assert.match(args.prompt, /Identity and wardrobe reference Afris: Perempuan berkerudung\. Wardrobe "Seragam putih"\./);
  assert.deepEqual(done.images.at(-1).outfitIds, { [afris.id]: putih.id });
});

test('tidak ada panggilan hapus node di semua jalur di atas; uploadUrl tidak tersimpan di project.json maupun log.jsonl', async () => {
  assert.deepEqual(toolNames().filter((name) => /delete|remove/i.test(name)), []);
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const file of [path.join(dataDir, 'projects', mv, 'project.json'), path.join(dataDir, 'log.jsonl')]) {
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /uploadUrl|unggah\.test/, file);
  }
});

test('hapus setelan yang terpasang: kartu tetap di canvas', async () => {
  const mapping = (await assetOf(afris.id)).outfits.find((item) => item.id === putih.id).topview[canvasId];
  assert.equal((await api('DELETE', inProject(`/assets/${afris.id}/outfits/${putih.id}?confirm=1`))).status, 200);
  assert.ok(cardNode(mapping.nodeId), 'kartu setelan tetap ada');
  assert.deepEqual(toolNames().filter((name) => /delete|remove/i.test(name)), []);
});
