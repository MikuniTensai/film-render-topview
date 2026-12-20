// A1 dan A3: skema versi 4 (aset), migrasi dari versi 3 dan 2, penyimpanan aset, dan komposisi prompt.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir;
let store;
let plan;
const V3_ID = 'pr_333333333333';
const V2_ID = 'pr_222222222222';
const V3_OLD_BACKUP_ID = 'pr_3b3b3b3b3b3b';
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const panel = (id, extra = {}) => ({ id, title: 'Panel 1', prompt: 'Lima orang berjalan.', aspectRatio: null, images: [], activeImageId: null, job: null, ...extra });

// Bentuk versi 3 menurut docs/kontrak-claude.md bagian 6.
const v3 = (id) => ({
  id,
  version: 3,
  title: 'Proyek v3',
  createdAt: '2026-11-24T00:00:00.000Z',
  updatedAt: '2026-11-24T01:00:00.000Z',
  brief: { videoType: 'mv', videoTypeLabel: '', source: 'lirik', story: 'cerita', sceneCount: null, createdAt: '2026-11-24T00:00:00.000Z' },
  settings: { canvasId: 'c1', canvasName: 'Canvas', model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: 'GAYA DEFAULT' },
  scenes: [
    {
      id: 'sc_aaaaaaaaaaaa',
      title: 'Intro',
      concept: 'Konsep',
      lyrics: 'lirik',
      note: 'catatan',
      styleOverride: '',
      draft: { id: 'df_aaaaaaaaaaaa', jobId: 'cj_aaaaaaaaaaaa', createdAt: '2026-11-24T00:00:00.000Z', requested: ['note'], instruction: '', fields: { note: 'Usulan' } },
      panels: [
        panel('pn_aaaaaaaaaaaa', { images: [{ id: 'img_aaaaaaaaaaaa', file: 'img_aaaaaaaaaaaa.png', nodeId: 'node_1' }], activeImageId: 'img_aaaaaaaaaaaa' }),
        panel('pn_bbbbbbbbbbbb', { title: 'Panel 2' }),
      ],
    },
  ],
});
const v2 = (id) => {
  const { brief, ...rest } = v3(id);
  const scenes = rest.scenes.map(({ concept, draft, ...scene }) => scene);
  return { ...rest, version: 2, scenes };
};
const projectPath = (id, name = 'project.json') => path.join(dataDir, 'projects', id, name);
const v3Text = JSON.stringify(v3(V3_ID), null, 2);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v4-'));
  const write = (id, project) => {
    fs.mkdirSync(path.join(dataDir, 'projects', id, 'images'), { recursive: true });
    fs.writeFileSync(projectPath(id), JSON.stringify(project, null, 2));
    fs.writeFileSync(path.join(dataDir, 'projects', id, 'images', 'img_aaaaaaaaaaaa.png'), PNG);
  };
  write(V3_ID, v3(V3_ID));
  write(V2_ID, v2(V2_ID));
  write(V3_OLD_BACKUP_ID, v3(V3_OLD_BACKUP_ID));
  fs.writeFileSync(projectPath(V3_OLD_BACKUP_ID, 'project.v3.json'), 'salinan-lama');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  store = await import('../server/store.mjs');
  plan = await import('../server/plan.mjs');
  store.loadProjects();
  await store.flushWrites();
});

