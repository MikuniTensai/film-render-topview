// Wajah aset Karakter sebagai acuan utama klip video (permintaan Ay 29 Nov 2026: "acuannya mengambil dari asset
// karakter bagian wajah ... scene dan sub scene adalah pendukung", kontrak-video.md butir 14). Kasus seperti Klip 02
// scene 3 Ay: tiga Karakter berwajah aset, frame = lembar storyboard 6 frame. Fungsi murni, tanpa Topview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { audioText, planClip, planFingerprint } from '../server/clip-plan.mjs';
import { clipPolishPrompt } from '../server/claude-content.mjs';
import { PROMPT_MAX } from '../server/config.mjs';
import { editTakesFaces } from '../public/js/video-summary.js';

const caps = (max = 16) =>
  normalizeVideoCapabilities({
    capabilityVersion: `sha256:${'d'.repeat(64)}`,
    capabilities: structuredClone(VIDEO_MODELS).map((item) =>
      item.taskType === 'video_edit' ? { ...item, inputRoles: item.inputRoles.map((role) => (role.role === 'reference_image' ? { ...role, max } : role)) } : item,
    ),
  });
const NAMES = ['Vinka', 'Yusuf', 'Siswandi'];
const ID = (index) => `as_00000000000${index + 1}`;

function character(index, voice = null) {
  const name = NAMES[index];
  const id = ID(index);
  const face = `fi_${index}`;
  return {
    id,
    kind: 'character',
    name,
    description: `${name} description.`,
    images: [{ id: `ai_${index}`, mime: 'image/png' }],
    activeImageId: `ai_${index}`,
    faceImages: [{ id: face }],
    outfits: [],
    mainOutfitId: null,
    voice: voice ? { description: voice } : null,
    topview: {
      canvas_a: {
        nodeId: `node_card_${index}`,
        shortCode: `chr_${name.toLowerCase()}`,
        consistencyStatus: 'projected',
        primaryImageId: `ai_${index}`,
        faceNodes: { [face]: `node_face_${index}` },
        faceCodes: { [`node_face_${index}`]: `face_${name.toLowerCase()}` },
      },
    },
  };
}

function fixture(clipPatch = {}, { faceCodes = true } = {}) {
  const subs = Array.from({ length: 6 }, (_, index) => ({
    id: `pn_s${index + 1}`,
    parentId: 'pn_sheet',
    title: `Beat ${index + 1}`,
    prompt: `@{${ID(index % 3)}} does beat ${index + 1}.`,
    assetIds: [ID(index % 3)],
    images: [],
    activeImageId: null,
  }));
  const sheet = { id: 'img_sheet', file: 'img_sheet.png', taskType: 'compose', canvasId: 'canvas_a', nodeId: 'node_sheet', storyboard: { panelIds: subs.map((sub) => sub.id), frames: 6, columns: 3, rows: 2, subs: true } };
  const scene = {
    id: 'sc_3',
    title: 'Pintu terbuka',
    lyrics: '',
    styleOverride: '',
    panels: [{ id: 'pn_sheet', title: 'Berkas rahasia', prompt: '', storyboardSheet: true, assetIds: [], images: [sheet], activeImageId: 'img_sheet' }, ...subs],
    clips: [],
  };
  const assets = [character(0, 'warm alto'), character(1), character(2)];
  if (!faceCodes) for (const asset of assets) delete asset.topview.canvas_a.faceCodes;
  const project = { title: 'MV', brief: null, settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null }, assets, scenes: [scene] };
  const clip = { id: 'vc_2', title: 'Klip 02', mode: 'video_edit', purpose: 'produksi', model: null, prompt: 'They look at the photo.', startFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' }, endFrame: null, references: [], params: {}, videos: [], activeVideoId: null, job: null, ...clipPatch };
  const nodes = new Map([['node_sheet', { nodeId: 'node_sheet', shortCode: 'img_sheet', durationMs: null }]]);
  return { project, scene, clip, nodes };
}
const plan = (clipPatch, options = {}) => {
  const f = fixture(clipPatch, options);
  return planClip({ ...f, capabilities: caps(options.max) });
};
const count = (text, needle) => text.split(needle).length - 1;

