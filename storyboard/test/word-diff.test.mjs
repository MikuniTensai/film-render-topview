import test from 'node:test';
import assert from 'node:assert/strict';
import { wordDiff } from '../public/js/word-diff.js';

test('beda kata: kata sama tidak ditandai, tambahan dan hapusan ditandai', () => {
  const d = wordDiff('Koridor, kamera rendah', 'Koridor putih, kamera rendah mundur');
  assert.equal(d.marked, true);
  assert.deepEqual(d.before.filter((p) => p.mark).map((p) => p.word), ['Koridor,']);
  assert.deepEqual(d.after.filter((p) => p.mark).map((p) => p.word), ['Koridor', 'putih,', 'mundur']);
});

test('beda kata: baris baru dipertahankan', () => {
  const d = wordDiff('a\nb', 'a\nb\nc');
  assert.equal(d.after.map((p) => p.word + p.space).join(''), 'a\nb\nc');
});

test('beda kata: kurang dari seperempat kata sama berarti tanpa tanda', () => {
  assert.equal(wordDiff('satu dua tiga empat lima', 'satu x y z w').marked, false);
  assert.equal(wordDiff('a b c d', 'a b x y').marked, true);
});

test('beda kata: teks kosong', () => {
  assert.equal(wordDiff('', '').marked, false);
});
