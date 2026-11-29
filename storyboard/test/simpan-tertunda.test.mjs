// Simpan tertunda (public/js/store.js): ketikan yang belum lewat jeda 500 ms dikirim saat halaman ditinggalkan
// (sendSavesNow, dipasang ke pagehide di main.js) atau sebelum jendela NiteMovie ditutup (saveBeforeClose).
// Modul klien dimuat langsung di Node dengan fetch dan XMLHttpRequest tiruan serta jam tiruan, seperti
// hapus-urungkan.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const vendor = pathToFileURL(path.resolve(import.meta.dirname, '../node_modules/htm/preact/standalone.module.js')).href;
register(`data:text/javascript,export function resolve(s, c, next) { return next(s === '/vendor/preact-htm.js' ? ${JSON.stringify(vendor)} : s, c); }`);
const store = await import('../public/js/store.js');

let server; // { project, calls, xhr }
let serial = 0;

globalThis.fetch = async (url, { method, body, keepalive } = {}) => {
  server.calls.push({ method, url, body: body === undefined ? undefined : JSON.parse(body), keepalive });
  const data = method === 'GET' && url === `/api/projects/${server.project.id}` ? structuredClone(server.project) : {};
  return { ok: true, status: 200, json: async () => data };
};

globalThis.XMLHttpRequest = class {
  open(method, url, async) {
    this.call = { method, url, async };
  }
  setRequestHeader(name, value) {
    this.call.headers = { [name]: value };
  }
  send(body) {
    server.xhr.push({ ...this.call, body: JSON.parse(body) });
    if (server.xhrDown) throw new Error('NetworkError');
  }
};

async function open(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  serial += 1;
  const panel = (id) => ({ id, title: `Panel ${id}`, prompt: '', images: [], activeImageId: null, job: null, assetIds: [] });
  const project = {
    id: `pr_${serial}`,
    title: 'Uji',
    settings: {},
    assets: [{ id: 'as1', kind: 'character', name: 'M1', description: '', images: [], faceImages: [] }],
    scenes: [{ id: 's1', title: 'Scene 1', panels: [panel('p1'), panel('p2')], clips: [] }],
  };
  server = { project, calls: [], xhr: [], xhrDown: false };
  store.setState({ route: { name: 'project', projectId: project.id, tab: 'scene' }, notice: null, saveStatus: 'saved' });
  await store.openProject(project.id);
  server.calls.length = 0;
  return `/api/projects/${project.id}`;
}

const state = () => store.getState();
const writes = () => server.calls.filter((call) => call.method !== 'GET');
// Balasan fetch tiruan selesai dalam microtask; satu putaran setImmediate (tidak ikut jam tiruan) cukup.
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('ketikan biasa tetap menunggu 500 ms, tanpa keepalive, status saving lalu saved', async (t) => {
  const root = await open(t);
  store.editPanel('p1', { title: 'J' });
  store.editPanel('p1', { title: 'Judul' });
  assert.equal(state().saveStatus, 'saving');

  t.mock.timers.tick(499);
  await settle();
  assert.deepEqual(writes(), []);

  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(writes(), [{ method: 'PATCH', url: `${root}/panels/p1`, body: { title: 'Judul' }, keepalive: false }]);
  assert.equal(state().saveStatus, 'saved');
});

test('halaman ditinggalkan sebelum jeda habis: patch langsung terkirim dengan keepalive, tidak terkirim dua kali', async (t) => {
  const root = await open(t);
  store.editPanel('p1', { title: 'Judul baru sebelum muat ulang' });
  store.editScene('s1', { title: 'Scene baru' });

  store.sendSavesNow();
  assert.deepEqual(writes(), [
    { method: 'PATCH', url: `${root}/panels/p1`, body: { title: 'Judul baru sebelum muat ulang' }, keepalive: true },
    { method: 'PATCH', url: `${root}/scenes/s1`, body: { title: 'Scene baru' }, keepalive: true },
  ]);

  store.sendSavesNow(); // pagehide lalu visibilitychange: yang kedua tidak punya apa-apa lagi untuk dikirim
  t.mock.timers.tick(500);
  await settle();
  assert.equal(writes().length, 2);
  assert.equal(state().saveStatus, 'saved');
});

test('patch yang melebihi sisa batas keepalive 64 KiB dikirim tanpa keepalive, yang kecil tetap keepalive', async (t) => {
  await open(t);
  store.editPanel('p1', { prompt: 'x'.repeat(40 * 1024) });
  store.editPanel('p2', { prompt: 'y'.repeat(40 * 1024) });
  store.editScene('s1', { title: 'kecil' });

  store.sendSavesNow();
  assert.deepEqual(writes().map((call) => [call.url.split('/').pop(), call.keepalive]), [
    ['p1', true],
    ['p2', false],
    ['s1', true],
  ]);
});

test('saveBeforeClose mengirim tiap patch sinkron sebelum kembali; server yang tidak menjawab tidak menghentikan patch berikutnya', async (t) => {
  const root = await open(t);
  store.editPanel('p1', { title: 'Judul' });
  store.editVoiceDescription('as1', 'Suara rendah');
  server.xhrDown = true;

  store.saveBeforeClose();
  const json = { 'Content-Type': 'application/json' };
  assert.deepEqual(server.xhr, [
    { method: 'PATCH', url: `${root}/panels/p1`, async: false, headers: json, body: { title: 'Judul' } },
    { method: 'PUT', url: `${root}/assets/as1/voice`, async: false, headers: json, body: { description: 'Suara rendah' } },
  ]);

  // Jeda lama sudah dibatalkan: tidak ada kiriman fetch susulan.
  t.mock.timers.tick(500);
  await settle();
  assert.deepEqual(writes(), []);
});
