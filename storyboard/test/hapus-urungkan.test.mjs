// Hapus scene dan panel dengan Urungkan (public/js/store.js), teks dialognya, dan letak tombolnya (public/js/scene-view.js).
// Modul klien dimuat langsung di Node. Server diganti fetch tiruan yang mencatat tiap permintaan, dan jam diganti
// jam tiruan, jadi jeda 10 detik yang sungguhan yang diuji tanpa menunggu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Di browser alamat ini dilayani server (peta vendor di server/index.mjs); di Node diarahkan ke berkas yang sama.
const vendor = pathToFileURL(path.resolve(import.meta.dirname, '../node_modules/htm/preact/standalone.module.js')).href;
register(`data:text/javascript,export function resolve(s, c, next) { return next(s === '/vendor/preact-htm.js' ? ${JSON.stringify(vendor)} : s, c); }`);
const store = await import('../public/js/store.js');
const view = await import('../public/js/scene-view.js');

const panel = (id, images = 0) => ({
  id,
  title: `Panel ${id}`,
  prompt: '',
  images: Array.from({ length: images }, (_, n) => ({ id: `${id}-${n}`, file: `${id}-${n}.png` })),
  activeImageId: null,
  job: null,
  assetIds: [],
});
const scene = (id, panels) => ({ id, title: `Scene ${id}`, panels, clips: [] });

let server; // { project, calls, refuse }
let serial = 0;

globalThis.fetch = async (url, { method } = {}) => {
  server.calls.push(`${method} ${url}`);
  const { project } = server;
  const root = `/api/projects/${project.id}`;
  const id = url.split('/').pop();
  let status = 200;
  let data = {};
  if (method === 'GET' && url === root) data = structuredClone(project);
  else if (method === 'GET' && url === `${root}/log`) data = [];
  else if (method === 'DELETE' && server.refuse) [status, data] = [400, { error: server.refuse }];
  else if (method === 'DELETE' && url.startsWith(`${root}/scenes/`)) {
    project.scenes = project.scenes.filter((item) => item.id !== id);
    data = { project: structuredClone(project) };
  } else if (method === 'DELETE' && url.startsWith(`${root}/panels/`)) {
    for (const item of project.scenes) item.panels = item.panels.filter((one) => one.id !== id);
    data = { project: structuredClone(project) };
  }
  return { ok: status < 400, status, json: async () => data };
};

/** Proyek baru tiap tes (A: dua panel bergambar, B: satu panel bergambar, C: tanpa gambar), dibuka lewat store. */
async function open(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  serial += 1;
  const project = {
    id: `pr_${serial}`,
    title: 'Uji',
    settings: {},
    assets: [],
    scenes: [scene('A', [panel('a1', 1), panel('a2', 2), panel('a3')]), scene('B', [panel('b1', 3)]), scene('C', [panel('c1')])],
  };
  server = { project, calls: [], refuse: null };
  store.setState({ route: { name: 'project', projectId: project.id, tab: 'scene' }, notice: null, dialog: null });
  await store.openProject(project.id);
  server.calls.length = 0;
  return `/api/projects/${project.id}`;
}

const state = () => store.getState();
const sceneIds = () => state().project.scenes.map((item) => item.id);
const panelIds = (sceneId) => store.findScene(sceneId).panels.map((item) => item.id);
const sent = (method) => server.calls.filter((call) => call.startsWith(method));
// Balasan fetch tiruan selesai dalam microtask; satu putaran setImmediate (tidak ikut jam tiruan) cukup.
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Menekan tombol hapus sampai dialognya dikonfirmasi, seperti ConfirmDialog. */
async function confirmDelete(ask, target) {
  ask(target);
  const { dialog } = state();
  await dialog.onConfirm();
  store.closeDialog();
  return dialog;
}

/** Sama dengan tombol aksi di pesan global (Notices di kerangka.js). */
function pressUndo() {
  const { run } = state().notice.action;
  store.clearNotice();
  run();
}

