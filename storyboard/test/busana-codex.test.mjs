// BS5: desain ulang busana lewat Codex (docs/kontrak-busana.md bagian 6). Server sungguhan, Codex tiruan
// (test/fake-codex.mjs), tanpa Topview. Tidak ada Codex asli dan tidak ada jatah Codex Ay yang terpakai.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';
import { isAlive } from './claude-helper.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const STALE_ID = 'pr_999999999999';
const STALE_ASSET = 'as_999999999999';
const STALE_OUTFIT = 'os_999999999999';
const STYLE = 'Glam rock serba hitam. Semua member berkerudung dan berpakaian tertutup. Set soundstage putih mutiara, lampu rim biru.';

let app;
let dataDir;
let codexHome;
let codexLog;
let mv;
let afris;
let glam;
let jesika;
let kotak;
let panelId;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const upload = async (route, bytes = PNG, type = 'image/png') => (await fetch(`${BASE}${route}`, { method: 'POST', headers: { 'Content-Type': type }, body: bytes })).json();
const inProject = (route = '', id = mv) => `/api/projects/${id}${route}`;
const outfitRoute = (tail = '') => inProject(`/assets/${afris.id}/outfits/${glam.id}${tail}`);
const project = async (id = mv) => (await api('GET', inProject('', id))).data;
const outfitOf = async () => (await project()).assets.find((item) => item.id === afris.id).outfits.find((item) => item.id === glam.id);
const calls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const setMode = (mode, delay) => {
  process.env.FAKE_CODEX_MODE = mode;
  if (delay) process.env.FAKE_CODEX_DELAY_MS = String(delay);
};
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
async function start(body = {}) {
  const preview = await api('POST', outfitRoute('/redesign/preview'), body);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  return api('POST', outfitRoute('/redesign'), { ...body, confirm: true, planSha: preview.data.plan.planSha });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-codex-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-codex-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  const staleDir = path.join(dataDir, 'projects', STALE_ID);
  fs.mkdirSync(staleDir, { recursive: true });
  const outfit = { id: STALE_OUTFIT, name: 'Glam', description: '', images: [], activeImageId: null, topview: {}, createdAt: 'x', updatedAt: 'x', job: { engine: 'codex', status: 'running', attachments: [], parameters: { aspectRatio: '16:9' }, prompt: 'x' } };
  fs.writeFileSync(
    path.join(staleDir, 'project.json'),
    JSON.stringify({
      id: STALE_ID, version: 8, title: 'Desain ulang terputus', createdAt: 'x', updatedAt: 'x', brief: null, scenes: [],
      settings: { canvasId: null, canvasName: null, model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '', songDurationSec: null, videoModel: null },
      assets: [{ id: STALE_ASSET, kind: 'character', name: 'Rina', description: '', prompt: '', images: [], activeImageId: null, faceImages: [], voice: null, outfits: [outfit], mainOutfitId: null, job: null, draft: null, topview: {}, createdAt: 'x', updatedAt: 'x' }],
    }),
  );
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    STORYBOARD_MCP_URL: 'http://127.0.0.1:9/tidak-ada',
    STORYBOARD_CODEX_BIN: FAKE_CODEX,
    CODEX_HOME: codexHome,
    FAKE_CODEX_LOG: codexLog,
  });
  setMode('success');
  app = await import('../server/index.mjs');
  await app.ready;
  mv = (await api('POST', '/api/projects', { title: 'Great To Grow', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { stylePrompt: STYLE });
  afris = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Afris', description: 'Perempuan, rambut tertutup kerudung.' })).data.asset;
  afris = (await upload(inProject(`/assets/${afris.id}/images`))).asset;
  afris = (await upload(inProject(`/assets/${afris.id}/faces`), JPEG, 'image/jpeg')).asset;
  glam = (await api('POST', inProject(`/assets/${afris.id}/outfits`), { name: 'Glam hitam', description: 'Jaket kulit hitam panjang, kerudung hitam.' })).data.asset.outfits[0];
  jesika = (await api('POST', inProject('/assets'), { kind: 'style', name: 'jesika' })).data.asset;
  jesika = (await upload(inProject(`/assets/${jesika.id}/images`), JPEG, 'image/jpeg')).asset;
  kotak = (await api('POST', inProject('/assets'), { kind: 'prop', name: 'Sabuk krom' })).data.asset;
  kotak = (await upload(inProject(`/assets/${kotak.id}/images`))).asset;
  panelId = (await project()).scenes[0].panels[0].id;
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: hanya Codex tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.ok(!process.env.CODEX_HOME.startsWith(path.join(os.homedir(), '.codex')));
});

