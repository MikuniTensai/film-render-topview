// Antrean generate global (public/js/antrean.js, docs/kontrak-antrean.md): penyusunan baris, status, label sasaran,
// riwayat sesi, dan batasnya. Fungsi murni; bentuk job mengikuti yang ditulis server (generate, codex-image, mark, video,
// music-topview, claude-jobs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_MAX, advance, announcement, clearHistory, collectJobs, elapsed, emptyMemo, queueView } from '../public/js/antrean.js';

const T0 = '2026-11-27T10:00:00.000Z';
const at = (seconds) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

function project() {
  return {
    id: 'pr_aaaaaaaaaaaa',
    scenes: [
      {
        id: 'sc_1',
        panels: [
          { id: 'pn_1', title: 'Koridor', parentId: null, images: [], job: { status: 'queued', queuedAt: at(0), model: 'gpt-image-2', modelName: 'GPT Image 2' } },
          { id: 'pn_2', title: 'Sub', parentId: 'pn_1', images: [{ id: 'im_1' }], job: { engine: 'codex', status: 'running', queuedAt: at(1), startedAt: at(2), model: 'codex', modelName: 'Codex', storyboard: { frames: 3 } } },
        ],
        clips: [{ id: 'cl_1', title: '', videos: [], job: { status: 'running', queuedAt: at(3), startedAt: at(4), modelName: 'Seedance 2.5' } }],
      },
      {
        id: 'sc_2',
        panels: [{ id: 'pn_3', title: '', parentId: null, images: [{ id: 'im_2' }], job: { engine: 'topview', kind: 'mark', status: 'failed', queuedAt: at(5), startedAt: at(6), modelName: 'Seedream 5.5', error: 'Topview menolak: Please subscribe to generate.' } }],
        clips: [],
      },
    ],
    assets: [
      {
        id: 'as_1',
        name: 'Afris',
        images: [],
        job: null,
        outfits: [{ id: 'os_1', name: 'Seragam', images: [], job: { engine: 'codex', status: 'queued', queuedAt: at(7), modelName: 'Codex' } }],
      },
    ],
  };
}

const music = () => ({ tracks: [], job: { status: 'submitting', stage: 'submit', startedAt: at(8), modelName: 'Mureka' } });

const claudeJobs = () => ({
  cj_1: { id: 'cj_1', kind: 'panel-polish', projectId: 'pr_aaaaaaaaaaaa', panelId: 'pn_2', status: 'running', startedAt: at(9), finishedAt: null },
  cj_2: { id: 'cj_2', kind: 'scene-panels', projectId: 'pr_aaaaaaaaaaaa', sceneId: 'sc_1', parentId: 'pn_1', status: 'done', startedAt: at(1), finishedAt: at(20) },
  cj_3: { id: 'cj_3', kind: 'survey-fill', projectId: null, status: 'running', startedAt: at(1) },
  cj_4: { id: 'cj_4', kind: 'music-style', projectId: 'pr_lain0000000', status: 'running', startedAt: at(1) },
});

test('collectJobs: semua sumber job jadi baris dengan jenis, mesin, sasaran, status, dan aksi batal sesuai aturan server', () => {
  const { entries, counts } = collectJobs({ project: project(), music: music(), claudeJobs: claudeJobs() });
  const rows = entries.map((entry) => [entry.kind, entry.engine, entry.target, entry.status, entry.cancel?.type ?? null]);
  assert.deepEqual(rows, [
    ['Gambar panel', 'GPT Image 2', 'Scene 1 / Panel 01', 'queued', 'panel'],
    ['Lembar storyboard', 'Codex', 'Scene 1 / Panel 01.1', 'running', 'panel'],
    ['Klip video', 'Seedance 2.5', 'Scene 1 / Klip 1', 'running', null],
    ['Tandai', 'Seedream 5.5', 'Scene 2 / Panel 01', 'failed', null],
    ['Desain ulang busana', 'Codex', 'Afris / Seragam', 'queued', 'outfit'],
    ['Lagu', 'Mureka', 'Musik', 'running', null],
    ['Sempurnakan panel', 'Claude', 'Scene 1 / Panel 01.1', 'running', 'claude'],
    ['Sub adegan', 'Claude', 'Scene 1 / Panel 01', 'done', null],
  ]);
  const byKind = Object.fromEntries(entries.map((entry) => [entry.kind, entry]));
  assert.equal(byKind.Tandai.error, 'Topview menolak: Please subscribe to generate.');
  assert.deepEqual(byKind['Gambar panel'].go, { tab: 'scene', panelId: 'pn_1' });
  assert.deepEqual(byKind['Klip video'].go, { tab: 'scene', clipId: 'cl_1' });
  assert.deepEqual(byKind['Desain ulang busana'].go, { tab: 'aset', assetId: 'as_1' });
  assert.deepEqual(byKind.Lagu.go, { tab: 'musik', step: 'lagu' });
  assert.equal(byKind['Gambar panel'].startedAt, at(0), 'job antre memakai waktu masuk antrean');
  assert.deepEqual(counts, { 'panel:pn_1': 0, 'panel:pn_2': 1, 'clip:cl_1': 0, 'panel:pn_3': 1, 'asset:as_1': 0, 'outfit:os_1': 0, music: 0 });
  assert.deepEqual(collectJobs({ project: null }), { entries: [], counts: {} });
});

