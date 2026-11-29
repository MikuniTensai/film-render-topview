// Pindah varian lembar dengan panah di dialog Gambar (docs/kontrak-sub-adegan.md bagian 13.4): urutan nomor varian,
// varian gagal atau belum jadi dilewati, berhenti di ujung, dan kelompok lain tidak tercampur. Fungsi murni, tanpa server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { variantNav, variantNavText } from '../public/js/versi.js';

const variant = (id, batchId, index, total, extra = {}) => ({ id, file: `${id}.png`, variantOf: { batchId, index, total, ...extra } });

// Kelompok A 4 varian: varian 2 gagal. Kelompok B lama 2 varian. Satu gambar biasa. Urutan images sengaja acak.
const A4 = variant('a4', 'vb_a', 4, 4);
const A1 = variant('a1', 'vb_a', 1, 4);
const A3 = variant('a3', 'vb_a', 3, 4);
const B1 = variant('b1', 'vb_b', 1, 2, { directed: true });
const B2 = variant('b2', 'vb_b', 2, 2, { directed: true });
const PLAIN = { id: 'biasa', file: 'biasa.png' };
const panel = {
  images: [B1, A4, PLAIN, A1, B2, A3],
  variants: { batchId: 'vb_a', total: 4, done: [1, 3, 4], failed: [{ index: 2, error: 'Topview menolak' }], cancelled: false },
};

const ids = (nav) => [nav.prev?.id ?? null, nav.next?.id ?? null];

test('gambar biasa tidak punya navigasi varian', () => {
  assert.equal(variantNav(panel, PLAIN), null);
  assert.equal(variantNav(panel, null), null);
});

test('urut nomor varian dan varian gagal dilewati', () => {
  assert.deepEqual(ids(variantNav(panel, A1)), [null, 'a3']);
  assert.deepEqual(ids(variantNav(panel, A3)), ['a1', 'a4']);
  const nav = variantNav(panel, A3);
  assert.equal(nav.position, 2);
  assert.equal(nav.count, 3);
});

test('berhenti di ujung, tidak berputar', () => {
  assert.equal(variantNav(panel, A1).prev, null);
  assert.equal(variantNav(panel, A4).next, null);
  assert.equal(variantNav(panel, A4).prev.id, 'a3');
});

test('kelompok lain tidak tercampur', () => {
  const nav = variantNav(panel, B1);
  assert.deepEqual(ids(nav), [null, 'b2']);
  assert.equal(nav.group.batchId, 'vb_b');
  assert.equal(nav.count, 2);
  assert.equal(variantNav(panel, B2).next, null);
});

test('varian yang masih berjalan atau menunggu belum ikut', () => {
  const running = {
    images: [A1],
    variants: { batchId: 'vb_a', total: 4, done: [1], failed: [], cancelled: false },
    job: { status: 'running', variant: { batchId: 'vb_a', index: 2 } },
  };
  const nav = variantNav(running, A1);
  assert.deepEqual(ids(nav), [null, null]);
  assert.equal(nav.count, 1);
});

test('gambar varian yang sudah tidak ada di panel tidak punya navigasi', () => {
  assert.equal(variantNav({ images: [A1] }, A3), null);
});

test('teks posisi memakai nomor varian dan menyebut yang bisa dibuka bila ada yang dilewati', () => {
  assert.equal(variantNavText(variantNav(panel, A4), A4), 'Varian 4 dari 4 (3 yang sudah jadi bisa dibuka)');
  assert.equal(variantNavText(variantNav(panel, B2), B2), 'Varian 2 dari 2');
  assert.equal(variantNav(panel, B2).group.directed, true);
  assert.equal(variantNav(panel, A1).group.directed, false);
});
