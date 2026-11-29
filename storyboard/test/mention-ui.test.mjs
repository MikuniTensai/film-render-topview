// Sebutan @ di isian Prompt visual (public/js/mention.js) dan salinan aturan server di klien (public/js/aset.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAssets, mentionQuery, shiftMentions, syncAssetIds, toDisplay, toStored, unmention } from '../public/js/mention.js';
import { ASSET_KINDS, finalPrompt, panelMentions, referenceImageCount, referenceMax, referenceNotice, referenceStatus, sentFaces } from '../public/js/aset.js';
import { composePrompt, referenceStatus as serverStatus, shareFaces } from '../server/plan.mjs';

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

test('sentFaces sama dengan shareFaces server: sisa tempat dibagi bergilir dari detail wajah pertama, yang disebut lebih dulu di prompt didahulukan', () => {
  const idOf = (name) => `as_${name.toLowerCase()}00000000000`;
  const character = ([name, faces]) => ({
    id: idOf(name),
    kind: 'character',
    name,
    description: `${name}.`,
    images: [image],
    activeImageId: image.id,
    faceImages: Array.from({ length: faces }, (_, n) => face(n + 1)),
  });
  // `cast`: nama -> jumlah detail wajah, urut assetIds panel. `said`: urutan sebutan @ di prompt.
  const plan = (cast, said, max) => {
    const project = { settings: { stylePrompt: '' }, assets: Object.entries(cast).map(character) };
    const mentions = new Map(project.assets.map((asset, index) => [asset.id, `chr_${index + 1}`]));
    const panel = { prompt: said.map((name) => `@{${idOf(name)}}`).join(' '), assetIds: [...mentions.keys()] };
    const faces = sentFaces(project, mentions, max, panel.prompt);
    const counts = new Map(project.assets.map((asset) => [asset.id, asset.faceImages.length]));
    assert.deepEqual([...faces], [...shareFaces(counts, panel.prompt, max)], `klien sama dengan server, batas ${max}`);
    const { prompt } = finalPrompt(project, { styleOverride: '' }, panel, mentions, faces);
    assert.equal(prompt, composePrompt(project, { styleOverride: '' }, panel, mentions, faces));
    return { sent: [...faces.values()], prompt };
  };

  // Kasus Ay 25 Nov 2026: 5 karakter x (1 + 4 detail wajah) = 25 gambar, batas Seedream 5.5 10.
  const ay = plan({ A: 4, B: 4, C: 4, D: 4, E: 4 }, ['A', 'B', 'C', 'D', 'E'], 10);
  assert.deepEqual(ay.sent, [1, 1, 1, 1, 1]);
  for (const name of 'ABCDE') assert.match(ay.prompt, new RegExp(`Face close-up references for ${name}: 1 image\\.`));
  // 3 gambar utama + 7 detail wajah: putaran ketiga hanya cukup untuk satu, yaitu yang disebut pertama (C), bukan urutan assetIds.
  assert.deepEqual(plan({ A: 4, B: 4, C: 4 }, ['C', 'A', 'B'], 10).sent, [2, 2, 3]);
  // Aset dari "Pilih aset" (tidak disebut) bergilir sesudah yang disebut, urut assetIds.
  assert.deepEqual(plan({ A: 4, B: 4, C: 4 }, ['C'], 8).sent, [2, 1, 2]);
  assert.deepEqual(plan({ A: 4, B: 4, C: 4 }, ['C', 'B'], 8).sent, [1, 2, 2]);
  // Karakter tanpa detail wajah (B) tidak memakai giliran.
  assert.deepEqual(plan({ A: 4, B: 0, C: 4 }, ['A', 'B', 'C'], 6).sent, [2, 0, 1]);
  // Di bawah batas, pas di batas, dan tanpa batas: tidak ada yang dipangkas.
  assert.deepEqual(plan({ A: 4, B: 1, C: 1 }, ['A', 'B', 'C'], 16).sent, [4, 1, 1]);
  assert.deepEqual(plan({ A: 4, B: 1, C: 1 }, ['A', 'B', 'C'], 9).sent, [4, 1, 1]);
  assert.deepEqual(plan({ A: 4, B: 1, C: 1 }, ['A', 'B', 'C'], null).sent, [4, 1, 1]);
  assert.deepEqual(plan({ A: 4, B: 1, C: 1 }, ['A', 'B', 'C'], 2).sent, [0, 0, 0], 'gambar utama tidak pernah dibuang');

  // Semua batas dari 0 sampai muat semua: klien sama dengan server, slot terpakai habis, selisih antar karakter paling banyak 1.
  for (let max = 0; max <= 20; max += 1) {
    const { sent } = plan({ A: 4, B: 4, C: 4, D: 4 }, ['D', 'B'], max);
    assert.equal(sent.reduce((sum, n) => sum + n, 0), Math.min(16, Math.max(0, max - 4)));
    assert.ok(Math.max(...sent) - Math.min(...sent) <= 1, `batas ${max}: ${sent}`);
  }
});