test('collectJobs: pesanan Topview yang sudah terkirim tidak bisa dibatalkan, galat panjang dipotong', () => {
  const p = project();
  p.scenes[0].panels[0].job = { status: 'running', queuedAt: at(0), startedAt: at(1), modelName: 'GPT Image 2' };
  p.scenes[1].panels[0].job.error = 'x'.repeat(400);
  const { entries } = collectJobs({ project: p });
  assert.equal(entries[0].cancel, null);
  assert.equal(entries.find((entry) => entry.kind === 'Tandai').error.length, 160);
  assert.ok(entries.find((entry) => entry.kind === 'Tandai').error.endsWith('…'));
});

test('advance dan queueView: berjalan di atas (proses dulu), lalu selesai, batal, gagal, dan sasaran terhapus masuk riwayat', () => {
  const p = project();
  let { memo, fresh } = advance(emptyMemo(p.id), collectJobs({ project: p, music: music(), claudeJobs: claudeJobs() }), at(30));
  assert.deepEqual(fresh, [], 'keadaan pertama hanya dikenali, bukan dianggap baru selesai');
  let view = queueView(memo);
  assert.deepEqual(view.active.map((entry) => entry.status), ['running', 'running', 'running', 'running', 'queued', 'queued']);
  assert.deepEqual(view.active.slice(-2).map((entry) => entry.kind), ['Gambar panel', 'Desain ulang busana']);
  assert.deepEqual(view.finished.map((entry) => entry.kind), ['Sub adegan', 'Tandai']);

  // Lembar storyboard selesai (gambar bertambah), panel antre dibatalkan, setelan dihapus, klip gagal, lagu selesai.
  p.scenes[0].panels[1].images.push({ id: 'im_3' });
  p.scenes[0].panels[1].job = null;
  p.scenes[0].panels[0].job = null;
  p.assets[0].outfits = [];
  p.scenes[0].clips[0].job = { ...p.scenes[0].clips[0].job, status: 'failed', error: 'Waktu habis.' };
  const m = music();
  m.tracks.push({ id: 'tr_1' });
  m.job = null;
  const jobs = claudeJobs();
  jobs.cj_1 = { ...jobs.cj_1, status: 'cancelled', finishedAt: at(40) };
  ({ memo, fresh } = advance(memo, collectJobs({ project: p, music: m, claudeJobs: jobs }), at(45)));
  const byKind = Object.fromEntries(fresh.map((entry) => [entry.kind, entry]));
  assert.deepEqual(Object.keys(byKind).sort(), ['Desain ulang busana', 'Gambar panel', 'Klip video', 'Lagu', 'Lembar storyboard', 'Sempurnakan panel']);
  assert.equal(byKind['Lembar storyboard'].status, 'done');
  assert.equal(byKind['Gambar panel'].status, 'cancelled');
  assert.equal(byKind['Desain ulang busana'].status, 'cancelled');
  assert.equal(byKind['Desain ulang busana'].error, 'Sasarannya sudah dihapus.');
  assert.equal(byKind['Klip video'].status, 'failed');
  assert.equal(byKind.Lagu.status, 'done');
  assert.equal(byKind['Sempurnakan panel'].status, 'cancelled');
  assert.equal(byKind['Lembar storyboard'].cancel, null, 'baris riwayat tidak membawa tombol Batal');

  view = queueView(memo);
  assert.deepEqual(view.active, []);
  assert.equal(view.finished.length, 8);
  assert.equal(view.finished.find((entry) => entry.kind === 'Klip video').finishedAt, at(45), 'waktu gagal = saat terlihat gagal');
  assert.equal(view.finished.find((entry) => entry.kind === 'Sempurnakan panel').finishedAt, at(40), 'Claude membawa waktu selesainya sendiri');
  assert.equal(view.finished.at(-1).kind, 'Tandai', 'gagal lama tanpa waktu selesai di urutan bawah');

  assert.equal(
    announcement([byKind['Lembar storyboard'], byKind['Klip video']]),
    'Lembar storyboard Scene 1 / Panel 01.1: selesai. Klip video Scene 1 / Klip 1: gagal.',
  );
});