// Penyimpanan store berjalan di belakang; folder dihapus sesudah tulisannya selesai, kalau tidak rmSync bisa
// gagal ENOTEMPTY (terjadi di runner macOS).
after(async () => {
  await store.flushWrites();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---------- A1: migrasi ----------

// Field versi 5 (video) diuji di schema-v5.test.mjs; di sini dibuang supaya perbandingan versi 4 tetap utuh.
const dropV5Settings = ({ songDurationSec, videoModel, ...settings }) => settings;

test('versi 3 naik ke 4: assets [] dan assetIds [] di tiap panel, field lain tidak berubah', () => {
  const project = store.getProject(V3_ID);
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.deepEqual(project.assets, []);
  const old = v3(V3_ID);
  const { version, assets, scenes, music, ...rest } = project;
  const { version: oldVersion, scenes: oldScenes, ...oldRest } = old;
  assert.deepEqual({ ...rest, settings: dropV5Settings(rest.settings) }, oldRest);
  assert.deepEqual(
    scenes.map(({ clips, lipSync, ...scene }) => ({ ...scene, panels: scene.panels.map(({ assetIds, model, ...item }) => (assert.deepEqual(assetIds, []), item)) })),
    oldScenes,
  );
  const onDisk = JSON.parse(fs.readFileSync(projectPath(V3_ID), 'utf8'));
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.deepEqual(onDisk.assets, []);
  assert.deepEqual(onDisk.scenes[0].panels[1].assetIds, []);
  assert.ok(fs.statSync(path.join(dataDir, 'projects', V3_ID, 'assets')).isDirectory());
});

test('versi 2 naik ke 4 lewat jalur versi 3: concept, draft, brief, assets, assetIds', () => {
  const project = store.getProject(V2_ID);
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.equal(project.brief, null);
  assert.deepEqual(project.assets, []);
  assert.equal(project.scenes[0].concept, '');
  assert.equal(project.scenes[0].draft, null);
  assert.deepEqual(project.scenes[0].panels.map((item) => item.assetIds), [[], []]);
  assert.equal(JSON.parse(fs.readFileSync(projectPath(V2_ID, 'project.v2.json'), 'utf8')).version, 2);
});

test('salinan project.v3.json dibuat sebelum upgrade pertama dan tidak pernah ditimpa', () => {
  assert.equal(fs.readFileSync(projectPath(V3_ID, 'project.v3.json'), 'utf8'), v3Text);
  assert.equal(fs.readFileSync(projectPath(V3_OLD_BACKUP_ID, 'project.v3.json'), 'utf8'), 'salinan-lama');
});

test('proyek versi 4 yang dimuat ulang tidak ditulis lagi', async () => {
  const before = fs.statSync(projectPath(V3_ID)).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 20));
  store.loadProjects();
  await store.flushWrites();
  assert.equal(fs.statSync(projectPath(V3_ID)).mtimeMs, before);
});

test('proyek dan panel baru membawa field versi 4', () => {
  const project = store.createProject({ title: 'Baru', template: 'great-to-grow' });
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.deepEqual(project.assets, []);
  assert.ok(project.scenes.every((scene) => scene.panels.every((item) => Array.isArray(item.assetIds) && !item.assetIds.length)));
  const added = store.addPanel(project.id, project.scenes[0].id);
  assert.deepEqual(added.assetIds, []);
});

// ---------- A1 dan A2: penyimpanan aset ----------

test('buat aset: kategori lima nilai, nama wajib, batas panjang', async () => {
  const asset = await store.createAsset(V3_ID, { kind: 'character', name: '  M1 ', description: 'Woman in a white blazer.' });
  assert.match(asset.id, /^as_[0-9a-f]{12}$/);
  assert.equal(asset.name, 'M1');
  assert.deepEqual(
    { prompt: asset.prompt, images: asset.images, activeImageId: asset.activeImageId, job: asset.job, draft: asset.draft, topview: asset.topview },
    { prompt: '', images: [], activeImageId: null, job: null, draft: null, topview: {} },
  );
  const bad = [
    { kind: 'product', name: 'X' },
    { kind: 'object', name: 'X' },
    { name: 'X' },
    { kind: 'prop' },
    { kind: 'prop', name: '   ' },
    { kind: 'prop', name: 'x'.repeat(81) },
    { kind: 'prop', name: 'X', description: 'x'.repeat(601) },
    { kind: 'prop', name: 'X', prompt: 'x'.repeat(3501) },
    { kind: 'prop', name: 'X', warna: 'merah' },
    { kind: 'prop', name: 5 },
  ];
  for (const input of bad) await assert.rejects(store.createAsset(V3_ID, input), store.InputError, JSON.stringify(input).slice(0, 60));
  assert.equal(store.getProject(V3_ID).assets.length, 1);
});

test('jadikan aset dari gambar panel: disalin ke assets/, tetap ada setelah gambar panel dihapus', async () => {
  const asset = await store.createAsset(V3_ID, {
    kind: 'prop',
    name: 'Kunci krom',
    fromImage: { panelId: 'pn_aaaaaaaaaaaa', imageId: 'img_aaaaaaaaaaaa' },
  });
  const [image] = asset.images;
  assert.match(image.file, /^ai_[0-9a-f]{12}\.png$/);
  assert.equal(image.mime, 'image/png');
  assert.equal(image.source, 'panel');
  assert.deepEqual(image.from, { panelId: 'pn_aaaaaaaaaaaa', imageId: 'img_aaaaaaaaaaaa' });
  assert.equal(asset.activeImageId, image.id);
  const copy = path.join(dataDir, 'projects', V3_ID, 'assets', image.file);

  await store.deleteImage(V3_ID, 'pn_aaaaaaaaaaaa', 'img_aaaaaaaaaaaa');
  assert.ok(fs.existsSync(path.join(dataDir, 'projects', V3_ID, 'trash', 'img_aaaaaaaaaaaa.png')));
  assert.deepEqual(fs.readFileSync(copy), PNG);
  assert.equal(store.findAsset(V3_ID, asset.id).asset.images.length, 1);

  // Gambar panel yang sudah tidak ada tidak bisa diambil lagi.
  await assert.rejects(store.addAssetImageFromPanel(V3_ID, asset.id, { panelId: 'pn_aaaaaaaaaaaa', imageId: 'img_aaaaaaaaaaaa' }), store.NotFoundError);
});

