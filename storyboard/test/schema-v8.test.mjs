// BS1: skema versi 8 (setelan aset Karakter, docs/kontrak-busana.md bagian 1). Migrasi v7 berbentuk data Ay tanpa
// perubahan isi selain field baru. Data asli tidak disentuh; uji pada salinan data asli ada di berkas bukti Tia.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { greatToGrowFiles, greatToGrowV7 } from './fixtures/proyek-gtg.mjs';

let dataDir;
let store;
const GTG_ID = 'pr_878787878787';
const original = greatToGrowV7(GTG_ID);
const originalText = JSON.stringify(original, null, 2);
const dir = (...rest) => path.join(dataDir, 'projects', GTG_ID, ...rest);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v8-'));
  for (const sub of ['images', 'assets', 'videos', 'trash', 'music']) fs.mkdirSync(dir(sub), { recursive: true });
  fs.writeFileSync(dir('project.json'), originalText);
  for (const file of greatToGrowFiles(original)) fs.writeFileSync(dir(file), 'isi');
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

/** Tanpa field versi 8, dan tanpa `music.timing` versi 9 (schema-v9.test.mjs). */
function withoutV8(project) {
  const copy = structuredClone(project);
  for (const asset of copy.assets) {
    delete asset.outfits;
    delete asset.mainOutfitId;
  }
  delete copy.music.timing;
  return copy;
}

test('fixture berbentuk data Ay: 12 scene, 12 panel, 6 aset, Intro 5 sebutan dan 11 gambar, lirik 12 bagian 67 baris', () => {
  assert.equal(original.scenes.length, 12);
  assert.equal(original.scenes.flatMap((scene) => scene.panels).length, 12);
  assert.deepEqual(original.assets.map((asset) => asset.kind), ['character', 'character', 'character', 'character', 'character', 'style']);
  const intro = original.scenes.find((scene) => scene.title === 'Intro').panels[0];
  assert.equal(intro.assetIds.length, 5);
  assert.equal(intro.images.length, 11);
  assert.equal(original.music.lyrics.sections.length, 12);
  assert.equal(original.music.lyrics.sections.flatMap((section) => section.lines).length, 67);
});

test('versi 7 naik ke terbaru: isi selain outfits, mainOutfitId, dan music.timing sama persis', () => {
  const project = store.getProject(GTG_ID);
  assert.deepEqual(withoutV8(project), { ...original, version: store.PROJECT_VERSION });
  for (const asset of project.assets) {
    assert.deepEqual(asset.outfits, []);
    assert.equal(asset.mainOutfitId, null);
  }
});

test('di disk: project.json versi terbaru, salinan project.v7.json sama persis, berkas media tidak tersentuh, trash kosong', () => {
  const onDisk = JSON.parse(fs.readFileSync(dir('project.json'), 'utf8'));
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.deepEqual(onDisk, store.getProject(GTG_ID));
  assert.equal(fs.readFileSync(dir('project.v7.json'), 'utf8'), originalText);
  const files = greatToGrowFiles(original);
  assert.equal(files.length, 24); // 1 gambar Chorus + 11 Intro, 5 utama + 5 wajah + 1 Gaya, 1 video
  for (const file of files) assert.equal(fs.readFileSync(dir(file), 'utf8'), 'isi', file);
  assert.deepEqual(fs.readdirSync(dir('trash')), []);
});

test('muat ulang proyek versi terbaru tidak menulis project.json lagi', async () => {
  const before = fs.statSync(dir('project.json')).mtimeMs;
  const text = fs.readFileSync(dir('project.json'), 'utf8');
  await new Promise((resolve) => setTimeout(resolve, 20));
  store.loadProjects();
  await store.flushWrites();
  assert.equal(fs.statSync(dir('project.json')).mtimeMs, before);
  assert.equal(fs.readFileSync(dir('project.json'), 'utf8'), text);
});

test('salinan project.v7.json dibuat sekali: berkas v7 lain yang dimuat kemudian tidak menimpanya', async () => {
  fs.writeFileSync(dir('project.json'), JSON.stringify({ ...original, title: 'Dipulihkan dari salinan lain' }, null, 2));
  store.loadProjects();
  await store.flushWrites();
  assert.equal(store.getProject(GTG_ID).title, 'Dipulihkan dari salinan lain');
  assert.equal(store.getProject(GTG_ID).version, store.PROJECT_VERSION);
  assert.equal(fs.readFileSync(dir('project.v7.json'), 'utf8'), originalText);
});

test('aset baru membawa outfits kosong dan mainOutfitId null', async () => {
  const asset = await store.createAsset(GTG_ID, { kind: 'character', name: 'Budi' });
  assert.deepEqual(asset.outfits, []);
  assert.equal(asset.mainOutfitId, null);
});
