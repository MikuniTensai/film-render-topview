// BS8: logika busana di klien (public/js/aset.js, public/js/mention.js) disamakan dengan server (server/plan.mjs).
// Fungsi murni, tanpa server, Topview, Codex, atau Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODEX_REFERENCE_MAX,
  codexMentions,
  finalPrompt,
  modestyConflicts,
  outfitGenerateButton,
  outfitRefState,
  outfitStatus,
  panelMentions,
  panelOutfits,
  referenceImageCount,
  referenceNotice,
  sentFaces,
  wardrobeRules,
} from '../public/js/aset.js';
import { ASSET_KINDS } from '../public/js/aset.js';
import { mentionAt, mentionOptions, outfitConflicts, toDisplay } from '../public/js/mention.js';
import { composePrompt, outfitStatus as serverOutfitStatus, panelOutfits as serverPanelOutfits, shareFaces, validatePrompt } from '../server/plan.mjs';

const CANVAS = 'cv';
const img = (id, mime = 'image/png') => ({ id, file: `${id}.png`, mime });
const projected = (shortCode, primaryImageId, faceNodes = {}) => ({ nodeId: `n_${shortCode}`, shortCode, consistencyStatus: 'projected', primaryImageId, faceNodes });

/** Karakter dengan `faces` detail wajah, terpasang di canvas, dan setelan `outfits` ([nama, bergambar?, terpasang?]). */
function character(letter, { faces = 1, outfits = [], main = 0 } = {}) {
  const id = `as_${letter.repeat(12)}`;
  const faceImages = Array.from({ length: faces }, (_, n) => img(`ai_f${letter}${String(n).padStart(10, '0')}`));
  const list = outfits.map(([name, drawn = true, mounted = true], index) => {
    const image = img(`ai_o${letter}${String(index).padStart(10, '0')}`);
    return {
      id: `os_${letter}${String(index).padStart(11, '0')}`,
      name,
      description: `${name} coat.`,
      images: drawn ? [image] : [],
      activeImageId: drawn ? image.id : null,
      topview: drawn && mounted ? { [CANVAS]: projected(`chr_o${letter}${index}`, image.id) } : {},
    };
  });
  const primary = img(`ai_p${letter.repeat(11)}`);
  return {
    id,
    kind: 'character',
    name: letter.toUpperCase(),
    description: `${letter.toUpperCase()} woman.`,
    images: [primary],
    activeImageId: primary.id,
    faceImages,
    topview: { [CANVAS]: projected(`chr_${letter}`, primary.id, Object.fromEntries(faceImages.map((face) => [face.id, `fn_${face.id}`]))) },
    outfits: list,
    mainOutfitId: list.length && list[main]?.activeImageId ? list[main].id : null,
  };
}

const location = { id: 'as_111111111111', kind: 'environment', name: 'Koridor', description: 'White corridor.', images: [img('ai_loc000000000')], activeImageId: 'ai_loc000000000', faceImages: [], topview: { [CANVAS]: projected('env_1', 'ai_loc000000000') } };
const style = { id: 'as_222222222222', kind: 'style', name: 'jesika', description: 'Glam rock wardrobe.', images: [], activeImageId: null, faceImages: [] };
const project = (assets) => ({ settings: { stylePrompt: 'Semua member berkerudung.', canvasId: CANVAS }, assets });
const seedream = { displayName: 'Seedream 5.5', tasks: { image_edit: { roles: [{ role: 'reference_image', max: 10 }] } } };
const token = (asset, outfit) => (outfit ? `@{${asset.id}/${outfit.id}}` : `@{${asset.id}}`);