test('kasus Klip 02 Ay: wajah aset tiap Karakter acuan pertama bermention, lalu kartu busana, lalu lembar sebagai acuan adegan', () => {
  const p = plan();
  assert.deepEqual(p.problems, []);
  assert.deepEqual(
    p.inputDetails.map((input) => [input.face || input.role, input.title || input.panelId]),
    [
      ['face', 'Wajah aset Vinka'],
      ['face', 'Wajah aset Yusuf'],
      ['face', 'Wajah aset Siswandi'],
      ['card', 'Busana Vinka'],
      ['card', 'Busana Yusuf'],
      ['card', 'Busana Siswandi'],
      ['reference_image', 'pn_sheet'],
    ],
  );
  assert.deepEqual(p.inputs.slice(0, 3), [0, 1, 2].map((index) => ({ role: 'reference_image', source: { kind: 'canvas_node', nodeId: `node_face_${index}` }, mention: { shortCode: `face_${NAMES[index].toLowerCase()}` } })));
  const parts = p.prompt.split('\n\n');
  assert.equal(parts[0], 'Scene reference <<@img_sheet>>: composition, action and setting only; the faces in it are not identity references.');
  assert.equal(parts[1], 'Storyboard grid frames, in order: 1. Beat 1; 2. Beat 2; 3. Beat 3; 4. Beat 4; 5. Beat 5; 6. Beat 6.');
  // Prompt induk kosong: token wajah ada di kalimat identitas, satu per karakter.
  assert.equal(parts[2], 'Identity reference <<@face_vinka>>: Vinka description. Face close-up references for Vinka: 1 image.');
  for (const name of NAMES) {
    assert.equal(count(p.prompt, `<<@face_${name.toLowerCase()}>>`), 1);
    assert.ok(parts.includes(`Wardrobe reference <<@chr_${name.toLowerCase()}>>: outfit and body of ${name} only; ${name}'s face comes from the face reference.`));
  }
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
  assert.match(parts.at(-1), /^Face lock, overriding any camera, motion or light direction: every character keeps the exact face structure of their own character face reference, not the faces drawn in the scene or storyboard frames, in every frame of the video/);
  assert.ok(p.prompt.length <= PROMPT_MAX);
});

test('slot sempit: wajah aset dulu, frame, lalu kartu busana; kartu yang tidak muat disebut', () => {
  const p = plan({}, { max: 4 });
  assert.deepEqual(p.inputDetails.map((input) => input.face || 'frame'), ['face', 'face', 'face', 'frame']);
  assert.match(p.notes.join(), /Kartu busana Vinka, Yusuf, Siswandi tidak ikut karena slot Seedance 2\.5 penuh; wajahnya tetap dari gambar wajah aset\./);
  assert.doesNotMatch(p.prompt, /Wardrobe reference/);
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
});

// Keputusan Nisa 29 Nov 2026: aset lama tanpa `faceCodes` tidak jatuh ke kartu; wajahnya diunggah saat klip dikirim.
test('shortCode wajah tidak diketahui (aset lama): wajah aset tetap acuan utama, diunggah saat dikirim, tanpa token di pratinjau', () => {
  const p = plan({}, { faceCodes: false });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(
    p.inputs.slice(0, 3).map((input) => input.source),
    [0, 1, 2].map((index) => ({ kind: 'face_upload', assetId: ID(index), faceId: `fi_${index}` })),
  );
  assert.ok(p.inputs.slice(0, 3).every((input) => !input.mention));
  for (const name of NAMES) assert.ok(p.notes.includes(`Wajah aset ${name} diunggah ke canvas saat klip dikirim (tanpa kredit), lalu dipakai sebagai acuan wajah.`), p.notes.join('\n'));
  // Kartu busana tetap bermention; tokennya satu per input bermention.
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
  assert.match(p.prompt, /own character face reference/);
  // Sidik rencana sama antara pratinjau dan kirim sebelum unggah (sumber sama-sama face_upload).
  assert.equal(planFingerprint(p, 'v'), planFingerprint(plan({}, { faceCodes: false }), 'v'));
});

test('kartu aset tidak siap atau hilang: wajah aset tetap terkirim, busana hanya dari teks', () => {
  const f = fixture();
  delete f.project.assets[0].topview.canvas_a.nodeId;
  f.project.assets[1].topview.canvas_a.consistencyStatus = 'pending_projection';
  const p = planClip({ ...f, capabilities: caps() });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.inputDetails.filter((input) => input.face === 'face').map((input) => input.title), ['Wajah aset Vinka', 'Wajah aset Yusuf', 'Wajah aset Siswandi']);
  assert.deepEqual(p.inputDetails.filter((input) => input.face === 'card').map((input) => input.title), ['Busana Siswandi']);
  assert.match(p.notes.join('\n'), /Kartu aset Vinka belum bisa dipakai \(Aset "Vinka" belum terpasang di canvas\.\); busana Vinka hanya dari teks, wajahnya tetap dari gambar wajah aset\./);
  assert.match(p.notes.join('\n'), /Kartu aset Yusuf belum bisa dipakai \(Aset "Yusuf" menunggu Topview selesai memproses kartunya\.\); busana Yusuf hanya dari teks/);
  // Kartu terbaca tapi node-nya hilang di canvas (cardNodes tanpa kartu Siswandi): wajah tetap, busana dari teks.
  const gone = planClip({ ...f, capabilities: caps(), cardNodes: new Map([['node_face_0', {}], ['node_face_1', {}], ['node_face_2', {}]]) });
  assert.deepEqual(gone.inputDetails.filter((input) => input.face === 'card'), []);
  assert.match(gone.notes.join('\n'), /Kartu aset Siswandi tidak terbaca di canvas Topview; busana Siswandi hanya dari teks, wajahnya tetap dari gambar wajah aset\./);
  assert.equal(count(gone.prompt, '<<@'), gone.inputs.filter((input) => input.mention).length);
});

