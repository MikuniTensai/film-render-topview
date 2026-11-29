// Sempurnakan klip dengan Claude (kontrak-claude.md bagian 4.8): Prompt adegan dari struktur cerita scene dan Prompt
// gerak, bahan wajah, status acuan per mode, jatah gabungan dari planClip, dan perapian token. Fungsi murni.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { planClip } from '../server/clip-plan.mjs';
import { CLIP_POLISH_SCHEMA, clipCharacterIds, clipPolishFromClaude, clipPolishPrompt, clipPolishRetryPrompt, clipPolishRoom, clipPolishTargets } from '../server/claude-content.mjs';
import { PROMPT_MAX } from '../server/config.mjs';

const VINKA = 'as_000000000001';
const AFRIS = 'as_000000000002';
const TAMAN = 'as_000000000003';
const LILA = 'as_000000000004';
const INVENTED = 'as_ffffffffffff';

const caps = () => normalizeVideoCapabilities({ capabilityVersion: `sha256:${'b'.repeat(64)}`, capabilities: structuredClone(VIDEO_MODELS) });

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
        // shortCode node wajah dicatat saat diunggah (kontrak-video.md butir 14): node_face_v1 -> fv1.
        faceCodes: Object.fromEntries(faces.map((node) => [node, node.replace('node_face_', 'f')])),
      },
    },
  };
}

const image = (id, nodeId) => ({ id, file: `${id}.png`, nodeId, canvasId: 'canvas_a' });
function fixture(clipPatch = {}, settings = {}) {
  const scene = {
    id: 'sc_1',
    title: 'Chorus',
    concept: 'Member bersorak di taman.',
    lyrics: '',
    note: '',
    styleOverride: '',
    panels: [
      { id: 'pn_1', title: 'Pose Hero', prompt: `@{${VINKA}} raises her fist next to @{${AFRIS}} in @{${TAMAN}}.`, assetIds: [VINKA, AFRIS, TAMAN], images: [image('img_1', 'node_gen_1')] },
      { id: 'pn_2', title: 'Pose Box', prompt: `@{${VINKA}} smiles at the camera.`, assetIds: [VINKA], images: [image('img_2', 'node_gen_2')] },
    ],
    clips: [],
  };
  const project = {
    title: 'MV',
    brief: null,
    settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null, ...settings },
    assets: [
      character(VINKA, 'Vinka', 'chr_v', ['node_face_v1', 'node_face_v2']),
      character(AFRIS, 'Afris', 'chr_a', []),
      { id: TAMAN, kind: 'environment', name: 'Taman', description: 'A city park.', images: [], activeImageId: null, topview: {}, outfits: [] },
      character(LILA, 'Lila', 'chr_l', []),
    ],
    scenes: [scene],
  };
  const clip = {
    id: 'vc_1',
    title: 'Klip 01',
    mode: 'image_to_video',
    purpose: 'produksi',
    model: null,
    prompt: `@{${VINKA}} turns her head.`,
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
  const capabilities = caps();
  // Sama dengan clipPlanner di video.mjs: planClip dengan isian pengganti `{ prompt, scenePrompt }`.
  const planWith = (override) => planClip({ project, scene, clip: { ...clip, ...override }, capabilities, nodes });
  // Rencana yang dibaca startClipPolish: Prompt adegan satu karakter, Prompt gerak kosong.
  const probe = () => planWith({ scenePrompt: 'x', prompt: '' });
  return { project, scene, clip, planWith, probe };
}

const polish = (f, output) =>
  clipPolishFromClaude(output, {
    project: f.project,
    clip: f.clip,
    characterIds: clipCharacterIds(f.project, f.scene, f.clip),
    measure: (texts) => f.planWith(texts).prompt.length,
  });

