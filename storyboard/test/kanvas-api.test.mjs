// KN4: Rapikan canvas lewat HTTP, server sungguhan dengan MCP Topview tiruan (tolok ukur 1 sampai 7 RENCANA-KANVAS
// bagian 1). Tiap skenario memakai proyek dan canvas sendiri; node canvas tiruan dikembalikan ke keadaan awal per
// skenario. Tidak ada panggilan Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { kanvasAyProject, writeKanvasProject } from './fixtures/kanvas-proyek.mjs';
import { ROW, touches } from '../server/canvas-layout.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const FAIL_RUNS = 30;
const MAIN = 'pr_a00000000001';
const NO_CANVAS = 'pr_a00000000002';
const BUSY = 'pr_a00000000003';
const failId = (k) => `pr_b${String(k).padStart(11, '0')}`;
const canvasOf = (projectId) => `canvas_${projectId.slice(3)}`;

const READ_TOOLS = new Set(['get_topview_canvas_state', 'get_topview_canvas_node_details']);
const WRITE_TOOLS = new Set([
  'prepare_topview_canvas_media_upload',
  'create_topview_canvas_media_node',
  'create_topview_canvas_asset_node',
  'update_topview_canvas_asset_node',
  'set_topview_canvas_node_parent',
  'create_topview_canvas_text_node',
  'update_topview_canvas_node',
  'transform_topview_canvas_nodes',
  'move_topview_canvas_node',
]);
const FORBIDDEN = ['submit_topview_canvas_generation_task', 'delete_topview_canvas_nodes', 'delete_topview_canvas', 'set_topview_canvas_nodes_state'];

let fake;
let app;
let dataDir;
const realFetch = globalThis.fetch;
const baseNodes = kanvasAyProject(MAIN).nodes;
// Node buatan Ay: satu di baris scene pertama, satu di area aset, satu kelompok jauh di kanan.
const PLANTED = [
  { id: 'node_ay_1', type: 'image', x: 700, y: 20, width: 480, height: 270, title: 'Foto lokasi Ay' },
  { id: 'node_ay_2', type: 'text', x: 600, y: -1100, width: 360, height: 180, title: 'Catatan Ay' },
  { id: 'node_ay_3', type: 'group', x: 40000, y: 0, width: 900, height: 600, title: 'Grup Ay', hidden: true },
];

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const tidy = (projectId, route = '') => `/api/projects/${projectId}/canvas-tidy${route}`;
const projectFileOf = (projectId) => path.join(dataDir, 'projects', projectId, 'project.json');

function resetCanvas() {
  fake.state.nodes = structuredClone(baseNodes).map((node) => ({ parentId: null, ...node }));
  for (const node of PLANTED) fake.plant(structuredClone(node));
  fake.state.calls = [];
  fake.state.failWriteAt = null;
  fake.state.writeCount = 0;
}

const callNames = (from = 0) => fake.state.calls.slice(from).map((call) => call.name);

/** Keadaan canvas yang bisa dibandingkan antarjalan: node baru dikenali dari jenis, judul, dan induknya. */
function snapshot() {
  const known = new Set([...baseNodes.map((node) => node.id), ...PLANTED.map((node) => node.id)]);
  const byId = new Map(fake.state.nodes.map((node) => [node.id, node]));
  const keyOf = (node) => (known.has(node.id) ? node.id : `${node.type}:${node.title}:${node.parentId ? keyOf(byId.get(node.parentId)) : ''}`);
  return fake.state.nodes.map((node) => `${keyOf(node)}@${node.x},${node.y}`).sort();
}

