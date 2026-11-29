// Frame klip dari gambar buatan PC ini (lembar gabungan, potongan lembar) dan suara bawaan klip (laporan Ay dari
// NiteMovie 29 Nov 2026, kontrak-video.md butir 8 dan 12). Fungsi murni, tanpa Topview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_MODELS } from './fake-topview.mjs';
import { normalizeVideoCapabilities } from '../server/topview.mjs';
import { audioText, estimateRequest, planClip, planFingerprint } from '../server/clip-plan.mjs';
import { clipPolishPrompt } from '../server/claude-content.mjs';
import { PROMPT_MAX } from '../server/config.mjs';

const VINKA = 'as_000000000001';
const AFRIS = 'as_000000000002';
const caps = () => normalizeVideoCapabilities({ capabilityVersion: `sha256:${'c'.repeat(64)}`, capabilities: structuredClone(VIDEO_MODELS) });
const character = (id, name) => ({ id, kind: 'character', name, description: `${name} short hair.`, images: [], activeImageId: null, faceImages: [], outfits: [], mainOutfitId: null, topview: {} });

// Lembar dari fitur "pilih frame per sub": gambar compose tanpa canvas, sub-subnya gambar Codex.
const sheetImage = { id: 'img_sheet', file: 'img_sheet.png', model: null, modelName: 'Tanpa model', taskType: 'compose', canvasId: null, nodeId: null, parameters: { aspectRatio: '16:9' }, storyboard: { panelIds: ['pn_s1', 'pn_s2'], frames: 2, columns: 2, rows: 1, subs: true } };
const codexImage = (id) => ({ id, file: `${id}.png`, model: 'codex', taskType: 'image_edit', canvasId: null, nodeId: null });