test('unggah: PNG dan JPEG dari byte awal, lainnya 415, nama kiriman hanya teks tampilan', async () => {
  const asset = await store.createAsset(V3_ID, { kind: 'environment', name: 'Soundstage' });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
  await store.addAssetUpload(V3_ID, asset.id, jpeg, '../../x.png');
  await store.addAssetUpload(V3_ID, asset.id, PNG, 'C:\\Users\\ay\\m1-acuan.png');
  const [first, second] = asset.images;
  assert.match(first.file, /^ai_[0-9a-f]{12}\.jpg$/);
  assert.equal(first.mime, 'image/jpeg');
  assert.equal(first.originalName, 'x.png');
  assert.equal(second.originalName, 'm1-acuan.png');
  assert.ok(!fs.existsSync(path.join(dataDir, 'x.png')));
  assert.ok(!fs.existsSync(path.join(dataDir, 'projects', 'x.png')));

  const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  for (const bytes of [webp, svg, Buffer.from('GIF89a')]) {
    await assert.rejects(store.addAssetUpload(V3_ID, asset.id, bytes, 'x.png'), (err) => err.status === 415);
  }
  await assert.rejects(store.addAssetUpload(V3_ID, asset.id, Buffer.alloc(0), 'x.png'), store.InputError);
  const big = Buffer.concat([PNG, Buffer.alloc(store.UPLOAD_MAX_BYTES)]);
  await assert.rejects(store.addAssetUpload(V3_ID, asset.id, big, 'x.png'), (err) => err.status === 413);
  assert.equal(asset.images.length, 2);
});

test('hapus gambar aset dan aset: berkas pindah ke trash/, gambar utama bergeser', async () => {
  const { asset } = store.findAsset(V3_ID, store.getProject(V3_ID).assets.find((item) => item.name === 'Soundstage').id);
  const [first, second] = asset.images;
  await store.deleteAssetImage(V3_ID, asset.id, first.id);
  assert.equal(asset.activeImageId, second.id);
  assert.ok(fs.existsSync(path.join(dataDir, 'projects', V3_ID, 'trash', first.file)));
  await store.deleteAsset(V3_ID, asset.id);
  assert.ok(fs.existsSync(path.join(dataDir, 'projects', V3_ID, 'trash', second.file)));
  assert.throws(() => store.findAsset(V3_ID, asset.id), store.NotFoundError);
});

test('aset dipakai panel: hapus tanpa konfirmasi 409 dengan daftar panel, dengan konfirmasi id dilepas', async () => {
  const asset = await store.createAsset(V3_ID, { kind: 'custom', name: 'Sementara' });
  store.updatePanel(V3_ID, 'pn_bbbbbbbbbbbb', { assetIds: [asset.id] });
  await assert.rejects(store.deleteAsset(V3_ID, asset.id), (err) => {
    assert.equal(err.status, 409);
    assert.equal(err.code, 'asset-in-use');
    assert.deepEqual(err.extra.panels, [{ sceneId: 'sc_aaaaaaaaaaaa', panelId: 'pn_bbbbbbbbbbbb', sceneTitle: 'Intro', panelTitle: 'Panel 2' }]);
    return true;
  });
  assert.ok(store.findAsset(V3_ID, asset.id));
  await store.deleteAsset(V3_ID, asset.id, { confirm: true });
  assert.deepEqual(store.findPanel(V3_ID, 'pn_bbbbbbbbbbbb').panel.assetIds, []);
});

// ---------- A3: pilihan per panel dan komposisi prompt ----------

test('assetIds panel: id asing, duplikat, bukan daftar, dan lebih dari batas ditolak', async () => {
  const [m1] = store.getProject(V3_ID).assets;
  const other = await store.createAsset(V2_ID, { kind: 'prop', name: 'Milik proyek lain' });
  const bad = [[other.id], [m1.id, m1.id], m1.id, [5], Array.from({ length: store.MAX_PANEL_ASSETS + 1 }, () => m1.id)];
  for (const assetIds of bad) assert.throws(() => store.updatePanel(V3_ID, 'pn_bbbbbbbbbbbb', { assetIds }), store.InputError);
  assert.deepEqual(store.findPanel(V3_ID, 'pn_bbbbbbbbbbbb').panel.assetIds, []);
});

