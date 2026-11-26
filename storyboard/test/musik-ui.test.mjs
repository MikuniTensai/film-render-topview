// Helper tab Musik (public/js/musik.js) dan ringkasan klip dengan durasi lagu aktif (MU9). Tanpa browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  characterLines,
  formatMs,
  lyricsCounts,
  lyricsProblem,
  peaks,
  plainLyrics,
  sameSingersAsPrevious,
  sectionMeta,
  singerNames,
  singersForSection,
  songSeconds,
  stepNotes,
  withLineSingers,
} from '../public/js/musik.js';
import { summarizeDurations } from '../public/js/video-summary.js';

const chars = [
  { id: 'as_a', name: 'Afris' },
  { id: 'as_v', name: 'Vinka' },
];
const section = (singers, lines) => ({ id: 'ls_1', label: 'Verse 1', singers, lines: lines.map(([text, s = null]) => ({ text, singers: s })) });

test('formatMs menulis menit, detik, dan sepersepuluh detik', () => {
  assert.equal(formatMs(0), '0:00,0');
  assert.equal(formatMs(65_440), '1:05,4');
  assert.equal(formatMs(179_960), '3:00,0');
});

test('singerNames: Semua, nama urut aset, kosong', () => {
  assert.equal(singerNames(['semua', 'as_a'], chars), 'Semua');
  assert.equal(singerNames(['as_v', 'as_a'], chars), 'Afris, Vinka');
  assert.equal(singerNames(['as_hilang'], chars), '');
});

test('hitungan lirik dan baris tanpa penyanyi', () => {
  const sections = [section(['as_a'], [['satu'], ['dua']]), { ...section([], [['tiga'], ['empat', ['as_v']]]), label: 'Chorus' }];
  assert.equal(plainLyrics(sections), '[Verse 1]\nsatu\ndua\n\n[Chorus]\ntiga\nempat');
  assert.deepEqual(lyricsCounts(sections), { parts: 2, lines: 4, plain: plainLyrics(sections).length, noSinger: 1, noSingerLabels: ['Chorus'] });
  assert.deepEqual(lyricsCounts([]), { parts: 0, lines: 0, plain: 0, noSinger: 0, noSingerLabels: [] });
});

test('lyricsProblem menahan baris kosong dan terlalu panjang', () => {
  assert.equal(lyricsProblem([section([], [['ok']])]), null);
  assert.deepEqual(lyricsProblem([section([], [['ok'], ['  ']])]).li, 1);
  assert.match(lyricsProblem([section([], [['x'.repeat(301)]])]).text, /300/);
});

test('withLineSingers: pengecualian baris, kembali ke bagian, dan mengosongkan satu baris', () => {
  const base = section(['as_a'], [['satu'], ['dua'], ['tiga']]);
  const vinka = withLineSingers(base, 1, ['as_v']);
  assert.deepEqual(vinka.lines.map((line) => line.singers), [null, ['as_v'], null]);
  assert.deepEqual(withLineSingers(vinka, 1, ['as_a']).lines[1].singers, null);
  const none = withLineSingers(base, 0, []);
  assert.deepEqual(none.singers, []);
  assert.deepEqual(none.lines.map((line) => line.singers), [null, ['as_a'], ['as_a']]);
  // Baris yang dikosongkan saat bagian tanpa penyanyi tetap null (server menolak daftar kosong).
  assert.equal(withLineSingers(section([], [['a', ['as_v']]]), 0, []).lines[0].singers, null);
});

test('singersForSection memindah penyanyi baris ke bagian', () => {
  const result = singersForSection(section(['as_a'], [['satu', ['as_v']], ['dua']]), 0);
  assert.deepEqual(result.singers, ['as_v']);
  assert.deepEqual(result.lines.map((line) => line.singers), [null, null]);
});

test('sectionMeta, nama berulang, dan baris per karakter', () => {
  const s = section(['as_a'], [['satu'], ['dua'], ['tiga', ['semua']]]);
  assert.equal(sectionMeta(s, chars), '3 baris · Semua; solo Afris');
  assert.equal(sectionMeta(section([], [['x']]), chars), '1 baris · belum ada penyanyi');
  assert.equal(sameSingersAsPrevious(s, 1), true);
  assert.equal(sameSingersAsPrevious(s, 2), false);
  assert.equal(characterLines([s], 'as_a'), '2 baris sendiri atau berdua, 1 baris Semua');
  assert.equal(characterLines([s], 'as_x'), '1 baris Semua');
});

test('stepNotes membaca kunci, lagu aktif, dan lagu usang', () => {
  const lyrics = { sections: [section([], [['a']])], lockedAt: '2026-11-25T00:00:00Z', sha: 'baru' };
  const music = { lyrics, tracks: [{ id: 'mt_1', title: 'Versi 1', lyricsSha: 'lama' }], activeTrackId: 'mt_1' };
  assert.deepEqual(stepNotes(music), { lirik: 'Terkunci', lagu: 'Aktif: Versi 1 (usang)', waktu: 'Belum ada scene dari lirik', rakit: 'Belum tersedia' });
  // Langkah Waktu (SL4): hitungan bagian bertaut yang sudah punya rentang di lagu aktif.
  const linked = { ...music, lyrics: { ...lyrics, sections: [{ ...lyrics.sections[0], fromSceneId: 'sc_1' }, { ...lyrics.sections[0], fromSceneId: 'sc_2' }] } };
  linked.tracks = [{ ...music.tracks[0], ranges: { sc_1: { startMs: 0, endMs: 10 } } }];
  assert.equal(stepNotes(linked).waktu, '1 dari 2 bagian tersimpan');
  assert.equal(stepNotes({ ...linked, activeTrackId: null }).waktu, 'Menunggu lagu aktif');
  assert.equal(stepNotes({ lyrics: { sections: [], lockedAt: null, sha: null }, tracks: [], activeTrackId: null }).lirik, 'Lirik masih kosong');
});

test('ringkasan klip memakai durasi lagu aktif dari GET /music, cadangannya isian Pengaturan', () => {
  const settings = { songDurationSec: 180, videoModel: null };
  assert.equal(songSeconds({ data: { activeTrackId: 'mt_1' }, songDurationSec: 201.5 }, settings), 201.5);
  assert.equal(songSeconds({ data: { activeTrackId: null }, songDurationSec: 180 }, settings), 180);
  assert.equal(songSeconds({ data: null, songDurationSec: null }, { songDurationSec: null }), null);
  const project = { settings, scenes: [] };
  assert.equal(summarizeDurations(project, [], {}, 201.5).song, 201.5);
  assert.equal(summarizeDurations(project).song, 180);
});

test('peaks: puncak ternormalisasi per potongan', () => {
  assert.deepEqual(peaks(Float32Array.from([0, 0.5, -1, 0.25]), 2), [0.5, 1]);
  assert.deepEqual(peaks(new Float32Array(0), 3), [0, 0, 0]);
});
