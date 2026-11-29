// Layar Perintah ke Claude (public/js/scene-view.js commandItems dan commandPlan, public/js/store.js applySceneCommand
// dan deletePanels), docs/kontrak-mention-wajah.md bagian 12. Modul klien dimuat langsung di Node; server diganti fetch
// tiruan yang mencatat tiap permintaan, dan jam diganti jam tiruan supaya jeda Urungkan 10 detik teruji tanpa menunggu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const vendor = pathToFileURL(path.resolve(import.meta.dirname, '../node_modules/htm/preact/standalone.module.js')).href;
register(`data:text/javascript,export function resolve(s, c, next) { return next(s === '/vendor/preact-htm.js' ? ${JSON.stringify(vendor)} : s, c); }`);
const store = await import('../public/js/store.js');
const view = await import('../public/js/scene-view.js');

const panel = (id, images = 0, job = null) => ({
  id,
  title: `Panel ${id}`,
  prompt: `Prompt ${id}`,
  images: Array.from({ length: images }, (_, n) => ({ id: `${id}-${n}`, file: `${id}-${n}.png` })),
  activeImageId: null,
  job,
  assetIds: [],
});

let server; // { project, calls, refusePlan }
let serial = 0;

globalThis.fetch = async (url, { method, body } = {}) => {
  server.calls.push({ call: `${method} ${url}`, body: body ? JSON.parse(body) : undefined });
  const { project } = server;
  const root = `/api/projects/${project.id}`;
  const id = url.split('/').pop();
  const scene = project.scenes[0];
  let status = 200;
  let data = {};
  if (method === 'GET' && url === root) data = structuredClone(project);
  else if (method === 'GET' && url === `${root}/log`) data = [];
  else if (method === 'POST' && url === `${root}/scenes/A/panel-plan`) {
    if (server.refusePlan) [status, data] = [409, { error: server.refusePlan, code: 'scene-changed' }];
    else {
      const plan = JSON.parse(body);
      for (const edit of plan.edits) Object.assign(scene.panels.find((one) => one.id === edit.panelId), edit);
      const made = plan.adds.map((add, n) => ({ ...panel(`new${n}`), title: add.title, prompt: add.prompt }));
      scene.panels.push(...made);
      data = { project: structuredClone(project), panelIds: made.map((one) => one.id) };
    }
  } else if (method === 'DELETE' && url.startsWith(`${root}/panels/`)) {
    scene.panels = scene.panels.filter((one) => one.id !== id);
    data = { project: structuredClone(project) };
  }
  return { ok: status < 400, status, json: async () => data };
};

async function open(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  serial += 1;
  const project = {
    id: `pr_${serial}`,
    title: 'Uji',
    settings: {},
    assets: [],
    scenes: [{ id: 'A', title: 'Scene A', panels: [panel('a1', 2), panel('a2'), panel('a3', 1), panel('a4', 0, { status: 'running' })], clips: [] }],
  };
  server = { project, calls: [], refusePlan: null };
  store.setState({ route: { name: 'project', projectId: project.id, tab: 'scene' }, notice: null, dialog: null });
  await store.openProject(project.id);
  server.calls.length = 0;
  return `/api/projects/${project.id}`;
}

const state = () => store.getState();
const panelIds = () => store.findScene('A').panels.map((item) => item.id);
const sent = (prefix) => server.calls.filter((item) => item.call.startsWith(prefix));
const settle = () => new Promise((resolve) => setImmediate(resolve));
function pressUndo() {
  const { run } = state().notice.action;
  store.clearNotice();
  run();
}

/** Rencana seperti job.result dari server. */
const result = {
  summary: 'Uji.',
  operations: [
    { type: 'ubah', panelId: 'a2', title: 'Baru', prompt: null, reason: '', added: [], notes: [] },
    { type: 'hapus', panelId: 'a1', reason: 'dobel', images: 2 },
    { type: 'hapus', panelId: 'a3', reason: 'tidak perlu', images: 1 },
    { type: 'tambah', after: 'a2', title: 'Close-up', prompt: 'Close-up wajah.', added: [], notes: [] },
    { type: 'ubah', panelId: 'a2', title: null, prompt: 'Panel yang sudah hilang', reason: '', added: [], notes: [] },
    { type: 'hapus', panelId: 'a4', reason: 'sibuk', images: 0 },
  ],
  order: null,
  notes: [],
};

test('operasi tak bisa diterapkan dikunci; yang tidak dicentang tidak ikut rencana', async (t) => {
  await open(t);
  const scene = store.findScene('A');
  const items = view.commandItems(scene, { ...result, operations: result.operations.map((op, i) => (i === 4 ? { ...op, panelId: 'hilang' } : op)) });
  assert.deepEqual(
    items.map((item) => [item.type, item.blocked]),
    [
      ['ubah', null],
      ['hapus', null],
      ['hapus', null],
      ['tambah', null],
      ['ubah', 'Panel ini sudah tidak ada di scene.'],
      ['hapus', 'Panel ini sedang membuat gambar, jadi belum bisa dihapus.'],
    ],
  );
  // Ay melepas centang hapus a3 (operasi ke-3); yang terkunci juga tidak ikut.
  const picked = items.filter((item) => !item.blocked && item.key !== '2');
  assert.deepEqual(view.commandPlan(picked), {
    edits: [{ panelId: 'a2', title: 'Baru' }],
    adds: [{ title: 'Close-up', prompt: 'Close-up wajah.', after: 'a2' }],
    order: null,
    deletes: ['a1'],
  });
  const ordered = view.commandItems(scene, { ...result, operations: [], order: ['a3', 'a1', 'a2', 'a4'] });
  assert.deepEqual(ordered.map((item) => [item.type, item.order]), [['urutan', ['a3', 'a1', 'a2', 'a4']]]);
  assert.deepEqual(view.commandPlan(ordered).order, ['a3', 'a1', 'a2', 'a4']);
});