test('edit dengan acuan: kartu wajah dan jumlah detail wajah tiap karakter tertulis, wajah dikunci ke acuan', () => {
  const f = fixture({ mode: 'video_edit' });
  const text = clipPolishPrompt(f.project, f.scene, f.clip, f.probe());
  // Vinka punya gambar wajah aset: acuan utama, kartu jadi busana (kontrak-video.md 14). Afris tanpa gambar wajah: kartu.
  assert.match(text, new RegExp(`@\\{${VINKA}\\} = Vinka: Vinka short black hair\\. \\[gambar wajah aset dikirim sebagai acuan wajah utama, kartu aset sebagai acuan busana, bersama 1 detail wajah lain\\]`));
  assert.match(text, new RegExp(`@\\{${AFRIS}\\} = Afris: .*\\[kartu siap di Topview, dikirim sebagai acuan wajah bersama 0 detail wajah\\]`));
  assert.match(text, /Acuan wajah: gambar wajah aset Karakter ikut dikirim sebagai acuan wajah utama;/);
  assert.match(text, /Kunci wajah \(sudah ditambahkan otomatis\): ya/);
  // Struktur cerita: semua panel scene, posisi frame klip ditandai; mention dirender sebagai nama + token.
  assert.match(text, new RegExp(`- Panel 01 "Pose Hero" \\[gambar acuan klip\\]: Vinka \\(@\\{${VINKA}\\}\\) raises her fist next to Afris \\(@\\{${AFRIS}\\}\\) in Taman \\(@\\{${TAMAN}\\}\\)\\.`));
  assert.match(text, new RegExp(`- Panel 02 "Pose Box": Vinka \\(@\\{${VINKA}\\}\\) smiles at the camera\\.`));
  assert.doesNotMatch(text, new RegExp(`@\\{${TAMAN}\\} = `));
  assert.doesNotMatch(text, new RegExp(`@\\{${LILA}\\} = `), 'karakter di luar panel frame tidak ditawarkan');
  assert.match(text, /Model video: Seedance 2\.5/);
  assert.match(text, /Profil penuh hanya untuk karakter yang detail wajahnya ikut dikirim/);
  assert.match(text, /Tanpa kata sifat kosong \(epic, cinematic, beautiful/);
  assert.match(text, /Orang bernama hanya karakter dari daftar "Aset yang boleh disebut"/);
});

test('gambar ke video tanpa role gambar acuan: wajah dikunci ke frame awal, catatan rencana ikut', () => {
  const f = fixture();
  const text = clipPolishPrompt(f.project, f.scene, f.clip, f.probe());
  assert.match(text, /Acuan wajah: tidak ada gambar acuan wajah yang dikirim; wajah dikunci ke frame awal\./);
  assert.match(text, new RegExp(`@\\{${VINKA}\\} = Vinka: .*\\[tidak dikirim sebagai acuan wajah\\]`));
  assert.match(text, /Catatan acuan wajah dari rencana klip:\n- Seedance 2\.5 tidak menerima gambar acuan di mode ini/);
  assert.match(text, /- Panel 01 "Pose Hero" \[frame awal klip\]/);
  assert.match(text, new RegExp(`Prompt adegan sekarang:\n\\(kosong\\)\nPrompt gerak sekarang:\n@\\{${VINKA}\\} turns her head\\.`));
});

test('dari teks: tanpa frame, semua Karakter proyek boleh disebut, wajah tidak dijamin', () => {
  const f = fixture({ mode: 'text_to_video', startFrame: null });
  const text = clipPolishPrompt(f.project, f.scene, f.clip, f.probe());
  assert.doesNotMatch(text, /\[(frame|gambar acuan)/);
  assert.match(text, /Acuan wajah: tanpa frame dan tanpa acuan wajah, jadi wajah karakter tidak dijamin sama\./);
  assert.match(text, /Kunci wajah \(sudah ditambahkan otomatis\): tidak/);
  assert.deepEqual(clipCharacterIds(f.project, f.scene, f.clip), [VINKA, AFRIS, LILA]);
});

test('kunci wajah mati di Pengaturan: bahan menyebut tidak', () => {
  const f = fixture({ mode: 'video_edit' }, { faceLock: false });
  assert.match(clipPolishPrompt(f.project, f.scene, f.clip, f.probe()), /Kunci wajah \(sudah ditambahkan otomatis\): tidak/);
});

test('isian kosong: bahan menulis (kosong) dan Claude diminta menyusun dari struktur scene', () => {
  const f = fixture({ prompt: '' });
  const text = clipPolishPrompt(f.project, f.scene, f.clip, f.probe());
  assert.match(text, /Prompt gerak sekarang:\n\(kosong\)/);
  assert.match(text, /Bila kosong, usulkan dari struktur scene/);
  assert.match(text, /bila kosong, ikuti bahasa prompt panel di struktur scene/);
  assert.match(text, /Prompt adegan MENGGANTIKAN prompt panel frame dan deskripsi karakter/);
});

test('Prompt adegan menggantikan prompt panel, urutan lembar, dan deskripsi karakter; bagian tetap tetap', () => {
  const f = fixture({ mode: 'video_edit', scenePrompt: `@{${VINKA}} and @{${AFRIS}} cheer in @{${TAMAN}}.` });
  const p = f.planWith({});
  assert.deepEqual(p.problems, []);
  const parts = p.prompt.split('\n\n');
  assert.equal(parts[0], 'Scene reference <<@img_1>>: composition, action and setting only; the faces in it are not identity references.');
  // Token Vinka menunjuk gambar wajah asetnya; kartunya acuan busana bertoken sendiri (kontrak-video.md 14).
  assert.equal(parts[1], '<<@fv1>> and <<@chr_a>> cheer in Taman.');
  assert.equal(parts[2], "Wardrobe reference <<@chr_v>>: outfit and body of Vinka only; Vinka's face comes from the face reference.");
  assert.equal(parts[3], 'Vinka turns her head.');
  // Kalimat tempo selalu sesudah Prompt gerak (kontrak-video.md butir 15).
  assert.equal(parts[4], 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.');
  assert.equal(parts[5], 'GAYA');
  assert.match(parts[6], /^Face lock/);
  assert.doesNotMatch(p.prompt, /raises her fist|short black hair/);
  assert.deepEqual(p.parts.map((part) => part.label), ['kalimat peran input', 'prompt adegan klip', 'acuan busana', 'prompt gerak', 'tempo', 'gaya visual', 'kunci wajah']);
});

test('invariant token: kartu yang tidak disebut Prompt adegan tetap mendapat tepat satu <<@…>>', () => {
  const f = fixture({ mode: 'video_edit', scenePrompt: 'Two members cheer in a park.' });
  const p = f.planWith({});
  for (const code of ['fv1', 'chr_v', 'chr_a', 'img_1']) assert.equal(p.prompt.split(`<<@${code}>>`).length - 1, 1, code);
  assert.equal(p.prompt.split('<<@').length - 1, p.inputs.filter((input) => input.mention).length);
  assert.ok(p.prompt.includes('Identity reference <<@fv1>>: Vinka.'));
  // Disebut dua kali di Prompt adegan: hanya yang pertama jadi token, tanpa kalimat cadangan.
  const twice = fixture({ mode: 'video_edit', scenePrompt: `@{${VINKA}} waves. @{${VINKA}} smiles. @{${AFRIS}} claps.` }).planWith({});
  assert.equal(twice.prompt.split('<<@fv1>>').length - 1, 1);
  assert.doesNotMatch(twice.prompt, /Identity reference/);
});

test('jatah gabungan sama dengan planClip: tepat jatah lolos, lebih satu karakter gagal', () => {
  const f = fixture({ mode: 'video_edit' });
  const probe = f.probe();
  const { fixed, room, parts } = clipPolishRoom(probe);
  assert.deepEqual(parts.map((part) => part.label), ['kalimat peran input', 'kalimat identitas acuan', 'acuan busana', 'tempo', 'gaya visual', 'kunci wajah']);
  assert.equal(room, PROMPT_MAX - fixed - 4);
  assert.match(clipPolishPrompt(f.project, f.scene, f.clip, probe), new RegExp(`Jatah nyata gabungan scenePrompt \\+ prompt sesudah token dirender: ${room.toLocaleString('id-ID')} karakter`));
  // Prompt adegan tanpa token, jadi kalimat identitas cadangan tetap ada persis seperti di probe.
  const token = `@{${VINKA}}`;
  const motion = `${token} turns.`;
  const scene = (length) => 'a'.repeat(length);
  const rest = room - 'Vinka turns.'.length;
  const exact = polish(f, { scenePrompt: scene(rest), prompt: motion });
  assert.equal(exact.problem, undefined, exact.problem);
  assert.equal(exact.draft.chars, PROMPT_MAX);
  const over = polish(f, { scenePrompt: scene(rest + 1), prompt: motion });
  assert.match(over.problem, new RegExp(`prompt akhir ${(PROMPT_MAX + 1).toLocaleString('id-ID')} karakter, lebih 1 dari batas Topview`));
  assert.deepEqual(over.overflow, { scenePrompt: scene(rest + 1), prompt: motion, chars: PROMPT_MAX + 1, limit: PROMPT_MAX, slow: [] });
});

test('penyebab selisih: prompt akhir = bagian tetap + kedua isian terender + 4, tanpa bagian yang tumbuh sesudah draf', () => {
  // Kasus Ay (draf 222 karakter di atas jatah) ditiru: kartu wajah terkirim, Claude menyebut keduanya dengan token.
  const f = fixture({ mode: 'video_edit' });
  const { fixed, room } = clipPolishRoom(f.probe());
  const scenePrompt = `@{${VINKA}} and @{${AFRIS}} cheer in a park. ${'b'.repeat(2000)}`;
  const prompt = `@{${VINKA}} turns her head slowly.`;
  const used = f.planWith({ scenePrompt, prompt });
  const sceneOut = used.parts.find((part) => part.label === 'prompt adegan klip').chars;
  const motionOut = used.parts.find((part) => part.label === 'prompt gerak').chars;
  // Token tulisan 18 karakter, terender <<@fv1>> (wajah aset Vinka), <<@chr_a>>, dan nama Vinka 5: lebih pendek dari tulisan.
  assert.equal(scenePrompt.length - sceneOut, 18 - '<<@fv1>>'.length + 18 - '<<@chr_a>>'.length);
  assert.equal(prompt.length - motionOut, 18 - 'Vinka'.length);
  // Karena kedua kartu disebut, kalimat identitas cadangan probe hilang: prompt akhir malah lebih pendek dari perkiraan.
  const fallback = f.probe().parts.find((part) => part.label === 'kalimat identitas acuan').chars + 2;
  assert.equal(used.prompt.length, fixed - fallback + 4 + sceneOut + motionOut);
  assert.ok(used.prompt.length <= fixed + 4 + sceneOut + motionOut);
  // Jadi draf hanya lewat batas bila Claude menulis lebih dari jatah; batas yang diminta 85% jatah, dalam karakter tulisan.
  const target = clipPolishTargets(room);
  assert.equal(target.scenePrompt + target.prompt, Math.floor(room * 0.85));
  assert.equal(target.prompt, Math.round(Math.floor(room * 0.85) / 3));
  const text = clipPolishPrompt(f.project, f.scene, f.clip, f.probe());
  assert.match(text, new RegExp(`scenePrompt paling banyak ${target.scenePrompt.toLocaleString('id-ID')} karakter dan prompt paling banyak ${target.prompt.toLocaleString('id-ID')} karakter, dihitung seperti yang kamu tulis \\(satu token @\\{\\.\\.\\.\\} = 18 karakter\\)`));
});

test('permintaan ulang membawa angka kelebihan, jumlah yang harus dikurangi, dan draf sebelumnya', () => {
  const text = clipPolishRetryPrompt('BAHAN', { scenePrompt: 'Adegan lama.', prompt: 'Gerak lama.', chars: 4222, limit: 4000 });
  assert.ok(text.startsWith('BAHAN\n\nPERCOBAAN KEDUA: draf sebelumnya membuat prompt akhir 4.222 karakter, lebih 222 dari batas 4.000.'));
  assert.match(text, /kurangi gabungan scenePrompt dan prompt minimal 433 karakter dari draf sebelumnya/);
  assert.match(text, /<bahan>\nDraf sebelumnya, scenePrompt:\nAdegan lama\.\nDraf sebelumnya, prompt:\nGerak lama\.\n<\/bahan>/);
});

test('kasus Ay: bagian otomatis 4.019 karakter tidak lagi mentok, Prompt adegan membuatnya muat', () => {
  // Prompt panel frame panjang: prompt akhir otomatis lebih dari 4000 sebelum Prompt gerak ditulis.
  const f = fixture({ prompt: '' });
  f.scene.panels[0].prompt = `@{${VINKA}} raises her fist. ${'Long panel detail. '.repeat(210)}`.trim();
  const automatic = f.planWith({ prompt: 'x' });
  assert.ok(automatic.prompt.length > PROMPT_MAX, String(automatic.prompt.length));
  const { room } = clipPolishRoom(f.probe());
  assert.ok(room > 3000, String(room));
  const made = polish(f, { scenePrompt: `@{${VINKA}} raises her fist in a park, short black hair.`, prompt: `@{${VINKA}} turns her head.` });
  assert.equal(made.problem, undefined, made.problem);
  const used = f.planWith({ scenePrompt: made.draft.scenePrompt, prompt: made.draft.prompt });
  assert.deepEqual(used.problems, []);
});

test('bagian tetap saja di atas batas: jatah negatif dengan porsi untuk pesan', () => {
  const f = fixture({}, { stylePrompt: 'S'.repeat(3990) });
  const { room, parts } = clipPolishRoom(f.probe());
  assert.ok(room < 2);
  assert.deepEqual(parts.map((part) => part.label), ['kalimat peran input', 'tempo', 'gaya visual', 'kunci wajah']);
  assert.equal(parts.find((part) => part.label === 'gaya visual').chars, 3990);
});

test('perapian token: karangan dibuang, lokasi dan karakter luar frame jadi nama, setelan jadi token karakter', () => {
  const f = fixture();
  const made = polish(f, {
    scenePrompt: `@{${VINKA}} and @{${AFRIS}/os_000000000009} in a park.`,
    prompt: `@{${VINKA}} turns her head toward @{${AFRIS}/os_000000000009} while @{${INVENTED}} waves in @{${TAMAN}} and @{${LILA}} watches.`,
    notes: 'Profil kiri Vinka berisiko tanpa detail wajah.',
  });
  assert.equal(made.problem, undefined, made.problem);
  assert.equal(made.draft.scenePrompt, `@{${VINKA}} and @{${AFRIS}} in a park.`);
  assert.equal(made.draft.prompt, `@{${VINKA}} turns her head toward @{${AFRIS}} while waves in Taman and Lila watches.`);
  assert.deepEqual(made.draft.notes, [
    '1 sebutan dengan id aset yang tidak ada di proyek ini dibuang.',
    'Taman, Lila ditulis sebagai nama biasa karena tidak ada di panel frame klip ini.',
    'Catatan Claude: Profil kiri Vinka berisiko tanpa detail wajah.',
  ]);
});

test('token Ay yang hilang dan isian kosong menggagalkan; token boleh pindah ke Prompt adegan; schema memakai batas isian klip', () => {
  const f = fixture();
  assert.equal(
    polish(f, { scenePrompt: 'A member in a park.', prompt: 'She turns her head.' }).problem,
    'Claude menghapus sebutan Vinka dari Prompt adegan dan Prompt gerak. Sebutan yang sudah ada harus tetap utuh.',
  );
  const moved = polish(f, { scenePrompt: `@{${VINKA}} in a park.`, prompt: 'She turns her head.' });
  assert.equal(moved.problem, undefined, moved.problem);
  assert.equal(polish(f, { scenePrompt: `@{${VINKA}}.`, prompt: `@{${INVENTED}}` }).problem, 'Claude mengirim Prompt gerak kosong.');
  assert.equal(polish(f, { scenePrompt: `@{${INVENTED}}`, prompt: `@{${VINKA}}.` }).problem, 'Claude mengirim Prompt adegan kosong.');
  assert.equal(CLIP_POLISH_SCHEMA.properties.prompt.maxLength, 3500);
  assert.equal(CLIP_POLISH_SCHEMA.properties.scenePrompt.maxLength, 3500);
  assert.deepEqual(CLIP_POLISH_SCHEMA.required, ['scenePrompt', 'prompt']);
});