test('job desain ulang yang berjalan saat aplikasi ditutup ditandai gagal saat server mulai', async () => {
  const stale = (await project(STALE_ID)).assets[0].outfits[0];
  assert.equal(stale.job.status, 'failed');
  assert.equal(stale.job.errorCode, 'interrupted');
  assert.equal(calls().length, 0);
});

test('pratinjau: acuan urut identitas, wajah, busana (maks 5), teks turnaround + setelan + gaya proyek, tanpa menjalankan Codex', async () => {
  const styleImages = [{ assetId: jesika.id, imageId: jesika.images[0].id }, { assetId: kotak.id, imageId: kotak.images[0].id }];
  const { status, data } = await api('POST', outfitRoute('/redesign/preview'), { model: 'codex', styleImages, instruction: 'Lebih tertutup di lengan.' });
  assert.equal(status, 200, JSON.stringify(data));
  const { plan } = data;
  assert.deepEqual(plan.problems, []);
  assert.deepEqual([plan.engine, plan.model, plan.estimate, plan.costEstimate], ['codex', 'codex', null, null]);
  assert.deepEqual(plan.notes, ['Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu gambar sekitar 2 menit (uji 25 Nov: 114 sampai 142 detik).']);
  assert.deepEqual(plan.inputs.map((item) => item.imageId), [afris.images[0].id, afris.faceImages[0].id, jesika.images[0].id, kotak.images[0].id]);
  assert.deepEqual(plan.inputs.map((item) => item.text), [
    'Identity reference for "Afris": keep this person.',
    'Face close-up of "Afris": keep this face exactly.',
    'Wardrobe reference from "jesika": take the clothing style only, not the person.',
    'Wardrobe reference from "Sabuk krom": take the clothing style only, not the person.',
  ]);
  assert.match(plan.composedPrompt, /^Sheet layout: one full-body character turnaround sheet .*front view, three-quarter view, back view\..*Plain light seamless background\. No text/);
  assert.match(plan.composedPrompt, /\nPerson: Afris\. Perempuan, rambut tertutup kerudung\.\nWardrobe "Glam hitam": Jaket kulit hitam panjang, kerudung hitam\.\nAdditional instruction: Lebih tertutup di lengan\.\n/);
  assert.ok(plan.composedPrompt.endsWith(`Ignore set, location, lighting, and camera directions in them for this sheet:\n${STYLE}`));
  assert.match(plan.prompt, /^Create exactly one image with the image_gen tool: a full-body character turnaround sheet/);
  assert.match(plan.prompt, /Aspect ratio: 16:9 \(landscape\)/);
  assert.match(plan.planSha, /^[0-9a-f]{64}$/);
  assert.equal(calls().length, 0);
});

