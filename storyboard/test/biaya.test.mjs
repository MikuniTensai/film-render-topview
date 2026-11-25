// Keputusan Ay 25: fungsi murni biaya generate (perkiraan, pencocokan log kredit, peringatan, total).
// Alur lewat server ada di biaya-api.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchCreditLog, readEstimate } from '../server/topview.mjs';
import { CODEX_QUOTA, NOT_RECORDED, ORDINARY_CREDIT, costLines, creditNotice, projectCost } from '../public/js/biaya.js';

test('readEstimate: angka dan tanda Unlimited apa adanya, yang tidak dikirim tetap null', () => {
  assert.deepEqual(readEstimate({ estimatedCredits: 0.3, estimatedPayableCredits: 0.2, billingMode: 'estimated' }), {
    credits: 0.2,
    estimatedCredits: 0.3,
    estimatedPayableCredits: 0.2,
    unlimitedAvailable: null,
    unlimitedApplied: null,
    postpaid: false,
  });
  const unlimited = readEstimate({ estimatedCredits: 1, estimatedPayableCredits: 0, unlimitedAvailable: 'true', unlimitedApplied: true });
  assert.deepEqual([unlimited.credits, unlimited.unlimitedAvailable, unlimited.unlimitedApplied], [0, true, true]);
  assert.equal(readEstimate({ billingMode: 'postpaid' }).credits, null);
  assert.equal(readEstimate({ billingMode: 'postpaid' }).postpaid, true);
});

test('matchCreditLog: satu baris dengan taskId persis = terkonfirmasi, selain itu tidak ditebak', () => {
  const row = { id: 'log_1', taskId: 'task_99', credit: -0.2 };
  assert.deepEqual(matchCreditLog({ records: [row, { id: 'log_2', taskId: 'task_98', credit: -45 }] }, 'task_99'), {
    status: 'confirmed',
    credits: 0.2,
    fields: ['id', 'taskId', 'credit'],
  });
  // Field taskId bernama lain tetap cocok selama nilainya persis sama.
  assert.equal(matchCreditLog({ list: [{ bizNo: 1234567, amount: 2.8 }] }, '1234567').credits, 2.8);
  assert.equal(matchCreditLog({ records: [row, { ...row, id: 'log_1b' }] }, 'task_99').status, 'unconfirmed');
  assert.equal(matchCreditLog({ records: [{ taskId: 'task_99', note: 'x' }] }, 'task_99').reason, 'Baris log kredit ditemukan, tapi angka potongannya tidak terbaca.');
  assert.equal(matchCreditLog({ records: [row] }, 'task_1').status, 'unconfirmed');
  // taskId pendek tidak dicocokkan: bisa kebetulan sama dengan angka lain.
  assert.equal(matchCreditLog({ records: [{ taskId: '12', credit: 12 }] }, '12').status, 'unconfirmed');
  assert.equal(matchCreditLog(null, 'task_99').status, 'unconfirmed');
  const full = { records: Array.from({ length: 100 }, (_, index) => ({ taskId: `task_x${index}`, credit: 1 })) };
  assert.match(matchCreditLog(full, 'task_99').reason, /lebih dari 100 baris/);
});

test('creditNotice: kredit biasa secara bawaan, Unlimited hanya bila perkiraan Topview menyatakannya', () => {
  const plain = [{ costEstimate: { credits: 0.2, unlimitedApplied: null } }];
  assert.deepEqual(creditNotice(plain, 0.2, 10), [ORDINARY_CREDIT, 'Perkiraan potongan 0,2 kredit, saldo sesudahnya 9,8 kredit.']);
  assert.equal(ORDINARY_CREDIT, 'Generate dari NiteMovie memakai kredit biasa, bukan Unlimited.');
  // unlimitedAvailable saja tidak cukup untuk menyebut Unlimited.
  assert.equal(creditNotice([{ costEstimate: { credits: 0.2, unlimitedAvailable: true } }], 0.2, 10)[0], ORDINARY_CREDIT);
  const applied = { costEstimate: { credits: 0, unlimitedApplied: true } };
  assert.equal(creditNotice([applied], 0, 10)[0], 'Perkiraan Topview menyatakan mode Unlimited berlaku untuk pesanan ini.');
  assert.deepEqual(creditNotice([applied, ...plain], 0.2, 10).slice(0, 2), [ORDINARY_CREDIT, 'Perkiraan Topview menyatakan Unlimited berlaku untuk 1 dari 2 pesanan.']);
});

test('costLines dan projectCost: rekaman lama tampil "tidak tercatat", total proyek dari rekaman', () => {
  assert.equal(costLines(undefined).estimate, NOT_RECORDED);
  assert.equal(NOT_RECORDED, 'Biaya tidak tercatat (dibuat sebelum pencatatan)');
  const confirmed = { estimate: { credits: 0.2, estimatedCredits: 0.2 }, actual: { status: 'confirmed', credits: 0.2 } };
  assert.deepEqual(costLines(confirmed), { estimate: 'Perkiraan 0,2 kredit, kredit biasa', actual: 'Potongan nyata 0,2 kredit (log kredit Topview)', reason: null });
  const open = { estimate: null, actual: { status: 'unconfirmed', reason: 'Tidak ada baris.' } };
  assert.deepEqual(costLines(open), { estimate: 'Perkiraan tidak tercatat (dikirim tanpa dialog konfirmasi)', actual: 'Potongan nyata belum terkonfirmasi', reason: 'Tidak ada baris.' });
  const summary = projectCost({
    scenes: [
      { panels: [{ images: [{ cost: confirmed }, {}] }], clips: [{ videos: [{ cost: { estimate: { credits: 2.8 }, actual: { status: 'unconfirmed' } } }] }] },
    ],
  });
  assert.deepEqual(summary, { orders: 3, estimated: 3, estimatedCount: 2, confirmed: 0.2, confirmedCount: 1, unconfirmedCount: 1, unrecordedCount: 1, codexCount: 0 });
});

test('gambar Codex: biaya tercatat "jatah Codex", tidak masuk hitungan kredit', () => {
  const codex = { quota: 'codex', estimate: null, actual: null };
  assert.deepEqual(costLines(codex), { estimate: CODEX_QUOTA, actual: null, reason: null });
  const summary = projectCost({ scenes: [{ panels: [{ images: [{ cost: codex }, { cost: { estimate: { credits: 0.2 }, actual: { status: 'unconfirmed' } } }] }], clips: [] }] });
  assert.deepEqual(summary, { orders: 2, estimated: 0.2, estimatedCount: 1, confirmed: 0, confirmedCount: 0, unconfirmedCount: 1, unrecordedCount: 0, codexCount: 1 });
});
