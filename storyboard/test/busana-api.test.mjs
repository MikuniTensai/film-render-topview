// BS1: setelan aset Karakter lewat HTTP (docs/kontrak-busana.md bagian 3). Server sungguhan, Topview tiruan tanpa
// koneksi: tidak ada panggilan Topview atau Codex, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');

let app;
let bus;
let dataDir;
let mv;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

async function upload(route, bytes, { name = 'setelan.png', type = 'image/png' } = {}) {
  const response = await fetch(`${BASE}${route}?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': type }, body: bytes });
  return { status: response.status, data: await response.json() };
}

const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const assetOf = async (id) => (await project()).assets.find((item) => item.id === id);
const files = (sub) => fs.readdirSync(path.join(dataDir, 'projects', mv, sub));
const outfits = (assetId) => inProject(`/assets/${assetId}/outfits`);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-api-'));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-ada';
  app = await import('../server/index.mjs');
  bus = await import('../server/bus.mjs');
  bus.bus.on('event', (event) => events.push(event));
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let afris;
let glam;
test('buat setelan: nama di-trim, deskripsi, id os_, event asset membawa outfits; bukan Karakter 400', async () => {
  afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris' })).data.asset;
  events.length = 0;
  const { status, data } = await api('POST', outfits(afris.id), { name: '  Glam hitam  ', description: 'Jaket kulit hitam, kerudung hitam.' });
  assert.equal(status, 200, JSON.stringify(data));
  [glam] = data.asset.outfits;
  assert.match(glam.id, /^os_[0-9a-f]{12}$/);
  assert.deepEqual(
    { name: glam.name, description: glam.description, images: glam.images, activeImageId: glam.activeImageId, job: glam.job, topview: glam.topview },
    { name: 'Glam hitam', description: 'Jaket kulit hitam, kerudung hitam.', images: [], activeImageId: null, job: null, topview: {} },
  );
  assert.equal(data.asset.mainOutfitId, null, 'setelan tanpa gambar tidak jadi utama');
  assert.deepEqual(events.filter((event) => event.type !== 'log').map((event) => event.type), ['asset']);
  assert.deepEqual(events.find((event) => event.type === 'asset').data.asset.outfits[0].id, glam.id);

  const gaya = (await api('POST', inProject('/assets'), { kind: 'style', name: 'jesika' })).data.asset;
  const refused = await api('POST', outfits(gaya.id), { name: 'X' });
  assert.equal(refused.status, 400);
  assert.equal(refused.data.error, 'Setelan hanya untuk aset Karakter.');
  assert.equal((await upload(`${outfits(gaya.id)}/os_000000000000/images`, PNG)).status, 400);
});

test('batas: nama 1 sampai 60 dan unik tanpa beda huruf besar, deskripsi 600, isian asing, maks 6 setelan', async () => {
  for (const name of ['', '   ', 'x'.repeat(61), 12]) assert.equal((await api('POST', outfits(afris.id), { name })).status, 400, String(name));
  const dup = await api('POST', outfits(afris.id), { name: 'GLAM HITAM' });
  assert.equal(dup.status, 400);
  assert.match(dup.data.error, /sudah punya setelan bernama "GLAM HITAM"/);
  assert.equal((await api('POST', outfits(afris.id), { name: 'A', description: 'x'.repeat(601) })).status, 400);
  assert.equal((await api('POST', outfits(afris.id), { name: 'A', activeImageId: 'x' })).status, 400);
  assert.equal((await api('POST', outfits(afris.id), { name: 'x'.repeat(60) })).status, 200);
  for (let i = 2; i <= 5; i += 1) assert.equal((await api('POST', outfits(afris.id), { name: `Setelan ${i}` })).status, 200);
  const seventh = await api('POST', outfits(afris.id), { name: 'Ketujuh' });
  assert.equal(seventh.status, 400);
  assert.equal(seventh.data.error, 'Maksimal 6 setelan per karakter.');
  // Ganti nama ke nama sendiri boleh; ke nama setelan lain tidak.
  assert.equal((await api('PATCH', `${outfits(afris.id)}/${glam.id}`, { name: 'glam HITAM' })).status, 200);
  assert.equal((await api('PATCH', `${outfits(afris.id)}/${glam.id}`, { name: 'Setelan 2' })).status, 400);
  assert.equal((await api('PATCH', `${outfits(afris.id)}/${glam.id}`, { name: 'Glam hitam', warna: 'x' })).status, 400);
  assert.equal((await api('PATCH', `${outfits(afris.id)}/os_000000000000`, { name: 'Z' })).status, 404);
  for (const outfit of (await assetOf(afris.id)).outfits.slice(1)) assert.equal((await api('DELETE', `${outfits(afris.id)}/${outfit.id}`)).status, 200);
});

test('unggah versi: PNG dan JPEG dari byte awal, nama berkas hanya tampilan, WebP dan teks 415, lebih 20 MB 413', async () => {
  const route = `${outfits(afris.id)}/${glam.id}/images`;
  const first = await upload(route, PNG, { name: '../../x.png' });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const outfit = first.data.asset.outfits[0];
  const [image] = outfit.images;
  assert.match(image.file, /^ai_[0-9a-f]{12}\.png$/);
  assert.equal(image.originalName, 'x.png');
  assert.equal(image.source, 'upload');
  assert.deepEqual([image.model, image.inputs], [null, []]);
  assert.equal(outfit.activeImageId, image.id, 'versi pertama otomatis aktif');
  assert.equal(first.data.asset.mainOutfitId, glam.id, 'setelan pertama yang bergambar otomatis utama');
  assert.ok(files('assets').includes(image.file));
  assert.ok(!fs.existsSync(path.join(dataDir, 'x.png')));
  const served = await fetch(`${BASE}/asset-images/${mv}/${image.file}`);
  assert.equal(served.status, 200);

  const second = await upload(route, JPEG, { name: 'b.jpg', type: 'image/jpeg' });
  assert.equal(second.data.asset.outfits[0].images[1].mime, 'image/jpeg');
  assert.equal(second.data.asset.outfits[0].activeImageId, image.id, 'versi berikutnya tidak otomatis aktif');
  assert.equal((await upload(route, WEBP, { type: 'image/webp' })).status, 415);
  assert.equal((await upload(route, PNG, { type: 'text/plain' })).status, 415);
  assert.equal((await upload(route, Buffer.concat([PNG, Buffer.alloc(20 * 1024 * 1024)]))).status, 413);
  assert.equal((await upload(`${outfits(afris.id)}/os_000000000000/images`, PNG)).status, 404);
});

test('maks 8 versi per setelan; versi aktif bisa diganti; id versi asing 404', async () => {
  const route = `${outfits(afris.id)}/${glam.id}/images`;
  for (let i = 3; i <= 8; i += 1) assert.equal((await upload(route, PNG)).status, 200);
  const ninth = await upload(route, PNG);
  assert.equal(ninth.status, 400);
  assert.match(ninth.data.error, /Maksimal 8 versi per setelan/);
  const outfit = (await assetOf(afris.id)).outfits[0];
  const patched = await api('PATCH', `${outfits(afris.id)}/${glam.id}`, { activeImageId: outfit.images[1].id });
  assert.equal(patched.data.asset.outfits[0].activeImageId, outfit.images[1].id);
  assert.equal((await api('PATCH', `${outfits(afris.id)}/${glam.id}`, { activeImageId: 'ai_000000000000' })).status, 404);
});

test('hapus versi: versi aktif setelan utama ditolak, versi lain ke trash; aktif yang dihapus pindah ke versi terakhir', async () => {
  let outfit = (await assetOf(afris.id)).outfits[0];
  const active = outfit.activeImageId;
  const refused = await api('DELETE', `${outfits(afris.id)}/${glam.id}/images/${active}`);
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /dipakai setelan utama Afris/);
  const victim = outfit.images[0];
  const removed = await api('DELETE', `${outfits(afris.id)}/${glam.id}/images/${victim.id}`);
  assert.equal(removed.status, 200);
  assert.ok(files('trash').includes(victim.file));
  assert.ok(!files('assets').includes(victim.file));
  outfit = removed.data.asset.outfits[0];
  assert.equal(outfit.images.length, 7);
  assert.equal((await api('DELETE', `${outfits(afris.id)}/${glam.id}/images/${victim.id}`)).status, 404);
  // Bukan setelan utama lagi: versi aktif boleh dihapus, aktif pindah ke versi terakhir.
  await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: null });
  outfit = (await api('DELETE', `${outfits(afris.id)}/${glam.id}/images/${active}`)).data.asset.outfits[0];
  assert.equal(outfit.activeImageId, outfit.images.at(-1).id);
  await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: glam.id });
});

let seragam;
test('setelan utama: tanpa gambar 400, dikirim sendiri, followingPanels = panel yang memilih karakter tanpa setelan khusus', async () => {
  seragam = (await api('POST', outfits(afris.id), { name: 'Seragam putih' })).data.asset.outfits[1];
  const noImage = await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: seragam.id });
  assert.equal(noImage.status, 400);
  assert.match(noImage.data.error, /Setelan "Seragam putih" belum punya gambar/);
  assert.equal((await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: seragam.id, name: 'X' })).status, 400);
  assert.equal((await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: 'os_000000000000' })).status, 404);

  const scenes = (await project()).scenes;
  const [first, second] = [scenes[0].panels[0], scenes[1].panels[0]];
  await api('PATCH', inProject(`/panels/${first.id}`), { prompt: `@{${afris.id}} berjalan.` });
  await api('PATCH', inProject(`/panels/${second.id}`), { assetIds: [afris.id] });
  await upload(`${outfits(afris.id)}/${seragam.id}/images`, PNG);
  const { status, data } = await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: seragam.id });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.asset.mainOutfitId, seragam.id);
  assert.deepEqual(data.followingPanels, [
    { sceneId: scenes[0].id, panelId: first.id, sceneTitle: scenes[0].title, panelTitle: first.title },
    { sceneId: scenes[1].id, panelId: second.id, sceneTitle: scenes[1].title, panelTitle: second.title },
  ]);
  const cleared = await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: null });
  assert.equal(cleared.data.asset.mainOutfitId, null);
  await api('PATCH', inProject(`/assets/${afris.id}`), { mainOutfitId: seragam.id });
});

test('dari gambar panel: disalin (bukan dipindah) sebagai versi; gambar panel WebP 415', async () => {
  const data = await project();
  const panel = data.scenes[2].panels[0];
  const imagesDir = path.join(dataDir, 'projects', mv, 'images');
  // Gambar panel ditulis langsung lewat store di proses ini (tanpa generate) supaya tidak ada Topview.
  const store = await import('../server/store.mjs');
  for (const [id, ext] of [['img_bbbbbbbbbbb1', 'png'], ['img_bbbbbbbbbbb2', 'webp']]) {
    fs.writeFileSync(path.join(imagesDir, `${id}.${ext}`), ext === 'png' ? PNG : WEBP);
    store.addPanelImage(panel.id, { id, file: `${id}.${ext}`, createdAt: new Date().toISOString() });
  }
  const route = `${outfits(afris.id)}/${seragam.id}/images/from-panel`;
  const copied = await api('POST', route, { panelId: panel.id, imageId: 'img_bbbbbbbbbbb1' });
  assert.equal(copied.status, 200, JSON.stringify(copied.data));
  const version = copied.data.asset.outfits[1].images.at(-1);
  assert.deepEqual([version.source, version.from], ['panel', { panelId: panel.id, imageId: 'img_bbbbbbbbbbb1' }]);
  assert.ok(fs.existsSync(path.join(imagesDir, 'img_bbbbbbbbbbb1.png')), 'gambar panel tetap di tempatnya');
  const webp = await api('POST', route, { panelId: panel.id, imageId: 'img_bbbbbbbbbbb2' });
  assert.equal(webp.status, 415);
  assert.equal((await api('POST', route, { panelId: panel.id, imageId: 'img_000000000000' })).status, 404);
});

test('hapus setelan utama: semua versinya ke trash, utama pindah ke setelan bergambar berikutnya lalu null', async () => {
  const before = await assetOf(afris.id);
  const doomed = before.outfits.find((item) => item.id === seragam.id);
  const { status, data } = await api('DELETE', `${outfits(afris.id)}/${seragam.id}`);
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual(data, { ok: true, rewrittenPrompts: [] });
  for (const image of doomed.images) assert.ok(files('trash').includes(image.file), image.file);
  let asset = await assetOf(afris.id);
  assert.equal(asset.mainOutfitId, glam.id);
  // Setelan tanpa gambar tidak bisa mewarisi utama.
  await api('POST', outfits(afris.id), { name: 'Kosong' });
  await api('DELETE', `${outfits(afris.id)}/${glam.id}`);
  asset = await assetOf(afris.id);
  assert.deepEqual(asset.outfits.map((item) => item.name), ['Kosong']);
  assert.equal(asset.mainOutfitId, null);
});

test('hapus aset Karakter: berkas versi setelan ikut ke trash', async () => {
  const kay = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Kay' })).data.asset;
  const outfit = (await api('POST', outfits(kay.id), { name: 'Glam' })).data.asset.outfits[0];
  const image = (await upload(`${outfits(kay.id)}/${outfit.id}/images`, PNG)).data.asset.outfits[0].images[0];
  assert.equal((await api('DELETE', inProject(`/assets/${kay.id}`))).status, 200);
  assert.ok(files('trash').includes(image.file));
});
