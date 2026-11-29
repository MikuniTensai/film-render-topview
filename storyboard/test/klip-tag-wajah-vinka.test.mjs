// Kasus tepi prompt klip video (kontrak-video.md butir 10), diuji independen oleh Vinka 29 Nov 2026. Fungsi murni,
// tanpa Topview. Tes "BUG-KTW-1" dan "BUG-KTW-2" adalah repro bug yang sudah diperbaiki Tia (29 Nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { planClip } from '../server/clip-plan.mjs';

const VINKA = 'as_0000000000a1';
const AFRIS = 'as_0000000000a2';
const TAMAN = 'as_0000000000a3';
const JAS = 'os_0000000000b1';

const caps = (models = VIDEO_MODELS) => normalizeVideoCapabilities({ capabilityVersion: `sha256:${'c'.repeat(64)}`, capabilities: structuredClone(models) });
const withImageMax = (max) =>
  VIDEO_MODELS.map((item) =>
    item.taskType === 'video_edit' ? { ...item, inputRoles: item.inputRoles.map((role) => (role.role === 'reference_image' ? { ...role, max } : role)) } : item,
  );

function character(id, name, code, faces) {
  const faceImages = faces.map((_, index) => ({ id: `fi_${id.slice(-4)}${index}` }));
  return {
    id,
    kind: 'character',
    name,
    description: `${name} short black hair.`,
    images: [{ id: `ai_${id.slice(-4)}`, mime: 'image/png' }],
    activeImageId: `ai_${id.slice(-4)}`,
    faceImages,
    outfits: [],
    mainOutfitId: null,
    topview: {
      canvas_a: {
        nodeId: `node_card_${name.toLowerCase()}`,
        shortCode: code,
        consistencyStatus: 'projected',
        primaryImageId: `ai_${id.slice(-4)}`,
        faceNodes: Object.fromEntries(faceImages.map((face, index) => [face.id, faces[index]])),
        // Ditambah Tia 29 Nov 2026: shortCode node wajah dicatat saat diunggah (kontrak-video.md butir 14), node_face_v1 -> fv1.
        faceCodes: Object.fromEntries(faces.map((node) => [node, node.replace('node_face_', 'f')])),
      },
    },
  };
}

const image = (id, nodeId) => ({ id, file: `${id}.png`, nodeId, canvasId: 'canvas_a' });

function fixture(clipPatch = {}, { settings = {}, extraNodes = [] } = {}) {
  const scene = {
    id: 'sc_1',
    title: 'Chorus',
    styleOverride: '',
    panels: [
      { id: 'pn_1', title: 'Pose Hero', prompt: `@{${VINKA}} raises her fist next to @{${AFRIS}} in @{${TAMAN}}.`, assetIds: [VINKA, AFRIS, TAMAN], images: [image('img_1', 'node_gen_1')] },
      { id: 'pn_2', title: 'Pose Box', prompt: `@{${VINKA}} smiles at the camera.`, assetIds: [VINKA], images: [image('img_2', 'node_gen_2')] },
    ],
    clips: [],
  };
  const project = {
    settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null, ...settings },
    assets: [
      character(VINKA, 'Vinka', 'chr_v', ['node_face_v1', 'node_face_v2']),
      character(AFRIS, 'Afris', 'chr_a', ['node_face_a1']),
      { id: TAMAN, kind: 'environment', name: 'Taman', description: 'A city park.', images: [], activeImageId: null, topview: {} },
    ],
    scenes: [scene],
  };
  const clip = {
    id: 'vc_1',
    title: 'Klip 01',
    mode: 'video_edit',
    purpose: 'produksi',
    model: null,
    prompt: `@{${VINKA}} turns her head quickly.`,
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
    ...extraNodes.map((id) => [id, { nodeId: id, shortCode: id.replace('node_', 'm_'), durationMs: null }]),
  ]);
  return { project, scene, clip, nodes };
}

const plan = (clipPatch, { settings, models, edit, extraNodes } = {}) => {
  const f = fixture(clipPatch, { settings, extraNodes });
  edit?.(f);
  return planClip({ ...f, capabilities: caps(models) });
};
const count = (text, needle) => text.split(needle).length - 1;
const tokenParity = (p) => assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length, p.prompt);
const manualRefs = (n) => Array.from({ length: n }, (_, i) => ({ role: 'reference_image', nodeId: `node_manual${i + 1}`, canvasId: 'canvas_a', title: `Manual ${i + 1}` }));