test('isian ditolak: model Topview, acuan Karakter, lebih dari 2, gambar asing, versi dasar asing, instruksi terlalu panjang', async () => {
  const cases = [
    [{ model: 'seedream-5.5' }, /belum tersedia di versi ini\. Pilih Codex/],
    [{ styleImages: [{ assetId: afris.id, imageId: afris.images[0].id }] }, /Gaya, Prop, atau Lainnya/],
    [{ styleImages: [1, 2, 3] }, /paling banyak 2/],
    [{ styleImages: [{ assetId: jesika.id, imageId: 'ai_000000000000' }] }, /tidak ada di aset jesika/],
    [{ baseImageId: 'ai_000000000000' }, /Versi dasar tidak ada/],
    [{ instruction: 'x'.repeat(601) }, /maksimal 600/],
    [{ warna: 'merah' }, /tidak dikenal: warna/],
  ];
  for (const [body, error] of cases) {
    const { status, data } = await api('POST', outfitRoute('/redesign/preview'), body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(data.error, error);
  }
  const gaya = await api('POST', inProject(`/assets/${jesika.id}/outfits/${glam.id}/redesign/preview`), {});
  assert.equal(gaya.status, 400);
  assert.equal(calls().length, 0);
});

test('tanpa confirm 400, planSha lama 409 plan-changed: Codex tidak dijalankan', async () => {
  const preview = (await api('POST', outfitRoute('/redesign/preview'), {})).data.plan;
  const noConfirm = await api('POST', outfitRoute('/redesign'), { planSha: preview.planSha });
  assert.equal(noConfirm.status, 400);
  const stale = await api('POST', outfitRoute('/redesign'), { confirm: true, planSha: preview.planSha, instruction: 'berubah' });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'plan-changed');
  assert.match(stale.data.plan.planSha, /^[0-9a-f]{64}$/);
  assert.equal((await outfitOf()).job, null);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(calls().length, 0, 'tidak ada proses Codex');
});

test('desain ulang pertama: --image urut rencana, versi baru source codex, otomatis aktif dan jadi setelan utama', async () => {
  const styleImages = [{ assetId: jesika.id, imageId: jesika.images[0].id }];
  const sent = await start({ styleImages });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(sent.data.job.status, 'queued');
  const outfit = await waitFor(outfitOf, (item) => !item.job && item.images.length === 1, 'versi Codex tersimpan');
  const [version] = outfit.images;
  assert.deepEqual([version.source, version.model, version.from], ['codex', 'codex', null]);
  assert.deepEqual(version.inputs, [afris.images[0].id, afris.faceImages[0].id, jesika.images[0].id]);
  assert.match(version.file, /^ai_[0-9a-f]{12}\.png$/);
  assert.deepEqual(fs.readFileSync(path.join(dataDir, 'projects', mv, 'assets', version.file)), PNG);
  assert.equal(outfit.activeImageId, version.id);
  assert.equal((await project()).assets.find((item) => item.id === afris.id).mainOutfitId, glam.id);

  const [call] = calls();
  assert.deepEqual(call.images.map((file) => path.basename(file)), [afris.images[0].file, afris.faceImages[0].file, jesika.images[0].file]);
  assert.equal(call.argv[call.argv.indexOf('--sandbox') + 1], 'workspace-write');
  assert.match(call.stdin, /turnaround sheet/);
  assert.match(call.stdin, /Wardrobe "Glam hitam": Jaket kulit hitam panjang, kerudung hitam\./);
  assert.ok(call.stdin.includes(STYLE));
  assert.match(call.stdin, /1\. Identity reference for "Afris": keep this person\./);
  const log = (await api('GET', inProject('/log'))).data;
  assert.ok(JSON.stringify(log).includes('Codex (desain ulang busana): selesai, hasil dari target'));
});

test('versi kedua dari versi dasar: tidak otomatis aktif, acuan versi dasar ikut', async () => {
  const base = (await outfitOf()).images[0];
  await start({ baseImageId: base.id });
  const outfit = await waitFor(outfitOf, (item) => !item.job && item.images.length === 2, 'versi kedua');
  assert.equal(outfit.activeImageId, base.id);
  assert.deepEqual(outfit.images[1].inputs, [afris.images[0].id, afris.faceImages[0].id, base.id]);
  assert.match(calls().at(-1).stdin, /3\. Current version of wardrobe "Glam hitam": keep what works and apply the changes\./);
});

