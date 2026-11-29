// Tinggi dan berat badan Karakter (docs/kontrak-aset.md bagian 11): validasi di rute aset, frasa di prompt panel dan
// lembar (Topview dan Codex), lembar setelan, dan salinan di klien. Server sungguhan dan MCP Topview tiruan; tanpa
// kredit, tanpa Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finalPrompt } from '../public/js/aset.js';
import * as versi from '../public/js/versi.js';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { ayLikeV9, writeProject } from './fixtures/tandai-proyek.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const OLD_ID = 'pr_7b0d7b0d7b0d';
const realFetch = globalThis.fetch;

// server/plan.mjs dan codex-image.mjs dimuat sesudah lingkungan tes siap (before): config.mjs membaca folder data dan
// port saat dimuat.
let plan;
let codexImage;
let fake;
let app;
let dataDir;
let mv;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '', id = mv) => `/api/projects/${id}${route}`;
const project = async (id = mv) => (await api('GET', inProject('', id))).data;
const newAsset = async (input) => (await api('POST', inProject('/assets'), input)).data.asset;
const patchAsset = (id, patch) => api('PATCH', inProject(`/assets/${id}`), patch);

let oldDir;
let oldText;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tinggi-berat-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  // Proyek lama: skema 9 berbentuk data Ay, aset Karakter tanpa isian tinggi dan berat.
  oldDir = writeProject(dataDir, ayLikeV9(OLD_ID));
  oldText = fs.readFileSync(path.join(oldDir, 'project.json'), 'utf8');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  plan = await import('../server/plan.mjs');
  codexImage = await import('../server/codex-image.mjs');
  mv = (await api('POST', '/api/projects', { title: 'Tinggi berat' })).data.projectId;
  await api('POST', inProject('/canvases'), { name: 'Tinggi berat' });
  // Kalimat bar sinema dimatikan supaya contoh prompt di bawah hanya memuat frasa tinggi dan berat.
  await api('PATCH', inProject('/settings'), { stylePrompt: 'Gaya uji.', aspectRatio: '16:9', cinemaBars: false });
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- Fungsi murni ----------

const character = (id, name, heightCm, weightKg, description = '') => ({ id, kind: 'character', name, description, images: [], faceImages: [], ...(heightCm ? { heightCm } : {}), ...(weightKg ? { weightKg } : {}) });
const pureProject = (assets) => ({ settings: { stylePrompt: 'Gaya uji.' }, assets });
const panelWith = (assets, prompt = 'Mereka berdiri berjajar.') => ({ prompt, assetIds: assets.map((asset) => asset.id) });
const scene = { styleOverride: '' };

test('frasa satu Karakter: tinggi dan berat, hanya tinggi, hanya berat, tanpa isian', (t) => {
  const vinka = character('as_000000000001', 'Vinka', 158, 50, 'Woman, white blazer.');
  assert.equal(plan.bodyText(vinka), 'Vinka: about 158 cm tall, about 50 kg.');
  assert.equal(plan.bodyText(character('a', 'Yusuf', 170, null)), 'Yusuf: about 170 cm tall.');
  assert.equal(plan.bodyText(character('a', 'Yusuf', null, 68)), 'Yusuf: about 68 kg.');
  assert.equal(plan.bodyText(character('a', 'Yusuf')), '');
  assert.equal(plan.bodyText({ kind: 'prop', name: 'Kunci', heightCm: 158 }), '', 'bukan Karakter');

  const prompt = plan.composePrompt(pureProject([vinka]), scene, panelWith([vinka], 'Vinka berjalan.'));
  assert.equal(prompt, 'Vinka berjalan.\n\nWoman, white blazer. Vinka: about 158 cm tall, about 50 kg.\n\nGaya uji.');
  assert.doesNotMatch(prompt, /Height/, 'satu Karakter: tanpa kalimat urutan tinggi');
  t.diagnostic(`prompt satu Karakter:\n${prompt}`);

  const bare = character('as_000000000002', 'Tanpa', null, null, 'Man in grey.');
  assert.equal(plan.composePrompt(pureProject([bare]), scene, panelWith([bare], 'Tanpa berjalan.')), 'Tanpa berjalan.\n\nMan in grey.\n\nGaya uji.', 'tanpa isian: prompt seperti sebelum fitur ini');
  // Karakter tanpa deskripsi tetapi punya tinggi tetap mendapat frasanya.
  const noText = character('as_000000000003', 'Rina', 160, null);
  assert.equal(plan.composePrompt(pureProject([noText]), scene, panelWith([noText], 'Rina duduk.')), 'Rina duduk.\n\nRina: about 160 cm tall.\n\nGaya uji.');
});