test('composePrompt: tanpa aset sama persis dengan sebelumnya', () => {
  const project = { settings: { stylePrompt: 'GAYA DEFAULT' }, assets: [] };
  assert.equal(plan.composePrompt(project, { styleOverride: '' }, { prompt: ' Lima orang berjalan. ', assetIds: [] }), 'Lima orang berjalan.\n\nGAYA DEFAULT');
  // Proyek dan panel versi lama tanpa field aset.
  assert.equal(plan.composePrompt({ settings: { stylePrompt: 'G' } }, { styleOverride: '' }, { prompt: 'P' }), 'P\n\nG');
});

test('composePrompt: deskripsi aset urut assetIds, aset Style sesudah gaya visual, kosong dilewati', () => {
  const project = {
    settings: { stylePrompt: 'GAYA DEFAULT' },
    assets: [
      { id: 'as_1', kind: 'style', description: 'Pearl-white soundstage look.' },
      { id: 'as_2', kind: 'character', description: ' M1: woman, white blazer. ' },
      { id: 'as_3', kind: 'prop', description: '' },
      { id: 'as_4', kind: 'prop', description: 'Chrome key.' },
    ],
  };
  const item = { prompt: 'Lima orang berjalan.', assetIds: ['as_4', 'as_1', 'as_3', 'as_2'] };
  assert.equal(
    plan.composePrompt(project, { styleOverride: '' }, item),
    'Lima orang berjalan.\n\nChrome key.\n\nM1: woman, white blazer.\n\nGAYA DEFAULT\n\nPearl-white soundstage look.',
  );
  assert.equal(
    plan.composePrompt(project, { styleOverride: 'GAYA SCENE' }, item),
    'Lima orang berjalan.\n\nChrome key.\n\nM1: woman, white blazer.\n\nGAYA SCENE\n\nPearl-white soundstage look.',
  );
  assert.equal(plan.assetCharCount(project, item), 'Chrome key.'.length + 'M1: woman, white blazer.'.length + 'Pearl-white soundstage look.'.length + 6);
});

test('validatePrompt: lewat 4000 karena aset menyebut kontribusi aset', () => {
  assert.match(plan.validatePrompt({ prompt: 'x' }, 'x'.repeat(4001), 650), /Deskripsi aset menyumbang 650 karakter/);
  assert.doesNotMatch(plan.validatePrompt({ prompt: 'x' }, 'x'.repeat(4001)), /aset/);
  assert.equal(plan.validatePrompt({ prompt: 'x' }, 'x'.repeat(4000), 650), null);
});

// ---------- A4: draf deskripsi aset ----------

test('draf deskripsi: isian berisi butuh sha256, draf basi 409, buang draf', () => {
  const [m1] = store.getProject(V3_ID).assets;
  const seen = m1.description;
  const draft = store.setAssetDraft(V3_ID, m1.id, { jobId: 'cj_000000000000', instruction: '', fields: { description: 'Usulan Claude' } });
  assert.throws(() => store.applyAssetDraft(V3_ID, m1.id, { draftId: draft.id, fields: ['description'] }), (err) => err.code === 'draft-conflict' && err.extra.conflicts[0].reason === 'filled');
  assert.throws(
    () => store.applyAssetDraft(V3_ID, m1.id, { draftId: draft.id, fields: ['description'], confirm: { description: sha('lain') } }),
    (err) => err.code === 'draft-conflict' && err.extra.conflicts[0].reason === 'changed',
  );
  assert.throws(() => store.applyAssetDraft(V3_ID, m1.id, { draftId: 'df_ffffffffffff', fields: [] }), (err) => err.code === 'draft-stale');
  assert.throws(() => store.applyAssetDraft(V3_ID, m1.id, { draftId: draft.id, fields: ['name'] }), store.InputError);
  assert.equal(m1.description, seen);
  store.applyAssetDraft(V3_ID, m1.id, { draftId: draft.id, fields: ['description'], confirm: { description: sha(seen) } });
  assert.equal(m1.description, 'Usulan Claude');
  assert.equal(m1.draft, null);

  const again = store.setAssetDraft(V3_ID, m1.id, { jobId: 'cj_000000000000', instruction: '', fields: { description: 'Lain' } });
  store.applyAssetDraft(V3_ID, m1.id, { draftId: again.id, fields: [] });
  assert.equal(m1.description, 'Usulan Claude');
  assert.equal(m1.draft, null);
});