test('peringatan batas acuan: muncul hanya saat acuan melebihi batas model panel, ikut berganti saat model diganti, menolak bila gambar utama saja tidak muat', () => {
  const canvasId = 'cv';
  // Lima karakter siap jadi acuan, `faces` detail wajah masing-masing, semuanya disebut di prompt panel.
  const setup = (faces) => {
    const assets = ['a', 'b', 'c', 'd', 'e'].map((letter, index) => {
      const faceImages = Array.from({ length: faces }, (_, n) => face(n + 1));
      const mapping = {
        nodeId: `n${index}`,
        shortCode: `chr_${index + 1}`,
        consistencyStatus: 'projected',
        primaryImageId: image.id,
        faceNodes: Object.fromEntries(faceImages.map((item) => [item.id, `f${index}${item.id}`])),
      };
      return { id: `as_${letter}00000000000`, kind: 'character', name: letter.toUpperCase(), description: '', images: [image], activeImageId: image.id, faceImages, topview: { [canvasId]: mapping } };
    });
    const project = { settings: { canvasId, stylePrompt: '' }, assets };
    const panel = { prompt: assets.map((asset) => `@{${asset.id}}`).join(' '), assetIds: assets.map((asset) => asset.id) };
    return { project, panel };
  };
  const model = (displayName, max) => ({ displayName, tasks: { image_edit: { roles: [{ role: 'reference_image', max }] } } });
  // Rangkaian yang sama dengan PanelAssets: model panel menentukan batas, lalu peringatan dihitung dari aset acuan.
  const notice = ({ project, panel }, picked) => {
    const mentions = panelMentions(project, panel, picked);
    return referenceNotice(picked.displayName, referenceImageCount(project, mentions), mentions.size, referenceMax(picked));
  };
  const seedream = model('Seedream 5.5', 10);

  // Kasus Ay 25 Nov 2026 sebelum datanya dirapikan: 5 x (1 + 4) = 25 gambar di batas 10.
  const over = notice(setup(4), seedream);
  assert.equal(over.blocked, false);
  assert.equal(over.title, 'Detail wajah dibagi otomatis, batas Seedream 5.5 10 gambar acuan.');
  assert.match(over.lines[0], /^15 detail wajah tidak dikirim\. /);
  assert.equal(over.lines[1], 'Generate tetap jalan, tidak ada yang perlu diubah.');

  // Kasus Ay sesudah dirapikan: 5 x (1 + 1) = 10, pas di batas, tanpa peringatan.
  assert.equal(notice(setup(1), seedream), null);

  // Model panel diganti: peringatan mengikuti batas model itu. Model tanpa acuan gambar tidak memunculkan peringatan.
  assert.equal(notice(setup(2), model('GPT Image 2', 16)), null);
  assert.equal(notice(setup(2), seedream).lines[0].startsWith('5 detail wajah tidak dikirim.'), true);
  assert.equal(notice(setup(4), { displayName: 'Imagen 4', tasks: {} }), null);

  // Gambar utama saja sudah lewat batas: gaya yang sama, ditandai menolak.
  const blocked = notice(setup(4), model('GPT Image 2', 3));
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.title, 'Acuan melebihi batas GPT Image 2: 25 gambar, batasnya 3.');
  assert.match(blocked.lines[0], /^5 gambar utama aset saja sudah tidak muat, jadi Generate ditolak\./);
});

test('undo dan redo mengembalikan sebutan, bukan @Nama mentah (BUG-KSC-5)', async () => {
  const { mentionHistory } = await import('../public/js/mention.js');
  const history = mentionHistory();
  const start = toDisplay(`@{${M1}} turns.`, assets);
  history.remember(start);
  // '@M1' -> '@Mx1': kursor di dalam sebutan.
  const typo = { text: `${start.text.slice(0, 2)}x${start.text.slice(2)}`, mentions: [] };
  assert.deepEqual(history.next(start, typo.text, 'insertText'), [], 'mengetik di dalam sebutan: jadi teks biasa');
  history.remember(typo);
  const undone = history.next(typo, start.text, 'historyUndo');
  assert.equal(toStored(start.text, undone), `@{${M1}} turns.`);
  assert.deepEqual(history.next(start, typo.text, 'historyRedo'), []);
  // Ketikan biasa yang kebetulan sama dengan teks lama tetap memakai aturan geser.
  assert.deepEqual(history.next(typo, start.text, 'deleteContentBackward'), []);
});
