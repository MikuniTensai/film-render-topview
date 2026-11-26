// Perkiraan waktu per bagian di langkah Lirik (public/js/musik.js, kontrak-musik.md bagian 12). Tanpa browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { activeRange, defaultBars, estimateTimes, formatSec, lineBars, syllables, tempoFromStyles, tempoInUse } from '../public/js/musik.js';

const section = (label, lines, id = `ls_${label}`) => ({ id, label, fromSceneId: null, lines: lines.map((text) => ({ text })) });
const music = (sections, { tempo = null, bars = {}, styles = '' } = {}) => ({
  lyrics: { sections },
  timing: { tempo, bars },
  draft: { styles },
  tracks: [],
  activeTrackId: null,
});

test('suku kata: kelompok vokal per kata, huruf yang dieja dihitung satu', () => {
  assert.equal(syllables('Pagi datang, ikat sepatu'), 9);
  assert.equal(syllables('B! P! A! (hey!)'), 4);
  assert.equal(syllables('Pegang key-nya, buka box-nya'), 8);
  assert.equal(syllables(''), 0);
});

test('bar per baris: sampai 8 suku kata satu bar, tiap 8 berikutnya tambah satu', () => {
  assert.equal(lineBars('Level up, level up'), 1);
  assert.equal(lineBars('Pegang key-nya, buka box-nya'), 1);
  assert.equal(lineBars('Pagi datang, ikat sepatu'), 2);
  assert.equal(lineBars('satu dua tiga empat lima enam tujuh delapan sembilan'), 3);
});

test('bar bawaan bagian: Intro dan Outro ditambah 4, break minimal 16, kosong 8, dibulatkan ke kelipatan 4', () => {
  const chant = ['Level up', 'Level up', 'Level up', 'Level up'];
  assert.equal(defaultBars(section('Chorus', chant)), 4);
  assert.equal(defaultBars(section('Intro', chant)), 8);
  assert.equal(defaultBars(section('Outro', chant.slice(0, 3))), 8);
  assert.equal(defaultBars(section('Dance Break', chant)), 16);
  assert.equal(defaultBars(section('Instrumental', [])), 16);
  assert.equal(defaultBars(section('Jembatan', [])), 8);
  assert.equal(defaultBars(section('Verse 1', ['Pagi datang, ikat sepatu', 'Satu dua'])), 4);
  assert.equal(defaultBars(section('Verse 1', ['Pagi datang, ikat sepatu', 'Pagi datang, ikat sepatu', 'Satu dua'])), 8);
  // "Introduction" bukan kata "intro" yang berdiri sendiri.
  assert.equal(defaultBars(section('Introduction', chant)), 4);
});

test('tempo: isian, lalu BPM di style lagu, lalu bawaan 124; angka di luar 40 sampai 240 diabaikan', () => {
  assert.equal(tempoFromStyles('K-pop, tempo 124 BPM, ceria'), 124);
  assert.equal(tempoFromStyles('128bpm'), 128);
  assert.equal(tempoFromStyles('999 BPM'), null);
  assert.equal(tempoFromStyles(''), null);
  assert.deepEqual(tempoInUse(music([], { tempo: 100, styles: '120 BPM' })), { bpm: 100, source: 'isian' });
  assert.deepEqual(tempoInUse(music([], { styles: '120 BPM' })), { bpm: 120, source: 'style' });
  assert.deepEqual(tempoInUse(music([])), { bpm: 124, source: 'bawaan' });
  assert.deepEqual(tempoInUse({ lyrics: { sections: [] }, draft: { styles: '' } }), { bpm: 124, source: 'bawaan' }, 'data tanpa timing');
});

test('estimateTimes: berurutan, bagian yang diulang dihitung masing-masing, bar ubahan Ay dipakai', () => {
  const chorus = ['Great to grow', 'Level up', 'Naik lagi', 'Kita go'];
  const sections = [section('Chorus', chorus), section('Verse', ['Pagi datang, ikat sepatu', 'Pagi datang, ikat sepatu']), section('Chorus 2', chorus), section('Outro', [])];
  const result = estimateTimes(music(sections, { tempo: 120, bars: { 'ls_Chorus 2': 6 } }));
  assert.equal(result.barSec, 2);
  assert.deepEqual(
    result.rows.map((row) => [row.label, row.bars, row.custom, row.startSec, row.endSec]),
    [
      ['Chorus', 4, false, 0, 8],
      ['Verse', 4, false, 8, 16],
      ['Chorus 2', 6, true, 16, 28],
      // Outro tanpa baris: hanya 4 bar penutup.
      ['Outro', 4, false, 28, 36],
    ],
  );
  assert.equal(result.totalBars, 18);
  assert.equal(formatSec(result.totalSec), '0:36');
  // Bagian baru yang belum punya id selalu memakai bawaan.
  assert.equal(estimateTimes(music([{ ...section('Chorus', chorus), id: undefined }], { bars: { undefined: 99 } })).rows[0].bars, 4);
});

test('formatSec membulatkan ke detik terdekat', () => {
  assert.equal(formatSec(0), '0:00');
  assert.equal(formatSec(59.6), '1:00');
  assert.equal(formatSec(209.03), '3:29');
});

test('activeRange: rentang scene asal bagian di lagu aktif saja', () => {
  const data = { ...music([]), activeTrackId: 'mt_a', tracks: [{ id: 'mt_a', ranges: { sc_1: { startMs: 0, endMs: 4000 } } }] };
  assert.deepEqual(activeRange(data, { fromSceneId: 'sc_1' }), { startMs: 0, endMs: 4000 });
  assert.equal(activeRange(data, { fromSceneId: 'sc_2' }), null);
  assert.equal(activeRange({ ...data, activeTrackId: null }, { fromSceneId: 'sc_1' }), null);
});

test('lirik Great To Grow (12 bagian, 67 baris) di 124 BPM: 108 bar, 3:29', () => {
  const text = fs.readFileSync(new URL('./fixtures/lirik-gtg.txt', import.meta.url), 'utf8');
  const sections = text.split(/\n(?=\[)/).map((block, i) => {
    const [label, ...lines] = block.trim().split('\n');
    return section(label.slice(1, -1), lines.filter((line) => line.trim()), `ls_${i}`);
  });
  const result = estimateTimes(music(sections));
  assert.deepEqual(
    result.rows.map((row) => `${row.label} ${row.bars} ${formatSec(row.startSec)}-${formatSec(row.endSec)}`),
    [
      'Intro 8 0:00-0:15',
      'Verse 1 8 0:15-0:31',
      'Pre-Chorus 8 0:31-0:46',
      'Chorus 8 0:46-1:02',
      'Post-Chorus 4 1:02-1:10',
      'Verse 2 16 1:10-1:41',
      'Pre-Chorus 2 8 1:41-1:56',
      'Chorus 2 8 1:56-2:12',
      'Bridge 8 2:12-2:27',
      'Dance Break 16 2:27-2:58',
      'Final Chorus 8 2:58-3:14',
      'Outro 8 3:14-3:29',
    ],
  );
  assert.equal(result.totalBars, 108);
});
