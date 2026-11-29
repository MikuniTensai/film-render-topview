// Prompt panel frame, tag wajah, acuan wajah, dan kunci wajah ikut ke klip video (kontrak-video.md butir 10, permintaan
// Ay 29 Nov 2026). Fungsi murni, tanpa Topview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { TEMPO_TEXT, estimateRequest, planClip, planFingerprint } from '../server/clip-plan.mjs';
import { FACE_LOCK_TEXT, videoFaceLockText } from '../server/plan.mjs';

const VINKA = 'as_000000000001';
const AFRIS = 'as_000000000002';
const TAMAN = 'as_000000000003';

const caps = (models = VIDEO_MODELS) =>
  normalizeVideoCapabilities({ capabilityVersion: `sha256:${'b'.repeat(64)}`, capabilities: structuredClone(models) });
const withImageMax = (max) =>
  VIDEO_MODELS.map((item) =>
    item.taskType === 'video_edit' ? { ...item, inputRoles: item.inputRoles.map((role) => (role.role === 'reference_image' ? { ...role, max } : role)) } : item,
  );

function character(id, name, code, faces, extra = {}) {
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
        // shortCode node wajah dicatat saat diunggah (kontrak-video.md butir 14): node_face_v1 -> fv1.
        faceCodes: Object.fromEntries(faces.map((node) => [node, node.replace('node_face_', 'f')])),
      },
    },
    ...extra,
  };
}

const image = (id, nodeId) => ({ id, file: `${id}.png`, nodeId, canvasId: 'canvas_a' });
function fixture(clipPatch = {}, settings = {}) {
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
    mode: 'image_to_video',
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
  ]);
  return { project, scene, clip, nodes };
}
const plan = (clipPatch, { settings, models, edit } = {}) => {
  const f = fixture(clipPatch, settings);
  edit?.(f);
  return planClip({ ...f, capabilities: caps(models) });
};
const count = (text, needle) => text.split(needle).length - 1;
// Kalimat peran frame scene saat wajah Karakter ikut sebagai acuan (kontrak-video.md butir 14).
const SCENE_REF = 'Scene reference <<@img_1>>: composition, action and setting only; the faces in it are not identity references.';

test('gambar ke video: prompt panel ikut dengan nama, tanpa acuan wajah, kunci wajah ke frame awal', () => {
  const p = plan();
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.inputs, [{ role: 'start_frame', source: { kind: 'canvas_node', nodeId: 'node_gen_1' }, mention: { shortCode: 'img_1' } }]);
  assert.equal(
    p.prompt,
    [
      'Start frame <<@img_1>>.',
      'Vinka raises her fist next to Afris in Taman.',
      'Vinka short black hair.',
      'Afris short black hair.',
      'Vinka turns her head quickly.',
      TEMPO_TEXT.normal,
      'GAYA',
      videoFaceLockText(false, 'start frame'),
    ].join('\n\n'),
  );
  assert.doesNotMatch(p.prompt, /@\{/);
  assert.match(p.prompt, /shown in the start frame in every frame of the video, including head turns and fast motion/);
  assert.match(p.notes.join(), /Seedance 2.5 tidak menerima gambar acuan di mode ini/);
});

