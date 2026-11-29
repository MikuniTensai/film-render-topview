// V5: ringkasan durasi klip dibanding lagu dan total kredit (fungsi murni di public/js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { clipModel, formatSeconds, parseSongLength, plannedSeconds, summarizeDurations } from '../public/js/video-summary.js';

const { models } = normalizeVideoCapabilities({ capabilityVersion: 'sha256:x', capabilities: VIDEO_MODELS });
const clip = (id, extra = {}) => ({ id, mode: 'image_to_video', purpose: 'produksi', model: null, params: {}, videos: [], activeVideoId: null, ...extra });
const done = (id, durationSec, extra) => clip(id, { videos: [{ id: `v_${id}`, durationSec }], activeVideoId: `v_${id}`, ...extra });

const project = (songDurationSec) => ({
  settings: { songDurationSec, videoModel: null },
  scenes: [
    { id: 's1', clips: [done('a', 15), clip('b', { params: { duration: 10 } })] },
    { id: 's2', clips: [clip('c'), clip('uji', { purpose: 'uji-lipsync', params: { duration: 4 } }), done('d', null, { params: { duration: 6 } })] },
    { id: 's3' },
  ],
});

test('selesai dan belum dibuat per scene dan total; klip uji lip sync tidak dihitung', () => {
  const summary = summarizeDurations(project(180), models, { b: 15, c: null });
  assert.deepEqual(summary.scenes[0].done, { seconds: 15, count: 1, unknown: 0 });
  assert.deepEqual(summary.scenes[0].pending, { seconds: 10, count: 1, unknown: 0 });
  // c tanpa durasi memakai rekomendasi (1 beat aksi 3 detik, dijepit ke 4), bukan bawaan Topview 30 (kontrak-video.md
  // butir 15); d selesai tanpa durasi hasil memakai durasi rencana.
  assert.deepEqual(summary.scenes[1].pending, { seconds: 4, count: 1, unknown: 0 });
  assert.deepEqual(summary.scenes[1].done, { seconds: 6, count: 1, unknown: 0 });
  assert.deepEqual(summary.scenes[2].done, { seconds: 0, count: 0, unknown: 0 });
  assert.equal(summary.planned, 35);
  assert.equal(summary.gap, 145);
});

test('kredit: hanya klip belum jadi; perkiraan yang tidak ada dihitung jumlahnya, bukan nol', () => {
  const { total } = summarizeDurations(project(null), models, { b: 15, c: null });
  assert.deepEqual(total.credits, { sum: 15, known: 1, unknown: 1 });
});

test('tanpa panjang lagu: selisih null; tanpa daftar model: durasi tak diketahui dihitung terpisah', () => {
  const summary = summarizeDurations(project(null), []);
  assert.equal(summary.gap, null);
  assert.deepEqual(summary.total.pending, { seconds: 10, count: 2, unknown: 1 });
});

test('klip lebih panjang dari lagu memberi selisih negatif', () => {
  assert.equal(summarizeDurations(project(30), models).gap, -5);
});

test('model klip: pilihan klip, default proyek bila mendukung mode, lalu preferred Topview', () => {
  assert.equal(clipModel(models, clip('x', { model: 'veo-uji' }), {}).entry.model, 'veo-uji');
  assert.equal(clipModel(models, clip('x'), { videoModel: 'topview-t1' }).entry.model, 'topview-t1');
  assert.equal(clipModel(models, clip('x', { mode: 'text_to_video' }), { videoModel: 'topview-t1' }).entry.model, 'seedance-2.5');
  assert.equal(clipModel(models, clip('x', { model: 'hilang' }), {}).entry, null);
  // Tanpa scene: cadangan 5 detik dijepit ke pilihan veo-uji [4, 6, 8], bukan bawaan Topview 8.
  assert.equal(plannedSeconds(clip('x', { model: 'veo-uji' }), models, {}), 6);
});

test('panjang lagu diketik m:dd atau detik', () => {
  assert.equal(parseSongLength('3:05'), 185);
  assert.equal(parseSongLength('185'), 185);
  assert.equal(parseSongLength(' '), null);
  assert.ok(Number.isNaN(parseSongLength('3:75')));
  assert.equal(formatSeconds(185), '3:05');
});
