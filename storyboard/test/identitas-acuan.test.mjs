// Laporan Ay 27 Nov 2026 (lembar storyboard Codex pertama): wajah karakter bergeser dan adegan Claude menulis "Andi"
// untuk karakter Siswandi. Fungsi murni saja: daftar acuan bernama Codex di klien (salinan server, kontrak-aset.md
// 10.7) dan instruksi orang bernama di prompt Claude (kontrak-mention-wajah.md bagian 11). Tanpa Claude atau Codex.
import test from 'node:test';
import assert from 'node:assert/strict';
import { codexMentions, finalPrompt } from '../public/js/aset.js';
import { panelPolishPrompt, scenePanelsPrompt } from '../server/claude-content.mjs';

const image = (id) => ({ id, file: `${id}.png`, mime: 'image/png' });
const character = (id, name, outfitId) => ({
  id,
  kind: 'character',
  name,
  description: '',
  images: [image(`ai_${id.slice(3)}`)],
  activeImageId: `ai_${id.slice(3)}`,
  faceImages: [image(`fc_${id.slice(3)}`)],
  outfits: [{ id: outfitId, name: 'Labolatorium', description: 'White lab coat.', images: [image(`oi_${id.slice(3)}`)], activeImageId: `oi_${id.slice(3)}` }],
  mainOutfitId: outfitId,
});
const thing = (id, name) => ({ id, kind: 'custom', name, description: '', images: [image(`ai_${id.slice(3)}`)], activeImageId: `ai_${id.slice(3)}`, outfits: [] });

const VINKA = 'as_7ba76713880c';
const KEY = 'as_c862a59c17a7';
const YUSUF = 'as_6f2000855aa8';
const CADEB = 'as_0179eea8260a';
const SISWANDI = 'as_878f39cf899a';
// Bentuk data Ay (pr_3a92c11e4d89, dibaca saja): 4 aset di panel lembar, Vinka dan Yusuf bersetelan dengan 1 detail wajah.
const project = {
  title: 'Uji',
  brief: null,
  settings: { stylePrompt: '' },
  assets: [
    character(VINKA, 'Vinka', 'os_383bf3dc3c15'),
    character(YUSUF, 'Yusuf', 'os_b666008d914b'),
    character(SISWANDI, 'Siswandi', 'os_f167d2e91365'),
    thing(CADEB, 'ITEM CADEB'),
    thing(KEY, 'Nasabah Key'),
  ],
};
const scene = { title: 'Lab', concept: '', lyrics: '', note: '', styleOverride: '', panels: [] };

test('kasus Ay: tiap lampiran Codex diberi nama dan peran, nama polos di prompt terikat ke gambarnya', () => {
  const panel = {
    id: 'pn_1',
    title: 'Baca',
    prompt: `@{${VINKA}} dan @{${YUSUF}} duduk. @{${VINKA}} memegang hologram @{${KEY}}. Yusuf melirik ke kunci di tangan Vinka.`,
    assetIds: [VINKA, KEY, YUSUF, CADEB],
  };
  const { mentions, faces, key } = codexMentions(project, panel);
  assert.deepEqual(Object.fromEntries(mentions), { [VINKA]: 'image1', [KEY]: 'image3', [YUSUF]: 'image4', [CADEB]: 'image5' });
  // Batas image_gen 5: satu tempat detail wajah, untuk Vinka yang disebut pertama. Yusuf tanpa detail wajah, terbukti
  // juga di rekonstruksi data asli; ini aturan bagi rata yang sudah ada, bukan diubah di sini.
  assert.deepEqual(Object.fromEntries(faces), { [VINKA]: 1, [KEY]: 0, [YUSUF]: 0, [CADEB]: 0 });
  assert.deepEqual(key.split('\n'), [
    'Reference images, in attachment order:',
    '1. <<@image1>> is Vinka: main character reference, wardrobe "Labolatorium".',
    '2. <<@image2>> is a face close-up of Vinka, the same person as <<@image1>>.',
    '3. <<@image3>> is Nasabah Key: main reference image.',
    '4. <<@image4>> is Yusuf: main character reference, wardrobe "Labolatorium".',
    '5. <<@image5>> is ITEM CADEB: main reference image.',
    "Wherever this prompt names a referenced person or object, draw exactly the one in its reference images. A face close-up decides that person's face.",
  ]);
  const { prompt } = finalPrompt(project, scene, panel, mentions, faces, key);
  assert.ok(prompt.startsWith(`${key}\n\n<<@image1>> dan <<@image4>> duduk. Vinka memegang hologram <<@image3>>.`), prompt);
  // Tanpa daftar (panel Topview) prompt sama dengan sebelumnya.
  assert.ok(finalPrompt(project, scene, panel, mentions, faces).prompt.startsWith('<<@image1>> dan <<@image4>> duduk.'));
});

test('panel Codex tanpa aset bergambar: tidak ada daftar acuan', () => {
  const panel = { id: 'pn_2', title: 'Kosong', prompt: 'Lab kosong.', assetIds: [] };
  const { key } = codexMentions(project, panel);
  assert.equal(key, '');
  assert.equal(finalPrompt(project, scene, panel, new Map(), new Map(), key).prompt, 'Lab kosong.');
});

const NAMED_RULE = /Orang bernama hanya karakter dari daftar "Aset yang boleh disebut", ditulis sebagai tokennya\. Jangan mengarang nama orang\./;

test('Tambah adegan dan Sempurnakan panel: orang bernama hanya dari daftar aset, nama panggilan hanya bila scene menyebutnya', () => {
  const withPanel = { ...scene, panels: [{ id: 'pn_1', title: 'Baca', prompt: `@{${VINKA}} membaca.`, assetIds: [VINKA] }] };
  for (const text of [scenePanelsPrompt(project, withPanel, 2), panelPolishPrompt(project, withPanel, withPanel.panels[0])]) {
    assert.match(text, NAMED_RULE);
    assert.match(text, /Nama panggilan yang jelas bagian dari nama karakter di daftar boleh ditulis sebagai token karakter itu hanya bila isian scene atau panel menyebut nama panggilan itu untuk karakter tersebut\./);
    assert.match(text, /Kalau ragu, atau orangnya tidak ada di daftar, tulis peran dan cirinya tanpa nama, misalnya "seorang peneliti laki-laki berjas lab putih"\./);
    assert.match(text, /Aturan ini juga berlaku untuk title\./);
    // Siswandi ada di daftar walau belum dipakai scene, jadi Claude bisa menandainya.
    assert.ok(text.includes(`@{${SISWANDI}} = Siswandi (character, setelan utama Labolatorium)`), 'Karakter proyek ditawarkan sebagai token');
    assert.ok(!/—/.test(text), 'tanpa em dash');
  }
});
