// P2: skema versi 3, migrasi dari versi 2, dan penyimpanan draf tulisan Claude.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGreatToGrowContent } from '../server/seed.mjs';

let dataDir;
let store;
const V2_ID = 'pr_aaaaaaaaaaaa';
const V2_OLD_BACKUP_ID = 'pr_bbbbbbbbbbbb';
let counter = 0;
const fixedId = (prefix) => `${prefix}_${(++counter).toString(16).padStart(12, '0')}`;
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

// Proyek versi 2 seperti yang ditulis aplikasi sebelum fitur Claude, isi dari seed Great To Grow.
const content = buildGreatToGrowContent(fixedId);
content.scenes[0].panels[0].images = [{ id: 'img_aaaaaaaaaaaa', file: 'img_aaaaaaaaaaaa.png', nodeId: 'node_1' }];
content.scenes[0].panels[0].activeImageId = 'img_aaaaaaaaaaaa';
const v2 = (id) => ({
  id,
  version: 2,
  title: 'Great To Grow',
  createdAt: '2026-11-20T00:00:00.000Z',
  updatedAt: '2026-11-21T00:00:00.000Z',
  settings: { canvasId: 'c1', canvasName: 'Canvas', model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: content.stylePrompt },
  scenes: content.scenes,
});
const v2Text = JSON.stringify(v2(V2_ID), null, 2);
const projectPath = (id, name = 'project.json') => path.join(dataDir, 'projects', id, name);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v3-'));
  for (const id of [V2_ID, V2_OLD_BACKUP_ID]) {
    fs.mkdirSync(path.join(dataDir, 'projects', id), { recursive: true });
    fs.writeFileSync(projectPath(id), JSON.stringify(v2(id), null, 2));
  }
  fs.writeFileSync(projectPath(V2_OLD_BACKUP_ID, 'project.v2.json'), 'salinan-lama');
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

// Sejak skema 4 versi 2 naik langsung ke versi terbaru; field versi 4 diuji di schema-v4.test.mjs.
test('versi 2 naik ke 3 dengan nilai bawaan, isi lama tidak berubah', () => {
  const project = store.getProject(V2_ID);
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.equal(project.brief, null);
  const old = v2(V2_ID);
  assert.deepEqual(project.settings, { ...old.settings, songDurationSec: null, videoModel: null });
  assert.equal(project.createdAt, old.createdAt);
  assert.equal(project.scenes.length, 10);
  project.scenes.forEach((scene, i) => {
    const { concept, draft, panels, clips, lipSync, ...rest } = scene;
    assert.equal(concept, '');
    assert.equal(draft, null);
    assert.deepEqual({ ...rest, panels: panels.map(({ assetIds, model, ...panel }) => panel) }, old.scenes[i]);
  });
  const onDisk = JSON.parse(fs.readFileSync(projectPath(V2_ID), 'utf8'));
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.equal(onDisk.scenes[0].panels[0].images[0].nodeId, 'node_1');
});

test('salinan project.v2.json dibuat sebelum upgrade dan tidak pernah ditimpa', () => {
  assert.equal(fs.readFileSync(projectPath(V2_ID, 'project.v2.json'), 'utf8'), v2Text);
  assert.equal(fs.readFileSync(projectPath(V2_OLD_BACKUP_ID, 'project.v2.json'), 'utf8'), 'salinan-lama');
});

test('proyek versi 3 yang dimuat ulang tidak ditulis lagi', async () => {
  const before = fs.statSync(projectPath(V2_ID)).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 20));
  store.loadProjects();
  await store.flushWrites();
  assert.equal(fs.statSync(projectPath(V2_ID)).mtimeMs, before);
});

test('isian concept bisa disimpan lewat updateScene, maksimal 2000', () => {
  const scene = store.getProject(V2_ID).scenes[1];
  store.updateScene(V2_ID, scene.id, { concept: 'Konsep baru' });
  assert.equal(scene.concept, 'Konsep baru');
  assert.throws(() => store.updateScene(V2_ID, scene.id, { concept: 'x'.repeat(2001) }), /maksimal 2000/);
});

const draftFor = (sceneId, fields) =>
  store.setSceneDraft(V2_ID, sceneId, { jobId: 'cj_000000000000', requested: Object.keys(fields), instruction: '', fields });

test('menyimpan draf tidak mengubah isian scene', () => {
  const scene = store.getProject(V2_ID).scenes[2];
  const before = { ...scene };
  const draft = draftFor(scene.id, { note: 'Catatan Claude', styleOverride: 'Warm light' });
  assert.match(draft.id, /^df_[0-9a-f]{12}$/);
  for (const field of store.SCENE_FIELDS) assert.equal(scene[field], before[field]);
  const onDisk = () => JSON.parse(fs.readFileSync(projectPath(V2_ID), 'utf8')).scenes[2].draft;
  return store.flushWrites().then(() => assert.equal(onDisk().fields.note, 'Catatan Claude'));
});

