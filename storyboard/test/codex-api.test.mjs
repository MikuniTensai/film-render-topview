// Model panel "codex": server storyboard sungguhan, Codex tiruan (test/fake-codex.mjs), Topview tiruan.
// Tidak ada Codex asli, tidak ada jatah Codex Ay, tidak ada kredit Topview.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { isAlive } from './claude-helper.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Job Codex yang berjalan saat aplikasi ditutup: ditulis ke disk sebelum server mulai.
const STALE_ID = 'pr_888888888888';
const STALE_PANEL = 'pn_888888888888';

let fake;
let app;
let dataDir;
let codexHome;
let codexLog;
let projectId;
let scene;
let panelId;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '', id = projectId) => `/api/projects/${id}${route}`;
const project = async (id = projectId) => (await api('GET', inProject('', id))).data;
const panelOf = async (id = panelId, pid = projectId) => (await project(pid)).scenes.flatMap((item) => item.panels).find((item) => item.id === id);
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job ?? last)}`);
}
const calls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const toolCount = (name) => fake.callsTo(name).length;

function setMode(mode, extra = {}) {
  process.env.FAKE_CODEX_MODE = mode;
  for (const [key, value] of Object.entries(extra)) process.env[key] = value;
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-uji-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  const staleDir = path.join(dataDir, 'projects', STALE_ID);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(
    path.join(staleDir, 'project.json'),
    JSON.stringify({
      id: STALE_ID, version: 5, title: 'Codex terputus', createdAt: '2026-11-25T00:00:00.000Z', updatedAt: '2026-11-25T00:00:00.000Z', brief: null, assets: [],
      settings: { canvasId: null, canvasName: null, model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '', songDurationSec: null, videoModel: null },
      scenes: [{
        id: 'sc_888888888888', title: 'Intro', concept: '', lyrics: '', note: '', styleOverride: '', draft: null, clips: [],
        panels: [{
          id: STALE_PANEL, title: 'Panel 1', prompt: 'x', aspectRatio: null, images: [], activeImageId: null, assetIds: [], model: 'codex',
          job: { engine: 'codex', status: 'running', model: 'codex', modelName: 'Codex', taskType: 'text_to_image', parameters: { aspectRatio: '16:9' }, prompt: 'x', attachments: [], assetIds: [] },
        }],
      }],
    }),
  );

  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.CODEX_HOME = codexHome;
  process.env.FAKE_CODEX_LOG = codexLog;
  setMode('success');
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: tes ini hanya memakai Codex tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.ok(!process.env.CODEX_HOME.startsWith(path.join(os.homedir(), '.codex')));
});

test('job Codex yang berjalan saat aplikasi ditutup ditandai gagal saat server mulai', async () => {
  const panel = await panelOf(STALE_PANEL, STALE_ID);
  assert.equal(panel.job.status, 'failed');
  assert.equal(panel.job.errorCode, 'interrupted');
  assert.equal(calls().length, 0);
});

test('persiapan: proyek, canvas, aset Karakter bergambar dan detail wajah, panel bermodel codex', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  const asset = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris', description: 'Rambut pendek, kemeja putih.' })).data.asset;
  for (const kind of ['images', 'faces']) {
    const response = await realFetch(`${BASE}${inProject(`/assets/${asset.id}/${kind}`)}?name=acuan.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
    assert.equal(response.status, 200);
  }
  scene = (await project()).scenes[0];
  panelId = scene.panels[0].id;
  const patch = await api('PATCH', inProject(`/panels/${panelId}`), { model: 'codex', prompt: `@{${asset.id}} berdiri di panggung kantor.` });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.panel.model, 'codex');
  assert.deepEqual(patch.data.panel.assetIds, [asset.id]);
});