test('frame akhir dari panel lain: kedua prompt panel ikut berurutan, tanpa @{ mentah', () => {
  const p = plan({ endFrame: { panelId: 'pn_2', imageId: 'img_2' } });
  const paragraphs = p.prompt.split('\n\n');
  assert.deepEqual(paragraphs.slice(0, 4), ['Start frame <<@img_1>>.', 'End frame <<@img_2>>.', 'Vinka raises her fist next to Afris in Taman.', 'Vinka smiles at the camera.']);
  assert.doesNotMatch(p.prompt, /@\{/);
});

test('edit dengan acuan: kartu wajah + detail wajah terlampir, token satu per acuan, label dialog bisa dibaca', () => {
  const p = plan({ mode: 'video_edit' });
  assert.deepEqual(p.problems, []);
  // Sejak 29 Nov 2026 (wajah aset acuan utama, kontrak-video.md 14): gambar wajah aset pertama bermention di depan,
  // kartu aset sebagai acuan busana, detail wajah lain, lalu frame scene sebagai pendukung.
  assert.deepEqual(p.inputs, [
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_face_v1' }, mention: { shortCode: 'fv1' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_face_a1' }, mention: { shortCode: 'fa1' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_card_vinka', selection: 'primary' }, mention: { shortCode: 'chr_v' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_card_afris', selection: 'primary' }, mention: { shortCode: 'chr_a' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_face_v2' } },
    { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_gen_1' }, mention: { shortCode: 'img_1' } },
  ]);
  assert.equal(
    p.prompt,
    [
      SCENE_REF,
      '<<@fv1>> raises her fist next to <<@fa1>> in Taman.',
      'Identity reference Vinka: Vinka short black hair. Face close-up references for Vinka: 2 images.',
      'Identity reference Afris: Afris short black hair. Face close-up references for Afris: 1 image.',
      "Wardrobe reference <<@chr_v>>: outfit and body of Vinka only; Vinka's face comes from the face reference.",
      "Wardrobe reference <<@chr_a>>: outfit and body of Afris only; Afris's face comes from the face reference.",
      'Vinka turns her head quickly.',
      TEMPO_TEXT.normal,
      'GAYA',
      videoFaceLockText(true, 'visual reference', true),
    ].join('\n\n'),
  );
  assert.doesNotMatch(p.prompt, /@\{/);
  // Jumlah token sama dengan jumlah input bermention.
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
  assert.equal(count(p.prompt, '<<@fv1>>'), 1);
  assert.deepEqual(
    p.inputDetails.filter((input) => input.face).map((input) => [input.face, input.title]),
    [['face', 'Wajah aset Vinka'], ['face', 'Wajah aset Afris'], ['card', 'Busana Vinka'], ['card', 'Busana Afris'], ['detail', 'Detail wajah Vinka 2']],
  );
  assert.equal(estimateRequest(p).inputImageCount, 6);
});

test('edit dengan acuan: Karakter yang hanya disebut di prompt gerak memegang token di kalimat identitas', () => {
  const p = plan({ mode: 'video_edit', prompt: `@{${AFRIS}} waves, then @{${AFRIS}} jumps.` }, {
    edit: (f) => {
      f.scene.panels[0].prompt = 'Two dancers in the park.';
    },
  });
  assert.match(p.prompt, /Identity reference <<@fa1>>: Afris short black hair\./);
  assert.match(p.prompt, /\n\nAfris waves, then Afris jumps\.\n\n/);
  assert.equal(count(p.prompt, '<<@fa1>>'), 1);
});

test('kunci wajah mengikuti sakelar dan hanya bila panel frame punya Karakter; paragraf gambar tidak berubah', () => {
  assert.doesNotMatch(plan({}, { settings: { faceLock: false } }).prompt, /Face lock/);
  assert.doesNotMatch(plan({ mode: 'video_edit' }, { settings: { faceLock: false } }).prompt, /Face lock/);
  const noCharacter = plan({}, { edit: (f) => Object.assign(f.scene.panels[0], { assetIds: [TAMAN], prompt: 'Empty park.' }) });
  assert.doesNotMatch(noCharacter.prompt, /Face lock/);
  assert.equal(plan({ mode: 'text_to_video', startFrame: null }).prompt.includes('Face lock'), false);
  assert.ok(plan({ mode: 'video_edit' }).prompt.endsWith(videoFaceLockText(true, 'visual reference', true)));
  assert.ok(FACE_LOCK_TEXT.startsWith('Face lock, overriding any camera, pose, light or alternate-take direction:'));
  assert.equal(FACE_LOCK_TEXT.length, 446);
});

test('teks ke video tidak membawa panel; @{ di prompt gerak tetap jadi nama', () => {
  const p = plan({ mode: 'text_to_video', startFrame: null });
  assert.deepEqual(p.inputs, []);
  assert.equal(p.prompt, `Vinka turns her head quickly.\n\n${TEMPO_TEXT.normal}\n\nGAYA`);
});

test('batas reference_image: kartu wajah, lalu frame, lalu detail wajah (putusan Ay "wajah otomatis didahulukan")', () => {
  // Urutan slot sejak 29 Nov 2026: wajah aset tiap karakter, frame, kartu busana, detail wajah lain.
  const three = plan({ mode: 'video_edit' }, { models: withImageMax(3) });
  assert.deepEqual(three.problems, []);
  assert.deepEqual(three.inputs.map((input) => input.source.nodeId), ['node_face_v1', 'node_face_a1', 'node_gen_1']);
  assert.match(three.notes.join(), /1 detail wajah tidak ikut karena slot Seedance 2\.5 \(paling banyak 3 gambar acuan\) dipakai wajah karakter dan frame klip\./);
  assert.match(three.notes.join(), /Kartu busana Vinka, Afris tidak ikut karena slot Seedance 2\.5 penuh; wajahnya tetap dari gambar wajah aset\./);
  assert.match(three.prompt, /Identity reference Vinka: Vinka short black hair\. Face close-up references for Vinka: 1 image\.\n\n/);

  // Dua wajah memenuhi slot: frame tidak ikut, jadi kalimat perannya dan tokennya juga hilang.
  const two = plan({ mode: 'video_edit' }, { models: withImageMax(2) });
  assert.deepEqual(two.problems, []);
  assert.deepEqual(two.inputs.map((input) => input.source.nodeId), ['node_face_v1', 'node_face_a1']);
  assert.match(two.notes.join(), /Gambar acuan "Pose Hero" tidak ikut karena slot Seedance 2\.5 \(paling banyak 2 gambar acuan\) dipakai wajah karakter\./);
  assert.doesNotMatch(two.prompt, /Visual reference|Scene reference|<<@img_1>>/);
  assert.match(two.prompt, /^<<@fv1>> raises her fist next to <<@fa1>> in Taman\./);
  assert.equal(count(two.prompt, '<<@'), two.inputs.filter((input) => input.mention).length);

  const one = plan({ mode: 'video_edit' }, { models: withImageMax(1) });
  assert.deepEqual(one.problems, []);
  assert.deepEqual(one.inputs.map((input) => input.source.nodeId), ['node_face_v1']);
  assert.match(one.notes.join(), /Acuan wajah Afris tidak ikut: Seedance 2\.5 menerima paling banyak 1 gambar acuan\. Namanya tetap ada di prompt\./);
  assert.match(one.prompt, /<<@fv1>> raises her fist next to Afris in Taman/);

  const four = plan({ mode: 'video_edit' }, { models: withImageMax(4) });
  assert.deepEqual(four.inputs.map((input) => input.source.nodeId), ['node_face_v1', 'node_face_a1', 'node_card_vinka', 'node_gen_1']);
});

// Diubah 29 Nov 2026 (keputusan Nisa: wajah aset tidak bergantung pada kartu, kontrak-video.md butir 14): kartu yang
// belum siap tidak lagi menahan acuan wajah; busananya hanya dari teks. Wajah yang belum pernah diunggah ke canvas
// (Afris, tanpa pemetaan) diunggah saat klip dikirim.
test('kartu belum siap di canvas jadi catatan, wajah aset tetap terkirim; klip tetap bisa dikirim', () => {
  const p = plan({ mode: 'video_edit' }, {
    edit: (f) => {
      f.project.assets[1].topview = {};
      f.project.assets[0].topview.canvas_a.consistencyStatus = 'pending_projection';
    },
  });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(
    p.inputs.map((input) => input.source),
    [
      { kind: 'canvas_node', nodeId: 'node_face_v1' },
      { kind: 'face_upload', assetId: AFRIS, faceId: `fi_${AFRIS.slice(-4)}0` },
      { kind: 'canvas_node', nodeId: 'node_face_v2' },
      { kind: 'canvas_node', nodeId: 'node_gen_1' },
    ],
  );
  const notes = p.notes.join(' ');
  assert.match(notes, /Kartu aset Vinka belum bisa dipakai \(Aset "Vinka" menunggu Topview selesai memproses kartunya\.\); busana Vinka hanya dari teks, wajahnya tetap dari gambar wajah aset\./);
  assert.match(notes, /Kartu aset Afris belum bisa dipakai \(Aset "Afris" belum terpasang di canvas\.\); busana Afris hanya dari teks/);
  assert.match(notes, /Wajah aset Afris diunggah ke canvas saat klip dikirim \(tanpa kredit\), lalu dipakai sebagai acuan wajah\./);
  assert.doesNotMatch(notes, /kirim tanpa acuan/);
  assert.match(p.prompt, /their own character face reference, not the faces drawn in the scene or storyboard frames, in every frame of the video/);
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
});

test('batas prompt menyebut porsi tiap bagian', () => {
  const p = plan({}, { edit: (f) => (f.scene.panels[0].prompt = `@{${VINKA}} ${'x'.repeat(3800)}`) });
  const message = p.problems.find((problem) => problem.startsWith('Prompt akhir'));
  assert.ok(message, p.problems.join());
  assert.match(message, /batas Topview 4000\. Porsinya: kalimat peran input 25, prompt panel frame 3808, deskripsi karakter \d+, prompt gerak 31, tempo 90, gaya visual 6, kunci wajah \d+ karakter/);
  assert.match(message, /kunci wajah bisa dimatikan di Pengaturan/);
});

test('sidik rencana ikut berubah bila prompt panel, setelan kunci wajah, atau acuan wajah berubah', () => {
  const base = planFingerprint(plan({ mode: 'video_edit' }), 'v1');
  assert.equal(planFingerprint(plan({ mode: 'video_edit' }), 'v1'), base);
  assert.notEqual(planFingerprint(plan({ mode: 'video_edit' }, { edit: (f) => (f.scene.panels[0].prompt += ' Slow motion.') }), 'v1'), base);
  assert.notEqual(planFingerprint(plan({ mode: 'video_edit' }, { settings: { faceLock: false } }), 'v1'), base);
  assert.notEqual(planFingerprint(plan({ mode: 'video_edit' }, { edit: (f) => (f.project.assets[1].topview = {}) }), 'v1'), base);
});
