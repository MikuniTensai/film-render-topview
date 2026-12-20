// Data dari versi pertama (satu proyek langsung di data/) harus pindah utuh ke
// folder proyeknya sendiri saat server mulai, tanpa kehilangan gambar.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir;
let store;

const legacyProject = {
  version: 1,
  title: 'Proyek lama',
  settings: { canvasId: 'canvas_x', canvasName: 'Canvas X', model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: 'gaya' },
  scenes: [
    {
      id: 'sc_aaaaaaaaaaaa',
      title: 'Intro',
      lyrics: 'lirik',
      note: 'catatan',
      styleOverride: '',
      panels: [
        {
          id: 'pn_aaaaaaaaaaaa',
          title: 'Sudah bergambar',
          prompt: 'prompt',
          aspectRatio: null,
          images: [{ id: 'img_aaaaaaaaaaaa', file: 'img_aaaaaaaaaaaa.png', nodeId: 'node_gen_1' }],
          activeImageId: 'img_aaaaaaaaaaaa',
          job: null,
        },
        { id: 'pn_bbbbbbbbbbbb', title: 'Terhenti saat mengirim', prompt: 'p', aspectRatio: null, images: [], activeImageId: null, job: { status: 'submitting', commandId: 'cmd_1' } },
        { id: 'pn_cccccccccccc', title: 'Masih antre', prompt: 'p', aspectRatio: null, images: [], activeImageId: null, job: { status: 'queued' } },
        { id: 'pn_dddddddddddd', title: 'Sedang dibuat', prompt: 'p', aspectRatio: null, images: [], activeImageId: null, job: { status: 'running', nodeId: 'node_gen_2', taskId: 't2' } },
      ],
    },
  ],
};

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-migrasi-'));
  fs.mkdirSync(path.join(dataDir, 'images'));
  fs.mkdirSync(path.join(dataDir, 'trash'));
  fs.writeFileSync(path.join(dataDir, 'project.json'), JSON.stringify(legacyProject));
  fs.writeFileSync(path.join(dataDir, 'images', 'img_aaaaaaaaaaaa.png'), 'isi-gambar');
  fs.writeFileSync(path.join(dataDir, 'trash', 'img_lama.png'), 'isi-terhapus');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), '{"tokens":{"access_token":"x"}}');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  store = await import('../server/store.mjs');
  store.loadProjects();
  await store.flushWrites();
});

after(async () => {
  // Sama seperti schema-v*: tunggu penyimpanan store selesai sebelum folder dihapus.
  await store.flushWrites();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('proyek lama muncul sebagai satu proyek dengan id baru dan isi utuh', () => {
  const [summary] = store.listProjects();
  assert.equal(store.listProjects().length, 1);
  assert.match(summary.id, /^pr_[0-9a-f]{12}$/);
  assert.equal(summary.title, 'Proyek lama');
  assert.equal(summary.imageCount, 1);
  assert.equal(summary.coverFile, 'img_aaaaaaaaaaaa.png');

  const project = store.getProject(summary.id);
  assert.equal(project.version, store.PROJECT_VERSION);
  assert.ok(project.createdAt && project.updatedAt);
  assert.deepEqual(project.settings, { ...legacyProject.settings, songDurationSec: null, videoModel: null });
  assert.equal(project.scenes[0].lyrics, 'lirik');
  assert.equal(project.scenes[0].panels[0].images[0].nodeId, 'node_gen_1');
});

test('berkas gambar dan trash ikut pindah, tata letak lama tidak tersisa', () => {
  const [{ id }] = store.listProjects();
  const dir = path.join(dataDir, 'projects', id);
  assert.equal(fs.readFileSync(path.join(dir, 'images', 'img_aaaaaaaaaaaa.png'), 'utf8'), 'isi-gambar');
  assert.equal(fs.readFileSync(path.join(dir, 'trash', 'img_lama.png'), 'utf8'), 'isi-terhapus');
  assert.equal(fs.existsSync(path.join(dataDir, 'project.json')), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'images')), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'trash')), false);
  // Token Topview tetap di tempatnya.
  assert.equal(fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8'), '{"tokens":{"access_token":"x"}}');
});

test('project.json baru di disk sudah membawa id dan versi baru', () => {
  const [{ id }] = store.listProjects();
  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects', id, 'project.json'), 'utf8'));
  assert.equal(onDisk.id, id);
  assert.equal(onDisk.version, store.PROJECT_VERSION);
  assert.equal(onDisk.scenes[0].panels.length, 4);
  // Salinan versi lama dibuat sebelum dinaikkan.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'projects', id, 'project.v1.json'), 'utf8')).version, 1);
});

test('pesanan yang terputus: antre dibuang, kirim ditandai gagal, yang berjalan dipertahankan', () => {
  const [{ id }] = store.listProjects();
  const [, sending, queued, running] = store.getProject(id).scenes[0].panels;
  assert.equal(sending.job.status, 'failed');
  assert.equal(sending.job.stage, 'submit');
  assert.match(sending.job.error, /Cek Canvas dulu/);
  assert.equal(queued.job, null);
  assert.deepEqual(running.job, { status: 'running', nodeId: 'node_gen_2', taskId: 't2' });
});
