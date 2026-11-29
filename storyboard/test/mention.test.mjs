// Sebutan @aset di prompt panel dan detail wajah Character (skema v6,
// docs/kontrak-mention-wajah.md): fungsi murni di plan.mjs, tanpa server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FACE_LOCK_TEXT,
  composePrompt,
  faceNodeIds,
  mentionToken,
  parseMentions,
  referenceInputs,
  referenceStatus,
  renderMentions,
} from '../server/plan.mjs';

const M1 = 'as_111111111111';
const M2 = 'as_222222222222';
const STYLE = 'as_333333333333';
const image = { id: 'ai_aaaaaaaaaaaa', file: 'ai_aaaaaaaaaaaa.png', mime: 'image/png' };
const face = (n) => ({ id: `ai_f0000000000${n}`, file: `ai_f0000000000${n}.png`, mime: 'image/png' });
const mapping = (extra = {}) => ({ nodeId: 'node_asset_1', shortCode: 'chr_1', consistencyStatus: 'projected', primaryImageId: image.id, ...extra });

const project = {
  settings: { stylePrompt: 'Pearl white soundstage.' },
  assets: [
    { id: M1, kind: 'character', name: 'Rina', description: 'Woman in chrome jacket.', images: [image], activeImageId: image.id, faceImages: [face(1), face(2)] },
    { id: M2, kind: 'character', name: 'Budi', description: '', images: [], activeImageId: null, faceImages: [] },
    { id: STYLE, kind: 'style', name: 'Krom', description: 'Chrome accents.', images: [], activeImageId: null, faceImages: [] },
  ],
};
const scene = { styleOverride: '' };

test('parser: id aset urut kemunculan pertama, tanpa duplikat; teks lain dan format salah diabaikan', () => {
  const text = `${mentionToken(M2)} menari bersama ${mentionToken(M1)}, lalu ${mentionToken(M2)} lagi. @Rina @{as_123} @{as_ZZZZZZZZZZZZ}`;
  assert.deepEqual(parseMentions(text), [M2, M1]);
  assert.deepEqual(parseMentions(''), []);
  assert.deepEqual(parseMentions(null), []);
  assert.equal(mentionToken(M1), '@{as_111111111111}');
});

test('komposisi: aset acuan jadi <<@shortCode>> sekali saja, sisanya nama; aset belum terpasang dan Style jadi nama', () => {
  const text = `${mentionToken(M1)} hugs ${mentionToken(M2)}. ${mentionToken(M1)} smiles in ${mentionToken(STYLE)} light.`;
  const mentions = new Map([[M1, 'chr_1']]);
  assert.equal(renderMentions(project, text, mentions), '<<@chr_1>> hugs Budi. Rina smiles in Krom light.');
  // Tanpa acuan (belum terpasang atau "kirim tanpa acuan"): semua sebutan jadi nama.
  assert.equal(renderMentions(project, text, null), 'Rina hugs Budi. Rina smiles in Krom light.');
  // Aset yang sudah dihapus tidak meninggalkan token mentah.
  assert.equal(renderMentions(project, `A ${mentionToken('as_999999999999')}B`, mentions), 'A B');
});

test('komposisi prompt akhir: satu token per acuan, kalimat peran memakai nama bila token sudah di prompt, jumlah detail wajah disebut', () => {
  const panel = { prompt: `${mentionToken(M1)} dances.`, assetIds: [M1, STYLE] };
  const prompt = composePrompt(project, scene, panel, new Map([[M1, 'chr_1']]));
  assert.equal(
    prompt,
    `<<@chr_1>> dances.\n\nIdentity reference Rina: Woman in chrome jacket. Face close-up references for Rina: 2 images.\n\nPearl white soundstage.\n\nChrome accents.\n\n${FACE_LOCK_TEXT}`,
  );
  assert.equal(prompt.match(/<<@chr_1>>/g).length, 1);

  // Aset dipilih tanpa sebutan: token tetap di kalimat peran (perilaku sebelum v6).
  const plain = composePrompt(project, scene, { prompt: 'Dances.', assetIds: [M1] }, new Map([[M1, 'chr_1']]));
  assert.match(plain, /^Dances\.\n\nIdentity reference <<@chr_1>>: Woman in chrome jacket\. Face close-up references for Rina: 2 images\./);
});

test('status acuan: detail wajah yang belum dikirim ke canvas menahan generate (no-faces)', () => {
  const asset = project.assets[0];
  assert.equal(referenceStatus({ ...asset, topview: { c1: mapping() } }, 'c1'), 'no-faces');
  assert.equal(referenceStatus({ ...asset, topview: { c1: mapping({ faceNodes: { [face(1).id]: 'node_media_9' } }) } }, 'c1'), 'no-faces');
  const full = mapping({ faceNodes: { [face(1).id]: 'node_media_9', [face(2).id]: 'node_media_8' } });
  assert.equal(referenceStatus({ ...asset, topview: { c1: full } }, 'c1'), 'ready');
  // Urutan node mengikuti urutan faceImages, bukan urutan pemetaan.
  assert.deepEqual(faceNodeIds(asset, full), ['node_media_9', 'node_media_8']);
  assert.deepEqual(faceNodeIds({ ...asset, faceImages: [face(2), face(1)] }, full), ['node_media_8', 'node_media_9']);
  // Detail wajah hanya untuk Character; kategori lain mengabaikannya.
  assert.equal(referenceStatus({ ...asset, kind: 'prop', topview: { c1: mapping() } }, 'c1'), 'ready');
});

test('input acuan: kartu aset dengan mention lalu detail wajah tanpa mention; jumlah = kartu + detail wajah', () => {
  const inputs = referenceInputs([
    { assetId: M1, kind: 'character', nodeId: 'node_asset_1', shortCode: 'chr_1', faceNodeIds: ['node_media_9', 'node_media_8'] },
    { assetId: 'as_444444444444', kind: 'prop', nodeId: 'node_asset_2', shortCode: 'obj_2', faceNodeIds: [] },
  ]);
  assert.deepEqual(inputs, [
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_asset_1', selection: 'primary' }, mention: { shortCode: 'chr_1' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_media_9' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_media_8' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_asset_2' }, mention: { shortCode: 'obj_2' } },
  ]);
});
