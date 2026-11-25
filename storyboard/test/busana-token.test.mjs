// BS2: token sub-setelan `@{as_…/os_…}` (docs/kontrak-busana.md bagian 2), di server (plan.mjs, store.mjs) dan klien
// (public/js/mention.js). Server sungguhan tanpa Topview dan tanpa Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './free-port.mjs';
import * as client from '../public/js/mention.js';

// Env diisi sebelum modul server dimuat: config.mjs membaca port dan folder data saat dimuat.
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-token-'));
process.env.STORYBOARD_DATA_DIR = dataDir;
process.env.STORYBOARD_PORT = String(PORT);
process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-ada';
const server = await import('../server/plan.mjs');
const A = 'as_aaaaaaaaaaa1';
const B = 'as_bbbbbbbbbbb2';
const GLAM = 'os_111111111111';
const PUTIH = 'os_222222222222';

test('regex server dan klien sama persis; parseMentions tetap id aset, token lama dan baru', () => {
  assert.equal(String(server.MENTION_PATTERN), String(client.MENTION_PATTERN));
  const text = `@{${A}/${GLAM}} lalu @{${B}} dan @{${A}} lagi. @{${A}/os_xyz} @{as_123/${GLAM}}`;
  assert.deepEqual(server.parseMentions(text), [A, B]);
  assert.deepEqual(client.parseMentions(text), [A, B]);
  assert.deepEqual(server.outfitMentions(text), [{ assetId: A, outfitId: GLAM }]);
  assert.equal(server.outfitToken(A, GLAM), `@{${A}/${GLAM}}`);
  assert.equal(`@{${A}/${GLAM}}`.length, 34, 'panjang token setelan sesuai kontrak');
});

test('renderMentions: token setelan diperlakukan seperti sebutan aset (satu kode per acuan, sisanya nama)', () => {
  const project = { assets: [{ id: A, kind: 'character', name: 'Afris' }, { id: B, kind: 'character', name: 'Kay' }] };
  const text = `@{${A}/${GLAM}} memimpin @{${B}}. @{${A}} tersenyum.`;
  assert.equal(server.renderMentions(project, text, new Map([[A, 'chr_9'], [B, 'chr_2']])), '<<@chr_9>> memimpin <<@chr_2>>. Afris tersenyum.');
  assert.equal(server.renderMentions(project, text, null), 'Afris memimpin Kay. Afris tersenyum.');
});

test('klien toDisplay/toStored: token lama dan token setelan bolak-balik utuh, label memakai nama setelan', () => {
  const assets = [
    { id: A, name: 'Afris', outfits: [{ id: GLAM, name: 'Glam hitam' }] },
    { id: B, name: 'Kay', outfits: [] },
  ];
  const stored = `Awal @{${A}/${GLAM}} dan @{${B}}, lalu @{${A}}. @{${A}/${PUTIH}}`;
  const shown = client.toDisplay(stored, assets);
  assert.equal(shown.text, 'Awal @Afris · Glam hitam dan @Kay, lalu @Afris. @Afris');
  assert.deepEqual(shown.mentions.map(({ id, outfitId }) => [id, outfitId]), [[A, GLAM], [B, undefined], [A, undefined], [A, PUTIH]]);
  assert.equal(client.toStored(shown.text, shown.mentions), stored, 'setelan yang tidak dikenal klien tetap tersimpan sebagai token setelan');
  // Token v7 saja: hasil sama dengan sebelum v8.
  const old = `@{${B}} menari.`;
  assert.deepEqual(client.toDisplay(old, assets), { text: '@Kay menari.', mentions: [{ start: 0, end: 4, id: B }] });
  assert.equal(client.toStored('@Kay menari.', [{ start: 0, end: 4, id: B }]), old);
  assert.equal(client.unmention(stored, A, 'Afris'), `Awal Afris dan @{${B}}, lalu Afris. Afris`);
  assert.equal(client.unmention(`@{${A}}`, A, '$& $1'), '$& $1', 'nama aset tidak dibaca sebagai pola ganti');
});

// ---------- Lewat HTTP ----------

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let app;
let mv;
let afris;
let kay;
let glam;
let putih;
let kosong;
let panelId;
let otherPanelId;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const project = async () => (await api('GET', inProject())).data;
const panelOf = async (id) => (await project()).scenes.flatMap((scene) => scene.panels).find((panel) => panel.id === id);
const patchPrompt = (id, prompt) => api('PATCH', inProject(`/panels/${id}`), { prompt });

