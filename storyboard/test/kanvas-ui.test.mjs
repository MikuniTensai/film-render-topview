// KN5: logika Rapikan canvas di klien (public/js/kanvas.js). Fungsi murni; rencana dihitung perencana server
// (server/canvas-layout.mjs) dari fixture berbentuk data Ay, jadi bentuk masukan sama dengan jawaban pratinjau.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CANVAS, kanvasAyProject } from './fixtures/kanvas-proyek.mjs';
import { planTidy } from '../server/canvas-layout.mjs';
import { archiveShape, mapSummary, planGroups, stepStates, tidyBusyReason, tidySteps, tidyStatusLine } from '../public/js/kanvas.js';

function ayPlan(extra = []) {
  const { project, nodes } = kanvasAyProject('pr_aaaaaaaaaaaa');
  const state = [...nodes, ...extra].map((node) => ({ ...node, label: node.title ?? null, parentId: node.parentId || null }));
  return { project, plan: planTidy({ project, canvasId: CANVAS, nodes: state }) };
}

test('golongan pratinjau data Ay: angka sama dengan rencana, golongan bernilai 0 tetap ada, tidak dikenal terbuka bila ada', () => {
  const { plan } = ayPlan();
  const groups = planGroups(plan);
  assert.deepEqual(groups.map((group) => [group.key, group.n]), [
    ['scene', 1],
    ['label', 14],
    ['aset', 15],
    ['kartu', 2],
    ['arsip', 31],
    ['lewat', 1],
    ['asing', 0],
  ]);
  const byKey = Object.fromEntries(groups.map((group) => [group.key, group]));
  assert.deepEqual(byKey.scene.items[0], ['01 Intro / Koridor', 'Belum ada di canvas. Diunggah lalu ditaruh di baris 01 Intro.']);
  assert.equal(byKey.scene.items[1][0], '02 Verse 1 sampai 12 Outro (11 scene)');
  assert.deepEqual(byKey.aset.items[0][0], 'Afris: kartu aset, 1 kartu setelan, 1 detail wajah');
  assert.deepEqual(byKey.kartu.items.map((item) => item[0]), ['lila · style', 'Kay · rock hitam']);
  assert.deepEqual(byKey.arsip.items.map((item) => item[0]), [
    '10 node: Versi lama gambar panel',
    '20 node: Detail wajah yang sudah dihapus di NiteMovie',
    '1 gambar lama di dalam kartu',
  ]);
  assert.deepEqual(byKey.lewat.items, [['Aset Gaya MV belum pernah dipasang', 'Aset belum pernah dipasang ke canvas ini; pasang lewat "Pasang ke canvas".']]);
  assert.equal(byKey.asing.open, false);
  assert.deepEqual(byKey.asing.items, [['Tidak ada.', 'Semua node di canvas ini dibuat NiteMovie.']]);
});

test('node tidak dikenal: golongan terbuka, jenis dan yang di dalam area disebut; judul apa adanya sebagai data', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { plan } = ayPlan([
    { id: 'node_ay_1', type: 'image', x: 700, y: 20, width: 480, height: 270, title: evil },
    { id: 'node_ay_2', type: 'text', x: 90000, y: 90000, width: 360, height: 180, title: 'Jauh' },
  ]);
  const asing = planGroups(plan).find((group) => group.key === 'asing');
  assert.equal(asing.n, 2);
  assert.equal(asing.open, true);
  assert.deepEqual(asing.items.map((item) => item[0]), ['1 gambar', '1 teks', evil]);
});