test('dua Karakter atau lebih: satu kalimat urutan tinggi, yang sama tinggi disebut sama tinggi', (t) => {
  const siswandi = character('as_000000000011', 'Siswandi', 178, 80, 'Man, navy suit.');
  const yusuf = character('as_000000000012', 'Yusuf', 170, 68, 'Man, grey suit.');
  const vinka = character('as_000000000013', 'Vinka', 158, 50, 'Woman, white blazer.');
  const order = plan.heightOrderText([vinka, siswandi, yusuf]);
  assert.equal(order, 'Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm), then Vinka (158 cm).');
  assert.equal(plan.heightOrderText([yusuf, vinka]), 'Height order when they stand together: Yusuf is the tallest (170 cm), then Vinka (158 cm).');
  assert.equal(plan.heightOrderText([siswandi]), '', 'satu Karakter bertinggi');
  assert.equal(plan.heightOrderText([siswandi, character('x', 'Tanpa')]), '', 'Karakter tanpa tinggi tidak dihitung');
  assert.equal(plan.heightOrderText([siswandi, { kind: 'prop', name: 'Tiang', heightCm: 300 }]), '', 'aset bukan Karakter tidak dihitung');

  const same = character('as_000000000014', 'Bima', 170, null);
  assert.equal(plan.heightOrderText([yusuf, same]), 'Height when they stand together: Yusuf and Bima are the same height (170 cm).');
  assert.equal(
    plan.heightOrderText([vinka, yusuf, same, siswandi]),
    'Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf and Bima at the same height (170 cm), then Vinka (158 cm).',
  );
  const tall = character('as_000000000015', 'Dodi', 178, null);
  assert.equal(
    plan.heightOrderText([siswandi, tall, vinka]),
    'Height order when they stand together: Siswandi and Dodi are the tallest, at the same height (178 cm), then Vinka (158 cm).',
  );

  const assets = [siswandi, yusuf, vinka];
  const prompt = plan.composePrompt(pureProject(assets), scene, panelWith(assets));
  assert.equal(
    prompt,
    [
      'Mereka berdiri berjajar.',
      'Man, navy suit. Siswandi: about 178 cm tall, about 80 kg.',
      'Man, grey suit. Yusuf: about 170 cm tall, about 68 kg.',
      'Woman, white blazer. Vinka: about 158 cm tall, about 50 kg.',
      order,
      'Gaya uji.',
    ].join('\n\n'),
  );
  assert.equal(prompt.split('Height order').length, 2, 'kalimat urutan hanya sekali');
  t.diagnostic(`prompt tiga Karakter:\n${prompt}`);
  t.diagnostic(`prompt dua Karakter sama tinggi:\n${plan.composePrompt(pureProject([yusuf, same]), scene, panelWith([yusuf, same]))}`);

  // Panjang yang ditambahkan aset ikut menghitung frasa badan dan kalimat urutan (pesan batas prompt memakai angka ini).
  const added = prompt.length - 'Mereka berdiri berjajar.'.length - '\n\nGaya uji.'.length;
  assert.equal(plan.assetCharCount(pureProject(assets), panelWith(assets)), added);
  const long = plan.validatePrompt(panelWith(assets), 'x'.repeat(4001), added);
  assert.match(long, new RegExp(`Deskripsi aset menyumbang ${added} karakter`));
});