test('hapus scene: langsung hilang dari layar, DELETE baru terkirim setelah 10 detik', async (t) => {
  const root = await open(t);
  assert.equal(store.DELETE_UNDO_MS, 10_000);
  store.selectScene('B');

  await confirmDelete(view.askDeleteScene, store.findScene('B'));
  assert.deepEqual(sceneIds(), ['A', 'C']);
  assert.equal(state().notice.kind, 'info');
  assert.equal(state().notice.text, 'Scene "Scene B" dihapus.');
  assert.equal(state().notice.action.label, 'Urungkan');
  assert.deepEqual([state().selectedSceneId, state().selectedPanelId], ['A', 'a1'], 'pilihan pindah ke scene yang masih ada');

  // Selama menunggu, scene itu tidak bisa dijangkau aksi lain dari layar.
  assert.equal(store.findScene('B'), null);
  assert.equal(store.findPanel('b1'), null);
  assert.deepEqual(store.allImages().map(({ panel: item }) => item.id), ['a1', 'a2', 'a2']);
  store.editScene('B', { title: 'x' });
  store.editPanel('b1', { prompt: 'x' });

  t.mock.timers.tick(store.DELETE_UNDO_MS - 1);
  await settle();
  assert.deepEqual(server.calls, [], 'belum ada yang terkirim sebelum jeda habis');

  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/scenes/B`]);
  assert.deepEqual(sceneIds(), ['A', 'C']);
  assert.equal(state().notice, null, 'Urungkan hilang begitu DELETE dikirim');
});

test('urungkan hapus scene: kembali ke posisi semula dan terpilih lagi, tidak ada yang terkirim', async (t) => {
  await open(t);
  await confirmDelete(view.askDeleteScene, store.findScene('B'));
  pressUndo();
  assert.deepEqual(sceneIds(), ['A', 'B', 'C']);
  assert.deepEqual(panelIds('B'), ['b1']);
  assert.deepEqual([state().selectedSceneId, state().selectedPanelId], ['B', 'b1']);
  assert.equal(state().notice, null);

  t.mock.timers.tick(store.DELETE_UNDO_MS * 6);
  await settle();
  assert.deepEqual(server.calls, []);
  assert.deepEqual(server.project.scenes.map((item) => item.id), ['A', 'B', 'C']);
});

test('hapus panel dan urungkan: panel kembali ke urutannya; tanpa urungkan DELETE terkirim setelah 10 detik', async (t) => {
  const root = await open(t);
  store.selectPanel('a2');

  await confirmDelete(view.askDeletePanel, store.findPanel('a2').panel);
  assert.deepEqual(panelIds('A'), ['a1', 'a3']);
  assert.equal(state().notice.text, 'Panel "Panel a2" dihapus.');
  assert.equal(store.findPanel('a2'), null);
  assert.deepEqual([state().selectedSceneId, state().selectedPanelId], ['A', 'a1']);

  pressUndo();
  assert.deepEqual(panelIds('A'), ['a1', 'a2', 'a3']);
  assert.deepEqual([state().selectedSceneId, state().selectedPanelId], ['A', 'a2']);
  t.mock.timers.tick(store.DELETE_UNDO_MS * 6);
  await settle();
  assert.deepEqual(server.calls, []);

  await confirmDelete(view.askDeletePanel, store.findPanel('a2').panel);
  t.mock.timers.tick(store.DELETE_UNDO_MS);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/panels/a2`]);
  assert.deepEqual(panelIds('A'), ['a1', 'a3']);
  assert.equal(state().notice, null);
});

test('dua hapus beruntun tidak saling menimpa: tiap hapus punya jeda sendiri', async (t) => {
  const root = await open(t);
  await confirmDelete(view.askDeleteScene, store.findScene('B'));
  t.mock.timers.tick(4000);
  await confirmDelete(view.askDeleteScene, store.findScene('C'));
  assert.deepEqual(sceneIds(), ['A']);
  assert.equal(state().notice.text, 'Scene "Scene C" dihapus.');

  t.mock.timers.tick(6000);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/scenes/B`], 'B habis jedanya, C belum');
  assert.deepEqual(sceneIds(), ['A'], 'salinan server yang masih memuat C tidak menampilkannya lagi');
  assert.equal(state().notice.text, 'Scene "Scene C" dihapus.', 'Urungkan C masih ada');

  t.mock.timers.tick(4000);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/scenes/B`, `DELETE ${root}/scenes/C`]);
  assert.deepEqual(sceneIds(), ['A']);
});