test('terapkan: isian kosong langsung diisi, isian berisi butuh konfirmasi sha256', () => {
  const scene = store.getProject(V2_ID).scenes[2];
  const { id: draftId } = scene.draft;
  const oldNote = scene.note;
  assert.ok(oldNote.trim());
  const item = (extra) => [{ sceneId: scene.id, draftId, fields: ['note', 'styleOverride'], ...extra }];

  assert.throws(() => store.applyDrafts(V2_ID, item()), (err) => err.code === 'draft-conflict' && err.extra.conflicts[0].reason === 'filled');
  assert.throws(
    () => store.applyDrafts(V2_ID, item({ confirm: { note: sha('teks lain') } })),
    (err) => err.code === 'draft-conflict' && err.extra.conflicts[0].reason === 'changed',
  );
  assert.equal(scene.note, oldNote);
  assert.equal(scene.styleOverride, '');

  const [result] = store.applyDrafts(V2_ID, item({ confirm: { note: sha(oldNote) } }));
  assert.equal(result.note, 'Catatan Claude');
  assert.equal(result.styleOverride, 'Warm light');
  assert.equal(result.draft, null);
  assert.equal(scene.draft, null);
});

test('Ay mengubah isian setelah draf dibuat: konfirmasi lama ditolak', () => {
  const scene = store.getProject(V2_ID).scenes[3];
  const seen = scene.note;
  const { id: draftId } = draftFor(scene.id, { note: 'Usulan' });
  store.updateScene(V2_ID, scene.id, { note: `${seen} ketikan baru` });
  assert.throws(
    () => store.applyDrafts(V2_ID, [{ sceneId: scene.id, draftId, fields: ['note'], confirm: { note: sha(seen) } }]),
    (err) => err.code === 'draft-conflict' && err.extra.conflicts[0].reason === 'changed',
  );
  assert.match(scene.note, /ketikan baru$/);
});

test('atomik: satu item bentrok berarti tidak ada yang diterapkan', () => {
  const [a, b] = store.getProject(V2_ID).scenes.slice(4, 6);
  const draftA = draftFor(a.id, { concept: 'Konsep A' });
  const draftB = draftFor(b.id, { note: 'Catatan B' });
  assert.throws(() =>
    store.applyDrafts(V2_ID, [
      { sceneId: a.id, draftId: draftA.id, fields: ['concept'] },
      { sceneId: b.id, draftId: draftB.id, fields: ['note'] },
    ]),
  );
  assert.equal(a.concept, '');
  assert.ok(a.draft && b.draft);
});

test('draf basi, isian di luar draf, dan buang draf', () => {
  const scene = store.getProject(V2_ID).scenes[4];
  assert.throws(() => store.applyDrafts(V2_ID, [{ sceneId: scene.id, draftId: 'df_ffffffffffff', fields: [] }]), (err) => err.code === 'draft-stale');
  assert.throws(() => store.applyDrafts(V2_ID, [{ sceneId: scene.id, draftId: scene.draft.id, fields: ['lyrics'] }]), /tidak berisi isian/);
  const lyrics = scene.lyrics;
  store.applyDrafts(V2_ID, [{ sceneId: scene.id, draftId: scene.draft.id, fields: [] }]);
  assert.equal(scene.draft, null);
  assert.equal(scene.concept, '');
  assert.equal(scene.lyrics, lyrics);
});

test('buat proyek dari Claude: brief, pengaturan, scene tanpa panel', () => {
  const project = store.createProject({
    title: 'Video profil',
    template: 'claude',
    brief: { videoType: 'lainnya', videoTypeLabel: 'Video profil', source: '', story: 'Cerita', sceneCount: 3 },
    settings: { aspectRatio: '9:16', stylePrompt: 'Clean studio' },
    scenes: [{ title: ' Pembuka ', concept: 'K', lyrics: '', note: 'N', styleOverride: '' }],
  });
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.equal(project.brief.videoTypeLabel, 'Video profil');
  assert.ok(project.brief.createdAt);
  assert.equal(project.settings.aspectRatio, '9:16');
  assert.equal(project.settings.stylePrompt, 'Clean studio');
  assert.deepEqual(
    project.scenes.map(({ id, ...rest }) => rest),
    [{ title: 'Pembuka', concept: 'K', lyrics: '', note: 'N', styleOverride: '', panels: [], draft: null, clips: [], lipSync: {} }],
  );

  const gtg = store.createProject({ title: 'GTG', template: 'great-to-grow', settings: { stylePrompt: '' } });
  assert.equal(gtg.brief, null);
  assert.equal(gtg.settings.stylePrompt, '');
  assert.ok(gtg.scenes.every((scene) => scene.concept === '' && scene.draft === null));
});

test('buat proyek: masukan yang salah ditolak', () => {
  const bad = [
    { title: 'X', template: 'kosong', scenes: [] },
    { title: 'X', template: 'claude' },
    { title: 'X', template: 'claude', scenes: [{ title: '  ' }] },
    { title: 'X', template: 'claude', scenes: [{ title: 'a', panels: [] }] },
    { title: 'X', template: 'claude', scenes: Array.from({ length: 31 }, () => ({ title: 'a' })) },
    { title: 'X', brief: { videoType: 'film' } },
    { title: 'X', brief: { videoType: 'lainnya', videoTypeLabel: '' } },
    { title: 'X', brief: { videoType: 'mv', videoTypeLabel: 'x' } },
    { title: 'X', brief: { videoType: 'mv', sceneCount: 0 } },
    { title: 'X', brief: { videoType: 'mv', source: 'x'.repeat(8001) } },
    { title: 'X', settings: { aspectRatio: '2:1' } },
    { title: 'X', settings: { model: 'lain' } },
  ];
  for (const input of bad) assert.throws(() => store.createProject(input), store.InputError, JSON.stringify(input).slice(0, 80));
});