async function preview(projectId) {
  const { status, data } = await api('POST', tidy(projectId, '/preview'));
  assert.equal(status, 200, JSON.stringify(data));
  return data.plan;
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-kanvas-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  for (const id of [MAIN, BUSY, ...Array.from({ length: FAIL_RUNS }, (_, k) => failId(k + 1))]) writeKanvasProject(dataDir, kanvasAyProject(id, canvasOf(id)).project);
  const noCanvas = kanvasAyProject(NO_CANVAS, canvasOf(NO_CANVAS)).project;
  noCanvas.settings.canvasId = null;
  writeKanvasProject(dataDir, noCanvas);
  const busy = JSON.parse(fs.readFileSync(projectFileOf(BUSY), 'utf8'));
  busy.scenes[1].panels[0].job = { id: 'jb_000000000001', status: 'running', nodeId: null, taskId: null };
  fs.writeFileSync(projectFileOf(BUSY), JSON.stringify(busy, null, 2));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  resetCanvas();
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let cleanSnapshot;
let cleanWrites;

test('tolok ukur 1-5 dan 7: pratinjau hanya membaca, jalan dengan konfirmasi menata canvas tanpa menyentuh node Ay', async () => {
  resetCanvas();
  const fileBefore = fs.readFileSync(projectFileOf(MAIN), 'utf8');
  const mtimeBefore = fs.statSync(projectFileOf(MAIN)).mtimeMs;
  const creditBefore = fake.state.credit;
  const plantedBefore = structuredClone(fake.state.nodes.filter((node) => node.id.startsWith('node_ay_')));

  // Tolok ukur 7: proyek dimuat dan dipratinjau tanpa project.json berubah.
  assert.equal((await api('GET', `/api/projects/${MAIN}`)).status, 200);
  const plan = await preview(MAIN);
  assert.equal(fs.statSync(projectFileOf(MAIN)).mtimeMs, mtimeBefore, 'project.json tidak ditulis selama Rapikan belum dipakai');
  assert.ok(!fs.existsSync(path.join(dataDir, 'canvas-ledger', `${canvasOf(MAIN)}.json`)), 'pratinjau tidak menulis buku node');

  // Tolok ukur 4: pratinjau hanya tool baca. (Proyek BUSY punya job yang dilanjutkan antrean generate di canvasnya sendiri.)
  const mainCalls = fake.state.calls.filter((call) => call.args.canvasId === canvasOf(MAIN)).map((call) => call.name);
  assert.deepEqual([...new Set(mainCalls)].sort(), [...READ_TOOLS].sort());
  assert.deepEqual(plan.fixed, ['Tidak ada yang dihapus.', 'Tanpa kredit Topview.']);
  assert.equal(plan.counts.used, 23);
  assert.equal(plan.counts.archive, 31);
  assert.equal(plan.counts.uploads, 1);
  assert.equal(plan.counts.cardUpdates, 2);
  assert.equal(plan.counts.unknown, 3);
  assert.deepEqual(plan.unknown.inside.map((item) => item.nodeId).sort(), ['node_ay_1', 'node_ay_2']);

  // Tanpa confirm atau dengan planSha lama: tidak ada panggilan tulis.
  const beforeErrors = fake.state.calls.length;
  assert.equal((await api('POST', tidy(MAIN), { planSha: plan.planSha })).status, 400);
  const changed = await api('POST', tidy(MAIN), { confirm: true, planSha: 'f'.repeat(64) });
  assert.equal(changed.status, 409);
  assert.equal(changed.data.code, 'plan-changed');
  assert.equal(changed.data.plan.planSha, plan.planSha, 'pratinjau baru ikut dikirim');
  assert.ok(!callNames(beforeErrors).some((name) => WRITE_TOOLS.has(name)));

  const runFrom = fake.state.calls.length;
  const { status, data } = await api('POST', tidy(MAIN), { confirm: true, planSha: plan.planSha });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.status, 'done');
  assert.equal(data.result.leftover, null);
  assert.equal(data.result.uploaded, 1);
  assert.equal(data.result.cardsUpdated, 2);
  assert.equal(data.result.labelsCreated, 14);
  cleanWrites = callNames(runFrom).filter((name) => WRITE_TOOLS.has(name)).length;
  cleanSnapshot = snapshot();

  // Tolok ukur 3: tanpa submit, hapus, atau sembunyikan; saldo sama.
  for (const name of FORBIDDEN) assert.equal(fake.callsTo(name).length, 0, name);
  assert.equal(fake.state.credit, creditBefore);

  // Tolok ukur 2: node Ay sama persis.
  assert.deepEqual(fake.state.nodes.filter((node) => node.id.startsWith('node_ay_')), plantedBefore);

  // Tolok ukur 1: tiap node di selnya, arsip di area arsip, tidak ada dua kotak bertingkat atas bersinggungan.
  const after = await preview(MAIN);
  assert.equal(after.empty, true, JSON.stringify(after.counts));
  const top = fake.state.nodes.filter((node) => !node.parentId);
  const touching = [];
  for (let i = 0; i < top.length; i += 1) for (let j = i + 1; j < top.length; j += 1) if (touches(top[i], top[j])) touching.push([top[i].id, top[j].id]);
  assert.deepEqual(touching, []);
  const byId = new Map(fake.state.nodes.map((node) => [node.id, node]));
  const archiveY = (12 + 3) * ROW;
  for (const item of after.archive) assert.ok(byId.get(item.nodeId).y >= archiveY, `${item.nodeId} di area arsip`);
  const uploaded = fake.state.nodes.find((node) => node.title === '01 Intro / Koridor');
  assert.deepEqual({ x: uploaded.x, y: uploaded.y }, { x: 0, y: 0 });
  for (const id of after.asset) assert.ok(byId.get(id).y + byId.get(id).height <= -150, `${id} di area aset`);
  const labels = fake.state.nodes.filter((node) => node.type === 'text' && !node.id.startsWith('node_ay_'));
  assert.equal(labels.length, 14);
  assert.equal(labels.find((node) => node.title === 'Aset').x, -392);
  assert.equal(labels.find((node) => node.title === '01 Intro').y, 0);
  assert.equal(labels.find((node) => node.title === 'Arsip NiteMovie').y, archiveY);

  // Tolok ukur 5 dan KN4.3: nodeId dan shortCode tetap; yang berubah hanya 1 gambar dan 2 kartu setelan.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const before = JSON.parse(fileBefore);
  const now = JSON.parse(fs.readFileSync(projectFileOf(MAIN), 'utf8'));
  const changes = [];
  const walk = (a, b, at) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[key], b[key], `${at}.${key}`);
      return;
    }
    changes.push(at);
  };
  walk(before, now, '');
  const allowed = [
    /^\.updatedAt$/,
    /^\.scenes\.0\.panels\.0\.images\.10\.(canvasId|nodeId)$/,
    /^\.assets\.\d\.updatedAt$/,
    /^\.assets\.\d\.outfits\.0\.topview\.[\w]+\.(primaryImageId|mediaNodeId|syncedAt)$/,
  ];
  assert.deepEqual(changes.filter((item) => !allowed.some((pattern) => pattern.test(item))), []);
  assert.equal(now.scenes[0].panels[0].images[10].nodeId, uploaded.id);
  assert.equal(changes.filter((item) => item.endsWith('.mediaNodeId')).length, 2);

  // KN4.5: log mulai dan selesai dengan angka per golongan dan lama waktu.
  const log = (await api('GET', `/api/projects/${MAIN}/log`)).data;
  const messages = (Array.isArray(log) ? log : log.entries || []).map((entry) => entry.message);
  assert.ok(messages.some((text) => /^Rapikan canvas mulai: 0 di baris scene, 15 di area aset, 1 diunggah, 2 kartu diperbarui, 31 diarsipkan, 3 tidak dikenal dibiarkan\.$/.test(text)), messages.join('\n'));
  assert.ok(messages.some((text) => /^Rapikan canvas selesai dalam [\d.]+ detik: .*31 diarsipkan/.test(text)));

  // Buku node: isian awal 54 node, ditambah node yang dibuat jalan ini; tanpa alamat unggah.
  const ledgerText = fs.readFileSync(path.join(dataDir, 'canvas-ledger', `${canvasOf(MAIN)}.json`), 'utf8');
  const ledger = JSON.parse(ledgerText);
  assert.equal(Object.values(ledger.nodes).filter((entry) => entry.source === 'seed').length, 54);
  assert.equal(Object.values(ledger.nodes).filter((entry) => entry.kind === 'label').length, 14);
  assert.ok(!/uploadUrl|unggah\.test|X-Amz-Signature/.test(ledgerText));

  // Tolok ukur 6 bagian kedua: jalan kedua tanpa perubahan proyek tidak memanggil tool tulis.
  const secondFrom = fake.state.calls.length;
  const second = await api('POST', tidy(MAIN), { confirm: true, planSha: after.planSha });
  assert.equal(second.status, 200);
  assert.equal(callNames(secondFrom).filter((name) => WRITE_TOOLS.has(name)).length, 0);
});