test('setelan yang dipakai, status kartu setelan, dan prompt akhir Topview sama dengan server', () => {
  const a = character('a', { outfits: [['Glam hitam'], ['Jas biru tua']] });
  const b = character('b', { outfits: [['Glam hitam', true, false]] });
  const c = character('c');
  const p = project([a, b, c, location, style]);
  const panel = { prompt: `${token(a, a.outfits[1])} dan ${token(b)} di ${token(location)}, lalu ${token(c)}.`, assetIds: [a.id, b.id, location.id, c.id, style.id] };
  assert.deepEqual([...panelOutfits(p, panel)].map(([id, w]) => [id, w.outfit.id, w.source]), [...serverPanelOutfits(p, panel)].map(([id, w]) => [id, w.outfit.id, w.source]));
  assert.deepEqual([...panelOutfits(p, panel)].map(([, w]) => [w.outfit.name, w.source]), [['Jas biru tua', 'token'], ['Glam hitam', 'main']]);

  // Kartu setelan B belum terpasang: B tidak jadi acuan, A memakai kartu setelan Jas, C memakai kartu asetnya.
  const mentions = panelMentions(p, panel, seedream);
  assert.deepEqual([...mentions], [[a.id, 'chr_oa1'], [location.id, 'env_1'], [c.id, 'chr_c']]);
  for (const outfit of [...a.outfits, ...b.outfits]) {
    const owner = outfit.id.startsWith('os_a') ? a : b;
    assert.equal(outfitStatus(owner, outfit, CANVAS), serverOutfitStatus(owner, outfit, CANVAS));
  }
  assert.equal(outfitStatus(b, b.outfits[0], CANVAS), 'outfit-not-mounted');

  const faces = sentFaces(p, mentions, 10, panel.prompt);
  const server = composePrompt(p, { styleOverride: '' }, panel, mentions, faces, serverPanelOutfits(p, panel));
  const client = finalPrompt(p, { styleOverride: '' }, panel, mentions, faces);
  assert.equal(client.prompt, server);
  assert.match(client.prompt, /Identity and wardrobe reference A: A woman\. Wardrobe "Jas biru tua": Jas biru tua coat\. Face close-up references for A: 1 image\./);
  assert.match(client.prompt, /B woman\. Wardrobe "Glam hitam": Glam hitam coat\./, 'setelan yang tidak jadi acuan tetap terbawa lewat teks');
  assert.ok(client.outfitChars > 0);
  // Pesan batas 4000 karakter menyebut sumbangan setelan sama dengan server.
  const long = { ...panel, prompt: `${panel.prompt} ${'x'.repeat(3900)}` };
  const longClient = finalPrompt(p, { styleOverride: '' }, long, mentions, faces);
  assert.match(validatePrompt(long, longClient.prompt, longClient.assetChars, longClient.outfitChars), new RegExp(`deskripsi setelan ${longClient.outfitChars}\\.`));
});