test('panel yang dibuka ditandai "adegan ini"; tambah menampilkan letak dengan nomor pohon; tambah sebagai sub mengirim parentId', () => {
  const sub = (id, parentId) => ({ ...panel(id), parentId });
  const scene = { id: 'A', panels: [panel('p1'), sub('s1', 'p1'), sub('s2', 'p1'), sub('s3', 'p1'), panel('p2')] };
  const add = (fields) => ({ type: 'tambah', after: null, under: null, title: 'Baru', prompt: 'Close-up.', added: [], notes: [], ...fields });
  const items = view.commandItems(
    scene,
    {
      summary: '',
      operations: [
        { type: 'ubah', panelId: 's3', title: 'Pintu', prompt: null, reason: '', added: [], notes: [] },
        add({ after: 's3' }),
        add({ after: 's3' }),
        add({ under: 's3' }),
        add({ after: 'p1' }),
        add({}),
        add({ under: 'hilang' }),
      ],
      order: null,
      notes: [],
    },
    's3',
  );
  assert.deepEqual(
    items.map((item) => [item.open, item.where, item.blocked]),
    [
      [true, null, null],
      [false, 'Sub baru 01.4 di bawah Panel 01, sesudah 01.3', null],
      [false, 'Sub baru 01.5 di bawah Panel 01, sesudah 01.3', null],
      [false, 'Sub baru 01.3.1 di bawah Panel 01.3', null],
      [false, 'Panel utama baru 02, sesudah Panel 01', null],
      [false, 'Panel utama baru di akhir scene', null],
      [false, null, 'Panel induknya sudah tidak ada di scene.'],
    ],
  );
  assert.deepEqual(view.commandPlan(items.slice(1, 4)).adds, [
    { title: 'Baru', prompt: 'Close-up.', after: 's3' },
    { title: 'Baru', prompt: 'Close-up.', after: 's3' },
    { title: 'Baru', prompt: 'Close-up.', after: null, parentId: 's3' },
  ]);
});

test('terapkan: satu POST panel-plan, lalu dua hapus dengan satu Urungkan yang mengembalikan keduanya di tempatnya', async (t) => {
  const root = await open(t);
  await store.applySceneCommand('A', {
    edits: [{ panelId: 'a2', title: 'Baru' }],
    adds: [{ title: 'Close-up', prompt: 'Close-up wajah.', after: 'a2' }],
    order: null,
    deletes: ['a1', 'a3'],
  });
  assert.deepEqual(sent('POST').map((item) => item.call), [`POST ${root}/scenes/A/panel-plan`]);
  assert.deepEqual(sent('POST')[0].body, { edits: [{ panelId: 'a2', title: 'Baru' }], adds: [{ title: 'Close-up', prompt: 'Close-up wajah.', after: 'a2' }], order: null });
  assert.equal(store.findPanel('a2').panel.title, 'Baru');
  assert.deepEqual(panelIds(), ['a2', 'a4', 'new0'], 'panel yang dihapus langsung hilang dari layar');
  assert.equal(state().notice.text, '2 panel dihapus atas perintah ke Claude.');
  assert.equal(sent('DELETE').length, 0);

  pressUndo();
  assert.deepEqual(panelIds(), ['a1', 'a2', 'a3', 'a4', 'new0'], 'satu Urungkan mengembalikan semua di urutan semula');
  assert.equal(state().notice, null);
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(sent('DELETE').length, 0, 'yang diurungkan tidak pernah dikirim');
});

test('tanpa Urungkan, DELETE tiap panel terkirim setelah 10 detik', async (t) => {
  const root = await open(t);
  await store.applySceneCommand('A', { edits: [], adds: [], order: null, deletes: ['a1', 'a3'] });
  assert.equal(sent('POST').length, 0, 'hanya hapus: tidak ada panel-plan');
  t.mock.timers.tick(10_000);
  await settle();
  await settle();
  assert.deepEqual(sent('DELETE').map((item) => item.call).sort(), [`DELETE ${root}/panels/a1`, `DELETE ${root}/panels/a3`]);
  assert.deepEqual(panelIds(), ['a2', 'a4']);
});

test('panel-plan ditolak: tidak ada yang berubah dan hapus tidak dijalankan', async (t) => {
  await open(t);
  server.refusePlan = 'Panel scene ini berubah sejak Claude membacanya. Kirim perintahnya lagi.';
  await assert.rejects(
    store.applySceneCommand('A', { edits: [{ panelId: 'a2', title: 'Baru' }], adds: [], order: null, deletes: ['a1'] }),
    /berubah sejak Claude membacanya/,
  );
  assert.deepEqual(panelIds(), ['a1', 'a2', 'a3', 'a4']);
  assert.equal(store.findPanel('a2').panel.title, 'Panel a2');
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(sent('DELETE').length, 0);
});
