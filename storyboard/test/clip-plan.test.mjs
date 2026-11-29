// V3: rencana klip video dari capabilities (fungsi murni, tanpa Topview).
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { TEMPO_TEXT, durationOptions, estimateRequest, planClip, planFingerprint, videoPlanStillValid } from '../server/clip-plan.mjs';

const caps = (models = VIDEO_MODELS) =>
  normalizeVideoCapabilities({ capabilityVersion: `sha256:${'b'.repeat(64)}`, capabilities: structuredClone(models) });

const image = (id, nodeId, canvasId = 'canvas_a') => ({ id, file: `${id}.png`, nodeId, canvasId });
function fixture(clipPatch = {}) {
  const scene = {
    id: 'sc_1',
    title: 'Post-Chorus',
    styleOverride: '',
    panels: [
      { id: 'pn_1', title: 'Pose Hero', images: [image('img_1', 'node_gen_1')], activeImageId: 'img_1' },
      { id: 'pn_2', title: 'Pose Box', images: [image('img_2', 'node_gen_2')], activeImageId: 'img_2' },
      { id: 'pn_3', title: 'Dari canvas lain', images: [image('img_3', 'node_x', 'canvas_lain')], activeImageId: 'img_3' },
    ],
    clips: [],
  };
  const project = { settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null }, scenes: [scene] };
  const clip = {
    id: 'vc_1',
    title: 'Klip 01',
    mode: 'image_to_video',
    purpose: 'produksi',
    model: null,
    prompt: 'She turns her wrist.',
    startFrame: { panelId: 'pn_1', imageId: 'img_1' },
    endFrame: null,
    references: [],
    params: {},
    videos: [],
    activeVideoId: null,
    job: null,
    ...clipPatch,
  };
  const nodes = new Map([
    ['node_gen_1', { nodeId: 'node_gen_1', shortCode: 'img_1', durationMs: null }],
    ['node_gen_2', { nodeId: 'node_gen_2', shortCode: 'img_2', durationMs: null }],
    ['node_audio_1', { nodeId: 'node_audio_1', shortCode: 'aud_1', durationMs: 12_000, title: 'potongan-1' }],
    ['node_audio_2', { nodeId: 'node_audio_2', shortCode: 'aud_2', durationMs: 25_000, title: 'potongan-2' }],
  ]);
  return { project, scene, clip, nodes };
}
const plan = (clipPatch, { models, nodes } = {}) => {
  const f = fixture(clipPatch);
  return planClip({ ...f, capabilities: caps(models), nodes: nodes === undefined ? f.nodes : nodes });
};

test('gambar ke video: model preferred, bawaan Topview, start_frame bertipe dengan mention, suara mati untuk produksi', () => {
  const p = plan();
  assert.deepEqual(p.problems, []);
  assert.equal(p.model, 'seedance-2.5');
  assert.equal(p.modelSource, 'topview');
  assert.equal(p.taskType, 'image_to_video');
  // Klip tanpa durasi memakai rekomendasi (1 beat aksi = 3 detik, dijepit ke 4), bukan bawaan Topview 30 (butir 15).
  assert.deepEqual(p.parameters, { duration: 4, resolution: 720, nativeAudio: false });
  assert.deepEqual(p.inputs, [{ role: 'start_frame', source: { kind: 'canvas_node', nodeId: 'node_gen_1' }, mention: { shortCode: 'img_1' } }]);
  assert.equal(p.prompt, `Start frame <<@img_1>>.\n\nShe turns her wrist.\n\n${TEMPO_TEXT.normal}\n\nGAYA`);
  assert.doesNotMatch(p.prompt, /30|720|detik|seconds/);
});

test('frame akhir dari panel lain di scene yang sama ikut sebagai end_frame', () => {
  const p = plan({ endFrame: { panelId: 'pn_2', imageId: 'img_2' } });
  assert.deepEqual(p.inputs.map((input) => [input.role, input.source.nodeId]), [['start_frame', 'node_gen_1'], ['end_frame', 'node_gen_2']]);
});

test('klip uji lip sync menyalakan suara bawaan; pilihan klip mengalahkan bawaan tujuan (KV2)', () => {
  assert.equal(plan({ purpose: 'uji-lipsync' }).parameters.nativeAudio, true);
  assert.equal(plan({ purpose: 'uji-lipsync', params: { nativeAudio: false } }).parameters.nativeAudio, false);
  assert.equal(plan({ params: { nativeAudio: true } }).parameters.nativeAudio, true);
});