test('lampiran Codex: setelan menggantikan gambar utama, detail wajah dibagi seperti server, token image<n> urut lampiran (tabel 5.2)', () => {
  const members = ['a', 'b', 'c', 'd', 'e'].map((letter) => character(letter, { outfits: [['Glam hitam']] }));
  const plan = (assets, said) => {
    const p = project(assets);
    const panel = { prompt: said.map((asset) => token(asset)).join(' '), assetIds: assets.map((asset) => asset.id) };
    const result = codexMentions(p, panel);
    const counts = new Map([...result.mentions.keys()].map((id) => [id, assets.find((item) => item.id === id).faceImages.length]));
    assert.deepEqual([...result.faces], [...shareFaces(counts, panel.prompt, CODEX_REFERENCE_MAX)]);
    return { ...result, p, panel };
  };
  // 5 member bersetelan: 5 gambar setelan, detail wajah tidak ikut.
  let r = plan(members, members);
  assert.deepEqual([...r.mentions.values()], ['image1', 'image2', 'image3', 'image4', 'image5']);
  assert.deepEqual([...r.faces.values()], [0, 0, 0, 0, 0]);
  assert.equal(referenceNotice('Codex', referenceImageCount(r.p, r.mentions), r.mentions.size, CODEX_REFERENCE_MAX, 5).lines[0].startsWith('5 detail wajah tidak dikirim. Tiap karakter tetap mengirim gambar setelannya'), true);
  // 3 member: 2 detail wajah ikut untuk yang disebut pertama; token melompati lampiran detail wajah.
  r = plan(members.slice(0, 3), [members[2], members[0], members[1]]);
  assert.deepEqual([...r.faces.values()], [1, 0, 1]);
  assert.deepEqual([...r.mentions.values()], ['image1', 'image3', 'image4']);
  // 5 member + Lokasi bergambar: 6 gambar utama/setelan, ditahan.
  r = plan([...members, location], members);
  const notice = referenceNotice('Codex', referenceImageCount(r.p, r.mentions), r.mentions.size, CODEX_REFERENCE_MAX, 5);
  assert.equal(notice.blocked, true);
  assert.match(notice.lines[0], /^6 gambar setelan dan gambar utama saja sudah tidak muat/);
  // Setelan yang disebut tanpa gambar menahan Codex; Gaya tidak pernah jadi lampiran.
  const bare = character('f', { outfits: [['Glam hitam'], ['Panggung perak', false]] });
  const p = project([bare, style]);
  const blocked = codexMentions(p, { prompt: `${token(bare, bare.outfits[1])}`, assetIds: [bare.id, style.id] });
  assert.deepEqual(blocked.blocked, [bare.id]);
  assert.equal(blocked.mentions.size, 0);
  // Tanpa setelan: pesan batas v7 tidak berubah.
  assert.match(referenceNotice('Codex', 7, 6, 5).lines[0], /^6 gambar utama aset saja sudah tidak muat/);
});

test('menu @ dua tingkat: baris karakter, sub-baris bila lebih dari satu setelan, saring nama setelan, setelan tanpa gambar nonaktif, menu ganti', () => {
  const a = character('a', { outfits: [['Glam hitam'], ['Jas biru tua'], ['Panggung perak', false]] });
  const b = character('b', { outfits: [['Glam hitam']] });
  const c = character('c');
  const assets = [a, b, c, location, style];
  const keys = (rows) => rows.map((row) => `${row.asset.name}${row.outfit ? ` · ${row.outfit.name}` : ''}${row.disabled ? ' (nonaktif)' : ''}`);
  assert.deepEqual(keys(mentionOptions(assets, '', ASSET_KINDS)), ['A', 'A · Glam hitam', 'A · Jas biru tua', 'A · Panggung perak (nonaktif)', 'B', 'C', 'Koridor', 'jesika']);
  assert.deepEqual(keys(mentionOptions(assets, 'glam', ASSET_KINDS)), ['A · Glam hitam', 'B · Glam hitam']);
  assert.deepEqual(keys(mentionOptions(assets, 'a jas', ASSET_KINDS)), ['A · Jas biru tua']);
  assert.deepEqual(keys(mentionOptions(assets, 'a · jas', ASSET_KINDS)), ['A · Jas biru tua']);
  assert.deepEqual(keys(mentionOptions(assets, 'kor', ASSET_KINDS)), ['Koridor']);
  assert.deepEqual(keys(mentionOptions(assets, '', ASSET_KINDS, b)), ['B', 'B · Glam hitam'], 'menu ganti memuat setelan tunggal juga');

  const { text, mentions } = toDisplay(`Lihat ${token(a, a.outfits[1])} dan ${token(location)}.`, assets);
  assert.equal(text, 'Lihat @A · Jas biru tua dan @Koridor.');
  assert.equal(mentionAt(mentions, 8, assets).outfitId, a.outfits[1].id);
  assert.equal(mentionAt(mentions, 6, assets), null, 'di depan sebutan bukan di dalam');
  assert.equal(mentionAt(mentions, 30, assets), null, 'Lokasi tidak punya setelan');
});

