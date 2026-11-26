// Waktu scene di Daftar scene (docs/kontrak-scene-lagu.md bagian 4) dan catatan "lirik berubah", fungsi klien murni.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeChangeCount, pendingArrangement, pendingText, sceneTimes, timeText } from '../public/js/scene-lagu.js';
import { ayArrangeV9 } from './fixtures/scene-lagu.mjs';

// Rencana RENCANA-SCENE-LAGU tabel 1.3: 145 BPM, 128 bar, total 3:32.
const TABLE = [
  ['Intro', '0:00 - 0:13'],
  ['Verse 1', '0:13 - 0:26'],
  ['Pre-Chorus', '0:26 - 0:40'],
  ['Chorus', '0:40 - 1:00'],
  ['Post-Chorus', '1:00 - 1:06'],
  ['Verse 2', '1:06 - 1:33'],
  ['Pre-Chorus 2', '1:33 - 1:46'],
  ['Chorus 2', '1:46 - 2:06'],
  ['Bridge', '2:06 - 2:26'],
  ['Dance Break', '2:26 - 2:52'],
  ['Final Chorus', '2:52 - 3:12'],
  ['Outro', '3:12 - 3:32'],
];

// Bar per bagian yang dihitung estimateTimes dari lirik Ay 26 Nov (tabel 1.3). Lirik fixture lebih lama dari lirik Ay, jadi
// barnya diisi sebagai ubahan; perkiraan bar dari lirik sudah diuji di musik-waktu.test.mjs. Data Ay asli dicek di uji browser.
const AY_BARS = [8, 8, 8, 12, 4, 16, 8, 12, 12, 16, 12, 12];

/** Fixture sesudah disusun: satu scene per bagian, urut lagu. */
function arranged() {
  const project = ayArrangeV9('pr_5b5b5b5b5b5b');
  const { sections } = project.music.lyrics;
  project.music.timing.bars = Object.fromEntries(sections.map((section, index) => [section.id, AY_BARS[index]]));
  const scenes = sections.map((section, index) => {
    const scene = project.scenes.find((item) => item.id === section.fromSceneId) || { id: `sc_f${String(index).padStart(11, '0')}`, title: section.label, lyrics: '', panels: [], clips: [] };
    section.fromSceneId = scene.id;
    scene.lyrics = section.lines.map((line) => line.text).join('\n');
    return scene;
  });
  return { scenes, music: project.music };
}

test('tanpa lagu: m:ss tiap scene sama dengan tabel 1.3, berlabel perkiraan', () => {
  const { scenes, music } = arranged();
  const times = sceneTimes(scenes, music);
  assert.deepEqual(scenes.map((scene) => [scene.title, timeText(times.get(scene.id))]), TABLE.map(([label, span]) => [label, `${span} · perkiraan`]));
  assert.ok(scenes.every((scene) => times.get(scene.id).noTrack));
});

test('lagu aktif 2:00: perkiraan diskalakan, bagian terakhir berakhir di 2:00', () => {
  const { scenes, music } = arranged();
  music.tracks = [{ id: 'mt_000000000001', durationSec: 120, ranges: {} }];
  music.activeTrackId = 'mt_000000000001';
  const times = sceneTimes(scenes, music);
  const last = times.get(scenes.at(-1).id);
  assert.equal(last.endSec, 120);
  assert.equal(timeText(times.get(scenes[0].id)).split(' - ')[0], '0:00');
  assert.match(timeText(last), /- 2:00 · perkiraan$/);
  assert.equal(last.noTrack, false);
  // Lagu bukan aktif tidak dipakai.
  music.activeTrackId = null;
  assert.match(timeText(sceneTimes(scenes, music).get(scenes.at(-1).id)), /- 3:32 · perkiraan$/);
});

test('rentang tersimpan di lagu aktif menang dan tampil tanpa label; scene tanpa bagian ditandai', () => {
  const { scenes, music } = arranged();
  const extra = { id: 'sc_eeeeeeeeeeee', title: 'Sisipan', lyrics: '', panels: [], clips: [] };
  music.tracks = [{ id: 'mt_000000000001', durationSec: 120, ranges: { [scenes[1].id]: { startMs: 12400, endMs: 25000 } } }];
  music.activeTrackId = 'mt_000000000001';
  const times = sceneTimes([...scenes, extra], music);
  assert.equal(timeText(times.get(scenes[1].id)), '0:12 - 0:25');
  assert.equal(times.get(scenes[1].id).kind, 'ditandai');
  assert.equal(timeText(times.get(extra.id)), 'tanpa bagian lirik');
  // Tempo berubah: rentang yang ditandai tidak ikut berubah.
  music.timing.tempo = 100;
  assert.equal(timeText(sceneTimes(scenes, music).get(scenes[1].id)), '0:12 - 0:25');
});

test('catatan susun: bagian tanpa scene, lirik berbeda, urutan berbeda; nol sesudah tersusun', () => {
  const project = ayArrangeV9('pr_5b5b5b5b5b5b');
  const { sections } = project.music.lyrics;
  assert.deepEqual(pendingArrangement(project.scenes, sections), { missing: 10, lyricsChanged: 0, outOfOrder: false, any: true });
  assert.equal(pendingText(pendingArrangement(project.scenes, sections)), '10 bagian lirik belum punya scene.');
  const [intro, verse] = project.scenes;
  verse.lyrics = 'lain';
  const swapped = pendingArrangement([verse, intro], sections);
  assert.deepEqual([swapped.lyricsChanged, swapped.outOfOrder], [1, true]);
  assert.equal(pendingText(swapped), '10 bagian lirik belum punya scene. Lirik 1 scene beda dari bagiannya. Urutan scene beda dari urutan lirik.');
  const { scenes, music } = arranged();
  assert.equal(pendingArrangement(scenes, music.lyrics.sections).any, false);
  assert.equal(pendingArrangement([], []).any, false);
});

test('hitungan perubahan mengikuti centang samakan lirik dan hapus', () => {
  const rows = [
    { action: 'create' },
    { action: 'move' },
    { action: 'keep' },
    { action: 'orphan' },
    { action: 'busy' },
    { action: 'update', sceneId: 'a', moved: false, titleChange: null, lyricsChange: { from: '', to: 'x' } },
    { action: 'update', sceneId: 'b', moved: true, titleChange: null, lyricsChange: { from: '', to: 'x' } },
  ];
  assert.equal(arrangeChangeCount(rows, new Set(), new Set()), 4);
  assert.equal(arrangeChangeCount(rows, new Set(['a', 'b']), new Set(['c'])), 4);
});
