// V1: skema versi 5 (model panel, klip video, panjang lagu), migrasi dari versi 2, 3, dan 4, penyimpanan klip.
// Versi 1 (tata letak lama) naik ke versi terbaru di migration.test.mjs.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir;
let store;
const IDS = { v2: 'pr_252525252525', v3: 'pr_353535353535', v4: 'pr_454545454545', v5: 'pr_555555555555' };

const panel = (id, extra = {}) => ({ id, title: 'Panel', prompt: 'p', aspectRatio: null, images: [], activeImageId: null, job: null, ...extra });
const settings = { canvasId: 'canvas_a', canvasName: 'A', model: 'm-gambar', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: 'gaya' };
const sceneV2 = (panels) => ({ id: 'sc_aaaaaaaaaaaa', title: 'Intro', lyrics: '', note: '', styleOverride: '', panels });
const v2 = (id) => ({ id, version: 2, title: 'v2', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', settings, scenes: [sceneV2([panel('pn_aaaaaaaaaaaa')])] });
const v3 = (id) => ({ ...v2(id), version: 3, brief: null, scenes: [{ ...sceneV2([panel('pn_aaaaaaaaaaaa')]), concept: '', draft: null }] });
const v4 = (id) => ({
  ...v3(id),
  version: 4,
  assets: [],
  scenes: [
    {
      ...sceneV2([
        panel('pn_aaaaaaaaaaaa', { assetIds: [], images: [{ id: 'img_aaaaaaaaaaaa', file: 'img_aaaaaaaaaaaa.png', nodeId: 'node_gen_1', canvasId: 'canvas_a' }], activeImageId: 'img_aaaaaaaaaaaa' }),
        // G1 sudah menulis `model` sebelum v5 resmi; nilainya dipertahankan.
        panel('pn_bbbbbbbbbbbb', { assetIds: [], model: 'm-panel' }),
      ]),
      concept: '',
      draft: null,
    },
  ],
});
const clip = (id, job) => ({ id, title: 'Klip', mode: 'image_to_video', purpose: 'produksi', model: null, prompt: 'x', startFrame: null, endFrame: null, references: [], params: {}, videos: [], activeVideoId: null, job });
const v5 = (id) => {
  const project = v4(id);
  project.version = 5;
  project.settings = { ...settings, songDurationSec: 180, videoModel: null };
  project.scenes[0].panels.forEach((item) => (item.model ??= null));
  project.scenes[0].clips = [
    clip('vc_aaaaaaaaaaaa', { status: 'queued', canvasId: 'canvas_a' }),
    clip('vc_bbbbbbbbbbbb', { status: 'submitting', canvasId: 'canvas_a' }),
    clip('vc_cccccccccccc', { status: 'failed', stage: 'submit', error: 'Please subscribe to generate.' }),
  ];
  return project;
};
const file = (id, name = 'project.json') => path.join(dataDir, 'projects', id, name);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-v5-'));
  for (const [key, build] of Object.entries({ v2, v3, v4, v5 })) {
    fs.mkdirSync(path.join(dataDir, 'projects', IDS[key], 'images'), { recursive: true });
    fs.writeFileSync(file(IDS[key]), JSON.stringify(build(IDS[key]), null, 2));
  }
  fs.writeFileSync(path.join(dataDir, 'projects', IDS.v4, 'images', 'img_aaaaaaaaaaaa.png'), 'png');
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

for (const key of ['v2', 'v3', 'v4']) {
  // Versi terbaru 6 (schema-v6.test.mjs); field versi 5 tetap diperiksa di sini.
  test(`versi ${key.slice(1)} naik ke terbaru: clips [], model panel, panjang lagu dan model video kosong, salinan versi lama`, () => {
    const project = store.getProject(IDS[key]);
    assert.equal(project.version, store.PROJECT_VERSION);
    assert.equal(project.settings.songDurationSec, null);
    assert.equal(project.settings.videoModel, null);
    assert.deepEqual(project.scenes[0].clips, []);
    assert.equal(project.scenes[0].panels[0].model, null);
    assert.deepEqual(project.assets, []);
    const onDisk = JSON.parse(fs.readFileSync(file(IDS[key]), 'utf8'));
    assert.equal(onDisk.version, store.PROJECT_VERSION);
    assert.deepEqual(onDisk.scenes[0].clips, []);
    assert.equal(JSON.parse(fs.readFileSync(file(IDS[key], `project.v${key.slice(1)}.json`), 'utf8')).version, Number(key.slice(1)));
    assert.ok(fs.statSync(path.join(dataDir, 'projects', IDS[key], 'videos')).isDirectory());
  });
}

test('versi 4 ke 5: field lama tidak dihapus, model panel dari G1 tetap', () => {
  const project = store.getProject(IDS.v4);
  const old = v4(IDS.v4);
  assert.deepEqual({ ...project.settings, songDurationSec: undefined, videoModel: undefined }, { ...old.settings, songDurationSec: undefined, videoModel: undefined });
  assert.equal(project.scenes[0].panels[1].model, 'm-panel');
  assert.deepEqual(project.scenes[0].panels[0].images, old.scenes[0].panels[0].images);
});

test('job klip yang terputus: antre dibuang, kirim ditandai gagal, gagal tetap', () => {
  const [queued, sending, failed] = store.getProject(IDS.v5).scenes[0].clips;
  assert.equal(queued.job, null);
  assert.equal(sending.job.status, 'failed');
  assert.equal(sending.job.stage, 'submit');
  assert.match(sending.job.error, /Cek Canvas dulu/);
  assert.equal(failed.job.error, 'Please subscribe to generate.');
});

test('proyek dan scene baru membawa field versi 5', () => {
  const project = store.createProject({ title: 'Baru', template: 'great-to-grow' });
  assert.equal(project.settings.songDurationSec, null);
  assert.equal(project.settings.videoModel, null);
  assert.ok(project.scenes.every((scene) => Array.isArray(scene.clips) && scene.panels.every((item) => item.model === null)));
  const scene = store.addScene(project.id);
  assert.deepEqual(scene.clips, []);
  assert.equal(store.addPanel(project.id, scene.id).model, null);
});

test('panjang lagu: bilangan bulat 1 sampai 3600 atau kosong; model video default bisa dikosongkan', () => {
  const id = IDS.v4;
  assert.equal(store.updateSettings(id, { songDurationSec: 181 }).songDurationSec, 181);
  for (const bad of [0, -5, 12.5, '180', 3601]) assert.throws(() => store.updateSettings(id, { songDurationSec: bad }), /Panjang lagu/);
  assert.equal(store.updateSettings(id, { songDurationSec: null }).songDurationSec, null);
  assert.equal(store.updateSettings(id, { videoModel: 'model-x' }).videoModel, 'model-x');
  assert.equal(store.updateSettings(id, { videoModel: '  ' }).videoModel, null);
});

test('tambah klip: frame awal dari gambar aktif scene, mode gambar ke video, tujuan produksi, params kosong', () => {
  const { project } = store.findScene(IDS.v4, 'sc_aaaaaaaaaaaa');
  const added = store.addClip(IDS.v4, 'sc_aaaaaaaaaaaa');
  assert.match(added.id, /^vc_[0-9a-f]{12}$/);
  assert.equal(added.mode, 'image_to_video');
  assert.equal(added.purpose, 'produksi');
  assert.deepEqual(added.startFrame, { panelId: 'pn_aaaaaaaaaaaa', imageId: 'img_aaaaaaaaaaaa' });
  assert.deepEqual(added.params, {});
  assert.equal(project.scenes[0].clips.length, 1);
  const test2 = store.addClip(IDS.v4, 'sc_aaaaaaaaaaaa', { purpose: 'uji-lipsync', mode: 'video_edit' });
  assert.equal(test2.title, 'Klip 02');
  assert.throws(() => store.addClip(IDS.v4, 'sc_aaaaaaaaaaaa', { mode: 'motion_control' }), /Mode klip/);
  assert.throws(() => store.addClip(IDS.v4, 'sc_aaaaaaaaaaaa', { purpose: 'iklan' }), /Tujuan klip/);
});

test('ubah klip: validasi frame, acuan, params, isian tak dikenal', () => {
  const [first] = store.getProject(IDS.v4).scenes[0].clips;
  const updated = store.updateClip(IDS.v4, first.id, { title: 'Pose Hero ke Pose Box', params: { duration: 10, resolution: 720, nativeAudio: false }, model: ' ' });
  assert.equal(updated.model, null);
  assert.deepEqual(updated.params, { duration: 10, resolution: 720, nativeAudio: false });
  assert.throws(() => store.updateClip(IDS.v4, first.id, { endFrame: { panelId: 'pn_lain', imageId: 'img_aaaaaaaaaaaa' } }), /panel harus dari scene ini/);
  assert.throws(() => store.updateClip(IDS.v4, first.id, { startFrame: { panelId: 'pn_aaaaaaaaaaaa', imageId: 'img_hilang' } }), /Gambar tidak ditemukan/);
  assert.throws(() => store.updateClip(IDS.v4, first.id, { params: { duration: { a: 1 } } }), /harus angka/);
  assert.throws(() => store.updateClip(IDS.v4, first.id, { references: [{ role: 'reference_audio', nodeId: '../x' }] }), /nodeId acuan/);
  assert.throws(() => store.updateClip(IDS.v4, first.id, { warna: 'merah' }), /tidak dikenal/);
  const refs = store.updateClip(IDS.v4, first.id, { references: [{ role: 'reference_audio', nodeId: 'node_audio_1', title: 'potongan' }] }).references;
  assert.deepEqual(refs, [{ role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_1', title: 'potongan' }]);
});

test('klip dengan job aktif tidak bisa diubah atau dihapus; video aktif tetap bisa dipilih', async () => {
  const [first] = store.getProject(IDS.v4).scenes[0].clips;
  store.setClipJob(first.id, { status: 'running', nodeId: 'node_v', taskId: 't1' });
  assert.throws(() => store.updateClip(IDS.v4, first.id, { prompt: 'baru' }), /sedang dibuat/);
  await assert.rejects(store.deleteClip(IDS.v4, first.id), /sedang dibuat/);
  await assert.rejects(store.deleteScene(IDS.v4, 'sc_aaaaaaaaaaaa'), /gambar atau klip yang sedang dibuat/);
  fs.mkdirSync(path.join(dataDir, 'projects', IDS.v4, 'videos'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', IDS.v4, 'videos', 'vid_aaaaaaaaaaaa.mp4'), 'mp4');
  store.addClipVideo(first.id, { id: 'vid_aaaaaaaaaaaa', file: 'vid_aaaaaaaaaaaa.mp4' });
  assert.equal(first.job, null);
  assert.equal(first.activeVideoId, 'vid_aaaaaaaaaaaa');
  store.setClipJob(first.id, { status: 'running', nodeId: 'node_v2', taskId: 't2' });
  assert.equal(store.updateClip(IDS.v4, first.id, { activeVideoId: 'vid_aaaaaaaaaaaa' }).activeVideoId, 'vid_aaaaaaaaaaaa');
  store.setClipJob(first.id, null);
});

test('urutkan dan hapus klip: berkas video ke trash, bukan dimusnahkan', async () => {
  const clips = store.getProject(IDS.v4).scenes[0].clips;
  const [first, second] = clips.map((item) => item.id);
  store.moveClip(IDS.v4, second, -1);
  assert.deepEqual(store.getProject(IDS.v4).scenes[0].clips.map((item) => item.id), [second, first]);
  await store.deleteClip(IDS.v4, first);
  assert.deepEqual(store.getProject(IDS.v4).scenes[0].clips.map((item) => item.id), [second]);
  assert.equal(fs.existsSync(path.join(dataDir, 'projects', IDS.v4, 'videos', 'vid_aaaaaaaaaaaa.mp4')), false);
  assert.equal(fs.readFileSync(path.join(dataDir, 'projects', IDS.v4, 'trash', 'vid_aaaaaaaaaaaa.mp4'), 'utf8'), 'mp4');
});