test('dua setelan untuk satu karakter: utama dan setelan utama yang sama boleh, setelan berbeda galat; dua token setelan berbeda ditahan', () => {
  const a = character('a', { outfits: [['Glam hitam'], ['Jas biru tua']] });
  const [glam, jas] = a.outfits;
  const assets = [a];
  assert.deepEqual(outfitConflicts(`${token(a)} ${token(a, glam)}`, assets), { ids: [], hard: false });
  assert.deepEqual(outfitConflicts(`${token(a)} ${token(a)}`, assets), { ids: [], hard: false });
  assert.deepEqual(outfitConflicts(`${token(a)} ${token(a, jas)}`, assets), { ids: [a.id], hard: false });
  assert.deepEqual(outfitConflicts(`${token(a, glam)} ${token(a, jas)}`, assets), { ids: [a.id], hard: true });
});

test('status kartu setelan untuk bagian Busana: belum gambar, belum terpasang, ganti versi minta pasang lagi, siap', () => {
  const a = character('a', { outfits: [['Glam hitam'], ['Panggung perak', false], ['Jas', true, false]] });
  const ctx = { connected: true, canvasId: CANVAS };
  assert.match(outfitRefState(a, a.outfits[1], ctx).short, /^Belum ada gambar.*Tekan Generate gambar setelan/);
  assert.equal(outfitRefState(a, a.outfits[2], ctx).action, 'mount');
  assert.equal(outfitRefState(a, a.outfits[0], ctx).tone, 'ready');
  const next = img('ai_onew00000000');
  const switched = { ...a.outfits[0], images: [...a.outfits[0].images, next], activeImageId: next.id };
  assert.equal(outfitRefState(a, switched, ctx).action, 'mount', 'versi baru tidak dipasang otomatis');
  assert.equal(outfitStatus(a, switched, CANVAS), 'outfit-no-primary');
  assert.match(outfitRefState(a, a.outfits[0], { connected: false, canvasId: null }).short, /Codex tetap bisa/);
});

test('tombol generate setelan: tanpa gambar tombol utama, sudah bergambar versi baru, job antre atau berjalan nonaktif', () => {
  const a = character('a', { outfits: [['Glam hitam', false], ['Jas biru tua']] });
  const [empty, drawn] = a.outfits;
  assert.deepEqual(outfitGenerateButton(empty), { label: 'Generate gambar setelan', primary: true, disabled: false });
  assert.deepEqual(outfitGenerateButton(drawn), { label: 'Generate versi baru', primary: false, disabled: false });
  for (const status of ['queued', 'running']) {
    assert.equal(outfitGenerateButton({ ...empty, job: { status } }).disabled, true, `tanpa gambar, ${status}`);
    assert.equal(outfitGenerateButton({ ...drawn, job: { status } }).disabled, true, `bergambar, ${status}`);
  }
  assert.equal(outfitGenerateButton({ ...empty, job: { status: 'failed' } }).disabled, false, 'job gagal boleh dicoba lagi');
});

test('aturan busana dikutip dari gaya proyek; kata bertentangan hanya diperiksa bila gaya memuat aturan tertutup', () => {
  const gaya = 'Koridor putih mutiara. Semua member berkerudung. Busana tertutup, lengan panjang. Cahaya lembut!';
  assert.equal(wardrobeRules(gaya), 'Semua member berkerudung. Busana tertutup, lengan panjang.');
  assert.equal(wardrobeRules('Cahaya lembut.'), 'Cahaya lembut.');
  assert.deepEqual(modestyConflicts('Make it sleeveless with a mini skirt.', gaya), ['sleeveless', 'mini skirt']);
  assert.deepEqual(modestyConflicts('tanpa kerudung', gaya), ['tanpa kerudung']);
  assert.deepEqual(modestyConflicts('Long black coat.', gaya), []);
  assert.deepEqual(modestyConflicts('sleeveless', 'Cinematic neon.'), [], 'proyek tanpa aturan tertutup tidak diperingatkan');
});
