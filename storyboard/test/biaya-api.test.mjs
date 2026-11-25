// Keputusan Ay 25: biaya tiap generate lewat server storyboard sungguhan melawan MCP Topview tiruan.
// Tanpa Topview asli dan tanpa kredit asli. Fungsi murninya dites di biaya.test.mjs.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { creditNotice, projectCost } from '../public/js/biaya.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.from('mdat-isi-video')]);

let fake;
let app;
let dataDir;
let projectId;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route) => `/api/projects/${projectId}${route}`;
const project = async () => (await api('GET', inProject(''))).data;
const panels = async () => (await project()).scenes.flatMap((scene) => scene.panels);
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job ?? last)}`);
}
const panelDone = (panelId) => async () => (await panels()).find((item) => item.id === panelId);
const finished = (panel) => !panel.job && panel.images.length > 0;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-biaya-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) {
      const video = /\.mp4\?/.test(url);
      return Promise.resolve(new Response(video ? MP4 : PNG, { status: 200, headers: { 'Content-Type': video ? 'video/mp4' : 'image/png' } }));
    }
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  projectId = (await api('POST', '/api/projects', { title: 'Biaya', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('gambar: perkiraan dialog dan potongan nyata dari log kredit tersimpan di rekaman dan log', async () => {
  const [panel] = await panels();
  const preview = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.items[0].costEstimate.estimatedPayableCredits, 0.2);
  assert.equal(preview.data.items[0].costEstimate.unlimitedApplied, null);
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [panel.id] })).status, 200);
  const saved = await waitFor(panelDone(panel.id), finished, 'gambar tersimpan');
  const { cost } = saved.images[0];
  assert.equal(cost.estimate.credits, 0.2);
  assert.equal(cost.estimate.estimatedCredits, 0.2);
  assert.match(cost.estimate.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual([cost.actual.status, cost.actual.credits], ['confirmed', 0.2]);
  const logCall = fake.callsTo('topview_list_credit_logs').at(-1).args.req;
  assert.match(logCall.startTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.match(logCall.endTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  const { data } = await api('GET', inProject('/log'));
  const lines = data.map((entry) => entry.message);
  assert.ok(lines.some((line) => /Perkiraan potongan 0,2 kredit \(kredit biasa\)/.test(line)), 'log antrean memuat perkiraan');
  assert.ok(lines.some((line) => /potongan nyata 0,2 kredit \(log kredit Topview\)/.test(line)), 'log selesai memuat potongan nyata');
});

test('gambar tanpa dialog, log kredit ganda, dan log gagal: belum terkonfirmasi, tidak ditebak', async () => {
  const [, second, third] = await panels();
  fake.state.creditLogMode = 'duplicate';
  await api('POST', inProject('/generate'), { panelIds: [second.id] });
  const a = (await waitFor(panelDone(second.id), finished, 'gambar kedua')).images[0].cost;
  assert.equal(a.estimate, null);
  assert.equal(a.actual.status, 'unconfirmed');
  assert.match(a.actual.reason, /2 baris log kredit/);

  fake.state.creditLogMode = 'error';
  await api('POST', inProject('/generate'), { panelIds: [third.id] });
  const b = (await waitFor(panelDone(third.id), finished, 'gambar ketiga')).images[0].cost;
  assert.equal(b.actual.status, 'unconfirmed');
  assert.match(b.actual.reason, /^Log kredit Topview tidak terbaca/);
  fake.state.creditLogMode = 'normal';
});

test('perkiraan dari dialog tidak dipakai bila pengaturan berubah sebelum kirim', async () => {
  const fourth = (await panels())[3];
  await api('POST', inProject('/generate/preview'), { panelIds: [fourth.id] });
  await api('PATCH', inProject('/settings'), { resolution: '2K' });
  await api('POST', inProject('/generate'), { panelIds: [fourth.id] });
  const cost = (await waitFor(panelDone(fourth.id), finished, 'gambar keempat')).images[0].cost;
  assert.equal(cost.estimate, null, 'perkiraan 1K tidak boleh menempel ke pesanan 2K');
  assert.equal(cost.actual.status, 'confirmed');
  await api('PATCH', inProject('/settings'), { resolution: '1K' });
});

test('peringatan: pratinjau membawa unlimitedApplied bila Topview menyatakannya', async () => {
  const [panel] = await panels();
  fake.state.estimateExtra = { unlimitedAvailable: true, unlimitedApplied: true, estimatedPayableCredits: 0 };
  const { data } = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id] });
  fake.state.estimateExtra = {};
  assert.equal(data.items[0].costEstimate.unlimitedApplied, true);
  assert.equal(data.total, 0);
  const ready = data.items.filter((item) => !item.problems.length);
  assert.equal(creditNotice(ready, data.total, data.balance)[0], 'Perkiraan Topview menyatakan mode Unlimited berlaku untuk pesanan ini.');
});

test('klip video: perkiraan pratinjau dan potongan nyata tersimpan di rekaman klip', async () => {
  const scene = (await project()).scenes[0];
  const { data: added } = await api('POST', inProject(`/scenes/${scene.id}/clips`), {});
  const clipId = added.clipId;
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: 'She turns.', params: { duration: 4, resolution: 480 } });
  const preview = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.items[0].costEstimate.credits, 2.8);
  const sent = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: preview.data.previewId });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const clip = await waitFor(
    async () => (await project()).scenes[0].clips.find((item) => item.id === clipId),
    (item) => item.videos.length === 1 && !item.job,
    'klip tersimpan',
  );
  const { cost } = clip.videos[0];
  assert.equal(cost.estimate.credits, 2.8);
  assert.deepEqual([cost.actual.status, cost.actual.credits], ['confirmed', 2.8]);
  // Gambar 1 dan 4 plus klip terkonfirmasi; gambar 2 dan 3 belum.
  const summary = projectCost(await project());
  assert.deepEqual([summary.orders, summary.confirmedCount, summary.unconfirmedCount, summary.unrecordedCount], [5, 3, 2, 0]);
  assert.ok(Math.abs(summary.confirmed - 3.2) < 1e-9);
  assert.ok(Math.abs(summary.estimated - 3) < 1e-9);
});