test('pratinjau Codex: tanpa perkiraan kredit Topview, prompt dengan sebutan @ dan dua lampiran', async () => {
  const estimates = toolCount('topview_estimate_task_credits');
  const { status, data } = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.equal(status, 200);
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.equal(item.engine, 'codex');
  assert.equal(item.modelName, 'Codex');
  assert.equal(item.estimate, null);
  assert.equal(item.inputs.length, 2); // gambar utama + detail wajah
  // Daftar acuan bernama di awal prompt gambar (kontrak-aset.md 10.7), lalu prompt panel.
  assert.match(item.composedPrompt, /^Reference images, in attachment order:\n1\. <<@image1>> is Afris: main character reference\.\n2\. <<@image2>> is a face close-up of Afris, the same person as <<@image1>>\.\n.+\n\n<<@image1>> berdiri di panggung kantor\./);
  assert.match(item.prompt, /image_gen/);
  assert.match(item.prompt, /Aspect ratio: 16:9 \(landscape\)/);
  assert.equal(data.balance, null);
  assert.equal(toolCount('topview_estimate_task_credits'), estimates);
  assert.equal(calls().length, 0, 'pratinjau tidak menjalankan codex exec');
});

test('generate Codex: flag exec, folder job sementara, gambar tersimpan sebagai gambar panel tanpa kredit', async () => {
  const submits = toolCount('submit_topview_canvas_generation_task');
  const creditLogs = toolCount('topview_list_credit_logs');
  const { status, data } = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(status, 200);
  assert.equal(data.queued, 1);
  const panel = await waitFor(panelOf, (item) => !item.job && item.images.length === 1, 'gambar Codex tersimpan');
  const image = panel.images[0];
  assert.equal(panel.activeImageId, image.id);
  assert.equal(image.model, 'codex');
  assert.deepEqual(image.cost, { quota: 'codex', estimate: null, actual: null });
  assert.deepEqual(image.parameters, { aspectRatio: '16:9' });
  assert.equal(image.taskType, 'image_edit');
  assert.deepEqual(fs.readFileSync(path.join(dataDir, 'projects', projectId, 'images', image.file)), PNG);
  assert.equal(toolCount('submit_topview_canvas_generation_task'), submits);
  assert.equal(toolCount('topview_list_credit_logs'), creditLogs, 'log kredit Topview tidak dipanggil');

  const [call] = calls();
  const flag = (name) => call.argv[call.argv.indexOf(name) + 1];
  assert.equal(call.argv[0], 'exec');
  for (const name of ['--json', '--skip-git-repo-check']) assert.ok(call.argv.includes(name), name);
  assert.equal(flag('--sandbox'), 'workspace-write');
  const jobDir = flag('--cd');
  // process.cwd() di proses Codex tiruan sudah mengikuti tautan, sedangkan --cd membawa path apa adanya:
  // di macOS folder sementara ada di /var, tautan ke /private/var. Folder job sudah dibuang, jadi induknya yang di-resolve.
  assert.equal(call.cwd, path.join(fs.realpathSync(path.dirname(jobDir)), path.basename(jobDir)));
  assert.equal(path.dirname(jobDir), os.tmpdir());
  assert.ok(!jobDir.startsWith(dataDir), 'folder kerja Codex bukan folder data proyek');
  assert.ok(!fs.existsSync(jobDir), 'folder job sementara dibuang setelah gambar dibaca');
  assert.equal(path.dirname(flag('--output-last-message')), jobDir);
  assert.equal(call.images.length, 2);
  for (const file of call.images) assert.equal(path.dirname(file), path.join(dataDir, 'projects', projectId, 'assets'));
  // path.join, bukan "/": di Windows pemisahnya "\\" dan server menyusun path ini dengan path.join juga.
  assert.ok(call.stdin.includes(`at exactly this path: ${path.join(jobDir, 'hasil.png')}`), call.stdin);
  assert.match(call.stdin, /1\. <<@image1>> is Afris: main character reference\./);
  assert.match(call.stdin, /2\. <<@image2>> is a face close-up of Afris, the same person as <<@image1>>\./);
  assert.match(call.stdin, /a plain name in the prompt means that same person/);
});

test('cadangan: gambar hanya ada di $CODEX_HOME/generated_images/<thread_id>/ tetap diambil', async () => {
  setMode('home');
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  const panel = await waitFor(panelOf, (item) => !item.job && item.images.length === 2, 'gambar dari folder Codex');
  assert.equal(panel.images[1].model, 'codex');

  // Tanpa thread_id: exec-*.png terbaru di generated_images/ yang dibuat setelah job mulai.
  setMode('home-nothread');
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  const again = await waitFor(panelOf, (item) => !item.job && item.images.length === 3, 'gambar baru tanpa thread_id');
  assert.equal(again.images[2].bytes, PNG.length);
  setMode('success');
});

