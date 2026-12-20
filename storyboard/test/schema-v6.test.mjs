// Skema versi 6: detail wajah aset Character (`faceImages`). Migrasi dari versi 5
// tanpa kehilangan data; sebutan @ di prompt tidak butuh migrasi (teks biasa).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir;
let store;
const V5_ID = 'pr_565656565656';
const V6_ID = 'pr_666666666666';

const assetV5 = {
  id: 'as_aaaaaaaaaaaa',
  kind: 'character',
  name: 'Rina',
  description: 'Woman in chrome jacket.',
  prompt: '',
  images: [{ id: 'ai_aaaaaaaaaaaa', file: 'ai_aaaaaaaaaaaa.png', mime: 'image/png', bytes: 3 }],
  activeImageId: 'ai_aaaaaaaaaaaa',
  job: null,
  draft: null,
  topview: { canvas_a: { nodeId: 'node_asset_1', shortCode: 'chr_1', consistencyStatus: 'projected', primaryImageId: 'ai_aaaaaaaaaaaa' } },
  createdAt: '2026-11-24T00:00:00.000Z',
  updatedAt: '2026-11-24T00:00:00.000Z',
};
const projectV5 = (id) => ({
  id,
  version: 5,
  title: 'v5',
  createdAt: '2026-11-24T00:00:00.000Z',
  updatedAt: '2026-11-24T00:00:00.000Z',
  brief: null,
  settings: { canvasId: 'canvas_a', canvasName: 'A', model: 'm', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '', songDurationSec: 180, videoModel: null },
  scenes: [
    {
      id: 'sc_aaaaaaaaaaaa',
      title: 'Intro',
      concept: '',
      lyrics: '',
      note: '',
      styleOverride: '',
      draft: null,
      clips: [],
      panels: [{ id: 'pn_aaaaaaaaaaaa', title: 'P', prompt: 'Rina menari.', aspectRatio: null, images: [], activeImageId: null, job: null, assetIds: ['as_aaaaaaaaaaaa'], model: null }],
    },
  ],
  assets: [assetV5],
});
const file = (id, name = 'project.json') => path.join(dataDir, 'projects', id, name);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v6-'));
  const v6 = { ...projectV5(V6_ID), version: 6, assets: [{ ...assetV5, faceImages: [{ id: 'ai_bbbbbbbbbbbb', file: 'ai_bbbbbbbbbbbb.jpg', mime: 'image/jpeg', bytes: 3 }] }] };
  for (const [id, data] of [[V5_ID, projectV5(V5_ID)], [V6_ID, v6]]) {
    fs.mkdirSync(path.join(dataDir, 'projects', id), { recursive: true });
    fs.writeFileSync(file(id), JSON.stringify(data, null, 2));
  }
  process.env.STORYBOARD_DATA_DIR = dataDir;
  store = await import('../server/store.mjs');
  store.loadProjects();
  await store.flushWrites();
});

// Penyimpanan store berjalan di belakang; folder dihapus sesudah tulisannya selesai, kalau tidak rmSync bisa
// gagal ENOTEMPTY (terjadi di runner macOS).
after(async () => {
  await store.flushWrites();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Versi terbaru 8 (schema-v8.test.mjs); field versi 6 tetap diperiksa di sini.
test('versi 5 naik ke terbaru: faceImages [] di tiap aset, field lain utuh, salinan project.v5.json', () => {
  const project = store.getProject(V5_ID);
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.deepEqual(project.assets[0].faceImages, []);
  const { faceImages, voice, outfits, mainOutfitId, ...rest } = project.assets[0];
  assert.deepEqual(rest, assetV5);
  assert.deepEqual(project.scenes[0].panels[0].assetIds, ['as_aaaaaaaaaaaa']);
  assert.equal(project.scenes[0].panels[0].prompt, 'Rina menari.');
  const onDisk = JSON.parse(fs.readFileSync(file(V5_ID), 'utf8'));
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.deepEqual(onDisk.assets[0].faceImages, []);
  assert.equal(JSON.parse(fs.readFileSync(file(V5_ID, 'project.v5.json'), 'utf8')).version, 5);
});

test('versi 6 naik ke terbaru: detail wajah tidak tertimpa, salinan project.v6.json dibuat', () => {
  const project = store.getProject(V6_ID);
  assert.deepEqual(project.assets[0].faceImages.map((item) => item.id), ['ai_bbbbbbbbbbbb']);
  assert.equal(JSON.parse(fs.readFileSync(file(V6_ID, 'project.v6.json'), 'utf8')).version, 6);
});

test('aset baru punya faceImages kosong', async () => {
  const asset = await store.createAsset(V5_ID, { kind: 'character', name: 'Budi' });
  assert.deepEqual(asset.faceImages, []);
});