test('acuan bergambar: frasa badan memakai nama, token acuan tetap satu per aset', () => {
  const vinka = character('as_000000000021', 'Vinka', 158, 50, 'Woman, white blazer.');
  const yusuf = character('as_000000000022', 'Yusuf', 170, null, 'Man, grey suit.');
  const mentions = new Map([[vinka.id, 'chr_1'], [yusuf.id, 'chr_2']]);
  const prompt = plan.composePrompt(pureProject([vinka, yusuf]), scene, panelWith([vinka, yusuf], `@{${vinka.id}} menyapa @{${yusuf.id}}.`), mentions);
  assert.equal(
    prompt,
    [
      '<<@chr_1>> menyapa <<@chr_2>>.',
      'Identity reference Vinka: Woman, white blazer. Vinka: about 158 cm tall, about 50 kg.',
      'Identity reference Yusuf: Man, grey suit. Yusuf: about 170 cm tall.',
      'Height order when they stand together: Yusuf is the tallest (170 cm), then Vinka (158 cm).',
      'Gaya uji.',
      plan.FACE_LOCK_TEXT,
    ].join('\n\n'),
  );
  assert.equal(prompt.split('<<@chr_1>>').length, 2);
  assert.equal(prompt.split('<<@chr_2>>').length, 2);
});

test('lembar storyboard beberapa Karakter: frasa tiap Karakter dan satu kalimat urutan, tidak bertabrakan dengan bentuk frame dan bar sinema', (t) => {
  const vinka = character('as_000000000031', 'Vinka', 158, 50, 'Woman, white blazer.');
  const yusuf = character('as_000000000032', 'Yusuf', 170, 68, 'Man, grey suit.');
  const siswandi = character('as_000000000033', 'Siswandi', 178, null, 'Man, navy suit.');
  const assets = [vinka, yusuf, siswandi];
  const panels = [
    { id: 'p', title: 'Induk', prompt: 'Induk.', assetIds: [], storyboardSheet: true },
    { id: 's1', parentId: 'p', title: 'Sapa', prompt: `@{${vinka.id}} menyapa @{${yusuf.id}}.`, assetIds: [vinka.id, yusuf.id] },
    { id: 's2', parentId: 'p', title: 'Masuk', prompt: `@{${siswandi.id}} masuk.`, assetIds: [siswandi.id] },
  ];
  const band = plan.cinemaBand({}, '16:9');
  const sheet = plan.sheetOf({ panels }, panels[0], { frameRatio: '16:9', cinema: plan.cinemaSentence(band, true) });
  assert.deepEqual(sheet.panel.assetIds, [vinka.id, yusuf.id, siswandi.id]);
  const prompt = plan.composePrompt(pureProject(assets), scene, sheet.panel);
  const paragraphs = prompt.split('\n\n');
  assert.deepEqual(paragraphs.slice(1), [
    'Woman, white blazer. Vinka: about 158 cm tall, about 50 kg.',
    'Man, grey suit. Yusuf: about 170 cm tall, about 68 kg.',
    'Man, navy suit. Siswandi: about 178 cm tall.',
    'Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm), then Vinka (158 cm).',
    'Gaya uji.',
  ]);
  // Kalimat bentuk frame dan bar sinema berbicara tentang frame; frasa badan hanya tentang orangnya.
  assert.match(paragraphs[0], /one landscape 16:9 picture/);
  assert.match(paragraphs[0], /Compose every frame for a 2\.39:1 cinema crop/);
  assert.doesNotMatch(paragraphs.slice(1).join(' '), /frame|bar|crop/i);
  t.diagnostic(`prompt lembar tiga Karakter:\n${prompt}`);
});