test('batas 5 gambar acuan image_gen: detail wajah dipangkas, lebih dari 5 aset bergambar ditolak', async () => {
  const data = await project();
  const afris = data.assets[0];
  const upload = (assetId, kind) =>
    realFetch(`${BASE}${inProject(`/assets/${assetId}/${kind}`)}?name=a.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  for (let i = 0; i < 3; i += 1) await upload(afris.id, 'faces'); // Afris: utama + 4 wajah (batas wajah per karakter)
  const fara = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Fara' })).data.asset;
  await upload(fara.id, 'images');
  await upload(fara.id, 'faces');
  const prompt = (await panelOf()).prompt;
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt: `${prompt} @{${fara.id}}` });
  // 2 gambar utama + 5 wajah = 7; tempat 3 wajah dibagi bergilir: Afris 2, Fara 1.
  let item = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0];
  assert.equal(item.inputs.length, 5);
  assert.equal(item.droppedFaces, 2);
  assert.equal(item.referenceMax, 5);
  assert.deepEqual(item.problems, []);
  // Catatan detail wajah dihitung dialog dari droppedFaces (aset.js referenceNotice), tidak dobel di notes.
  assert.deepEqual(item.notes, []);
  assert.deepEqual(item.references.map((ref) => ref.faceNodeIds.length), [2, 1]);

  const extra = [];
  for (let i = 0; i < 5; i += 1) {
    const asset = (await api('POST', inProject('/assets'), { kind: 'prop', name: `Benda ${i}` })).data.asset;
    await realFetch(`${BASE}${inProject(`/assets/${asset.id}/images`)}?name=b.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
    extra.push(asset.id);
  }
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt: `${prompt} @{${fara.id}} ${extra.join(' ').replace(/as_\w+/g, (id) => `@{${id}}`)}` });
  item = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0];
  assert.match(item.problems[0], /7 aset bergambar, Codex \(image_gen\) menerima paling banyak 5/);
  await api('PATCH', inProject(`/panels/${panelId}`), { prompt });
  assert.equal((await panelOf()).assetIds.length, 1, 'sebutan dibuang, aset tambahan ikut lepas dari panel');
});