test('token setelan @{as/os} di prompt panel dirender jadi token kartu setelan, tanpa @{ mentah', () => {
  const p = plan({}, {
    edit: (f) => {
      f.project.assets[0].outfits = [
        { id: JAS, name: 'Jas', description: 'Black suit.', images: [{ id: 'oi_1', mime: 'image/png' }], activeImageId: 'oi_1', topview: { canvas_a: { nodeId: 'node_outfit', shortCode: 'chr_o', consistencyStatus: 'projected', primaryImageId: 'oi_1' } } },
      ];
      f.scene.panels[0].prompt = `@{${VINKA}/${JAS}} raises her fist next to @{${AFRIS}}.`;
      f.clip.prompt = `@{${VINKA}/${JAS}} spins.`;
    },
  });
  assert.deepEqual(p.problems, []);
  assert.doesNotMatch(p.prompt, /@\{/);
  // Sejak 29 Nov 2026 token Karakter menunjuk gambar wajah aset; kartu setelan jadi acuan busana bertoken sendiri.
  assert.match(p.prompt, /<<@fv1>> raises her fist next to <<@fa1>>\./);
  assert.match(p.prompt, /Wardrobe reference <<@chr_o>>: outfit and body of Vinka only/);
  assert.match(p.prompt, /Identity and wardrobe reference Vinka: .*Wardrobe "Jas": Black suit\./);
  assert.match(p.prompt, /\n\nVinka spins\.\n\n/);
  assert.equal(p.inputs.find((input) => input.mention?.shortCode === 'chr_o').source.nodeId, 'node_outfit');
  tokenParity(p);
});

test('Karakter disebut dua kali di prompt panel dan sekali di prompt gerak: satu token saja', () => {
  const p = plan({}, { edit: (f) => (f.scene.panels[0].prompt = `@{${VINKA}} hugs @{${AFRIS}}, then @{${VINKA}} laughs.`) });
  assert.equal(count(p.prompt, '<<@fv1>>'), 1);
  assert.equal(count(p.prompt, '<<@fa1>>'), 1);
  assert.match(p.prompt, /<<@fv1>> hugs <<@fa1>>, then Vinka laughs\./);
  tokenParity(p);
});

test('Karakter panel tanpa sebutan @: token pindah ke kalimat identitas, tetap satu per acuan', () => {
  const p = plan({}, { edit: (f) => (f.scene.panels[0].prompt = 'Two dancers raise fists.') });
  assert.match(p.prompt, /Identity reference <<@fv1>>: /);
  assert.match(p.prompt, /Identity reference <<@fa1>>: /);
  tokenParity(p);
});

test('frame awal dan akhir dari panel yang sama: prompt panel dan deskripsi tidak dobel', () => {
  const p = plan({ mode: 'image_to_video', endFrame: { panelId: 'pn_1', imageId: 'img_1' } });
  assert.equal(count(p.prompt, 'raises her fist next to Afris in Taman.'), 1);
  assert.equal(count(p.prompt, 'Vinka short black hair.'), 1);
  assert.equal(count(p.prompt, 'Face lock'), 1);
});

test('frame akhir dari panel lain yang berbagi Karakter: deskripsi Karakter tetap satu kali', () => {
  const p = plan({ mode: 'image_to_video', endFrame: { panelId: 'pn_2', imageId: 'img_2' } });
  assert.equal(count(p.prompt, 'Vinka short black hair.'), 1);
  assert.match(p.prompt, /Vinka raises her fist next to Afris in Taman\.\n\nVinka smiles at the camera\./);
});

test('video_edit dari panel tanpa Karakter: tanpa acuan wajah, tanpa kunci wajah, tanpa catatan wajah', () => {
  const p = plan({}, { edit: (f) => Object.assign(f.scene.panels[0], { assetIds: [TAMAN], prompt: 'Empty park.' }) });
  assert.deepEqual(p.inputs.map((input) => input.source.nodeId), ['node_gen_1']);
  assert.doesNotMatch(p.prompt, /Face lock/);
  // Satu-satunya catatan: durasi bawaan dari rekomendasi (kontrak-video.md butir 15), tanpa catatan wajah.
  assert.deepEqual(p.notes, ['Klip ini belum memilih durasi; dipakai 4 detik (rekomendasi).']);
});

const TEMPO = 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.';

test('teks ke video dengan sisa startFrame di data: panel tetap tidak ikut', () => {
  const p = plan({ mode: 'text_to_video' });
  assert.deepEqual(p.inputs, []);
  assert.equal(p.prompt, `Vinka turns her head quickly.\n\n${TEMPO}\n\nGAYA`);
});

// Diubah Tia 29 Nov 2026 mengikuti putusan Ay "wajah otomatis didahulukan": kartu wajah mengisi slot lebih dulu.
test('batas role pas penuh oleh kartu wajah: frame dan acuan manual jadi catatan, tanpa token mereka, klip tidak ditahan', () => {
  const p = plan({ references: manualRefs(1) }, { models: withImageMax(2), extraNodes: ['node_manual1'] });
  assert.deepEqual(p.problems, []);
  // Sejak 29 Nov 2026 slot pertama diisi gambar wajah aset, bukan kartu (kontrak-video.md butir 14).
  assert.deepEqual(p.inputs.map((input) => input.source.nodeId), ['node_face_v1', 'node_face_a1']);
  assert.match(p.notes.join(' '), /Gambar acuan "Pose Hero" tidak ikut karena slot Seedance 2\.5 \(paling banyak 2 gambar acuan\) dipakai wajah karakter\./);
  assert.match(p.notes.join(' '), /Gambar acuan "Manual 1" tidak ikut karena slot/);
  assert.match(p.prompt, /of their own character face reference, not the faces drawn in the scene or storyboard frames, in every frame of the video/);
  assert.doesNotMatch(p.prompt, /<<@img_1>>|<<@m_manual1>>/);
  tokenParity(p);
});

test('sakelar kunci wajah mati di video_edit: acuan wajah tetap terlampir, paragraf kunci hilang', () => {
  const p = plan({}, { settings: { faceLock: false } });
  assert.doesNotMatch(p.prompt, /Face lock/);
  assert.equal(p.inputs.filter((input) => input.source.selection === 'primary').length, 2);
});

// --- Repro bug (masih gagal saat ditulis; lihat e2e/.e2e/vinka/LAPORAN.md bagian klip tag wajah) ---

test('BUG-KTW-1: porsi di pesan batas prompt harus menjumlah ke panjang prompt akhir', () => {
  const p = plan({}, { edit: (f) => (f.scene.panels[0].prompt = `@{${VINKA}} ${'x'.repeat(3800)}`) });
  const message = p.problems.find((problem) => problem.startsWith('Prompt akhir'));
  assert.ok(message, p.problems.join());
  const parts = [...message.split('Porsinya: ')[1].matchAll(/ (\d+)(?=,| karakter)/g)].map((match) => Number(match[1]));
  // Tiap porsi sudah "+2 pemisah", sedangkan bagian pertama prompt tidak punya pemisah di depan: jumlah porsi - 2 = panjang.
  assert.equal(parts.reduce((sum, value) => sum + value, 0) - 2, p.prompt.length, message);
});

// Makna BUG-KTW-2 berubah dengan putusan "wajah otomatis didahulukan": acuan manual tidak lagi menahan klip, jadi
// yang diuji sekarang catatan menyebut tepat acuan manual yang tidak ikut, satu per satu, dan sisanya terkirim.
test('BUG-KTW-2: acuan manual yang tidak muat sesudah wajah dan frame disebut satu per satu, klip tidak ditahan', () => {
  const p = plan({ references: manualRefs(3) }, { models: withImageMax(7), extraNodes: ['node_manual1', 'node_manual2', 'node_manual3'] });
  assert.deepEqual(p.problems, []);
  // Urutan diubah Tia 29 Nov 2026 (wajah aset acuan utama, kontrak-video.md 14): acuan wajah di depan, frame dan acuan
  // manual sesudahnya. Isi yang terkirim sama.
  assert.deepEqual(p.inputs.map((input) => input.source.nodeId), [
    'node_face_v1',
    'node_face_a1',
    'node_card_vinka',
    'node_card_afris',
    'node_face_v2',
    'node_gen_1',
    'node_manual1',
  ]);
  const dropped = p.notes.filter((note) => note.startsWith('Gambar acuan "'));
  assert.deepEqual(dropped, [
    'Gambar acuan "Manual 2" tidak ikut karena slot Seedance 2.5 (paling banyak 7 gambar acuan) dipakai wajah karakter.',
    'Gambar acuan "Manual 3" tidak ikut karena slot Seedance 2.5 (paling banyak 7 gambar acuan) dipakai wajah karakter.',
  ]);
  assert.match(p.prompt, /Visual reference <<@m_manual1>>\./);
  assert.doesNotMatch(p.prompt, /<<@m_manual2>>|<<@m_manual3>>/);
  tokenParity(p);
});