test('lembar setelan (desain ulang busana): tinggi dan berat ikut di baris Person', (t) => {
  const asset = character('as_000000000041', 'Vinka', 158, 50, 'Woman, short hair.');
  const outfit = { name: 'Blazer putih', description: 'White blazer, black trousers.' };
  const text = codexImage.outfitPrompt({ asset, outfit, instruction: '', stylePrompt: '' });
  assert.match(text, /^Person: Vinka\. Woman, short hair\. Vinka: about 158 cm tall, about 50 kg\.$/m);
  assert.match(codexImage.outfitPrompt({ asset: character('a', 'Rina'), outfit, instruction: '', stylePrompt: '' }), /^Person: Rina\.$/m, 'tanpa isian: baris lama');
  t.diagnostic(`prompt lembar setelan:\n${text}`);
});

test('salinan klien sama dengan server: bodyText, heightOrderText, dan prompt akhir di panel', () => {
  const cast = [
    character('as_000000000051', 'Siswandi', 178, 80, 'Man, navy suit.'),
    character('as_000000000052', 'Yusuf', 170, null, 'Man, grey suit.'),
    character('as_000000000053', 'Bima', 170, 70),
    character('as_000000000054', 'Vinka', null, 50, 'Woman, white blazer.'),
    character('as_000000000055', 'Tanpa'),
    { id: 'as_000000000056', kind: 'style', name: 'Gaya', description: 'Pearl-white soundstage.', images: [] },
  ];
  for (const asset of cast) assert.equal(versi.bodyText(asset), plan.bodyText(asset), asset.name);
  for (const group of [cast, cast.slice(0, 2), cast.slice(1, 3), cast.slice(3), []]) {
    assert.equal(versi.heightOrderText(group), plan.heightOrderText(group));
  }
  const proj = { settings: { stylePrompt: 'Gaya uji.', aspectRatio: '16:9', cinemaBars: false }, assets: cast };
  const panel = panelWith(cast, `@{${cast[0].id}} dan @{${cast[1].id}} berdiri.`);
  const mentions = new Map([[cast[0].id, 'chr_1'], [cast[1].id, 'chr_2']]);
  for (const map of [null, mentions]) {
    const client = finalPrompt(proj, scene, panel, map);
    assert.equal(client.prompt, plan.composePrompt(proj, scene, panel, map));
    assert.equal(client.assetChars, plan.assetCharCount(proj, panel, map));
  }
});

test('isian angka di layar: kosong jadi null, di luar batas atau bukan bilangan bulat tidak dikirim', () => {
  const [height, weight] = versi.BODY_FIELDS;
  assert.deepEqual([height.key, height.label, height.min, height.max], ['heightCm', 'Tinggi badan (cm)', 50, 250]);
  assert.deepEqual([weight.key, weight.label, weight.min, weight.max], ['weightKg', 'Berat badan (kg)', 20, 250]);
  assert.equal(versi.bodyValue('', height), null);
  assert.equal(versi.bodyValue('   ', height), null);
  assert.equal(versi.bodyValue(' 158 ', height), 158);
  assert.equal(versi.bodyValue('50', height), 50);
  assert.equal(versi.bodyValue('250', height), 250);
  for (const text of ['1', '15', '49', '251', '158.5', '158,5', 'abc', '1e2x']) assert.equal(versi.bodyValue(text, height), undefined, text);
  // Tulisan yang dimengerti Number() tetapi bukan digit saja: semuanya bernilai 50 sampai 250, jadi dulu lolos.
  for (const text of ['1e2', '60.', '+60', ' 1e2 ', '60.0', '0x64', '1E2', '.6e2']) assert.equal(versi.bodyValue(text, height), undefined, text);
  // Nol di depan tetap digit saja: dibaca sebagai angkanya, lalu dicek batasnya seperti biasa.
  assert.equal(versi.bodyValue('060', weight), 60);
  assert.equal(versi.bodyValue('049', height), undefined);
  assert.equal(versi.bodyValue('000', weight), undefined);
  assert.equal(versi.bodyValue('20', weight), 20);
  assert.equal(versi.bodyValue('19', weight), undefined);
});