test('batas pemakaian: job gagal dengan pesan Codex dikutip, tanpa coba ulang', async () => {
  setMode('usage-limit');
  const before = calls().length;
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  const panel = await waitFor(panelOf, (item) => item.job?.status === 'failed', 'gagal limit');
  assert.equal(panel.job.stage, 'codex');
  assert.equal(panel.job.errorCode, 'usage-limit');
  assert.match(panel.job.error, /^Jatah Codex sedang habis/);
  assert.match(panel.job.error, /Pesan Codex: ".*usage limit.*9:41 PM/);
  assert.equal(calls().length, before + 1);
  assert.equal(panel.images.length, 3);
});

test('login kedaluwarsa saat exec dan selesai tanpa gambar: pesan jelas per kasus', async () => {
  setMode('unauthorized');
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  let panel = await waitFor(panelOf, (item) => item.job?.status === 'failed' && item.job.errorCode === 'not-logged-in', 'gagal login');
  assert.match(panel.job.error, /codex login/);

  setMode('no-image');
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  panel = await waitFor(panelOf, (item) => item.job?.status === 'failed' && item.job.errorCode === 'no-image', 'tanpa gambar');
  assert.match(panel.job.error, /^Codex selesai tanpa gambar\. Pesan Codex: "Tool image_gen tidak tersedia/);
  setMode('success');
});

test('belum login atau Codex tidak terpasang: ditahan di pratinjau dan kirim ditolak tanpa exec', async () => {
  const before = calls().length;
  process.env.FAKE_CODEX_AUTH = 'logged-out';
  let preview = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.match(preview.data.items[0].problems[0], /Codex belum login/);
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 400);
  delete process.env.FAKE_CODEX_AUTH;

  process.env.STORYBOARD_CODEX_BIN = path.join(codexHome, 'tidak-ada-codex');
  preview = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.match(preview.data.items[0].problems[0], /Codex CLI tidak ditemukan/);
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  assert.equal(calls().length, before);
});

test('hentikan Codex yang sedang berjalan: proses dimatikan, panel kembali tanpa job', async () => {
  setMode('slow', { FAKE_CODEX_DELAY_MS: '10000' });
  const before = calls().length;
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  await waitFor(() => calls(), (list) => list.length === before + 1, 'exec mulai');
  const panel = await waitFor(panelOf, (item) => item.job?.status === 'running', 'berjalan');
  assert.equal(panel.job.engine, 'codex');
  const pid = calls().at(-1).pid;
  const { status } = await api('POST', inProject(`/panels/${panelId}/cancel`));
  assert.equal(status, 200);
  const after = await panelOf();
  assert.equal(after.job, null);
  assert.equal(after.images.length, 3);
  await waitFor(async () => isAlive(pid), (alive) => !alive, 'proses Codex tiruan berhenti');
  setMode('success');
});

test('frame klip dari gambar Codex: pratinjau tidak menulis ke canvas, diunggah sekali saat klip dikirim', async () => {
  const image = (await panelOf()).images[0];
  const newClip = async () => {
    const id = (await api('POST', inProject(`/scenes/${scene.id}/clips`), {})).data.clipId;
    await api('PATCH', inProject(`/clips/${id}`), { prompt: 'She turns.', startFrame: { panelId, imageId: image.id }, params: { duration: 4, resolution: 480 } });
    return id;
  };
  const clipOf = async (id) => (await project()).scenes.flatMap((item) => item.clips).find((item) => item.id === id);
  const uploads = toolCount('prepare_topview_canvas_media_upload');
  const nodes = toolCount('create_topview_canvas_media_node');
  const clipId = await newClip();

  const { status, data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal(status, 200, JSON.stringify(data));
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.inputs[0], { role: 'start_frame', source: { kind: 'codex_upload', panelId, imageId: image.id } });
  assert.ok(item.notes.some((note) => /buatan Codex diunggah ke canvas Topview saat klip dikirim/.test(note)), item.notes.join());
  assert.equal(toolCount('prepare_topview_canvas_media_upload'), uploads, 'pratinjau tidak mengunggah');
  assert.equal(toolCount('create_topview_canvas_media_node'), nodes, 'pratinjau tidak membuat node');
  assert.equal((await panelOf()).images[0].nodeId ?? null, null);

  const sent = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const stored = (await panelOf()).images[0];
  assert.equal(stored.canvasId, 'canvas_lama');
  assert.match(stored.nodeId, /^node_media_/);
  assert.equal(toolCount('prepare_topview_canvas_media_upload'), uploads + 1);
  const job = (await clipOf(clipId)).job;
  assert.equal(job.inputs[0].role, 'start_frame');
  assert.deepEqual(job.inputs[0].source, { kind: 'canvas_node', nodeId: stored.nodeId });

  // Klip berikutnya memakai node yang tersimpan: pratinjau langsung canvas_node, kirim tanpa unggah ulang.
  const second = await newClip();
  const again = await api('POST', inProject('/video/preview'), { clipIds: [second] });
  assert.deepEqual(again.data.items[0].inputs[0].source, { kind: 'canvas_node', nodeId: stored.nodeId });
  const sentAgain = await api('POST', inProject('/video/generate'), { clipIds: [second], previewId: again.data.previewId });
  assert.equal(sentAgain.status, 200, JSON.stringify(sentAgain.data));
  assert.equal(toolCount('prepare_topview_canvas_media_upload'), uploads + 1, 'tidak diunggah ulang');
});

test('Topview belum tersambung: pratinjau dan generate panel Codex tetap jalan', async () => {
  await api('POST', '/api/topview/logout');
  const before = (await panelOf()).images.length;
  const preview = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.deepEqual(preview.data.items[0].problems, []);
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  await waitFor(panelOf, (item) => !item.job && item.images.length === before + 1, 'gambar Codex tanpa Topview');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
});
