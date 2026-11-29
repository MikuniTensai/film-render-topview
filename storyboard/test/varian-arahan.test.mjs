// Arahan variasi varian lembar storyboard (docs/kontrak-sub-adegan.md bagian 13.2, laporan Ay 29 Nov 2026: varian
// berprompt sama keluar hampir identik). Varian 1 memakai prompt apa adanya, varian 2 sampai 12 diawali arahan
// variasinya; batas prompt Topview dicek per varian sebelum kirim. Server sungguhan dan MCP Topview tiruan, tanpa
// kredit. Jalur Codex memakai nextVariant yang sama dan diuji lewat store.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as versi from '../public/js/versi.js';
import { encodePng } from '../server/png.mjs';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { noise } from './fixtures/tandai-proyek.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const realFetch = globalThis.fetch;

let store;
let fake;
let app;
let dataDir;
let mv;
let sceneId;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${mv}${route}`;
const findPanel = async (panelId) => (await api('GET', inProject())).data.scenes.flatMap((scene) => scene.panels).find((item) => item.id === panelId);
const submits = () => fake.callsTo('submit_topview_canvas_generation_task');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const count = (text, part) => text.split(part).length - 1;

async function waitForPanel(panelId, predicate, label) {
  const deadline = Date.now() + 20_000;
  let panel;
  while (Date.now() < deadline) {
    panel = await findPanel(panelId);
    if (predicate(panel)) return panel;
    await sleep(15);
  }
  throw new Error(`Menunggu "${label}" habis waktu. Keadaan terakhir: ${JSON.stringify({ job: panel?.job, variants: panel?.variants })}`);
}

async function newParent(title, count = 4) {
  const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title, prompt: `Adegan ${title}.` });
  const items = Array.from({ length: count }, (_, index) => ({ title: `${title} ${index + 1}`, prompt: `Shot ${title} ${index + 1}: medium shot, 35mm lens, Depth shallow, Light warm key.` }));
  const ids = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { items, parentId: panelId })).data.panelIds;
  return { panelId, subs: ids };
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-varian-arahan-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  process.env.CODEX_HOME = dataDir;
  const download = encodePng(noise(640, 360, 3, 41));
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(download, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  store = await import('../server/store.mjs');
  mv = (await api('POST', '/api/projects', { title: 'Varian arahan' })).data.projectId;
  await api('POST', inProject('/canvases'), { name: 'Varian arahan' });
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji arahan.', aspectRatio: '16:9', cinemaBars: true, cinemaBarsRatio: '2.39:1' });
  sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('daftar arahan: 11 kalimat Inggris berbeda untuk varian 2 sampai 12, labelnya sama dengan salinan klien', () => {
  assert.equal(store.VARIATIONS.length, store.VARIANTS_MAX - 1);
  const texts = store.VARIATIONS.map((item) => item.text);
  assert.equal(new Set(texts).size, texts.length, 'tiap arahan berbeda');
  for (const text of texts) {
    assert.match(text, /^[A-Z][\x20-\x7e]+\.$/, `satu kalimat ASCII: ${text}`);
    assert.ok(text.length <= 160, `singkat: ${text.length} karakter`);
  }
  // Salinan di public/js/versi.js untuk dialog Generate dan ubin varian.
  assert.deepEqual(versi.VARIATION_LABELS, store.VARIATIONS.map((item) => item.label));
  assert.equal(versi.variationLabel(1), 'Prompt apa adanya');
  for (let index = 2; index <= 12; index += 1) assert.equal(versi.variationLabel(index), store.VARIATIONS[index - 2].label);
});

test('prompt varian: varian 1 sama dengan prompt tunggal; 2 sampai 12 berbeda, memuat arahannya, sisa prompt utuh', async (t) => {
  const { panelId } = await newParent('Pola');
  const single = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0];
  const multi = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 12 })).data.items[0];
  assert.deepEqual(multi.problems, []);
  assert.equal(multi.prompt, single.prompt, 'rencana varian memakai prompt lembar yang sama dengan generate tunggal');
  const base = single.prompt;
  // Bagian yang harus tetap ada sekali di tiap varian: grid, bar sinema, catatan Shot per frame, dan gaya.
  const parts = ['One storyboard sheet image: a grid of 4 numbered frames', 'Compose every frame for a 2.39:1 cinema crop', 'Frame 1 (Pola 1): Shot Pola 1: medium shot, 35mm lens', 'Gaya uji arahan.'];
  for (const part of parts) assert.equal(count(base, part), 1, `prompt lembar memuat "${part}"`);

  assert.equal(store.variantPrompt(base, 1), base, 'varian 1 apa adanya');
  const prompts = Array.from({ length: 11 }, (_, offset) => store.variantPrompt(base, offset + 2));
  assert.equal(new Set([base, ...prompts]).size, 12, 'dua belas prompt berbeda');
  prompts.forEach((prompt, offset) => {
    const index = offset + 2;
    const { text } = store.VARIATIONS[offset];
    const lead = prompt.slice(0, prompt.length - base.length);
    assert.ok(prompt.endsWith(`\n\n${base}`), `varian ${index}: sisa prompt sama persis`);
    assert.ok(lead.startsWith(`Alternate take ${index} of this image: ${text} `), `varian ${index}: arahan di paling depan`);
    assert.match(lead, /Where this direction conflicts with a frame's shot, lens, depth, framing, pose, or light notes below, follow this direction\.\n\n$/);
    for (const part of parts) assert.equal(count(prompt, part), 1, `varian ${index}: "${part}" tetap sekali`);
  });
  t.diagnostic(`prompt lembar ${base.length} karakter; arahan menambah ${Math.min(...prompts.map((p) => p.length - base.length))} sampai ${Math.max(...prompts.map((p) => p.length - base.length))}`);
  t.diagnostic(`awal varian 2: ${JSON.stringify(prompts[0].slice(0, prompts[0].length - base.length))}`);
});

test('Topview 3 varian: tiap pesanan memakai prompt variannya, dan gambar menyimpan prompt varian itu', async () => {
  const { panelId } = await newParent('Kirim', 2);
  const single = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0];
  await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 3 });
  const before = submits().length;
  const sent = await api('POST', inProject('/generate'), { panelIds: [panelId], variants: 3 });
  assert.deepEqual([sent.status, sent.data], [200, { queued: 1, variants: 3 }]);
  const panel = await waitForPanel(panelId, (item) => !item.job && item.images.length === 3, 'tiga varian');
  const prompts = submits().slice(before).map((call) => call.args.prompt);
  assert.equal(prompts[0], single.prompt, 'varian 1 = prompt generate tunggal');
  assert.equal(new Set(prompts).size, 3, 'tiga pesanan, tiga prompt berbeda');
  const expected = [1, 2, 3].map((index) => store.variantPrompt(single.prompt, index));
  assert.deepEqual(submits().slice(before).map((call) => call.args.prompt), expected);
  assert.deepEqual(panel.images.map((image) => image.prompt), expected, 'prompt tersimpan = prompt varian itu');
  assert.deepEqual(panel.images.map((image) => [image.variantOf.index, image.variantOf.directed]), [[1, true], [2, true], [3, true]]);
  const [group] = versi.variantGroups(panel);
  assert.equal(group.directed, true, 'layar tahu kelompok ini berarahan');
});

test('Topview: varian yang lewat batas 4000 ditahan di pratinjau dan di kirim, tanpa pesanan', async (t) => {
  const { panelId, subs } = await newParent('Batas', 2);
  const length = async () => (await api('POST', inProject('/generate/preview'), { panelIds: [panelId] })).data.items[0].prompt.length;
  // Prompt lembar dibuat tepat muat untuk varian 2 (4000 karakter dengan arahannya), jadi varian 3 lewat batas.
  const lead2 = store.variantPrompt('', 2).length;
  const lead3 = store.variantPrompt('', 3).length;
  assert.ok(lead3 > lead2, 'arahan varian 3 lebih panjang dari varian 2');
  const sub = await findPanel(subs[0]);
  const pad = 4000 - lead2 - (await length());
  await api('PATCH', inProject(`/panels/${subs[0]}`), { prompt: `${sub.prompt} ${'a'.repeat(pad - 1)}` });
  const base = await length();
  assert.equal(base + lead2, 4000);

  const two = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 2 })).data;
  assert.deepEqual(two.items[0].problems, [], 'varian 2 tepat 4000 masih boleh');

  const three = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 3 })).data;
  const message = `Dengan arahan variasi, prompt varian 3 lewat batas Topview 4000 karakter (terpanjang ${base + lead3}, prompt lembar ${base}). Kurangi jumlah varian menjadi paling banyak 2, atau pendekkan Prompt visual sub adegan sebanyak ${base + lead3 - 4000} karakter.`;
  assert.deepEqual(three.items[0].problems, [message]);
  assert.equal(three.readyCount, 0, 'dialog Generate tidak bisa mengirim');

  const before = submits().length;
  const refused = await api('POST', inProject('/generate'), { panelIds: [panelId], variants: 3 });
  assert.deepEqual([refused.status, refused.data.error], [400, `${three.items[0].sceneTitle} / Batas: ${message}`]);
  assert.equal(submits().length, before, 'tidak ada pesanan');
  const panel = await findPanel(panelId);
  assert.deepEqual([panel.job, panel.variants], [null, undefined]);

  const twelve = (await api('POST', inProject('/generate/preview'), { panelIds: [panelId], variants: 12 })).data.items[0].problems[0];
  const over = Array.from({ length: 11 }, (_, offset) => offset + 2).filter((index) => base + store.variantPrompt('', index).length > 4000);
  assert.ok(twelve.startsWith(`Dengan arahan variasi, prompt varian ${over.join(', ')} lewat batas Topview 4000 karakter`), twelve);
  t.diagnostic(`pesan 3 varian: ${message}`);
  t.diagnostic(`pesan 12 varian: ${twelve}`);
});

test('store: nextVariant memasang prompt varian berikutnya dari prompt dasar; kelompok lama tanpa arahan tetap berprompt sama', async () => {
  const { panelId } = await newParent('Store', 2);
  const job = { engine: 'codex', status: 'queued', queuedAt: new Date().toISOString(), model: 'codex', prompt: 'Lembar dasar.', parameters: {}, attachments: [], storyboard: { frames: 2 } };
  let current = store.startVariants(panelId, job, 4).job;
  assert.deepEqual([current.prompt, current.variant.directed], ['Lembar dasar.', true]);
  for (const index of [2, 3, 4]) {
    current = store.nextVariant(panelId, { ...current, status: 'running' });
    assert.deepEqual([current.variant.index, current.prompt], [index, store.variantPrompt('Lembar dasar.', index)]);
  }
  assert.equal(store.nextVariant(panelId, current), null);

  // Job kelompok dari versi sebelumnya (tanpa `directed`) yang masih berjalan sesudah aplikasi diperbarui.
  const old = store.startVariants(panelId, job, 2).job;
  const { directed, ...legacy } = old.variant;
  store.setPanelJob(panelId, { ...old, variant: legacy });
  const next = store.nextVariant(panelId, { ...old, variant: legacy });
  assert.deepEqual([next.prompt, 'directed' in next.variant], ['Lembar dasar.', false]);
  store.setPanelJob(panelId, null);
});
