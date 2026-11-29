// Kunci struktur wajah (docs/kontrak-kunci-wajah.md, permintaan Ay 29 Nov 2026): satu paragraf aturan di akhir prompt
// panel yang mengirim Karakter sebagai gambar acuan. Fungsi murni, lalu rencana Topview dan Codex lewat server sungguhan
// dengan proyek berbentuk data Ay (detail wajah "..._Face_MultiAngle_3in1.jpg"). Topview dan Codex tiruan, tanpa kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as aset from '../public/js/aset.js';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowFiles, greatToGrowV6 } from './fixtures/proyek-gtg.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_fa0e10c00001';
const realFetch = globalThis.fetch;

// plan.mjs, store.mjs, dan codex-image.mjs dimuat sesudah lingkungan tes siap: config.mjs membaca folder data saat dimuat.
let plan;
let store;
let codexImage;
let fake;
let app;
let dataDir;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const project = async () => (await api('GET', inProject())).data;
const settings = (patch) => api('PATCH', inProject('/settings'), patch);

/** Panel pertama scene berjudul `title`, beserta proyek dan scene-nya. */
async function panelOf(title) {
  const p = await project();
  const scene = p.scenes.find((item) => item.title === title);
  return { p, scene, panel: scene.panels[0] };
}

/** Rencana server dan prompt akhir di layar (panelFinalPrompt, seperti PanelAssets) untuk satu panel. */
async function bothSides(title, extra = {}) {
  const { p, scene, panel } = await panelOf(title);
  const { models } = (await api('GET', inProject('/models'))).data;
  const client = aset.panelFinalPrompt(p, scene, panel, models.find((item) => item.model === (panel.model || p.settings.model)) || null);
  if (panel.model === 'codex') {
    const planned = codexImage.planCodexPanel(ID, panel.id, { state: 'ready' });
    return { client, planned, server: planned.composedPrompt, panel };
  }
  const preview = await api('POST', inProject('/generate/preview'), { panelIds: [panel.id], ...extra });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  return { client, planned: preview.data.items[0], server: preview.data.items[0].prompt, panel };
}

const paragraphs = (prompt) => prompt.split('\n\n');

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-kunci-wajah-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  // Proyek lama berbentuk data Ay: setelannya tidak punya isian faceLock. Intro memakai Codex dengan 5 member.
  const data = greatToGrowV6(ID);
  const intro = data.scenes.find((scene) => scene.title === 'Intro').panels[0];
  const members = data.assets.filter((asset) => asset.kind === 'character');
  intro.model = 'codex';
  intro.prompt = `Lima member berjalan: ${members.map((asset) => `@{${asset.id}}`).join(', ')}.`;
  intro.assetIds = members.map((asset) => asset.id);
  const dir = path.join(dataDir, 'projects', ID);
  for (const sub of ['images', 'assets', 'videos']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(data, null, 2));
  for (const file of greatToGrowFiles(data)) fs.writeFileSync(path.join(dir, file), 'isi');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.CODEX_HOME = dataDir;
  app = await import('../server/index.mjs');
  await app.ready;
  plan = await import('../server/plan.mjs');
  store = await import('../server/store.mjs');
  codexImage = await import('../server/codex-image.mjs');
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Fungsi murni ----------

const rina = { id: 'as_aaaaaaaaaaa1', kind: 'character', name: 'Rina', description: 'Woman in chrome jacket.', images: [], faceImages: [] };
const kunci = { id: 'as_aaaaaaaaaaa2', kind: 'prop', name: 'Kunci', description: 'Brass key.', images: [], faceImages: [] };
const pure = (extra = {}) => ({ settings: { stylePrompt: 'Gaya uji.', ...extra }, assets: [rina, kunci] });
const SCENE = { styleOverride: '' };

test('kalimat aturan: sama di server dan klien, Inggris ASCII, menyebut struktur wajah, profil 3-in-1, dan alternate take', (t) => {
  assert.equal(aset.FACE_LOCK_TEXT, plan.FACE_LOCK_TEXT);
  assert.match(plan.FACE_LOCK_TEXT, /^[\x20-\x7e]+$/);
  for (const part of ['skull or jaw shape', 'eyes, nose, lips, brows, ears, hairline', 'skin tone or age', 'every angle', 'left and right profiles of a 3-in-1 face sheet', 'alternate-take']) {
    assert.ok(plan.FACE_LOCK_TEXT.includes(part), part);
  }
  assert.equal(plan.FACE_LOCK_TEXT.length, 446);
  t.diagnostic(`aturan ${plan.FACE_LOCK_TEXT.length} karakter, ${plan.FACE_LOCK_TEXT.length + 2} dengan pemisah`);
});

