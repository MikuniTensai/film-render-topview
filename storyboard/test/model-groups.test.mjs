import test from 'node:test';
import assert from 'node:assert/strict';
import { CODEX_LABEL, OTHER, PINNED, filterGroups, groupModels, matchesText, modelFamily, panelModelExtras } from '../public/js/model-groups.js';

// 33 model gambar dengan urutan Topview, disalin dari mockup/2026-11-25-model-video/cek/kapabilitas.mjs
// (capabilities hidup 2026-11-25). Seedream ada di posisi 28 sampai 32 (dari 0), seperti yang dicek Nisa.
const IMAGE = [
  ['gpt-image-2', 'GPT Image 2'],
  ['gpt-image-2.5-flare', 'GPT Image 2.5 Flare'],
  ['gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst'],
  ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare'],
  ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst'],
  ['grok-imagine-image', 'Grok Image'],
  ['grok-imagine-image-quality', 'Grok Image Quality'],
  ['hy-image-3.5-preview', 'Hy Image 3.5 Preview'],
  ['ideogram-4.5', 'Ideogram 4.5'],
  ['imagen-4', 'Imagen 4'],
  ['kling-v2-1', 'Kling 2.1'],
  ['kling-v3', 'Kling V3'],
  ['kling-v3-omni', 'Kling V3 Omni'],
  ['kontext-pro', 'Kontext-Pro'],
  ['midjourney-v7', 'Midjourney v7'],
  ['midjourney-v8.1', 'Midjourney v8.1'],
  ['midjourney-v8.2', 'Midjourney v8.2'],
  ['minimax-h3-image', 'MiniMax H3 Image'],
  ['minimax-h3-image-highspeed', 'MiniMax H3 Image Highspeed'],
  ['nano_banana', 'Nano Banana'],
  ['nano_banana_2', 'Nano Banana 2'],
  ['nano_banana_2_lite', 'Nano Banana 2 Lite'],
  ['nano_banana_2.1', 'Nano Banana 2.1'],
  ['nano_banana2', 'Nano Banana Pro'],
  ['qwen-image-3.0', 'Qwen Image 3.0'],
  ['qwen-image-3.0-pro', 'Qwen Image 3.0 Pro'],
  ['qwen-wan2.7-image', 'Wan 2.7 Image'],
  ['qwen-wan2.7-image-pro', 'Wan 2.7 Image Pro'],
  ['seedream-4.0', 'Seedream 4.0'],
  ['seedream-4.5', 'Seedream 4.5'],
  ['seedream-5.0', 'Seedream 5.0 Lite'],
  ['seedream-5.0-pro', 'Seedream 5.0 Pro'],
  ['seedream-5.5', 'Seedream 5.5'],
].map(([model, displayName]) => ({ model, displayName, preferred: model === 'gpt-image-2' }));

const labels = (groups) => groups.map((group) => group.label);
const ids = (group) => group.items.map((item) => item.model);

test('33 model gambar: semua muncul tepat sekali, tidak ada yang masuk Lainnya', () => {
  assert.equal(IMAGE.length, 33);
  const groups = groupModels(IMAGE);
  const all = groups.flatMap(ids);
  assert.equal(all.length, 33);
  assert.equal(new Set(all).size, 33);
  assert.ok(!labels(groups).includes(OTHER));
  assert.deepEqual(labels(groups), [
    PINNED,
    'GPT Image',
    'Grok',
    'Hy Image',
    'Ideogram',
    'Imagen',
    'Kling',
    'Kontext',
    'Midjourney',
    'MiniMax',
    'Nano Banana',
    'Qwen',
    'Seedream',
    'Wan',
  ]);
});

test('Seedream punya kelompok sendiri, versi terbaru dulu', () => {
  const seedream = groupModels(IMAGE).find((group) => group.label === 'Seedream');
  assert.deepEqual(ids(seedream), ['seedream-5.5', 'seedream-5.0', 'seedream-5.0-pro', 'seedream-4.5', 'seedream-4.0']);
});

test('urut versi: angka per segmen, tanpa angka di belakang, sama versi ikut urutan Topview', () => {
  const groups = groupModels(IMAGE);
  const find = (label) => ids(groups.find((group) => group.label === label));
  assert.deepEqual(find('Midjourney'), ['midjourney-v8.2', 'midjourney-v8.1', 'midjourney-v7']);
  assert.deepEqual(find('Kling'), ['kling-v3', 'kling-v3-omni', 'kling-v2-1']);
  assert.deepEqual(find('Nano Banana'), ['nano_banana_2.1', 'nano_banana_2', 'nano_banana_2_lite', 'nano_banana2', 'nano_banana']);
});

test('kelompok atas: model yang dipakai dulu, lalu preferred Topview, tidak diulang di keluarganya', () => {
  const groups = groupModels(IMAGE, { pinned: ['seedream-5.5', null, 'tidak-ada', 'seedream-5.5'] });
  assert.equal(groups[0].label, PINNED);
  assert.deepEqual(ids(groups[0]), ['seedream-5.5', 'gpt-image-2']);
  assert.ok(!ids(groups.find((group) => group.label === 'Seedream')).includes('seedream-5.5'));
  assert.ok(!ids(groups.find((group) => group.label === 'GPT Image')).includes('gpt-image-2'));
});

