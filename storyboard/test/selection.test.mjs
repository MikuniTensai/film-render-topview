import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSelection } from '../public/js/selection.js';

const scenes = [
  { id: 'sc_a', panels: [{ id: 'pn_1' }] },
  { id: 'sc_b', panels: [{ id: 'pn_2' }, { id: 'pn_3' }] },
  { id: 'sc_c', panels: [] },
];

test('pilihan yang masih ada dipertahankan', () => {
  assert.deepEqual(resolveSelection(scenes, 'sc_b', 'pn_3'), { sceneId: 'sc_b', panelId: 'pn_3' });
});

test('panel terhapus diganti panel pertama scene yang sama', () => {
  assert.deepEqual(resolveSelection(scenes, 'sc_b', 'pn_hilang'), { sceneId: 'sc_b', panelId: 'pn_2' });
});

test('panel milik scene lain tidak dipakai', () => {
  assert.deepEqual(resolveSelection(scenes, 'sc_b', 'pn_1'), { sceneId: 'sc_b', panelId: 'pn_2' });
});

test('scene terhapus diganti scene pertama', () => {
  assert.deepEqual(resolveSelection(scenes, 'sc_hilang', 'pn_3'), { sceneId: 'sc_a', panelId: 'pn_1' });
});

test('scene tanpa panel dan proyek tanpa scene', () => {
  assert.deepEqual(resolveSelection(scenes, 'sc_c', null), { sceneId: 'sc_c', panelId: null });
  assert.deepEqual(resolveSelection([], 'sc_a', 'pn_1'), { sceneId: null, panelId: null });
});
