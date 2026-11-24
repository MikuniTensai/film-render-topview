import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPanelId, stepPanel, stripSlots } from '../public/js/strip.js';

const panel = (id, extra = {}) => ({ id, images: [], job: null, ...extra });

const scenes = [
  { id: 'sc_a', panels: [panel('pn_1')] },
  { id: 'sc_b', panels: [panel('pn_2'), panel('pn_3', { job: { status: 'failed' } }), panel('pn_4')] },
  { id: 'sc_c', panels: [] },
  { id: 'sc_d', panels: [panel('pn_5', { images: [{ id: 'img_1' }] })] },
];

test('strip: satu slot per panel dalam urutan scene, nomor bertingkat hanya untuk scene berpanel banyak', () => {
  const slots = stripSlots(scenes);
  assert.deepEqual(
    slots.map((slot) => [slot.panel.id, slot.num, slot.scene.id]),
    [
      ['pn_1', '01', 'sc_a'],
      ['pn_2', '02.1', 'sc_b'],
      ['pn_3', '02.2', 'sc_b'],
      ['pn_4', '02.3', 'sc_b'],
      ['pn_5', '04', 'sc_d'],
    ],
  );
  assert.deepEqual(stripSlots([]), []);
});

test('bawaan: panel bergambar pertama, lalu panel gagal pertama, lalu panel pertama', () => {
  assert.equal(defaultPanelId(scenes), 'pn_5');
  const noImages = scenes.slice(0, 3);
  assert.equal(defaultPanelId(noImages), 'pn_3');
  assert.equal(defaultPanelId([{ id: 'sc_x', panels: [panel('pn_9'), panel('pn_10')] }]), 'pn_9');
  assert.equal(defaultPanelId([{ id: 'sc_c', panels: [] }]), null);
  assert.equal(defaultPanelId([]), null);
});

test('sebelumnya dan berikutnya melingkar di ujung strip', () => {
  const slots = stripSlots(scenes);
  assert.equal(stepPanel(slots, 'pn_2', 1), 'pn_3');
  assert.equal(stepPanel(slots, 'pn_2', -1), 'pn_1');
  assert.equal(stepPanel(slots, 'pn_5', 1), 'pn_1');
  assert.equal(stepPanel(slots, 'pn_1', -1), 'pn_5');
});

test('panel yang hilang dari strip kembali ke slot pertama; strip kosong tidak memilih apa pun', () => {
  const slots = stripSlots(scenes);
  assert.equal(stepPanel(slots, 'pn_hilang', 1), 'pn_1');
  assert.equal(stepPanel(slots, null, -1), 'pn_1');
  assert.equal(stepPanel([], 'pn_1', 1), null);
});
