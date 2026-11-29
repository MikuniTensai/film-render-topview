// Rekomendasi durasi, tempo, lembar sebagai frame, dan kata lambat di Sempurnakan klip (keluhan Ay 29 Nov 2026,
// kontrak-video.md butir 15 dan kontrak-claude.md 4.8). Fungsi murni, tanpa Topview dan tanpa Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { TEMPO_TEXT, planClip, planFingerprint } from '../server/clip-plan.mjs';
import { clipPolishFromClaude, clipPolishRetryPrompt, slowWordsIn } from '../server/claude-content.mjs';
import { DURATION_RULES, durationWarning, recommendDuration } from '../public/js/durasi-klip.js';
import { plannedSeconds } from '../public/js/video-summary.js';

const caps = () => normalizeVideoCapabilities({ capabilityVersion: `sha256:${'d'.repeat(64)}`, capabilities: structuredClone(VIDEO_MODELS) });
const RANGE = Array.from({ length: 27 }, (_, index) => index + 4); // Seedance tiruan: 4 sampai 30
const image = (id, extra = {}) => ({ id, file: `${id}.png`, model: 'seedream-5.5', canvasId: 'canvas_a', nodeId: `node_${id}`, ...extra });

/** Scene dengan panel lembar 6 sub (prompt `subPrompts`) dan satu panel tunggal. */
function scene(subPrompts = ['Close-up of her hands.', 'She waves.', 'Reveal the hall.', 'She sits.', 'Reaction: he nods.', 'She stands.']) {
  const subs = subPrompts.map((prompt, index) => ({ id: `pn_s${index + 1}`, parentId: 'pn_sheet', title: `Beat ${index + 1}`, prompt, assetIds: [], images: [image(`img_s${index + 1}`)], activeImageId: `img_s${index + 1}` }));
  const sheet = image('img_sheet', { taskType: 'compose', storyboard: { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 3, rows: 2, subs: true } });
  return {
    id: 'sc_1',
    title: 'Scene',
    lyrics: '',
    styleOverride: '',
    panels: [
      { id: 'pn_sheet', title: 'Lembar', prompt: '', storyboardSheet: true, assetIds: [], images: [sheet], activeImageId: 'img_sheet' },
      ...subs,
      { id: 'pn_one', title: 'Tunggal', prompt: 'She waves at the camera.', assetIds: [], images: [image('img_one')], activeImageId: 'img_one' },
    ],
    clips: [],
  };
}
const clip = (extra = {}) => ({ id: 'vc_1', title: 'Klip', mode: 'image_to_video', purpose: 'produksi', model: null, prompt: '', scenePrompt: '', startFrame: { panelId: 'pn_one', imageId: 'img_one' }, endFrame: null, references: [], params: {}, videos: [], activeVideoId: null, job: null, ...extra });
const sheetClip = (extra = {}) => clip({ mode: 'video_edit', startFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' }, ...extra });

test('rekomendasi: satu sub = satu beat aksi 3 detik, dijepit ke pilihan terkecil model (4)', () => {
  const advice = recommendDuration({ scene: scene(), clip: clip(), options: RANGE });
  assert.deepEqual(advice, { seconds: 4, raw: 3, reason: '1 beat aksi', beats: 1, dialogWords: 0 });
  // Satu sub dari lembar sebagai frame klip sub (Buat klip per sub): beat dari prompt sub itu.
  assert.equal(recommendDuration({ scene: scene(), clip: clip({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' } }), options: RANGE }).raw, DURATION_RULES.detail);
  assert.equal(recommendDuration({ scene: scene(), clip: clip({ startFrame: { panelId: 'pn_s3', imageId: 'img_s3' } }), options: RANGE }).raw, DURATION_RULES.bigMove);
});

test('rekomendasi: lembar 6 frame = 6 beat urut sub, jenis beat dari prompt sub', () => {
  // close-up 2 + aksi 3 + reveal 4 + aksi 3 + reaksi 2 + aksi 3 = 17
  const advice = recommendDuration({ scene: scene(), clip: sheetClip(), options: RANGE });
  assert.equal(advice.beats, 6);
  assert.equal(advice.raw, 17);
  assert.equal(advice.seconds, 17);
  assert.equal(advice.reason, '6 beat dari lembar storyboard');
});

test('rekomendasi: dialog panjang dihitung 2,5 kata per detik plus jeda antar penutur, hanya bila suara nyala', () => {
  const s = scene();
  s.panels.at(-1).prompt = `She says "${'kata '.repeat(24)}akhir." He answers "${'ya '.repeat(9)}baik."`;
  const on = recommendDuration({ scene: s, clip: clip(), options: RANGE, soundOn: true });
  // 25 + 10 kata = 14 detik, ditambah satu jeda 0,5.
  assert.equal(on.dialogWords, 35);
  assert.equal(on.raw, 14.5);
  assert.equal(on.seconds, 15);
  assert.equal(on.reason, '1 beat aksi + dialog 35 kata');
  const off = recommendDuration({ scene: s, clip: clip(), options: RANGE, soundOn: false });
  assert.equal(off.seconds, 4, 'suara mati: dialog tidak diucapkan, tidak dihitung');
});

test('rekomendasi: penanda urutan di Prompt gerak menambah beat; tempo lambat dikali 1,5', () => {
  const steps = recommendDuration({ scene: scene(), clip: clip({ prompt: '1) she waves 2) she sits then smiles' }), options: RANGE });
  assert.equal(steps.beats, 3);
  assert.equal(steps.raw, 9);
  const slow = recommendDuration({ scene: scene(), clip: clip({ tempo: 'lambat' }), options: RANGE });
  assert.equal(slow.raw, 4.5);
  assert.equal(slow.seconds, 5);
  assert.equal(slow.reason, '1 beat aksi + tempo lambat');
});

test('rekomendasi dijepit ke enum model: terkecil yang cukup, atau terbesar', () => {
  assert.equal(recommendDuration({ scene: scene(), clip: sheetClip(), options: [4, 6, 8] }).seconds, 8);
  assert.equal(recommendDuration({ scene: scene(), clip: clip({ tempo: 'lambat' }), options: [4, 6, 8] }).seconds, 6);
  assert.equal(recommendDuration({ scene: scene(), clip: clip(), options: [5, 10] }).seconds, 5);
  assert.equal(recommendDuration({ scene: scene(), clip: sheetClip(), options: [] }).seconds, 17);
});

test('peringatan durasi: lebih dari 1,5 kali rekomendasi terasa lambat, jauh di bawahnya terpotong', () => {
  assert.equal(durationWarning(30, 4), 'lambat');
  assert.equal(durationWarning(6, 4), null);
  assert.equal(durationWarning(7, 4), 'lambat');
  assert.equal(durationWarning(4, 17), 'terpotong');
  assert.equal(durationWarning(12, 17), null);
  assert.equal(durationWarning(null, 4), null);
});

const plan = (s, c) => planClip({ project: { settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null }, assets: [], scenes: [s] }, scene: s, clip: c, capabilities: caps(), nodes: null });

test('klip tanpa durasi memakai rekomendasi dengan catatan, bukan 30 detik Topview; pilihan Ay tetap dipakai', () => {
  const s = scene();
  const p = plan(s, clip({ prompt: 'She waves.' }));
  assert.equal(p.parameters.duration, 4);
  assert.ok(p.notes.includes('Klip ini belum memilih durasi; dipakai 4 detik (rekomendasi).'), p.notes.join('\n'));
  assert.deepEqual(p.durationAdvice, { recommended: 4, reason: '1 beat aksi', chosen: null, warning: null });
  const chosen = plan(s, clip({ prompt: 'She waves.', params: { duration: 30 } }));
  assert.equal(chosen.parameters.duration, 30);
  assert.deepEqual(chosen.durationAdvice, { recommended: 4, reason: '1 beat aksi', chosen: 30, warning: 'lambat' });
  assert.ok(chosen.notes.includes('Durasi 30 detik, rekomendasi 4 detik (1 beat aksi): akan terasa lambat.'), chosen.notes.join('\n'));
  assert.deepEqual(chosen.problems, [], 'peringatan durasi tidak menahan klip');
  // Ringkasan durasi di klien memakai fungsi yang sama.
  assert.equal(plannedSeconds(clip({ prompt: 'She waves.' }), caps().models, {}, s), 4);
});

test('kalimat tempo: normal melarang slow motion, lambat disengaja; masuk prompt, porsi, dan sidik', () => {
  const s = scene();
  const normal = plan(s, clip({ prompt: 'She waves.', params: { duration: 4 } }));
  const slow = plan(s, clip({ prompt: 'She waves.', params: { duration: 4 }, tempo: 'lambat' }));
  assert.equal(TEMPO_TEXT.normal, 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.');
  assert.equal(TEMPO_TEXT.lambat, 'Deliberate slow motion.');
  assert.ok(normal.prompt.includes(`She waves.\n\n${TEMPO_TEXT.normal}\n\nGAYA`), normal.prompt);
  assert.ok(slow.prompt.includes(`She waves.\n\n${TEMPO_TEXT.lambat}\n\nGAYA`), slow.prompt);
  assert.equal(normal.tempo, 'normal');
  assert.equal(slow.tempo, 'lambat');
  assert.ok(normal.parts.some((part) => part.label === 'tempo'));
  assert.notEqual(planFingerprint(normal, 'v'), planFingerprint(slow, 'v'), 'ganti tempo membuat pratinjau usang');
});

test('lembar sebagai frame awal atau akhir i2v ditahan; sebagai gambar acuan video_edit hanya peringatan grid', () => {
  const s = scene();
  const start = plan(s, clip({ prompt: 'x', startFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' }, params: { duration: 4 } }));
  assert.deepEqual(start.problems, [
    'Frame awal "Lembar" adalah lembar storyboard 6 frame, jadi video akan mulai dari gambar grid itu. Pakai "Buat klip per sub" (satu klip per sub adegan), atau pilih gambar sub sebagai frame, misalnya "Beat 1".',
  ]);
  const end = plan(s, clip({ prompt: 'x', endFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' }, params: { duration: 4 } }));
  assert.match(end.problems.join(), /^Frame akhir "Lembar" adalah lembar storyboard 6 frame, jadi video akan berakhir dari gambar grid itu/);
  const edit = plan(s, sheetClip({ prompt: 'x', params: { duration: 4 } }));
  assert.deepEqual(edit.problems, []);
  assert.ok(edit.notes.some((note) => /grid-nya bisa muncul di video\. Untuk adegan per sub, pakai "Buat klip per sub"\./.test(note)), edit.notes.join('\n'));
});

test('kata lambat: dikenali tanpa membedakan huruf besar, unik, urut kemunculan', () => {
  assert.deepEqual(slowWordsIn('Slowly she turns, SLOW MOTION, slow-mo, slo-mo, slower, lambat, perlahan-lahan; slowly.'), ['slowly', 'slow', 'slow-mo', 'slo-mo', 'slower', 'lambat', 'perlahan-lahan']);
  assert.deepEqual(slowWordsIn('A slowdown? No: she walks at a brisk pace, Slovakia.'), []);
});

test('Sempurnakan klip: draf bertempo normal dengan kata lambat ditandai; tempo lambat tidak; permintaan ulang menyebut katanya', () => {
  const project = { assets: [] };
  const args = (tempo) => ({ project, clip: { prompt: '', scenePrompt: '', tempo }, characterIds: [], measure: () => 100 });
  const output = { scenePrompt: 'A hall.', prompt: 'She slowly turns, slow motion.' };
  const normal = clipPolishFromClaude(output, args(undefined));
  assert.deepEqual(normal.slow, ['slowly', 'slow']);
  assert.equal(normal.draft.notes[0], 'Draf masih memakai "slowly", "slow" padahal tempo klip normal. Hapus kata itu sebelum Pakai, atau pilih tempo Lambat bila memang disengaja.');
  const slow = clipPolishFromClaude(output, args('lambat'));
  assert.deepEqual(slow.slow, []);
  assert.deepEqual(slow.draft.notes, []);
  const retry = clipPolishRetryPrompt('BAHAN', { ...normal.draft, slow: normal.slow });
  assert.ok(retry.startsWith('BAHAN\n\nPERCOBAAN KEDUA: draf sebelumnya memakai kata "slowly", "slow", padahal tempo klip normal.'), retry);
  // Kepanjangan dan kata lambat sekaligus: dua permintaan dalam satu percobaan kedua.
  const both = clipPolishRetryPrompt('BAHAN', { scenePrompt: 'a', prompt: 'b', chars: 4100, limit: 4000, slow: ['slowly'] });
  assert.match(both, /PERCOBAAN KEDUA: draf sebelumnya membuat prompt akhir 4\.100 karakter[^\n]*\ndraf sebelumnya memakai kata "slowly"/);
});