// ---------- Rute aset ----------

test('validasi: bilangan bulat 50 sampai 250 cm dan 20 sampai 250 kg, kosong boleh, hanya aset Karakter', async () => {
  const vinka = await newAsset({ kind: 'character', name: 'Vinka', description: 'Woman, white blazer.', heightCm: 158, weightKg: 50 });
  assert.deepEqual([vinka.heightCm, vinka.weightKg], [158, 50], 'bisa diisi saat membuat aset');

  const heightError = 'Tinggi badan harus bilangan bulat 50 sampai 250 cm, atau kosong.';
  const weightError = 'Berat badan harus bilangan bulat 20 sampai 250 kg, atau kosong.';
  for (const value of [49, 251, 158.5, '158', true, -170]) {
    const res = await patchAsset(vinka.id, { heightCm: value });
    assert.deepEqual([res.status, res.data.error], [400, heightError], `tinggi ${JSON.stringify(value)}`);
  }
  for (const value of [19, 251, 50.5, '50', false]) {
    const res = await patchAsset(vinka.id, { weightKg: value });
    assert.deepEqual([res.status, res.data.error], [400, weightError], `berat ${JSON.stringify(value)}`);
  }
  const saved = (await project()).assets.find((asset) => asset.id === vinka.id);
  assert.deepEqual([saved.heightCm, saved.weightKg], [158, 50], 'nilai yang ditolak tidak mengubah apa pun');

  for (const [patch, expected] of [[{ heightCm: 50, weightKg: 20 }, [50, 20]], [{ heightCm: 250, weightKg: 250 }, [250, 250]], [{ heightCm: null }, [null, 250]], [{ weightKg: null }, [null, null]]]) {
    assert.equal((await patchAsset(vinka.id, patch)).status, 200, JSON.stringify(patch));
    const now = (await project()).assets.find((asset) => asset.id === vinka.id);
    assert.deepEqual([now.heightCm, now.weightKg], expected);
  }

  const prop = await newAsset({ kind: 'prop', name: 'Kunci', description: 'Chrome key.' });
  const wrongKind = await patchAsset(prop.id, { heightCm: 100 });
  assert.deepEqual([wrongKind.status, wrongKind.data.error], [400, 'Tinggi dan berat badan hanya untuk aset Karakter.']);
  assert.equal((await api('POST', inProject('/assets'), { kind: 'environment', name: 'Aula', weightKg: 60 })).status, 400);
  assert.equal((await patchAsset(prop.id, { heightCm: null })).status, 200, 'mengosongkan di aset lain tidak ditolak');
  assert.equal((await api('POST', inProject('/assets'), { kind: 'character', name: 'Salah', heightCm: 300 })).status, 400);
  assert.ok(!(await project()).assets.some((asset) => asset.name === 'Salah'), 'aset dengan isian tidak sah tidak dibuat');
});