test('dua hapus beruntun: urungkan yang terakhir memunculkan lagi Urungkan untuk yang sebelumnya', async (t) => {
  const root = await open(t);
  await confirmDelete(view.askDeletePanel, store.findPanel('a2').panel);
  await confirmDelete(view.askDeleteScene, store.findScene('B'));

  pressUndo();
  assert.deepEqual(sceneIds(), ['A', 'B', 'C']);
  assert.deepEqual(panelIds('A'), ['a1', 'a3'], 'panel yang dihapus lebih dulu tetap menunggu');
  assert.equal(state().notice.text, 'Panel "Panel a2" dihapus.');

  pressUndo();
  assert.deepEqual(panelIds('A'), ['a1', 'a2', 'a3']);
  assert.equal(state().notice, null);
  t.mock.timers.tick(store.DELETE_UNDO_MS * 6);
  await settle();
  assert.deepEqual(server.calls, []);

  // Panel lalu scene-nya sendiri: keduanya terkirim, panel lebih dulu.
  await confirmDelete(view.askDeletePanel, store.findPanel('a2').panel);
  await confirmDelete(view.askDeleteScene, store.findScene('A'));
  t.mock.timers.tick(store.DELETE_UNDO_MS);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/panels/a2`, `DELETE ${root}/scenes/A`]);
  assert.deepEqual(sceneIds(), ['B', 'C']);
});

test('server menolak: scene tampil lagi di posisinya dan galatnya jadi pesan', async (t) => {
  await open(t);
  await confirmDelete(view.askDeleteScene, store.findScene('B'));
  server.refuse = 'Scene ini masih punya gambar atau klip yang sedang dibuat. Tunggu sampai selesai.';
  t.mock.timers.tick(store.DELETE_UNDO_MS);
  await settle();
  assert.deepEqual(sceneIds(), ['A', 'B', 'C']);
  assert.deepEqual(state().notice, { kind: 'error', text: server.refuse, action: null });
});

test('muat ulang proyek dan pindah layar sebelum jeda habis: tetap tersembunyi, DELETE menuju proyek asal', async (t) => {
  const root = await open(t);
  await confirmDelete(view.askDeleteScene, store.findScene('B'));

  await store.reloadProject();
  assert.deepEqual(sceneIds(), ['A', 'C'], 'salinan server masih memuat B, layar tidak');

  await store.closeProject();
  server.calls.length = 0;
  t.mock.timers.tick(store.DELETE_UNDO_MS);
  await settle();
  assert.deepEqual(server.calls, [`DELETE ${root}/scenes/B`]);
  assert.equal(state().project, null);
});

test('urungkan dari menu proyek: tidak ada yang terkirim, scene masih ada saat proyek dibuka lagi', async (t) => {
  await open(t);
  const { id } = state().project;
  await confirmDelete(view.askDeleteScene, store.findScene('B'));
  await store.closeProject();
  pressUndo();
  t.mock.timers.tick(store.DELETE_UNDO_MS * 6);
  await settle();
  assert.deepEqual(sent('DELETE'), []);
  await store.openProject(id);
  assert.deepEqual(sceneIds(), ['A', 'B', 'C']);
});

test('dialog konfirmasi menyebut gambar dibuat dengan kredit dan folder trash proyek', async (t) => {
  await open(t);
  view.askDeleteScene(store.findScene('A'));
  assert.deepEqual(
    { title: state().dialog.title, body: state().dialog.body, confirmLabel: state().dialog.confirmLabel },
    {
      title: 'Hapus scene "Scene A"?',
      body: 'Scene, 3 panel, dan 3 gambarnya (dibuat dengan kredit) dikeluarkan dari proyek. Berkas gambar dipindah ke folder trash proyek.',
      confirmLabel: 'Hapus scene',
    },
  );
  view.askDeleteScene(store.findScene('C'));
  assert.equal(state().dialog.body, 'Scene dan 1 panelnya dihapus dari proyek.');

  view.askDeletePanel(store.findPanel('a2').panel);
  assert.deepEqual(
    { title: state().dialog.title, body: state().dialog.body, confirmLabel: state().dialog.confirmLabel },
    {
      title: 'Hapus panel "Panel a2"?',
      body: 'Panel dan 2 gambarnya (dibuat dengan kredit) dikeluarkan dari proyek. Berkas gambar dipindah ke folder trash proyek.',
      confirmLabel: 'Hapus panel',
    },
  );
  view.askDeletePanel(store.findPanel('a3').panel);
  assert.equal(state().dialog.body, 'Panel ini dihapus dari proyek.');
  store.closeDialog();
});

/** Baris tombol sebuah komponen tanpa hook: kelas baris dan [label, kelas] tiap tombolnya, urut tampil. */
function buttonRows(node, rows = []) {
  for (const item of [node].flat(Infinity)) {
    if (!item?.props) continue;
    if (!String(item.props.class).split(' ').includes('button-row')) {
      buttonRows(item.props.children, rows);
      continue;
    }
    const buttons = [item.props.children].flat(Infinity).filter((child) => child?.type === 'button');
    rows.push({
      row: item.props.class,
      buttons: buttons.map((button) => [
        [button.props.children].flat(Infinity).filter((part) => typeof part === 'string').join('').trim(),
        button.props.class,
      ]),
    });
  }
  return rows;
}

test('tombol hapus di baris sendiri, terpisah dari Naikkan, Turunkan, dan Tambah panel', async (t) => {
  await open(t);
  const a = store.findScene('A');
  assert.deepEqual(buttonRows(view.SceneFormActions({ scene: a, index: 1, total: 3 })), [
    { row: 'button-row', buttons: [['Naikkan', 'button'], ['Turunkan', 'button']] },
    { row: 'button-row delete-row', buttons: [['Hapus scene', 'button button-danger']] },
  ]);
  assert.deepEqual(buttonRows(view.PanelActions({ scene: a })), [
    { row: 'button-row scene-actions', buttons: [['Tambah panel', 'button']] },
  ]);
  assert.deepEqual(buttonRows(view.PanelDelete({ panel: a.panels[0] })), [
    { row: 'button-row scene-actions delete-row', buttons: [['Hapus panel', 'button button-danger']] },
  ]);
});