test('setelan: tanpa isian menyala, false mati; klien sama dengan server', () => {
  for (const value of [{}, { faceLock: true }, { faceLock: false }]) assert.equal(aset.faceLockOn(value), plan.faceLockOn(value));
  assert.equal(plan.faceLockOn({}), true);
  assert.equal(plan.faceLockOn({ faceLock: false }), false);
});

test('composePrompt: aturan paling akhir hanya bila ada Karakter yang dikirim sebagai acuan dan setelannya menyala', () => {
  const withRina = { prompt: 'Rina membuka pintu.', assetIds: [rina.id, kunci.id] };
  const refs = new Map([[rina.id, 'chr_1'], [kunci.id, 'obj_1']]);
  const cases = [
    ['proyek lama tanpa isian', pure(), withRina, refs, true],
    ['menyala', pure({ faceLock: true }), withRina, refs, true],
    ['mati', pure({ faceLock: false }), withRina, refs, false],
    ['Karakter hanya teks (tanpa acuan)', pure(), withRina, null, false],
    ['hanya Prop yang jadi acuan', pure(), withRina, new Map([[kunci.id, 'obj_1']]), false],
    ['panel tanpa Karakter', pure(), { prompt: 'Kunci di meja.', assetIds: [kunci.id] }, new Map([[kunci.id, 'obj_1']]), false],
    ['panel tanpa aset', pure(), { prompt: 'Lorong kosong.', assetIds: [] }, new Map(), false],
  ];
  for (const [label, proj, panel, mentions, expected] of cases) {
    const prompt = plan.composePrompt(proj, SCENE, panel, mentions);
    assert.equal(prompt.endsWith(`\n\n${plan.FACE_LOCK_TEXT}`), expected, label);
    assert.equal(prompt.includes('Face lock'), expected, `${label}: tidak ada di tempat lain`);
    // Pratinjau klien sama persis dengan server.
    assert.equal(aset.finalPrompt(proj, SCENE, panel, mentions, null, '', '').prompt, prompt, `${label}: klien = server`);
  }
  // Mati: prompt sama persis dengan sebelum fitur ini.
  assert.equal(plan.composePrompt(pure({ faceLock: false }), SCENE, withRina, refs), 'Rina membuka pintu.\n\nIdentity reference <<@chr_1>>: Woman in chrome jacket.\n\nObject reference <<@obj_1>>: Brass key.\n\nGaya uji.');
});

test('pesan batas Topview menyebut sumbangan aturan, klien sama dengan server', () => {
  const text = plan.FACE_LOCK_TEXT;
  assert.equal(plan.faceLockCharsText(text), 'Aturan kunci wajah menyumbang 448 karakter; sakelarnya ada di Pengaturan.');
  assert.equal(aset.faceLockCharsText(text), plan.faceLockCharsText(text));
  const message = aset.promptLimitText({ prompt: 'x'.repeat(4001), assetChars: 10, outfitChars: 0, cinema: '', faceLock: text });
  assert.ok(message.endsWith(plan.faceLockCharsText(text)), message);
  assert.ok(!aset.promptLimitText({ prompt: 'x'.repeat(4001), assetChars: 10, outfitChars: 0, cinema: '' }).includes('kunci wajah'));
});

// ---------- Server ----------

test('PATCH settings: faceLock boolean disimpan, nilai lain ditolak 400; proyek lama tidak punya isiannya', async () => {
  assert.equal('faceLock' in (await project()).settings, false, 'proyek lama tidak ditulis ulang');
  const bad = await settings({ faceLock: 'ya' });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, 'Isian "faceLock" harus true atau false.');
  assert.equal((await settings({ faceLock: false })).data.faceLock, false);
  assert.equal((await settings({ faceLock: true })).data.faceLock, true);
});

test('Topview: panel Chorus (5 member acuan) membawa aturan di akhir; mati tanpa aturan; layar = server', async (t) => {
  await settings({ faceLock: true });
  const on = await bothSides('Chorus');
  assert.deepEqual(on.planned.problems, []);
  assert.equal(on.planned.inputs.length, 10, '5 kartu + 5 detail wajah 3in1');
  assert.equal(paragraphs(on.server).at(-1), plan.FACE_LOCK_TEXT);
  assert.equal(on.client.prompt, on.server, '"Lihat prompt akhir" = prompt yang dikirim');
  assert.equal(on.client.faceLock, plan.FACE_LOCK_TEXT);
  t.diagnostic(`prompt Topview ${on.server.length} karakter dengan aturan`);

  await settings({ faceLock: false });
  const off = await bothSides('Chorus');
  assert.ok(!off.server.includes('Face lock'));
  assert.equal(off.client.prompt, off.server);
  assert.equal(on.server, `${off.server}\n\n${plan.FACE_LOCK_TEXT}`, 'hanya paragraf aturan yang bertambah');
  await settings({ faceLock: true });
});