test('KN4.4: Kembalikan posisi memindah node ke posisi di jurnal; unggahan dan label tetap ada dan dilaporkan', async () => {
  const tidied = (await api('GET', tidy(MAIN))).data;
  assert.deepEqual(tidied.drift, { tidiedBefore: true, stale: false, reasons: [] }, 'KN6: sesudah Rapikan canvas sesuai proyek');
  const original = new Map([...baseNodes, ...PLANTED].map((node) => [node.id, node]));
  const labelsBefore = fake.state.nodes.filter((node) => node.type === 'text').length;
  assert.equal((await api('POST', tidy(MAIN, '/restore'), {})).status, 400, 'tanpa confirm');
  const { status, data } = await api('POST', tidy(MAIN, '/restore'), { confirm: true });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.restored, 45);
  assert.equal(data.kept.uploads.length, 1);
  assert.equal(data.kept.labels.length, 14);
  for (const node of fake.state.nodes) {
    if (!original.has(node.id) || node.parentId) continue;
    assert.deepEqual({ x: node.x, y: node.y }, { x: original.get(node.id).x, y: original.get(node.id).y }, node.id);
  }
  assert.equal(fake.state.nodes.filter((node) => node.type === 'text').length, labelsBefore);
  assert.equal(fake.callsTo('delete_topview_canvas_nodes').length, 0);
  const status2 = (await api('GET', tidy(MAIN))).data;
  assert.equal(status2.journal.status, 'restored');
  assert.deepEqual(status2.drift.reasons, ['Posisi dikembalikan ke sebelum Rapikan.']);
});

