// Skema versi 9 (perkiraan waktu lirik, docs/kontrak-musik.md bagian 12). Proyek v8 berbentuk data Ay naik ke 9 tanpa
// perubahan isi selain music.timing. Data asli tidak disentuh; uji pada salinan data asli ada di berkas bukti Tia.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { greatToGrowFiles, greatToGrowV7 } from './fixtures/proyek-gtg.mjs';

let dataDir;
let store;
const GTG_ID = 'pr_989898989898';
const v7 = greatToGrowV7(GTG_ID);
const original = { ...v7, version: 8, assets: v7.assets.map((asset) => ({ ...asset, outfits: [], mainOutfitId: null })) };
const originalText = JSON.stringify(original, null, 2);
const dir = (...rest) => path.join(dataDir, 'projects', GTG_ID, ...rest);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v9-'));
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

test('versi 8 naik ke 9: hanya music.timing bawaan yang bertambah', () => {
  assert.equal(store.PROJECT_VERSION, 9);
  const project = store.getProject(GTG_ID);
  assert.deepEqual(project.music.timing, { tempo: null, bars: {} });
  const { timing, ...music } = project.music;
  assert.deepEqual({ ...project, music }, { ...original, version: 9 });
});

test('di disk: project.json versi 9, salinan project.v8.json sama persis, berkas media tidak tersentuh, trash kosong', () => {
  const onDisk = JSON.parse(fs.readFileSync(dir('project.json'), 'utf8'));
  assert.equal(onDisk.version, 9);
  assert.deepEqual(onDisk, store.getProject(GTG_ID));
  assert.equal(fs.readFileSync(dir('project.v8.json'), 'utf8'), originalText);
  for (const file of greatToGrowFiles(original)) assert.equal(fs.readFileSync(dir(file), 'utf8'), 'isi', file);
  assert.deepEqual(fs.readdirSync(dir('trash')), []);
});

test('timing yang sudah ada tidak ditimpa saat dimuat ulang', async () => {
  fs.writeFileSync(dir('project.json'), JSON.stringify({ ...original, music: { ...original.music, timing: { tempo: 120, bars: { x: 8 } } } }, null, 2));
  store.loadProjects();
  await store.flushWrites();
  assert.deepEqual(store.getProject(GTG_ID).music.timing, { tempo: 120, bars: { x: 8 } });
  assert.equal(fs.readFileSync(dir('project.v8.json'), 'utf8'), originalText);
});

test('perkiraan waktu: tempo dan bar tersimpan, bagian yang dihapus dari lirik ikut dibuang', () => {
  const id = GTG_ID;
  store.updateMusicTiming(id, { tempo: null, bars: {} });
  const [first, second] = store.getProject(id).music.lyrics.sections;
  assert.deepEqual(store.updateMusicTiming(id, { tempo: 128, bars: { [first.id]: 12, [second.id]: 6 } }), { tempo: 128, bars: { x: 8, [first.id]: 12, [second.id]: 6 } });
  // null kembali ke bawaan; id yang tidak ada di lirik dilewati.
  assert.deepEqual(store.updateMusicTiming(id, { bars: { [second.id]: null, ls_tidakada0000: 4, x: null } }).bars, { [first.id]: 12 });
  store.setLyrics(id, structuredClone(store.getProject(id).music.lyrics.sections.slice(1)));
  assert.deepEqual(store.getProject(id).music.timing.bars, {});
  assert.equal(store.getProject(id).music.timing.tempo, 128);
});

test('perkiraan waktu: isian tidak sah ditolak tanpa mengubah apa pun', () => {
  const before = structuredClone(store.getProject(GTG_ID).music.timing);
  for (const patch of [{ tempo: 39 }, { tempo: 241 }, { tempo: 120.5 }, { tempo: '124' }, { bars: { a: 0 } }, { bars: { a: 257 } }, { bars: [] }, { lain: 1 }, null]) {
    assert.throws(() => store.updateMusicTiming(GTG_ID, patch), store.InputError, JSON.stringify(patch));
  }
  // Satu bar tidak sah membatalkan seluruh kiriman, termasuk tempo di kiriman yang sama.
  assert.throws(() => store.updateMusicTiming(GTG_ID, { tempo: 100, bars: { a: -1 } }), store.InputError);
  assert.deepEqual(store.getProject(GTG_ID).music.timing, before);
});