test('durasi di batas: min dan max diterima; min-1, max+1, pecahan ditolak dengan pesan', () => {
  assert.deepEqual(plan({ params: { duration: 4 } }).problems, []);
  assert.deepEqual(plan({ params: { duration: 30 } }).problems, []);
  assert.match(plan({ params: { duration: 3 } }).problems.join(), /3 detik tidak tersedia.*4 sampai 30 detik/);
  assert.match(plan({ params: { duration: 31 } }).problems.join(), /31 detik tidak tersedia/);
  assert.match(plan({ params: { duration: 4.5 } }).problems.join(), /bukan bilangan bulat/);
});

test('resolusi di luar enum ditolak; angka dari capabilities tetap bertipe angka', () => {
  assert.match(plan({ params: { resolution: 999 } }).problems.join(), /Resolusi 999 tidak tersedia/);
  assert.strictEqual(plan({ params: { resolution: '1080' } }).parameters.resolution, 1080);
});

test('model ala Topview T1: tanpa aspectRatio di image_to_video, draft ditolak, parameter tak diiklankan tidak dikirim', () => {
  const p = plan({ model: 'topview-t1', params: { aspectRatio: '16:9' } });
  assert.deepEqual(p.problems, []);
  assert.equal('aspectRatio' in p.parameters, false);
  assert.equal('draftMode' in p.parameters, false);
  assert.match(p.notes.join(), /Rasio tidak tersedia di Topview T1, tidak dikirim/);
  assert.match(plan({ model: 'topview-t1', params: { draftMode: true } }).problems.join(), /Mode draft tidak tersedia/);
  assert.match(plan({ model: 'topview-t1', params: { resolution: 480 } }).problems.join(), /480 tidak tersedia/);
});

test('mode draft memakai resolusi terendah dari enum', () => {
  const p = plan({ params: { draftMode: true, resolution: 1080 } });
  assert.deepEqual(p.problems, []);
  assert.equal(p.parameters.draftMode, true);
  assert.equal(p.parameters.resolution, 480);
});

test('model tanpa frame akhir dan tanpa suara bawaan: frame akhir ditahan, suara tidak dikirim', () => {
  const p = plan({ model: 'veo-uji', endFrame: { panelId: 'pn_2', imageId: 'img_2' }, params: { nativeAudio: true } });
  assert.match(p.problems.join(), /tidak menerima frame akhir/);
  assert.equal('nativeAudio' in p.parameters, false);
  assert.equal(p.parameters.aspectRatio, '16:9');
});

test('frame tanpa node di canvas proyek: berkas lokal diunggah saat dikirim; tanpa berkas ditahan; gambar terhapus', () => {
  // Diubah 29 Nov 2026 (laporan Ay node unggahan "sudah tidak ada di canvas"): canvas lain dan node hilang tidak lagi
  // ditahan bila berkas gambarnya ada di PC ini.
  const other = plan({ startFrame: { panelId: 'pn_3', imageId: 'img_3' } });
  assert.deepEqual(other.problems, []);
  assert.equal(other.inputs[0].source.kind, 'codex_upload');
  assert.match(other.notes.join(), /ada di canvas lain; gambarnya di PC ini diunggah ke canvas proyek saat klip dikirim/);
  const gone = plan({}, { nodes: new Map() });
  assert.deepEqual(gone.problems, []);
  assert.match(gone.notes.join(), /tidak terbaca lagi di canvas Topview \(mungkin dihapus atau diarsipkan\); gambarnya di PC ini diunggah ulang/);
  assert.match(plan({ startFrame: { panelId: 'pn_1', imageId: 'img_hilang' } }).problems.join(), /gambar panel tidak ada lagi/);
  assert.match(plan({ startFrame: null }).problems.join(), /Frame awal wajib diisi/);
});

test('teks ke video: tanpa input, prompt wajib, rasio dari bawaan Topview, batas prompt', () => {
  const p = plan({ mode: 'text_to_video', startFrame: null });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.inputs, []);
  assert.equal(p.parameters.aspectRatio, 'adaptive');
  assert.match(plan({ mode: 'text_to_video', startFrame: null, prompt: '  ' }).problems.join(), /Prompt gerak masih kosong/);
  assert.match(plan({ mode: 'text_to_video', startFrame: null, prompt: 'x'.repeat(4000) }).problems.join(), /batas Topview 4000/);
});