test('job gagal yang dilanjutkan kembali berjalan; job baru di pemilik yang sama jadi baris baru', () => {
  const p = project();
  let { memo } = advance(emptyMemo(p.id), collectJobs({ project: p }), at(10));
  p.scenes[1].panels[0].job = { ...p.scenes[1].panels[0].job, status: 'running' };
  ({ memo } = advance(memo, collectJobs({ project: p }), at(20)));
  assert.equal(queueView(memo).active.filter((entry) => entry.kind === 'Tandai').length, 1);
  p.scenes[1].panels[0].job = { status: 'failed', queuedAt: at(15), modelName: 'Seedream 5.5', error: 'Lagi.' };
  const step = advance(memo, collectJobs({ project: p }), at(25));
  const failed = queueView(step.memo).finished.filter((entry) => entry.target === 'Scene 2 / Panel 01');
  assert.equal(failed.length, 2, 'job lama (batal, gambar tidak bertambah) dan job baru yang gagal');
});

test('riwayat dibatasi HISTORY_MAX, Bersihkan riwayat menyembunyikan yang lewat tanpa menyentuh yang berjalan', () => {
  const p = { id: 'pr_aaaaaaaaaaaa', scenes: [{ id: 'sc_1', panels: [], clips: [] }], assets: [] };
  let memo = emptyMemo(p.id);
  for (let i = 0; i < HISTORY_MAX + 5; i += 1) {
    p.scenes[0].panels = [{ id: 'pn_1', title: '', images: Array(i).fill({}), job: { status: 'running', queuedAt: at(i), startedAt: at(i) } }];
    ({ memo } = advance(memo, collectJobs({ project: p }), at(i)));
    p.scenes[0].panels[0].job = null;
    p.scenes[0].panels[0].images.push({});
    ({ memo } = advance(memo, collectJobs({ project: p }), at(i + 0.5)));
  }
  let view = queueView(memo);
  assert.equal(view.finished.length, HISTORY_MAX);
  assert.ok(view.finished.every((entry) => entry.status === 'done'));
  assert.equal(view.finished[0].startedAt, at(HISTORY_MAX + 4), 'terbaru di atas');

  p.scenes[0].panels[0].job = { status: 'queued', queuedAt: at(100) };
  ({ memo } = advance(memo, collectJobs({ project: p, claudeJobs: { cj_9: { id: 'cj_9', kind: 'assets', projectId: p.id, status: 'failed', error: { message: 'Claude belum login.' }, startedAt: at(90), finishedAt: at(91) } } }), at(101)));
  memo = clearHistory(memo);
  view = queueView(memo);
  assert.deepEqual(view.finished, []);
  assert.equal(view.active.length, 1);
  // Job Claude yang sudah disembunyikan tetap ada di state, tetapi tidak muncul lagi.
  ({ memo } = advance(memo, collectJobs({ project: p, claudeJobs: { cj_9: { id: 'cj_9', kind: 'assets', projectId: p.id, status: 'failed', error: { message: 'x' }, startedAt: at(90), finishedAt: at(91) } } }), at(102)));
  assert.deepEqual(queueView(memo).finished, []);
});

test('sasaran job Claude per jenis', () => {
  const p = project();
  const job = (id, extra) => ({ id, projectId: p.id, status: 'running', startedAt: at(0), ...extra });
  const { entries } = collectJobs({
    project: p,
    claudeJobs: {
      a: job('a', { kind: 'scenes', items: [{ sceneId: 'sc_2' }, { sceneId: 'sc_1' }] }),
      b: job('b', { kind: 'scene-command', sceneId: 'sc_2', panelId: null }),
      c: job('c', { kind: 'outfit-text', assetId: 'as_1', outfitId: 'os_1' }),
      d: job('d', { kind: 'asset-description', assetId: 'as_hilang' }),
      e: job('e', { kind: 'music-lyrics' }),
      f: job('f', { kind: 'scene-panels', sceneId: 'sc_2', parentId: null }),
      g: job('g', { kind: 'mark-text', panelId: 'pn_3', assetId: 'as_1' }),
    },
  });
  const claude = entries.filter((entry) => entry.engine === 'Claude').map((entry) => [entry.kind, entry.target, entry.go]);
  assert.deepEqual(claude, [
    ['Tulis isi scene', 'Scene 2, Scene 1', { tab: 'scene', sceneId: 'sc_2' }],
    ['Perintah ke Claude', 'Scene 2', { tab: 'scene', sceneId: 'sc_2' }],
    ['Teks setelan', 'Afris / Seragam', { tab: 'aset', assetId: 'as_1' }],
    ['Deskripsi aset', 'Aset yang sudah dihapus', null],
    ['Lirik lagu', 'Musik', { tab: 'musik', step: 'lirik' }],
    ['Tambah adegan', 'Scene 2', { tab: 'scene', sceneId: 'sc_2' }],
    ['Instruksi tandai', 'Scene 2 / Panel 01', { tab: 'scene', panelId: 'pn_3' }],
  ]);
});

test('elapsed: m:ss dan j:mm:ss', () => {
  assert.equal(elapsed(at(0), at(42)), '0:42');
  assert.equal(elapsed(at(0), at(725)), '12:05');
  assert.equal(elapsed(at(0), at(3723)), '1:02:03');
  assert.equal(elapsed(at(10), at(0)), '0:00');
});
