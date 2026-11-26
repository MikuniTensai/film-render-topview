// KN3: tool Topview untuk Rapikan, buku node, dan Topview tiruan. Memanggil fungsi topview.mjs langsung ke MCP tiruan.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { kanvasAyProject } from './fixtures/kanvas-proyek.mjs';

const SERVER_DIR = new URL('../server/', import.meta.url).pathname;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CANVAS = 'canvas_uji';
const realFetch = globalThis.fetch;
let fake;
let dataDir;
let topview;
let ledger;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-kanvas-topview-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_MCP_URL = fake.url;
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  topview = await import('../server/topview.mjs');
  ledger = await import('../server/canvas-ledger.mjs');
});

after(async () => {
  globalThis.fetch = realFetch;
  await topview?.disconnectClient();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('KN3.1: state lengkap dengan kunci server hidup; hidden dan locked dari node details; getCanvasNodeBoxes tetap', async () => {
  fake.plant({ id: 'node_kartu', type: 'asset', assetKind: 'character', x: 10, y: -700, width: 480, height: 688, title: 'Afris', shortCode: 'char_1' });
  fake.plant({ id: 'node_anak', parentId: 'node_kartu', x: 12, y: 80, title: 'Afris' });
  fake.plant({ id: 'node_sembunyi', x: 2000, y: 0, hidden: true, locked: true });
  fake.plant({ id: 'node_tanpa_ukuran', x: 3000, y: 0, width: undefined, height: undefined });
  const { nodes } = await topview.getCanvasState(CANVAS);
  const card = nodes.find((node) => node.id === 'node_kartu');
  assert.deepEqual(card, { id: 'node_kartu', type: 'asset', label: 'Afris', x: 10, y: -700, width: 480, height: 688, parentId: null, shortCode: 'char_1', assetKind: 'character', generationStatus: null });
  assert.equal(nodes.find((node) => node.id === 'node_anak').parentId, 'node_kartu');
  assert.equal(nodes.find((node) => node.id === 'node_tanpa_ukuran').width, null, 'ukuran yang tidak dikirim tidak ditebak');
  assert.deepEqual(fake.callsTo('get_topview_canvas_state').at(-1).args, { canvasId: CANVAS });
  const flags = await topview.getNodeFlags(CANVAS, ['node_kartu', 'node_sembunyi']);
  assert.deepEqual(flags.get('node_sembunyi'), { hidden: true, locked: true });
  assert.deepEqual(flags.get('node_kartu'), { hidden: false, locked: false });
  const boxes = await topview.getCanvasNodeBoxes(CANVAS);
  assert.equal(boxes.length, 3, 'getCanvasNodeBoxes tetap hanya tingkat atas');
  assert.deepEqual(boxes[0], { x: 10, y: -700, width: 480, height: 688 });
});

test('KN3.2: pindah banyak node 50 per panggilan transform dengan posisi saja; label dibuat dan diubah dengan argumen skema', async () => {
  const ids = Array.from({ length: 120 }, (_, index) => fake.plant({ id: `node_banyak_${index}`, x: 0, y: 0 }).id);
  const before = fake.callsTo('transform_topview_canvas_nodes').length;
  const batches = [];
  await topview.moveNodes(CANVAS, ids.map((nodeId, index) => ({ nodeId, x: index * 10, y: 5 })), (batch) => batches.push(batch.length));
  const calls = fake.callsTo('transform_topview_canvas_nodes').slice(before);
  assert.deepEqual(batches, [50, 50, 20]);
  assert.deepEqual(calls.map((call) => call.args.transforms.length), [50, 50, 20]);
  assert.deepEqual(Object.keys(calls[0].args.transforms[0]).sort(), ['nodeId', 'x', 'y']);
  assert.equal(fake.state.nodes.find((node) => node.id === 'node_banyak_119').x, 1190);

  const label = await topview.createTextNode({ canvasId: CANVAS, title: '01 Intro', content: '01 Intro', x: -392, y: 0, key: 'scene:pr_aaaaaaaaaaaa:sc_1' });
  const created = fake.state.nodes.find((node) => node.id === label.nodeId);
  assert.deepEqual({ type: created.type, width: created.width, height: created.height }, { type: 'text', width: 360, height: 180 });
  assert.deepEqual(Object.keys(fake.callsTo('create_topview_canvas_text_node').at(-1).args).sort(), ['canvasId', 'content', 'title', 'x', 'y']);
  await topview.updateTextNode({ canvasId: CANVAS, nodeId: label.nodeId, title: '01 Pembuka', content: '01 Pembuka' });
  assert.deepEqual(fake.callsTo('update_topview_canvas_node').at(-1).args.patch, { title: '01 Pembuka', content: '01 Pembuka' });
  const { nodes } = await topview.getCanvasState(CANVAS);
  assert.equal(nodes.find((node) => node.id === label.nodeId).label, '01 Pembuka', 'label di state ikut judul baru (KN1)');
});

test('KN3.3 dan KN3.6: buku node mencatat node buatan NiteMovie tanpa alamat unggah; isian awal fixture data Ay 54 entri', async () => {
  const objectKey = await topview.uploadImage({ canvasId: CANVAS, fileName: 'wajah.png', bytes: PNG, mime: 'image/png' });
  const media = await topview.createMediaNode({ canvasId: CANVAS, url: objectKey, mimeType: 'image/png', title: 'Afris, detail wajah 1', x: 0, y: -630 });
  const card = await topview.createAssetNode({ canvasId: CANVAS, assetKind: 'character', title: 'Vinka', mentionName: 'Vinka', x: 600, y: -630 });
  const book = ledger.readLedger(CANVAS);
  assert.deepEqual({ kind: book.nodes[media.nodeId].kind, title: book.nodes[media.nodeId].title }, { kind: 'image', title: 'Afris, detail wajah 1' });
  assert.equal(book.nodes[card.nodeId].kind, 'asset');
  const label = Object.values(book.nodes).find((entry) => entry.kind === 'label');
  assert.equal(label.key, 'scene:pr_aaaaaaaaaaaa:sc_1');
  const text = fs.readFileSync(ledger.ledgerFile(CANVAS), 'utf8');
  assert.ok(!/uploadUrl|unggah\.test|X-Amz-Signature|canvas\/upload/.test(text), 'alamat dan kunci unggah tidak masuk buku node');

  // Isian awal: project.json dan cadangan project.v*.json. Satu node hanya ada di cadangan.
  const { project } = kanvasAyProject('pr_cccccccccccc', 'canvas_ay_benih');
  const dir = path.join(dataDir, 'projects', project.id);
  fs.mkdirSync(dir, { recursive: true });
  const old = structuredClone(project);
  old.scenes[0].panels[0].images.push({ id: 'img_lama', file: 'lama.png', canvasId: 'canvas_ay_benih', nodeId: 'node_hanya_di_cadangan' });
  fs.writeFileSync(path.join(dir, 'project.v8.json'), JSON.stringify(old));
  const seeded = ledger.seededLedger('canvas_ay_benih', [{ ...project, id: project.id }]);
  assert.equal(Object.keys(seeded.nodes).length, 55);
  assert.ok(seeded.nodes.node_hanya_di_cadangan);
  const fromProject = ledger.seededLedger('canvas_ay_benih', []);
  assert.equal(Object.keys(fromProject.nodes).length, 0, 'tanpa persist tidak ada yang ditulis');
  fs.rmSync(path.join(dir, 'project.v8.json'));
  assert.equal(Object.keys(ledger.seededLedger('canvas_ay_benih', [project]).nodes).length, 54);
});

test('KN3.4: set_topview_canvas_node_parent tiruan mengikuti KN1: kartu aset menerima gambar, null melepas ke tingkat atas, induk lain ditolak', async () => {
  fake.plant({ id: 'node_gambar_induk', x: 5000, y: 5000 });
  await topview.setNodeParent({ canvasId: CANVAS, nodeId: 'node_gambar_induk', parentId: 'node_kartu', x: 12, y: 80 });
  assert.equal(fake.state.nodes.find((node) => node.id === 'node_gambar_induk').parentId, 'node_kartu');
  await topview.setNodeParent({ canvasId: CANVAS, nodeId: 'node_gambar_induk', parentId: null, x: 7000, y: 7000 });
  assert.deepEqual(
    (({ parentId, x, y }) => ({ parentId, x, y }))(fake.state.nodes.find((node) => node.id === 'node_gambar_induk')),
    { parentId: null, x: 7000, y: 7000 },
  );
  await assert.rejects(topview.setNodeParent({ canvasId: CANVAS, nodeId: 'node_gambar_induk', parentId: 'node_sembunyi', x: 0, y: 0 }), /asset node/);
  // Mode gagal pada panggilan tulis ke-k: ditolak tanpa efek.
  fake.state.failWriteAt = fake.state.writeCount + 1;
  await assert.rejects(topview.moveNodes(CANVAS, [{ nodeId: 'node_gambar_induk', x: 1, y: 1 }]), /Gangguan tiruan/);
  assert.equal(fake.state.nodes.find((node) => node.id === 'node_gambar_induk').x, 7000);
  fake.state.failWriteAt = null;
});

test('KN3.5: tidak ada tool hapus di kode server, dan modul Rapikan tidak memanggil submit', () => {
  const count = (pattern, files) => {
    try {
      return execFileSync('grep', ['-c', pattern, ...files], { cwd: SERVER_DIR, encoding: 'utf8' })
        .trim()
        .split('\n')
        .reduce((sum, line) => sum + Number(line.split(':').pop()), 0);
    } catch (err) {
      // grep keluar dengan kode 1 bila tidak ada baris yang cocok.
      if (err.status === 1) return 0;
      throw err;
    }
  };
  const all = fs.readdirSync(SERVER_DIR).filter((name) => name.endsWith('.mjs'));
  assert.equal(count('delete_topview_canvas', all), 0);
  assert.equal(count('submit_topview_canvas_generation_task', ['canvas-layout.mjs', 'canvas-ledger.mjs', 'canvas-tidy.mjs', 'canvas-routes.mjs']), 0);
  assert.equal(count('set_topview_canvas_nodes_state', all), 0, 'sembunyikan belum dipakai (KN8 bersyarat)');
});