test('gambar ke video berkarakter: catatan tegas bahwa wajah aset tidak dikirim, dengan jalan keluar', () => {
  const p = plan({ mode: 'image_to_video' });
  assert.ok(
    p.notes.includes(
      'Seedance 2.5 tidak menerima gambar acuan di mode ini; wajah karakter dijaga lewat frame awal dan teks prompt. Wajah aset Vinka, Yusuf, Siswandi TIDAK dikirim, jadi wajah di video mengikuti wajah di frame awal. Pakai "Edit dengan acuan" (tombol "Pakai acuan wajah aset" di editor klip) supaya wajah mengikuti gambar wajah aset.',
    ),
    p.notes.join('\n'),
  );
  // Lembar sebagai frame awal i2v kini menahan klip (kontrak-video.md butir 15).
  assert.match(p.problems.join(), /lembar storyboard 6 frame, jadi video akan mulai dari gambar grid itu\. Pakai "Buat klip per sub"/);
});

test('suara bawaan: suara aset ikut di paragraf Audio per penutur', () => {
  const f = fixture();
  f.scene.panels[1].prompt = `@{${ID(0)}} says "Ini dia."`;
  const text = audioText(f.project, f.scene, [f.scene.panels[1], f.scene.panels[2]]);
  assert.equal(text, 'Audio: native sound on. Dialogue, lips in sync with each speaker: Vinka (voice: warm alto): "Ini dia." Ambient sound matches the scene.');
});

test('Sempurnakan klip: Claude diberi tahu wajah dari aset dan frame hanya pendukung', () => {
  const f = fixture();
  const probe = planClip({ ...f, clip: { ...f.clip, scenePrompt: 'x', prompt: '' }, capabilities: caps() });
  const text = clipPolishPrompt(f.project, f.scene, f.clip, probe);
  assert.match(text, /Acuan wajah: gambar wajah aset Karakter ikut dikirim sebagai acuan wajah utama; wajah tiap karakter mengikuti gambar wajah asetnya, bukan wajah di frame scene atau lembar storyboard/);
  assert.match(text, new RegExp(`@\\{${ID(0)}\\} = Vinka: Vinka description\\. \\[gambar wajah aset dikirim sebagai acuan wajah utama, kartu aset sebagai acuan busana, bersama 0 detail wajah lain\\]`));
  assert.match(text, /Jangan menulis ciri wajah yang tidak ada di deskripsi aset atau yang bertentangan dengannya/);
});

// Mode klip baru dipilih server dari frame yang dipilihnya (klip-per-sub-api.test.mjs); klien hanya mengirim faceMode.
test('faceMode klien: model video_edit menerima gambar acuan', () => {
  const f = fixture();
  const models = caps().models;
  assert.equal(editTakesFaces(models, { model: null }, f.project.settings), true);
  assert.equal(editTakesFaces(models.map((item) => ({ ...item, tasks: { image_to_video: item.tasks.image_to_video } })), { model: null }, f.project.settings), false);
});

test('BUG-W1: node wajah yang tercatat tanpa shortCode (null) dikirim tanpa token, tidak diunggah ulang', () => {
  const f = fixture();
  f.project.assets[0].topview.canvas_a.faceCodes = { node_face_0: null };
  const p = planClip({ ...f, capabilities: caps() });
  assert.deepEqual(p.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: 'node_face_0' } });
  assert.ok(p.notes.includes('Topview tidak memberi shortCode untuk wajah aset Vinka, jadi wajahnya dikirim sebagai gambar acuan tanpa token dan teks merujuk namanya.'));
  assert.doesNotMatch(p.prompt, /<<@face_vinka>>/);
  assert.equal(count(p.prompt, '<<@'), p.inputs.filter((input) => input.mention).length);
});

test('mode acuan dengan frame akhir tersimpan: catatan bahwa frame akhir tidak dipakai, input tidak berubah', () => {
  const withEnd = plan({ endFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' } });
  assert.ok(withEnd.notes.includes('Frame akhir klip ini tidak dipakai di mode Edit dengan acuan; hanya frame awal yang ikut sebagai gambar acuan.'));
  assert.deepEqual(withEnd.inputs, plan().inputs);
});
