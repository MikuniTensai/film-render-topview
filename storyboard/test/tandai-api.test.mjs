// Tandai, paket TD3 (docs/kontrak-tandai.md bagian 3.3 sampai 7): kirim, antrean, tempel, simpan versi baru, keputusan,
// batal, hapus. Server sungguhan dan Codex tiruan (test/fake-codex.mjs). Tidak ada Codex asli dan tidak ada Topview.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';
import { isAlive } from './claude-helper.mjs';
import { decodePng, encodePng } from '../server/png.mjs';
import { UNSUPPORTED } from './fixtures/png-uji.mjs';
import { JPEG, ayLikeV9, changedOutside, listing, seedMarkProject, solid, writeProject } from './fixtures/tandai-proyek.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000002';
// Proyek berbentuk data Ay yang tidak pernah disentuh tes: harus tetap sama sampai akhir.
const PURE_ID = 'pr_7a0da1000003';
// Job tandai yang berjalan saat aplikasi ditutup: ditulis ke disk sebelum server mulai.
const STALE_ID = 'pr_7a0da1000004';
const STALE_PANEL = 'pn_7a0da1000004';
const BOX = { x: 100, y: 80, side: 120 };
const COLOR = [200, 50, 10];

let app;
let dataDir;
let codexHome;
let codexLog;
let seed;
let pureDir;
let pureText;
let pureListing;
let first; // versi hasil tandai pertama
let second; // versi hasil tandai dari versi pertama

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '', id = ID) => `/api/projects/${id}${route}`;
const marksRoute = (tail, panel = seed.intro) => inProject(`/panels/${panel.id}/marks${tail}`);
const project = async (id = ID) => (await api('GET', inProject('', id))).data;
const panelOf = async (panel = seed.intro, id = ID) => (await project(id)).scenes.flatMap((scene) => scene.panels).find((item) => item.id === panel.id);
const file = (...rest) => path.join(seed.dir, ...rest);
const sha = (name) => crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex');
const calls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const marksDir = () => (fs.existsSync(file('marks')) ? fs.readdirSync(file('marks')).sort() : []);

function codex(mode, { delay = null, result = 'hasil-1254.png' } = {}) {
  process.env.FAKE_CODEX_MODE = mode;
  process.env.FAKE_CODEX_RESULT = path.join(codexHome, result);
  if (delay) process.env.FAKE_CODEX_DELAY_MS = String(delay);
}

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

const payload = (mark = {}, imageId = seed.images.source.id) => ({ imageId, marks: [{ box: BOX, assetId: seed.members.afris.id, ...mark }] });

/** Pratinjau lalu kirim dengan planSha-nya, seperti layar. */
async function send(mark = {}, { panel = seed.intro, imageId = seed.images.source.id } = {}) {
  const body = payload(mark, imageId);
  const preview = await api('POST', marksRoute('/preview', panel), body);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.deepEqual(preview.data.plan.problems, []);
  return api('POST', marksRoute('', panel), { ...body, confirm: true, planSha: preview.data.plan.planSha });
}