test('KN4.2: galat 400 tanpa canvas, 409 busy saat job aktif, 401 saat Topview belum tersambung', async () => {
  resetCanvas();
  let response = await api('POST', tidy(NO_CANVAS, '/preview'));
  assert.equal(response.status, 400);
  assert.match(response.data.error, /Canvas tujuan belum dipilih/);
  response = await api('POST', tidy(NO_CANVAS), { confirm: true, planSha: 'a'.repeat(64) });
  assert.equal(response.status, 400);

  const plan = await preview(BUSY);
  assert.match(plan.busy, /sedang dibuat/);
  response = await api('POST', tidy(BUSY), { confirm: true, planSha: plan.planSha });
  assert.equal(response.status, 409);
  assert.equal(response.data.code, 'busy');

  const authFile = path.join(dataDir, 'auth.json');
  const saved = fs.readFileSync(authFile, 'utf8');
  fs.writeFileSync(authFile, JSON.stringify({}));
  try {
    response = await api('POST', tidy(MAIN, '/preview'));
    assert.equal(response.status, 401);
    response = await api('POST', tidy(MAIN), { confirm: true, planSha: 'a'.repeat(64) });
    assert.equal(response.status, 401);
  } finally {
    fs.writeFileSync(authFile, saved);
  }
  assert.ok(!callNames().some((name) => WRITE_TOOLS.has(name)));
});

test('tolok ukur 6: gagal pada panggilan tulis ke-k untuk tiap k, lalu Lanjutkan, sama dengan jalan tanpa gagal', async (t) => {
  assert.ok(cleanWrites > 10 && cleanWrites <= FAIL_RUNS, `jumlah panggilan tulis jalan bersih ${cleanWrites}`);
  t.diagnostic(`panggilan tulis jalan bersih: ${cleanWrites}; diuji gagal di k = 1 sampai ${cleanWrites}`);
  for (let k = 1; k <= cleanWrites; k += 1) {
    const projectId = failId(k);
    resetCanvas();
    const plan = await preview(projectId);
    fake.state.failWriteAt = fake.state.writeCount + k;
    const failed = await api('POST', tidy(projectId), { confirm: true, planSha: plan.planSha });
    assert.equal(failed.status, 502, `k=${k}: ${JSON.stringify(failed.data)}`);
    const journal = (await api('GET', tidy(projectId))).data.journal;
    assert.equal(journal.status, 'failed', `k=${k}`);
    assert.ok(journal.failedStep, `k=${k}`);
    const resumed = await api('POST', tidy(projectId, '/resume'), { confirm: true });
    assert.equal(resumed.status, 200, `k=${k}: ${JSON.stringify(resumed.data)}`);
    assert.equal(resumed.data.result.leftover, null, `k=${k}`);
    assert.deepEqual(snapshot(), cleanSnapshot, `k=${k}: keadaan akhir berbeda dari jalan tanpa gagal`);
    const media = fake.state.nodes.filter((node) => node.title === '01 Intro / Koridor');
    assert.equal(media.length, 1, `k=${k}: gambar unggahan ganda`);
    assert.equal(fake.state.nodes.filter((node) => node.type === 'text').length, 14 + 1, `k=${k}: label ganda`);
  }
  const log = (await api('GET', `/api/projects/${failId(1)}/log`)).data;
  const messages = (Array.isArray(log) ? log : log.entries || []).map((entry) => entry.message);
  assert.ok(messages.some((text) => /^Rapikan canvas gagal di langkah "kartu": Gangguan tiruan/.test(text)), messages.join('\n'));
  for (const name of FORBIDDEN) assert.equal(fake.callsTo(name).length, 0, name);
});
