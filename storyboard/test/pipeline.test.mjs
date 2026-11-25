// Uji integrasi: server storyboard sungguhan + klien MCP sungguhan (SDK),
// melawan server MCP tiruan. Yang TIDAK tercakup: login OAuth dan jawaban
// asli Topview. Keduanya hanya bisa dibuktikan dengan akun Topview.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
// PNG 1x1 yang valid.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let fake;
let app;
let dataDir;
let mv; // id proyek berisi 10 scene Great To Grow
let blank; // id proyek kosong
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const inProject = (projectId, route = '') => `/api/projects/${projectId}${route}`;
const project = async (projectId = mv) => (await api('GET', inProject(projectId))).data;
const submits = () => fake.callsTo('submit_topview_canvas_generation_task');

async function panelOf(panelId, projectId = mv) {
  for (const scene of (await project(projectId)).scenes) {
    const panel = scene.panels.find((item) => item.id === panelId);
    if (panel) return panel;
  }
  throw new Error(`panel ${panelId} hilang`);
}

async function waitForPanel(panelId, predicate, label) {
  const deadline = Date.now() + 15_000;
  let panel;
  while (Date.now() < deadline) {
    panel = await panelOf(panelId);
    if (predicate(panel)) return panel;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Keadaan terakhir: ${JSON.stringify(panel.job)}`);
}

const done = (panel) => !panel.job && panel.images.length > 0;
const failed = (panel) => panel.job?.status === 'failed';

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-uji-'));
  // Token palsu: server tiruan tidak memeriksa isinya, tapi klien wajib mengirimnya.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';

  // Unduhan hasil memakai alamat HTTPS dari Topview. Di sini hanya alamat itu
  // yang dijawab lokal. Panggilan MCP tetap lewat jaringan ke server tiruan.
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) {
      return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    }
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
});

// ---------- Menu proyek ----------

test('menu proyek: mulai kosong, dengan tiga pilihan isi awal', async () => {
  const { data } = await api('GET', '/api/projects');
  assert.deepEqual(data.projects, []);
  assert.deepEqual(data.templates.map((item) => item.id), ['kosong', 'great-to-grow', 'claude']);
});

test('buat proyek dari Konsep Great To Grow: 10 scene, 12 panel', async () => {
  const created = await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' });
  assert.equal(created.status, 200);
  mv = created.data.projectId;
  assert.match(mv, /^pr_[0-9a-f]{12}$/);
  const data = await project();
  assert.equal(data.title, 'Great To Grow');
  assert.equal(data.scenes.length, 10);
  assert.equal(data.scenes.flatMap((scene) => scene.panels).length, 12);
  assert.match(data.settings.stylePrompt, /^Cinematic ultra-realistic/);
  // Daftar model belum pernah terbaca: cadangan GPT Image 2 (keputusan Ay 25 Nov 2026).
  assert.deepEqual([data.settings.model, data.settings.resolution, data.settings.quality], ['gpt-image-2', '1K', 'medium']);
});

test('buat proyek kosong: tanpa scene, tanpa gaya, pengaturan terpisah', async () => {
  const created = await api('POST', '/api/projects', { title: '  Proyek kedua  ' });
  blank = created.data.projectId;
  const data = await project(blank);
  assert.equal(data.title, 'Proyek kedua');
  assert.deepEqual(data.scenes, []);
  assert.equal(data.settings.stylePrompt, '');

  const { data: list } = await api('GET', '/api/projects');
  assert.equal(list.projects.length, 2);
  const summary = list.projects.find((item) => item.id === mv);
  assert.deepEqual(
    { sceneCount: summary.sceneCount, panelCount: summary.panelCount, imageCount: summary.imageCount, coverFile: summary.coverFile },
    { sceneCount: 10, panelCount: 12, imageCount: 0, coverFile: null },
  );
});

test('nama proyek kosong dan isi awal tak dikenal ditolak', async () => {
  assert.equal((await api('POST', '/api/projects', { title: '   ' })).status, 400);
  assert.equal((await api('POST', '/api/projects', { title: 'X', template: 'tidak-ada' })).status, 400);
  assert.equal((await api('GET', '/api/projects')).data.projects.length, 2);
});

test('proyek terpisah: isi satu proyek tidak bisa dijangkau lewat proyek lain', async () => {
  const [scene] = (await project()).scenes;
  const panelId = scene.panels[0].id;
  assert.equal((await api('PATCH', inProject(blank, `/panels/${panelId}`), { prompt: 'bocor' })).status, 404);
  assert.equal((await api('PATCH', inProject(blank, `/scenes/${scene.id}`), { title: 'bocor' })).status, 404);
  assert.equal((await api('POST', inProject(blank, '/generate/preview'), { panelIds: [panelId] })).status, 404);
  assert.notEqual((await panelOf(panelId)).prompt, 'bocor');
});

test('id proyek yang tidak sah atau tidak ada dijawab 404', async () => {
  assert.equal((await api('GET', '/api/projects/pr_000000000000')).status, 404);
  assert.equal((await api('GET', '/api/projects/..%2F..%2Fauth')).status, 404);
  const outside = await realFetch(`${BASE}/images/..%2F..%2Fauth.json/x`);
  assert.equal(outside.status, 400);
});

// ---------- Topview dan generate ----------

test('status: terhubung dan saldo terbaca dari teks JSON', async () => {
  const { data } = await api('GET', '/api/topview/status');
  assert.deepEqual(data, { connected: true, credit: 10 });
  assert.equal(fake.state.authHeaders.at(-1), 'Bearer token-uji');
});

test('generate ditolak sebelum canvas dipilih, tanpa submit ke Topview', async () => {
  const [scene] = (await project()).scenes;
  const { status, data } = await api('POST', inProject(mv, '/generate'), { panelIds: [scene.panels[0].id] });
  assert.equal(status, 400);
  assert.match(data.error, /Canvas tujuan belum dipilih/);
  assert.equal(submits().length, 0);
});

test('canvas: dibuat untuk satu proyek, proyek lain tidak ikut berubah', async () => {
  const list = await api('GET', '/api/topview/canvases');
  assert.equal(list.data.canvases[0].name, 'Canvas lama');
  const created = await api('POST', inProject(mv, '/canvases'), { name: 'Great To Grow' });
  assert.equal(created.status, 200);
  const { settings } = await project();
  assert.equal(settings.canvasId, created.data.canvasId);
  assert.equal(settings.canvasName, 'Great To Grow');
  assert.equal((await project(blank)).settings.canvasId, null);
});

test('model: daftar dari Topview diteruskan dengan pilihan parameternya', async () => {
  const { data } = await api('GET', inProject(mv, '/models'));
  const seedream = data.models.find((item) => item.model === 'seedream-5.5');
  assert.deepEqual(seedream.enums.resolution, ['1K', '2K']);
  assert.deepEqual(seedream.defaults, { resolution: '1K' });
  // Proyek tanpa canvas belum bisa membaca daftar model.
  assert.equal((await api('GET', inProject(blank, '/models'))).status, 400);
});

test('preview: rencana, biaya, dan saldo tampil tanpa memakai kredit', async () => {
  const [scene] = (await project()).scenes;
  const { status, data } = await api('POST', inProject(mv, '/generate/preview'), { panelIds: [scene.panels[0].id] });
  assert.equal(status, 200);
  assert.equal(data.readyCount, 1);
  assert.equal(data.total, 0.2);
  assert.equal(data.balance, 10);
  assert.deepEqual(data.items[0].parameters, { aspectRatio: '16:9', resolution: '1K', quality: 'medium' });
  assert.equal(data.items[0].modelName, 'GPT Image 2');
  const [estimate] = fake.callsTo('topview_estimate_task_credits');
  assert.deepEqual(
    [estimate.args.req.taskType, estimate.args.req.model, estimate.args.req.resolution, estimate.args.req.quality],
    ['text_to_image', 'gpt-image-2', '1K', 'medium'],
  );
  assert.match(data.items[0].prompt, /^Low-angle tracking shot[\s\S]+No text, no captions, no logos, no watermark\.$/);
  assert.equal(submits().length, 0);
});

test('generate satu panel: kirim, pantau, unduh, tersimpan di folder proyeknya', async () => {
  const [scene] = (await project()).scenes;
  const panelId = scene.panels[0].id;
  const sent = await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  assert.equal(sent.status, 200);

  const panel = await waitForPanel(panelId, done, 'gambar pertama selesai');
  const [image] = panel.images;
  assert.equal(panel.activeImageId, image.id);
  assert.equal(image.modelName, 'GPT Image 2');
  assert.deepEqual(image.parameters, { aspectRatio: '16:9', resolution: '1K', quality: 'medium' });
  assert.ok(image.nodeId.startsWith('node_gen_'));
  assert.deepEqual(fs.readFileSync(path.join(dataDir, 'projects', mv, 'images', image.file)), PNG);

  const served = await realFetch(`${BASE}/images/${mv}/${image.file}`);
  assert.equal(served.headers.get('content-type'), 'image/png');
  // Berkas yang sama tidak terlayani lewat alamat proyek lain.
  assert.equal((await realFetch(`${BASE}/images/${blank}/${image.file}`)).status, 404);

  const [submit] = submits();
  assert.equal(submit.args.mediaType, 'image');
  assert.equal(submit.args.taskType, 'text_to_image');
  assert.equal(submit.args.model, 'gpt-image-2');
  assert.deepEqual(submit.args.layout, { x: 0, y: 0, width: 480, height: 270 });
  assert.equal('expectedRevision' in submit.args, false);
});

test('generate ulang panel yang sama: versi kedua, kartu Canvas tidak menumpuk', async () => {
  const [scene] = (await project()).scenes;
  const panelId = scene.panels[0].id;
  await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  const panel = await waitForPanel(panelId, (item) => !item.job && item.images.length === 2, 'versi kedua selesai');
  assert.equal(panel.activeImageId, panel.images[1].id);
  assert.deepEqual(submits()[1].args.layout, { x: 512, y: 0, width: 480, height: 270 });
});

test('generate tiga panel sekaligus: semua selesai, satu baris scene, tanpa tumpang tindih', async () => {
  const scenes = (await project()).scenes;
  const index = scenes.findIndex((scene) => scene.panels.length === 3);
  const ids = scenes[index].panels.map((panel) => panel.id);
  const before = submits().length;
  await api('POST', inProject(mv, '/generate'), { panelIds: ids });
  for (const id of ids) await waitForPanel(id, done, 'panel batch selesai');

  const layouts = submits()
    .slice(before)
    .map((call) => call.args.layout);
  assert.equal(layouts.length, 3);
  assert.ok(layouts.every((layout) => layout.y === index * 630));
  assert.deepEqual(layouts.map((layout) => layout.x).sort((a, b) => a - b), [0, 512, 1024]);
  const commandIds = submits().map((call) => call.args.commandId);
  assert.equal(new Set(commandIds).size, commandIds.length);
});

test('Topview gagal membuat gambar: panel menampilkan sebabnya, tidak ada gambar palsu', async () => {
  const scene = (await project()).scenes[1];
  const panelId = scene.panels[0].id;
  await api('PATCH', inProject(mv, `/panels/${panelId}`), { prompt: 'Adegan GAGAL untuk uji.' });
  await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  const panel = await waitForPanel(panelId, failed, 'job gagal');
  assert.equal(panel.job.stage, 'generate');
  assert.equal(panel.job.error, 'Konten ditolak oleh model');
  assert.equal(panel.images.length, 0);

  // Job gagal di tahap generate tidak punya hasil untuk dilanjutkan.
  const resume = await api('POST', inProject(mv, `/panels/${panelId}/resume`));
  assert.equal(resume.status, 400);
});

test('capabilityVersion kedaluwarsa: ambil ulang lalu kirim lagi dengan commandId baru', async () => {
  const scene = (await project()).scenes[2];
  const panelId = scene.panels[0].id;
  fake.state.capabilityVersion = `sha256:${'b'.repeat(64)}`;
  const before = submits().length;
  // Preview dan enqueue masih memakai daftar model dari cache (versi lama).
  await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  await waitForPanel(panelId, done, 'gambar selesai setelah versi diperbarui');
  const attempts = submits().slice(before);
  assert.equal(attempts.length, 2);
  assert.notEqual(attempts[0].args.capabilityVersion, attempts[1].args.capabilityVersion);
  assert.notEqual(attempts[0].args.commandId, attempts[1].args.commandId);
});

test('unduhan gagal: bisa dilanjutkan tanpa memesan gambar baru', async () => {
  const scene = (await project()).scenes[3];
  const panelId = scene.panels[0].id;
  fake.state.downloadFailuresLeft = 1;
  await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  const stuck = await waitForPanel(panelId, failed, 'job gagal di unduhan');
  assert.equal(stuck.job.stage, 'download');
  assert.ok(stuck.job.nodeId);

  const submitsBefore = submits().length;
  const creditBefore = fake.state.credit;
  const resume = await api('POST', inProject(mv, `/panels/${panelId}/resume`));
  assert.equal(resume.status, 200);
  const panel = await waitForPanel(panelId, done, 'gambar selesai setelah dilanjutkan');
  assert.equal(panel.images.length, 1);
  assert.equal(submits().length, submitsBefore);
  assert.equal(fake.state.credit, creditBefore);
});

test('prompt kosong dan panel ganda ditolak sebelum ada submit', async () => {
  const scene = (await project()).scenes[5];
  const panelId = scene.panels[0].id;
  await api('PATCH', inProject(mv, `/panels/${panelId}`), { prompt: '   ' });
  const before = submits().length;
  const empty = await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  assert.equal(empty.status, 400);
  assert.match(empty.data.error, /Prompt panel masih kosong/);
  const twice = await api('POST', inProject(mv, '/generate'), { panelIds: [panelId, panelId] });
  assert.equal(twice.status, 400);
  assert.equal(submits().length, before);
});

test('rasio panel yang tidak didukung model dilaporkan di preview', async () => {
  const scene = (await project()).scenes[6];
  const panelId = scene.panels[0].id;
  await api('PATCH', inProject(mv, `/panels/${panelId}`), { aspectRatio: '21:9' });
  const { data } = await api('POST', inProject(mv, '/generate/preview'), { panelIds: [panelId] });
  assert.equal(data.readyCount, 0);
  assert.match(data.items[0].problems[0], /Rasio 21:9 tidak tersedia/);
});

test('hapus gambar: keluar dari proyek, berkas pindah ke trash proyek itu', async () => {
  const [scene] = (await project()).scenes;
  const panel = scene.panels[0];
  const [first, second] = panel.images;
  const removed = await api('DELETE', inProject(mv, `/panels/${panel.id}/images/${second.id}`));
  assert.equal(removed.status, 200);
  const after = await panelOf(panel.id);
  assert.deepEqual(after.images.map((image) => image.id), [first.id]);
  assert.equal(after.activeImageId, first.id);
  assert.equal(fs.existsSync(path.join(dataDir, 'projects', mv, 'images', second.file)), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'projects', mv, 'trash', second.file)), true);
});

test('saldo ikut turun sesuai jumlah gambar yang dipesan', async () => {
  const { data } = await api('GET', '/api/topview/status');
  const ordered = new Set(submits().map((call) => call.args.commandId)).size;
  // Satu submit ditolak karena capabilityVersion kedaluwarsa, jadi tidak memotong kredit.
  assert.equal(data.credit, Math.round((10 - (ordered - 1) * 0.2) * 100) / 100);
});

test('menu proyek memuat jumlah gambar dan sampul; log tiap proyek terpisah', async () => {
  const { data } = await api('GET', '/api/projects');
  const summary = data.projects.find((item) => item.id === mv);
  assert.equal(summary.imageCount, 6);
  assert.match(summary.coverFile, /^img_[0-9a-f]{12}\.png$/);
  assert.equal(data.projects.find((item) => item.id === blank).imageCount, 0);

  const mvLog = (await api('GET', inProject(mv, '/log'))).data;
  const blankLog = (await api('GET', inProject(blank, '/log'))).data;
  assert.ok(mvLog.some((entry) => /gambar tersimpan/.test(entry.message)));
  assert.ok(!blankLog.some((entry) => /gambar tersimpan|antrean generate/.test(entry.message)));
  assert.ok(blankLog.some((entry) => /Proyek "Proyek kedua" dibuat/.test(entry.message)));
});

// ---------- Hapus proyek ----------

test('proyek yang sedang membuat gambar tidak bisa dihapus', async () => {
  const scene = (await project()).scenes[7];
  const panelId = scene.panels[0].id;
  fake.state.pollsUntilDone = 100_000;
  await api('POST', inProject(mv, '/generate'), { panelIds: [panelId] });
  await waitForPanel(panelId, (panel) => panel.job?.status === 'running', 'job berjalan');
  const refused = await api('DELETE', inProject(mv));
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /masih punya gambar atau klip yang sedang dibuat/);
  fake.state.pollsUntilDone = 2;
  await waitForPanel(panelId, done, 'job selesai');
  assert.equal((await api('GET', inProject(mv))).status, 200);
});

test('hapus proyek: hilang dari menu, foldernya dipindah ke trash-projects', async () => {
  const removed = await api('DELETE', inProject(blank));
  assert.equal(removed.status, 200);
  assert.equal((await api('GET', inProject(blank))).status, 404);
  const { data } = await api('GET', '/api/projects');
  assert.deepEqual(data.projects.map((item) => item.id), [mv]);
  assert.equal(fs.existsSync(path.join(dataDir, 'projects', blank)), false);
  const kept = fs.readdirSync(path.join(dataDir, 'trash-projects'));
  assert.equal(kept.length, 1);
  assert.ok(kept[0].startsWith(`${blank}_`));
  assert.ok(fs.existsSync(path.join(dataDir, 'trash-projects', kept[0], 'project.json')));
});

test('project.json di disk memuat hasil yang sama dengan API', async () => {
  await app.stop();
  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects', mv, 'project.json'), 'utf8'));
  assert.equal(onDisk.id, mv);
  const images = onDisk.scenes.flatMap((scene) => scene.panels.flatMap((panel) => panel.images));
  assert.equal(images.length, 7);
  for (const image of images) assert.ok(fs.existsSync(path.join(dataDir, 'projects', mv, 'images', image.file)));
});