test('Topview: batas 4000 tetap ditegakkan dengan aturan ikut dihitung dan disebut; layar sama dengan server', async () => {
  const { panel } = await panelOf('Chorus');
  const original = panel.prompt;
  const { server: fitting } = await bothSides('Chorus');
  // Prompt panel dipanjangkan sampai total tepat 4001: tanpa aturan ia muat, dengan aturan lewat batas.
  const room = 4001 - fitting.length;
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: `${original} ${'a'.repeat(room - 1)}` });
  const over = await bothSides('Chorus');
  assert.equal(over.server.length, 4001);
  const problem = over.planned.problems.find((item) => item.startsWith('Prompt akhir 4001 karakter'));
  assert.ok(problem, JSON.stringify(over.planned.problems));
  assert.ok(problem.endsWith('Aturan kunci wajah menyumbang 448 karakter; sakelarnya ada di Pengaturan.'), problem);
  assert.equal(aset.promptLimitText(over.client), problem, 'pesan batas di layar = server');
  const sent = await api('POST', inProject('/generate'), { panelIds: [panel.id] });
  assert.equal(sent.status, 400, 'tidak dikirim');
  assert.equal(fake.callsTo('submit_topview_canvas_generation_task').length, 0);

  await settings({ faceLock: false });
  const off = await bothSides('Chorus');
  assert.ok(off.server.length <= 4000);
  assert.ok(!off.planned.problems.some((item) => item.startsWith('Prompt akhir')), 'mati: muat lagi');
  await settings({ faceLock: true });
  await api('PATCH', inProject(`/panels/${panel.id}`), { prompt: original });
});

test('Codex: aturan di akhir prompt gambar; lampiran dan detail wajah yang dibuang tidak berubah; layar = server', async () => {
  await settings({ faceLock: true });
  const on = await bothSides('Intro');
  assert.equal(paragraphs(on.server).at(-1), plan.FACE_LOCK_TEXT);
  assert.equal(on.client.prompt, on.server, '"Lihat prompt akhir" Codex = prompt gambar yang dikirim');
  assert.ok(on.planned.prompt.endsWith(`Image prompt:\n${on.server}`), 'instruksi Codex membawa prompt yang sama');
  await settings({ faceLock: false });
  const off = await bothSides('Intro');
  assert.ok(!off.server.includes('Face lock'));
  assert.equal(off.client.prompt, off.server);
  assert.deepEqual([on.planned.inputs, on.planned.droppedFaces], [off.planned.inputs, off.planned.droppedFaces], 'aturan tidak memicu pembuangan lampiran');
  assert.equal(on.planned.inputs.length, 5);
  assert.equal(on.planned.droppedFaces, 5);
  await settings({ faceLock: true });
});

test('lembar storyboard dan varian berarahan: aturan tetap paragraf terakhir di varian 1 sampai 12', async () => {
  const { p, scene, panel } = await panelOf('Chorus');
  const members = p.assets.filter((asset) => asset.kind === 'character');
  const items = members.slice(0, 2).map((asset, index) => ({ title: `Sub ${index + 1}`, prompt: `@{${asset.id}} menoleh ke kamera, close-up.` }));
  const subs = (await api('POST', inProject(`/scenes/${scene.id}/panels`), { items, parentId: panel.id })).data.panelIds;
  for (const [index, id] of subs.entries()) await api('PATCH', inProject(`/panels/${id}`), { assetIds: [members[index].id] });
  await api('PATCH', inProject(`/panels/${panel.id}`), { storyboardSheet: true });

  const sheet = await bothSides('Chorus', { variants: 3 });
  assert.ok(sheet.planned.storyboard, 'rencana lembar');
  assert.equal(paragraphs(sheet.server).at(-1), plan.FACE_LOCK_TEXT);
  assert.equal(sheet.client.prompt, sheet.server, 'prompt akhir lembar di layar = server');
  for (let index = 1; index <= store.VARIANTS_MAX; index += 1) {
    const prompt = store.variantPrompt(sheet.server, index);
    assert.equal(paragraphs(prompt).at(-1), plan.FACE_LOCK_TEXT, `varian ${index}`);
    if (index > 1) assert.ok(prompt.startsWith(`Alternate take ${index} of this image:`), `varian ${index}: arahan tetap di depan`);
  }

  // Codex: panel dan sub yang sama dengan model Codex.
  for (const id of [panel.id, ...subs]) await api('PATCH', inProject(`/panels/${id}`), { model: 'codex' });
  const codex = await bothSides('Chorus');
  assert.ok(codex.planned.storyboard);
  assert.equal(paragraphs(codex.server).at(-1), plan.FACE_LOCK_TEXT);
  assert.equal(codex.client.prompt, codex.server);
  assert.equal(paragraphs(store.variantPrompt(codex.server, 2)).at(-1), plan.FACE_LOCK_TEXT);
});