function fixture(clipPatch = {}, { lyrics = '' } = {}) {
  const scene = {
    id: 'sc_1',
    title: 'Kedatangan',
    lyrics,
    styleOverride: '',
    panels: [
      { id: 'pn_sheet', title: 'Kedatangan: pria dari Pajero', prompt: '', storyboardSheet: true, assetIds: [], images: [sheetImage], activeImageId: 'img_sheet' },
      { id: 'pn_s1', parentId: 'pn_sheet', title: 'Pajero berhenti', prompt: `@{${VINKA}} turns to @{${AFRIS}} and says "Kita sampai." Then @{${AFRIS}} answers “Ayo masuk”.`, assetIds: [VINKA, AFRIS], images: [codexImage('img_s1')], activeImageId: 'img_s1' },
      { id: 'pn_s2', parentId: 'pn_sheet', title: 'Pintu lab', prompt: 'A lab door.', assetIds: [], images: [{ ...codexImage('img_s2'), model: 'seedream-5.5', cropOf: { panelId: 'pn_sheet', imageId: 'img_old', frame: 2 } }], activeImageId: 'img_s2' },
      { id: 'pn_far', title: 'Canvas lain', prompt: '', assetIds: [], images: [{ id: 'img_far', file: 'img_far.png', model: 'seedream-5.5', canvasId: 'canvas_lain', nodeId: 'node_far' }], activeImageId: 'img_far' },
    ],
    clips: [],
  };
  const project = { settings: { canvasId: 'canvas_a', aspectRatio: '16:9', stylePrompt: 'GAYA', videoModel: null, faceLock: false }, assets: [character(VINKA, 'Vinka'), character(AFRIS, 'Afris')], scenes: [scene] };
  const clip = { id: 'vc_1', title: 'Klip 01', mode: 'image_to_video', purpose: 'produksi', model: null, prompt: 'The car door opens.', startFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' }, endFrame: null, references: [], params: {}, videos: [], activeVideoId: null, job: null, ...clipPatch };
  return { project, scene, clip };
}
const plan = (clipPatch, options) => planClip({ ...fixture(clipPatch, options), capabilities: caps(), nodes: new Map() });

// Butir 15 (laporan Ay "kenapa storyboardnya ikut di dalam video awal"): dulu hanya catatan, sekarang menahan klip.
test('lembar gabungan sebagai frame awal: ditahan dengan jalan keluar Buat klip per sub', () => {
  const p = plan();
  assert.deepEqual(p.problems, [
    'Frame awal "Kedatangan: pria dari Pajero" adalah lembar storyboard 2 frame, jadi video akan mulai dari gambar grid itu. Pakai "Buat klip per sub" (satu klip per sub adegan), atau pilih gambar sub sebagai frame, misalnya "Pajero berhenti".',
  ]);
  assert.deepEqual(p.inputs, [{ role: 'start_frame', source: { kind: 'codex_upload', panelId: 'pn_sheet', imageId: 'img_sheet' } }]);
  // Lembar sebagai frame akhir juga ditahan.
  const end = plan({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' }, endFrame: { panelId: 'pn_sheet', imageId: 'img_sheet' } });
  assert.match(end.problems.join(), /Frame akhir "Kedatangan: pria dari Pajero" adalah lembar storyboard 2 frame, jadi video akan berakhir dari gambar grid itu/);
});

test('potongan lembar sebagai frame akhir dan lembar sebagai gambar acuan edit', () => {
  const end = plan({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' }, endFrame: { panelId: 'pn_s2', imageId: 'img_s2' } });
  assert.deepEqual(end.problems, []);
  assert.equal(end.inputs[1].source.kind, 'codex_upload');
  assert.ok(end.notes.some((note) => note === 'Frame akhir "Pintu lab" potongan lembar diunggah ke canvas Topview saat klip dikirim (dibuat di PC ini, tanpa kredit).'));
  const edit = plan({ mode: 'video_edit' });
  assert.deepEqual(edit.problems, []);
  assert.ok(edit.notes.includes('Gambar acuan "Kedatangan: pria dari Pajero" adalah lembar storyboard 2 frame; dikirim sebagai satu gambar acuan, dan grid-nya bisa muncul di video. Untuk adegan per sub, pakai "Buat klip per sub".'), edit.notes.join('\n'));
});

test('frame yang ditolak tidak memunculkan "wajib diisi" dobel', () => {
  // Gambar canvas lain tanpa berkas lokal: satu-satunya kasus yang masih ditolak (berkas ada: diunggah ulang).
  const f = fixture({ startFrame: { panelId: 'pn_far', imageId: 'img_far' } });
  delete f.scene.panels.find((panel) => panel.id === 'pn_far').images[0].file;
  const p = planClip({ ...f, capabilities: caps(), nodes: new Map() });
  assert.deepEqual(p.problems, [
    'Frame awal "Canvas lain" tidak dibuat di canvas proyek ini dan berkas gambarnya tidak ada di PC ini, jadi Topview tidak bisa memakainya. Generate ulang panel itu di canvas proyek, atau pilih gambar lain.',
  ]);
  // Tanpa frame sama sekali, pesan wajib tetap ada.
  assert.match(plan({ startFrame: null }).problems.join(), /Frame awal wajib diisi/);
});

test('suara bawaan nyala: paragraf Audio dengan penutur dari token dan lirik scene; mati: tanpa Audio', () => {
  const on = plan({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' }, params: { nativeAudio: true } }, { lyrics: 'Kita tumbuh\nbersama' });
  assert.equal(on.parameters.nativeAudio, true);
  const audio = 'Audio: native sound on. Dialogue, lips in sync with each speaker: Vinka: "Kita sampai." Afris: "Ayo masuk" Scene lyrics or dialogue: Kita tumbuh / bersama Ambient sound matches the scene.';
  assert.ok(on.prompt.split('\n\n').includes(audio), on.prompt);
  assert.ok(on.prompt.indexOf(audio) > on.prompt.indexOf('The car door opens.') && on.prompt.indexOf(audio) < on.prompt.indexOf('GAYA'), 'sesudah prompt gerak, sebelum gaya');
  assert.equal(estimateRequest(on).sound, 'on');
  const off = plan({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' } }, { lyrics: 'Kita tumbuh' });
  assert.equal(off.parameters.nativeAudio, false);
  assert.doesNotMatch(off.prompt, /Audio:/);
  assert.equal(estimateRequest(off).sound, 'off');
  assert.notEqual(planFingerprint(on, 'v'), planFingerprint(off, 'v'), 'sidik berubah saat suara diganti');
  const quiet = audioText({ assets: [] }, { lyrics: '' }, [{ prompt: 'A lab door.' }]);
  assert.equal(quiet, 'Audio: native sound on. No spoken lines; ambient sound matches the scene.');
});

test('audio ikut dihitung batas prompt dan disebut di porsi', () => {
  const p = plan({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' }, params: { nativeAudio: true } }, { lyrics: 'la '.repeat(1400) });
  assert.ok(p.prompt.length > PROMPT_MAX);
  assert.match(p.problems.join(), /audio \d+/);
});

test('frame lembar + suara nyala: dialog sub urut frame tanpa dobel, urutan shot dari judul sub, Karakter sub ikut', () => {
  const f = fixture({ params: { nativeAudio: true } }, { lyrics: 'Kita tumbuh' });
  // Kutipan yang sama di induk dan sub ditulis sekali; urutan frame lembar dibalik supaya urut lembar yang dipakai.
  f.scene.panels[0].prompt = `@{${VINKA}} arrives. @{${VINKA}} says "Kita sampai."`;
  f.scene.panels[0].images[0] = { ...sheetImage, storyboard: { ...sheetImage.storyboard, panelIds: ['pn_s2', 'pn_s1'] } };
  f.project.settings.faceLock = true;
  const p = planClip({ ...f, capabilities: caps(), nodes: new Map() });
  const parts = p.prompt.split('\n\n');
  // Lembar sebagai frame awal ditahan (butir 15); susunan prompt tetap diuji karena pratinjau menampilkannya.
  assert.deepEqual(p.problems.map((problem) => problem.slice(0, 50)), ['Frame awal "Kedatangan: pria dari Pajero" adalah l']);
  assert.deepEqual(parts.slice(0, 2), ['Vinka arrives. Vinka says "Kita sampai."', 'Storyboard grid frames, in order: 1. Pintu lab; 2. Pajero berhenti.']);
  assert.ok(parts.includes('Vinka short hair.') && parts.includes('Afris short hair.'), 'deskripsi Karakter sub ikut');
  assert.ok(parts.includes('Audio: native sound on. Dialogue, lips in sync with each speaker: Vinka: "Kita sampai." Afris: "Ayo masuk" Scene lyrics or dialogue: Kita tumbuh Ambient sound matches the scene.'), p.prompt);
  assert.match(parts.at(-1), /^Face lock/, 'kunci wajah masuk karena sub punya Karakter');
  assert.doesNotMatch(p.prompt, /@\{/);
  // Porsi pesan kepanjangan menyebut urutan frame lembar.
  f.scene.lyrics = 'la '.repeat(1400);
  assert.match(planClip({ ...f, capabilities: caps(), nodes: new Map() }).problems.join(), /urutan frame lembar \d+, deskripsi karakter \d+, prompt gerak \d+, tempo \d+, audio \d+/);
});

test('lembar sebagai gambar acuan edit: kartu wajah Karakter sub ikut, token satu per acuan', () => {
  const f = fixture({ mode: 'video_edit' });
  for (const asset of f.project.assets) {
    asset.images = [{ id: `ai_${asset.id.slice(-4)}`, mime: 'image/png' }];
    asset.activeImageId = asset.images[0].id;
    asset.topview = { canvas_a: { nodeId: `node_card_${asset.name}`, shortCode: `chr_${asset.name.toLowerCase()}`, consistencyStatus: 'projected', primaryImageId: asset.activeImageId, faceNodes: {} } };
  }
  const p = planClip({ ...f, capabilities: caps(), nodes: new Map() });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.inputDetails.filter((input) => input.face === 'card').map((input) => input.assetId), [VINKA, AFRIS]);
  // Induk tanpa prompt: token kartu muncul di kalimat identitas, sekali per kartu.
  assert.equal(p.prompt.split('<<@chr_vinka>>').length - 1, 1);
  assert.equal(p.prompt.split('<<@chr_afris>>').length - 1, 1);
});

test('Sempurnakan klip tahu suara bawaan: nyala minta arahan penutur, mati melarang dialog', () => {
  // Rencana yang dibaca startClipPolish: Prompt adegan satu karakter, Prompt gerak kosong.
  const probe = (f) => planClip({ ...f, clip: { ...f.clip, scenePrompt: 'x', prompt: '' }, capabilities: caps(), nodes: new Map() });
  const f = fixture({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' }, params: { nativeAudio: true } });
  const text = clipPolishPrompt(f.project, f.scene, f.clip, probe(f));
  assert.match(text, /Suara bawaan: nyala \(paragraf Audio sudah ditambahkan otomatis\)/);
  assert.match(text, /Suara bawaan model NYALA/);
  assert.match(text, /Bagian tetap prompt akhir \(otomatis, karakter\): tempo \d+, audio \d+, gaya visual \d+\./);
  const g = fixture({ startFrame: { panelId: 'pn_s1', imageId: 'img_s1' } });
  const quiet = clipPolishPrompt(g.project, g.scene, g.clip, probe(g));
  assert.match(quiet, /Suara bawaan: mati/);
  assert.match(quiet, /Jangan menulis dialog atau lirik yang harus diucapkan/);
  // Frame lembar: struktur scene menandai lembar dan urutan sub di grid, Karakter sub ditawarkan sebagai token.
  const h = fixture();
  const sheet = clipPolishPrompt(h.project, h.scene, h.clip, probe(h));
  assert.match(sheet, /- Panel 01 "Kedatangan: pria dari Pajero" \[frame awal klip, lembar storyboard 2 frame\]: \(kosong\)/);
  assert.match(sheet, new RegExp(`  - Sub 01\\.1 "Pajero berhenti" \\[frame 1 di lembar frame awal klip\\]: Vinka \\(@\\{${VINKA}\\}\\) turns to Afris`));
  assert.match(sheet, /  - Sub 01\.2 "Pintu lab" \[frame 2 di lembar frame awal klip\]: A lab door\./);
  assert.match(sheet, /- Panel 02 "Canvas lain": \(kosong\)/);
  assert.match(sheet, new RegExp(`@\\{${AFRIS}\\} = Afris: `));
});