async function outfit(asset, name, withImage = true) {
  const created = (await api('POST', inProject(`/assets/${asset.id}/outfits`), { name })).data.asset.outfits.at(-1);
  if (withImage) {
    await fetch(`${BASE}${inProject(`/assets/${asset.id}/outfits/${created.id}/images`)}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  }
  return created;
}

before(async () => {
  app = await import('../server/index.mjs');
  (await import('../server/bus.mjs')).bus.on('event', (event) => events.push(event));
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris' })).data.asset;
  kay = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Kay' })).data.asset;
  glam = await outfit(afris, 'Glam hitam');
  putih = await outfit(afris, 'Seragam putih');
  kosong = await outfit(afris, 'Belum digambar', false);
  const scenes = (await project()).scenes;
  panelId = scenes[0].panels[0].id;
  otherPanelId = scenes[1].panels[0].id;
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('PATCH panel: token setelan menambah aset ke assetIds; sama dua kali dan campuran dengan @Afris boleh', async () => {
  const prompt = `@{${afris.id}/${glam.id}} memimpin, @{${afris.id}} tersenyum, @{${afris.id}/${glam.id}} lagi.`;
  const { status, data } = await patchPrompt(panelId, prompt);
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual(data.panel.assetIds, [afris.id]);
  assert.equal(data.panel.prompt, prompt);
});

test('PATCH panel: setelan asing, setelan aset lain, dua setelan satu karakter, setelan baru tanpa gambar: 400 tanpa mengubah panel', async () => {
  const before = await panelOf(panelId);
  const cases = [
    [`@{${afris.id}/os_000000000000}`, 'Prompt menyebut setelan yang tidak ada di aset Afris.'],
    [`@{${kay.id}/${glam.id}}`, 'Prompt menyebut setelan yang tidak ada di aset Kay.'],
    [`@{${afris.id}/${glam.id}} dan @{${afris.id}/${putih.id}}`, 'Afris disebut dengan dua setelan di panel ini. Pilih satu.'],
    [`@{${afris.id}/${kosong.id}}`, 'Setelan "Belum digambar" milik Afris belum punya gambar. Buat atau unggah gambarnya dulu.'],
  ];
  for (const [prompt, error] of cases) {
    const { status, data } = await patchPrompt(panelId, prompt);
    assert.equal(status, 400, prompt);
    assert.equal(data.error, error);
  }
  assert.deepEqual(await panelOf(panelId), before);
});

test('token setelan yang versinya dihapus kemudian tidak menahan simpan ketikan lain', async () => {
  const sekali = await outfit(kay, 'Sekali');
  await patchPrompt(otherPanelId, `@{${kay.id}/${sekali.id}} berdiri.`);
  const version = (await project()).assets.find((asset) => asset.id === kay.id).outfits[0].activeImageId;
  await api('PATCH', inProject(`/assets/${kay.id}`), { mainOutfitId: null });
  assert.equal((await api('DELETE', inProject(`/assets/${kay.id}/outfits/${sekali.id}/images/${version}`))).status, 200);
  const edited = await patchPrompt(otherPanelId, `@{${kay.id}/${sekali.id}} berdiri tegak.`);
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
});

test('hapus setelan yang disebut: 409 dengan daftar panel, lalu dengan konfirmasi token jadi @Afris dan event membawa rewrittenPrompts', async () => {
  const refused = await api('DELETE', inProject(`/assets/${afris.id}/outfits/${glam.id}`));
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'outfit-in-use');
  assert.deepEqual(refused.data.panels.map((item) => item.panelId), [panelId]);
  assert.ok((await project()).assets.find((asset) => asset.id === afris.id).outfits.some((item) => item.id === glam.id));

  events.length = 0;
  const { status, data } = await api('DELETE', inProject(`/assets/${afris.id}/outfits/${glam.id}?confirm=1`));
  assert.equal(status, 200);
  const expected = `@{${afris.id}} memimpin, @{${afris.id}} tersenyum, @{${afris.id}} lagi.`;
  assert.deepEqual(data, { ok: true, rewrittenPrompts: [{ panelId, prompt: expected }] });
  const panel = await panelOf(panelId);
  assert.equal(panel.prompt, expected);
  assert.deepEqual(panel.assetIds, [afris.id], 'karakter tetap disebut');
  const event = events.find((item) => item.type === 'asset');
  assert.deepEqual(event.data.rewrittenPrompts, [{ panelId, prompt: expected }]);
  assert.ok(!event.data.asset.outfits.some((item) => item.id === glam.id));
});

test('hapus aset Karakter: token dengan dan tanpa setelan menjadi nama aset', async () => {
  await patchPrompt(panelId, `@{${afris.id}/${putih.id}} dan @{${kay.id}} lalu @{${afris.id}} melambai.`);
  const { status } = await api('DELETE', inProject(`/assets/${afris.id}?confirm=1`));
  assert.equal(status, 200);
  const panel = await panelOf(panelId);
  assert.equal(panel.prompt, `Afris dan @{${kay.id}} lalu Afris melambai.`);
  assert.deepEqual(panel.assetIds, [kay.id]);
  const event = events.filter((item) => item.type === 'asset').at(-1);
  assert.deepEqual(event.data.rewrittenPrompts.find((item) => item.panelId === panelId), { panelId, prompt: panel.prompt });
});
