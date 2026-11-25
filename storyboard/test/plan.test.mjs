import test from 'node:test';
import assert from 'node:assert/strict';
import { cardSize, composePrompt, findFreeSlot, referenceStatus, resolveParameters, validatePrompt } from '../server/plan.mjs';
import { normalizeToolResult, parseToolText } from '../server/topview.mjs';

// Bentuk capability di bawah disalin dari jawaban nyata
// get_topview_canvas_generation_capabilities (24 November 2026).
const seedream55 = {
  model: 'seedream-5.5',
  displayName: 'Seedream 5.5',
  required: ['aspectRatio'],
  defaults: { resolution: '1K' },
  enums: {
    aspectRatio: ['auto', '9:16', '3:4', '2:3', '1:1', '3:2', '4:3', '16:9', '21:9'],
    resolution: ['1K', '2K'],
  },
};
const gptImage25 = {
  model: 'gpt-image-2.5-flare',
  displayName: 'GPT Image 2.5 Flare',
  required: ['aspectRatio', 'quality', 'resolution'],
  defaults: {},
  enums: {
    aspectRatio: ['auto', '16:9', '1:1'],
    resolution: ['1K', '2K', '4K'],
    quality: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
};
const imagen4 = {
  model: 'imagen-4',
  displayName: 'Imagen 4',
  required: ['aspectRatio'],
  defaults: {},
  enums: { aspectRatio: ['9:16', '3:4', '1:1', '4:3', '16:9'] },
};

test('parameter mengikuti pilihan pengguna bila model menerimanya', () => {
  const result = resolveParameters(seedream55, { aspectRatio: '16:9', resolution: '2K', quality: null }, { aspectRatio: null });
  assert.deepEqual(result.parameters, { aspectRatio: '16:9', resolution: '2K' });
  assert.deepEqual(result.notes, []);
  assert.deepEqual(result.problems, []);
});

test('rasio panel mengalahkan rasio default', () => {
  const result = resolveParameters(seedream55, { aspectRatio: '16:9', resolution: '1K' }, { aspectRatio: '9:16' });
  assert.equal(result.parameters.aspectRatio, '9:16');
});

test('resolusi yang tidak didukung diganti default model dan dicatat', () => {
  const result = resolveParameters(seedream55, { aspectRatio: '16:9', resolution: '4K' }, { aspectRatio: null });
  assert.equal(result.parameters.resolution, '1K');
  assert.equal(result.notes.length, 1);
  assert.match(result.notes[0], /4K/);
});

test('rasio yang tidak didukung menghentikan submit', () => {
  const result = resolveParameters(imagen4, { aspectRatio: '21:9' }, { aspectRatio: null });
  assert.equal(result.problems.length, 1);
  assert.equal(result.parameters.aspectRatio, undefined);
});

test('parameter wajib tanpa default diisi, kualitas memilih medium', () => {
  const result = resolveParameters(gptImage25, { aspectRatio: '16:9', resolution: null, quality: null }, { aspectRatio: null });
  assert.deepEqual(result.parameters, { aspectRatio: '16:9', resolution: '1K', quality: 'medium' });
});

test('model tanpa pilihan resolusi tidak dikirimi resolusi', () => {
  const result = resolveParameters(imagen4, { aspectRatio: '16:9', resolution: '2K', quality: 'high' }, { aspectRatio: null });
  assert.deepEqual(result.parameters, { aspectRatio: '16:9' });
  assert.deepEqual(result.notes, []);
});

test('parameter wajib yang tidak dikenal aplikasi menghentikan submit', () => {
  const result = resolveParameters({ ...imagen4, required: ['aspectRatio', 'seed'] }, { aspectRatio: '16:9' }, {});
  assert.match(result.problems[0], /seed/);
});

test('prompt akhir: prompt panel dulu, lalu gaya; gaya scene menggantikan gaya default', () => {
  const project = { settings: { stylePrompt: 'GAYA DEFAULT' } };
  const panel = { prompt: '  Lima orang berjalan.  ' };
  assert.equal(composePrompt(project, { styleOverride: '' }, panel), 'Lima orang berjalan.\n\nGAYA DEFAULT');
  assert.equal(composePrompt(project, { styleOverride: 'GAYA SCENE' }, panel), 'Lima orang berjalan.\n\nGAYA SCENE');
});

test('prompt kosong dan prompt melebihi 4000 karakter ditolak', () => {
  assert.match(validatePrompt({ prompt: '   ' }, 'gaya saja'), /kosong/);
  assert.match(validatePrompt({ prompt: 'x' }, 'x'.repeat(4001)), /4001/);
  assert.equal(validatePrompt({ prompt: 'x' }, 'x'.repeat(4000)), null);
});

test('ukuran kartu mengikuti rasio dengan sisi terpanjang 480', () => {
  assert.deepEqual(cardSize('16:9'), { width: 480, height: 270 });
  assert.deepEqual(cardSize('9:16'), { width: 270, height: 480 });
  assert.deepEqual(cardSize('1:1'), { width: 480, height: 480 });
  assert.deepEqual(cardSize('auto'), { width: 480, height: 270 });
});

test('slot kosong: canvas kosong mulai dari kolom pertama baris scene', () => {
  assert.deepEqual(findFreeSlot([], 0, { width: 480, height: 270 }), { x: 0, y: 0 });
  assert.deepEqual(findFreeSlot([], 2, { width: 480, height: 270 }), { x: 0, y: 1260 });
});

test('slot kosong: melewati kartu yang sudah ada, termasuk jarak aman 24px', () => {
  const size = { width: 480, height: 270 };
  const existing = [{ x: 0, y: 0, width: 480, height: 270 }];
  assert.deepEqual(findFreeSlot(existing, 0, size), { x: 512, y: 0 });
  // Node yang menjorok 10px ke kolom kedua ikut memblokir kolom itu.
  const wide = [{ x: 0, y: 0, width: 522, height: 270 }];
  assert.deepEqual(findFreeSlot(wide, 0, size), { x: 1024, y: 0 });
  // Node di baris lain tidak memblokir.
  assert.deepEqual(findFreeSlot(existing, 1, size), { x: 0, y: 630 });
});

test('G1: rasio proyek yang tidak ada di model panel diganti default model itu dan disebut', () => {
  const withDefault = { ...imagen4, defaults: { aspectRatio: '1:1' } };
  const result = resolveParameters(withDefault, { aspectRatio: '21:9' }, { aspectRatio: null });
  assert.deepEqual(result.parameters, { aspectRatio: '1:1' });
  assert.deepEqual(result.notes, ['Rasio 21:9 tidak tersedia di Imagen 4, dipakai 1:1.']);
  assert.deepEqual(result.problems, []);
});

test('B2: status acuan aset per canvas', () => {
  const png = { id: 'ai_1', mime: 'image/png' };
  const mapping = { nodeId: 'node_asset_1', shortCode: 'chr_1', consistencyStatus: 'projected', primaryImageId: 'ai_1' };
  const asset = (patch) => ({ kind: 'character', images: [png], activeImageId: 'ai_1', topview: { c1: mapping }, ...patch });
  assert.equal(referenceStatus(asset({}), 'c1'), 'ready');
  assert.equal(referenceStatus(asset({ kind: 'style' }), 'c1'), 'style');
  assert.equal(referenceStatus(asset({ images: [], activeImageId: null }), 'c1'), 'no-image');
  assert.equal(referenceStatus(asset({ images: [{ id: 'ai_1', mime: 'image/webp' }] }), 'c1'), 'webp');
  assert.equal(referenceStatus(asset({}), 'c2'), 'not-mounted');
  assert.equal(referenceStatus(asset({ topview: { c1: { ...mapping, consistencyStatus: 'pending_projection', shortCode: null } } }), 'c1'), 'pending');
  // Gambar utama diganti sesudah dipasang: kartu masih memakai gambar lama.
  assert.equal(referenceStatus(asset({ images: [png, { id: 'ai_2', mime: 'image/jpeg' }], activeImageId: 'ai_2' }), 'c1'), 'no-primary');
});

test('B2: acuan tanpa deskripsi tetap mendapat kalimat peran; tanpa mentions prompt tidak berubah', () => {
  const project = {
    settings: { stylePrompt: 'Gaya.' },
    assets: [
      { id: 'as_1', kind: 'prop', description: '' },
      { id: 'as_2', kind: 'custom', description: 'Kotak putih.' },
    ],
  };
  const panel = { prompt: 'Adegan.', assetIds: ['as_1', 'as_2'] };
  assert.equal(composePrompt(project, { styleOverride: '' }, panel), 'Adegan.\n\nKotak putih.\n\nGaya.');
  assert.equal(
    composePrompt(project, { styleOverride: '' }, panel, new Map([['as_1', 'obj_1'], ['as_2', 'cus_2']])),
    'Adegan.\n\nObject reference <<@obj_1>>.\n\nReference <<@cus_2>>: Kotak putih.\n\nGaya.',
  );
});

test('teks hasil tool: JSON dan key=value sama-sama terbaca', () => {
  assert.deepEqual(parseToolText('{"code":"200","result":{"remainCredit":10}}'), { code: '200', result: { remainCredit: 10 } });
  assert.deepEqual(parseToolText('status=success nodeId=node_gen_1 taskId=abc revision=12 updated=true'), {
    status: 'success',
    nodeId: 'node_gen_1',
    taskId: 'abc',
    revision: '12',
    updated: 'true',
  });
  assert.deepEqual(parseToolText('errorCode=CAPABILITY_VERSION_EXPIRED message="versi kedaluwarsa" retryable=true'), {
    errorCode: 'CAPABILITY_VERSION_EXPIRED',
    message: 'versi kedaluwarsa',
    retryable: 'true',
  });
});

test('structuredContent diutamakan daripada teks', () => {
  const result = normalizeToolResult({
    content: [{ type: 'text', text: 'status=init nodeId=node_a taskId=1' }],
    structuredContent: { status: 'init', nodeId: 'node_a', taskId: 't-1' },
  });
  assert.equal(result.data.taskId, 't-1');
  assert.equal(result.isError, false);
});
