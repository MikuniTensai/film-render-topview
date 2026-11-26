// Rencana susun scene dari lirik (docs/kontrak-scene-lagu.md bagian 2), fungsi murni tanpa server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangementFingerprint, hasWork, planArrangement, SCENE_LYRICS_MAX } from '../server/scene-lagu.mjs';
import { ayArrangeV9 } from './fixtures/scene-lagu.mjs';

const fixture = () => ayArrangeV9('pr_5c5c5c5c5c5c');
const actions = (plan) => plan.rows.map((row) => row.action);
const count = (plan, action) => plan.rows.filter((row) => row.action === action).length;
const emptyScene = (id, title = 'Sisipan') => ({ id, title, concept: '', lyrics: '', note: '', styleOverride: '', panels: [], draft: null, clips: [] });

test('data berbentuk data Ay: 10 dibuat, 2 dipertahankan, 0 dihapus, urutan = urutan bagian', () => {
  const { scenes, music } = fixture();
  const { sections } = music.lyrics;
  const plan = planArrangement(scenes, sections);
  assert.equal(count(plan, 'create'), 10);
  assert.equal(count(plan, 'keep'), 2);
  assert.equal(plan.rows.length, 12);
  assert.equal(plan.changeCount, 10);
  assert.deepEqual(plan.rows.map((row) => row.label), sections.map((section) => section.label));
  assert.deepEqual(plan.rows.map((row) => row.sectionId), sections.map((section) => section.id));
  assert.deepEqual(plan.rows.slice(0, 2).map((row) => [row.sceneId, row.images]), [[scenes[0].id, 11], [scenes[1].id, 2]]);
  const created = plan.rows[2];
  assert.equal(created.title, 'Pre-Chorus');
  assert.equal(created.lyricsChange.to, sections[2].lines.map((line) => line.text).join('\n'));
  assert.equal(created.toIndex, 2);
});

test('lirik scene yang berbeda dari bagiannya: update dengan teks lama terlihat; spasi dan baris kosong tidak dihitung', () => {
  const { scenes, music } = fixture();
  scenes[0].lyrics = `  ${scenes[0].lyrics.replace('\n', '\n\n')}  \n`;
  scenes[1].lyrics = scenes[1].lyrics.replace('ikat sepatu', 'berdoa dulu');
  const plan = planArrangement(scenes, music.lyrics.sections);
  assert.deepEqual(actions(plan).slice(0, 2), ['keep', 'update']);
  assert.equal(plan.rows[1].lyricsChange.from, scenes[1].lyrics);
  assert.match(plan.rows[1].lyricsChange.to, /ikat sepatu/);
  assert.equal(plan.rows[1].titleChange, null);
  assert.equal(plan.changeCount, 11);
});

test('judul hanya diganti bila kosong atau "Scene baru"; judul ketikan Ay tidak ditimpa', () => {
  const { scenes, music } = fixture();
  scenes[0].title = 'Scene baru';
  scenes[1].title = 'Pembuka pagi';
  const plan = planArrangement(scenes, music.lyrics.sections);
  assert.deepEqual(plan.rows[0].titleChange, { from: 'Scene baru', to: 'Intro' });
  assert.equal(plan.rows[0].action, 'update');
  assert.equal(plan.rows[1].action, 'keep');
  assert.equal(plan.rows[1].title, 'Pembuka pagi');
});

test('urutan: scene bertaut mengikuti lirik, scene tanpa bagian tetap menempel di bawah scene di atasnya', () => {
  const { scenes, music } = fixture();
  const [intro, verse] = scenes;
  const top = emptyScene('sc_aaaaaaaaaaa1', 'Pembuka');
  top.note = 'logo sekolah';
  const insert = emptyScene('sc_aaaaaaaaaaa2', 'Sisipan');
  insert.panels = [{ images: [{ id: 'x' }], job: null, prompt: '' }];
  // Verse 1 di atas Intro, sisipan menempel di bawah Verse 1.
  const plan = planArrangement([top, verse, insert, intro], music.lyrics.sections);
  assert.deepEqual(plan.rows.slice(0, 4).map((row) => row.sceneId), [top.id, intro.id, verse.id, insert.id]);
  assert.deepEqual(actions(plan).slice(0, 4), ['orphan', 'move', 'move', 'orphan']);
  assert.equal(plan.rows[0].offerDelete, false, 'scene bercatatan bukan scene kosong');
  assert.equal(plan.rows[3].offerDelete, false, 'scene bergambar tidak pernah ditawarkan hapus');
});