test('tanpa model dipakai dan tanpa preferred: tidak ada kelompok atas; nama asing masuk Lainnya paling bawah', () => {
  const list = [
    { model: 'zeta-1', displayName: 'Zeta 1' },
    { model: 'seedance-2.0-style', displayName: 'Seedance 2.0' },
    { model: 'seedance-2.5', displayName: 'Seedance 2.5' },
  ];
  const groups = groupModels(list);
  assert.deepEqual(labels(groups), ['Seedance', OTHER]);
  assert.deepEqual(ids(groups[0]), ['seedance-2.5', 'seedance-2.0-style']);
});

test('preferred video per mode lewat isPreferred', () => {
  const list = [
    { model: 'kling-v4', displayName: 'Kling 4.0', preferred: { image_to_video: false } },
    { model: 'seedance-2.5', displayName: 'Seedance 2.5', preferred: { image_to_video: true } },
  ];
  const groups = groupModels(list, { isPreferred: (item) => Boolean(item.preferred?.image_to_video) });
  assert.deepEqual(ids(groups[0]), ['seedance-2.5']);
});

test('keluarga video: pola khusus menang atas pola umum', () => {
  const family = (model, displayName) => modelFamily({ model, displayName });
  assert.equal(family('gemini-veo-3.1', 'Veo 3.1'), 'Veo');
  assert.equal(family('gemini-omni-1.2-flash', 'Gemini Omni 1.2 Flash'), 'Gemini');
  assert.equal(family('qwen-happyhorse-1.1-i2v', 'Happy Horse 1.1'), 'Happy Horse');
  assert.equal(family('qwen-wan3.0-video', 'Wan 3.0'), 'Wan');
  assert.equal(family('minimax-hailuo-2.3', 'MiniMax-Hailuo-2.3'), 'MiniMax');
  assert.equal(family('grok-imagine-video', 'Grok Video'), 'Grok');
  assert.equal(family('topview-t1', 'Topview T1'), 'Topview');
});

test('cari model: nama, versi, id, dan keluarga; kelompok atas ikut tersaring', () => {
  const groups = groupModels(IMAGE, { pinned: ['seedream-5.5'] });
  const found = (query) => filterGroups(groups, query).flatMap(ids);
  assert.deepEqual(found('seedream'), ['seedream-5.5', 'seedream-5.0', 'seedream-5.0-pro', 'seedream-4.5', 'seedream-4.0']);
  assert.deepEqual(found('seed'), found('seedream'));
  assert.deepEqual(found('nano'), ['nano_banana_2.1', 'nano_banana_2', 'nano_banana_2_lite', 'nano_banana2', 'nano_banana']);
  assert.deepEqual(found('NANO banana pro'), ['nano_banana2']);
  assert.deepEqual(found('5.5'), ['seedream-5.5']);
  assert.deepEqual(found('wan 2.7'), ['qwen-wan2.7-image', 'qwen-wan2.7-image-pro']);
  assert.deepEqual(found('mid v8'), ['midjourney-v8.2', 'midjourney-v8.1']);
  // judul kelompok tetap ada untuk hasil: Seedream 5.5 di kelompok atas, sisanya di Seedream
  assert.deepEqual(labels(filterGroups(groups, 'seedream')), [PINNED, 'Seedream']);
});

test('cari model: kosong atau spasi mengembalikan semua, tanpa hasil mengembalikan daftar kosong', () => {
  const groups = groupModels(IMAGE);
  assert.equal(filterGroups(groups, ''), groups);
  assert.equal(filterGroups(groups, '   '), groups);
  assert.deepEqual(filterGroups(groups, 'sora'), []);
  assert.ok(matchesText('Ikut proyek (GPT Image 2)', 'ikut'));
  assert.ok(!matchesText('Ikut proyek (GPT Image 2)', 'ikut seedream'));
});

test('panelModelExtras: Codex selalu bisa dipilih, juga sebelum daftar Topview termuat', () => {
  const project = 'Ikut proyek (GPT Image 2)';
  const base = [{ value: '', label: project }, { value: 'codex', label: CODEX_LABEL }];
  assert.deepEqual(panelModelExtras(null, [], project), base);
  assert.deepEqual(panelModelExtras('codex', [], project), base);
  // Daftar belum termuat: model panel tetap tampil dengan namanya.
  assert.deepEqual(panelModelExtras('seedream-5.5', [], project, () => 'Seedream 5.5'), [...base, { value: 'seedream-5.5', label: 'Seedream 5.5' }]);
  // Daftar termuat: model yang ada di daftar tidak diulang, yang hilang ditandai.
  const list = [{ model: 'seedream-5.5', displayName: 'Seedream 5.5' }];
  assert.deepEqual(panelModelExtras('seedream-5.5', list, project), base);
  assert.deepEqual(panelModelExtras('lama-1', list, project), [...base, { value: 'lama-1', label: 'lama-1 (tidak ada di daftar Topview)' }]);
});
