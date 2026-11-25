// Sebutan @ di isian Prompt visual (public/js/mention.js) dan salinan aturan server di klien (public/js/aset.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAssets, mentionQuery, shiftMentions, syncAssetIds, toDisplay, toStored, unmention } from '../public/js/mention.js';
import { ASSET_KINDS, finalPrompt, referenceImageCount, referenceStatus, sentFaces } from '../public/js/aset.js';
import { composePrompt, referenceStatus as serverStatus } from '../server/plan.mjs';

const M1 = 'as_111111111111';
const KEY = 'as_222222222222';
const image = { id: 'ai_aaaaaaaaaaaa', file: 'a.png', mime: 'image/png' };
const face = (n) => ({ id: `ai_f0000000000${n}`, file: `f${n}.png`, mime: 'image/png' });
const assets = [
  { id: M1, kind: 'character', name: 'M1', description: 'Woman.', images: [image], activeImageId: image.id, faceImages: [face(1), face(2)] },
  { id: KEY, kind: 'prop', name: 'Kunci krom', description: '', images: [], activeImageId: null, faceImages: [] },
];

test('toDisplay dan toStored bolak-balik, token ke aset hilang dibuang', () => {
  const stored = `@{${M1}} holds @{${KEY}}. @{as_999999999999}x`;
  const shown = toDisplay(stored, assets);
  assert.equal(shown.text, '@M1 holds @Kunci krom. x');
  assert.deepEqual(shown.mentions, [
    { start: 0, end: 3, id: M1 },
    { start: 10, end: 21, id: KEY },
  ]);
  assert.equal(toStored(shown.text, shown.mentions), `@{${M1}} holds @{${KEY}}. x`);
});

test('shiftMentions menggeser sebutan di belakang suntingan dan membuang yang tersentuh', () => {
  const { text, mentions } = toDisplay(`@{${M1}} and @{${KEY}}`, assets);
  // Ketik di awal: kedua sebutan bergeser.
  assert.deepEqual(shiftMentions(mentions, text, `A ${text}`).map((m) => m.start), [2, 10]);
  // Ketik tepat sesudah sebutan pertama: sebutan itu utuh.
  assert.deepEqual(shiftMentions(mentions, text, text.replace('@M1 ', '@M1! ')).map((m) => [m.start, m.end]), [[0, 3], [9, 20]]);
  // Hapus satu huruf di dalam sebutan kedua: jadi teks biasa.
  assert.deepEqual(shiftMentions(mentions, text, text.replace('krom', 'kro')).map((m) => m.id), [M1]);
  // Hapus rentang sebutan utuh (Backspace di belakang sebutan).
  assert.deepEqual(shiftMentions(mentions, text, text.slice(3)).map((m) => [m.start, m.id]), [[5, KEY]]);
});

test('mentionQuery hanya di awal teks atau sesudah spasi, dan tidak di dalam sebutan', () => {
  assert.deepEqual(mentionQuery('@ku', 3, []), { start: 0, query: 'ku' });
  assert.deepEqual(mentionQuery('lihat @', 7, []), { start: 6, query: '' });
  assert.equal(mentionQuery('a@b.com', 7, []), null);
  assert.equal(mentionQuery('@a\nb', 4, []), null);
  assert.equal(mentionQuery('@M1', 3, [{ start: 0, end: 3, id: M1 }]), null);
});

test('matchAssets menyaring nama tanpa beda huruf besar, urut kategori', () => {
  assert.deepEqual(matchAssets(assets, 'KR', ASSET_KINDS).map((a) => a.id), [KEY]);
  assert.deepEqual(matchAssets([...assets].reverse(), '', ASSET_KINDS).map((a) => a.id), [M1, KEY]);
});

test('syncAssetIds mengikuti aturan server untuk patch prompt saja', () => {
  const picked = 'as_333333333333';
  assert.deepEqual(syncAssetIds([picked], '', `@{${M1}}`), [picked, M1]);
  assert.deepEqual(syncAssetIds([picked, M1, KEY], `@{${M1}} @{${KEY}}`, `@{${KEY}}`), [picked, KEY]);
  assert.equal(unmention(`@{${M1}} lalu @{${M1}}`, M1, 'M1'), 'M1 lalu M1');
});

test('status no-faces dan prompt akhir klien sama dengan server', () => {
  const canvasId = 'cv';
  const mapping = { nodeId: 'n', shortCode: 'chr_1', consistencyStatus: 'projected', primaryImageId: image.id, faceNodes: { [face(1).id]: 'f1' } };
  const asset = { ...assets[0], topview: { [canvasId]: mapping } };
  assert.equal(referenceStatus(asset, canvasId), 'no-faces');
  assert.equal(referenceStatus(asset, canvasId), serverStatus(asset, canvasId));
  mapping.faceNodes[face(2).id] = 'f2';
  assert.equal(referenceStatus(asset, canvasId), 'ready');

  const project = { settings: { stylePrompt: 'Pearl.' }, assets: [asset, assets[1]] };
  const scene = { styleOverride: '' };
  const panel = { prompt: `@{${M1}} jumps, @{${M1}} smiles near @{${KEY}}.`, assetIds: [M1, KEY] };
  const mentions = new Map([[M1, 'chr_1']]);
  assert.equal(finalPrompt(project, scene, panel, mentions).prompt, composePrompt(project, scene, panel, mentions));
  assert.equal(referenceImageCount(project, mentions), 3);
});

test('sentFaces memangkas seperti server: detail wajah aset terakhir dulu, prompt akhir panel sama dengan prompt yang dikirim', () => {
  const character = (id, name, faces) => ({
    id,
    kind: 'character',
    name,
    description: `${name}.`,
    images: [image],
    activeImageId: image.id,
    faceImages: Array.from({ length: faces }, (_, n) => face(n + 1)),
  });
  const A = 'as_a00000000000';
  const B = 'as_b00000000000';
  const C = 'as_c00000000000';
  const project = { settings: { stylePrompt: '' }, assets: [character(A, 'A', 4), character(B, 'B', 1), character(C, 'C', 1)] };
  const mentions = new Map([[A, 'chr_1'], [B, 'chr_2'], [C, 'chr_3']]);
  assert.deepEqual([...sentFaces(project, mentions, 6)], [[A, 3], [B, 0], [C, 0]]);
  assert.deepEqual([...sentFaces(project, mentions, 9)], [[A, 4], [B, 1], [C, 1]]);
  assert.deepEqual([...sentFaces(project, mentions, null)], [[A, 4], [B, 1], [C, 1]]);
  assert.deepEqual([...sentFaces(project, mentions, 2)], [[A, 0], [B, 0], [C, 0]], 'gambar utama tidak pernah dibuang');

  const panel = { prompt: `@{${A}} @{${B}} @{${C}}`, assetIds: [A, B, C] };
  const faces = sentFaces(project, mentions, 6);
  assert.equal(finalPrompt(project, { styleOverride: '' }, panel, mentions, faces).prompt, composePrompt(project, { styleOverride: '' }, panel, mentions, faces));
  assert.match(finalPrompt(project, { styleOverride: '' }, panel, mentions, faces).prompt, /Face close-up references for A: 3 images\./);
});