test('scene tanpa bagian yang benar-benar kosong ditawarkan hapus; yang berisi tidak', () => {
  const { scenes, music } = fixture();
  const sections = music.lyrics.sections.filter((section) => section.label !== 'Verse 1');
  const empty = emptyScene('sc_aaaaaaaaaaa3');
  empty.panels = [{ images: [], job: null, prompt: '  ' }];
  const plan = planArrangement([...scenes, empty], sections);
  const verse = plan.rows.find((row) => row.sceneId === scenes[1].id);
  assert.equal(verse.action, 'orphan');
  assert.equal(verse.offerDelete, false);
  assert.equal(plan.rows.find((row) => row.sceneId === empty.id).offerDelete, true);
  for (const field of ['concept', 'lyrics', 'note', 'styleOverride']) {
    assert.equal(planArrangement([{ ...empty, [field]: 'isi' }], sections).rows[0].offerDelete, false, field);
  }
  assert.equal(planArrangement([{ ...empty, draft: { id: 'df' } }], sections).rows[0].offerDelete, false);
  assert.equal(planArrangement([{ ...empty, clips: [{}] }], sections).rows[0].offerDelete, false);
});

test('job aktif: scene yang perlu diubah menjadi busy dan tidak membawa perubahan', () => {
  const { scenes, music } = fixture();
  scenes[1].lyrics = 'lirik lama';
  const plan = planArrangement(scenes, music.lyrics.sections, (scene) => scene.id === scenes[1].id);
  assert.equal(plan.rows[1].action, 'busy');
  assert.equal(plan.rows[1].lyricsChange, null);
  assert.equal(plan.changeCount, 10);
});

test('tautan ganda dan tautan ke scene yang sudah tidak ada dianggap belum punya scene', () => {
  const { scenes, music } = fixture();
  const sections = structuredClone(music.lyrics.sections);
  sections[2].fromSceneId = scenes[0].id; // Pre-Chorus menunjuk Intro juga
  sections[3].fromSceneId = 'sc_ffffffffffff';
  const plan = planArrangement(scenes, sections);
  assert.equal(plan.rows[0].sceneId, scenes[0].id);
  assert.deepEqual(actions(plan).slice(2, 4), ['create', 'create']);
  assert.equal(count(plan, 'create'), 10);
});

test('lirik bagian lebih panjang dari batas scene tidak ditulis dan tidak dipotong', () => {
  const { scenes, music } = fixture();
  const sections = structuredClone(music.lyrics.sections);
  sections[2].lines = Array.from({ length: 20 }, (_, i) => ({ text: `${i} ${'x'.repeat(250)}` }));
  const plan = planArrangement(scenes, sections);
  assert.equal(plan.rows[2].action, 'create');
  assert.equal(plan.rows[2].lyricsTooLong, true);
  assert.equal(plan.rows[2].lyricsChange, null);
  assert.ok(sections[2].lines.map((line) => line.text).join('\n').length > SCENE_LYRICS_MAX);
});

test('masukan tidak diubah; sidik berubah hanya oleh isi yang menentukan rencana', () => {
  const { scenes, music } = fixture();
  const before = structuredClone([scenes, music.lyrics.sections]);
  const fingerprint = arrangementFingerprint(scenes, music.lyrics.sections);
  planArrangement(scenes, music.lyrics.sections);
  assert.deepEqual([scenes, music.lyrics.sections], before);
  scenes[0].panels[0].prompt = 'prompt baru';
  assert.equal(arrangementFingerprint(scenes, music.lyrics.sections), fingerprint);
  scenes[0].lyrics += '\nbaris';
  assert.notEqual(arrangementFingerprint(scenes, music.lyrics.sections), fingerprint);
  assert.equal(hasWork(scenes[0]), true);
});