/** Kirim lalu tunggu versi barunya masuk. */
async function mark(options, target = {}) {
  const panel = target.panel || seed.intro;
  const count = (await panelOf(panel)).images.length;
  const sent = await send(options, target);
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const done = await waitFor(() => panelOf(panel), (item) => !item.job && item.images.length === count + 1, 'versi hasil tandai');
  return { panel: done, image: done.images.at(-1), job: sent.data.job };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-api-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-api-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  seed = seedMarkProject(dataDir, ID);
  pureDir = writeProject(dataDir, ayLikeV9(PURE_ID));
  pureText = fs.readFileSync(path.join(pureDir, 'project.json'), 'utf8');
  pureListing = listing(pureDir);

  const staleDir = path.join(dataDir, 'projects', STALE_ID);
  fs.mkdirSync(staleDir, { recursive: true });
  fs.writeFileSync(
    path.join(staleDir, 'project.json'),
    JSON.stringify({
      id: STALE_ID, version: 5, title: 'Tandai terputus', createdAt: '2026-11-26T00:00:00.000Z', updatedAt: '2026-11-26T00:00:00.000Z', brief: null, assets: [],
      settings: { canvasId: null, canvasName: null, model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '', songDurationSec: null, videoModel: null },
      scenes: [{
        id: 'sc_7a0da1000004', title: 'Intro', concept: '', lyrics: '', note: '', styleOverride: '', draft: null, clips: [],
        panels: [{
          id: STALE_PANEL, title: 'Panel 1', prompt: 'x', aspectRatio: null, images: [{ id: 'img_7a0da1000004', file: 'img_7a0da1000004.png', model: 'codex' }], activeImageId: 'img_7a0da1000004', assetIds: [], model: 'codex',
          job: { engine: 'codex', kind: 'mark', status: 'running', model: 'codex', modelName: 'Codex', taskType: 'mark', parameters: { aspectRatio: '1:1' }, fromImageId: 'img_7a0da1000004', marks: [], planSha: 'x' },
        }],
      }],
    }),
  );

  // Hasil Codex tiruan: persegi 1254 (ukuran uji nyata), lanskap, JPEG, dan PNG yang tidak didukung.
  fs.writeFileSync(path.join(codexHome, 'hasil-1254.png'), encodePng(solid(1254, 1254, COLOR)));
  fs.writeFileSync(path.join(codexHome, 'hasil-1024.png'), encodePng(solid(1024, 1024, COLOR)));
  fs.writeFileSync(path.join(codexHome, 'lanskap.png'), encodePng(solid(1254, 1000, COLOR)));
  fs.writeFileSync(path.join(codexHome, 'hasil.jpg'), JPEG);
  fs.writeFileSync(path.join(codexHome, 'hasil-16bit.png'), UNSUPPORTED['16-bit']);

  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-dipakai';
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  // Pendek supaya kasus batas waktu selesai cepat; Codex tiruan menjawab jauh di bawah ini.
  process.env.STORYBOARD_CODEX_TIMEOUT_MS = '1500';
  process.env.CODEX_HOME = codexHome;
  process.env.FAKE_CODEX_LOG = codexLog;
  codex('success');
  app = await import('../server/index.mjs');
  await app.ready;
  // Bar sinema (bawaan tercentang sejak 28 Nov 2026) dimatikan: berkas ini memeriksa aturan tempel "di luar kotak 0
  // piksel berbeda" pada gambar asal 400 x 300. Hasil Tandai dengan bar diuji di bar-sinema.test.mjs.
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: tes ini hanya memakai Codex tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.ok(!process.env.CODEX_HOME.startsWith(path.join(os.homedir(), '.codex')));
});

test('job tandai yang berjalan saat aplikasi ditutup: gagal dengan pesan yang menyebut Tandai', async () => {
  const panel = await panelOf({ id: STALE_PANEL }, STALE_ID);
  assert.deepEqual([panel.job.status, panel.job.stage, panel.job.errorCode, panel.job.kind], ['failed', 'codex', 'interrupted', 'mark']);
  assert.match(panel.job.error, /Aplikasi ditutup sebelum Codex selesai membuat ulang bagian yang ditandai\. Buka Tandai lagi/);
  assert.equal(panel.images.length, 1);
  assert.equal(calls().length, 0);
});

test('proyek skema 9 berbentuk data Ay dimuat tanpa ditulis ulang', async () => {
  assert.equal((await project(PURE_ID)).version, 9);
  assert.equal(fs.readFileSync(path.join(pureDir, 'project.json'), 'utf8'), pureText);
  assert.deepEqual(listing(pureDir), pureListing);
  assert.ok(!fs.existsSync(path.join(pureDir, 'project.v9.json')));
  assert.ok(!fs.existsSync(path.join(pureDir, 'marks')));
});

test('tanpa confirm, dengan planSha lama, atau Codex belum login: tidak ada proses Codex', async () => {
  const body = payload();
  const { plan } = (await api('POST', marksRoute('/preview'), body)).data;

  let sent = await api('POST', marksRoute(''), { ...body, planSha: plan.planSha });
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /butuh konfirmasi/);
  sent = await api('POST', marksRoute(''), { ...body, confirm: 'ya', planSha: plan.planSha });
  assert.equal(sent.status, 400);

  // Kotak digeser sesudah pratinjau: planSha lama tidak berlaku, rencana baru ikut dikirim.
  sent = await api('POST', marksRoute(''), { ...payload({ box: { ...BOX, x: 101 } }), confirm: true, planSha: plan.planSha });
  assert.equal(sent.status, 409);
  assert.equal(sent.data.code, 'plan-changed');
  assert.deepEqual(sent.data.plan.marks[0].box, { ...BOX, x: 101 });
  assert.notEqual(sent.data.plan.planSha, plan.planSha);
  sent = await api('POST', marksRoute(''), { ...body, confirm: true });
  assert.equal(sent.status, 409);

  // Galat isian tetap 400, dan yang menahan kirim dijawab 400 dengan alasannya.
  assert.equal((await api('POST', marksRoute(''), { ...payload({ box: { x: 300, y: 0, side: 120 } }), confirm: true, planSha: 'x' })).status, 400);
  sent = await api('POST', marksRoute(''), { ...payload({ assetId: seed.members.kay.id }), confirm: true, planSha: 'x' });
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /Kay belum punya detail wajah maupun gambar utama/);
  process.env.FAKE_CODEX_AUTH = 'logged-out';
  sent = await api('POST', marksRoute(''), { ...body, confirm: true, planSha: plan.planSha });
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /Codex belum login/);
  delete process.env.FAKE_CODEX_AUTH;

  assert.equal(calls().length, 0);
  const panel = await panelOf();
  assert.equal(panel.job, null);
  assert.equal(panel.images.length, 11);
});