test('edit dengan acuan: gambar panel + audio canvas, omniReferenceTaskType auto hanya bila diiklankan', () => {
  const references = [{ role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_1', title: 'potongan-1' }];
  const p = plan({ mode: 'video_edit', purpose: 'uji-lipsync', references });
  assert.deepEqual(p.problems, []);
  assert.equal(p.parameters.omniReferenceTaskType, 'auto');
  assert.equal(p.parameters.nativeAudio, true);
  assert.deepEqual(p.inputs.map((input) => input.role), ['reference_image', 'reference_audio']);
  assert.match(p.prompt, /Audio reference <<@aud_1>>\./);

  const withoutOmni = VIDEO_MODELS.map((item) => {
    if (item.taskType !== 'video_edit') return item;
    const { omniReferenceTaskType, ...enums } = item.parameterEnums;
    return { ...item, parameterEnums: enums };
  });
  assert.equal('omniReferenceTaskType' in plan({ mode: 'video_edit', references }, { models: withoutOmni }).parameters, false);
});

test('edit dengan acuan: audio lewat batas, acuan dari canvas lain, tanpa gambar ditahan', () => {
  const two = [
    { role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_1', title: 'potongan-1' },
    { role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_2', title: 'potongan-2' },
  ];
  assert.match(plan({ mode: 'video_edit', references: two }).problems.join(), /Audio acuan 37 detik.*paling lama 30.2 detik/);
  const other = [{ role: 'reference_audio', canvasId: 'canvas_b', nodeId: 'node_audio_1', title: 'x' }];
  assert.match(plan({ mode: 'video_edit', references: other }).problems.join(), /milik canvas lain/);
  assert.match(plan({ mode: 'video_edit', startFrame: null, references: two.slice(0, 1) }).problems.join(), /butuh paling sedikit satu gambar atau video acuan/);
});

test('model klip yang hilang dari capabilities ditandai, tidak diganti diam-diam', () => {
  const p = plan({ model: 'model-lama' });
  assert.equal(p.taskType, null);
  assert.match(p.problems.join(), /"model-lama" tidak ada di daftar Topview/);
});

test('capabilities berganti (model baru, durasi 4 sampai 15) mengubah pilihan tanpa ubah kode', () => {
  const changed = [
    ...VIDEO_MODELS.map((item) => ({ ...item, preferred: false })),
    {
      ...VIDEO_MODELS[0],
      model: 'model-baru',
      displayName: 'Model Baru',
      preferred: true,
      defaults: { duration: 8, resolution: 720 },
      parameterEnums: { duration: Array.from({ length: 12 }, (_, i) => i + 4), resolution: [720] },
    },
  ];
  const capabilities = caps(changed);
  const fresh = capabilities.models.find((item) => item.model === 'model-baru');
  assert.deepEqual(durationOptions(fresh.tasks.image_to_video), [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const p = plan({}, { models: changed });
  assert.equal(p.model, 'model-baru');
  // Rekomendasi dijepit ke enum model baru, bukan default Topview-nya (8).
  assert.deepEqual(p.parameters, { duration: 4, resolution: 720 });
  assert.match(plan({ params: { duration: 20 } }, { models: changed }).problems.join(), /4 sampai 15 detik/);
});

test('default proyek yang tidak mendukung mode dipakai cadangan Topview dengan catatan', () => {
  const f = fixture({ mode: 'text_to_video', startFrame: null });
  f.project.settings.videoModel = 'veo-uji';
  const p = planClip({ ...f, capabilities: caps() });
  assert.equal(p.model, 'seedance-2.5');
  assert.match(p.notes.join(), /default proyek "veo-uji" tidak tersedia untuk mode ini/);
});

test('perkiraan: video_edit lewat omni_reference, suara on/off, draft hanya bila dipilih', () => {
  assert.deepEqual(estimateRequest(plan({ params: { duration: 4, resolution: 480 } })), {
    taskType: 'image_to_video',
    model: 'seedance-2.5',
    duration: 4,
    resolution: 480,
    sound: 'off',
    draftMode: undefined,
  });
  const references = [{ role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_1' }];
  const edit = estimateRequest(plan({ mode: 'video_edit', purpose: 'uji-lipsync', references }));
  assert.equal(edit.taskType, 'omni_reference');
  assert.equal(edit.sound, 'on');
  assert.equal(edit.inputImageCount, 1);
  assert.equal(edit.hasReferenceVideo, false);
});

test('sidik rencana berubah bila parameter berubah; rencana masih sah setelah versi capabilities diganti', () => {
  const a = plan({ params: { duration: 10 } });
  const b = plan({ params: { duration: 11 } });
  assert.notEqual(planFingerprint(a, 'v1'), planFingerprint(b, 'v1'));
  assert.notEqual(planFingerprint(a, 'v1'), planFingerprint(a, 'v2'));
  assert.equal(videoPlanStillValid(caps(), a), true);
  const shorter = VIDEO_MODELS.map((item) => (item.model === 'seedance-2.5' ? { ...item, parameterEnums: { ...item.parameterEnums, duration: [4, 5, 6] } } : item));
  assert.equal(videoPlanStillValid(caps(shorter), a), false);
});