test('antrean bersama dengan panel: urut masuk dipertahankan, setelan menunggu panel selesai', async () => {
  setMode('slow', 600);
  await api('PATCH', inProject(`/panels/${panelId}`), { model: 'codex', prompt: 'Koridor putih.' });
  const before = calls().length;
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panelId] })).status, 200);
  await waitFor(() => calls(), (list) => list.length === before + 1, 'panel mulai');
  assert.equal((await start()).status, 200);
  assert.equal((await outfitOf()).job.status, 'queued', 'setelan antre selama panel berjalan');
  await waitFor(outfitOf, (item) => !item.job && item.images.length === 3, 'setelan selesai');
  const [first, second] = calls().slice(before);
  assert.match(first.stdin, /^Create exactly one image with the image_gen tool for one storyboard panel/);
  assert.match(second.stdin, /^Create exactly one image with the image_gen tool: a full-body character turnaround sheet/);
  assert.ok(first.pid !== second.pid);
  setMode('success');
});

test('batal: yang antre dibuang tanpa exec; yang berjalan dihentikan prosesnya; tanpa job 400', async () => {
  setMode('slow', 10_000);
  const before = calls().length;
  await api('POST', inProject('/generate'), { panelIds: [panelId] });
  await waitFor(() => calls(), (list) => list.length === before + 1, 'panel mulai');
  await start();
  const cancelled = await api('POST', outfitRoute('/redesign/cancel'));
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.asset.outfits[0].job, null);
  await api('POST', inProject(`/panels/${panelId}/cancel`));
  assert.equal(calls().length, before + 1, 'setelan yang dibatalkan saat antre tidak pernah dijalankan');

  await start();
  await waitFor(() => calls(), (list) => list.length === before + 2, 'setelan mulai');
  assert.equal((await outfitOf()).job.status, 'running');
  const pid = calls().at(-1).pid;
  assert.equal((await api('POST', outfitRoute('/redesign/cancel'))).status, 200);
  assert.equal((await outfitOf()).job, null);
  await waitFor(async () => isAlive(pid), (alive) => !alive, 'proses Codex tiruan berhenti');
  assert.equal((await outfitOf()).images.length, 3);
  assert.equal((await api('POST', outfitRoute('/redesign/cancel'))).status, 400);
  setMode('success');
});

test('gagal karena jatah Codex habis: job failed dengan pesan Codex, tanpa versi baru; batal membersihkan job gagal', async () => {
  setMode('usage-limit');
  await start();
  const outfit = await waitFor(outfitOf, (item) => item.job?.status === 'failed', 'gagal limit');
  assert.equal(outfit.job.errorCode, 'usage-limit');
  assert.match(outfit.job.error, /^Jatah Codex sedang habis.*Pesan Codex: ".*usage limit/);
  assert.equal(outfit.images.length, 3);
  assert.equal((await api('POST', outfitRoute('/redesign/cancel'))).data.asset.outfits[0].job, null);
  setMode('success');
});

test('job aktif memesan satu tempat versi: 7 versi + job berjalan menolak unggah ke-8; setelan dan aset tidak bisa dihapus selama job', async () => {
  for (let i = 0; i < 4; i += 1) await upload(outfitRoute('/images'));
  assert.equal((await outfitOf()).images.length, 7);
  setMode('slow', 10_000);
  const before = calls().length;
  await start();
  await waitFor(() => calls(), (list) => list.length === before + 1, 'setelan mulai');
  const full = await fetch(`${BASE}${outfitRoute('/images')}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  assert.equal(full.status, 400);
  assert.equal((await api('DELETE', outfitRoute('?confirm=1'))).status, 400);
  assert.equal((await api('DELETE', inProject(`/assets/${afris.id}?confirm=1`))).status, 400);
  const busy = (await api('POST', outfitRoute('/redesign/preview'), {})).data.plan;
  assert.ok(busy.problems.includes('Setelan ini sedang dibuat ulang. Tunggu sampai selesai, atau batalkan.'));
  await api('POST', outfitRoute('/redesign/cancel'));
  setMode('success');
});
