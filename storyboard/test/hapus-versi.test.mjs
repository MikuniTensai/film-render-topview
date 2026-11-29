// Tombol "Hapus versi ini" di sebelah Tandai (docs/kontrak-sub-adegan.md bagian 12): teks dialog per jenis gambar, keadaan
// tombol, dan DELETE yang langsung terkirim sesudah konfirmasi (tanpa jeda Urungkan). Modul klien dimuat langsung di
// Node; server diganti fetch tiruan yang mencatat tiap permintaan. Pemindahan berkas ke trash diuji di
// bar-sinema.test.mjs dan varian-lembar.test.mjs dengan server sungguhan.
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
const versi = await import('../public/js/versi.js');

const calls = [];
let project;
globalThis.fetch = async (url, { method } = {}) => {
  calls.push(`${method} ${url}`);
  let data = {};
  if (method === 'GET' && url === `/api/projects/${project.id}`) data = structuredClone(project);
  else if (method === 'GET') data = [];
  return { ok: true, status: 200, json: async () => data };
};

const image = (id, extra = {}) => ({ id, file: `${id}.png`, modelName: 'M', parameters: {}, ...extra });
const sheet = { panelIds: ['s1', 's2'], frames: 2, columns: 2, rows: 1, subs: true };
const IMAGES = [
  image('g1'),
  image('g2', { mark: { fromImageId: 'g1', decision: null, marks: [] } }),
  image('g3', { cropOf: { panelId: 'p', imageId: 'x', frame: 2 } }),
  image('g4', { storyboard: sheet }),
  image('g5', { storyboard: sheet, variantOf: { batchId: 'vb_1', index: 2, total: 4 } }),
  image('g6', { storyboard: sheet, composedOf: [null, null] }),
  image('g7', { storyboard: { panelIds: ['a', 'b'], frames: 2, columns: 2, rows: 1 } }),
];
const panelOf = (activeImageId, job = null, images = IMAGES) => ({ id: 'p1', title: 'Panel', prompt: 'x', images, activeImageId, job, assetIds: [] });

async function open(panel) {
  project = { id: 'pr_1', title: 'Uji', settings: {}, assets: [], scenes: [{ id: 'A', title: 'Scene A', panels: [panel], clips: [] }] };
  store.setState({ route: { name: 'project', projectId: project.id, tab: 'scene' }, notice: null, dialog: null });
  await store.openProject(project.id);
  calls.length = 0;
}

test('isi dialog menyebut jenis gambar, nomor versi, folder trash, dan apa yang terjadi pada gambar aktif', (t) => {
  const panel = panelOf('g1');
  const moved = 'Berkasnya dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual.';
  const body = (id, from = panel) => versi.deleteImageBody(from, from.images.find((item) => item.id === id));
  assert.deepEqual(IMAGES.map((item) => versi.imageKind(item)), [
    'Gambar panel', 'Hasil Tandai', 'Potongan lembar', 'Lembar storyboard', 'Varian lembar storyboard', 'Lembar susunan', 'Lembar storyboard',
  ]);
  assert.equal(body('g1'), `Gambar panel ini (versi 1) dikeluarkan dari panel. ${moved} Versi terakhir yang tersisa menjadi gambar aktif panel ini.`);
  assert.equal(body('g2'), `Hasil Tandai ini (versi 2) dikeluarkan dari panel. ${moved} Potongan dan hasil mentah Tandai-nya ikut dipindah.`);
  assert.equal(body('g3'), `Potongan lembar ini (versi 3) dikeluarkan dari panel. ${moved}`);
  assert.equal(body('g4'), `Lembar storyboard ini (versi 4) dikeluarkan dari panel. ${moved} Potongannya di sub adegan tidak ikut terhapus.`);
  assert.equal(body('g5'), `Varian lembar storyboard ini (versi 5) dikeluarkan dari panel. ${moved} Potongannya di sub adegan tidak ikut terhapus.`);
  assert.equal(body('g6'), `Lembar susunan ini (versi 6) dikeluarkan dari panel. ${moved} Gambar sub adegan tidak berubah.`);
  assert.equal(body('g7'), `Lembar storyboard ini (versi 7) dikeluarkan dari panel. ${moved}`, 'lembar lama tanpa sub: tidak ada potongan untuk disebut');
  const last = panelOf('g1', null, [IMAGES[0]]);
  assert.equal(body('g1', last), `Gambar panel ini (versi 1) dikeluarkan dari panel. ${moved} Panel ini jadi tanpa gambar.`);
  for (const id of ['g1', 'g2', 'g4', 'g5', 'g6']) t.diagnostic(`${id}: ${body(id)}`);
});

test('tombol: hanya bila ada gambar aktif, kelas tombol bahaya, mati selama panel membuat gambar', () => {
  assert.equal(view.DeleteVersion({ panel: panelOf(null) }), null, 'tanpa gambar aktif tidak ada tombol');
  const button = (job) => view.DeleteVersion({ panel: panelOf('g4', job) });
  const idle = button(null);
  assert.equal(idle.type, 'button');
  assert.equal(idle.props.class, 'button button-danger', 'kelas tombol yang sudah ada: target sentuh dan fokus dari .button');
  assert.equal(idle.props.type, 'button');
  assert.equal([idle.props.children].flat(Infinity).filter((child) => typeof child === 'string').join('').trim(), 'Hapus versi ini');
  assert.equal(idle.props.disabled, false);
  for (const status of ['queued', 'submitting', 'running', 'downloading']) assert.equal(button({ status }).props.disabled, true, status);
  assert.equal(button({ status: 'failed' }).props.disabled, false, 'job gagal tidak mengunci');
});

test('klik: dialog konfirmasi untuk versi yang sedang tampil; konfirmasi langsung mengirim DELETE, tanpa Urungkan', async () => {
  await open(panelOf('g4'));
  const panel = store.findPanel('p1').panel;
  view.DeleteVersion({ panel }).props.onClick();
  const { dialog } = store.getState();
  assert.deepEqual(
    { type: dialog.type, title: dialog.title, body: dialog.body, confirmLabel: dialog.confirmLabel },
    {
      type: 'confirm',
      title: 'Hapus gambar ini?',
      body: 'Lembar storyboard ini (versi 4) dikeluarkan dari panel. Berkasnya dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual. Potongannya di sub adegan tidak ikut terhapus. Versi terakhir yang tersisa menjadi gambar aktif panel ini.',
      confirmLabel: 'Hapus gambar',
    },
  );
  assert.deepEqual(calls, [], 'belum ada yang dikirim sebelum konfirmasi');
  await dialog.onConfirm();
  assert.deepEqual(calls, ['DELETE /api/projects/pr_1/panels/p1/images/g4'], 'langsung terkirim, bukan sesudah jeda 10 detik');
  assert.equal(store.getState().notice, null, 'tidak ada pesan Urungkan');
});