test('alur lengkap: versi bertambah satu dan tidak jadi aktif, versi lama utuh, di luar kotak 0 piksel berbeda', async () => {
  const { afris } = seed.members;
  const before = await panelOf();
  const sourceFile = file('images', seed.images.source.file);
  const sourceSha = sha(sourceFile);
  const beforeFiles = fs.readdirSync(file('images')).sort();

  const { panel, image, job } = await mark();
  assert.deepEqual(
    { engine: job.engine, kind: job.kind, status: job.status, model: job.model, modelName: job.modelName, taskType: job.taskType, parameters: job.parameters, fromImageId: job.fromImageId },
    { engine: 'codex', kind: 'mark', status: 'queued', model: 'codex', modelName: 'Codex', taskType: 'mark', parameters: { aspectRatio: '1:1' }, fromImageId: seed.images.source.id },
  );
  assert.match(job.marks[0].id, /^mk_[0-9a-f]{12}$/);
  assert.deepEqual(job.marks[0].attachments.map((item) => item.role), ['identity']);

  // Versi lama: rekaman dan berkas tidak berubah. Gambar aktif tidak berpindah (keputusan no. 43).
  assert.equal(panel.images.length, before.images.length + 1);
  assert.equal(panel.activeImageId, before.activeImageId);
  assert.equal(panel.activeImageId, seed.images.source.id);
  assert.deepEqual(panel.images.slice(0, -1), before.images);
  assert.equal(sha(sourceFile), sourceSha);
  assert.deepEqual(fs.readdirSync(file('images')).sort(), [...beforeFiles, image.file].sort());

  // Rekaman versi baru dan jejak asalnya.
  const origin = before.images.find((item) => item.id === seed.images.source.id);
  const { mark: trace, ...record } = image;
  const { id, file: name, bytes, createdAt, ...fixed } = record;
  assert.match(id, /^img_[0-9a-f]{12}$/);
  assert.equal(name, `${id}.png`);
  assert.equal(bytes, fs.statSync(file('images', name)).size);
  assert.ok(Date.parse(createdAt) > Date.parse(origin.createdAt));
  assert.deepEqual(fixed, {
    model: 'codex', modelName: 'Codex', taskType: 'mark',
    parameters: origin.parameters, prompt: origin.prompt, assetIds: origin.assetIds, outfitIds: origin.outfitIds,
    referenceNodeIds: [], canvasId: null, nodeId: null, taskId: null,
    cost: { quota: 'codex', estimate: null, actual: null },
  });
  const [item] = trace.marks;
  assert.deepEqual({ fromImageId: trace.fromImageId, decision: trace.decision, decidedAt: trace.decidedAt, count: trace.marks.length }, { fromImageId: seed.images.source.id, decision: null, decidedAt: null, count: 1 });
  const { seam, ms, threadId, prompt, ...rest } = item;
  assert.deepEqual(rest, {
    id: job.marks[0].id,
    box: BOX, crop: { x: 82, y: 62, side: 156 }, feather: 8,
    assetId: afris.id, assetName: 'Afris', scope: 'face', instruction: '', outfitId: null,
    references: [{ role: 'identity', kind: 'face', imageId: afris.faceImages[0].id, file: afris.faceImages[0].file }],
    cropFile: `${item.id}-potongan.png`, resultFile: `${item.id}-hasil.png`,
    resultSize: { width: 1254, height: 1254 },
  });
  assert.match(prompt, /^Edit attachment 1\. The person to edit is "Afris"/);
  assert.ok(seam.mean > 0 && seam.max > 0 && seam.max <= 255, JSON.stringify(seam));
  assert.ok(Number.isInteger(ms) && ms >= 0);
  assert.match(threadId, /^0199aaaa-/);

  // Piksel: di luar kotak sama dengan gambar asal, tengah kotak berisi hasil Codex, ukuran dan saluran sama.
  const source = decodePng(fs.readFileSync(sourceFile));
  const result = decodePng(fs.readFileSync(file('images', name)));
  assert.deepEqual([result.width, result.height, result.channels], [400, 300, 3]);
  assert.equal(changedOutside(source, result, BOX), 0);
  assert.deepEqual([...result.data.subarray((140 * 400 + 160) * 3, (140 * 400 + 160) * 3 + 3)], COLOR);
  assert.ok(!result.data.equals(source.data));

  // Berkas jejak: potongan 1024 x 1024 dan hasil Codex apa adanya, dilayani /mark-files/.
  assert.deepEqual(marksDir(), [item.cropFile, item.resultFile].sort());
  const crop = decodePng(fs.readFileSync(file('marks', item.cropFile)));
  assert.deepEqual([crop.width, crop.height], [1024, 1024]);
  assert.ok(fs.readFileSync(file('marks', item.resultFile)).equals(fs.readFileSync(path.join(codexHome, 'hasil-1254.png'))));
  const served = await fetch(`${BASE}/mark-files/${ID}/${item.cropFile}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(fs.readFileSync(file('marks', item.cropFile))));
  assert.equal((await fetch(`${BASE}/mark-files/${ID}/${item.resultFile}`)).status, 200);
  assert.equal((await fetch(`${BASE}/mark-files/${ID}/project.json`)).status, 400);
  assert.equal((await fetch(`${BASE}/mark-files/${ID}/mk_000000000000-hasil.png`)).status, 404);
  assert.equal((await fetch(`${BASE}/mark-files/pr_x/${item.cropFile}`)).status, 400);
  assert.equal((await fetch(`${BASE}/images/${ID}/${name}`)).status, 200);

  // Satu panggilan Codex: potongan dulu (1024 x 1024), lalu acuan dari folder aset. Potongan ada di folder sementara
  // tersendiri: bukan di folder proyek, dan bukan di folder job tempat hasil dicari.
  assert.equal(calls().length, 1);
  const [call] = calls();
  const jobDir = call.argv[call.argv.indexOf('--cd') + 1];
  const editDir = path.dirname(call.images[0]);
  assert.equal(path.dirname(jobDir), os.tmpdir());
  assert.equal(path.dirname(editDir), os.tmpdir());
  assert.notEqual(editDir, jobDir);
  assert.deepEqual(call.images, [path.join(editDir, 'potongan.png'), file('assets', afris.faceImages[0].file)]);
  assert.deepEqual(call.argv.slice(-4), ['--image', call.images[0], '--image', call.images[1]]);
  assert.deepEqual(call.sizes[0], [1024, 1024]);
  assert.ok(call.images.length <= 5);
  assert.ok(!fs.existsSync(jobDir) && !fs.existsSync(editDir), 'kedua folder sementara dibuang');
  assert.match(call.stdin, /^Edit exactly one image with the image_gen tool: redo one marked part of a music video still\.\nAspect ratio: 1:1 \(square\)/);
  assert.match(call.stdin, /\n1\. The image to edit: a square crop of a music video still\.\n2\. Identity reference for "Afris": face detail sheet\./);
  assert.ok(call.stdin.includes(`at exactly this path: ${path.join(jobDir, 'hasil.png')}`));
  assert.ok(call.stdin.endsWith(`Image prompt:\n${prompt}`));

  // Di disk: skema tetap 9, tanpa salinan project.v9.json, dan versi baru tersimpan dengan jejaknya.
  await (await import('../server/store.mjs')).flushWrites();
  const onDisk = JSON.parse(fs.readFileSync(file('project.json'), 'utf8'));
  assert.equal(onDisk.version, 9);
  assert.ok(!fs.existsSync(file('project.v9.json')));
  assert.deepEqual(onDisk.scenes.flatMap((scene) => scene.panels).find((entry) => entry.id === seed.intro.id).images.at(-1), image);
  first = image;
});

test('keputusan Ay: "kept" hanya mencatat, "used" mengaktifkan; mengaktifkan lewat PATCH panel ikut mencatat', async () => {
  const decide = (imageId, body) => api('POST', marksRoute(`/${imageId}/decision`), body);
  let { status, data } = await decide(first.id, { decision: 'kept' });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.panel.activeImageId, seed.images.source.id, 'tetap pakai versi lama');
  let stored = (await panelOf()).images.find((item) => item.id === first.id);
  assert.equal(stored.mark.decision, 'kept');
  assert.ok(!Number.isNaN(Date.parse(stored.mark.decidedAt)));

  ({ status, data } = await decide(first.id, { decision: 'used' }));
  assert.equal(status, 200);
  assert.equal(data.panel.activeImageId, first.id);
  assert.equal(data.panel.images.find((item) => item.id === first.id).mark.decision, 'used');

  // Sesudah "kept", mengaktifkan versi itu dari deretan versi tetap dicatat sebagai dipakai.
  await api('PATCH', inProject(`/panels/${seed.intro.id}`), { activeImageId: seed.images.source.id });
  assert.equal((await decide(first.id, { decision: 'kept' })).data.panel.activeImageId, seed.images.source.id);
  const reused = await api('PATCH', inProject(`/panels/${seed.intro.id}`), { activeImageId: first.id });
  assert.equal(reused.data.panel.images.find((item) => item.id === first.id).mark.decision, 'used');

  assert.equal((await decide(first.id, { decision: 'buang' })).status, 400);
  assert.equal((await decide(first.id, {})).status, 400);
  assert.equal((await decide(seed.images.source.id, { decision: 'used' })).status, 400, 'bukan hasil tandai');
  assert.equal((await decide('img_tidakada0000', { decision: 'used' })).status, 404);

  // Tandai lagi di versi hasil: asalnya versi pertama, dan di luar kotak sama dengan versi pertama.
  codex('success', { result: 'hasil-1024.png' });
  const box = { x: 250, y: 150, side: 130 };
  const again = await mark({ box }, { imageId: first.id });
  second = again.image;
  assert.equal(second.mark.fromImageId, first.id);
  assert.deepEqual(second.mark.marks[0].resultSize, { width: 1024, height: 1024 });
  assert.equal(second.mark.decision, null, 'belum diputuskan');
  assert.equal(again.panel.activeImageId, first.id, 'gambar aktif tidak berpindah');
  const read = (image) => decodePng(fs.readFileSync(file('images', image.file)));
  assert.equal(changedOutside(read(first), read(second), box), 0);

  // "Pakai versi N" lewat cara lama mengaktifkan versi.
  const patched = await api('PATCH', inProject(`/panels/${seed.intro.id}`), { activeImageId: second.id });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.panel.activeImageId, second.id);
  stored = (await panelOf()).images.find((item) => item.id === second.id);
  assert.equal(stored.mark.decision, 'used');
  // Mengaktifkan versi lain tidak mengubah keputusan yang sudah dicatat.
  await api('PATCH', inProject(`/panels/${seed.intro.id}`), { activeImageId: seed.images.source.id });
  const panel = await panelOf();
  assert.equal(panel.activeImageId, seed.images.source.id);
  assert.deepEqual(panel.images.filter((item) => item.mark).map((item) => item.mark.decision), ['used', 'used']);
});

test('cakupan busana: tiga lampiran berurutan dan setelan tercatat di jejak', async () => {
  const { afris } = seed.members;
  codex('success');
  const before = calls().length;
  const { image } = await mark({ scope: 'region', instruction: 'Bros bintang tetap.' });
  const [item] = image.mark.marks;
  assert.deepEqual([item.scope, item.instruction, item.outfitId], ['region', 'Bros bintang tetap.', 'os_aaaaaaaaaaaa']);
  assert.deepEqual(item.references.map((ref) => [ref.role, ref.kind, ref.file]), [['identity', 'face', afris.faceImages[0].file], ['wardrobe', 'recorded', 'ai_aaaaaaaaaaaa.png']]);
  assert.equal(calls().length, before + 1);
  const call = calls().at(-1);
  assert.deepEqual(call.images.map((name) => path.basename(name)), ['potongan.png', afris.faceImages[0].file, 'ai_aaaaaaaaaaaa.png']);
  assert.match(call.stdin, /\n3\. Wardrobe reference for "Afris", wardrobe "Glam Hitam"\. Use it for the clothing only\./);
  assert.match(call.stdin, /Additional instruction: Bros bintang tetap\.\n\nWardrobe "Glam Hitam": /);
});

test('hasil tidak persegi, bukan PNG, tak terbaca, tanpa gambar, batas pemakaian, batas waktu: job gagal tanpa versi baru', async () => {
  const cases = [
    { name: 'tidak persegi', mode: 'success', result: 'lanskap.png', code: 'not-square', stage: 'mark', pattern: /^Hasil Codex tidak persegi \(1254 x 1000\), jadi tidak bisa ditempel ke kotak tanda\. Hasil Codex disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.png)\.$/ },
    { name: 'bukan PNG', mode: 'success', result: 'hasil.jpg', code: 'not-png', stage: 'mark', pattern: /^Hasil Codex bukan PNG, jadi tidak ditempel\. Hasil Codex disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.jpg)\.$/ },
    { name: 'PNG 16-bit', mode: 'success', result: 'hasil-16bit.png', code: 'bad-result', stage: 'mark', pattern: /^Hasil Codex tidak bisa dibaca\. PNG 16-bit belum didukung \(hanya 8-bit\)\. Hasil Codex disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.png)\.$/ },
    { name: 'tanpa gambar', mode: 'no-image', code: 'no-image', stage: 'codex', pattern: /^Codex selesai tanpa gambar\. Pesan Codex: "Tool image_gen tidak tersedia/ },
    { name: 'batas pemakaian', mode: 'usage-limit', code: 'usage-limit', stage: 'codex', pattern: /^Jatah Codex sedang habis.*Pesan Codex: ".*usage limit/ },
    { name: 'batas waktu', mode: 'slow', delay: 10_000, code: 'timeout', stage: 'codex', pattern: /^Codex belum selesai dalam batas waktu\.$/ },
  ];
  const before = await panelOf();
  const filesBefore = marksDir();
  for (const item of cases) {
    codex(item.mode, { delay: item.delay, result: item.result });
    const count = calls().length;
    const sent = await send();
    assert.equal(sent.status, 200, `${item.name}: ${JSON.stringify(sent.data)}`);
    const panel = await waitFor(panelOf, (entry) => entry.job?.status === 'failed', item.name);
    assert.deepEqual([panel.job.kind, panel.job.errorCode, panel.job.stage], ['mark', item.code, item.stage], item.name);
    const found = item.pattern.exec(panel.job.error);
    assert.ok(found, `${item.name}: ${panel.job.error}`);
    if (found[1]) assert.ok(fs.readFileSync(file('trash', found[1])).equals(fs.readFileSync(path.join(codexHome, item.result))), `${item.name}: hasil yang ditolak tersimpan di trash`);
    assert.equal(calls().length, count + 1, `${item.name}: tanpa coba ulang`);
    assert.deepEqual(panel.images, before.images, item.name);
    assert.equal(panel.activeImageId, before.activeImageId, item.name);
    assert.deepEqual(marksDir(), filesBefore, item.name);
  }
  // Job gagal tidak menahan kirim berikutnya.
  codex('success');
  const { panel } = await mark();
  assert.equal(panel.images.length, before.images.length + 1);
  assert.equal(panel.activeImageId, before.activeImageId);
});

test('satu antrean untuk gambar panel, setelan, dan tandai; versi dari gambar buatan Topview tanpa node', async () => {
  const { afris } = seed.members;
  codex('slow', { delay: 300 });
  const count = calls().length;
  const outfitRoute = (tail) => inProject(`/assets/${afris.id}/outfits/os_aaaaaaaaaaaa${tail}`);
  const outfitPlan = (await api('POST', outfitRoute('/redesign/preview'), {})).data.plan;
  assert.deepEqual(outfitPlan.problems, []);
  const origin = (await panelOf(seed.chorus)).images[0];
  assert.deepEqual([origin.nodeId, origin.canvasId, origin.model], ['node_gen_1', 'canvas_a', 'seedream-5.5']);

  assert.equal((await api('POST', inProject('/generate'), { panelIds: [seed.intro.id] })).status, 200);
  assert.equal((await api('POST', outfitRoute('/redesign'), { confirm: true, planSha: outfitPlan.planSha })).status, 200);
  const box = { x: 180, y: 75, side: 120 };
  const sent = await send({ box }, { panel: seed.chorus, imageId: origin.id });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal((await panelOf(seed.chorus)).job.status, 'queued', 'tandai menunggu giliran di belakang dua job lain');

  const chorus = await waitFor(() => panelOf(seed.chorus), (item) => !item.job && item.images.length === 2, 'tandai di panel Chorus');
  const heads = calls().slice(count).map((call) => call.stdin.split('\n')[0]);
  assert.deepEqual(heads.map((head) => (/storyboard panel/.test(head) ? 'panel' : /turnaround sheet/.test(head) ? 'setelan' : /marked part/.test(head) ? 'tandai' : head)), ['panel', 'setelan', 'tandai']);

  const [kept, image] = chorus.images;
  assert.deepEqual(kept, origin, 'rekaman gambar Topview tidak berubah');
  assert.equal(chorus.activeImageId, origin.id);
  assert.deepEqual(
    { model: image.model, modelName: image.modelName, nodeId: image.nodeId, canvasId: image.canvasId, taskId: image.taskId, cost: image.cost, from: image.mark.fromImageId },
    { model: 'codex', modelName: 'Codex', nodeId: null, canvasId: null, taskId: null, cost: { quota: 'codex', estimate: null, actual: null }, from: origin.id },
  );
  const read = (item) => decodePng(fs.readFileSync(file('images', item.file)));
  assert.equal(changedOutside(read(origin), read(image), box), 0);
  await waitFor(panelOf, (item) => !item.job, 'gambar panel Intro selesai');
});

test('batal saat antre dan saat berjalan: tidak ada versi baru dan tidak ada berkas tertinggal', async () => {
  codex('slow', { delay: 10_000 });
  const count = calls().length;
  const before = await panelOf();
  const chorusBefore = await panelOf(seed.chorus);
  const filesBefore = marksDir();
  const trashBefore = fs.readdirSync(file('trash')).sort();

  assert.equal((await send()).status, 200);
  await waitFor(() => calls(), (list) => list.length === count + 1, 'exec mulai');
  const running = await waitFor(panelOf, (item) => item.job?.status === 'running', 'berjalan');
  assert.equal(running.job.kind, 'mark');
  assert.ok(!Number.isNaN(Date.parse(running.job.startedAt)));
  assert.equal((await send({ box: { x: 180, y: 75, side: 120 } }, { panel: seed.chorus, imageId: chorusBefore.images[0].id })).status, 200);
  assert.equal((await panelOf(seed.chorus)).job.status, 'queued');

  // Antre: dibuang tanpa pernah dijalankan.
  assert.equal((await api('POST', inProject(`/panels/${seed.chorus.id}/cancel`))).status, 200);
  assert.equal((await panelOf(seed.chorus)).job, null);
  // Berjalan: proses Codex dihentikan.
  const { pid, argv } = calls().at(-1);
  assert.equal((await api('POST', inProject(`/panels/${seed.intro.id}/cancel`))).status, 200);
  const after = await panelOf();
  assert.equal(after.job, null);
  await waitFor(async () => isAlive(pid), (alive) => !alive, 'proses Codex tiruan berhenti');

  assert.equal(calls().length, count + 1, 'tanda yang antre tidak pernah dijalankan');
  assert.deepEqual(after.images, before.images);
  assert.deepEqual((await panelOf(seed.chorus)).images, chorusBefore.images);
  assert.deepEqual(marksDir(), filesBefore);
  assert.deepEqual(fs.readdirSync(file('trash')).sort(), trashBefore);
  assert.ok(!fs.existsSync(argv[argv.indexOf('--cd') + 1]), 'folder job dibuang');
  assert.ok(!fs.existsSync(path.dirname(argv.at(-3))), 'folder potongan dibuang');
});

test('gambar asal dihapus saat job antre atau berjalan: job gagal dengan pesan, server tetap jalan', async () => {
  const { afris } = seed.members;
  const { spare1, spare2 } = seed.images;
  const outfitRoute = (tail) => inProject(`/assets/${afris.id}/outfits/os_aaaaaaaaaaaa${tail}`);
  const outfitOf = async () => (await project()).assets.find((item) => item.id === afris.id).outfits[0];

  // Antre di belakang desain ulang setelan, lalu gambar asalnya dihapus.
  codex('slow', { delay: 500 });
  let count = calls().length;
  const outfitPlan = (await api('POST', outfitRoute('/redesign/preview'), {})).data.plan;
  assert.equal((await api('POST', outfitRoute('/redesign'), { confirm: true, planSha: outfitPlan.planSha })).status, 200);
  assert.equal((await send({}, { imageId: spare1.id })).status, 200);
  assert.equal((await panelOf()).job.status, 'queued');
  assert.equal((await api('DELETE', inProject(`/panels/${seed.intro.id}/images/${spare1.id}`))).status, 200);
  let panel = await waitFor(panelOf, (item) => item.job?.status === 'failed', 'gagal karena gambar asal dihapus saat antre');
  assert.deepEqual([panel.job.errorCode, panel.job.stage], ['source-missing', 'mark']);
  assert.equal(panel.job.error, 'Gambar asal sudah dihapus, jadi bagian yang ditandai tidak bisa ditempel. Tidak ada versi baru.');
  await waitFor(outfitOf, (item) => !item.job, 'desain ulang setelan selesai');
  assert.equal(calls().length, count + 1, 'tandai tidak pernah sampai ke Codex');

  // Dihapus saat Codex sedang bekerja: hasilnya disimpan di trash/, tidak ditempel.
  count = calls().length;
  const images = panel.images.length;
  assert.equal((await send({}, { imageId: spare2.id })).status, 200);
  await waitFor(panelOf, (item) => item.job?.status === 'running', 'berjalan');
  await waitFor(() => calls(), (list) => list.length === count + 1, 'exec mulai');
  assert.equal((await api('DELETE', inProject(`/panels/${seed.intro.id}/images/${spare2.id}`))).status, 200);
  panel = await waitFor(panelOf, (item) => item.job?.status === 'failed', 'gagal karena gambar asal dihapus saat berjalan');
  assert.deepEqual([panel.job.errorCode, panel.job.stage], ['source-missing', 'mark']);
  const [, kept] = /Tidak ada versi baru\. Hasil Codex disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.png)\.$/.exec(panel.job.error);
  assert.ok(fs.existsSync(file('trash', kept)));
  assert.equal(panel.images.length, images - 1, 'hanya gambar asal yang hilang, tidak ada versi baru');
  assert.equal((await api('GET', inProject())).status, 200, 'server tetap menjawab');
  codex('success');
});

test('hapus versi hasil tandai: berkas versi, potongan, dan hasil Codex pindah ke trash', async () => {
  const [item] = first.mark.marks;
  for (const name of [item.cropFile, item.resultFile]) assert.ok(fs.existsSync(file('marks', name)), name);
  const removed = await api('DELETE', inProject(`/panels/${seed.intro.id}/images/${first.id}`));
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  for (const [folder, name] of [['images', first.file], ['marks', item.cropFile], ['marks', item.resultFile]]) {
    assert.ok(!fs.existsSync(file(folder, name)), `${folder}/${name} sudah tidak di tempatnya`);
    assert.ok(fs.existsSync(file('trash', name)), `${name} ada di trash`);
  }
  const panel = await panelOf();
  assert.ok(!panel.images.some((image) => image.id === first.id));
  // Versi kedua tetap ada walau gambar asalnya (versi pertama) sudah dihapus.
  const child = panel.images.find((image) => image.id === second.id);
  assert.equal(child.mark.fromImageId, first.id);
  assert.ok(fs.existsSync(file('marks', child.mark.marks[0].cropFile)));
  assert.equal((await fetch(`${BASE}/mark-files/${ID}/${item.cropFile}`)).status, 404);
});

test('hapus panel: potongan dan hasil Codex milik gambarnya ikut pindah ke trash', async () => {
  const chorus = await panelOf(seed.chorus);
  const [item] = chorus.images[1].mark.marks;
  assert.ok(fs.existsSync(file('marks', item.cropFile)));
  assert.equal((await api('DELETE', inProject(`/panels/${seed.chorus.id}`))).status, 200);
  for (const name of [chorus.images[1].file, item.cropFile, item.resultFile]) assert.ok(fs.existsSync(file('trash', name)), name);
  assert.ok(!fs.existsSync(file('marks', item.cropFile)));
});

test('sesudah semua tes: proyek yang tidak ditandai tetap tidak tersentuh', async () => {
  await (await import('../server/store.mjs')).flushWrites();
  assert.equal(fs.readFileSync(path.join(pureDir, 'project.json'), 'utf8'), pureText);
  assert.deepEqual(listing(pureDir), pureListing);
  assert.ok(!fs.existsSync(path.join(pureDir, 'marks')));
  assert.equal(JSON.parse(fs.readFileSync(file('project.json'), 'utf8')).version, 9);
  assert.ok(!fs.existsSync(file('project.v9.json')));
});