test('langkah jalan: tujuh langkah urut server dengan jumlah dari rencana; keadaan berjalan, gagal, dan selesai', () => {
  const { plan } = ayPlan();
  const steps = tidySteps(plan);
  assert.deepEqual(steps.map((step) => step.key), ['kartu', 'unggah', 'baca', 'arsip', 'pindah', 'label', 'cocokkan']);
  assert.deepEqual(steps.map((step) => step.count), [2, 1, null, 30, 15, 14, null]);
  // Nama langkah server di canvas-tidy.mjs harus sama dengan kunci di klien.
  const server = fs.readFileSync(new URL('../server/canvas-tidy.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...server.matchAll(/progress\('(\w+)'\)/g)].map((match) => match[1]), steps.map((step) => step.key));
  assert.deepEqual(stepStates(steps, { current: 'arsip' }).map((step) => step.word), ['Selesai', 'Selesai', 'Selesai', 'Berjalan', 'Menunggu', 'Menunggu', 'Menunggu']);
  assert.deepEqual(stepStates(steps, { failed: 'pindah' }).map((step) => step.state), ['done', 'done', 'done', 'done', 'fail', 'wait', 'wait']);
  assert.ok(stepStates(steps, { current: 'selesai' }).every((step) => step.state === 'done'));
  assert.deepEqual(tidySteps(null).map((step) => step.count), [null, null, null, null, null, null, null], 'tanpa rencana (dibuka dari jurnal gagal)');
});

test('baris status Pengaturan: belum pernah, ditahan job, gagal, belum sesuai, dikembalikan, terakhir dirapikan', () => {
  const finished = '2026-11-26T07:10:00.000Z';
  assert.equal(tidyStatusLine({ status: null }).kind, 'never');
  assert.equal(tidyStatusLine({ status: null, running: true }).kind, 'run');
  const busy = tidyStatusLine({ status: null, busy: 'gambar panel Intro / Koridor sedang dibuat.' });
  assert.equal(busy.kind, 'busy');
  assert.match(busy.text, /Koridor sedang dibuat\. Node yang sedang dipakai/);
  assert.equal(tidyStatusLine({ status: { journal: { status: 'failed', failedStep: 'arsip' } } }).kind, 'failed');
  const drift = tidyStatusLine({ status: { journal: { status: 'done', finishedAt: finished }, drift: { tidiedBefore: true, stale: true, reasons: ['Urutan atau jumlah scene berubah.'] } } });
  assert.equal(drift.kind, 'drift');
  assert.equal(drift.title, 'Canvas belum sesuai proyek');
  assert.match(drift.text, /^Sejak dirapikan \(26 \w+ \d\d\.10\): Urutan atau jumlah scene berubah\. Rapikan lagi/);
  assert.equal(tidyStatusLine({ status: { journal: { status: 'restored' }, drift: { tidiedBefore: true, stale: true, reasons: [] } } }).kind, 'restored');
  assert.match(tidyStatusLine({ status: { journal: { status: 'done', finishedAt: finished }, drift: { tidiedBefore: true, stale: false, reasons: [] } } }).text, /^Terakhir dirapikan 26 \w+ \d\d\.10\. Tidak ada node yang dihapus\.$/);
});

test('alasan ditahan dihitung dari proyek di klien seperti server: panel, klip, aset, setelan', () => {
  const { project } = ayPlan();
  assert.equal(tidyBusyReason(project), null);
  project.scenes[0].panels[0].job = { status: 'failed' };
  assert.equal(tidyBusyReason(project), null, 'job gagal tidak menahan');
  project.scenes[0].panels[0].job = { status: 'running' };
  assert.equal(tidyBusyReason(project), 'gambar panel Intro / Koridor sedang dibuat.');
  project.scenes[0].panels[0].job = null;
  project.assets[2].outfits[0].job = { status: 'queued' };
  assert.equal(tidyBusyReason(project), 'gambar setelan lila · style sedang dibuat.');
});

test('skema: bentuk arsip dari alasan, ringkasan teks untuk role="img"; tampilan tidak memakai innerHTML', () => {
  const { plan } = ayPlan();
  assert.equal(archiveShape('Detail wajah yang sudah dihapus di NiteMovie'), 'wajah');
  assert.equal(archiveShape('Versi lama gambar panel'), 'gambar');
  assert.equal(archiveShape('Pemiliknya sudah dihapus di NiteMovie'), '');
  assert.equal(mapSummary(plan), 'Skema canvas sesudah dirapikan: area aset di atas dengan 5 baris, satu per aset, 12 baris scene, 1 gambar diunggah, area arsip berisi 30 node di bawah.');
  const view = fs.readFileSync(new URL('../public/js/kanvas-view.js', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|dangerouslySetInnerHTML/.test(view), 'judul node, scene, dan aset dirender sebagai teks');
});