test('proyek lama tanpa isian: dimuat tanpa ditulis ulang, prompt sama dengan sebelum fitur ini', async () => {
  assert.equal(fs.readFileSync(path.join(oldDir, 'project.json'), 'utf8'), oldText, 'berkas proyek lama tidak ditulis ulang saat dimuat');
  const old = await project(OLD_ID);
  assert.equal(old.version, 9, 'skema tidak naik');
  const members = old.assets.filter((asset) => asset.kind === 'character');
  assert.ok(members.length >= 2);
  for (const asset of old.assets) {
    assert.equal('heightCm' in asset, false, asset.name);
    assert.equal('weightKg' in asset, false, asset.name);
    assert.equal(plan.bodyText(asset), '');
  }
  // Prompt panel Intro (menyebut semua member) disusun seperti sebelum fitur ini: prompt, deskripsi aset, gaya, aset Gaya.
  const scene0 = old.scenes.find((item) => item.title === 'Intro');
  const [panel] = scene0.panels;
  const picked = panel.assetIds.map((id) => old.assets.find((asset) => asset.id === id));
  const texts = (kinds) => picked.filter((asset) => kinds(asset.kind) && asset.description.trim()).map((asset) => asset.description.trim());
  const expected = [
    plan.renderMentions(old, panel.prompt.trim(), null),
    ...texts((kind) => kind !== 'style'),
    old.settings.stylePrompt.trim(),
    ...texts((kind) => kind === 'style'),
  ].filter(Boolean).join('\n\n');
  const prompt = plan.composePrompt(old, scene0, panel);
  assert.equal(prompt, expected);
  assert.doesNotMatch(prompt, /cm tall|about \d+ kg|Height/);

  // Mengisi satu member di proyek lama: hanya frasa member itu yang bertambah, tanpa kalimat urutan.
  const [first, second] = members;
  assert.equal((await api('PATCH', inProject(`/assets/${first.id}`, OLD_ID), { heightCm: 165 })).status, 200);
  let now = await project(OLD_ID);
  let next = plan.composePrompt(now, scene0, panel);
  assert.ok(next.includes(`${first.name}: about 165 cm tall.`));
  assert.doesNotMatch(next, /Height/);
  // Member kedua diisi: kalimat urutan muncul.
  assert.equal((await api('PATCH', inProject(`/assets/${second.id}`, OLD_ID), { heightCm: 158, weightKg: 50 })).status, 200);
  now = await project(OLD_ID);
  next = plan.composePrompt(now, scene0, panel);
  assert.ok(next.includes(`Height order when they stand together: ${first.name} is the tallest (165 cm), then ${second.name} (158 cm).`), next);
  assert.equal(now.version, 9);
});

test('pratinjau generate lewat Topview tiruan: frasa badan dan urutan tinggi ikut di prompt yang dikirim', async (t) => {
  const mounted = async (input) => {
    const asset = await newAsset(input);
    const response = await realFetch(`${BASE}${inProject(`/assets/${asset.id}/images`)}?name=utama.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
    assert.equal(response.status, 200);
    assert.equal((await api('POST', inProject(`/assets/${asset.id}/topview`))).status, 200);
    return asset;
  };
  const siswandi = await mounted({ kind: 'character', name: 'Siswandi', description: 'Man, navy suit.', heightCm: 178, weightKg: 80 });
  const yusuf = await mounted({ kind: 'character', name: 'Yusuf', description: 'Man, grey suit.', heightCm: 170 });
  const sceneId = (await api('POST', inProject('/scenes'))).data.sceneId;
  const panelId = (await api('POST', inProject(`/scenes/${sceneId}/panels`))).data.panelId;
  await api('PATCH', inProject(`/panels/${panelId}`), { title: 'Sapa', prompt: `@{${siswandi.id}} menyapa @{${yusuf.id}}.` });
  const { status, data } = await api('POST', inProject('/generate/preview'), { panelIds: [panelId] });
  assert.equal(status, 200, JSON.stringify(data));
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  const paragraphs = item.prompt.split('\n\n');
  assert.match(paragraphs[1], /^Identity reference Siswandi: Man, navy suit\. Siswandi: about 178 cm tall, about 80 kg\.$/);
  assert.match(paragraphs[2], /^Identity reference Yusuf: Man, grey suit\. Yusuf: about 170 cm tall\.$/);
  assert.equal(paragraphs[3], 'Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm).');
  assert.equal(paragraphs[4], 'Gaya uji.');
  assert.equal(item.assetChars, paragraphs.slice(1, 4).reduce((sum, text) => sum + text.length + 2, 0), 'assetChars menghitung frasa badan dan kalimat urutan');
  t.diagnostic(`prompt pratinjau Topview dua Karakter:\n${item.prompt}`);
});
