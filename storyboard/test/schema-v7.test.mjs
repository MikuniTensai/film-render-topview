// MU1: skema versi 7 (musik proyek, lip sync scene, suara acuan aset). Migrasi versi 1 sampai 6 tanpa kehilangan
// data, diuji pada proyek berbentuk data Ay (12 scene, 6 aset, gambar, klip). Data asli tidak disentuh.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { greatToGrowFiles, greatToGrowV6 } from './fixtures/proyek-gtg.mjs';

let dataDir;
let store;
const GTG_ID = 'pr_676767676767';
const V7_ID = 'pr_777777777770';
const OLD = { 1: 'pr_171717171717', 2: 'pr_272727272727', 3: 'pr_373737373737', 4: 'pr_474747474747', 5: 'pr_575757575757' };
const EMPTY_MUSIC_V7 = {
  lyrics: { sections: [], lockedAt: null, sha: null },
  draft: { model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true, reference: null },
  references: [],
  tracks: [],
  activeTrackId: null,
  job: null,
};
// Versi 9 menambah perkiraan waktu (schema-v9.test.mjs).
const EMPTY_MUSIC = { ...EMPTY_MUSIC_V7, timing: { tempo: null, bars: {} } };

const settings = { canvasId: null, canvasName: null, model: 'm', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '' };
const panel = { id: 'pn_aaaaaaaaaaaa', title: 'P', prompt: 'p', aspectRatio: null, images: [], activeImageId: null, job: null };
const sceneOld = { id: 'sc_aaaaaaaaaaaa', title: 'Intro', lyrics: 'lirik lama', note: '', styleOverride: '', panels: [panel] };
const clipV5 = { id: 'vc_aaaaaaaaaaaa', title: 'Klip', mode: 'text_to_video', purpose: 'produksi', model: null, prompt: 'x', startFrame: null, endFrame: null, references: [], params: {}, videos: [], activeVideoId: null, job: null };
const assetV4 = { id: 'as_aaaaaaaaaaaa', kind: 'character', name: 'Rina', description: '', prompt: '', images: [], activeImageId: null, job: null, draft: null, topview: {}, createdAt: 'x', updatedAt: 'x' };
const oldProject = (version, id) => {
  const project = { title: `v${version}`, settings: { ...settings }, scenes: [structuredClone(sceneOld)] };
  if (version >= 2) Object.assign(project, { id, version, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' });
  if (version >= 3) Object.assign(project, { brief: null }, { scenes: [{ ...structuredClone(sceneOld), concept: 'konsep', draft: null }] });
  if (version >= 4) project.assets = [structuredClone(assetV4)];
  if (version >= 5) project.scenes[0].clips = [structuredClone(clipV5)];
  return project;
};

const dir = (id, ...rest) => path.join(dataDir, 'projects', id, ...rest);
const original = greatToGrowV6(GTG_ID);
const originalText = JSON.stringify(original, null, 2);

/** Proyek tanpa field versi 7 dan sesudahnya, untuk dibandingkan dengan isi sebelum migrasi. Versi 8: schema-v8.test.mjs. */
function withoutV7(project) {
  const { music, ...rest } = structuredClone(project);
  for (const asset of rest.assets) {
    delete asset.voice;
    delete asset.outfits;
    delete asset.mainOutfitId;
  }
  for (const scene of rest.scenes) {
    delete scene.lipSync;
    for (const clip of scene.clips) delete clip.lipSync;
  }
  return rest;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v7-'));
  for (const sub of ['images', 'assets', 'videos', 'trash']) fs.mkdirSync(dir(GTG_ID, sub), { recursive: true });
  fs.writeFileSync(dir(GTG_ID, 'project.json'), originalText);
  for (const file of greatToGrowFiles(original)) fs.writeFileSync(dir(GTG_ID, file), 'isi');
  for (const [version, id] of Object.entries(OLD)) {
    fs.mkdirSync(dir(id), { recursive: true });
    fs.writeFileSync(dir(id, 'project.json'), JSON.stringify(oldProject(Number(version), id), null, 2));
  }
  const v7 = { ...structuredClone(original), id: V7_ID, version: 7, music: { ...structuredClone(EMPTY_MUSIC_V7), draft: { ...EMPTY_MUSIC_V7.draft, styles: 'k-pop 124 BPM', singerMarkers: false } } };
  fs.mkdirSync(dir(V7_ID), { recursive: true });
  fs.writeFileSync(dir(V7_ID, 'project.json'), JSON.stringify(v7, null, 2));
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

test('versi 6 berbentuk data Ay naik ke terbaru: 12 scene, 6 aset, gambar, dan klip utuh; hanya field baru yang bertambah', () => {
  const project = store.getProject(GTG_ID);
  assert.equal(project.scenes.length, 12);
  assert.equal(project.assets.length, 6);
  assert.deepEqual(withoutV7(project), { ...original, version: store.PROJECT_VERSION });
  assert.deepEqual(project.music, EMPTY_MUSIC);
  assert.ok(project.scenes.every((scene) => JSON.stringify(scene.lipSync) === '{}' && scene.clips.every((clip) => clip.lipSync === null)));
  assert.ok(project.assets.every((asset) => asset.voice === null));
  // Lirik scene tidak diubah migrasi (RENCANA-MUSIK R5 butir 2).
  assert.deepEqual(project.scenes.map((scene) => scene.lyrics), original.scenes.map((scene) => scene.lyrics));
});

test('versi 6 ke terbaru di disk: project.json versi terbaru, salinan project.v6.json sama persis, berkas media tidak tersentuh', () => {
  const onDisk = JSON.parse(fs.readFileSync(dir(GTG_ID, 'project.json'), 'utf8'));
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.deepEqual(onDisk, store.getProject(GTG_ID));
  assert.equal(fs.readFileSync(dir(GTG_ID, 'project.v6.json'), 'utf8'), originalText);
  const files = greatToGrowFiles(original);
  assert.equal(files.length, 12);
  for (const file of files) assert.equal(fs.readFileSync(dir(GTG_ID, file), 'utf8'), 'isi', file);
  assert.ok(fs.statSync(dir(GTG_ID, 'music')).isDirectory());
  assert.deepEqual(fs.readdirSync(dir(GTG_ID, 'trash')), []);
});

for (const [version, id] of Object.entries(OLD)) {
  test(`versi ${version} naik ke terbaru: field musik bawaan, isi lama tetap, salinan project.v${version}.json`, () => {
    const project = store.getProject(id);
    assert.equal(project.version, store.PROJECT_VERSION);
    assert.deepEqual(project.music, EMPTY_MUSIC);
    assert.deepEqual(project.scenes[0].lipSync, {});
    assert.equal(project.scenes[0].lyrics, 'lirik lama');
    assert.equal(project.scenes[0].panels[0].prompt, 'p');
    if (Number(version) >= 4) assert.equal(project.assets[0].voice, null);
    if (Number(version) >= 5) assert.equal(project.scenes[0].clips[0].lipSync, null);
    assert.deepEqual(JSON.parse(fs.readFileSync(dir(id, `project.v${version}.json`), 'utf8')), oldProject(Number(version), id));
    assert.equal(JSON.parse(fs.readFileSync(dir(id, 'project.json'), 'utf8')).version, store.PROJECT_VERSION);
  });
}

// Versi 8 menaikkan proyek v7, jadi salinan project.v7.json kini dibuat (schema-v8.test.mjs).
test('versi 7 dimuat: isi musik tidak tertimpa', () => {
  const project = store.getProject(V7_ID);
  assert.equal(project.music.draft.styles, 'k-pop 124 BPM');
  assert.equal(project.music.draft.singerMarkers, false);
});

test('proyek, scene, aset, dan klip baru membawa field versi 7', async () => {
  const project = store.createProject({ title: 'Baru', template: 'great-to-grow' });
  assert.deepEqual(project.music, EMPTY_MUSIC);
  assert.ok(project.scenes.every((scene) => JSON.stringify(scene.lipSync) === '{}'));
  assert.ok(fs.statSync(dir(project.id, 'music')).isDirectory());
  const scene = store.addScene(project.id);
  assert.deepEqual(scene.lipSync, {});
  assert.equal(store.addClip(project.id, scene.id).lipSync, null);
  assert.equal((await store.createAsset(project.id, { kind: 'character', name: 'Budi' })).voice, null);
  // Dua proyek tidak berbagi objek musik yang sama.
  assert.notEqual(project.music, store.getProject(GTG_ID).music);
});
